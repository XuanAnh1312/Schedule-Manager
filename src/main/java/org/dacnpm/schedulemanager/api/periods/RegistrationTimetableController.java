package org.dacnpm.schedulemanager.api.periods;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.dacnpm.schedulemanager.api.availability.AvailabilityService;
import org.dacnpm.schedulemanager.common.ApiException;
import org.dacnpm.schedulemanager.common.AuditTrail;
import org.dacnpm.schedulemanager.common.CurrentUser;
import org.dacnpm.schedulemanager.schedule.shift.ShiftRequest;
import org.dacnpm.schedulemanager.schedule.shift.ShiftService;
import org.springframework.context.annotation.Profile;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import static org.dacnpm.schedulemanager.api.periods.RegistrationTimetable.*;

@Profile("sqlserver")
@RestController
@RequestMapping("/api/periods")
public class RegistrationTimetableController {
    private static final int MAX_ROWS = 48;
    private final RegistrationTimetableRepository timetable;
    private final PeriodRepository periods;
    private final PeriodService periodService;
    private final ShiftService shiftService;
    private final AuditTrail audit;
    private final AvailabilityService availability;

    public RegistrationTimetableController(RegistrationTimetableRepository timetable, PeriodRepository periods,
            PeriodService periodService, ShiftService shiftService, AuditTrail audit, AvailabilityService availability) {
        this.timetable = timetable;
        this.periods = periods;
        this.periodService = periodService;
        this.shiftService = shiftService;
        this.audit = audit;
        this.availability = availability;
    }

    @GetMapping("/registration-defaults")
    public Defaults getDefaults() {
        CurrentUser.require().requireAdmin();
        return timetable.defaults();
    }

    @PutMapping("/registration-defaults")
    @Transactional
    public Defaults saveDefaults(@RequestBody Defaults input) {
        var actor = CurrentUser.require();
        actor.requireAdmin();
        if (input.version() == null || input.days() == null || input.days().isEmpty()
                || input.days().stream().anyMatch(d -> d == null || d < 0 || d > 6)
                || input.rows() == null || input.rows().stream().anyMatch(java.util.Objects::isNull)) {
            throw invalid("Chọn các ngày làm việc và nhập ít nhất một ca.");
        }
        var names = rowNames(input.rows().stream().map(DefaultRow::name).toList());
        List<DefaultRow> rows = new ArrayList<>();
        for (int i = 0; i < names.size(); i++) {
            DefaultRow row = input.rows().get(i);
            requireShift(row.startTime(), row.endTime(), row.required());
            rows.add(new DefaultRow(names.get(i), row.startTime(), row.endTime(), row.required(),
                    validateLevels(row.levelRequirements(), row.required())));
        }
        validateDefaultHours(rows, input.days());
        Defaults previous = timetable.defaults();
        Defaults settings = new Defaults(input.version(), List.copyOf(new TreeSet<>(input.days())), rows);
        if (!timetable.saveDefaults(settings)) throw stale();
        Defaults saved = new Defaults(input.version() + 1, settings.days(), settings.rows());
        audit.record("registration.defaults.updated", "Cập nhật ca mặc định", "system", actor.id(), previous, saved, null);
        return saved;
    }

    @GetMapping("/{id}/registration-timetable/preview")
    public Opening preview(@PathVariable String id) {
        CurrentUser.require().requireAdmin();
        PeriodRecord period = draft(id, false);
        Defaults defaults = timetable.defaults();
        if (defaults.rows().isEmpty()) {
            throw ApiException.conflict("DEFAULT_SHIFTS_REQUIRED", "Hãy lưu thiết lập ca mặc định trước khi mở đăng ký.");
        }
        List<Cell> cells = new ArrayList<>();
        period.startDate().datesUntil(period.endDate().plusDays(1))
                .filter(date -> period.requiredDaysOfWeek().contains(weekday(date)) && allowedDate(period, date))
                .forEach(date -> {
                    for (int i = 0; i < defaults.rows().size(); i++) {
                        DefaultRow row = defaults.rows().get(i);
                        cells.add(new Cell(null, i, date, row.startTime(), row.endTime(), row.required(),
                                row.levelRequirements() == null ? defaultLevels(row.required()) : row.levelRequirements()));
                    }
                });
        return new Opening(period.version(), new Layout(defaults.rows().stream().map(DefaultRow::name).toList(), cells));
    }

    @PostMapping("/{id}/registration-timetable/open")
    @Transactional
    public PeriodView open(@PathVariable String id, @RequestBody Opening input) {
        var actor = CurrentUser.require();
        actor.requireAdmin();
        PeriodRecord period = draft(id, true);
        if (input.version() == null || input.version() != period.version()) throw stale();
        if (timetable.hasShifts(id)) {
            throw ApiException.conflict("PERIOD_HAS_SHIFTS",
                    "Kỳ đã có ca tạo riêng. Chọn kỳ nháp chưa có ca để mở theo thời khóa biểu.");
        }
        if (input.timetable() == null || input.timetable().cells() == null || input.timetable().cells().isEmpty()) {
            throw invalid("Thời khóa biểu cần ít nhất một ca.");
        }
        var names = rowNames(input.timetable().rows());
        var cells = input.timetable().cells();
        Set<String> positions = new HashSet<>();
        Set<Integer> days = new TreeSet<>();
        for (Cell cell : cells) {
            if (cell == null || cell.rowIndex() < 0 || cell.rowIndex() >= names.size()
                    || !allowedDate(period, cell.date())
                    || !positions.add(cell.date() + ":" + cell.rowIndex())) {
                throw invalid("Ca phải nằm trong kỳ, thuộc ngày nhận đăng ký và không trùng ô.");
            }
            requireShift(cell.startTime(), cell.endTime(), cell.required());
            validateLevels(cell.levelRequirements(), cell.required());
            days.add(weekday(cell.date()));
        }
        validateCellHours(names, cells);
        var current = periodService.get(actor, id);
        var updated = periodService.update(actor, id, new PeriodRequest(current.name(), current.cycle(),
                current.startDate(), current.endDate(), current.openAt(), current.deadline(), current.autoLock(),
                current.allowReopenByAdmin(), List.copyOf(days), current.exemptDates(), current.closedDates(),
                current.applicableUserIds(), current.version()));
        var opened = periodService.open(actor, id, new PeriodActionRequest(updated.version(), null, null, null));
        timetable.create(id, names);
        for (Cell cell : cells) {
            var levels = validateLevels(cell.levelRequirements(), cell.required());
            var request = new ShiftRequest(names.get(cell.rowIndex()), cell.date(), cell.startTime(), cell.endTime(),
                    0, null, "level", cell.required(), null, null, null,
                    levels, null, null, null, null, null, id);
            timetable.link(id, cell, shiftService.createRegistrationCandidate(request));
        }
        availability.registerFullTimeDefaults(actor, id);
        return opened;
    }

    private PeriodRecord draft(String id, boolean lock) {
        var period = (lock ? periods.findByIdForUpdate(id) : periods.findById(id))
                .orElseThrow(() -> ApiException.notFound("kỳ đăng ký"));
        if (period.status() != PeriodStatus.DRAFT) {
            throw ApiException.conflict("PERIOD_NOT_DRAFT", "Chỉ kỳ nháp mới được chuẩn bị thời khóa biểu.");
        }
        return period;
    }

    private static List<String> rowNames(List<String> names) {
        if (names == null || names.isEmpty() || names.size() > MAX_ROWS
                || names.stream().anyMatch(n -> n == null || n.isBlank() || n.strip().length() > 120)) {
            throw invalid("Nhập từ 1 đến " + MAX_ROWS + " tên ca, mỗi tên tối đa 120 ký tự.");
        }
        List<String> cleaned = names.stream().map(String::strip).toList();
        if (cleaned.stream().map(n -> n.toLowerCase(Locale.ROOT)).distinct().count() != cleaned.size()) {
            throw invalid("Tên các ca trong bảng phải khác nhau.");
        }
        return cleaned;
    }

    private static boolean allowedDate(PeriodRecord p, LocalDate date) {
        return date != null && !date.isBefore(p.startDate()) && !date.isAfter(p.endDate())
                && !p.closedDates().contains(date) && !p.exemptDates().contains(date);
    }

    private static int weekday(LocalDate date) {
        return date.getDayOfWeek().getValue() % 7;
    }

    private static Map<String, Integer> defaultLevels(int required) {
        return required == 1 ? Map.of("lvl4", 1) : Map.of("lvl4", 1, "lvl1", required - 1);
    }

    private static Map<String, Integer> validateLevels(Map<String, Integer> levels, int required) {
        if (levels == null) return defaultLevels(required);
        if (!Integer.valueOf(1).equals(levels.get("lvl4"))
                || !Set.of("lvl1", "lvl2", "lvl3", "lvl4").containsAll(levels.keySet())
                || levels.values().stream().anyMatch(count -> count == null || count < 0)
                || levels.values().stream().mapToLong(Integer::longValue).sum() != required) {
            throw invalid("Mỗi ca cần đúng 1 Manager và tổng số lượng theo Level phải bằng Số người cần.");
        }
        var positive = new java.util.LinkedHashMap<String, Integer>();
        levels.forEach((id, count) -> { if (count > 0) positive.put(id, count); });
        return Map.copyOf(positive);
    }

    private static void requireShift(LocalTime start, LocalTime end, Integer required) {
        if (start == null || end == null || start.equals(end) || start.getSecond() != 0 || end.getSecond() != 0
                || start.getNano() != 0 || end.getNano() != 0 || required == null || required < 1) {
            throw invalid("Mỗi ca cần giờ bắt đầu, giờ kết thúc khác nhau và số người lớn hơn 0.");
        }
    }

    private static void validateDefaultHours(List<DefaultRow> rows, List<Integer> days) {
        LocalDate sampleDay = LocalDate.of(2000, 1, 1);
        LocalDateTime previousEnd = null;
        for (int i = 0; i < rows.size(); i++) {
            DefaultRow row = rows.get(i);
            if (previousEnd != null && previousEnd.isAfter(sampleDay.atTime(row.startTime()))) {
                throw invalid("Ca " + (i + 1) + " phải bắt đầu từ giờ kết thúc của ca " + i + " trở đi.");
            }
            previousEnd = endsAt(sampleDay, row.startTime(), row.endTime());
        }
        if (days.stream().anyMatch(day -> days.contains((day + 1) % 7))
                && previousEnd.isAfter(sampleDay.plusDays(1).atTime(rows.getFirst().startTime()))) {
            throw invalid("Ca cuối kết thúc sau giờ bắt đầu của ca đầu ngày làm việc tiếp theo.");
        }
    }

    private static void validateCellHours(List<String> names, List<Cell> cells) {
        List<Cell> ordered = cells.stream().sorted(Comparator.comparing(Cell::date).thenComparingInt(Cell::rowIndex)).toList();
        Cell previous = null;
        for (Cell cell : ordered) {
            if (previous != null && cell.date().atTime(cell.startTime())
                    .isBefore(endsAt(previous.date(), previous.startTime(), previous.endTime()))) {
                throw invalid(names.get(cell.rowIndex()) + " ngày " + cell.date()
                        + " bắt đầu trước khi " + names.get(previous.rowIndex()) + " ngày " + previous.date() + " kết thúc.");
            }
            previous = cell;
        }
    }

    private static LocalDateTime endsAt(LocalDate date, LocalTime start, LocalTime end) {
        return (end.isBefore(start) ? date.plusDays(1) : date).atTime(end);
    }

    private static ApiException invalid(String message) {
        return ApiException.badRequest("INVALID_TIMETABLE", message);
    }

    private static ApiException stale() {
        return ApiException.conflict("VERSION_CONFLICT", "Dữ liệu đã thay đổi. Hãy tải lại để tiếp tục.");
    }
}

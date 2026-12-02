package org.dacnpm.schedulemanager.schedule.shift;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.temporal.TemporalAdjusters;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.dacnpm.schedulemanager.api.periods.PeriodRepository;
import org.dacnpm.schedulemanager.api.periods.PeriodStatus;
import org.dacnpm.schedulemanager.api.periods.RegistrationTimetableRepository;
import org.dacnpm.schedulemanager.common.ApiException;
import org.dacnpm.schedulemanager.schedule.calendar.CalendarService;
import org.dacnpm.schedulemanager.schedule.calendar.CalendarService.CalendarShift;
import org.dacnpm.schedulemanager.schedule.engine.EngineResult;
import org.dacnpm.schedulemanager.schedule.engine.ScheduleEngine;
import org.dacnpm.schedulemanager.schedule.plan.ScheduleDataRepository;
import org.dacnpm.schedulemanager.schedule.plan.PlanRepository;
import org.dacnpm.schedulemanager.schedule.plan.PlanService;
import org.dacnpm.schedulemanager.schedule.plan.PlanWorkflowService;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Profile("sqlserver")
@Service
public class RegistrationWeekSchedule {
    public record Cell(String shiftId, int rowIndex, LocalDate date, LocalTime startTime, LocalTime endTime,
                       int required, String status, List<String> employees) {}

    public record View(List<LocalDate> weeks, LocalDate weekStart, LocalDate weekEnd, List<String> rows,
                       List<Cell> cells, boolean missingRules) {}

    private final RegistrationTimetableRepository timetable;
    private final PeriodRepository periods;
    private final CalendarService calendar;
    private final ScheduleDataRepository scheduleData;
    private final ScheduleEngine engine;
    private final Clock clock;
    private final PlanRepository plans;
    private final PlanService planService;
    private final PlanWorkflowService workflow;

    public RegistrationWeekSchedule(RegistrationTimetableRepository timetable, PeriodRepository periods,
                                    CalendarService calendar, ScheduleDataRepository scheduleData,
                                    ScheduleEngine engine, Clock clock, PlanRepository plans,
                                    PlanService planService, PlanWorkflowService workflow) {
        this.timetable = timetable;
        this.periods = periods;
        this.calendar = calendar;
        this.scheduleData = scheduleData;
        this.engine = engine;
        this.clock = clock;
        this.plans = plans;
        this.planService = planService;
        this.workflow = workflow;
    }

    @Transactional
    public void publish(String periodId, LocalDate weekStart, List<Cell> expectedCells,
                        boolean confirmUnderstaffed, String actorId) {
        ShiftService.registrationWeekEnd(periodId, weekStart);
        plans.lockPeriod(periodId);
        if (!"locked".equals(plans.periodStatus(periodId).orElse(null))) {
            throw ApiException.conflict("PERIOD_NOT_LOCKED", "Hãy khóa đăng ký của kỳ trước khi công bố lịch.");
        }
        View current = view(periodId, weekStart);
        if (!weekStart.equals(current.weekStart()) || !current.cells().equals(expectedCells)) {
            throw ApiException.conflict("WEEK_PREVIEW_CHANGED", "Lịch đã thay đổi. Tải lại lịch tuần để kiểm tra trước khi công bố.");
        }
        List<String> ids = current.cells().stream().filter(cell -> "preview".equals(cell.status()))
                .map(Cell::shiftId).toList();
        if (ids.isEmpty()) throw ApiException.conflict("WEEK_ALREADY_PUBLISHED", "Tuần này không còn ca chờ công bố.");
        var plan = planService.create(periodId, "Lịch tuần " + weekStart,
                new PlanService.PlanOptions(ids, false, true), actorId);
        plan = workflow.submit(plan.id(), plan.version(), actorId).plan();
        plan = workflow.approve(plan.id(), plan.version(), "Admin công bố lịch tuần", actorId).plan();
        workflow.publish(plan.id(), plan.version(), confirmUnderstaffed, actorId);
    }

    @Transactional(readOnly = true)
    public View view(String periodId, LocalDate requestedWeek) {
        if (requestedWeek != null) ShiftService.registrationWeekEnd(periodId, requestedWeek);
        var period = periods.findById(periodId).orElseThrow(() -> ApiException.notFound("kỳ đăng ký"));
        if (period.status() == PeriodStatus.ARCHIVED) {
            return new View(List.of(), null, null, List.of(), List.of(), false);
        }
        List<LocalDate> weeks = timetable.createdDates(periodId).stream()
                .map(date -> date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)))
                .distinct().toList();
        if (weeks.isEmpty()) return new View(weeks, null, null, List.of(), List.of(), false);

        LocalDateTime now = LocalDateTime.now(clock);
        LocalDate currentWeek = now.toLocalDate().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        LocalDate start = requestedWeek != null && weeks.contains(requestedWeek) ? requestedWeek : weeks.stream()
                .filter(week -> !week.isBefore(currentWeek)).findFirst().orElse(weeks.getLast());
        LocalDate end = ShiftService.registrationWeekEnd(periodId, start);
        var layout = timetable.find(periodId).orElseThrow(() -> ApiException.notFound("thời khóa biểu đăng ký"));
        var shifts = calendar.calendar(new CalendarService.Query(null, null, start, end, periodId,
                null, null, null, null, null)).shifts().stream()
                .collect(Collectors.toMap(CalendarShift::shiftId, Function.identity()));
        var cells = layout.cells().stream().filter(cell -> shifts.containsKey(cell.shiftId())).toList();

        boolean canPreview = period.status() == PeriodStatus.OPEN || period.status() == PeriodStatus.LOCKED;
        List<String> eligible = cells.stream().map(cell -> shifts.get(cell.shiftId()))
                .filter(shift -> canPreview && !"published".equals(shift.status())
                        && shift.date().atTime(shift.startTime()).isAfter(now))
                .map(CalendarShift::shiftId).toList();
        EngineResult result = eligible.isEmpty() ? null : engine.run(scheduleData.loadForRegistrationPreview(periodId)
                .orElseThrow(() -> ApiException.notFound("kỳ đăng ký")).context(Set.of()), eligible);
        Map<String, EngineResult.ShiftOutcome> proposals = result == null ? Map.of() : result.shifts().stream()
                .collect(Collectors.toMap(EngineResult.ShiftOutcome::shiftId, Function.identity()));

        List<Cell> roster = cells.stream().map(cell -> {
            CalendarShift shift = shifts.get(cell.shiftId());
            EngineResult.ShiftOutcome outcome = proposals.get(cell.shiftId());
            var names = new LinkedHashMap<String, String>();
            shift.assignees().forEach(person -> names.put(person.userId(), person.fullName()));
            if (outcome != null) outcome.decisions().forEach(person -> names.put(person.userId(), person.employeeName()));
            String status = outcome == null ? shift.status() : "preview";
            return new Cell(cell.shiftId(), cell.rowIndex(), cell.date(), cell.startTime(), cell.endTime(),
                    cell.required(), status, List.copyOf(names.values()));
        }).toList();
        return new View(weeks, start, end, layout.rows(), roster, result != null && !result.missingParameters().isEmpty());
    }
}

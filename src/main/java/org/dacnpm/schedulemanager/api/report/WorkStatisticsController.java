package org.dacnpm.schedulemanager.api.report;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import org.dacnpm.schedulemanager.common.ApiException;
import org.dacnpm.schedulemanager.common.BusinessTime;
import org.dacnpm.schedulemanager.common.CurrentUser;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Profile("sqlserver")
@RestController
public class WorkStatisticsController {
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public WorkStatisticsController(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    public record ShiftWork(LocalDate date, String shiftName, LocalTime startTime, LocalTime endTime,
                            Instant clockIn, Instant clockOut, String status, boolean assigned,
                            long scheduledMinutes, long actualMinutes, long approvedMinutes) {}

    public record Totals(int assignedShifts, int workedShifts, int upcomingShifts, int missingPunches,
                         long scheduledMinutes, long actualMinutes, long approvedMinutes, long pendingMinutes) {}

    public record EmployeeWork(String userId, String fullName, String employeeCode, Totals totals) {}

    public record Statistics(Totals totals, List<EmployeeWork> employees, List<ShiftWork> shifts) {}

    @GetMapping("/api/reports/work-statistics")
    public Statistics statistics(@RequestParam LocalDate from, @RequestParam LocalDate to,
                                 @RequestParam(required = false) String userId,
                                 @RequestParam(required = false) String groupId) {
        var actor = CurrentUser.require();
        if (!actor.admin() && ((userId != null && !actor.id().equals(userId)) || groupId != null))
            throw ApiException.forbidden("Bạn chỉ có thể xem thống kê của chính mình.");
        if (from.getYear() < 1 || to.getYear() > 9999 || to.isBefore(from) || ChronoUnit.DAYS.between(from, to) >= 93)
            throw ApiException.badRequest("INVALID_DATE_RANGE", "Chọn khoảng hợp lệ tối đa 93 ngày.");

        String target = actor.admin() ? userId : actor.id();
        boolean includeDetails = target != null;
        var people = new LinkedHashMap<String, EmployeeTally>();
        var details = new ArrayList<ShiftWork>();
        var totals = new Tally();
        LocalDateTime now = LocalDateTime.now(clock);
        jdbc.query("""
                WITH staff AS (
                    SELECT id, full_name, employee_code, status
                    FROM users WHERE role='user' AND (? IS NULL OR id=?) AND (? IS NULL OR group_id=?)
                ),
                dated_shifts AS (
                    SELECT id, name, shift_date, start_time, end_time, break_minutes, status, cancelled_at,
                           registration_pending
                    FROM shifts WHERE shift_date BETWEEN ? AND ?
                ),
                published_assignments AS (
                    SELECT a.user_id, a.shift_id
                    FROM assignments a JOIN dated_shifts s ON s.id=a.shift_id JOIN staff u ON u.id=a.user_id
                    WHERE a.status='confirmed' AND s.status='published' AND s.cancelled_at IS NULL
                        AND s.registration_pending=0
                ),
                work_keys AS (
                    SELECT user_id, shift_id FROM published_assignments
                    UNION
                    SELECT r.user_id, r.shift_id FROM attendance_records r
                    JOIN dated_shifts s ON s.id=r.shift_id JOIN staff u ON u.id=r.user_id
                )
                SELECT u.id, u.full_name, u.employee_code,
                       s.name, s.shift_date, s.start_time, s.end_time, s.break_minutes AS shift_break,
                       a.user_id AS assigned_user, r.clock_in_at, r.clock_out_at, r.status AS work_status,
                       r.break_minutes AS work_break
                FROM staff u
                LEFT JOIN work_keys w ON w.user_id=u.id
                LEFT JOIN dated_shifts s ON s.id=w.shift_id
                LEFT JOIN published_assignments a ON a.shift_id=w.shift_id AND a.user_id=w.user_id
                LEFT JOIN attendance_records r ON r.shift_id=w.shift_id AND r.user_id=w.user_id
                WHERE u.status='active' OR w.shift_id IS NOT NULL OR ? IS NOT NULL
                ORDER BY u.full_name, u.id, s.shift_date DESC, s.start_time, s.id
                """, (RowCallbackHandler) row -> {
            String id = row.getString("id");
            EmployeeTally employee = people.get(id);
            if (employee == null) {
                employee = new EmployeeTally(id, row.getString("full_name"), row.getString("employee_code"), new Tally());
                people.put(id, employee);
            }
            LocalDate date = row.getObject("shift_date", LocalDate.class);
            if (date == null) return;
            var shift = shiftWork(date, row.getString("name"), row.getObject("start_time", LocalTime.class),
                    row.getObject("end_time", LocalTime.class), row.getInt("shift_break"),
                    row.getString("assigned_user") != null,
                    row.getObject("clock_in_at", LocalDateTime.class), row.getObject("clock_out_at", LocalDateTime.class),
                    row.getInt("work_break"), "approved".equals(row.getString("work_status")), now);
            employee.tally().add(shift);
            totals.add(shift);
            if (includeDetails) details.add(shift);
        }, target, target, groupId, groupId, from, to, target);
        return new Statistics(totals.snapshot(), people.values().stream().map(EmployeeTally::snapshot).toList(), details);
    }

    private static ShiftWork shiftWork(LocalDate date, String name, LocalTime start, LocalTime end, int shiftBreak,
                                       boolean assigned, LocalDateTime clockIn, LocalDateTime clockOut, int workBreak,
                                       boolean approved, LocalDateTime now) {
        LocalDateTime plannedStart = date.atTime(start);
        LocalDateTime plannedEnd = date.atTime(end);
        if (!end.isAfter(start)) plannedEnd = plannedEnd.plusDays(1);
        long scheduled = assigned ? minutes(plannedStart, plannedEnd, shiftBreak) : 0;
        long actual = clockOut == null ? 0 : minutes(clockIn, clockOut, workBreak);
        String status;
        if (clockOut != null) status = approved ? "approved" : "pending_approval";
        else if (clockIn != null) status = !now.isBefore(plannedEnd) ? "missing_checkout" : "working";
        else if (now.isBefore(plannedStart)) status = "upcoming";
        else status = !now.isBefore(plannedEnd) ? "missing_checkin" : "awaiting_checkin";
        return new ShiftWork(date, name, start, end, BusinessTime.instantOfUtc(clockIn),
                BusinessTime.instantOfUtc(clockOut), status, assigned, scheduled, actual, approved ? actual : 0);
    }

    private static long minutes(LocalDateTime start, LocalDateTime end, int breakMinutes) {
        return Math.max(0, Duration.between(start, end).toMinutes() - breakMinutes);
    }

    private record EmployeeTally(String id, String name, String code, Tally tally) {
        EmployeeWork snapshot() {
            return new EmployeeWork(id, name, code, tally.snapshot());
        }
    }

    private static class Tally {
        private int assigned;
        private int worked;
        private int upcoming;
        private int missing;
        private long scheduled;
        private long actual;
        private long approved;

        void add(ShiftWork shift) {
            if (shift.assigned()) assigned++;
            if (shift.clockOut() != null) worked++;
            if ("upcoming".equals(shift.status())) upcoming++;
            if ("missing_checkin".equals(shift.status()) || "missing_checkout".equals(shift.status())) missing++;
            scheduled += shift.scheduledMinutes();
            actual += shift.actualMinutes();
            approved += shift.approvedMinutes();
        }

        Totals snapshot() {
            return new Totals(assigned, worked, upcoming, missing, scheduled, actual, approved, actual - approved);
        }
    }
}

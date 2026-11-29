package org.dacnpm.schedulemanager.api.periods;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

public final class RegistrationTimetable {
    private RegistrationTimetable() {}

    public record DefaultRow(String name, LocalTime startTime, LocalTime endTime, Integer required) {}

    public record Defaults(Integer version, List<Integer> days, List<DefaultRow> rows) {}

    public record Cell(String shiftId, int rowIndex, LocalDate date, LocalTime startTime,
                       LocalTime endTime, Integer required) {}

    public record Layout(List<String> rows, List<Cell> cells) {}

    public record Opening(Integer version, Layout timetable) {}
}

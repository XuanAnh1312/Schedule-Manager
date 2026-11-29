package org.dacnpm.schedulemanager.api.periods;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Optional;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import static org.dacnpm.schedulemanager.api.periods.RegistrationTimetable.*;

@Profile("sqlserver")
@Repository
public class RegistrationTimetableRepository {
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public RegistrationTimetableRepository(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public Defaults defaults() {
        return jdbc.queryForObject("SELECT version,settings_json FROM registration_defaults WHERE id=1", (rs, i) -> {
            Defaults saved = read(rs.getString(2), new TypeReference<Defaults>() {});
            return new Defaults(rs.getInt(1), saved.days(), saved.rows());
        });
    }

    public boolean saveDefaults(Defaults settings) {
        return jdbc.update("""
                UPDATE registration_defaults SET settings_json=?,version=version+1 WHERE id=1 AND version=?
                """, write(settings), settings.version()) == 1;
    }

    public boolean hasShifts(String periodId) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM shifts WHERE period_id=?", Integer.class, periodId) > 0;
    }

    public void create(String periodId, List<String> rows) {
        jdbc.update("INSERT INTO registration_timetables(period_id,rows_json) VALUES (?,?)", periodId, write(rows));
    }

    public void link(String periodId, Cell cell, String shiftId) {
        jdbc.update("""
                INSERT INTO registration_timetable_cells(shift_id,period_id,row_index,cell_date) VALUES (?,?,?,?)
                """, shiftId, periodId, cell.rowIndex(), cell.date());
    }

    public Optional<Layout> find(String periodId) {
        List<String> stored = jdbc.queryForList("""
                SELECT rows_json FROM registration_timetables WHERE period_id=?
                """, String.class, periodId);
        if (stored.isEmpty()) return Optional.empty();
        List<String> rows = read(stored.getFirst(), new TypeReference<List<String>>() {});
        List<Cell> cells = jdbc.query("""
                SELECT c.shift_id,c.row_index,c.cell_date,s.start_time,s.end_time,s.total_required
                FROM registration_timetable_cells c JOIN shifts s ON s.id=c.shift_id
                WHERE c.period_id=? AND s.cancelled_at IS NULL
                ORDER BY c.cell_date,c.row_index
                """, (rs, i) -> new Cell(rs.getString(1), rs.getInt(2), rs.getObject(3, LocalDate.class),
                rs.getObject(4, LocalTime.class), rs.getObject(5, LocalTime.class), rs.getInt(6)), periodId);
        return Optional.of(new Layout(rows, cells));
    }

    public List<LocalDate> createdDates(String periodId) {
        return jdbc.query("""
                SELECT DISTINCT c.cell_date
                FROM registration_timetable_cells c
                JOIN shifts s ON s.id=c.shift_id
                WHERE c.period_id=? AND s.registration_pending=0 AND s.cancelled_at IS NULL
                ORDER BY c.cell_date
                """, (rs, i) -> rs.getObject(1, LocalDate.class), periodId);
    }

    public List<String> choices(String registrationId) {
        if (registrationId == null) return List.of();
        return jdbc.queryForList("""
                SELECT c.shift_id FROM availability_shift_choices c JOIN shifts s ON s.id=c.shift_id
                WHERE c.registration_id=? AND s.cancelled_at IS NULL ORDER BY c.shift_id
                """, String.class, registrationId);
    }

    public void replaceChoices(String registrationId, List<String> shiftIds) {
        jdbc.update("DELETE FROM availability_shift_choices WHERE registration_id=?", registrationId);
        jdbc.batchUpdate("INSERT INTO availability_shift_choices(registration_id,shift_id) VALUES (?,?)",
                shiftIds, 100, (statement, id) -> {
                    statement.setString(1, registrationId);
                    statement.setString(2, id);
                });
    }

    private String write(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Không lưu được cấu hình ca.", e);
        }
    }

    private <T> T read(String value, TypeReference<T> type) {
        try {
            return json.readValue(value, type);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Không đọc được cấu hình ca.", e);
        }
    }
}

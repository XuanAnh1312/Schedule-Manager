package org.dacnpm.schedulemanager.api.notifications;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.javamail.JavaMailSender;
import java.time.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ScheduleEmailJobTest {
    @Test void transferIncludesFormerAssigneeAndWholeTeam() {
        var db = mock(JdbcTemplate.class);
        var day = LocalDate.of(2026,12,2);
        var event = mock(org.dacnpm.schedulemanager.domain.events.DomainEvent.class);
        when(event.entityId()).thenReturn("request");
        when(event.eventId()).thenReturn("event");
        when(db.queryForMap(contains("FROM shift_requests"),eq("request"))).thenReturn(Map.of(
                "shift_date",day,"name","Sáng","sender","An","receiver","Bình",
                "old_email","a@example.test","new_email","b@example.test"));
        when(db.queryForList(contains("FROM shifts"),eq(day))).thenReturn(List.of(
                Map.of("email","b@example.test","full_name","Bình"),
                Map.of("email","c@example.test","full_name","Chi")));
        when(db.queryForList(contains("role='admin'"),eq(String.class))).thenReturn(List.of("admin@example.test"));
        new ScheduleEmailJob(db,mock(JavaMailSender.class),"test@example.test",Clock.systemUTC()).transferred(event);
        for (String recipient : List.of("a","b","c","admin")) {
            String address = recipient + "@example.test";
            verify(db).update(contains("INSERT INTO"),eq("event"),eq(address),
                    contains("LỊCH VỪA CẬP NHẬT"),contains("<strong>An đã chuyển ca Sáng cho Bình.</strong>"),
                    eq("event"),eq(address));
        }
    }
    @Test void elevenThirtyInVietnamQueuesOneFullRosterPerAddress() {
        var db = mock(JdbcTemplate.class);
        var day = LocalDate.of(2026,12,2);
        when(db.queryForList(contains("FROM shifts"),eq(day))).thenReturn(List.of(
                Map.of("email","a@example.test","full_name","An","name","Sáng"),
                Map.of("email","a@example.test","full_name","An","name","Tối"),
                Map.of("email","b@example.test","full_name","Bình","note","<x>")));
        when(db.queryForList(contains("role='admin'"),eq(String.class))).thenReturn(List.of("admin@example.test"));
        var job = new ScheduleEmailJob(db,mock(JavaMailSender.class),"test@example.test",
                Clock.fixed(Instant.parse("2026-12-01T04:30:00Z"),ZoneOffset.UTC));
        job.daily();
        var body = ArgumentCaptor.forClass(String.class);
        verify(db,times(3)).update(contains("INSERT INTO"),eq("daily-2026-12-02"),anyString(),
                eq("Lịch làm việc ngày 02/12/2026"),body.capture(),eq("daily-2026-12-02"),anyString());
        assertTrue(body.getValue().contains("Bình") && body.getValue().contains("&lt;x&gt;"));
    }
}

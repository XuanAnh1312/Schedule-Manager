package org.dacnpm.schedulemanager.api.notifications;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;

import org.dacnpm.schedulemanager.domain.events.DomainEvent;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.Profile;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.util.HtmlUtils;

@Component
@Profile("sqlserver")
@ConditionalOnProperty(name="SCHEDULE_EMAIL_ENABLED", havingValue="true")
public class ScheduleEmailJob {
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    private static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");
    private final JdbcTemplate db;
    private final JavaMailSender mail;
    private final String from;
    private final Clock clock;

    public ScheduleEmailJob(JdbcTemplate db, JavaMailSender mail, @Value("${spring.mail.username}") String from, Clock clock) {
        this.db = db;
        this.mail = mail;
        this.from = from;
        this.clock = clock;
    }

    @Scheduled(cron="0 30 11 * * *", zone="Asia/Ho_Chi_Minh")
    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void daily() {
        var now = ZonedDateTime.now(clock.withZone(VN));
        if (now.toLocalTime().isBefore(LocalTime.of(11, 30))) return;
        LocalDate day = now.toLocalDate().plusDays(1);
        enqueue(day, "daily-" + day, "", new TreeSet<>(String.CASE_INSENSITIVE_ORDER));
    }

    @EventListener
    public void transferred(DomainEvent event) {
        var change = db.queryForMap("""
            SELECT s.shift_date,s.name,a.full_name sender,b.full_name receiver,a.email old_email,b.email new_email
            FROM shift_requests r JOIN shifts s ON s.id=r.source_shift_id
            JOIN users a ON a.id=r.requester_id JOIN users b ON b.id=r.target_user_id WHERE r.id=?
            """, event.entityId());
        Set<String> recipients = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        recipients.add(Objects.toString(change.get("old_email"), "").trim());
        recipients.add(Objects.toString(change.get("new_email"), "").trim());
        String update = change.get("sender") + " đã chuyển ca " + change.get("name") + " cho " + change.get("receiver") + ".";
        enqueue(LocalDate.parse(change.get("shift_date").toString()),event.eventId(),update,recipients);
    }

    private void enqueue(LocalDate day, String key, String update, Set<String> recipients) {
        var roster = db.queryForList("""
            SELECT u.full_name,u.email,s.name,CONVERT(char(5),s.start_time,108) starts,
                CONVERT(char(5),s.end_time,108) ends,l.name location,s.note
            FROM shifts s JOIN assignments a ON a.shift_id=s.id AND a.status='confirmed'
            JOIN users u ON u.id=a.user_id LEFT JOIN locations l ON l.id=s.location_id
            WHERE s.shift_date=? AND s.status='published' AND s.cancelled_at IS NULL
            ORDER BY s.start_time,s.name,u.full_name
            """,day);
        if (roster.isEmpty() && update.isEmpty()) return;
        String title = (update.isEmpty() ? "" : "[LỊCH VỪA CẬP NHẬT] ") + "Lịch làm việc ngày " + DATE.format(day);
        StringBuilder html = new StringBuilder("<h2>").append(title).append("</h2>");
        if (!update.isEmpty()) html.append("<p><strong>").append(HtmlUtils.htmlEscape(update,"UTF-8")).append("</strong></p>");
        html.append("<table border='1' cellpadding='6' cellspacing='0'><tr><th>Nhân viên</th><th>Ca</th><th>Có mặt / bắt đầu</th><th>Kết thúc</th><th>Địa điểm</th><th>Ghi chú</th></tr>");
        for (var row : roster) {
            recipients.add(Objects.toString(row.get("email"), "").trim());
            html.append("<tr>");
            for (String field : List.of("full_name","name","starts","ends","location","note"))
                html.append("<td>").append(HtmlUtils.htmlEscape(Objects.toString(row.get(field),"—"),"UTF-8")).append("</td>");
            html.append("</tr>");
        }
        html.append("</table>");
        recipients.addAll(db.queryForList("SELECT TRIM(email) FROM users WHERE role='admin' AND status='active' AND email IS NOT NULL",String.class));
        for (String address : recipients) {
            if (!address.isBlank()) db.update("""
                INSERT INTO schedule_email_queue(event_key,recipient,subject,html)
                SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM schedule_email_queue WITH (UPDLOCK,HOLDLOCK)
                WHERE event_key=? AND recipient=?)
                """,key,address,title,html.toString(),key,address);
        }
    }

    @Scheduled(fixedDelay=2000)
    public void deliver() {
        var jobs = db.queryForList("""
            ;WITH ready AS (SELECT TOP (1) * FROM schedule_email_queue WITH (UPDLOCK,READPAST,ROWLOCK)
              WHERE sent_at IS NULL AND next_attempt<=SYSUTCDATETIME() ORDER BY id)
            UPDATE ready SET next_attempt=DATEADD(minute,2,SYSUTCDATETIME())
            OUTPUT inserted.id,inserted.recipient,inserted.subject,inserted.html
            """);
        for (var job : jobs) {
            try {
                var message = mail.createMimeMessage();
                var helper = new MimeMessageHelper(message,"UTF-8");
                helper.setFrom(from);
                helper.setTo((String)job.get("recipient"));
                helper.setSubject((String)job.get("subject"));
                helper.setText((String)job.get("html"),true);
                mail.send(message);
                db.update("UPDATE schedule_email_queue SET sent_at=SYSUTCDATETIME() WHERE id=?",job.get("id"));
            } catch (org.springframework.mail.MailException | jakarta.mail.MessagingException ex) {
                org.slf4j.LoggerFactory.getLogger(getClass()).warn("Schedule email {} deferred ({})",job.get("id"),ex.getClass().getSimpleName());
            }
        }
    }
}

package org.dacnpm.schedulemanager.api.hr;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.dacnpm.schedulemanager.common.ApiException;
import org.dacnpm.schedulemanager.common.AuditTrail;
import org.dacnpm.schedulemanager.common.CurrentUser;
import org.dacnpm.schedulemanager.common.Ids;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@Profile("sqlserver")
@RestController
@RequestMapping("/api/workspace/employees/{employeeId}/hr")
public class EmployeeHrController {
    private final JdbcTemplate jdbc;
    private final AuditTrail audit;

    public EmployeeHrController(JdbcTemplate jdbc, AuditTrail audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    public record Contact(String name, String relationship, String phone, int version) {}
    public record Contract(String id, String number, String type, LocalDate startsOn,
                           LocalDate endsOn, LocalDate terminatedOn, int version) {}
    public record ContractInput(String number, String type, LocalDate startsOn, LocalDate endsOn) {}
    public record Termination(LocalDate date, String reason, Integer version) {}
    public record Profile(Contact emergencyContact, List<Contract> contracts) {}

    @GetMapping
    public Profile profile(@PathVariable String employeeId) {
        CurrentUser.require().requireAdmin();
        requireEmployee(employeeId, false);
        return new Profile(contact(employeeId), contracts(employeeId));
    }

    @PutMapping("/emergency-contact")
    @Transactional
    public Contact saveContact(@PathVariable String employeeId, @RequestBody Contact input) {
        var actor = CurrentUser.require();
        actor.requireAdmin();
        requireEmployee(employeeId, true);
        Contact previous = contact(employeeId);
        int version = previous == null ? 0 : previous.version();
        requireVersion(input.version(), version);
        Contact updated = new Contact(required(input.name(), 100, "Tên liên hệ"),
                required(input.relationship(), 60, "Quan hệ"), required(input.phone(), 30, "Điện thoại"), version + 1);
        if (previous == null) {
            jdbc.update("INSERT INTO employee_emergency_contacts(employee_id,contact_name,relationship,phone,version) VALUES (?,?,?,?,?)",
                    employeeId, updated.name(), updated.relationship(), updated.phone(), updated.version());
        } else {
            jdbc.update("UPDATE employee_emergency_contacts SET contact_name=?,relationship=?,phone=?,version=? WHERE employee_id=?",
                    updated.name(), updated.relationship(), updated.phone(), updated.version(), employeeId);
        }
        audit.record("hr.contact.updated", "Cập nhật liên hệ khẩn cấp", employeeId, actor.id(),
                Map.of("version", version), Map.of("version", updated.version()), null);
        return updated;
    }

    @PostMapping("/contracts")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Contract createContract(@PathVariable String employeeId, @RequestBody ContractInput input) {
        var actor = CurrentUser.require();
        actor.requireAdmin();
        requireEmployee(employeeId, true);
        String number = required(input.number(), 60, "Số hợp đồng");
        String type = required(input.type(), 80, "Loại hợp đồng");
        if (input.startsOn() == null || (input.endsOn() != null && input.endsOn().isBefore(input.startsOn()))) {
            throw ApiException.badRequest("INVALID_CONTRACT_DATES", "Kiểm tra ngày bắt đầu và ngày hết hạn.");
        }
        var overlapping = jdbc.queryForObject("""
                SELECT COUNT(*) FROM employee_contracts WHERE employee_id=?
                AND (CAST(? AS DATE) IS NULL OR starts_on<=?)
                AND (COALESCE(terminated_on, ends_on) IS NULL OR COALESCE(terminated_on, ends_on)>=?)
                """, Integer.class, employeeId, input.endsOn(), input.endsOn(), input.startsOn());
        if (overlapping != null && overlapping > 0) {
            throw ApiException.conflict("CONTRACT_OVERLAP", "Đã có hợp đồng giao ngày với khoảng hiệu lực này.");
        }
        String id = Ids.next("contract");
        jdbc.update("INSERT INTO employee_contracts(id,employee_id,contract_number,contract_type,starts_on,ends_on,version) VALUES (?,?,?,?,?,?,1)",
                id, employeeId, number, type, input.startsOn(), input.endsOn());
        audit.record("hr.contract.created", "Ghi nhận hợp đồng", employeeId, actor.id(),
                null, Map.of("contractId", id), null);
        return new Contract(id, number, type, input.startsOn(), input.endsOn(), null, 1);
    }

    @PostMapping("/contracts/{contractId}/terminate")
    @Transactional
    public Contract terminate(@PathVariable String employeeId, @PathVariable String contractId,
                              @RequestBody Termination input) {
        var actor = CurrentUser.require();
        actor.requireAdmin();
        requireEmployee(employeeId, true);
        Contract record = contracts(employeeId).stream().filter(c -> c.id().equals(contractId)).findFirst()
                .orElseThrow(() -> ApiException.notFound("hợp đồng"));
        requireVersion(input.version(), record.version());
        if (record.terminatedOn() != null) {
            throw ApiException.conflict("CONTRACT_TERMINATED", "Hợp đồng đã được ghi nhận chấm dứt.");
        }
        if (input.date() == null || input.date().isBefore(record.startsOn())
                || (record.endsOn() != null && input.date().isAfter(record.endsOn()))) {
            throw ApiException.badRequest("INVALID_CONTRACT_DATES", "Ngày chấm dứt phải nằm trong thời hạn hợp đồng.");
        }
        String reason = required(input.reason(), 500, "Lý do chấm dứt");
        jdbc.update("UPDATE employee_contracts SET terminated_on=?,version=version+1 WHERE id=?", input.date(), contractId);
        audit.record("hr.contract.terminated", "Chấm dứt hợp đồng", employeeId, actor.id(),
                Map.of("contractId", contractId), Map.of("contractId", contractId, "terminatedOn", input.date()), reason);
        return new Contract(record.id(), record.number(), record.type(), record.startsOn(),
                record.endsOn(), input.date(), record.version() + 1);
    }

    private void requireEmployee(String employeeId, boolean lock) {
        // Serialize changes for the same employee, including checks for overlapping dates.
        String table = lock ? "users WITH (UPDLOCK,HOLDLOCK)" : "users";
        var employees = jdbc.queryForList("SELECT archived_at FROM " + table + " WHERE id=? AND role='user'", employeeId);
        if (employees.isEmpty()) throw ApiException.notFound("nhân viên");
        if (lock && employees.getFirst().get("archived_at") != null) {
            throw ApiException.conflict("EMPLOYEE_ARCHIVED", "Hồ sơ đã lưu trữ chỉ có thể xem.");
        }
    }

    private Contact contact(String employeeId) {
        return jdbc.query("SELECT contact_name,relationship,phone,version FROM employee_emergency_contacts WHERE employee_id=?",
                (rs, row) -> new Contact(rs.getNString(1), rs.getNString(2), rs.getNString(3), rs.getInt(4)), employeeId)
                .stream().findFirst().orElse(null);
    }

    private List<Contract> contracts(String employeeId) {
        return jdbc.query("""
                SELECT id,contract_number,contract_type,starts_on,ends_on,terminated_on,version
                FROM employee_contracts WHERE employee_id=? ORDER BY starts_on DESC,id
                """, (rs, row) -> new Contract(rs.getString(1), rs.getNString(2), rs.getNString(3),
                rs.getObject(4, LocalDate.class), rs.getObject(5, LocalDate.class),
                rs.getObject(6, LocalDate.class), rs.getInt(7)), employeeId);
    }

    private static void requireVersion(Integer provided, int expected) {
        if (provided == null || provided != expected) {
            throw ApiException.conflict("STALE_VERSION", "Dữ liệu đã thay đổi. Tải lại trước khi lưu.");
        }
    }

    private static String required(String value, int max, String label) {
        if (value == null || value.isBlank() || value.strip().length() > max) {
            throw ApiException.badRequest("INVALID_HR_DATA", label + " là bắt buộc và tối đa " + max + " ký tự.");
        }
        return value.strip();
    }
}

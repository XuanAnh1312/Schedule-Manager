package org.dacnpm.schedulemanager.common;

import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.LinkedHashMap;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.dao.DataIntegrityViolationException;

/**
 * REST controller cho quản lý nhân viên và tổ chức (A-04).
 * Tất cả actor ID lấy từ JWT, không tin client-supplied userId (AC-11).
 *
 * <p>Admin: CRUD nhân viên, xem danh mục tổ chức.
 * Employee: xem và cập nhật thông tin cá nhân của chính mình qua /api/my/profile.
 */
@RestController
@Profile("sqlserver")
public class WorkspaceDirectory {
    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwords;
    private final AuditTrail audit;
    private final Clock clock;

    public WorkspaceDirectory(JdbcTemplate jdbc, PasswordEncoder passwords, AuditTrail audit, Clock clock) {
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.audit = audit;
        this.clock = clock;
    }

    /* ═══════════════════════════ ADMIN — Employee CRUD ══════════════════════════ */

    /** GET /api/workspace/employees — danh sách toàn bộ nhân viên (admin only). */
    @GetMapping("/api/workspace/employees")
    public List<Map<String, Object>> employees() {
        CurrentUser.require().requireAdmin();
        return jdbc.queryForList("""
                SELECT id, username, full_name AS fullName, employee_code AS employeeCode,
                       level_id AS levelId, status, branch_id AS branchId,
                       employee_type_id AS employeeTypeId, group_id AS groupId,
                       phone, email, join_date AS joinDate, note, department_id AS departmentId,
                       manager_id AS managerId, archived_at AS archivedAt, version
                FROM users WHERE role = 'user' ORDER BY full_name
                """);
    }

    /** GET /api/workspace/employees/{id} — chi tiết 1 nhân viên (admin only). */
    @GetMapping("/api/workspace/employees/{id}")
    public Map<String, Object> employee(@PathVariable String id) {
        CurrentUser.require().requireAdmin();
        var rows = jdbc.queryForList("""
                SELECT id, username, full_name AS fullName, employee_code AS employeeCode,
                       level_id AS levelId, status, branch_id AS branchId,
                       employee_type_id AS employeeTypeId, group_id AS groupId,
                       phone, email, join_date AS joinDate, note, department_id AS departmentId,
                       manager_id AS managerId, archived_at AS archivedAt, birth_date AS birthDate, address,
                       version, created_at AS createdAt, updated_at AS updatedAt
                FROM users WHERE id = ? AND role = 'user'
                """, id);
        if (rows.isEmpty()) throw ApiException.notFound("nhân viên");
        return rows.get(0);
    }

    public record EmployeeInput(
            String employeeCode, String username, String password,
            String fullName, String levelId, String status,
            String branchId, String employeeTypeId, String groupId,
            String phone, String email, String joinDate, String note,
            String departmentId, String managerId, Integer version) {}

    @GetMapping("/api/workspace/employees/page")
    public Map<String,Object> page(@RequestParam(defaultValue="") String q,
            @RequestParam(defaultValue="") String status, @RequestParam(defaultValue="") String branchId,
            @RequestParam(defaultValue="0") int page, @RequestParam(defaultValue="20") int size) {
        CurrentUser.require().requireAdmin();
        if(page<0||page>100000||size<1||size>100||q.length()>100)throw ApiException.badRequest("INVALID_PAGE","Bộ lọc hoặc trang không hợp lệ.");
        String where=" WHERE role='user' AND (?='' OR full_name LIKE ? OR employee_code LIKE ?) AND (?='' OR status=?) AND (?='' OR branch_id=?)";
        Object[] args={q,"%"+q+"%","%"+q+"%",status,status,branchId,branchId};
        var params=new java.util.ArrayList<Object>(java.util.Arrays.asList(args));params.add(page*size);params.add(size);
        return Map.of("items",jdbc.queryForList("SELECT id,username,full_name AS fullName,employee_code AS employeeCode,level_id AS levelId,status,branch_id AS branchId,employee_type_id AS employeeTypeId,group_id AS groupId,phone,email,join_date AS joinDate,note,department_id AS departmentId,manager_id AS managerId,archived_at AS archivedAt,version FROM users"+where+" ORDER BY full_name,id OFFSET ? ROWS FETCH NEXT ? ROWS ONLY",params.toArray()),
            "total",jdbc.queryForObject("SELECT COUNT(*) FROM users"+where,Integer.class,args),"page",page,"size",size,
            "employeeHrAvailable",true);
    }

    /** POST /api/workspace/employees — tạo nhân viên mới (admin only). */
    @PostMapping("/api/workspace/employees")
    @org.springframework.web.bind.annotation.ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    @Transactional
    public Map<String, String> create(@RequestBody EmployeeInput in) {
        CurrentUser actor = CurrentUser.require();
        actor.requireAdmin();
        validate(in);
        if (in.password() == null || in.password().length() < 8 || in.password().getBytes(java.nio.charset.StandardCharsets.UTF_8).length>72)
            throw ApiException.badRequest("INVALID_PASSWORD", "Mật khẩu cần ít nhất 8 ký tự.");
        String id = Ids.next("usr");
        try {
            jdbc.update("""
                    INSERT INTO users(id, employee_code, username, password_hash, full_name, role,
                                      level_id, status, branch_id, employee_type_id, group_id,
                                      phone, email, join_date, note)
                    VALUES(?,?,?,?,?,'user',?,?,?,?,?,?,?,?,?)
                    """,
                    id, in.employeeCode(), in.username(), passwords.encode(in.password()),
                    in.fullName(), in.levelId(), in.status(),
                    in.branchId(), in.employeeTypeId(), in.groupId(),
                    in.phone(), in.email(),
                    in.joinDate() != null ? java.sql.Date.valueOf(in.joinDate()) : null,
                    in.note());
        } catch (DataIntegrityViolationException e) {
            throw ApiException.conflict("EMPLOYEE_CONFLICT", "Mã/tài khoản đã tồn tại hoặc danh mục không hợp lệ.");
        }
        validateManager(id,in.managerId());
        jdbc.update("UPDATE users SET department_id=?,manager_id=? WHERE id=?",
                employeeDepartment(in, null),in.managerId(),id);
        audit.record("employee_create", "Tạo nhân viên", id, actor.id(), null,
                employee(id), null);
        return Map.of("id", id);
    }

    /** PUT /api/workspace/employees/{id} — cập nhật thông tin nhân viên (admin only). */
    @PutMapping("/api/workspace/employees/{id}")
    @Transactional
    public Map<String, String> update(@PathVariable String id, @RequestBody EmployeeInput in) {
        CurrentUser actor = CurrentUser.require();
        actor.requireAdmin();
        validate(in);
        jdbc.queryForList("SELECT id FROM users WITH (UPDLOCK,HOLDLOCK) WHERE id=?",id);
        var before=employee(id);
        validateManager(id,in.managerId());
        if(in.version()!=null && ((Number)before.get("version")).intValue()!=in.version())throw ApiException.conflict("STALE_EMPLOYEE","Hồ sơ đã thay đổi. Vui lòng tải lại.");
        if(before.get("archivedAt")!=null && "active".equals(in.status()))throw ApiException.conflict("EMPLOYEE_ARCHIVED","Hồ sơ đã lưu trữ không được kích hoạt lại bằng thao tác sửa.");
        try {
            jdbc.update("""
                    UPDATE users
                    SET employee_code = ?, username = ?, full_name = ?, level_id = ?, status = ?,
                        branch_id = ?, employee_type_id = ?, group_id = ?,
                        phone = ?, email = ?, join_date = ?, note = ?,
                        department_id=?,manager_id=?,version=version+1,updated_at = SYSUTCDATETIME()
                    WHERE id = ? AND role = 'user'
                    """,
                    in.employeeCode(), in.username(), in.fullName(), in.levelId(), in.status(),
                    in.branchId(), in.employeeTypeId(), in.groupId(),
                    in.phone(), in.email(),
                    in.joinDate() != null ? java.sql.Date.valueOf(in.joinDate()) : null,
                    in.note(), employeeDepartment(in, (String) before.get("departmentId")),in.managerId(),id);
        } catch (DataIntegrityViolationException e) {
            throw ApiException.conflict("EMPLOYEE_CONFLICT", "Mã/tài khoản đã tồn tại hoặc danh mục không hợp lệ.");
        }
        audit.record("employee_update", "Cập nhật nhân viên", id, actor.id(),
                before, employee(id), null);
        return Map.of("id", id);
    }

    private String employeeDepartment(EmployeeInput in, String previous) {
        var type = jdbc.queryForList("SELECT name FROM dbo.employee_types WHERE id=?", String.class,
                in.employeeTypeId()).stream().findFirst().orElse("");
        if ("Toàn thời gian".equals(type)) return in.departmentId();
        if ("Bán thời gian".equals(type)) {
            return jdbc.queryForList("SELECT id FROM dbo.departments WHERE name=N'Vận hành'", String.class)
                    .stream().findFirst().orElseThrow(() -> ApiException.conflict(
                            "OPERATIONS_DEPARTMENT_MISSING", "Cần có bộ phận Vận hành để lưu nhân viên bán thời gian."));
        }
        return previous;
    }

    private static void validate(EmployeeInput in) {
        if (in.employeeCode() == null || in.employeeCode().isBlank() || in.employeeCode().length() > 20
                || in.username() == null || in.username().isBlank() || in.username().length() > 30
                || in.fullName() == null || in.fullName().isBlank() || in.fullName().length() > 100
                || !List.of("active", "inactive").contains(in.status() == null ? "" : in.status()))
            throw ApiException.badRequest("INVALID_EMPLOYEE",
                    "Kiểm tra mã nhân viên, tài khoản, họ tên và trạng thái.");
        if((in.phone()!=null&&in.phone().length()>30)||(in.email()!=null&&(in.email().length()>254||!in.email().matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+")))||(in.note()!=null&&in.note().length()>1000))
            throw ApiException.badRequest("INVALID_EMPLOYEE","Kiểm tra số điện thoại, email và ghi chú.");
        try { if(in.joinDate()!=null)java.time.LocalDate.parse(in.joinDate()); }
        catch(java.time.DateTimeException e){throw ApiException.badRequest("INVALID_DATE","Ngày vào làm không hợp lệ.");}
    }

    private void validateManager(String id,String managerId) {
        if(managerId==null)return;
        String current=managerId;var seen=new java.util.HashSet<String>();seen.add(id);
        while(current!=null){
            if(!seen.add(current))throw ApiException.badRequest("MANAGER_CYCLE","Quan hệ quản lý tạo vòng lặp.");
            var rows=jdbc.queryForList("SELECT manager_id FROM users WHERE id=? AND status='active' AND archived_at IS NULL",current);
            if(rows.isEmpty())throw ApiException.badRequest("INVALID_MANAGER","Người quản lý phải là tài khoản đang hoạt động.");
            current=(String)rows.get(0).get("manager_id");
        }
    }

    public record ArchiveInput(String reason,Integer version) {}
    @PostMapping("/api/workspace/employees/{id}/archive") @Transactional
    public Map<String,String> archive(@PathVariable String id,@RequestBody ArchiveInput in) {
        var actor=CurrentUser.require();actor.requireAdmin();jdbc.queryForList("SELECT id FROM users WITH (UPDLOCK,HOLDLOCK) WHERE id=?",id);var before=employee(id);
        if(in.reason()==null||in.reason().trim().length()<5)throw ApiException.badRequest("REASON_REQUIRED","Nhập lý do lưu trữ ít nhất 5 ký tự.");
        if(in.version()==null||((Number)before.get("version")).intValue()!=in.version())throw ApiException.conflict("STALE_EMPLOYEE","Hồ sơ đã thay đổi. Vui lòng tải lại.");
        Integer future=jdbc.queryForObject("SELECT COUNT(*) FROM assignments a JOIN shifts s ON s.id=a.shift_id WHERE a.user_id=? AND a.status='confirmed' AND s.cancelled_at IS NULL AND s.shift_date>=?",Integer.class,id,BusinessTime.today(java.time.Clock.systemUTC()));
        if(future>0)throw ApiException.conflict("FUTURE_ASSIGNMENTS","Cần xử lý các phân công tương lai trước khi lưu trữ.");
        jdbc.update("UPDATE users SET status='inactive',archived_at=SYSUTCDATETIME(),version=version+1,updated_at=SYSUTCDATETIME() WHERE id=?",id);
        audit.record("employee_archive","Lưu trữ nhân viên",id,actor.id(),before,employee(id),in.reason());return Map.of("id",id);
    }

    /* ═══════════════════════════ ADMIN — Catalog ═══════════════════════════════ */

    /**
     * GET /api/workspace/catalog — danh mục levels, branches, employee_types, work_groups
     * dùng để điền vào form tạo/sửa nhân viên (admin only).
     */
    @GetMapping("/api/workspace/catalog")
    public Map<String, Object> catalog() {
        CurrentUser.require().requireAdmin();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("levels", jdbc.queryForList(
                "SELECT id, name, color, sort_order AS sortOrder FROM levels ORDER BY sort_order"));
        result.put("branches", jdbc.queryForList(
                "SELECT id, name FROM locations ORDER BY name"));
        result.put("employeeTypes", jdbc.queryForList(
                "SELECT id, name FROM employee_types ORDER BY name"));
        result.put("groups", jdbc.queryForList(
                "SELECT id, name FROM work_groups ORDER BY name"));
        return result;
    }

    /* ═══════════════════════════ EMPLOYEE — Own Profile ════════════════════════ */

    /**
     * GET /api/my/profile — profile của nhân viên đang đăng nhập (A-03).
     * Actor ID lấy từ JWT.
     */
    @GetMapping("/api/my/profile")
    public Map<String, Object> myProfile() {
        return personalProfile(CurrentUser.require().id());
    }

    private Map<String, Object> personalProfile(String userId) {
        var rows = jdbc.queryForList("""
                SELECT u.id, u.username, u.full_name AS fullName, u.employee_code AS employeeCode,
                       u.level_id AS levelId, u.status, u.branch_id AS branchId,
                       u.employee_type_id AS employeeTypeId, u.group_id AS groupId,
                       u.phone, u.email, u.join_date AS joinDate, u.note, u.version,
                       u.birth_date AS birthDate, u.address,
                       l.name AS levelName, b.name AS branchName, d.name AS departmentName,
                       g.name AS groupName, m.full_name AS managerName
                FROM users u
                LEFT JOIN levels l ON l.id=u.level_id
                LEFT JOIN locations b ON b.id=u.branch_id
                LEFT JOIN departments d ON d.id=u.department_id
                LEFT JOIN work_groups g ON g.id=u.group_id
                LEFT JOIN users m ON m.id=u.manager_id
                WHERE u.id = ?
                """, userId);
        if (rows.isEmpty())
            throw new ApiException(org.springframework.http.HttpStatus.UNAUTHORIZED,
                    "UNAUTHORIZED", "Tài khoản không còn tồn tại.");
        return rows.get(0);
    }

    public record PersonalInput(String fullName, String phone, String email,
                                String address, LocalDate birthDate, Integer version) {}

    @PutMapping("/api/my/profile")
    @Transactional
    public Map<String, Object> updateMyProfile(@RequestBody PersonalInput input) {
        var actor = CurrentUser.require();
        String fullName = clean(input.fullName());
        String phone = clean(input.phone());
        String email = clean(input.email());
        String address = clean(input.address());
        if (fullName == null || fullName.length() > 100)
            throw ApiException.badRequest("INVALID_PROFILE", "Họ tên cần từ 1 đến 100 ký tự.");
        if (phone != null && (phone.length() > 30 || !phone.matches("\\+?[0-9][0-9 .()-]*")))
            throw ApiException.badRequest("INVALID_PROFILE", "Số điện thoại không hợp lệ.");
        if (email != null && (email.length() > 254 || !email.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+")))
            throw ApiException.badRequest("INVALID_PROFILE", "Email liên hệ không hợp lệ.");
        if (address != null && address.length() > 500)
            throw ApiException.badRequest("INVALID_PROFILE", "Địa chỉ tối đa 500 ký tự.");
        if (input.birthDate() != null && (input.birthDate().getYear() < 1
                || input.birthDate().isAfter(BusinessTime.today(clock))))
            throw ApiException.badRequest("INVALID_PROFILE", "Ngày sinh không hợp lệ.");
        if (input.version() == null)
            throw ApiException.badRequest("VERSION_REQUIRED", "Vui lòng tải lại hồ sơ trước khi lưu.");

        int changed = jdbc.update("""
                UPDATE users SET full_name=?, phone=?, email=?, address=?, birth_date=?,
                    version=version+1, updated_at=SYSUTCDATETIME()
                WHERE id=? AND version=? AND status='active' AND archived_at IS NULL
                """, fullName, phone, email, address, input.birthDate(), actor.id(), input.version());
        if (changed == 0)
            throw ApiException.conflict("STALE_EMPLOYEE", "Hồ sơ đã thay đổi. Vui lòng tải lại.");
        audit.record("profile_update", "Cập nhật hồ sơ cá nhân", actor.id(), actor.id(), null, null, null);
        return personalProfile(actor.id());
    }

    private static String clean(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }
}

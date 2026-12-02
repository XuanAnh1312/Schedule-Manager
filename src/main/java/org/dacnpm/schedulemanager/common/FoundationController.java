package org.dacnpm.schedulemanager.common;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Set;
import org.springframework.context.annotation.Profile;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** Admin-only catalog maintenance and system audit management. */
@RestController
@Profile("sqlserver")
public class FoundationController {
    private final JdbcTemplate jdbc;
    private final AuditTrail audit;
    public FoundationController(JdbcTemplate jdbc, AuditTrail audit) { this.jdbc=jdbc; this.audit=audit; }

    @GetMapping("/api/audit")
    public Map<String,Object> audit(@RequestParam(defaultValue="0") int page,
            @RequestParam(defaultValue="30") int size, @RequestParam(defaultValue="") String eventType) {
        CurrentUser.require().requireAdmin();
        if(page<0||page>100000||size<1||size>100)throw ApiException.badRequest("INVALID_PAGE","Trang hoặc số dòng không hợp lệ.");
        String filter=" WHERE (?='' OR event_type=?)";
        var items=jdbc.queryForList("SELECT id,event_type AS eventType,title,detail,actor_id AS actorId,actor_name AS actorName,occurred_at AS occurredAt,before_json AS beforeJson,after_json AS afterJson,reason FROM history"+filter+" ORDER BY occurred_at DESC,id OFFSET ? ROWS FETCH NEXT ? ROWS ONLY",eventType,eventType,page*size,size);
        return Map.of("items",items,"references",auditReferences(items),
            "total",jdbc.queryForObject("SELECT COUNT(*) FROM history"+filter,Integer.class,eventType,eventType),"page",page,"size",size);
    }

    @DeleteMapping("/api/audit/all")
    public Map<String, Integer> deleteAllAudit() {
        CurrentUser.require().requireAdmin();
        return Map.of("deleted", jdbc.update("DELETE FROM dbo.history"));
    }

    @DeleteMapping("/api/audit/range")
    public Map<String, Integer> deleteAuditRange(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime to) {
        CurrentUser.require().requireAdmin();
        if (to.isBefore(from) || from.getYear() < 1 || to.getYear() > 9998) {
            throw ApiException.badRequest("INVALID_AUDIT_RANGE", "Khoảng thời gian xóa không hợp lệ.");
        }
        ZoneId vietnam = ZoneId.of("Asia/Ho_Chi_Minh");
        LocalDateTime startUtc = from.atZone(vietnam).withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
        LocalDateTime endUtc = to.truncatedTo(java.time.temporal.ChronoUnit.MINUTES).plusMinutes(1)
                .atZone(vietnam).withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
        return Map.of("deleted", jdbc.update(
                "DELETE FROM dbo.history WHERE occurred_at >= ? AND occurred_at < ?", startUtc, endUtc));
    }

    private Map<String,String> auditReferences(List<Map<String,Object>> items) {
        var ids=new LinkedHashSet<String>();
        var pattern=java.util.regex.Pattern.compile("\\b(?:usr|shift|plan|period|grp|dept|loc|lvl|pos|cert|skill|etype|series|assignment|reg)_[A-Za-z0-9_-]+\\b");
        for(var item:items)for(String field:List.of("detail","beforeJson","afterJson","reason")){
            Object value=item.get(field);
            if(value!=null){
                var matcher=pattern.matcher(value.toString());
                while(matcher.find())ids.add(matcher.group());
            }
        }
        Map<String,String> names=new LinkedHashMap<>();
        resolveAuditReferences(ids,names,"users","id","full_name");
        resolveAuditReferences(ids,names,"periods","id","name");
        resolveAuditReferences(ids,names,"schedule_plans","id","name");
        resolveAuditReferences(ids,names,"shifts","id","CONCAT(name, N' · ', CONVERT(varchar(10),shift_date,103))");
        resolveAuditReferences(ids,names,"work_groups","id","name");
        resolveAuditReferences(ids,names,"departments","id","name");
        resolveAuditReferences(ids,names,"locations","id","name");
        resolveAuditReferences(ids,names,"levels","id","name");
        resolveAuditReferences(ids,names,"employee_types","id","name");
        return names;
    }

    private void resolveAuditReferences(Set<String> ids,Map<String,String> names,String table,String id,String label) {
        var values=new java.util.ArrayList<>(ids);
        for(int start=0;start<values.size();start+=500){
            var batch=values.subList(start,Math.min(start+500,values.size()));
            String placeholders=String.join(",",java.util.Collections.nCopies(batch.size(),"?"));
            jdbc.query("SELECT "+id+", "+label+" FROM "+table+" WHERE "+id+" IN ("+placeholders+")",
                    rs->{names.put(rs.getString(1),rs.getString(2));},batch.toArray());
        }
    }
    public record LevelInput(String name,String description,String color,Integer order) {}
    @PostMapping("/api/workspace/levels")
    @org.springframework.web.bind.annotation.ResponseStatus(org.springframework.http.HttpStatus.CREATED) @Transactional
    public Map<String,String> createLevel(@RequestBody LevelInput in) {
        var actor=CurrentUser.require();actor.requireAdmin();validate(in);String id=Ids.next("lvl");
        jdbc.update("INSERT INTO levels(id,name,description,color,sort_order) VALUES(?,?,?,?,?)",id,in.name(),in.description(),in.color(),in.order());
        audit.record("level_create","Tạo Level",id,actor.id(),null,in,null);return Map.of("id",id);
    }
    @PutMapping("/api/workspace/levels/{id}") @Transactional
    public Map<String,String> updateLevel(@PathVariable String id,@RequestBody LevelInput in) {
        var actor=CurrentUser.require();actor.requireAdmin();validate(in);
        var before=jdbc.queryForList("SELECT * FROM levels WHERE id=?",id);
        if(before.isEmpty())throw ApiException.notFound("Level");
        jdbc.update("UPDATE levels SET name=?,description=?,color=?,sort_order=? WHERE id=?",in.name(),in.description(),in.color(),in.order(),id);
        audit.record("level_update","Sửa Level",id,actor.id(),before.get(0),in,null);return Map.of("id",id);
    }
    @DeleteMapping("/api/workspace/levels/{id}") @Transactional
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    public void deleteLevel(@PathVariable String id) {
        var actor=CurrentUser.require();actor.requireAdmin();var before=jdbc.queryForList("SELECT * FROM levels WHERE id=?",id);
        if(before.isEmpty())throw ApiException.notFound("Level");
        jdbc.update("DELETE FROM levels WHERE id=?",id);
        audit.record("level_delete","Xóa Level chưa sử dụng",id,actor.id(),before.get(0),null,null);
    }
    private static void validate(LevelInput in) {
        if(in.name()==null||in.name().isBlank()||in.name().length()>100||in.color()==null||!in.color().matches("#[0-9A-Fa-f]{6}")||in.order()==null||in.order()<0
            ||(in.description()!=null&&in.description().length()>500))throw ApiException.badRequest("INVALID_LEVEL","Kiểm tra tên, màu #RRGGBB, thứ tự và mô tả Level.");
    }
    @ExceptionHandler(org.springframework.dao.DataIntegrityViolationException.class)
    public org.springframework.http.ResponseEntity<Map<String,Object>> conflict() {
        return org.springframework.http.ResponseEntity.status(409).body(Map.of("code","CATALOG_CONFLICT","error","Tên/thứ tự đã tồn tại hoặc danh mục đang được sử dụng."));
    }
}

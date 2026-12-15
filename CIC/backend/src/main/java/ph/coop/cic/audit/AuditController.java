package ph.coop.cic.audit;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** The audit log, newest first, for administrators: who did what, when, from where, before and after, and why. */
@RestController
public class AuditController {

    private final JdbcTemplate jdbc;

    AuditController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/api/audit")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, Object> list(@RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        size = Math.max(1, Math.min(size, 200));
        String where = "";
        List<Object> args = new ArrayList<>();
        if (!q.isBlank()) {
            where = " WHERE username ILIKE ? OR action ILIKE ? OR entity_ref ILIKE ? OR new_value ILIKE ? OR reason ILIKE ?";
            for (int i = 0; i < 5; i++) args.add("%" + q.trim() + "%");
        }
        long total = jdbc.queryForObject("SELECT COUNT(*) FROM cic_audit_log" + where, Long.class, args.toArray());
        args.add(size);
        args.add(Math.max(0, page) * size);
        List<Map<String, Object>> items = jdbc.queryForList("SELECT id, at, username, action, entity, entity_ref, old_value, new_value, reason, ip FROM cic_audit_log" + where
            + " ORDER BY id DESC LIMIT ? OFFSET ?", args.toArray()).stream().map((r) -> {
                Map<String, Object> m = new LinkedHashMap<>(r);
                m.put("at", r.get("at").toString());
                return m;
            }).toList();
        return Map.of("total", total, "items", items);
    }
}

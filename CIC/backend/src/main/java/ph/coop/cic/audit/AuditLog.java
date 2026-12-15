package ph.coop.cic.audit;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/** The one way to write the audit log (insert-only: the database refuses an update or delete). Stamped to the millisecond, with the address the request came from. */
public final class AuditLog {
    private AuditLog() {}

    public static void write(JdbcTemplate jdbc, String user, String action, String entity, String ref, String oldValue, String newValue, String reason) {
        jdbc.update("INSERT INTO cic_audit_log (username, action, entity, entity_ref, old_value, new_value, reason, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            user, action, entity, ref, oldValue, newValue, reason, ip());
    }

    private static String ip() {
        if (!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes a)) return null;
        HttpServletRequest r = a.getRequest();
        return r.getRemoteAddr();
    }
}

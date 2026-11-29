package ph.coop.core.organization;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;

/**
 * Whether offices are shown to administrators and staff (setting {@code organization.offices_shown} in {@code ecis_setting}, off by default). A super administrator
 * always sees them and alone decides: the Offices card and screen, the Office field of the member profile and of a user's settings. It only decides what the
 * screens show; a member still gets office 1 when none is chosen. Changed with a reason, audited {@code office.visibility}. {@code /api/me} carries it as
 * {@code officesShown}.
 */
@RestController
public class OfficeVisibility {

    static final String KEY = "organization.offices_shown";

    public record Visibility(boolean shown) {}

    public record Change(Boolean shown, String reason) {}

    private final JdbcTemplate jdbc;
    private final Db db;

    OfficeVisibility(JdbcTemplate jdbc, Db db) {
        this.jdbc = jdbc;
        this.db = db;
    }

    /** Off unless a super administrator switched it on (or the settings table does not exist yet). */
    public boolean shown() {
        if (!db.tableExists("ecis_setting")) return false;
        List<String> v = jdbc.queryForList("SELECT setting_value FROM ecis_setting WHERE setting_key = ?", String.class, KEY);
        return !v.isEmpty() && "true".equals(v.get(0));
    }

    @GetMapping("/api/admin/offices/visibility")
    @PreAuthorize("hasRole('ADMIN')")
    public Visibility get() {
        return new Visibility(shown());
    }

    @PutMapping("/api/admin/offices/visibility")
    @PreAuthorize("hasRole('SUPERADMIN')")
    public Visibility set(@RequestBody Change c, Authentication auth) {
        if (!db.allTablesExist("ecis_setting", "ecis_audit_log")) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("showing offices"));
        if (c == null || c.shown() == null)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Say whether offices are shown to administrators and staff (on or off); nothing was changed.");
        if (c.reason() == null || c.reason().trim().length() < 3)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give a reason for the change (at least 3 characters); it is kept in the audit log. Nothing was changed.");
        boolean before = shown();
        db.upsert("ecis_setting", Map.of("setting_key", KEY), new LinkedHashMap<>(Map.of("setting_value", Boolean.toString(c.shown()), "updated_by", auth.getName())));
        jdbc.update("UPDATE ecis_setting SET updated_at = NOW() WHERE setting_key = ?", KEY);
        AuditLog.write(jdbc, auth.getName(), "office.visibility", "setting", KEY, Boolean.toString(before), Boolean.toString(c.shown()), c.reason().trim());
        return get();
    }
}

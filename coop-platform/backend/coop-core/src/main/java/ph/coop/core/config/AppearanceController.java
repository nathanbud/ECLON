package ph.coop.core.config;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;

/**
 * The cooperative's default colour theme (setting {@code appearance.default_theme} in {@code ecis_setting}, green when none is set). Anyone may read it, also before
 * signing in (the sign-in screen uses it); only an administrator changes it, audited {@code appearance.default_theme}. Each person may still pick their own colour in
 * the side menu; that choice stays on their computer.
 */
@RestController
public class AppearanceController {

    static final String KEY = "appearance.default_theme";
    /** The colours the screens offer (apps/desktop/src/accents.ts). */
    static final List<String> THEMES = List.of("green", "blue", "teal", "purple", "rose", "graphite");
    static final String DEFAULT = "green";

    public record Appearance(String defaultTheme) {}

    public record Change(String theme) {}

    private final JdbcTemplate jdbc;
    private final Db db;

    AppearanceController(JdbcTemplate jdbc, Db db) {
        this.jdbc = jdbc;
        this.db = db;
    }

    /** The stored value when it is one of the offered colours, else green. */
    static String known(String stored) {
        return stored != null && THEMES.contains(stored.trim()) ? stored.trim() : DEFAULT;
    }

    @GetMapping("/api/public/appearance")
    public Appearance get() {
        if (!db.tableExists("ecis_setting")) return new Appearance(DEFAULT);
        List<String> v = jdbc.queryForList("SELECT setting_value FROM ecis_setting WHERE setting_key = ?", String.class, KEY);
        return new Appearance(known(v.isEmpty() ? null : v.get(0)));
    }

    @PutMapping("/api/admin/appearance")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public Appearance set(@RequestBody Change c, Authentication auth) {
        if (!db.allTablesExist("ecis_setting", "ecis_audit_log")) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("the default colour theme"));
        String theme = c == null || c.theme() == null ? "" : c.theme().trim();
        if (!THEMES.contains(theme))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "\"" + theme + "\" is not one of the colour themes (" + String.join(", ", THEMES) + "), so the default was not changed. Choose one from the side menu.");
        String before = get().defaultTheme();
        if (before.equals(theme)) return new Appearance(theme);
        db.upsert("ecis_setting", Map.of("setting_key", KEY), new LinkedHashMap<>(Map.of("setting_value", theme, "updated_by", auth.getName())));
        jdbc.update("UPDATE ecis_setting SET updated_at = NOW() WHERE setting_key = ?", KEY);
        AuditLog.write(jdbc, auth.getName(), "appearance.default_theme", "setting", KEY, before, theme, "Default colour theme for everyone");
        return new Appearance(theme);
    }
}

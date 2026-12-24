package ph.coop.cic.security;

import static ph.coop.cic.web.ApiErrors.bad;
import static ph.coop.cic.web.ApiErrors.conflict;
import static ph.coop.cic.web.ApiErrors.forbidden;
import static ph.coop.cic.web.ApiErrors.notFound;

import jakarta.servlet.http.HttpServletRequest;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import ph.coop.cic.audit.AuditLog;

/**
 * The CIC app's own people: administrators (people, settings, the CIC key) and CIC officers (imports and every step of a batch). The first administrator is made once, from
 * this computer or with the setup code from the server log, while there is nobody yet; after that an administrator adds people with a temporary password they must change at first sign-in.
 */
@RestController
public class UserController {

    public static final List<String> ROLES = List.of("ADMIN", "CIC_OFFICER");
    static final int MIN_PASSWORD = 10;

    public record Setup(String username, String fullName, String password, String setupCode) {}

    public record NewUser(String username, String fullName, String role, String temporaryPassword) {}

    public record Switch(boolean enabled, String reason) {}

    public record Reset(String temporaryPassword, String reason) {}

    public record RoleChange(String role, String reason) {}

    public record PasswordChange(String current, String next) {}

    private static final Logger log = LoggerFactory.getLogger(UserController.class);

    /** New at every start: whoever can read the server log may make the first administrator (in Docker no request comes from loopback). */
    private final String setupCode = UUID.randomUUID().toString();

    private final JdbcTemplate jdbc;
    private final PasswordEncoder encoder;

    UserController(JdbcTemplate jdbc, PasswordEncoder encoder) {
        this.jdbc = jdbc;
        this.encoder = encoder;
    }

    private static Timestamp now() {
        return Timestamp.valueOf(LocalDateTime.now());
    }

    @GetMapping("/api/version")
    public Map<String, Object> version() {
        return Map.of("app", "CIC Submission", "version", "0.1.0");
    }

    // ---- first run ------------------------------------------------------------------------------------------------------

    private long count() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM cic_user", Long.class);
    }

    String setupCode() {
        return setupCode;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void tellSetupCode() {
        if (count() == 0) log.info("There are no users yet. Setup code for the first administrator: {}", setupCode);
    }

    @GetMapping("/api/setup")
    public Map<String, Object> setupNeeded(HttpServletRequest req) {
        return Map.of("needed", count() == 0, "codeNeeded", !loopback(req.getRemoteAddr()));
    }

    /** The first administrator: only while there is nobody, and only from the computer the server runs on or with the setup code. */
    @PostMapping("/api/setup")
    @Transactional
    public Map<String, Object> setup(@RequestBody Setup in, HttpServletRequest req) {
        if (!loopback(req.getRemoteAddr()) && (in.setupCode() == null || !setupCode.equals(in.setupCode().trim())))
            throw forbidden("The setup code is not right. Copy it from the CIC server's log (docker compose logs server); it changes each time the server starts. Nothing was saved.");
        jdbc.execute("LOCK TABLE cic_user IN EXCLUSIVE MODE");
        if (count() > 0) throw conflict("The CIC app already has its administrator. Sign in, or ask that administrator to add you. Nothing was saved.");
        String username = username(in.username());
        String name = fullName(in.fullName());
        password(in.password());
        jdbc.update("INSERT INTO cic_user (username, full_name, password_hash, role, created_by, created_at, password_changed_at) VALUES (?, ?, ?, 'ADMIN', ?, ?, ?)",
            username, name, encoder.encode(in.password()), username, now(), now());
        AuditLog.write(jdbc, username, "user.setup", "user", username, null, "first administrator " + name, null);
        return Map.of("username", username);
    }

    static boolean loopback(String address) {
        try {
            return address != null && InetAddress.getByName(address).isLoopbackAddress();
        } catch (UnknownHostException e) {
            return false;
        }
    }

    // ---- the person signed in -------------------------------------------------------------------------------------------

    @GetMapping("/api/me")
    public Map<String, Object> me(Authentication auth) {
        Map<String, Object> u = jdbc.queryForMap("SELECT username, full_name, role, must_change_password FROM cic_user WHERE username = ?", auth.getName());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("username", u.get("username"));
        out.put("fullName", u.get("full_name"));
        out.put("role", u.get("role"));
        out.put("admin", "ADMIN".equals(u.get("role")));
        out.put("mustChangePassword", u.get("must_change_password"));
        return out;
    }

    @PostMapping("/api/me/password")
    @Transactional
    public Map<String, Object> changeOwn(@RequestBody PasswordChange in, Authentication auth) {
        String hash = jdbc.queryForObject("SELECT password_hash FROM cic_user WHERE username = ?", String.class, auth.getName());
        if (in.current() == null || !encoder.matches(in.current(), hash)) throw bad("The current password is not right. The password was not changed.");
        password(in.next());
        if (encoder.matches(in.next(), hash)) throw bad("The new password must be different from the current one. The password was not changed.");
        jdbc.update("UPDATE cic_user SET password_hash = ?, must_change_password = false, password_changed_at = ? WHERE username = ?", encoder.encode(in.next()), now(), auth.getName());
        AuditLog.write(jdbc, auth.getName(), "user.password.changed", "user", auth.getName(), null, "own password changed", null);
        return me(auth);
    }

    // ---- administrators: people -------------------------------------------------------------------------------------------

    @GetMapping("/api/users")
    @PreAuthorize("hasRole('ADMIN')")
    public List<Map<String, Object>> list() {
        return jdbc.queryForList("SELECT username, full_name, role, enabled, must_change_password, created_by, created_at, password_changed_at FROM cic_user ORDER BY username")
            .stream().map(UserController::plain).toList();
    }

    @PostMapping("/api/users")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public List<Map<String, Object>> create(@RequestBody NewUser in, Authentication auth) {
        String username = username(in.username());
        String name = fullName(in.fullName());
        String role = role(in.role());
        password(in.temporaryPassword());
        if (jdbc.queryForObject("SELECT COUNT(*) FROM cic_user WHERE lower(username) = lower(?)", Long.class, username) > 0)
            throw conflict("There is already a person with the user name " + username + ". Nothing was saved.");
        jdbc.update("INSERT INTO cic_user (username, full_name, password_hash, role, must_change_password, created_by, created_at) VALUES (?, ?, ?, ?, true, ?, ?)",
            username, name, encoder.encode(in.temporaryPassword()), role, auth.getName(), now());
        AuditLog.write(jdbc, auth.getName(), "user.created", "user", username, null, name + ", " + role, null);
        return list();
    }

    @PostMapping("/api/users/{username}/enabled")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public List<Map<String, Object>> enable(@PathVariable String username, @RequestBody Switch in, Authentication auth) {
        Map<String, Object> u = user(username);
        String reason = reason(in.reason());
        if (!in.enabled() && username.equalsIgnoreCase(auth.getName())) throw conflict("You cannot switch off your own account. Another administrator can. Nothing was changed.");
        if (!in.enabled() && "ADMIN".equals(u.get("role")) && enabledAdmins() <= 1) throw conflict("This is the only administrator still switched on; switching it off would lock everyone out of the settings. Nothing was changed.");
        jdbc.update("UPDATE cic_user SET enabled = ? WHERE username = ?", in.enabled(), u.get("username"));
        AuditLog.write(jdbc, auth.getName(), in.enabled() ? "user.enabled" : "user.disabled", "user", String.valueOf(u.get("username")), String.valueOf(u.get("enabled")), String.valueOf(in.enabled()), reason);
        return list();
    }

    @PostMapping("/api/users/{username}/password")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public List<Map<String, Object>> reset(@PathVariable String username, @RequestBody Reset in, Authentication auth) {
        Map<String, Object> u = user(username);
        String reason = reason(in.reason());
        password(in.temporaryPassword());
        jdbc.update("UPDATE cic_user SET password_hash = ?, must_change_password = true, password_changed_at = ? WHERE username = ?", encoder.encode(in.temporaryPassword()), now(), u.get("username"));
        AuditLog.write(jdbc, auth.getName(), "user.password.reset", "user", String.valueOf(u.get("username")), null, "temporary password given", reason);
        return list();
    }

    @PostMapping("/api/users/{username}/role")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public List<Map<String, Object>> changeRole(@PathVariable String username, @RequestBody RoleChange in, Authentication auth) {
        Map<String, Object> u = user(username);
        String role = role(in.role());
        String reason = reason(in.reason());
        if (role.equals(u.get("role"))) throw conflict(u.get("username") + " already has that role. Nothing was changed.");
        if ("ADMIN".equals(u.get("role")) && Boolean.TRUE.equals(u.get("enabled")) && enabledAdmins() <= 1)
            throw conflict("This is the only administrator still switched on; without one nobody can change the settings. Make another administrator first. Nothing was changed.");
        jdbc.update("UPDATE cic_user SET role = ? WHERE username = ?", role, u.get("username"));
        AuditLog.write(jdbc, auth.getName(), "user.role.changed", "user", String.valueOf(u.get("username")), String.valueOf(u.get("role")), role, reason);
        return list();
    }

    // ---- checks -------------------------------------------------------------------------------------------------------

    private long enabledAdmins() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM cic_user WHERE role = 'ADMIN' AND enabled", Long.class);
    }

    private Map<String, Object> user(String username) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT username, role, enabled FROM cic_user WHERE lower(username) = lower(?)", username);
        if (rows.isEmpty()) throw notFound("There is nobody with the user name " + username + ".");
        return rows.get(0);
    }

    private static String username(String v) {
        String u = v == null ? "" : v.trim();
        if (!u.matches("[A-Za-z0-9._-]{3,60}")) throw bad("The user name must be 3 to 60 letters, digits, dots, hyphens or underscores. Nothing was saved.");
        return u;
    }

    private static String fullName(String v) {
        String n = v == null ? "" : v.trim();
        if (n.isEmpty() || n.length() > 120) throw bad("Give the person's full name (up to 120 characters). Nothing was saved.");
        return n;
    }

    private static String role(String v) {
        if (v == null || !ROLES.contains(v)) throw bad("Choose the role: Administrator or CIC officer. Nothing was saved.");
        return v;
    }

    static void password(String p) {
        if (p == null || p.length() < MIN_PASSWORD) throw bad("The password must be at least " + MIN_PASSWORD + " characters. Nothing was saved.");
        if (p.length() > 72) throw bad("The password can be at most 72 characters. Nothing was saved.");
    }

    private static String reason(String v) {
        String r = v == null ? "" : v.trim();
        if (r.isEmpty()) throw bad("Give the reason for this change; it is kept in the audit log. Nothing was changed.");
        if (r.length() > 500) throw bad("The reason can be at most 500 characters. Nothing was changed.");
        return r;
    }

    static Map<String, Object> plain(Map<String, Object> row) {
        Map<String, Object> out = new LinkedHashMap<>();
        row.forEach((k, v) -> out.put(k, v instanceof Timestamp t ? t.toLocalDateTime().toString() : v instanceof java.util.Date d ? d.toString() : v));
        return out;
    }
}

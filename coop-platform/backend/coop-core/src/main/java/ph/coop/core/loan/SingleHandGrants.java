package ph.coop.core.loan;


import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.audit.AuditLog;import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.db.Db;

/**
 * Who may work alone, step by step, when too few people are present. Each step is one of {@link #STEPS}; an older grant without steps covers them all.
 * <p>
 * Who may take every step of a loan alone. Normally the encoder, the verifier, the approver of an application and the approver and poster of its
 * release voucher must be different people. A system administrator can lift that for one named person (with a reason, audited, never for
 * themselves); the person still needs the legacy access flag for each step. Without the table (V017) nobody is exempt.
 */
@Component
@RestController
@RequestMapping("/api/admin/single-hand-loans")
public class SingleHandGrants {

    /** steps: what this person may do alone (a code of {@link #STEPS} each). */
    public record Grant(String username, String reason, String grantedBy, String grantedAt, List<String> steps) {}

    /** steps: the person's steps after this change (empty takes the exception away); the reason is needed when a step is added. */
    public record Reason(String reason, List<String> steps) {}

    public static final String LOAN_VERIFY = "LOAN_VERIFY";
    public static final String LOAN_APPROVE = "LOAN_APPROVE";
    public static final String RELEASE_APPROVE = "RELEASE_APPROVE";
    public static final String RELEASE_POST = "RELEASE_POST";
    public static final String VOUCHER_APPROVE = "VOUCHER_APPROVE";
    public static final String VOUCHER_POST = "VOUCHER_POST";
    /** The steps whose different-people rule can be lifted, in the order the screen shows them. */
    public static final List<String> STEPS = List.of(LOAN_VERIFY, LOAN_APPROVE, RELEASE_APPROVE, RELEASE_POST, VOUCHER_APPROVE, VOUCHER_POST);

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Clock clock;

    SingleHandGrants(JdbcTemplate jdbc, Db db, Clock clock) {
        this.jdbc = jdbc;
        this.db = db;
        this.clock = clock;
    }

    /** True when the person may take this step alone (a code of {@link #STEPS}). */
    public boolean has(String username, String step) {
        if (username == null || !db.tableExists("ecis_single_hand")) return false;
        List<List<String>> found = jdbc.query("SELECT " + stepsColumn() + " FROM ecis_single_hand WHERE username = ?", (rs, i) -> steps(rs.getString(1)), username);
        return !found.isEmpty() && found.get(0).contains(step);
    }

    /** The steps column (V079); a database without it reads every grant as covering every step. */
    private String stepsColumn() {
        return db.columnExists("ecis_single_hand", "steps") ? "steps" : "NULL";
    }

    /** Stored steps as a list: none stored (an older grant) is every step. */
    static List<String> steps(String stored) {
        if (stored == null) return STEPS;
        return java.util.Arrays.stream(stored.split(",")).map(String::trim).filter(STEPS::contains).toList();
    }

    @GetMapping
    @PreAuthorize("hasRole('ADMIN')")
    List<Grant> list() {
        if (!db.tableExists("ecis_single_hand")) return List.of();
        return jdbc.query("SELECT username, reason, granted_by, granted_at, " + stepsColumn() + " FROM ecis_single_hand ORDER BY username",
            (rs, i) -> new Grant(rs.getString(1), rs.getString(2), rs.getString(3), String.valueOf(rs.getTimestamp(4).toLocalDateTime()), steps(rs.getString(5))));
    }

    @PutMapping("/{username}")
    @PreAuthorize("hasRole('ADMIN')")
    Grant grant(@PathVariable String username, @RequestBody Reason in, Authentication auth) {
        if (in == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose which steps this person may do alone. Nothing was saved.");
        if (!db.tableExists("ecis_single_hand") || !db.columnExists("ecis_single_hand", "steps"))
            throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("letting a person work alone, step by step"));
        List<String> wanted = in.steps() == null ? List.of() : STEPS.stream().filter(in.steps()::contains).toList();
        if (in.steps() != null && wanted.size() != new java.util.HashSet<>(in.steps()).size())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "One of the steps is not one that can be done alone. Nothing was saved. Reload the window and try again.");
        List<String> names = jdbc.queryForList("SELECT AccessUserName FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0", String.class, username);
        if (names.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such enabled user.");
        String name = names.get(0);
        if (name.equalsIgnoreCase(auth.getName())) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "An administrator cannot grant this to themselves.");
        List<Grant> had = jdbc.query("SELECT reason, granted_by, granted_at, steps FROM ecis_single_hand WHERE username = ?",
            (rs, i) -> new Grant(name, rs.getString(1), rs.getString(2), String.valueOf(rs.getTimestamp(3).toLocalDateTime()), steps(rs.getString(4))), name);
        List<String> before = had.isEmpty() ? List.of() : had.get(0).steps();
        boolean adds = wanted.stream().anyMatch((x) -> !before.contains(x));
        String reason = in.reason() == null ? "" : in.reason().trim();
        if (adds && reason.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give the reason for letting this person work alone. Nothing was saved.");
        if (reason.length() > 500) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Shorten the reason to under 500 letters. Nothing was saved.");
        Timestamp at = Timestamp.valueOf(LocalDateTime.now(clock).withNano(0));
        jdbc.update("DELETE FROM ecis_single_hand WHERE username = ?", name);
        AuditLog.write(jdbc, auth.getName(), "loan.single-hand.steps", "ecis_single_hand", name, String.join(",", before), String.join(",", wanted), reason.isEmpty() ? null : reason);
        if (wanted.isEmpty()) return new Grant(name, null, null, null, List.of());
        // a step taken away keeps the reason the remaining ones were given for
        String kept = adds ? reason : had.get(0).reason();
        jdbc.update("INSERT INTO ecis_single_hand (username, reason, granted_by, granted_at, steps) VALUES (?, ?, ?, ?, ?)", name, kept, auth.getName(), at, String.join(",", wanted));
        return new Grant(name, kept, auth.getName(), String.valueOf(at.toLocalDateTime()), wanted);
    }

    @DeleteMapping("/{username}")
    @PreAuthorize("hasRole('ADMIN')")
    void revoke(@PathVariable String username, Authentication auth) {
        if (!db.tableExists("ecis_single_hand")) return;
        if (jdbc.update("DELETE FROM ecis_single_hand WHERE username = ?", username) > 0) audit(auth, "loan.single-hand.revoke", username, "", Timestamp.valueOf(LocalDateTime.now(clock).withNano(0)));
    }

    private void audit(Authentication auth, String action, String target, String detail, Timestamp at) {
        AuditLog.write(jdbc, auth.getName(), action, "ecis_single_hand", target, null, detail, null);
    }
}

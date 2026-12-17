package ph.coop.core.security;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;
import ph.coop.core.loan.LoanSteps;

/**
 * Job roles (Settings > Roles): a job such as Teller or Loan officer, defined once, as the yes/no settings it switches on and the transaction
 * rights (Find, New) it gives. Ticking one in a person's Roles tab sets those in the window, saved with Save through the usual person and
 * transaction-type saves, so every check on the server stays as it is. Administrators only; every change is audited, and a change or removal
 * of a role asks for a reason.
 */
@RestController
@RequestMapping("/api/admin/job-roles")
@PreAuthorize("hasRole('ADMIN')")
class JobRoleController {

    static final Set<String> RIGHT_COLUMNS = Set.of("CAN_FIND", "CAN_NEW");

    record Right(int code, String column) {}
    record JobRole(String code, String name, String note, List<String> switches, List<Right> rights, String changedBy, LocalDateTime changedAt) {}
    record Change(String name, String note, List<String> switches, List<Right> rights, String reason) {}
    record Type(int code, String name) {}
    record Choices(List<UserProfileController.Switch> switches, List<Type> types) {}

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Clock clock;

    JobRoleController(JdbcTemplate jdbc, Db db, Clock clock) {
        this.jdbc = jdbc;
        this.db = db;
        this.clock = clock;
    }

    private void setUp() {
        if (!db.tableExists("ecis_job_role")) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("job roles"));
    }

    @GetMapping
    List<JobRole> list() {
        if (!db.tableExists("ecis_job_role")) return List.of();
        return jdbc.query("SELECT code, name, note, switches, rights, changed_by, changed_at FROM ecis_job_role ORDER BY name, code", (rs, i) -> new JobRole(
            rs.getString(1), rs.getString(2), rs.getString(3), split(rs.getString(4)), rights(rs.getString(5)), rs.getString(6), rs.getTimestamp(7).toLocalDateTime()));
    }

    /** What a job role can be made of: the person settings, and the transaction types. */
    @GetMapping("/choices")
    Choices choices() {
        return new Choices(UserProfileController.switches(),
            jdbc.query("SELECT TransTypeID, TransTypeDesc FROM transtype ORDER BY TransTypeID", (rs, i) -> new Type(rs.getInt(1), rs.getString(2) == null ? "" : rs.getString(2).trim())));
    }

    /** Adds a job role, or changes one (which needs a reason). */
    @PutMapping("/{code}")
    JobRole save(@PathVariable String code, @RequestBody Change c, Authentication auth) {
        setUp();
        String key = code.trim().toUpperCase();
        if (!key.matches("[A-Z][A-Z0-9_]{1,39}")) throw bad("Give the role a code of letters, digits and _, such as TELLER, so nothing was saved.");
        String name = c.name() == null ? "" : c.name().trim();
        if (name.isEmpty() || name.length() > 80) throw bad("Give the role a name of up to 80 characters, so nothing was saved.");
        String note = c.note() == null || c.note().isBlank() ? null : c.note().trim();
        if (note != null && note.length() > 300) throw bad("Shorten what the role is for to 300 characters; nothing was saved.");
        Set<String> known = UserProfileController.switches().stream().map(UserProfileController.Switch::column).collect(Collectors.toSet());
        List<String> switches = new ArrayList<>(new LinkedHashSet<>(c.switches() == null ? List.of() : c.switches()));
        for (String s : switches) if (!known.contains(s)) throw bad("The setting " + s + " cannot be part of a job role, so nothing was saved.");
        List<Right> rights = new ArrayList<>(new LinkedHashSet<>(c.rights() == null ? List.of() : c.rights()));
        Set<Integer> types = Set.copyOf(jdbc.queryForList("SELECT TransTypeID FROM transtype", Integer.class));
        for (Right r : rights)
            if (!RIGHT_COLUMNS.contains(r.column()) || !types.contains(r.code())) throw bad("Transaction type " + r.code() + " " + r.column() + " is not one a job role can give, so nothing was saved.");
        if (switches.isEmpty() && rights.isEmpty()) throw bad("Choose at least one setting or transaction type for the role, so nothing was saved.");

        List<JobRole> before = list().stream().filter((r) -> r.code().equals(key)).toList();
        String reason = c.reason() == null ? null : c.reason().trim();
        if (!before.isEmpty() && (reason == null || reason.isEmpty())) throw bad("Say why the " + before.get(0).name() + " role is changing, so it can be recorded. Nothing was saved.");
        Timestamp now = Timestamp.valueOf(LocalDateTime.now(clock).withNano(0));
        String sw = String.join(",", switches), rt = rights.stream().map((r) -> r.code() + ":" + r.column()).collect(Collectors.joining(","));
        if (before.isEmpty())
            jdbc.update("INSERT INTO ecis_job_role (code, name, note, switches, rights, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?)", key, name, note, sw, rt, auth.getName(), now);
        else
            jdbc.update("UPDATE ecis_job_role SET name = ?, note = ?, switches = ?, rights = ?, changed_by = ?, changed_at = ? WHERE code = ?", name, note, sw, rt, auth.getName(), now, key);
        AuditLog.write(jdbc, auth.getName(), before.isEmpty() ? "security.job-role.add" : "security.job-role.change", "job_role", key,
            before.isEmpty() ? null : describe(before.get(0)), name + ": " + sw + " | " + rt, before.isEmpty() ? null : reason);
        return list().stream().filter((r) -> r.code().equals(key)).findFirst().orElseThrow();
    }

    /** Removes a job role, with a reason. People keep the settings it gave them. */
    @DeleteMapping("/{code}")
    void remove(@PathVariable String code, @RequestParam(required = false) String reason, Authentication auth) {
        setUp();
        List<JobRole> before = list().stream().filter((r) -> r.code().equals(code)).toList();
        if (before.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "There is no job role " + code + ", so nothing was removed.");
        if (reason == null || reason.isBlank()) throw bad("Say why the " + before.get(0).name() + " role is removed, so it can be recorded. Nothing was removed.");
        jdbc.update("DELETE FROM ecis_job_role WHERE code = ?", code);
        AuditLog.write(jdbc, auth.getName(), "security.job-role.remove", "job_role", code, describe(before.get(0)), null, reason.trim());
    }

    /** The usual starting roles, made of person settings only (transaction types differ from one cooperative to another): those missing are added. */
    @PostMapping("/usual")
    List<JobRole> addUsual(Authentication auth) {
        setUp();
        Set<String> known = UserProfileController.switches().stream().map(UserProfileController.Switch::column).collect(Collectors.toSet());
        Set<String> have = list().stream().map(JobRole::code).collect(Collectors.toSet());
        Map<String, Object[]> usual = new java.util.LinkedHashMap<>();
        usual.put("TELLER", new Object[] {"Teller", "Works at the window with a cash drawer. Add the transaction types they take.", List.of("AccessCanAccessFrontOffice")});
        usual.put("HEAD_CASHIER", new Object[] {"Head cashier", "Opens and closes the business day and looks after the tellers' cash.",
            List.of("AccessCanAccessFrontOffice", "AccessIsHeadCashier", "AccessStartDay", "AccessEndDay")});
        usual.put("LOAN_OFFICER", new Object[] {"Loan officer", "Encodes loan applications with their deductions, and verifies other officers' applications.",
            List.of("AccessCanAddLoanApplication", LoanSteps.DEDUCTION_COLUMN, "AccessCanVerifyLoanApplication")});
        usual.put("LOAN_APPROVER", new Object[] {"Loan approver", "Approves or disapproves loan applications.", List.of("AccessCanApproveLoanApplication")});
        usual.forEach((code, v) -> {
            if (have.contains(code)) return;
            @SuppressWarnings("unchecked") List<String> sw = ((List<String>) v[2]).stream().filter(known::contains).toList();
            save(code, new Change((String) v[0], (String) v[1], sw, List.of(), null), auth);
        });
        return list();
    }

    private static String describe(JobRole r) {
        return r.name() + ": " + String.join(",", r.switches()) + " | " + r.rights().stream().map((x) -> x.code() + ":" + x.column()).collect(Collectors.joining(","));
    }

    private static List<String> split(String s) {
        return s == null || s.isBlank() ? List.of() : Arrays.stream(s.split(",")).map(String::trim).filter((x) -> !x.isEmpty()).toList();
    }

    static List<Right> rights(String s) {
        List<Right> out = new ArrayList<>();
        for (String x : split(s)) {
            int at = x.indexOf(':');
            if (at > 0) try { out.add(new Right(Integer.parseInt(x.substring(0, at)), x.substring(at + 1))); } catch (NumberFormatException ignored) { /* skipped */ }
        }
        return out;
    }

    private static ResponseStatusException bad(String m) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
    }
}

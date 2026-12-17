package ph.coop.core.security;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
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
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.config.Policies;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;
import ph.coop.core.loan.LoanSteps;

/**
 * Job roles (Settings > Roles): a job such as Teller or Loan officer, defined once, as the yes/no settings it switches on and the transaction
 * rights (Find, New) it gives. Ticking one in a person's Roles tab sets those in the window, saved with Save through the usual person and
 * transaction-type saves, so every check on the server stays as it is; the server records who holds each role (V081), and a change to a role
 * reaches its holders' settings. Roles may name others they conflict with (segregation of duties): holding both needs a reason. Administrators
 * only; every change is audited, and a change or removal of a role asks for a reason.
 */
@RestController
@RequestMapping("/api/admin/job-roles")
@PreAuthorize("hasRole('ADMIN')")
class JobRoleController {

    static final Set<String> RIGHT_COLUMNS = Set.of("CAN_FIND", "CAN_NEW");

    record Right(int code, String column) {}
    record JobRole(String code, String name, String note, List<String> switches, List<Right> rights, List<String> conflicts, List<String> holders,
                   String changedBy, LocalDateTime changedAt) {}
    record Change(String name, String note, List<String> switches, List<Right> rights, List<String> conflicts, String reason) {}
    record Held(List<String> codes, String reason) {}
    record Type(int code, String name) {}
    record Choices(List<UserProfileController.Switch> switches, List<Type> types) {}

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Clock clock;
    private final Policies policies;

    JobRoleController(JdbcTemplate jdbc, Db db, Clock clock, Policies policies) {
        this.jdbc = jdbc;
        this.db = db;
        this.clock = clock;
        this.policies = policies;
    }

    private void setUp() {
        if (!db.tableExists("ecis_job_role")) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("job roles"));
    }

    /** Who holds a role and conflicts came with V081; without it roles work as in step 1. */
    private boolean holdersSetUp() {
        return db.tableExists("ecis_job_role_holder");
    }

    @GetMapping
    List<JobRole> list() {
        if (!db.tableExists("ecis_job_role")) return List.of();
        boolean two = holdersSetUp();
        Map<String, List<String>> holders = new HashMap<>();
        if (two) jdbc.query("SELECT code, username FROM ecis_job_role_holder ORDER BY username, code",
            (org.springframework.jdbc.core.RowCallbackHandler) (rs) -> holders.computeIfAbsent(rs.getString(1), (k) -> new ArrayList<>()).add(rs.getString(2)));
        return jdbc.query("SELECT code, name, note, switches, rights, changed_by, changed_at" + (two ? ", conflicts" : "") + " FROM ecis_job_role ORDER BY name, code",
            (rs, i) -> new JobRole(rs.getString(1), rs.getString(2), rs.getString(3), split(rs.getString(4)), rights(rs.getString(5)),
                two ? split(rs.getString(8)) : List.of(), holders.getOrDefault(rs.getString(1), List.of()), rs.getString(6), rs.getTimestamp(7).toLocalDateTime()));
    }

    /** What a job role can be made of: the person settings, and the transaction types. */
    @GetMapping("/choices")
    Choices choices() {
        return new Choices(UserProfileController.switches(),
            jdbc.query("SELECT TransTypeID, TransTypeDesc FROM transtype ORDER BY TransTypeID", (rs, i) -> new Type(rs.getInt(1), rs.getString(2) == null ? "" : rs.getString(2).trim())));
    }

    /** Adds a job role, or changes one (which needs a reason); a change reaches the settings and rights of everyone who holds the role. */
    @PutMapping("/{code}")
    @Transactional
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
        List<JobRole> all = list();
        List<String> conflicts = new ArrayList<>(new LinkedHashSet<>(c.conflicts() == null ? List.of() : c.conflicts().stream().map((x) -> x.trim().toUpperCase()).toList()));
        boolean two = holdersSetUp();
        if (!conflicts.isEmpty() && !two) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("conflicting job roles"));
        for (String x : conflicts)
            if (x.equals(key) || all.stream().noneMatch((r) -> r.code().equals(x))) throw bad("Conflicts with " + x + ": choose another job role from the list, so nothing was saved.");

        List<JobRole> before = all.stream().filter((r) -> r.code().equals(key)).toList();
        String reason = c.reason() == null ? null : c.reason().trim();
        if (!before.isEmpty() && (reason == null || reason.isEmpty())) throw bad("Say why the " + before.get(0).name() + " role is changing, so it can be recorded. Nothing was saved.");
        Timestamp now = Timestamp.valueOf(LocalDateTime.now(clock).withNano(0));
        String sw = String.join(",", switches), rt = rights.stream().map((r) -> r.code() + ":" + r.column()).collect(Collectors.joining(","));
        String cf = conflicts.isEmpty() ? null : String.join(",", conflicts);
        if (before.isEmpty())
            jdbc.update("INSERT INTO ecis_job_role (code, name, note, switches, rights, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?)", key, name, note, sw, rt, auth.getName(), now);
        else
            jdbc.update("UPDATE ecis_job_role SET name = ?, note = ?, switches = ?, rights = ?, changed_by = ?, changed_at = ? WHERE code = ?", name, note, sw, rt, auth.getName(), now, key);
        if (two) jdbc.update("UPDATE ecis_job_role SET conflicts = ? WHERE code = ?", cf, key);
        AuditLog.write(jdbc, auth.getName(), before.isEmpty() ? "security.job-role.add" : "security.job-role.change", "job_role", key,
            before.isEmpty() ? null : describe(before.get(0)), name + ": " + sw + " | " + rt + (cf == null ? "" : " | not with " + cf), before.isEmpty() ? null : reason);
        if (!before.isEmpty()) reachHolders(before.get(0), switches, rights, all, auth.getName(), reason);
        return list().stream().filter((r) -> r.code().equals(key)).findFirst().orElseThrow();
    }

    /**
     * After a role changes, gives its holders what it now adds and takes what it dropped, unless another role they hold still gives it.
     * Refused (nothing saved) when person changes are switched off or the caller may not change one of the holders.
     */
    private void reachHolders(JobRole was, List<String> switches, List<Right> rights, List<JobRole> all, String by, String reason) {
        if (was.holders().isEmpty()) return;
        String who = was.holders().size() == 1 ? was.holders().get(0) : was.holders().size() + " people";
        if (!policies.on(Policies.PROFILE_EDITS))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "The " + was.name() + " role is held by " + who + ", and changes to people are switched off on this server, so nothing was saved. Ask your administrator to switch editing on (the server setting COOP_EDIT_ENABLED).");
        String byLevel = level(by, "SUPERADMIN");
        for (String h : was.holders()) {
            String problem = UserEditRules.problem(by, byLevel, h, level(h, "USER"), false);
            if (problem != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "The " + was.name() + " role is held by " + h + ". " + problem + " Nothing was saved.");
        }
        Set<String> known = UserProfileController.switches().stream().map(UserProfileController.Switch::column).collect(Collectors.toSet());
        for (String h : was.holders()) {
            List<int[]> ids = jdbc.query("SELECT AccessBR_CODE, AccessID FROM access WHERE AccessUserName = ? FOR UPDATE", (rs, i) -> new int[] {rs.getInt(1), rs.getInt(2)}, h);
            if (ids.isEmpty()) continue; // removed since: nothing to reach
            List<JobRole> others = all.stream().filter((r) -> !r.code().equals(was.code()) && r.holders().contains(h)).toList();
            for (String s : known) {
                boolean now = switches.contains(s), before = was.switches().contains(s);
                if (now == before || (!now && others.stream().anyMatch((r) -> r.switches().contains(s)))) continue;
                String next = now ? "1" : "0";
                String prev = jdbc.queryForObject("SELECT " + s + " FROM access WHERE AccessUserName = ?", String.class, h);
                if (UserEditRules.same("bool", prev, next)) continue;
                jdbc.update("UPDATE access SET " + s + " = ? WHERE AccessUserName = ?", next, h);
                AuditLog.write(jdbc, by, "UPDATE:" + s, "user", h, prev, next, "job role " + was.code() + ": " + reason);
            }
            Set<Right> touched = new LinkedHashSet<>(rights);
            touched.addAll(was.rights());
            for (Right r : touched) {
                boolean now = rights.contains(r), before = was.rights().contains(r);
                if (now == before || (!now && others.stream().anyMatch((o) -> o.rights().contains(r)))) continue;
                UserProfileController.setRight(jdbc, by, h, ids.get(0)[0], ids.get(0)[1], r.code(), r.column(), now, "job role " + was.code() + ": " + reason);
            }
        }
    }

    /** The roles a person holds. */
    @GetMapping("/held/{username}")
    List<String> held(@PathVariable String username) {
        if (!holdersSetUp()) return List.of();
        return jdbc.queryForList("SELECT code FROM ecis_job_role_holder WHERE username = ? ORDER BY code", String.class, username);
    }

    /**
     * Records the roles a person holds (their settings are saved by the person's own saves, in the same Save). Roles that conflict with each
     * other need a reason the first time they are held together.
     */
    @PutMapping("/held/{username}")
    @Transactional
    List<String> hold(@PathVariable String username, @RequestBody Held h, Authentication auth) {
        if (!holdersSetUp()) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("who holds a job role"));
        if (!policies.on(Policies.PROFILE_EDITS))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Changes are switched off on this server, so nothing can be saved. Ask your administrator to switch editing on (the server setting COOP_EDIT_ENABLED).");
        List<String[]> found = jdbc.query("SELECT AccessUserName, AccessLevel FROM access WHERE AccessUserName = ? FOR UPDATE", (rs, i) -> new String[] {rs.getString(1), rs.getString(2)}, username);
        if (found.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "That user was not found; they may have been removed or the name mistyped. Reload the list of users and choose again.");
        String user = found.get(0)[0];
        String by = auth.getName();
        String problem = UserEditRules.problem(by, level(by, "SUPERADMIN"), user, found.get(0)[1], false);
        if (problem != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, problem);

        Map<String, JobRole> all = new java.util.LinkedHashMap<>();
        for (JobRole r : list()) all.put(r.code(), r);
        List<String> next = new ArrayList<>(new LinkedHashSet<>(h.codes() == null ? List.of() : h.codes()));
        for (String c : next) if (!all.containsKey(c)) throw bad("There is no job role " + c + "; reload the window and tick again. Nothing was saved.");
        List<String> was = held(user);
        List<String> clashes = new ArrayList<>();
        for (int i = 0; i < next.size(); i++)
            for (int j = i + 1; j < next.size(); j++) {
                JobRole a = all.get(next.get(i)), b = all.get(next.get(j));
                boolean clash = a.conflicts().contains(b.code()) || b.conflicts().contains(a.code());
                if (clash && !(was.contains(a.code()) && was.contains(b.code()))) clashes.add(a.name() + " and " + b.name());
            }
        String reason = h.reason() == null || h.reason().isBlank() ? null : h.reason().trim();
        if (!clashes.isEmpty() && reason == null)
            throw bad(String.join(", ", clashes) + " should be different people, so say why " + user + " may hold both (Roles > Job roles). Nothing was saved.");
        if (reason != null && reason.length() > 500) throw bad("Shorten the reason to under 500 letters. Nothing was saved.");
        Timestamp now = Timestamp.valueOf(LocalDateTime.now(clock).withNano(0));
        for (String c : was) {
            if (next.contains(c)) continue;
            jdbc.update("DELETE FROM ecis_job_role_holder WHERE username = ? AND code = ?", user, c);
            AuditLog.write(jdbc, by, "security.job-role.take", "user", user, c, null, null);
        }
        for (String c : next) {
            if (was.contains(c)) continue;
            jdbc.update("INSERT INTO ecis_job_role_holder (username, code, given_by, given_at) VALUES (?, ?, ?, ?)", user, c, by, now);
            AuditLog.write(jdbc, by, "security.job-role.give", "user", user, null, c, clashes.isEmpty() ? null : "held with a conflicting role: " + reason);
        }
        return held(user);
    }

    private String level(String username, String fallback) {
        List<String> found = jdbc.query("SELECT AccessLevel FROM access WHERE AccessUserName = ? LIMIT 1", (rs, i) -> rs.getString(1), username);
        return found.isEmpty() ? fallback : found.get(0);
    }

    /** Removes a job role, with a reason. People keep the settings it gave them. */
    @DeleteMapping("/{code}")
    @Transactional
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
    @Transactional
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
        boolean two = holdersSetUp();
        usual.forEach((code, v) -> {
            if (have.contains(code)) return;
            @SuppressWarnings("unchecked") List<String> sw = ((List<String>) v[2]).stream().filter(known::contains).toList();
            // loan processor is not loan approver (ECIS segregation of duties)
            List<String> not = two && code.equals("LOAN_APPROVER") && list().stream().anyMatch((r) -> r.code().equals("LOAN_OFFICER")) ? List.of("LOAN_OFFICER") : List.of();
            save(code, new Change((String) v[0], (String) v[1], sw, List.of(), not, null), auth);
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

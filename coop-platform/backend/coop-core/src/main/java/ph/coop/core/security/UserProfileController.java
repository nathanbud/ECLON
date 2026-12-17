package ph.coop.core.security;


import ph.coop.core.frontoffice.DrawerSetup;
import ph.coop.core.audit.AuditLog;import ph.coop.core.db.Db;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.member.LookupController;
import ph.coop.core.loan.LoanSteps;

/**
 * Read-only view of a person's legacy account setup (the iAccs "Setup User Account" window): general settings and the
 * permission flags on {@code access}, plus the per-transaction-type permissions on {@code access_trans}.
 * Passwords and secret keys are never selected. Administrators only.
 */
@RestController
@RequestMapping("/api/admin/users/{username}")
@PreAuthorize("hasRole('ADMIN')")
class UserProfileController {
    /** Injected, not the static lookup: each server (or test setup) reads its own settings. */
    @org.springframework.beans.factory.annotation.Autowired private ph.coop.core.config.Policies policies;

    /** kind: text, date, money, number, bool (1/0) or list (comma separated codes, resolved through `how` when given). */
    /**
     * key is the column to write, raw the stored value, and options the choices for a pick-one or pick-many field.
     * A field is editable only when editing is on for this person and the column is on the editable list.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Field(String label, String value, String kind, String key, boolean editable, String raw, List<Option> options, String hint) {}

    record Option(String value, String label) {}

    record Section(String title, List<Field> fields) {}

    record UserProfile(String username, String name, boolean enabled, boolean hasPassword, List<String> roles,
                       boolean canEdit, String editNote, Map<String, List<Section>> tabs) {}

    /** hint: a line under the setting saying what it allows in this application. kind "note" is a read-only line that is not a column (see {@link #note}). */
    record Spec(String label, String column, String kind, String how, String hint) {
        Spec(String label, String column, String kind, String how) { this(label, column, kind, how, null); }
    }

    private static Spec t(String label, String col) { return new Spec(label, col, "text", null); }
    private static Spec n(String label, String col) { return new Spec(label, col, "number", null); }
    private static Spec d(String label, String col) { return new Spec(label, col, "date", null); }
    private static Spec m(String label, String col) { return new Spec(label, col, "money", null); }
    private static Spec b(String label, String col) { return new Spec(label, col, "bool", null); }
    private static Spec l(String label, String col, String lookup) { return new Spec(label, col, "text", lookup); }
    private static Spec b(String label, String col, String hint) { return new Spec(label, col, "bool", null, hint); }
    /** A read-only line worked out for the person rather than read from a column, such as where the loan release right is kept. */
    private static Spec note(String label, String key, String hint) { return new Spec(label, key, "note", null, hint); }
    static final String LOAN_RELEASE = "LoanRelease";
    /** The loan release voucher is a Cash Voucher (transaction type 21): approving and posting it needs New on that type. */
    static final int CASH_VOUCHER = 21;

    private static Spec list(String label, String col, String lookup) { return new Spec(label, col, "list", lookup); }

    static final Map<String, LinkedHashMap<String, List<Spec>>> TABS = tabs();

    private static Map<String, LinkedHashMap<String, List<Spec>>> tabs() {
        var out = new LinkedHashMap<String, LinkedHashMap<String, List<Spec>>>();

        // Only what this application reads. The old system's other columns were dropped from coop_bgempc and its test copy (V075); where a
        // database still has them they stay untouched (UserSettingsFieldsTest lists some).
        var general = new LinkedHashMap<String, List<Spec>>();
        general.put("Person", List.of(
            t("Last name", "AccessLName"), t("First name", "AccessFName"), t("Middle name", "AccessMName"),
            t("Username", "AccessUserName"), l("Level", "AccessLevel", "level")));
        general.put("Sign-in and department", List.of(
            b("Access disabled", "AccessIsDisabled"), l("Department", "AccessDepartment", "department")));
        out.put("general", general);

        // Teller and cash: the person's work at the window, their drawer, the business day and their pay-out limits.
        var transactions = new LinkedHashMap<String, List<Spec>>();
        transactions.put("Assignment and cash drawer", List.of(
            list("Current assignment", "AccessCurrAssign", "assignment"),
            new Spec("Teller / cashier no.", "AccessTellerNumber", "text", "drawer",
                "The person's cash drawer: one added in " + ph.coop.core.frontoffice.DrawerSetup.WHERE + " that nobody else holds. Leave it empty for no drawer."),
            b("Head cashier", "AccessIsHeadCashier")));
        // The business day (Front Office > Business Day, BusinessDayController): postings carry the open day's date and wait while none is open.
        transactions.put("Business day", List.of(
            b("Start Day", "AccessStartDay", "Open the branch's business day in the morning. Nothing can be posted until it is open, and everything posted carries its date."),
            b("End Day", "AccessEndDay", "Close the business day once every drawer is counted, hand-offs are settled and the day balances, or close it anyway with a reason.")));
        transactions.put("Front office and limits", List.of(
            b("Front office", "AccessCanAccessFrontOffice", "Open Front Office > Teller and work at the window."),
            m("Disbursement limit", "AccessDisbursementLimit"), m("Max withdrawal", "AccessMaxWithdrawal")));
        out.put("transactions", transactions);

        var client = new LinkedHashMap<String, List<Spec>>();
        client.put("Members", List.of(
            b("Edit member", "AccessCanEditClient", "Change a member's profile (sent for approval unless they are a Membership Officer)."),
            b("Edit member images", "AccessCanEditClientImages", "Take or replace a member's photo and signature; needs Edit member too.")));
        out.put("client", client);

        var receivables = new LinkedHashMap<String, List<Spec>>();
        // The loan application's steps, in order, each with what this application checks for it (LoanApplicationController, LoanApplicationWorkflowController,
        // LoanReleaseController). The person who encodes, the one who verifies and the one who approves must each be different.
        receivables.put("Loan process", List.of(
            b("1 · Profiling", "AccessCanAddLoanApplication",
                "Encode a loan application: the member, loan type, principal, terms, collateral and co-makers, and save it. Without Deduction it is saved waiting for deductions. Also lets them cancel an application."),
            b("2 · Deduction", LoanSteps.DEDUCTION_COLUMN,
                "Fill in the deductions and pay-offs of an application. With Profiling too, both are done in one save; otherwise they open the applications waiting for deductions."),
            b("3 · Verification", "AccessCanVerifyLoanApplication", "Check an encoded application and mark it verified, once its deductions are in. Not their own application."),
            b("4 · Approval", "AccessCanApproveLoanApplication",
                "Approve or disapprove an application; approving makes its release voucher. Not one they encoded or verified."),
            note("5 · Loan Release", LOAN_RELEASE,
                "Approve and post the release voucher. This is the New right on Cash Voucher in the Transaction Types tab; the person who approved the application may not release it.")));
        out.put("receivables", receivables);
        return out;
    }

    /** Identity, the link to a client record and system-kept dates are never edited here. */
    private static final Set<String> NOT_EDITABLE = Set.of("AccessUserName", "AccessClientID", "AccessLastChangePassDate");

    private static final Map<String, Spec> SPECS = specs();

    /** A yes/no setting a job role can switch on: its column, its name and the tab section it is in. */
    record Switch(String column, String label, String section) {}

    /** Every yes/no setting of the tabs, in their order, but Access disabled (JobRoleController). */
    static List<Switch> switches() {
        List<Switch> out = new ArrayList<>();
        TABS.values().forEach((sections) -> sections.forEach((title, list) -> list.forEach((sp) -> {
            if (sp.kind().equals("bool") && !sp.column().equals("AccessIsDisabled")) out.add(new Switch(sp.column(), sp.label(), title));
        })));
        return out;
    }

    private static Map<String, Spec> specs() {
        Map<String, Spec> out = new LinkedHashMap<>();
        TABS.values().forEach((sections) -> sections.values().forEach((list) -> list.forEach((s) -> { if (!s.kind().equals("note")) out.putIfAbsent(s.column(), s); })));
        return out;
    }

    private final JdbcTemplate jdbc;
    private final Db db;
    private final LookupController lookups;
    private final LoanSteps steps;
    private final TransactionTemplate tx;
    private volatile Map<String, Integer> lengths;

    UserProfileController(JdbcTemplate jdbc, Db db, LookupController lookups, PlatformTransactionManager txManager, LoanSteps steps) {
        this.steps = steps;
        this.jdbc = jdbc;
        this.db = db;
        this.lookups = lookups;
        this.tx = new TransactionTemplate(txManager);
    }

    @GetMapping("/profile")
    ResponseEntity<UserProfile> profile(@PathVariable String username, Authentication auth) {
        Set<String> columns = new LinkedHashSet<>(List.of("AccessUserName", "AccessFName", "AccessLName", "AccessIsDisabled", "AccessLevel"));
        TABS.values().forEach((sections) -> sections.values().forEach((specs) -> specs.forEach((s) -> { if (!s.kind().equals("note") && present(s)) columns.add(s.column()); })));

        List<Map<String, String>> rows = jdbc.query("SELECT " + String.join(", ", columns) + " FROM access WHERE AccessUserName = ? LIMIT 1",
            (rs, i) -> {
                Map<String, String> row = new LinkedHashMap<>();
                for (String c : columns) row.put(c, rs.getString(c)); // getString also copes with 0000-00-00 dates
                return row;
            }, username);
        if (rows.isEmpty()) return ResponseEntity.notFound().build();
        Map<String, String> row = rows.get(0);
        String name = row.get("AccessUserName");

        String note = editNote(auth, name, row.get("AccessLevel"));
        boolean canEdit = note == null;
        Map<String, List<Section>> tabs = new LinkedHashMap<>();
        TABS.forEach((tab, sections) -> {
            List<Section> list = new ArrayList<>();
            sections.forEach((title, specs) -> list.add(new Section(title, specs.stream().filter(this::present)
                .map((s) -> s.kind().equals("note") ? new Field(s.label(), noteValue(s, name), "note", s.column(), false, null, null, s.hint()) : field(s, row.get(s.column()), canEdit, name)).toList())));
            tabs.put(tab, list);
        });

        boolean hasPassword = Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM ecis_user_credential WHERE username = ?)", Boolean.class, name));
        List<String> roles = jdbc.query("SELECT role FROM ecis_user_role WHERE username = ? ORDER BY role", (rs, i) -> rs.getString(1), name);
        String display = ((row.get("AccessFName") == null ? "" : row.get("AccessFName")) + " " + (row.get("AccessLName") == null ? "" : row.get("AccessLName"))).trim();
        return ResponseEntity.ok(new UserProfile(name, display.isEmpty() ? name : display, !"1".equals(row.get("AccessIsDisabled")), hasPassword, roles, canEdit, note, tabs));
    }

    record TransactionPermissions(List<String> columns, List<String> keys, boolean canEdit, String editNote, List<Row> rows) {}

    /** One type: its short code (CV), its group (from the old module number) and where this application uses its rights (null: nowhere yet). */
    record Row(int code, String name, List<Boolean> allowed, String shortCode, String group, String usedIn) {}

    /** The old module numbers of transaction types, in words. */
    static final Map<String, String> TYPE_GROUPS = Map.ofEntries(Map.entry("1", "Journals"), Map.entry("2", "Vouchers"), Map.entry("3", "Receipts"),
        Map.entry("4", "Cash transfers"), Map.entry("5", "Bank"), Map.entry("6", "Dividends"), Map.entry("7", "Refunds and rebates"),
        Map.entry("8", "Interest and tax"), Map.entry("9", "ATM"), Map.entry("10", "Online"));

    /**
     * Where this application reads each type's Find and New (FrontOfficeAccess and the screens that call it); a type not here has no effect yet.
     * Keep it in step with FrontOfficeAccess.TABS and the controllers that check a type's rights.
     */
    static final Map<Integer, String> USED_IN = Map.ofEntries(
        Map.entry(10, "Front Office > Cash > Receipt; Teller payments of shares, savings and loans"),
        Map.entry(11, "Front Office > Cash > Receipt"), Map.entry(12, "Front Office > Cash > Receipt"), Map.entry(13, "Front Office > Cash > Receipt"),
        Map.entry(14, "Front Office > Cash > Receipt"), Map.entry(15, "Front Office > Cash > Receipt"), Map.entry(87, "Front Office > Cash > Receipt"),
        Map.entry(20, "Front Office > Disbursements"),
        Map.entry(21, "Front Office > Disbursements (loan releases, vouchers); Teller share withdrawals; Back Office disbursement vouchers"),
        Map.entry(22, "Front Office > Disbursements; Back Office disbursement vouchers"),
        Map.entry(23, "Front Office > Teller (savings withdrawals)"), Map.entry(24, "Front Office > Disbursements"),
        Map.entry(25, "Front Office > Cash > Encashment"), Map.entry(30, "Front Office > Cash > OTC Voucher"),
        Map.entry(31, "Front Office > Cash > Cash Handover"), Map.entry(32, "Front Office > Cash > Cash Handover"),
        Map.entry(33, "Front Office > Cash > Bank Trans"), Map.entry(35, "Front Office > Cash > Bank Trans"),
        Map.entry(41, "Front Office > Sales"), Map.entry(42, "Front Office > Sales > Sales Return"),
        Map.entry(52, "Front Office > Time Deposits > TD Accruals"), Map.entry(53, "Front Office > Savings > Savings Interest"), Map.entry(54, "Accounting > Dividends"));

    /** The rights on a transaction type this application reads (FrontOfficeAccess): Find to see them, New to make them. */
    static final List<String> TRANSACTION_COLUMNS = List.of("CAN_FIND", "CAN_NEW");
    static final List<String> TRANSACTION_LABELS = List.of("Find", "New");

    /** What this person may do with each type of transaction. */
    @GetMapping("/transaction-types")
    TransactionPermissions transactionTypes(@PathVariable String username, Authentication auth) {
        // every transaction type, so a right can be given that the person never had (a user made without copied permissions has none)
        String cols = String.join(", ", TRANSACTION_COLUMNS.stream().map((c) -> "COALESCE(x." + c + ", 0)").toList());
        List<Row> rows = jdbc.query("SELECT t.TransTypeID, COALESCE(t.TransTypeDesc, CONCAT('Type ', t.TransTypeID)), " + cols
                + ", COALESCE(t.TransTypeDesc2, ''), COALESCE(t.TransTypeModule, '')"
                + " FROM access a CROSS JOIN transtype t"
                + " LEFT JOIN access_trans x ON x.BR_CODE = a.AccessBR_CODE AND x.USERID = a.AccessID AND x.TR_CODE = t.TransTypeID"
                + " WHERE a.AccessUserName = ? ORDER BY t.TransTypeDesc, t.TransTypeID",
            (rs, i) -> {
                List<Boolean> flags = new ArrayList<>();
                for (int k = 0; k < TRANSACTION_COLUMNS.size(); k++) flags.add(rs.getInt(3 + k) == 1);
                int k = 3 + TRANSACTION_COLUMNS.size();
                String module = rs.getString(k + 1).trim();
                return new Row(rs.getInt(1), rs.getString(2), flags, rs.getString(k).trim(), TYPE_GROUPS.getOrDefault(module, "Other"), USED_IN.get(rs.getInt(1)));
            }, username);
        String note = editNote(auth, username, levelOf(username, "USER"));
        return new TransactionPermissions(TRANSACTION_LABELS, TRANSACTION_COLUMNS, note == null, note, rows);
    }

    private Field field(Spec s, String raw, boolean canEdit, String username) {
        String v = raw == null || raw.isBlank() || raw.startsWith("0000-00-00") ? null : raw.trim();
        if (DRAWER.equals(s.how()) && "0".equals(v)) v = null; // 0 is no drawer
        Map<String, String> choices = optionsFor(s, username, v);
        String shown = v;
        if (v != null && s.kind().equals("list")) {
            shown = String.join(", ", java.util.Arrays.stream(v.split(",")).map(String::trim).filter((x) -> !x.isEmpty())
                .map((x) -> choices != null && choices.containsKey(x) ? choices.get(x) : describe(s.how() == null ? null : lookups.all().get(s.how()), x)).toList());
        } else if (v != null && choices != null && choices.containsKey(v)) {
            shown = choices.get(v);
        }
        List<Option> options = choices == null ? null : choices.entrySet().stream().map((e) -> new Option(e.getKey(), e.getValue())).toList();
        return new Field(s.label(), shown, s.kind(), s.column(), canEdit && !NOT_EDITABLE.contains(s.column()), v, options, s.hint());
    }

    /** False for a setting whose column this database does not have yet (the loan Deduction switch before its migration). */
    boolean present(Spec s) {
        return !LoanSteps.DEDUCTION_COLUMN.equals(s.column()) || steps.available();
    }

    /** The value of a read-only line: for the loan release, whether the person has New (and Find) on Cash Voucher. */
    String noteValue(Spec s, String username) {
        if (!LOAN_RELEASE.equals(s.column())) return null;
        List<int[]> r = jdbc.query("SELECT COALESCE(x.CAN_NEW, 0), COALESCE(x.CAN_FIND, 0) FROM access a JOIN access_trans x ON x.BR_CODE = a.AccessBR_CODE AND x.USERID = a.AccessID"
                + " WHERE a.AccessUserName = ? AND x.TR_CODE = ? LIMIT 1", (rs, i) -> new int[] {rs.getInt(1), rs.getInt(2)}, username, CASH_VOUCHER);
        if (r.isEmpty() || r.get(0)[0] != 1) return "Not allowed: switch on New for Cash Voucher in the Transaction Types tab.";
        return r.get(0)[1] == 1 ? "Allowed (Cash Voucher: New and Find)." : "Allowed (Cash Voucher: New). Switch on Find too, to see the vouchers waiting.";
    }

    /** Assignments always offered, whether or not anyone holds them yet. Teller and Cashier are the ones the cash drawer depends on. */
    static final List<String> STANDARD_ASSIGNMENTS = List.of("Teller", "Cashier", "Accountant", "Bookkeeper", "Clerk", "Credit Manager", "Loan Officer", "Manager", "Membership Head");

    private static final String DRAWER = "drawer";

    /**
     * The choices for a field, value to label, or null when it is free text, a number, a date or a switch. {@code username} is the person edited and
     * {@code current} their stored value: a cash drawer is chosen from the branch's drawers nobody else holds, and a number they hold that is not a
     * drawer stays shown as such until it is changed.
     */
    private Map<String, String> optionsFor(Spec s, String username, String current) {
        if (s.how() == null) return null;
        Map<String, String> out = new LinkedHashMap<>();
        switch (s.how()) {
            case DRAWER -> {
                List<Integer> branch = jdbc.queryForList("SELECT AccessBR_CODE FROM access WHERE AccessUserName = ? LIMIT 1", Integer.class, username);
                if (!branch.isEmpty()) DrawerSetup.free(jdbc, branch.get(0), username).forEach((d) -> out.putIfAbsent(String.valueOf(d.number()), d.label()));
                if (current != null && !out.containsKey(current)) out.put(current, current + " (not a cash drawer of this branch)");
            }
            case "level" -> UserEditRules.levels().forEach((l) -> out.put(l, l));
            case "assignment" -> {
                // The old app keeps no list of its own: the usual assignments (Teller and Cashier give a cash drawer, so a new cooperative must be able to
                // choose them before anyone holds them), and any other assignment already in use.
                Set<String> names = new java.util.TreeSet<>(STANDARD_ASSIGNMENTS);
                jdbc.query("SELECT DISTINCT AccessCurrAssign FROM access WHERE AccessCurrAssign IS NOT NULL", (rs) -> {
                    for (String part : rs.getString(1).split(",")) if (!part.isBlank()) names.add(part.trim());
                });
                names.forEach((x) -> out.put(x, x));
            }
            default -> {
                Map<Integer, String> table = lookups.all().get(s.how());
                if (table == null) return null;
                // Lists of codes are stored zero-padded to three digits ("003,002"); single choices as a plain number.
                table.forEach((k, label) -> out.put(s.kind().equals("list") ? String.format("%03d", k) : String.valueOf(k), label));
            }
        }
        return out;
    }

    // ---- editing ------------------------------------------------------------------------------------------------

    record Change(String from, String to) {}

    record EditRequest(Map<String, Change> changes) {}

    record EditResult(int changed) {}

    private boolean editAvailable() {
        if (!policies.on(ph.coop.core.config.Policies.PROFILE_EDITS)) return false;
        return db.tableExists("ecis_audit_log");
    }

    /** The level of a signed-in person. The bootstrap administrator is not in the legacy list and counts as a super administrator. */
    private String levelOf(String username, String fallback) {
        List<String> found = jdbc.query("SELECT AccessLevel FROM access WHERE AccessUserName = ? LIMIT 1", (rs, i) -> rs.getString(1), username);
        return found.isEmpty() ? fallback : found.get(0);
    }

    /** Why this person's account cannot be edited by the caller right now, or null when it can. */
    private String editNote(Authentication auth, String target, String targetLevel) {
        if (!editAvailable()) return "Editing is turned off on this server.";
        return UserEditRules.problem(auth.getName(), levelOf(auth.getName(), "SUPERADMIN"), target, targetLevel, false);
    }

    @PatchMapping("/profile")
    EditResult edit(@PathVariable String username, @RequestBody EditRequest req, Authentication auth) {
        if (!editAvailable()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Changes are switched off on this server, so nothing can be saved. Ask your administrator to switch editing on (the server setting COOP_EDIT_ENABLED).");
        if (req.changes() == null || req.changes().isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "There is nothing to save.");

        // 1. Check every value before touching the database.
        Map<String, String> clean = new LinkedHashMap<>();
        List<String> problems = new ArrayList<>();
        for (var e : req.changes().entrySet()) {
            Spec spec = SPECS.get(e.getKey());
            if (spec == null || NOT_EDITABLE.contains(spec.column())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The field '" + e.getKey() + "' cannot be edited.");
            Map<String, String> choices = optionsFor(spec, username, null);
            try {
                clean.put(spec.column(), UserEditRules.normalize(spec.label(), spec.kind().equals("list") ? "text" : spec.kind(),
                    choices == null ? null : choices.keySet(), spec.kind().equals("list"), columnLengths().get(spec.column()),
                    e.getValue() == null ? null : e.getValue().to()));
            } catch (IllegalArgumentException ex) {
                problems.add(ex.getMessage());
            }
        }
        if (!problems.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, String.join(" ", problems));

        // 2. Lock the row, check who may do this and that nothing moved, then write the update with its audit rows.
        String by = auth.getName();
        return tx.execute((status) -> {
            List<String> cols = new ArrayList<>(clean.keySet());
            if (!cols.contains("AccessLevel")) cols.add("AccessLevel");
            cols.add("AccessUserName");
            List<Map<String, String>> found = jdbc.query("SELECT " + String.join(", ", cols) + " FROM access WHERE AccessUserName = ? FOR UPDATE",
                (rs, i) -> {
                    Map<String, String> row = new LinkedHashMap<>();
                    for (String c : cols) row.put(c, rs.getString(c));
                    return row;
                }, username);
            if (found.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "That user was not found; they may have been removed or the name mistyped. Reload the list of users and choose again.");
            Map<String, String> current = found.get(0);

            String problem = UserEditRules.problem(by, levelOf(by, "SUPERADMIN"), current.get("AccessUserName"), current.get("AccessLevel"), clean.containsKey("AccessLevel"));
            if (problem != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, problem);

            Map<String, String> changed = new LinkedHashMap<>();
            for (var e : clean.entrySet()) {
                Spec spec = SPECS.get(e.getKey());
                String opened = req.changes().get(e.getKey()).from();
                if (!sameValue(spec, current.get(e.getKey()), opened)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "This account was changed by someone else since you opened it. Reload it and try again.");
                }
                if (!sameValue(spec, current.get(e.getKey()), e.getValue())) changed.put(e.getKey(), e.getValue());
            }
            if (changed.isEmpty()) return new EditResult(0);
            // two administrators giving the same free drawer at once: the second is told, nothing is saved
            if (changed.get("AccessTellerNumber") != null) {
                Integer others = jdbc.queryForObject("SELECT COUNT(*) FROM access WHERE AccessTellerNumber = ? AND AccessUserName <> ? AND AccessBR_CODE = (SELECT AccessBR_CODE FROM access WHERE AccessUserName = ?)",
                    Integer.class, Integer.valueOf(changed.get("AccessTellerNumber")), current.get("AccessUserName"), current.get("AccessUserName"));
                if (others != null && others > 0) throw new ResponseStatusException(HttpStatus.CONFLICT, "Drawer " + changed.get("AccessTellerNumber") + " was just given to someone else. Nothing was saved. Reload the account and choose another drawer.");
            }

            String sets = String.join(", ", changed.keySet().stream().map((c) -> c + " = ?").toList());
            List<Object> args = new ArrayList<>(changed.values());
            args.add(current.get("AccessUserName"));
            jdbc.update("UPDATE access SET " + sets + " WHERE AccessUserName = ?", args.toArray());
            for (var e : changed.entrySet()) audit(by, "UPDATE:" + e.getKey(), current.get("AccessUserName"), current.get(e.getKey()), e.getValue());
            return new EditResult(changed.size());
        });
    }

    record TransChange(int code, String column, boolean allowed) {}

    record TransEditRequest(List<TransChange> changes) {}

    /** Changes what a person may do with a type of transaction. */
    @PutMapping("/transaction-types")
    EditResult editTransactionTypes(@PathVariable String username, @RequestBody TransEditRequest req, Authentication auth) {
        if (!editAvailable()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Changes are switched off on this server, so nothing can be saved. Ask your administrator to switch editing on (the server setting COOP_EDIT_ENABLED).");
        if (req.changes() == null || req.changes().isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "There is nothing to save.");
        for (TransChange c : req.changes()) {
            if (!TRANSACTION_COLUMNS.contains(c.column())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The permission '" + c.column() + "' cannot be edited.");
        }
        String by = auth.getName();
        return tx.execute((status) -> {
            List<int[]> ids = jdbc.query("SELECT AccessBR_CODE, AccessID FROM access WHERE AccessUserName = ? FOR UPDATE", (rs, i) -> new int[] {rs.getInt(1), rs.getInt(2)}, username);
            if (ids.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "That user was not found; they may have been removed or the name mistyped. Reload the list of users and choose again.");
            String problem = UserEditRules.problem(by, levelOf(by, "SUPERADMIN"), username, levelOf(username, "USER"), false);
            if (problem != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, problem);
            int branch = ids.get(0)[0];
            int userId = ids.get(0)[1];
            int changed = 0;
            for (TransChange c : req.changes()) {
                if (setRight(jdbc, by, username, branch, userId, c.code(), c.column(), c.allowed(), null)) changed++;
            }
            return new EditResult(changed);
        });
    }

    /**
     * Gives or takes one transaction right (column CAN_FIND or CAN_NEW) with its audit row; a type the person never had starts with nothing allowed.
     * Also used when a job role changes (JobRoleController). Returns whether anything changed.
     */
    static boolean setRight(JdbcTemplate jdbc, String by, String username, int branch, int userId, int code, String column, boolean allowed, String reason) {
        List<Integer> now = jdbc.query("SELECT " + column + " FROM access_trans WHERE BR_CODE = ? AND USERID = ? AND TR_CODE = ? FOR UPDATE",
            (rs, i) -> rs.getInt(1), branch, userId, code);
        if (now.isEmpty()) {
            Integer known = jdbc.queryForObject("SELECT COUNT(*) FROM transtype WHERE TransTypeID = ?", Integer.class, code);
            if (known == null || known == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Transaction type " + code + " is not in this cooperative's list of types. Nothing was saved. Reload the page and choose again.");
            jdbc.update("INSERT INTO access_trans (BR_CODE, USERID, TR_CODE, " + String.join(", ", TRANSACTION_COLUMNS) + ") VALUES (?, ?, ?"
                + ", 0".repeat(TRANSACTION_COLUMNS.size()) + ")", branch, userId, code);
            now = List.of(0);
        }
        int next = allowed ? 1 : 0;
        if (now.get(0) == next) return false;
        jdbc.update("UPDATE access_trans SET " + column + " = ? WHERE BR_CODE = ? AND USERID = ? AND TR_CODE = ?", next, branch, userId, code);
        AuditLog.write(jdbc, by, "TRANS:" + code + ":" + column, "user", username, String.valueOf(now.get(0)), String.valueOf(next), reason);
        return true;
    }

    private void audit(String by, String action, String subject, String prev, String next) {
        AuditLog.write(jdbc, by, action, "user", subject, prev, next, null);
    }

    private static boolean sameValue(Spec spec, String a, String b) {
        return spec.kind().equals("list") ? UserEditRules.sameList(a, b) : UserEditRules.same(spec.kind(), a, b);
    }

    /** Character limits of the access table's text columns, read once. */
    private Map<String, Integer> columnLengths() {
        Map<String, Integer> l = lengths;
        if (l == null) {
            lengths = l = db.textColumnLengths("access");
        }
        return l;
    }

    private static String describe(Map<Integer, String> table, String code) {
        if (table == null) return code;
        try {
            String text = table.get(Integer.parseInt(code));
            return text != null ? text : code;
        } catch (NumberFormatException e) {
            return code;
        }
    }
}

package ph.coop.core.loan;



import static ph.coop.core.web.ApiErrors.bad;import ph.coop.core.audit.AuditLog;import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import ph.coop.core.accounting.ChartOfAccountsController;
import ph.coop.core.accounting.ProductRoles;
import ph.coop.core.db.Db;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Loan setup for administrators: the loan types (sltype, class 12), the loan purposes and the collateral types.
 * <p>
 * Only people with ROLE_ADMIN (the legacy ADMIN and SUPERADMIN levels) may use it, and every change is written to the audit log with the values
 * before and after and the reason given. A loan type is never deleted, because loans and applications point at it; it is disabled instead, which
 * hides it from new applications. A new type is a copy of an existing one (its ledger accounts in glcontrol and its deductions in loansldeduc
 * come along), with the fields below changed. A change to a type affects new applications only: a loan keeps the setup it was made with.
 */
@RestController
@RequestMapping("/api/admin/loan-setup")
@PreAuthorize("hasRole('ADMIN')")
public class LoanSetupController {

    static final int LOAN_CLASS = 12;
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Set<Integer> YEAR_DAYS = Set.of(360, 365);
    /** A loan type's term is counted in months (4) or years (7) of the old term list; a type stored with another unit keeps it until its unit is changed. */
    static final Set<Integer> TERM_UNITS = Set.of(4, 7);

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final Db db;

    LoanSetupController(JdbcTemplate jdbc, Clock clock, Db db, ProductRoles roles, ChartOfAccountsController chart) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.db = db;
        this.roles = roles;
        this.chart = chart;
    }

    private final ChartOfAccountsController chart;

    private final ProductRoles roles;

    /** What an administrator sets on a loan type. Every other column of the type is left as it is. */
    public record TypeForm(String name, String fullName, Integer terms, Integer termUnit, Integer principalMode, Integer interestMode, Integer amortization,
                           BigDecimal interestRate, BigDecimal penaltyRate, BigDecimal serviceFeeRate, Integer minCoMakers, Boolean requireCollateral,
                           Integer priority, Integer yearDays, Boolean disabled, String reason, Integer dayCount) {
        /** Without the day count: it is left as it is. */
        public TypeForm(String name, String fullName, Integer terms, Integer termUnit, Integer principalMode, Integer interestMode, Integer amortization,
                        BigDecimal interestRate, BigDecimal penaltyRate, BigDecimal serviceFeeRate, Integer minCoMakers, Boolean requireCollateral,
                        Integer priority, Integer yearDays, Boolean disabled, String reason) {
            this(name, fullName, terms, termUnit, principalMode, interestMode, amortization, interestRate, penaltyRate, serviceFeeRate, minCoMakers, requireCollateral,
                priority, yearDays, disabled, reason, null);
        }
    }

    public record TypeRow(int code, String name, String fullName, Integer terms, Integer termUnit, Integer principalMode, Integer interestMode, Integer amortization,
                          BigDecimal interestRate, BigDecimal penaltyRate, BigDecimal serviceFeeRate, Integer minCoMakers, boolean requireCollateral,
                          Integer priority, Integer yearDays, boolean disabled, long loans, long applications, String unavailable, Integer dayCount,
                          List<String> missingLinks, boolean netProceeds) {}

    /**
     * The ledger links a loan type cannot post without (principal while current, interest paid, service fee, penalty), with the words Loan Setup shows for
     * each: a type missing any is not ready, and Loan Setup leads its administrator to COA Links.
     */
    static final Map<String, String> NEEDED_LINKS = new LinkedHashMap<>();
    static {
        NEEDED_LINKS.put("11/11", "Principal · Current");
        NEEDED_LINKS.put("23", "Interest paid");
        NEEDED_LINKS.put("31", "Service fee");
        NEEDED_LINKS.put("41", "Penalty");
    }

    public record Option(int id, String name) {}

    public record Lists(List<Option> termUnits, List<Option> paymentModes, List<Option> amortizations, List<Option> loanClasses) {}

    /** {@code kind}: for a collateral type, what it is (COLLATERAL_KINDS), which decides the limits on a loan it secures; null for a purpose. */
    public record NamedRow(int id, String name, Integer loanClass, long uses, String kind) {
        public NamedRow(int id, String name, Integer loanClass, long uses) { this(id, name, loanClass, uses, null); }
    }

    /** A collateral type's kind and the one-letter code the old system stored it as (collateraltype.CollateralTypeOLDID). */
    static final Map<String, String> COLLATERAL_KINDS = new java.util.LinkedHashMap<>();
    static {
        COLLATERAL_KINDS.put("NONE", "N");
        COLLATERAL_KINDS.put("REAL_ESTATE", "R");
        COLLATERAL_KINDS.put("CHATTEL", "C");
        COLLATERAL_KINDS.put("DEPOSIT", "X");
        COLLATERAL_KINDS.put("SALARY", "L");
        COLLATERAL_KINDS.put("OTHER", "O");
    }

    /** The kind a stored code stands for; a type made before kinds were kept counts as Other. */
    static String collateralKind(String code) {
        String c = code == null ? "" : code.trim().toUpperCase(java.util.Locale.ENGLISH);
        if (c.equals("N")) return "NONE";
        if (c.equals("L")) return "SALARY";
        return switch (LendingRules.CollateralKind.of(c)) { case REAL_ESTATE -> "REAL_ESTATE"; case CHATTEL -> "CHATTEL"; case DEPOSIT -> "DEPOSIT"; case OTHER -> "OTHER"; };
    }

    private String collateralCode(Named in) {
        String k = in.kind() == null ? "" : in.kind().trim();
        String code = COLLATERAL_KINDS.get(k);
        if (code == null) throw bad("Choose what kind of collateral this is (real estate, chattel, deposit, salary, other or none): the loan limits depend on it. Nothing was saved.");
        return code;
    }

    public record Named(String name, Integer loanClass, String reason, String kind) {
        public Named(String name, Integer loanClass, String reason) { this(name, loanClass, reason, null); }
    }


    private int branch(Authentication auth) {
        List<Integer> r = jdbc.queryForList("SELECT AccessBR_CODE FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0 LIMIT 1", Integer.class, auth.getName());
        if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You are signed in with an account that is not in the cooperative's staff list, so this cannot be done with it. Sign in with your own staff account, or ask an administrator to add you in Settings > Users.");
        return r.get(0);
    }

    private Integer userId(Authentication auth) {
        List<Integer> r = jdbc.queryForList("SELECT AccessID FROM access WHERE AccessUserName = ? LIMIT 1", Integer.class, auth.getName());
        return r.isEmpty() ? null : r.get(0);
    }

    private List<Option> options(String sql) {
        return jdbc.query(sql, (rs, i) -> new Option(rs.getInt(1), rs.getString(2)));
    }

    /** The lists the type form chooses from. */
    @GetMapping("/lists")
    public Lists lists() {
        return new Lists(options("SELECT TermID, TermDesc FROM term ORDER BY TermID"), options("SELECT PaymentModeID, PaymentModeDesc FROM paymentmode ORDER BY PaymentModeID"),
            // only the kinds a schedule can be worked out for, and any other a loan type still has (so its form shows it)
            jdbc.query("SELECT a.AmorTypeID, a.AmorTypeDesc FROM amortype a WHERE a.AmorTypeID IN (?, ?) OR EXISTS (SELECT 1 FROM sltype s WHERE s.SLTypeAMORTYPE = a.AmorTypeID AND s.SLTypeSLC_CODE = ?) ORDER BY a.AmorTypeID",
                (rs, i) -> new Option(rs.getInt(1), rs.getString(2)), LoanSchedule.DIMINISHING, LoanSchedule.ANNUITY, LOAN_CLASS),
            options("SELECT LoanClassID, LoanClassDesc FROM loanclass ORDER BY LoanClassID"));
    }

    private static final String TYPE_SELECT = """
            SELECT s.SLTypeSLT_CODE, s.SLTypeM_DESC, s.SLTypeM_DESC2, s.SLTypeTERMS, s.SLTypeTERM_PERD, s.SLTypePPMT_MODE, s.SLTypeIPMT_MODE, s.SLTypeAMORTYPE,
                   s.SLTypeINT_RATE, s.SLTypePEN_RATE, s.SLTypeSF_RATE, s.SLTypeMINCOMKR, s.SLTypeRequireCollateral, s.SLTypePriority, s.SLTypeNDAYS_1YEAR_INTLOAN,
                   s.SLTypeIsDisabled,
                   (SELECT COUNT(*) FROM loan l WHERE l.LoanBR_CODE = s.SLTypeBR_CODE AND l.LoanSLC_CODE = s.SLTypeSLC_CODE AND l.LoanSLT_CODE = s.SLTypeSLT_CODE),
                   (SELECT COUNT(*) FROM loanapp a WHERE a.BR_CODE = s.SLTypeBR_CODE AND a.SLC_CODE = s.SLTypeSLC_CODE AND a.SLT_CODE = s.SLTypeSLT_CODE),
                   s.SLTypeND_FLAG,
                   (SELECT COUNT(*) FROM glcontrol g WHERE g.GLControlBR_CODE = s.SLTypeBR_CODE AND g.GLControlSLC_CODE = s.SLTypeSLC_CODE AND g.GLControlSLT_CODE = s.SLTypeSLT_CODE
                      AND g.GLControlSLE_CODE = 11 AND g.GLControlCTS_NUM = 11),
                   (SELECT COUNT(*) FROM glcontrol g WHERE g.GLControlBR_CODE = s.SLTypeBR_CODE AND g.GLControlSLC_CODE = s.SLTypeSLC_CODE AND g.GLControlSLT_CODE = s.SLTypeSLT_CODE
                      AND g.GLControlSLE_CODE = 23),
                   (SELECT COUNT(*) FROM glcontrol g WHERE g.GLControlBR_CODE = s.SLTypeBR_CODE AND g.GLControlSLC_CODE = s.SLTypeSLC_CODE AND g.GLControlSLT_CODE = s.SLTypeSLT_CODE
                      AND g.GLControlSLE_CODE = 31),
                   (SELECT COUNT(*) FROM glcontrol g WHERE g.GLControlBR_CODE = s.SLTypeBR_CODE AND g.GLControlSLC_CODE = s.SLTypeSLC_CODE AND g.GLControlSLT_CODE = s.SLTypeSLT_CODE
                      AND g.GLControlSLE_CODE = 41),
                   (SELECT COUNT(*) FROM loansldeduc d WHERE d.BR_CODE = s.SLTypeBR_CODE AND d.SLC_CODE = s.SLTypeSLC_CODE AND d.SLT_CODE = s.SLTypeSLT_CODE
                      AND d.SLBEHAVIOR = 6)
            FROM sltype s WHERE s.SLTypeBR_CODE = ? AND s.SLTypeSLC_CODE = ?""";

    private static Integer intOf(java.sql.ResultSet rs, int col) throws java.sql.SQLException {
        Object o = rs.getObject(col);
        return o == null ? null : ((Number) o).intValue();
    }

    private TypeRow row(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("SLTypeTERMS", rs.getObject(4)); d.put("SLTypeTERM_PERD", rs.getObject(5)); d.put("SLTypePPMT_MODE", rs.getObject(6));
        d.put("SLTypeAMORTYPE", rs.getObject(8)); d.put("SLTypeINT_RATE", rs.getBigDecimal(9));
        return new TypeRow(rs.getInt(1), rs.getString(2), rs.getString(3), intOf(rs, 4), intOf(rs, 5), intOf(rs, 6), intOf(rs, 7), intOf(rs, 8), rs.getBigDecimal(9),
            rs.getBigDecimal(10), rs.getBigDecimal(11), intOf(rs, 12), rs.getInt(13) != 0, intOf(rs, 14), intOf(rs, 15), rs.getInt(16) != 0, rs.getLong(17), rs.getLong(18),
            LoanApplicationController.unsupported(d), intOf(rs, 19), missingLinks(rs.getLong(20), rs.getLong(21), rs.getLong(22), rs.getLong(23)), rs.getLong(24) > 0);
    }

    /** The needed links a type lacks, in Loan Setup's words, from the counts of principal (current), interest paid, service fee and penalty links. */
    static List<String> missingLinks(long principal, long interest, long serviceFee, long penalty) {
        List<String> out = new ArrayList<>();
        long[] have = {principal, interest, serviceFee, penalty};
        int i = 0;
        for (String label : NEEDED_LINKS.values()) if (have[i++] == 0) out.add(label);
        return out;
    }

    /** Every loan type of the branch, disabled ones included, with how many loans and applications use it and whether the application screen can use it yet. */
    @GetMapping("/types")
    public List<TypeRow> types(Authentication auth) {
        return jdbc.query(TYPE_SELECT + " ORDER BY COALESCE(s.SLTypeIsDisabled, 0), s.SLTypeM_DESC", (rs, i) -> row(rs), branch(auth), LOAN_CLASS);
    }

    private TypeRow find(int branch, int code) {
        List<TypeRow> r = jdbc.query(TYPE_SELECT + " AND s.SLTypeSLT_CODE = ?", (rs, i) -> row(rs), branch, LOAN_CLASS, code);
        if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such loan type.");
        return r.get(0);
    }

    /** The longest loan type name (both name columns hold 100 since PostgreSQL V048 / MySQL V085). */
    static final int NAME_MAX = 100;

    /** Checks the form and returns the column values it sets, keyed by column name. Whatever the form leaves null is stored as empty. */
    Map<String, Object> columns(TypeForm f, int branch, Integer exceptCode) {
        if (f == null) throw bad("Nothing to save.");
        String name = f.name() == null ? "" : f.name().trim();
        if (name.isEmpty() || name.length() > NAME_MAX) throw bad("The name is required, up to " + NAME_MAX + " characters.");
        List<Integer> same = jdbc.queryForList("SELECT SLTypeSLT_CODE FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND LOWER(SLTypeM_DESC) = ?", Integer.class, branch, LOAN_CLASS, name.toLowerCase());
        if (same.stream().anyMatch((c) -> !c.equals(exceptCode))) throw bad("Another loan type is already called " + name + ".");
        if (f.terms() != null && (f.terms() < 1 || f.terms() > 600)) throw bad("The term must be 1 to 600.");
        if ((f.terms() == null) != (f.termUnit() == null)) throw bad("Give both the term and its unit, or neither.");
        checkRef("term", "TermID", f.termUnit(), "term unit");
        if (f.termUnit() != null && !TERM_UNITS.contains(f.termUnit())) {
            Integer stored = exceptCode == null ? null : jdbc.queryForList("SELECT SLTypeTERM_PERD FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?",
                Integer.class, branch, LOAN_CLASS, exceptCode).stream().findFirst().orElse(null);
            if (!f.termUnit().equals(stored))
                throw bad("A loan type's term is counted in months or years. Choose Months or Years under Counted in, and give the term in that unit; nothing was saved.");
        }
        checkRef("paymentmode", "PaymentModeID", f.principalMode(), "principal payment mode");
        checkRef("paymentmode", "PaymentModeID", f.interestMode(), "interest payment mode");
        checkRef("amortype", "AmorTypeID", f.amortization(), "amortization");
        percent(f.interestRate(), "interest rate");
        String overCap = LendingRules.typeRate(f.interestRate(), ph.coop.core.config.Policies.decimalNow(ph.coop.core.config.Policies.LOAN_MAX_MONTHLY_RATE));
        if (overCap != null) throw bad(overCap + " Nothing was saved.");
        percent(f.penaltyRate(), "penalty rate");
        percent(f.serviceFeeRate(), "service fee rate");
        if (f.minCoMakers() != null && (f.minCoMakers() < 0 || f.minCoMakers() > 20)) throw bad("The minimum number of co-makers is 0 to 20.");
        if (f.priority() != null && (f.priority() < 0 || f.priority() > 999)) throw bad("The order number is 0 to 999.");
        if (f.yearDays() != null && !YEAR_DAYS.contains(f.yearDays())) throw bad("Days in a year for interest is 360 or 365.");
        if (f.dayCount() != null && f.dayCount() != 1 && f.dayCount() != 2) throw bad("Interest days is 30 days a month or the real days.");
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("SLTypeM_DESC", name);
        c.put("SLTypeM_DESC2", name); // one name: the old system's full-name column gets the same
        c.put("SLTypeTERMS", f.terms());
        c.put("SLTypeTERM_PERD", f.termUnit());
        c.put("SLTypePPMT_MODE", f.principalMode());
        c.put("SLTypeIPMT_MODE", f.interestMode());
        c.put("SLTypeAMORTYPE", f.amortization());
        c.put("SLTypeINT_RATE", f.interestRate());
        c.put("SLTypePEN_RATE", f.penaltyRate());
        c.put("SLTypeSF_RATE", f.serviceFeeRate());
        c.put("SLTypeMINCOMKR", f.minCoMakers());
        c.put("SLTypeRequireCollateral", Boolean.TRUE.equals(f.requireCollateral()) ? 1 : 0);
        c.put("SLTypePriority", f.priority());
        c.put("SLTypeNDAYS_1YEAR_INTLOAN", f.yearDays());
        c.put("SLTypeIsDisabled", Boolean.TRUE.equals(f.disabled()) ? 1 : 0);
        if (f.dayCount() != null) c.put("SLTypeND_FLAG", f.dayCount()); // left as it is when the form does not say
        return c;
    }

    private void checkRef(String table, String idColumn, Integer id, String what) {
        if (id == null) return;
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE " + idColumn + " = ?", Integer.class, id);
        if (n == null || n == 0) throw bad("No such " + what + ".");
    }

    private static void percent(BigDecimal v, String what) {
        if (v != null && (v.signum() < 0 || v.compareTo(BigDecimal.valueOf(100)) > 0 || v.scale() > 2)) throw bad("The " + what + " is 0 to 100, with at most 2 decimals.");
    }

    private static String reason(String r) {
        if (r == null || r.isBlank()) throw bad("Give the reason for this change.");
        String t = r.trim();
        return t.length() > 255 ? t.substring(0, 255) : t;
    }

    /** A reason for adding something new: optional (nothing changed, so there is nothing to explain); left out, the audit log says what was done. */
    private static String createReason(String r, String what) {
        return r == null || r.isBlank() ? what : reason(r);
    }

    private void audit(Authentication auth, String action, String entity, String id, Object prev, Object next, String reason) {
        AuditLog.write(jdbc, auth.getName(), action, entity, id, json(prev), json(next), reason);
    }

    private static String json(Object o) {
        if (o == null) return null;
        try {
            return JSON.writeValueAsString(o);
        } catch (JsonProcessingException e) {
            return String.valueOf(o);
        }
    }

    /** The changed fields only, before and after. */
    private static Map<String, Map<String, Object>> diff(Map<String, Object> before, Map<String, Object> after) {
        Map<String, Object> was = new LinkedHashMap<>(), now = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : after.entrySet()) {
            Object old = before.get(e.getKey());
            boolean same = old == null ? e.getValue() == null
                : e.getValue() != null && (old instanceof Number && e.getValue() instanceof Number ? new BigDecimal(old.toString()).compareTo(new BigDecimal(e.getValue().toString())) == 0 : old.toString().equals(e.getValue().toString()));
            if (!same) { was.put(e.getKey(), old); now.put(e.getKey(), e.getValue()); }
        }
        return Map.of("was", was, "now", now);
    }

    /** One line of a loan type's ledger wiring: what the event is for, which loan status it applies to (principal only), and the chart account it posts to. */
    /**
     * One ledger link of a loan type. sharedWith: how many other loan types post to the same account. copiedFromAlone: the name of the type this one was
     * copied from, when that type is the only other one posting there (its own account, brought by the copy: the new type usually needs its own); else null.
     */
    public record WiredAccount(int event, String what, Integer status, String statusName, String account, String accountName, boolean accountActive, String remarks, boolean removable,
                               int sharedWith, String copiedFromAlone) {}

    private static final java.util.regex.Pattern COPIED_FROM = java.util.regex.Pattern.compile("\"copiedFrom\"\\s*:\\s*(\\d+)");

    /** The loan type this one was copied from, read from its create row in the audit log; null when made from scratch or made before the audit log. */
    Integer copiedFrom(int branch, int code) {
        List<String> made = jdbc.queryForList("SELECT new_value FROM ecis_audit_log WHERE action = 'loan.type.create' AND entity = 'loan_type' AND entity_id = ? ORDER BY at DESC, id DESC",
            String.class, branch + "/" + LOAN_CLASS + "/" + code);
        if (made.isEmpty() || made.get(0) == null) return null;
        java.util.regex.Matcher m = COPIED_FROM.matcher(made.get(0));
        return m.find() ? Integer.valueOf(m.group(1)) : null;
    }

    static String eventRole(int e) {
        return switch (e) {
            case 11 -> "Principal (loan balance)";
            case 21 -> "Accrued interest receivable";
            case 22 -> "Unearned interest";
            case 23 -> "Interest paid (income)";
            case 24 -> "Interest earned";
            case 25 -> "Interest waived";
            case 26 -> "Interest rebate";
            case 31 -> "Service fee";
            case 36 -> "Collection fee";
            case 37 -> "Insurance";
            case 41 -> "Penalty / fines";
            case 42 -> "Penalty waived";
            default -> "Event " + e;
        };
    }

    private static String statusName(int n) {
        return switch (n) {
            case 11 -> "Current";
            case 12 -> "Past due";
            case 13 -> "In litigation";
            case 14 -> "Restructured";
            default -> null;
        };
    }

    /** Where a loan type posts its principal, interest, penalty, fees and the rest in the chart of accounts (read only: the wiring is copied when a type is created). */
    @GetMapping("/types/{code}/accounts")
    public List<WiredAccount> accounts(@PathVariable int code, Authentication auth) {
        int branch = branch(auth);
        find(branch, code);
        // which other loan types post to each of this type's accounts, and the type it was copied from
        Map<String, Set<Integer>> others = new java.util.HashMap<>();
        jdbc.query("""
            SELECT DISTINCT o.GLControlACCT_CODE, o.GLControlSLT_CODE FROM glcontrol o
            WHERE o.GLControlBR_CODE = ? AND o.GLControlSLC_CODE = ? AND o.GLControlSLT_CODE <> ?
              AND o.GLControlACCT_CODE IN (SELECT g.GLControlACCT_CODE FROM glcontrol g WHERE g.GLControlBR_CODE = ? AND g.GLControlSLC_CODE = ? AND g.GLControlSLT_CODE = ?)
            ORDER BY o.GLControlACCT_CODE, o.GLControlSLT_CODE
            """, (rs) -> { others.computeIfAbsent(rs.getString(1), (k) -> new java.util.TreeSet<>()).add(rs.getInt(2)); }, branch, LOAN_CLASS, code, branch, LOAN_CLASS, code);
        Integer source = copiedFrom(branch, code);
        List<String> sourceName = source == null ? List.of()
            : jdbc.queryForList("SELECT SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?", String.class, branch, LOAN_CLASS, source);
        return jdbc.query("""
            SELECT g.GLControlSLE_CODE, g.GLControlCTS_NUM, g.GLControlACCT_CODE, c.COADesc, COALESCE(c.COAisdisabled, 0), g.Remarks
            FROM glcontrol g LEFT JOIN coa c ON c.COABR_CODE = g.GLControlBR_CODE AND c.COAID = g.GLControlACCT_CODE
            WHERE g.GLControlBR_CODE = ? AND g.GLControlSLC_CODE = ? AND g.GLControlSLT_CODE = ?
            ORDER BY g.GLControlSLE_CODE, g.GLControlCTS_NUM
            """, (rs, i) -> {
            int e = rs.getInt(1);
            int n = rs.getInt(2);
            Integer st = e == 11 ? n : null;
            Set<Integer> with = others.getOrDefault(rs.getString(3), Set.of());
            String alone = !sourceName.isEmpty() && with.equals(Set.of(source)) ? sourceName.get(0) : null;
            return new WiredAccount(e, eventRole(e), st, st == null ? null : statusName(n), rs.getString(3), rs.getString(4), rs.getInt(5) == 0, rs.getString(6), !REQUIRED_LINKS.contains(e),
                with.size(), alone);
        }, branch, LOAN_CLASS, code);
    }

    /** An add or change of one ledger link. For principal (event 11) {@code status} is the loan status 11 to 14; for every other event it is ignored. */
    public record LinkIn(int event, Integer status, String account, String reason) {}

    /** Events a loan type may be linked on. */
    private static final Set<Integer> LINK_EVENTS = Set.of(11, 21, 22, 23, 24, 25, 26, 31, 36, 37, 41, 42);

    /** Links every posting needs: principal, interest paid, service fee and penalty. They can be pointed at another account but never removed. */
    private static final Set<Integer> REQUIRED_LINKS = Set.of(11, 23, 31, 41);

    private static int linkNumber(int event, Integer status) {
        if (!LINK_EVENTS.contains(event)) throw bad("That kind of posting cannot be linked.");
        if (event != 11) return 99;
        if (status == null || status < 11 || status > 14) throw bad("Choose the loan status for principal: 11 current, 12 past due, 13 in litigation or 14 restructured.");
        return status;
    }

    /** The account must exist in the chart, be a detail account (not a heading) and be switched on. */
    private void requirePostable(int branch, String account) {
        if (account == null || account.isBlank()) throw bad("Give the account number.");
        List<Map<String, Object>> found = jdbc.queryForList("SELECT COAacct_tag AS tag, COALESCE(COAisdisabled, 0) AS off FROM coa WHERE COABR_CODE = ? AND COAID = ?", branch, account.trim());
        if (found.isEmpty()) throw bad("Account " + account.trim() + " is not in the chart of accounts.");
        if (!"D".equals(found.get(0).get("tag"))) throw bad("Account " + account.trim() + " is a heading account; choose a detail account.");
        if (((Number) found.get(0).get("off")).intValue() != 0) throw bad("Account " + account.trim() + " is switched off.");
    }

    private Map<String, Object> link(int branch, int type, int event, int number) {
        List<Map<String, Object>> found = jdbc.queryForList("SELECT GLControlACCT_CODE AS account FROM glcontrol WHERE GLControlBR_CODE = ? AND GLControlSLC_CODE = ? AND GLControlSLT_CODE = ? AND GLControlSLE_CODE = ? AND GLControlCTS_NUM = ?",
            branch, LOAN_CLASS, type, event, number);
        return found.isEmpty() ? null : found.get(0);
    }

    /** Adds a ledger link that the loan type does not have. It copies the balance side and payment class that other loan types use for the same kind of posting. */
    @PostMapping("/types/{code}/accounts")
    @Transactional
    public List<WiredAccount> addLink(@PathVariable int code, @RequestBody LinkIn in, Authentication auth) {
        int branch = branch(auth);
        find(branch, code);
        String why = reason(in.reason());
        int number = linkNumber(in.event(), in.status());
        requirePostable(branch, in.account());
        if (link(branch, code, in.event(), number) != null) throw bad("This loan type already has that link. Change it instead.");
        requireRightHeading(branch, code, in.event(), number, in.account().trim());
        insertLink(branch, code, in.event(), number, in.account().trim(), auth, why);
        return accounts(code, auth);
    }

    /**
     * Writes one ledger link with its audit row. The balance side and payment class are those other loan types use for the same kind of posting, or, on a
     * cooperative with no such link yet, the usual ones ({@link LoanLinkPlanRules#DEFAULT_SETTINGS}).
     */
    private void insertLink(int branch, int code, int event, int number, String account, Authentication auth, String why) {
        List<Map<String, Object>> pattern = jdbc.queryForList("""
            SELECT BAL_TYPE, LoanPayRepClass FROM glcontrol WHERE GLControlBR_CODE = ? AND GLControlSLC_CODE = ? AND GLControlSLE_CODE = ? AND GLControlCTS_NUM = ?
            GROUP BY BAL_TYPE, LoanPayRepClass ORDER BY COUNT(*) DESC LIMIT 1
            """, branch, LOAN_CLASS, event, number);
        Object bal, rep;
        if (!pattern.isEmpty()) { bal = pattern.get(0).get("BAL_TYPE"); rep = pattern.get(0).get("LoanPayRepClass"); }
        else {
            int[] d = LoanLinkPlanRules.DEFAULT_SETTINGS.get(event);
            if (d == null) throw bad("No other loan type uses this kind of posting yet, so its settings are not known. Set up principal, interest paid, service fee and penalty first; nothing was added.");
            bal = d[0]; rep = d[1];
        }
        jdbc.update("INSERT INTO glcontrol (GLControlBR_CODE, GLControlSLC_CODE, GLControlSLT_CODE, GLControlSLE_CODE, GLControlCTS_NUM, GLControlACCT_CODE, BAL_TYPE, LoanPayRepClass) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            branch, LOAN_CLASS, code, event, number, account, bal, rep);
        audit(auth, "loan.type.link.add", "loan_type", String.valueOf(code), null, Map.of("event", event, "status", number, "account", account), why);
    }

    /** The accounts the other loan types of the branch use for one link, with each account's name and heading and the type's name. */
    private List<LoanLinkPlanRules.Use> uses(int branch, int exceptCode, int event, int number) {
        return jdbc.query("""
            SELECT g.GLControlACCT_CODE, c.COADesc, c.COAacct_sum, s.SLTypeM_DESC
            FROM glcontrol g
            JOIN sltype s ON s.SLTypeBR_CODE = g.GLControlBR_CODE AND s.SLTypeSLC_CODE = g.GLControlSLC_CODE AND s.SLTypeSLT_CODE = g.GLControlSLT_CODE
            LEFT JOIN coa c ON c.COABR_CODE = g.GLControlBR_CODE AND c.COAID = g.GLControlACCT_CODE
            WHERE g.GLControlBR_CODE = ? AND g.GLControlSLC_CODE = ? AND g.GLControlSLE_CODE = ? AND g.GLControlCTS_NUM = ? AND g.GLControlSLT_CODE <> ?
            ORDER BY g.GLControlSLT_CODE
            """, (rs, i) -> new LoanLinkPlanRules.Use(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4)), branch, LOAN_CLASS, event, number, exceptCode);
    }

    private String coaName(int branch, String code) {
        return code == null ? null : jdbc.queryForList("SELECT COADesc FROM coa WHERE COABR_CODE = ? AND COAID = ?", String.class, branch, code).stream().findFirst().orElse(null);
    }

    private String headingOf(int branch, String account) {
        return jdbc.queryForList("SELECT COAacct_sum FROM coa WHERE COABR_CODE = ? AND COAID = ?", String.class, branch, account).stream().findFirst().orElse(null);
    }

    /** Principal of one status may not post under the heading this cooperative keeps another status's principal under (a past-due account under RESTRUCTURED). */
    private void requireRightHeading(int branch, int code, int event, int status, String account) {
        if (event != 11) return;
        String problem = headingProblem(branch, code, status, account, headingOf(branch, account));
        if (problem != null) throw bad(problem);
    }

    private String headingProblem(int branch, int code, int status, String account, String heading) {
        Map<Integer, String> headings = new LinkedHashMap<>();
        for (int st = 11; st <= 14; st++) {
            String h = LoanLinkPlanRules.usualHeading(uses(branch, code, 11, st));
            if (h != null) headings.put(st, h);
        }
        Map<String, String> names = new LinkedHashMap<>();
        for (String h : headings.values()) names.put(h, coaName(branch, h));
        if (heading != null) names.putIfAbsent(heading, coaName(branch, heading));
        return LoanLinkPlanRules.wrongHeading(status, account, heading, headings, names);
    }

    /**
     * One link of a loan type's account plan: LINKED (already set: {@code account}), SHARE (will use the account most types share), CREATE (will make
     * {@code account} named {@code accountName} under {@code heading}), CHOOSE (no other type to learn from: a heading must be chosen).
     */
    public record PlanRow(String key, int event, int status, String label, String action, String account, String accountName, String heading, String headingName) {}

    /** The headings chosen for links the plan cannot work out (CHOOSE), keyed by the row's key, and the reason kept in the audit log. */
    public record PlanIn(Map<String, String> headings, String reason) {}

    /** What Set up accounts would do for each link this loan type needs, learned from how the cooperative's other loan types are set up. Nothing is written. */
    @GetMapping("/types/{code}/account-plan")
    public List<PlanRow> accountPlan(@PathVariable int code, Authentication auth) {
        int branch = branch(auth);
        find(branch, code);
        return plan(branch, code, Map.of());
    }

    private List<PlanRow> plan(int branch, int code, Map<String, String> chosen) {
        String typeName = find(branch, code).name();
        Set<String> taken = new java.util.HashSet<>(jdbc.queryForList("SELECT COAID FROM coa WHERE COABR_CODE = ?", String.class, branch));
        List<PlanRow> out = new ArrayList<>();
        for (LoanLinkPlanRules.Link l : LoanLinkPlanRules.LINKS) {
            Map<String, Object> have = link(branch, code, l.event(), l.status());
            if (have != null) {
                String acct = (String) have.get("account");
                out.add(new PlanRow(l.key(), l.event(), l.status(), l.label(), "LINKED", acct, coaName(branch, acct), null, null));
                continue;
            }
            List<LoanLinkPlanRules.Use> uses = uses(branch, code, l.event(), l.status());
            String shared = LoanLinkPlanRules.sharedAccount(uses);
            if (shared != null) {
                out.add(new PlanRow(l.key(), l.event(), l.status(), l.label(), "SHARE", shared, coaName(branch, shared), headingOf(branch, shared), coaName(branch, headingOf(branch, shared))));
                continue;
            }
            String heading = chosen.get(l.key()) != null && !chosen.get(l.key()).isBlank() ? chosen.get(l.key()).trim() : LoanLinkPlanRules.usualHeading(uses);
            if (heading == null) {
                out.add(new PlanRow(l.key(), l.event(), l.status(), l.label(), "CHOOSE", null, LoanLinkPlanRules.accountName(uses, l.fallbackName(), typeName), null, null));
                continue;
            }
            String name = LoanLinkPlanRules.accountName(uses, l.fallbackName(), typeName);
            // an account of that name already under the heading (made before, for this type) is used rather than made twice
            List<String> same = jdbc.queryForList("SELECT COAID FROM coa WHERE COABR_CODE = ? AND COAacct_sum = ? AND LOWER(COADesc) = ? AND COAacct_tag = 'D'", String.class, branch, heading, name.toLowerCase());
            if (!same.isEmpty()) {
                out.add(new PlanRow(l.key(), l.event(), l.status(), l.label(), "SHARE", same.get(0), name, heading, coaName(branch, heading)));
                continue;
            }
            List<String> children = jdbc.queryForList("SELECT COAID FROM coa WHERE COABR_CODE = ? AND COAacct_sum = ?", String.class, branch, heading);
            String next = LoanLinkPlanRules.nextCode(heading, children, taken);
            if (next == null) throw bad("There is no free account number left under " + heading + " for " + l.label().toLowerCase() + ". Add the account in Chart of Accounts and link it here; nothing was changed.");
            taken.add(next);
            out.add(new PlanRow(l.key(), l.event(), l.status(), l.label(), "CREATE", next, name, heading, coaName(branch, heading)));
        }
        return out;
    }

    /**
     * Sets up every link this loan type still lacks, in one transaction: uses the shared accounts, makes the new accounts in the chart (audited as
     * chart.account.create) and links them (loan.type.link.add). Refused when a link still needs its heading chosen, or a chosen heading is not a
     * summary account or holds another status's principal; then nothing is written.
     */
    @PostMapping("/types/{code}/account-plan")
    @Transactional
    public List<WiredAccount> applyAccountPlan(@PathVariable int code, @RequestBody PlanIn in, Authentication auth) {
        int branch = branch(auth);
        find(branch, code);
        String why = reason(in == null ? null : in.reason());
        List<PlanRow> rows = plan(branch, code, in == null || in.headings() == null ? Map.of() : in.headings());
        List<String> open = rows.stream().filter((r) -> r.action().equals("CHOOSE")).map((r) -> r.label().toLowerCase()).toList();
        if (!open.isEmpty())
            throw bad("No other loan type shows where to put " + String.join(", ", open) + ", so choose the heading for each, then set up the accounts again; nothing was changed.");
        for (PlanRow r : rows) {
            if (r.action().equals("LINKED")) continue;
            if (r.event() == 11) {
                String problem = headingProblem(branch, code, r.status(), r.account(), r.heading());
                if (problem != null) throw bad(problem);
            }
            if (r.action().equals("CREATE")) {
                try {
                    chart.addDetailAccount(branch, r.account(), r.accountName(), r.heading(), auth, why + " (" + r.label() + " of loan type " + code + ")");
                } catch (ResponseStatusException e) {
                    throw bad("Account " + r.account() + " " + r.accountName() + " could not be made under " + r.heading() + ": " + e.getReason() + " Nothing was changed.");
                }
            } else {
                requirePostable(branch, r.account());
            }
            insertLink(branch, code, r.event(), r.status(), r.account(), auth, why);
        }
        return accounts(code, auth);
    }

    /** Points an existing link at another account. Entries already posted keep the account they were posted to. */
    @PutMapping("/types/{code}/accounts")
    @Transactional
    public List<WiredAccount> changeLink(@PathVariable int code, @RequestBody LinkIn in, Authentication auth) {
        int branch = branch(auth);
        find(branch, code);
        String why = reason(in.reason());
        int number = linkNumber(in.event(), in.status());
        requirePostable(branch, in.account());
        Map<String, Object> was = link(branch, code, in.event(), number);
        if (was == null) throw bad("This loan type has no such link. Add it instead.");
        if (in.account().trim().equals(was.get("account"))) throw bad("That is already the linked account.");
        requireRightHeading(branch, code, in.event(), number, in.account().trim());
        jdbc.update("UPDATE glcontrol SET GLControlACCT_CODE = ? WHERE GLControlBR_CODE = ? AND GLControlSLC_CODE = ? AND GLControlSLT_CODE = ? AND GLControlSLE_CODE = ? AND GLControlCTS_NUM = ?",
            in.account().trim(), branch, LOAN_CLASS, code, in.event(), number);
        audit(auth, "loan.type.link.change", "loan_type", String.valueOf(code), Map.of("event", in.event(), "status", number, "account", was.get("account")),
            Map.of("event", in.event(), "status", number, "account", in.account().trim()), why);
        return accounts(code, auth);
    }

    /** Removes a link that is not needed for posting (accrued or unearned interest, interest earned, waived or rebated, collection fee, insurance, penalty waived). */
    @DeleteMapping("/types/{code}/accounts")
    @Transactional
    public List<WiredAccount> removeLink(@PathVariable int code, @org.springframework.web.bind.annotation.RequestParam int event,
                                         @org.springframework.web.bind.annotation.RequestParam(required = false) Integer status,
                                         @org.springframework.web.bind.annotation.RequestParam String reason, Authentication auth) {
        int branch = branch(auth);
        find(branch, code);
        String why = reason(reason);
        int number = linkNumber(event, status);
        if (REQUIRED_LINKS.contains(event)) throw bad("This link is needed to post loans of this type. Point it at another account instead of removing it.");
        Map<String, Object> was = link(branch, code, event, number);
        if (was == null) throw bad("This loan type has no such link.");
        jdbc.update("DELETE FROM glcontrol WHERE GLControlBR_CODE = ? AND GLControlSLC_CODE = ? AND GLControlSLT_CODE = ? AND GLControlSLE_CODE = ? AND GLControlCTS_NUM = ?", branch, LOAN_CLASS, code, event, number);
        audit(auth, "loan.type.link.remove", "loan_type", String.valueOf(code), Map.of("event", event, "status", number, "account", was.get("account")), null, why);
        return accounts(code, auth);
    }

    @PutMapping("/types/{code}")
    @Transactional
    public TypeRow update(@PathVariable int code, @RequestBody TypeForm in, Authentication auth) {
        int branch = branch(auth);
        find(branch, code);
        String why = reason(in == null ? null : in.reason());
        Map<String, Object> after = columns(in, branch, code);
        Map<String, Object> before = jdbc.queryForMap("SELECT * FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?", branch, LOAN_CLASS, code);
        Map<String, Map<String, Object>> d = diff(before, after);
        if (d.get("was").isEmpty()) return find(branch, code);
        StringBuilder set = new StringBuilder();
        List<Object> args = new ArrayList<>();
        for (Map.Entry<String, Object> e : after.entrySet()) { set.append(set.isEmpty() ? "" : ", ").append(e.getKey()).append(" = ?"); args.add(e.getValue()); }
        set.append(", SLTypeUPDDATETIME = ?, SLTypeUpdUser = ?");
        args.add(Timestamp.valueOf(LocalDateTime.now(clock).withNano(0)));
        args.add(userId(auth));
        args.add(branch); args.add(LOAN_CLASS); args.add(code);
        jdbc.update("UPDATE sltype SET " + set + " WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?", args.toArray());
        boolean toggled = d.get("now").containsKey("SLTypeIsDisabled");
        audit(auth, toggled && d.get("now").size() == 1 ? (Boolean.TRUE.equals(in.disabled()) ? "loan.type.disable" : "loan.type.enable") : "loan.type.update", "loan_type", branch + "/" + LOAN_CLASS + "/" + code, d.get("was"), d.get("now"), why);
        return find(branch, code);
    }

    /**
     * Creates a loan type: as a copy of {@code copyFrom} (its settings, ledger accounts and deductions) with the form's values on top, or, without
     * {@code copyFrom}, from the form alone with the table's defaults for the rest (a cooperative's first loan type, when there is nothing to copy); its
     * ledger accounts are then set on COA Links.
     */
    @PostMapping("/types")
    @Transactional
    public TypeRow create(@RequestBody TypeForm in, @org.springframework.web.bind.annotation.RequestParam(required = false) Integer copyFrom, Authentication auth) {
        int branch = branch(auth);
        if (copyFrom != null) find(branch, copyFrom);
        String why = createReason(in == null ? null : in.reason(), copyFrom != null ? "Added as a copy of loan type " + copyFrom : "Added as a new loan type");
        Map<String, Object> cols = columns(in, branch, null);
        Integer next = jdbc.queryForObject("SELECT COALESCE(MAX(SLTypeSLT_CODE), 0) + 1 FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ?", Integer.class, branch, LOAN_CLASS);
        if (next == null || next > 255) throw new ResponseStatusException(HttpStatus.CONFLICT, "There is no loan type code left.");
        // case-insensitive copy: PostgreSQL names the columns in lowercase and the code puts them back in the legacy spelling
        Map<String, Object> row = new org.springframework.util.LinkedCaseInsensitiveMap<>();
        if (copyFrom != null) {
            row.putAll(jdbc.queryForMap("SELECT * FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?", branch, LOAN_CLASS, copyFrom));
            row.putAll(cols);
        } else {
            // from scratch: only what the form gives, so every column it leaves empty takes the table's default (days in a year 360, and so on)
            cols.forEach((k, v) -> { if (v != null) row.put(k, v); });
            row.put("SLTypeBR_CODE", branch);
            row.put("SLTypeSLC_CODE", LOAN_CLASS);
        }
        row.put("SLTypeSLT_CODE", next);
        row.put("SLTypeUPDDATETIME", Timestamp.valueOf(LocalDateTime.now(clock).withNano(0)));
        row.put("SLTypeUpdUser", userId(auth));
        insert("sltype", row);
        if (copyFrom != null) copyLinks(branch, copyFrom, next);
        // A type made from scratch gets the line every type's deductions end with, when the cooperative has chosen where vouchers payable are kept;
        // otherwise Loan Setup shows it missing, with where to choose that and a button to add it then.
        else if (roles.vouchersPayableOrNull(branch) != null) addNetProceeds(branch, next, roles.vouchersPayableOrNull(branch));
        Map<String, Object> shown = new LinkedHashMap<>(cols);
        shown.put("copiedFrom", copyFrom == null ? "nothing (started from scratch)" : copyFrom);
        audit(auth, "loan.type.create", "loan_type", branch + "/" + LOAN_CLASS + "/" + next, null, shown, why);
        return find(branch, next);
    }

    /**
     * Adds the net proceeds line to a loan type that has none (a type made from scratch before the cooperative chose where vouchers payable are kept): what
     * the member receives, credited to their vouchers payable, last in the list. Audited; refused when the type already has one or vouchers payable are not chosen.
     */
    @PostMapping("/types/{code}/net-proceeds")
    @Transactional
    public TypeRow addNetProceedsLine(@PathVariable int code, Authentication auth) {
        int branch = branch(auth);
        TypeRow t = find(branch, code);
        if (t.netProceeds()) throw new ResponseStatusException(HttpStatus.CONFLICT, "This loan type already has its net proceeds line, so another was not added. It is the last line on its Deductions step.");
        int vp = roles.vouchersPayable(branch, "the net proceeds line of " + t.name());
        addNetProceeds(branch, code, vp);
        audit(auth, "loan.deduction.add", "loan_type", branch + "/" + LOAN_CLASS + "/" + code, null, Map.of("line", "Net proceeds", "creditedTo", ProductRoles.PAYABLE_CLASS + "/" + vp),
            "Net proceeds line added for a loan type that had none");
        return find(branch, code);
    }

    /**
     * The old system's net proceeds row: behaviour 6, order 99, credited to the member's vouchers payable. No deduction group: groups are each cooperative's
     * own list (loandeducgroup, empty in a new one), so a fixed number refused the insert (2026-12-12, coop_bgempc).
     */
    private void addNetProceeds(int branch, int code, int vouchersPayable) {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("BR_CODE", branch); d.put("SLC_CODE", LOAN_CLASS); d.put("SLT_CODE", code);
        d.put("DESCR", "Net proceeds"); d.put("FORMULA", "1");
        d.put("DSLC_CODE", ProductRoles.PAYABLE_CLASS); d.put("DSLT_CODE", vouchersPayable); d.put("DSLE_CODE", 11);
        d.put("SLBEHAVIOR", LoanDeductionRules.BEHAVIOR_NET); d.put("ISAUTOLOAD", 1); d.put("DEDUCORDER", LoanDeductionRules.NET_ORDER);
        d.put("ISTRANSITORYDEDUCITEM", 0); d.put("ISHIDEPRINTING", 0); d.put("ISINCLUDEEFFECTIVEINTRATE", 1);
        insert("loansldeduc", d);
    }

    /** A copied type's ledger accounts (glcontrol) and deductions (loansldeduc), from {@code copyFrom} to the new type {@code next}. */
    private void copyLinks(int branch, int copyFrom, int next) {
        jdbc.update("""
            INSERT INTO glcontrol (GLControlBR_CODE, GLControlSLC_CODE, GLControlSLT_CODE, GLControlSLE_CODE, GLControlCTS_NUM, GLControlACCT_CODE, Remarks, BAL_TYPE, LoanPayRepClass, PriorityRemittance)
            SELECT GLControlBR_CODE, GLControlSLC_CODE, ?, GLControlSLE_CODE, GLControlCTS_NUM, GLControlACCT_CODE, Remarks, BAL_TYPE, LoanPayRepClass, PriorityRemittance
            FROM glcontrol WHERE GLControlBR_CODE = ? AND GLControlSLC_CODE = ? AND GLControlSLT_CODE = ?""", next, branch, LOAN_CLASS, copyFrom);
        for (Map<String, Object> d : jdbc.queryForList("SELECT * FROM loansldeduc WHERE BR_CODE = ? AND SLC_CODE = ? AND SLT_CODE = ?", branch, LOAN_CLASS, copyFrom)) {
            Map<String, Object> copy = new org.springframework.util.LinkedCaseInsensitiveMap<>();
            copy.putAll(d);
            copy.remove("ID");
            copy.put("SLT_CODE", next);
            insert("loansldeduc", copy);
        }
    }

    private void insert(String table, Map<String, Object> row) {
        String names = String.join(", ", row.keySet());
        String marks = String.join(", ", row.keySet().stream().map((k) -> "?").toList());
        jdbc.update("INSERT INTO " + table + " (" + names + ") VALUES (" + marks + ")", row.values().toArray());
    }

    // ---- loan purposes and collateral types: a code, a description, and (for purposes) the loan class --------------------------------------

    @GetMapping("/purposes")
    public List<NamedRow> purposes() {
        return jdbc.query("""
            SELECT p.LoanPurposeID, p.LoanPurposeDesc, p.LoanPurposeType, (SELECT COUNT(*) FROM loan l WHERE l.LoanPURPOSE = p.LoanPurposeID) FROM loanpurpose p ORDER BY p.LoanPurposeDesc""",
            (rs, i) -> new NamedRow(rs.getInt(1), rs.getString(2), rs.getInt(3), rs.getLong(4)));
    }

    @GetMapping("/collateral-types")
    public List<NamedRow> collateralTypes() {
        return jdbc.query("""
            SELECT c.CollateralTypeID, c.CollateralTypeDesc, (SELECT COUNT(*) FROM loan l WHERE l.LoanCOLLTYPE = c.CollateralTypeID), c.CollateralTypeOLDID FROM collateraltype c
            ORDER BY c.CollateralTypeID""",
            (rs, i) -> new NamedRow(rs.getInt(1), rs.getString(2), null, rs.getLong(3), collateralKind(rs.getString(4))));
    }

    private String description(Named in) {
        String n = in == null || in.name() == null ? "" : in.name().trim();
        if (n.isEmpty() || n.length() > 45) throw bad("The name is required, up to 45 characters.");
        return n;
    }

    @PostMapping("/purposes")
    @Transactional
    public NamedRow addPurpose(@RequestBody Named in, Authentication auth) {
        String name = description(in);
        String why = createReason(in.reason(), "Added as a new loan purpose");
        Integer cls = in.loanClass() == null ? 1 : in.loanClass();
        checkRef("loanclass", "LoanClassID", cls, "loan class");
        if (jdbc.queryForObject("SELECT COUNT(*) FROM loanpurpose WHERE LOWER(LoanPurposeDesc) = ?", Integer.class, name.toLowerCase()) > 0) throw bad("There is already a purpose called " + name + ".");
        int id = (int) db.insertReturningId("INSERT INTO loanpurpose (LoanPurposeDesc, LoanPurposeType) VALUES (?, ?)", "LoanPurposeID", name, cls);
        audit(auth, "loan.purpose.create", "loan_purpose", String.valueOf(id), null, Map.of("name", name, "loanClass", cls), why);
        return new NamedRow(id, name, cls, 0);
    }

    @PutMapping("/purposes/{id}")
    @Transactional
    public NamedRow renamePurpose(@PathVariable int id, @RequestBody Named in, Authentication auth) {
        String name = description(in);
        String why = reason(in.reason());
        Map<String, Object> before = one("SELECT LoanPurposeDesc, LoanPurposeType FROM loanpurpose WHERE LoanPurposeID = ?", id, "No such loan purpose.");
        Integer cls = in.loanClass() == null ? ((Number) before.get("LoanPurposeType")).intValue() : in.loanClass();
        checkRef("loanclass", "LoanClassID", cls, "loan class");
        if (jdbc.queryForObject("SELECT COUNT(*) FROM loanpurpose WHERE LOWER(LoanPurposeDesc) = ? AND LoanPurposeID <> ?", Integer.class, name.toLowerCase(), id) > 0) throw bad("There is already a purpose called " + name + ".");
        jdbc.update("UPDATE loanpurpose SET LoanPurposeDesc = ?, LoanPurposeType = ? WHERE LoanPurposeID = ?", name, cls, id);
        audit(auth, "loan.purpose.update", "loan_purpose", String.valueOf(id), Map.of("name", before.get("LoanPurposeDesc"), "loanClass", before.get("LoanPurposeType")), Map.of("name", name, "loanClass", cls), why);
        return purposes().stream().filter((p) -> p.id() == id).findFirst().orElseThrow();
    }

    @DeleteMapping("/purposes/{id}")
    @Transactional
    public void deletePurpose(@PathVariable int id, @org.springframework.web.bind.annotation.RequestParam String reason, Authentication auth) {
        String why = reason(reason);
        Map<String, Object> before = one("SELECT LoanPurposeDesc, LoanPurposeType FROM loanpurpose WHERE LoanPurposeID = ?", id, "No such loan purpose.");
        remove("DELETE FROM loanpurpose WHERE LoanPurposeID = ?", id, "This purpose is used by loans or other records, so it cannot be deleted.");
        audit(auth, "loan.purpose.delete", "loan_purpose", String.valueOf(id), Map.of("name", before.get("LoanPurposeDesc")), null, why);
    }

    @PostMapping("/collateral-types")
    @Transactional
    public NamedRow addCollateralType(@RequestBody Named in, Authentication auth) {
        String name = description(in);
        String why = createReason(in.reason(), "Added as a new collateral type");
        if (jdbc.queryForObject("SELECT COUNT(*) FROM collateraltype WHERE LOWER(CollateralTypeDesc) = ?", Integer.class, name.toLowerCase()) > 0) throw bad("There is already a collateral type called " + name + ".");
        // OLDID is the one-letter code of the old system, which says what kind of collateral it is
        String code = collateralCode(in);
        int id = (int) db.insertReturningId("INSERT INTO collateraltype (CollateralTypeDesc, CollateralTypeOLDID) VALUES (?, ?)", "CollateralTypeID", name, code);
        audit(auth, "loan.collateral.create", "collateral_type", String.valueOf(id), null, Map.of("name", name, "kind", in.kind()), why);
        return new NamedRow(id, name, null, 0, in.kind());
    }

    @PutMapping("/collateral-types/{id}")
    @Transactional
    public NamedRow renameCollateralType(@PathVariable int id, @RequestBody Named in, Authentication auth) {
        String name = description(in);
        String why = reason(in.reason());
        Map<String, Object> before = one("SELECT CollateralTypeDesc, CollateralTypeOLDID FROM collateraltype WHERE CollateralTypeID = ?", id, "No such collateral type.");
        String code = in.kind() == null ? (String) before.get("CollateralTypeOLDID") : collateralCode(in);
        if (jdbc.queryForObject("SELECT COUNT(*) FROM collateraltype WHERE LOWER(CollateralTypeDesc) = ? AND CollateralTypeID <> ?", Integer.class, name.toLowerCase(), id) > 0) throw bad("There is already a collateral type called " + name + ".");
        jdbc.update("UPDATE collateraltype SET CollateralTypeDesc = ?, CollateralTypeOLDID = ? WHERE CollateralTypeID = ?", name, code, id);
        audit(auth, "loan.collateral.update", "collateral_type", String.valueOf(id), Map.of("name", before.get("CollateralTypeDesc"), "kind", collateralKind((String) before.get("CollateralTypeOLDID"))),
            Map.of("name", name, "kind", collateralKind(code)), why);
        return collateralTypes().stream().filter((p) -> p.id() == id).findFirst().orElseThrow();
    }

    @DeleteMapping("/collateral-types/{id}")
    @Transactional
    public void deleteCollateralType(@PathVariable int id, @org.springframework.web.bind.annotation.RequestParam String reason, Authentication auth) {
        String why = reason(reason);
        Map<String, Object> before = one("SELECT CollateralTypeDesc FROM collateraltype WHERE CollateralTypeID = ?", id, "No such collateral type.");
        remove("DELETE FROM collateraltype WHERE CollateralTypeID = ?", id, "This collateral type is used by loans or other records, so it cannot be deleted.");
        audit(auth, "loan.collateral.delete", "collateral_type", String.valueOf(id), Map.of("name", before.get("CollateralTypeDesc")), null, why);
    }

    private Map<String, Object> one(String sql, int id, String missing) {
        List<Map<String, Object>> r = jdbc.queryForList(sql, id);
        if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, missing);
        return r.get(0);
    }

    private void remove(String sql, int id, String inUse) {
        try {
            jdbc.update(sql, id);
        } catch (DataIntegrityViolationException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, inUse);
        }
    }
}

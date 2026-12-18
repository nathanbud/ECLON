package ph.coop.core.accounting;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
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

/**
 * CDA codes (Accounting > CDA codes): the CDA Revised Standard Chart of Accounts for Cooperatives (MC 2022-24, table ecis_cda_account) beside the cooperative's
 * own chart. Every account keeps its own number (posted entries refer to it) and is given the CDA code it is reported under (ecis_coa_cda): on the account, or
 * on a heading above it, which then covers every account under it with none of its own. A code must fit the account's type ({@link CdaRules#fits}); one is
 * suggested from the account's name and headings. The Statement of Financial Condition and the Statement of Operations in the CDA layout add up the same
 * figures as the statements by these codes, so their totals agree; accounts with no code yet are listed apart, never left out. Adding a code asks no
 * reason; changing or removing one does. Audited {@code accounting.cda.code}.
 */
@RestController
@RequestMapping("/api/accounting/cda")
class CdaChartController {

    /**
     * An account of the cooperative's chart with its CDA code: its own, or the one it takes from {@code inheritedFrom}; the suggestion when it has none.
     * {@code typeDiffers}: its number starts with one type's digit but it is recorded as another (a loan receivable recorded as revenue), so it is reported
     * where its recorded type puts it, on every statement; the chart's type is what to correct.
     */
    record Row(String code, String name, int type, String parent, boolean heading, boolean disabled, String cdaCode, String effectiveCode, String effectiveTitle,
               String inheritedFrom, String suggestedCode, String suggestedTitle, boolean fits, boolean typeDiffers) {}

    /** The chart with its CDA codes and how far it is covered: posting accounts in use, those with a code (own or from a heading), those without, those whose code does not fit. */
    record Mapping(String circular, List<Row> accounts, int postingAccounts, int withCode, int withoutCode, int notFitting, int typeDiffers) {}

    record CodeIn(String cdaCode, String reason) {}

    record AcceptIn(List<String> accounts) {}

    record Accepted(int accepted, Mapping mapping) {}

    record FinancialCondition(int branchCode, LocalDate asOf, FinancialStatementController.UnitInfo unit, String circular, List<CdaRules.Section> sections,
                              BigDecimal surplusForPeriod, BigDecimal totalAssets, BigDecimal totalLiabilitiesAndEquity, boolean balanced, int unmappedAccounts) {}

    record Operations(int branchCode, LocalDate from, LocalDate to, FinancialStatementController.UnitInfo unit, String circular, List<CdaRules.Section> sections,
                      BigDecimal netSurplus, int unmappedAccounts) {}

    private record Acct(String code, String name, String parent, int type, boolean heading, boolean disabled) {}

    private final JdbcTemplate jdbc;
    private final Db db;
    private final FinancialStatementController statements;

    CdaChartController(JdbcTemplate jdbc, Db db, FinancialStatementController statements) {
        this.jdbc = jdbc;
        this.db = db;
        this.statements = statements;
    }

    /** The circular's list, in its order. */
    @GetMapping("/accounts")
    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','AUDITOR','BOOKKEEPER')")
    List<CdaRules.Cda> accounts() {
        requireSetUp("The CDA chart of accounts");
        return cdaList();
    }

    @GetMapping("/mapping")
    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','AUDITOR','BOOKKEEPER')")
    Mapping mapping(@RequestParam int branchCode) {
        requireSetUp("CDA codes");
        return build(branchCode);
    }

    /**
     * Gives an account or heading its CDA code ({@code cdaCode}), or removes it (empty). A heading's code covers every account under it with none of its own.
     * The code must be in the circular's list, not a CDA heading, and fit the account's type. A reason is needed to change or remove a code, not to add one.
     */
    @PutMapping("/mapping/{code}")
    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN')")
    @Transactional
    Mapping setCode(@RequestParam int branchCode, @PathVariable String code, @RequestBody CodeIn in, Authentication auth) {
        requireSetUp("Giving an account its CDA code");
        Map<String, Acct> coa = loadCoa(branchCode);
        Acct a = coa.get(code);
        if (a == null) throw bad("Account " + code + " is not in this branch's chart, so nothing was saved. Reload the list and choose the account again.");
        String now = in == null || in.cdaCode() == null ? "" : in.cdaCode().trim();
        String before = own(branchCode).get(code);
        String reason = in == null || in.reason() == null ? "" : in.reason().trim();
        if (now.isEmpty()) {
            if (before == null) return build(branchCode);
            if (reason.length() < 3) throw bad("Give the reason for removing the CDA code of " + code + " (at least 3 characters); it is kept in the audit log. Nothing was saved.");
            jdbc.update("DELETE FROM ecis_coa_cda WHERE branch_code = ? AND account_code = ?", branchCode, code);
            AuditLog.write(jdbc, auth.getName(), "accounting.cda.code", "coa", branchCode + "/" + code, before, null, reason);
            return build(branchCode);
        }
        Map<String, CdaRules.Cda> list = byCode(cdaList());
        CdaRules.Cda c = list.get(now);
        if (c == null) throw bad("CDA code " + now + " is not in " + CdaRules.CIRCULAR + ", so nothing was saved. Choose a code from the list.");
        if (c.heading()) throw bad(now + " " + c.title() + " is a CDA heading, which only groups the codes under it, so nothing was saved. Choose one of the codes under it.");
        if (!CdaRules.fits(now, a.type()))
            throw bad(code + " " + a.name() + " is " + typeName(a.type()) + ", so it takes " + CdaRules.groupsFor(a.type()) + ", not " + now + " " + c.title() + ". Nothing was saved.");
        if (now.equals(before)) return build(branchCode);
        if (before != null && reason.length() < 3)
            throw bad("Give the reason for changing the CDA code of " + code + " from " + before + " to " + now + " (at least 3 characters); it is kept in the audit log. Nothing was saved.");
        save(branchCode, code, now, auth.getName());
        AuditLog.write(jdbc, auth.getName(), "accounting.cda.code", "coa", branchCode + "/" + code, before, now, before == null ? (reason.isEmpty() ? null : reason) : reason);
        return build(branchCode);
    }

    /**
     * Accepts the suggested CDA code of each account named that has no code yet (own or from a heading); the others are skipped. Adding asks no reason; each
     * account gets its own audit row.
     */
    @PostMapping("/mapping/accept")
    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN')")
    @Transactional
    Accepted accept(@RequestParam int branchCode, @RequestBody AcceptIn in, Authentication auth) {
        requireSetUp("Giving accounts their CDA codes");
        if (in == null || in.accounts() == null || in.accounts().isEmpty()) throw bad("Choose the accounts whose suggested CDA codes to accept. Nothing was saved.");
        if (in.accounts().size() > 5000) throw bad("At most 5,000 accounts can be accepted at once, so nothing was saved. Accept them in parts.");
        Map<String, Row> rows = new HashMap<>();
        for (Row r : build(branchCode).accounts()) rows.put(r.code(), r);
        int n = 0;
        for (String code : new LinkedHashSet<>(in.accounts())) {
            Row r = rows.get(code);
            if (r == null || r.effectiveCode() != null || r.suggestedCode() == null) continue;
            save(branchCode, code, r.suggestedCode(), auth.getName());
            AuditLog.write(jdbc, auth.getName(), "accounting.cda.code", "coa", branchCode + "/" + code, null, r.suggestedCode(), "Accepted the suggested CDA code");
            n++;
        }
        return new Accepted(n, build(branchCode));
    }

    /** The Statement of Financial Condition as at a date in the CDA layout: assets, liabilities and equity by CDA code, the period's surplus under equity. */
    @GetMapping("/financial-condition")
    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','AUDITOR','BOOKKEEPER')")
    FinancialCondition financialCondition(@RequestParam int branchCode, @RequestParam LocalDate asOf, @RequestParam(required = false) Integer department) {
        requireSetUp("Statements in the CDA layout");
        Map<String, BigDecimal> net = statements.netAsOfFor(branchCode, asOf, department);
        List<CdaRules.Account> accts = accountsWithNet(branchCode, net);
        List<CdaRules.Cda> list = cdaList();
        CdaRules.Section assets = CdaRules.section("10000", list, accts, false, 1);
        CdaRules.Section liabilities = CdaRules.section("20000", list, accts, true, 2);
        CdaRules.Section equity = CdaRules.section("30000", list, accts, true, 3);
        // this year's surplus is not closed into equity until the year ends, so it is its own line under equity, as on the statement by account
        BigDecimal surplus = BigDecimal.ZERO;
        for (CdaRules.Account a : accts) if (a.type() >= 4 && a.type() <= 6 && a.net() != null) surplus = surplus.subtract(a.net());
        List<CdaRules.Line> eq = new ArrayList<>(equity.lines());
        if (surplus.signum() != 0) eq.add(new CdaRules.Line("", "Net surplus (net loss) for " + asOf.getYear() + " to date", 1, false, surplus, List.of(), false));
        equity = new CdaRules.Section(equity.code(), equity.title(), eq, equity.total().add(surplus));
        BigDecimal le = liabilities.total().add(equity.total());
        return new FinancialCondition(branchCode, asOf, statements.unitFor(department), CdaRules.CIRCULAR, List.of(assets, liabilities, equity), surplus,
            assets.total(), le, assets.total().compareTo(le) == 0, unmapped(accts, Set.of(1, 2, 3)));
    }

    /**
     * The Statement of Operations over a period in the CDA layout: revenue, less cost of goods sold, cost of services and expenses, plus other items (subsidies,
     * gains and losses), less income tax. Its net surplus is the statement by account's plus any other items kept in accounts of type 6, which that one leaves out.
     */
    @GetMapping("/operations")
    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','AUDITOR','BOOKKEEPER')")
    Operations operations(@RequestParam int branchCode, @RequestParam LocalDate from, @RequestParam LocalDate to, @RequestParam(required = false) Integer department) {
        requireSetUp("Statements in the CDA layout");
        Map<String, BigDecimal> net = statements.netRangeFor(branchCode, from, to, department);
        List<CdaRules.Account> accts = accountsWithNet(branchCode, net);
        List<CdaRules.Cda> list = cdaList();
        CdaRules.Section revenue = CdaRules.section("40000", list, accts, true, 4);
        CdaRules.Section goods = CdaRules.section("50000", list, accts, false, -1);
        CdaRules.Section services = CdaRules.section("60000", list, accts, false, -1);
        CdaRules.Section expenses = CdaRules.section("70000", list, accts, false, 5);
        CdaRules.Section other = CdaRules.section("80000", list, accts, true, 6);
        CdaRules.Section tax = CdaRules.section("90000", list, accts, false, -1);
        BigDecimal surplus = revenue.total().subtract(goods.total()).subtract(services.total()).subtract(expenses.total()).add(other.total()).subtract(tax.total());
        List<CdaRules.Section> parts = new ArrayList<>();
        for (CdaRules.Section s : List.of(revenue, goods, services, expenses, other, tax)) if (s == revenue || s == expenses || !s.lines().isEmpty()) parts.add(s);
        return new Operations(branchCode, from, to, statements.unitFor(department), CdaRules.CIRCULAR, parts, surplus, unmapped(accts, Set.of(4, 5, 6)));
    }

    // ---- helpers ----

    private Mapping build(int branch) {
        Map<String, Acct> coa = loadCoa(branch);
        Map<String, String> own = own(branch);
        List<CdaRules.Cda> list = cdaList();
        Map<String, CdaRules.Cda> byCode = byCode(list);
        CdaRules.Index index = new CdaRules.Index(list);
        List<Row> rows = new ArrayList<>();
        int posting = 0;
        int with = 0;
        int without = 0;
        int notFitting = 0;
        int typeDiffers = 0;
        for (Acct a : coa.values().stream().sorted((x, y) -> x.code().compareTo(y.code())).toList()) {
            String from = null;
            String eff = null;
            List<String> headings = new ArrayList<>();
            String c = a.code();
            for (int i = 0; i < 12 && c != null; i++) {
                if (eff == null && own.containsKey(c)) { eff = own.get(c); from = c.equals(a.code()) ? null : c; }
                Acct x = coa.get(c);
                if (x == null || x.parent() == null || x.parent().isBlank() || x.parent().equals(c)) break;
                c = x.parent();
                Acct p = coa.get(c);
                if (p != null) headings.add(p.name());
            }
            boolean fits = eff != null && CdaRules.fits(eff, a.type());
            CdaRules.Suggestion s = eff == null && a.type() >= 1 && a.type() <= 6 ? CdaRules.suggest(a.name(), headings, a.type(), index) : null;
            CdaRules.Cda e = eff == null ? null : byCode.get(eff);
            rows.add(new Row(a.code(), a.name(), a.type(), a.parent(), a.heading(), a.disabled(), own.get(a.code()), eff, e == null ? null : e.title(), from,
                s == null ? null : s.cda().code(), s == null ? null : s.cda().title(), fits, differs(a)));
            if (!a.heading() && !a.disabled() && a.type() >= 1 && a.type() <= 6) {
                posting++;
                if (eff == null) without++;
                else if (!fits) notFitting++;
                else with++;
                if (differs(a)) typeDiffers++;
            }
        }
        return new Mapping(CdaRules.CIRCULAR, rows, posting, with, without, notFitting, typeDiffers);
    }

    /** Whether an account's number starts with a type's digit (1 to 6, as the chart numbers them) other than the type it is recorded as. */
    private static boolean differs(Acct a) {
        if (a.code().isEmpty() || a.type() < 1 || a.type() > 6) return false;
        int digit = a.code().charAt(0) - '0';
        return digit >= 1 && digit <= 6 && digit != a.type();
    }

    /** Each account with its net and its CDA code (own or from a heading above), the code left out when it does not fit the account's type. */
    private List<CdaRules.Account> accountsWithNet(int branch, Map<String, BigDecimal> net) {
        Map<String, Acct> coa = loadCoa(branch);
        Map<String, String> own = own(branch);
        List<CdaRules.Account> out = new ArrayList<>();
        for (var e : net.entrySet()) {
            Acct a = e.getKey() == null ? null : coa.get(e.getKey().trim());
            if (a == null) continue;
            String eff = null;
            String c = a.code();
            for (int i = 0; i < 12 && c != null && eff == null; i++) {
                eff = own.get(c);
                Acct x = coa.get(c);
                if (x == null || x.parent() == null || x.parent().isBlank() || x.parent().equals(c)) break;
                c = x.parent();
            }
            if (eff != null && !CdaRules.fits(eff, a.type())) eff = null;
            out.add(new CdaRules.Account(a.code(), a.name(), a.type(), eff, e.getValue()));
        }
        return out;
    }

    private static int unmapped(List<CdaRules.Account> accts, Set<Integer> types) {
        int n = 0;
        for (CdaRules.Account a : accts) if (a.cdaCode() == null && types.contains(a.type()) && a.net() != null && a.net().signum() != 0) n++;
        return n;
    }

    private void save(int branch, String code, String cda, String user) {
        db.upsert("ecis_coa_cda", Map.of("branch_code", branch, "account_code", code),
            Map.of("cda_code", cda, "updated_by", user, "updated_at", Timestamp.valueOf(LocalDateTime.now())));
    }

    private Map<String, String> own(int branch) {
        Map<String, String> m = new HashMap<>();
        jdbc.query("SELECT account_code, cda_code FROM ecis_coa_cda WHERE branch_code = ? ORDER BY account_code", (rs) -> { m.put(rs.getString(1), rs.getString(2)); }, branch);
        return m;
    }

    private List<CdaRules.Cda> cdaList() {
        return jdbc.query("SELECT code, title, parent_code, heading, seq FROM ecis_cda_account ORDER BY seq, code",
            (rs, i) -> new CdaRules.Cda(rs.getString(1), rs.getString(2), rs.getString(3), rs.getBoolean(4), rs.getInt(5)));
    }

    private static Map<String, CdaRules.Cda> byCode(List<CdaRules.Cda> list) {
        Map<String, CdaRules.Cda> m = new HashMap<>();
        for (CdaRules.Cda c : list) m.put(c.code(), c);
        return m;
    }

    private Map<String, Acct> loadCoa(int branch) {
        Map<String, Acct> m = new HashMap<>();
        jdbc.query("SELECT COAID, COADesc, COAacct_sum, COAacct_type, COAacct_tag, COALESCE(COAisdisabled, 0) FROM coa WHERE COABR_CODE = ? ORDER BY COAID", (rs) -> {
            String code = rs.getString(1) == null ? "" : rs.getString(1).trim();
            String parent = rs.getString(3) == null ? null : rs.getString(3).trim();
            m.put(code, new Acct(code, rs.getString(2) == null ? "" : rs.getString(2).trim(), parent, rs.getInt(4), "S".equals(rs.getString(5)), rs.getInt(6) != 0));
        }, branch);
        return m;
    }

    private static String typeName(int type) {
        return switch (type) {
            case 1 -> "an asset";
            case 2 -> "a liability";
            case 3 -> "an equity account";
            case 4 -> "a revenue account";
            case 5 -> "an expense account";
            default -> "of type " + type;
        };
    }

    private void requireSetUp(String what) {
        if (!db.tableExists("ecis_cda_account") || !db.tableExists("ecis_coa_cda"))
            throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp(what));
    }

    private static ResponseStatusException bad(String why) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, why);
    }
}

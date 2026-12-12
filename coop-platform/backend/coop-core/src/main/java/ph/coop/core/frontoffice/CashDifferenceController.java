package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.accounting.ledger.CashVoucher;
import ph.coop.core.accounting.ledger.Ledger;
import ph.coop.core.accounting.ledger.Money;
import ph.coop.core.accounting.ledger.RequestKeys;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.businessday.BusinessDay;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;
import ph.coop.core.frontoffice.HandoverRules.Drawer;
import ph.coop.core.frontoffice.MemberLedgerPoster.Person;

/**
 * Cash shortages and overages (rules in {@link CashDifferenceRules}). A drawer counted with a difference (Handover, Count and close my drawer) is listed here
 * for the business day; a head cashier who did not make the count posts it through the {@link Ledger}: a shortage as a Misc Disbursement out of the drawer
 * against the shortage account, an overage as a Cash Receipt into the drawer against the overage account, so the books then hold what was counted. Each is
 * kept in {@code ecis_cash_difference} (one per count) and audited {@code cash.difference.post}; End Day refuses while a drawer's latest count has a
 * difference not posted. The two accounts are chosen by an administrator, with a reason, audited {@code cash.difference.accounts}.
 */
@RestController
@org.springframework.web.bind.annotation.RequestMapping("/api")
class CashDifferenceController {

    record Item(long closeId, String drawer, int event, int number, String countedBy, String countedAt, BigDecimal expected, BigDecimal counted, BigDecimal variance,
                String reason, boolean latest, String account, String postedBy, String postedAt, String documentNo) {}

    record Listing(String date, boolean available, boolean headCashier, String shortageAccount, String overageAccount, List<Item> items) {}

    record PostIn(String note) {}

    record Accounts(String shortageAccount, String shortageName, String overageAccount, String overageName, boolean available) {}

    record AccountsIn(String shortageAccount, String overageAccount, String reason) {}

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Clock clock;
    private final FrontOfficeAccess access;
    private final MemberLedgerPoster poster;
    private final Ledger ledger;
    private final DrawerBalances balances;
    private final BusinessDay businessDay;
    private final TransactionTemplate tx;

    @org.springframework.beans.factory.annotation.Autowired
    CashAccounts cashAccounts;

    CashDifferenceController(JdbcTemplate jdbc, Db db, Clock clock, FrontOfficeAccess access, MemberLedgerPoster poster, Ledger ledger, DrawerBalances balances,
                             BusinessDay businessDay, PlatformTransactionManager txm) {
        this.jdbc = jdbc;
        this.db = db;
        this.clock = clock;
        this.access = access;
        this.poster = poster;
        this.ledger = ledger;
        this.balances = balances;
        this.businessDay = businessDay;
        this.tx = new TransactionTemplate(txm);
    }

    private boolean available() {
        return db.allTablesExist("ecis_cash_difference", "ecis_drawer_close", "ecis_setting");
    }

    private String setting(String key) {
        if (!db.tableExists("ecis_setting")) return null;
        List<String> v = jdbc.queryForList("SELECT setting_value FROM ecis_setting WHERE setting_key = ?", String.class, key);
        return v.isEmpty() || v.get(0) == null || v.get(0).isBlank() ? null : v.get(0).trim();
    }

    // ---- the day's differences ------------------------------------------------------------------------------------

    /** Every count of the business day with a difference: a head cashier sees all drawers, anyone else their own. */
    @GetMapping("/front-office/cash-differences")
    Listing list(Authentication auth) {
        access.of(auth);
        Person p = poster.person(auth.getName());
        LocalDate day = businessDay.today(p.branch());
        String shortAcct = setting(CashDifferenceRules.SHORTAGE_ACCOUNT), overAcct = setting(CashDifferenceRules.OVERAGE_ACCOUNT);
        if (!available()) return new Listing(day.toString(), false, p.head(), shortAcct, overAcct, List.of());
        return new Listing(day.toString(), true, p.head(), shortAcct, overAcct, items(p.branch(), day, p.head() ? null : p.id(), shortAcct, overAcct));
    }

    private List<Item> items(int branch, LocalDate day, Integer onlyCountedBy, String shortAcct, String overAcct) {
        Map<String, Long> latest = new HashMap<>();
        jdbc.query("SELECT id, event, number FROM ecis_drawer_close WHERE branch_code = ? AND tr_date = ? ORDER BY id",
            (rs) -> { latest.put(rs.getInt(2) + "/" + rs.getInt(3), rs.getLong(1)); }, branch, java.sql.Date.valueOf(day));
        DateTimeFormatter hm = DateTimeFormatter.ofPattern("HH:mm");
        return jdbc.query("""
                SELECT c.id, c.event, c.number, CONCAT_WS(' ', a.AccessFName, a.AccessLName), c.closed_at, c.expected, c.counted, c.variance, c.reason,
                  d.posted_by, d.posted_at, d.doc_no, d.account_code
                FROM ecis_drawer_close c
                LEFT JOIN ecis_cash_difference d ON d.drawer_close_id = c.id
                LEFT JOIN access a ON a.AccessID = c.closed_by
                WHERE c.branch_code = ? AND c.tr_date = ? AND ABS(c.variance) >= 0.005 AND (CAST(? AS CHAR) IS NULL OR c.closed_by = ?)
                ORDER BY c.event, c.number, c.id
                """, (rs, i) -> {
                Timestamp posted = rs.getTimestamp(11);
                BigDecimal v = rs.getBigDecimal(8);
                boolean isLatest = Long.valueOf(rs.getLong(1)).equals(latest.get(rs.getInt(2) + "/" + rs.getInt(3)));
                String acct = rs.getString(13) != null ? rs.getString(13) : CashDifferenceRules.accountFor(v, shortAcct, overAcct);
                return new Item(rs.getLong(1), new Drawer(rs.getInt(2), rs.getInt(3)).label(), rs.getInt(2), rs.getInt(3), rs.getString(4),
                    rs.getTimestamp(5).toLocalDateTime().format(hm), rs.getBigDecimal(6), rs.getBigDecimal(7), v, rs.getString(9), isLatest, acct,
                    rs.getString(10), posted == null ? null : posted.toLocalDateTime().format(hm), rs.getString(12));
            }, branch, java.sql.Date.valueOf(day), onlyCountedBy == null ? null : String.valueOf(onlyCountedBy), onlyCountedBy);
    }

    /** Posts the difference of one count: out of or into the counted drawer, against the shortage or overage account. */
    @PostMapping("/front-office/cash-differences/{closeId}/post")
    Item post(@PathVariable long closeId, @RequestBody(required = false) PostIn in, Authentication auth) {
        access.of(auth);
        if (!available()) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("posting cash shortages and overages"));
        Person p = poster.person(auth.getName());
        if (p.dept() <= 0) throw ph.coop.core.web.AccessNeeded.department("Your account has no department set, so this cannot be posted (every entry carries the department of the person who makes it). Request it here, or ask an administrator to set your department in Settings > Users, then try again.");
        String note = in == null || in.note() == null || in.note().isBlank() ? null : in.note().trim().substring(0, Math.min(in.note().trim().length(), 250));
        return tx.execute((st) -> {
            List<Map<String, Object>> rows = jdbc.queryForList("SELECT id, branch_code, tr_date, event, number, closed_by, variance FROM ecis_drawer_close WHERE id = ?", closeId);
            if (rows.isEmpty() || ((Number) rows.get(0).get("branch_code")).intValue() != p.branch())
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "That drawer count is not on record for your branch, so nothing was posted. Reload Handover and choose the difference from the list.");
            Map<String, Object> c = rows.get(0);
            LocalDate day = ((java.sql.Date) c.get("tr_date")).toLocalDate();
            if (!day.equals(businessDay.today(p.branch())))
                throw new ResponseStatusException(HttpStatus.CONFLICT, "That count belongs to the business day of " + day + ", which is no longer open, so nothing was posted. A difference left from a closed day is corrected by the accountant with a journal.");
            Drawer d = new Drawer(((Number) c.get("event")).intValue(), ((Number) c.get("number")).intValue());
            BigDecimal variance = (BigDecimal) c.get("variance");
            Long newest = jdbc.queryForObject("SELECT MAX(id) FROM ecis_drawer_close WHERE branch_code = ? AND tr_date = ? AND event = ? AND number = ?", Long.class,
                p.branch(), java.sql.Date.valueOf(day), d.event(), d.number());
            Integer done = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_cash_difference WHERE drawer_close_id = ?", Integer.class, closeId);
            String account = CashDifferenceRules.accountFor(variance, setting(CashDifferenceRules.SHORTAGE_ACCOUNT), setting(CashDifferenceRules.OVERAGE_ACCOUNT));
            String problem = CashDifferenceRules.postProblem(variance, newest != null && newest == closeId, done != null && done > 0, p.head(), p.id(),
                ((Number) c.get("closed_by")).intValue(), account);
            if (problem != null) throw new ResponseStatusException(HttpStatus.CONFLICT, problem);
            String accountIssue = accountIssue(p.branch(), CashDifferenceRules.isShort(variance) ? "shortage" : "overage", account);
            if (accountIssue != null) throw new ResponseStatusException(HttpStatus.CONFLICT, accountIssue);

            boolean shortage = CashDifferenceRules.isShort(variance);
            BigDecimal amount = variance.abs();
            String counterName = jdbc.queryForList("SELECT CONCAT_WS(' ', AccessFName, AccessLName) FROM access WHERE AccessID = ?", String.class, c.get("closed_by")).stream().findFirst().orElse(d.label());
            // the cash line is on the counted drawer; the poster (the head cashier) is recorded as encoder and poster
            CashVoucher.Teller drawer = new CashVoucher.Teller(p.id(), p.dept(), d.number(), d.event(), cashAccounts.cash(p.branch(), d.event(), d.number()), cashAccounts.cheques(p.branch(), d.event(), d.number()));
            CashVoucher.MemberLine line = new CashVoucher.MemberLine(0, 0, 0, 0, 0, account, Money.of(shortage ? amount : amount.negate()));
            String action = "cash.difference.post";
            Ledger.Posted v = ledger.writeCash(new CashVoucher(RequestKeys.current(action, auth.getName()), auth.getName(), p.branch(),
                shortage ? CashDifferenceRules.SHORT_MODULE : CashDifferenceRules.OVER_MODULE, shortage ? CashDifferenceRules.SHORT_CODE : CashDifferenceRules.OVER_CODE,
                !shortage, 0, CashDifferenceRules.explanation(variance, d, day), null, true, drawer, List.of(line), List.of(), action,
                (shortage ? "shortage " : "overage ") + amount.toPlainString() + " " + d.label() + " count " + closeId + " account " + account, counterName));
            if (v.repeated()) throw new ResponseStatusException(HttpStatus.CONFLICT, "This was already posted as document " + v.documentNo() + " on " + v.date() + ". Nothing was posted again.");
            LocalDateTime now = LocalDateTime.now(clock);
            // one row per count (unique): a second head cashier posting the same count at the same moment is refused here, and its voucher rolled back
            try {
            jdbc.update("""
                    INSERT INTO ecis_cash_difference (drawer_close_id, branch_code, tr_date, event, number, amount, account_code, note, posted_by, posted_at, tr_year, tr_module, tr_code, tr_ctlno, doc_no)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, closeId, p.branch(), java.sql.Date.valueOf(day), d.event(), d.number(), variance, account, note, auth.getName(), Timestamp.valueOf(now),
                v.year(), v.module(), v.code(), v.controlNo(), v.documentNo());
            } catch (org.springframework.dao.DuplicateKeyException e) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This difference was already posted by someone else a moment ago, so it was not posted again. Reload Handover to see its voucher.");
            }
            balances.changed();
            return items(p.branch(), day, null, null, null).stream().filter((it) -> it.closeId() == closeId).findFirst().orElseThrow();
        });
    }

    // ---- the two accounts ------------------------------------------------------------------------------------------

    @GetMapping("/admin/cash-differences/accounts")
    @PreAuthorize("hasAnyRole('ADMIN','ACCOUNTANT','AUDITOR','BOOKKEEPER')")
    Accounts accounts(Authentication auth) {
        int branch = branch(auth);
        String s = setting(CashDifferenceRules.SHORTAGE_ACCOUNT), o = setting(CashDifferenceRules.OVERAGE_ACCOUNT);
        return new Accounts(s, name(branch, s), o, name(branch, o), available());
    }

    @PutMapping("/admin/cash-differences/accounts")
    @PreAuthorize("hasRole('ADMIN')")
    Accounts setAccounts(@RequestBody AccountsIn in, Authentication auth) {
        if (!available()) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("cash shortages and overages"));
        int branch = branch(auth);
        String s = in == null || in.shortageAccount() == null ? null : in.shortageAccount().trim();
        String o = in == null || in.overageAccount() == null ? null : in.overageAccount().trim();
        String problem = accountIssue(branch, "shortage", s);
        if (problem == null) problem = accountIssue(branch, "overage", o);
        if (problem != null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, problem);
        if (in.reason() == null || in.reason().trim().length() < 3)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give a reason for the change (at least 3 characters); it is kept in the audit log. Nothing was saved.");
        String before = setting(CashDifferenceRules.SHORTAGE_ACCOUNT) + " / " + setting(CashDifferenceRules.OVERAGE_ACCOUNT);
        tx.executeWithoutResult((st) -> {
            save(CashDifferenceRules.SHORTAGE_ACCOUNT, s, auth.getName());
            save(CashDifferenceRules.OVERAGE_ACCOUNT, o, auth.getName());
            AuditLog.write(jdbc, auth.getName(), "cash.difference.accounts", "setting", "cash.shortage/overage_account", before, s + " / " + o, in.reason().trim());
        });
        return accounts(auth);
    }

    /** An administrator need not work at a window; the chart is the one of their branch (1 for an account without one). */
    private int branch(Authentication auth) {
        List<Integer> b = jdbc.queryForList("SELECT AccessBR_CODE FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0 ORDER BY AccessID LIMIT 1", Integer.class, auth.getName());
        return b.isEmpty() || b.get(0) == null ? 1 : b.get(0);
    }

    private void save(String key, String value, String user) {
        db.upsert("ecis_setting", Map.of("setting_key", key), new LinkedHashMap<>(Map.of("setting_value", value, "updated_by", user)));
        jdbc.update("UPDATE ecis_setting SET updated_at = NOW() WHERE setting_key = ?", key);
    }

    private String accountIssue(int branch, String which, String account) {
        if (account == null || account.isBlank()) return CashDifferenceRules.accountProblem(which, account, false, null, false, java.util.Set.of());
        List<Map<String, Object>> a = jdbc.queryForList("SELECT COAacct_tag, COALESCE(COAisdisabled, 0) AS off FROM coa WHERE COABR_CODE = ? AND COAID = ?", branch, account);
        return a.isEmpty() ? CashDifferenceRules.accountProblem(which, account, false, null, false, java.util.Set.of())
            : CashDifferenceRules.accountProblem(which, account, true, (String) a.get(0).get("COAacct_tag"), ((Number) a.get(0).get("off")).intValue() != 0, cashAccounts.all(ph.coop.core.db.HomeBranch.code()));
    }

    private String name(int branch, String account) {
        if (account == null) return null;
        return jdbc.queryForList("SELECT COADesc FROM coa WHERE COABR_CODE = ? AND COAID = ?", String.class, branch, account).stream().findFirst().orElse(null);
    }
}

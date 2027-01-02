package ph.coop.core.frontoffice;

import static ph.coop.core.web.ApiErrors.bad;
import static ph.coop.core.web.ApiErrors.notFound;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import ph.coop.core.frontoffice.FrontOfficeAccess.Perms;
import ph.coop.core.frontoffice.MemberLedgerPoster.Direction;
import ph.coop.core.frontoffice.MemberLedgerPoster.Master;
import ph.coop.core.frontoffice.MemberLedgerPoster.MemberLine;
import ph.coop.core.frontoffice.MemberLedgerPoster.Person;

/**
 * What a member owes apart from loans (class 13, such as the canteen): the accounts and their history, and a cash payment at the teller window. A charge is a
 * debit, so an account's balance is the plain sum of its ledger rows.
 */
@RestController
class ReceivableController {

    /** oldestUnpaid: the day of the oldest charge not yet fully paid, payments going to the oldest charges first. limit: the type's credit limit, or null. */
    record Account(int typeCode, String type, int refNo, LocalDate opened, int status, BigDecimal balance, BigDecimal limit, LocalDate oldestUnpaid, LocalDate lastActivity) {}

    record Summary(List<Account> accounts, BigDecimal totalOwed) {}

    /** A charge is positive, a payment negative. controlNo, with the date's year and the transaction code, opens the transaction. */
    record Entry(LocalDate date, LocalDate glDate, int transactionCode, String transaction, String documentNo, BigDecimal amount, BigDecimal balanceAfter, Long controlNo) {}

    record History(Account account, List<Entry> entries, int page, int size, long totalEntries) {}

    record Payment(int clientId, int typeCode, int refNo, BigDecimal amount, String explanation, String receiptNo, boolean confirmDuplicate) {}

    record Receipt(int branchCode, int year, long controlNo, String documentNo, String date, int clientId, String clientName, String account, BigDecimal amount, BigDecimal balanceAfter, String cashier) {}

    private record Key(int type, int ref) {}

    private final JdbcTemplate jdbc;
    private final FrontOfficeAccess access;
    private final MemberLedgerPoster poster;
    private final ReceivableAccounts accounts;
    private final TransactionTemplate tx;

    ReceivableController(JdbcTemplate jdbc, FrontOfficeAccess access, MemberLedgerPoster poster, ReceivableAccounts accounts, PlatformTransactionManager txManager) {
        this.jdbc = jdbc;
        this.access = access;
        this.poster = poster;
        this.accounts = accounts;
        this.tx = new TransactionTemplate(txManager);
    }

    @GetMapping("/api/members/{branchCode}/{clientId}/receivables")
    Summary list(@PathVariable int branchCode, @PathVariable int clientId) {
        Map<Key, List<ReceivableRules.Movement>> moves = new HashMap<>();
        jdbc.query("SELECT SLT_CODE, REF_NO, TR_DATE, AMT FROM sldtl WHERE SL_BRCODE = ? AND SL_CLIENTID = ? AND SLC_CODE = 13 AND SLE_CODE = 11 ORDER BY TR_DATE, SEQNO",
            (rs) -> { moves.computeIfAbsent(new Key(rs.getInt(1), rs.getInt(2)), (k) -> new ArrayList<>()).add(new ReceivableRules.Movement(rs.getDate(3).toLocalDate(), rs.getBigDecimal(4))); },
            branchCode, clientId);
        List<Account> out = jdbc.query("""
                SELECT a.ARSLT_CODE, t.SLTypeM_DESC, a.ARREF_NO, a.ARTR_DATE, a.ARSTATUS, t.SLTypeMAXBAL
                FROM ar a LEFT JOIN sltype t ON t.SLTypeBR_CODE = a.ARBR_CODE AND t.SLTypeSLC_CODE = a.ARSLC_CODE AND t.SLTypeSLT_CODE = a.ARSLT_CODE
                WHERE a.ARBR_CODE = ? AND a.ClientIDAR = ? AND a.ARSLC_CODE = 13 ORDER BY a.ARSLT_CODE, a.ARREF_NO
                """, (rs, i) -> {
                List<ReceivableRules.Movement> m = moves.getOrDefault(new Key(rs.getInt(1), rs.getInt(3)), List.of());
                BigDecimal balance = m.stream().map(ReceivableRules.Movement::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
                java.sql.Date opened = rs.getDate(4);
                return new Account(rs.getInt(1), rs.getString(2), rs.getInt(3), opened == null ? null : opened.toLocalDate(), rs.getInt(5), balance, limit(rs.getBigDecimal(6)),
                    ReceivableRules.oldestUnpaid(m), m.isEmpty() ? null : m.get(m.size() - 1).date());
            }, branchCode, clientId);
        return new Summary(out, out.stream().map(Account::balance).reduce(BigDecimal.ZERO, BigDecimal::add));
    }

    /** The type's credit limit; the old system wrote no limit as 999,999,999. */
    static BigDecimal limit(BigDecimal max) {
        return max == null || max.signum() <= 0 || max.compareTo(new BigDecimal("999999999")) >= 0 ? null : max;
    }

    @GetMapping("/api/members/{branchCode}/{clientId}/receivables/{typeCode}/{refNo}")
    History history(@PathVariable int branchCode, @PathVariable int clientId, @PathVariable int typeCode, @PathVariable int refNo,
                    @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        if (page < 0 || size < 1 || (long) (page + 1) * size > 1000) throw bad("Ask for at most 1000 entries from the newest.");
        Account account = list(branchCode, clientId).accounts().stream().filter((a) -> a.typeCode() == typeCode && a.refNo() == refNo).findFirst()
            .orElseThrow(() -> notFound("This member has no such account. Reload the member, then open it again."));
        Long total = jdbc.queryForObject("SELECT COUNT(*) FROM sldtl WHERE SL_BRCODE = ? AND SL_CLIENTID = ? AND SLC_CODE = 13 AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = 11", Long.class,
            branchCode, clientId, typeCode, refNo);
        // newest first; each row's balance is the account's balance less everything newer
        BigDecimal[] running = {account.balance()};
        List<Entry> window = jdbc.query("""
                SELECT d.TR_DATE, d.GL_DATE, d.TR_CODE, COALESCE(NULLIF(tt.TransTypeDesc2, ''), tt.TransTypeDesc), d.TR_DOCNO, d.AMT, d.TR_CTLNO
                FROM sldtl d LEFT JOIN transtype tt ON tt.TransTypeID = d.TR_CODE
                WHERE d.SL_BRCODE = ? AND d.SL_CLIENTID = ? AND d.SLC_CODE = 13 AND d.SLT_CODE = ? AND d.REF_NO = ? AND d.SLE_CODE = 11
                ORDER BY d.TR_DATE DESC, d.SEQNO DESC LIMIT ?
                """, (rs, i) -> {
                BigDecimal amount = rs.getBigDecimal(6), after = running[0];
                running[0] = after.subtract(amount);
                return new Entry(rs.getDate(1).toLocalDate(), rs.getDate(2) == null ? null : rs.getDate(2).toLocalDate(), rs.getInt(3), rs.getString(4), rs.getString(5), amount, after, rs.getLong(7));
            }, branchCode, clientId, typeCode, refNo, (page + 1) * size);
        return new History(account, window.stream().skip((long) page * size).toList(), page, size, total == null ? 0 : total);
    }

    /** Takes a cash payment as a Cash Receipt (module 3, type 10), like a share capital payment. Never more than is owed. */
    @PostMapping("/api/front-office/receivable-payments")
    Receipt pay(@RequestBody Payment req, Authentication auth) {
        Perms perms = access.of(auth);
        access.requireNew(perms, SharePaymentRules.CASH_RECEIPT);
        accounts.requireSetUp();
        Person p = poster.person(auth.getName());
        return tx.execute((st) -> {
            // two windows taking the same debt: the second waits here, then sees the balance as it is
            jdbc.queryForList("SELECT 1 FROM ar WHERE ARBR_CODE = ? AND ClientIDAR = ? AND ARSLC_CODE = 13 AND ARSLT_CODE = ? AND ARREF_NO = ? FOR UPDATE", p.branch(), req.clientId(), req.typeCode(), req.refNo());
            MemberLedgerPoster.Account a = poster.account(Master.RECEIVABLE, p.branch(), req.clientId(), req.typeCode(), req.refNo());
            MemberLedgerPoster.Client c = poster.client(p.branch(), req.clientId());
            String problem = ReceivableRules.paymentProblem(req.amount(), a.balance(), a.status());
            if (problem != null) throw bad(problem);
            BigDecimal amount = req.amount().setScale(2, java.math.RoundingMode.UNNECESSARY);
            String name = a.type() == null ? "Receivable" : a.type().trim();
            String gl = poster.glAccount(p.branch(), ReceivableRules.CLASS, req.typeCode(), 11, a.status());
            MemberLedgerPoster.Posted r = poster.postVoucher(Direction.IN, p, req.clientId(), req.explanation() == null || req.explanation().isBlank() ? name + " payment" : req.explanation(), req.receiptNo(),
                req.confirmDuplicate(), List.of(new MemberLine(ReceivableRules.CLASS, req.typeCode(), req.refNo(), 11, a.status(), gl, amount.negate())), "receivable.payment.post", auth.getName(),
                "type " + req.typeCode() + " ref " + req.refNo() + " amount " + amount.toPlainString());
            return new Receipt(r.branch(), r.year(), r.controlNo(), r.documentNo(), r.date().toString(), req.clientId(), c.name(), name + " " + req.refNo(), amount, a.balance().subtract(amount), p.name());
        });
    }
}

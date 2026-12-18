package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.frontoffice.LoanPaymentController.Breakdown;
import ph.coop.core.frontoffice.LoanPaymentController.Receipt;
import ph.coop.core.frontoffice.LoanPaymentController.Request;
import ph.coop.core.loan.LoanBook;
import ph.coop.core.loan.LoanRules;

/**
 * Posts a real loan payment through the real code at a fixed date (the old data stops on 24 April 2026), compares the rows with the old
 * system's Cash Receipt (documentation/loan-posting-map.md), then rolls everything back. Uses an existing teller who may add cash receipts
 * and existing loans; skips when the database has none. Runs only when DB_PASSWORD is set; needs V006 and V011.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@Import(LoanPaymentPostingTest.FixedClock.class)
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class LoanPaymentPostingTest {

    static final LocalDate TODAY = LocalDate.of(2026, 4, 25);

    @TestConfiguration
    static class FixedClock {
        @Bean
        @Primary
        Clock testClock() {
            return Clock.fixed(LocalDateTime.of(TODAY, java.time.LocalTime.of(10, 0)).atZone(ZoneId.systemDefault()).toInstant(), ZoneId.systemDefault());
        }
    }

    @Autowired LoanPaymentController payments;
    @Autowired LoanBook book;
    @Autowired JdbcTemplate jdbc;

    private String teller;
    private int tellerId, tellerNumber, dept;

    @BeforeEach
    void setUp() {
        List<Map<String, Object>> t = jdbc.queryForList("""
                SELECT a.AccessID, a.AccessUserName, a.AccessTellerNumber, a.AccessDepartment FROM access a
                JOIN access_trans x ON x.USERID = a.AccessID AND x.BR_CODE = a.AccessBR_CODE AND x.TR_CODE = 10 AND x.CAN_NEW = 1
                WHERE a.AccessCurrAssign LIKE '%Teller%' AND COALESCE(a.AccessIsHeadCashier, 0) = 0 AND COALESCE(a.AccessIsDisabled, 0) = 0
                  AND a.AccessTellerNumber IN (SELECT CTS_TypeCode FROM cts_type WHERE CTS_TypeActive LIKE '11%' AND CTS_TypeCode <> 99) AND a.AccessBR_CODE = 1 AND COALESCE(a.AccessCanAccessFrontOffice, 0) = 1 AND COALESCE(a.AccessDepartment, 0) > 0
                  AND a.AccessLevel <> 'SUPERADMIN' ORDER BY a.AccessID LIMIT 1
                """);
        assumeTrue(!t.isEmpty(), "no teller who may add cash receipts");
        tellerId = ((Number) t.get(0).get("AccessID")).intValue();
        teller = (String) t.get(0).get("AccessUserName");
        tellerNumber = ((Number) t.get(0).get("AccessTellerNumber")).intValue();
        dept = ((Number) t.get(0).get("AccessDepartment")).intValue();
    }

    private Authentication as(String name) { return new TestingAuthenticationToken(name, null); }

    /** A loan that is current, has a balance, owes some interest and is not late. */
    private int[] loan(boolean late) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT l.ClientIDLoan AS c, l.LoanSLT_CODE AS t, l.LoanREF_NO AS r FROM loan l JOIN client k ON k.ClientIDBrCode = l.LoanBR_CODE AND k.ClientID = l.ClientIDLoan AND k.AccountStatus = 1
                WHERE l.LoanBR_CODE = 1 AND l.LoanSTATUS IN (11, 12) AND l.LoanTR_DATE BETWEEN ? AND ? AND l.LoanPAMT > 5000 ORDER BY l.LoanREF_NO DESC LIMIT 400
                """, late ? "2024-06-01" : "2025-10-01", late ? "2025-06-01" : "2026-03-01");
        for (Map<String, Object> r : rows) {
            int c = ((Number) r.get("c")).intValue(), t = ((Number) r.get("t")).intValue(), ref = ((Number) r.get("r")).intValue();
            var terms = book.terms(1, c, t, ref).orElse(null);
            if (terms == null || terms.outstanding().compareTo(new BigDecimal("3000")) < 0 || terms.status() != 11) continue;
            var q = book.quote(1, c, t, ref, terms, TODAY);
            if (q.interestDue().signum() <= 0) continue;
            boolean isLate = q.pastDuePrincipal().signum() > 0 && q.daysPastDue() > terms.graceDays();
            if (isLate == late) return new int[] {c, t, ref};
        }
        assumeTrue(false, late ? "no current loan that is late beyond its grace period" : "no current loan with interest due that is not late");
        return null;
    }

    private BigDecimal outstanding(int c, int t, int ref) {
        return jdbc.queryForObject("SELECT SUM(AMT) FROM sldtl WHERE SL_BRCODE = 1 AND SL_CLIENTID = ? AND SLC_CODE = 12 AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = 11", BigDecimal.class, c, t, ref);
    }

    @Test
    void aPaymentIsSplitInterestFirstAndPostsTheRowsTheOldCashReceiptWrote() {
        int[] l = loan(false);
        var terms = book.terms(1, l[0], l[1], l[2]).orElseThrow();
        // the interest the old system would book, worked out here from the raw ledger and loan rows
        BigDecimal interest = LoanRules.interest(outstanding(l[0], l[1], l[2]), terms.ratePercent(), terms.interestPaidTo(), TODAY);
        BigDecimal amount = interest.add(new BigDecimal("1000.00"));
        Integer seqBefore = jdbc.queryForObject("SELECT COALESCE(MAX(SEQNO), 0) FROM sldtl WHERE SL_BRCODE = 1 AND SL_CLIENTID = ? AND SLC_CODE = 12 AND SLT_CODE = ? AND REF_NO = ?", Integer.class, l[0], l[1], l[2]);
        BigDecimal before = outstanding(l[0], l[1], l[2]);

        Request req = new Request(l[0], l[1], l[2], amount, "itest", null, false);
        Breakdown b = payments.check(req, as(teller));
        assertTrue(b.ready(), String.valueOf(b.problems()));
        assertEquals(0, interest.compareTo(b.interest()));
        assertEquals(0, new BigDecimal("1000.00").compareTo(b.principal()));
        assertEquals(0, before.subtract(new BigDecimal("1000.00")).compareTo(b.balanceAfter()));

        Receipt r = payments.post(req, as(teller));
        assertEquals(0, interest.compareTo(r.interest()));
        assertEquals(0, new BigDecimal("1000.00").compareTo(r.principal()));
        assertEquals(0, before.subtract(new BigDecimal("1000.00")).compareTo(outstanding(l[0], l[1], l[2])));

        List<Map<String, Object>> dt = jdbc.queryForList("SELECT * FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 3 AND DTTR_CODE = 10 AND DTTR_CTLNO = ? ORDER BY DTSEQ_NO", r.year(), r.controlNo());
        assertEquals(3, dt.size());
        assertEquals("10003", dt.get(0).get("DTACCT_CODE"));
        assertEquals(53, ((Number) dt.get(0).get("DTSLE_CODE")).intValue());
        assertEquals(tellerNumber, ((Number) dt.get(0).get("DTCTS_NUM")).intValue());
        assertEquals(0, amount.compareTo((BigDecimal) dt.get(0).get("DTAMT")));
        assertEquals(12, ((Number) dt.get(1).get("DTSLC_CODE")).intValue());
        assertEquals(11, ((Number) dt.get(1).get("DTSLE_CODE")).intValue());
        assertEquals(11, ((Number) dt.get(1).get("DTCTS_NUM")).intValue(), "the loan's status");
        assertEquals(0, new BigDecimal("-1000.00").compareTo((BigDecimal) dt.get(1).get("DTAMT")));
        assertEquals(12, ((Number) dt.get(2).get("DTSLC_CODE")).intValue());
        assertEquals(23, ((Number) dt.get(2).get("DTSLE_CODE")).intValue());
        assertEquals(99, ((Number) dt.get(2).get("DTCTS_NUM")).intValue());
        assertEquals(0, interest.negate().compareTo((BigDecimal) dt.get(2).get("DTAMT")));
        assertEquals(0, dt.stream().map((x) -> (BigDecimal) x.get("DTAMT")).reduce(BigDecimal.ZERO, BigDecimal::add).signum(), "the entries cancel out");
        for (Map<String, Object> x : dt) {
            assertEquals(tellerId, ((Number) x.get("DTENCDBY")).intValue());
            assertEquals(dept, ((Number) x.get("DTDEPT")).intValue());
        }

        List<Map<String, Object>> sl = jdbc.queryForList("SELECT SEQNO, SLE_CODE, AMT FROM sldtl WHERE SL_BRCODE = 1 AND SL_CLIENTID = ? AND SLC_CODE = 12 AND SLT_CODE = ? AND REF_NO = ? AND TR_CTLNO = ? AND TR_CODE = 10 ORDER BY SEQNO",
            l[0], l[1], l[2], r.controlNo());
        assertEquals(2, sl.size());
        assertEquals(seqBefore + 1, ((Number) sl.get(0).get("SEQNO")).intValue());
        assertEquals(seqBefore + 2, ((Number) sl.get(1).get("SEQNO")).intValue(), "the ledger sequence runs on across events");
        assertEquals(11, ((Number) sl.get(0).get("SLE_CODE")).intValue());
        assertEquals(23, ((Number) sl.get(1).get("SLE_CODE")).intValue());
        assertEquals(3, jdbc.queryForObject("SELECT COUNT(*) FROM gltrans WHERE GLTransBR_CODE = 1 AND GLTransTR_DATE = ? AND GLTransTR_CODE = 10 AND GLTransLASTUPDATED >= ? AND (GLTransACCT_CODE = '10003' AND GLTransDR_AMT = ? OR GLTransCR_AMT = ? OR GLTransCR_AMT = ?)",
            Integer.class, TODAY.toString(), TODAY.atStartOfDay(), amount, new BigDecimal("-1000.00"), interest.negate()));
    }

    @Test
    void aSmallPaymentIsAllInterestAndWritesOnlyTwoLines() {
        int[] l = loan(false);
        var terms = book.terms(1, l[0], l[1], l[2]).orElseThrow();
        BigDecimal interest = LoanRules.interest(outstanding(l[0], l[1], l[2]), terms.ratePercent(), terms.interestPaidTo(), TODAY);
        assumeTrue(interest.compareTo(new BigDecimal("1.00")) > 0);
        BigDecimal amount = new BigDecimal("1.00");
        Receipt r = payments.post(new Request(l[0], l[1], l[2], amount, null, null, false), as(teller));
        assertEquals(0, amount.compareTo(r.interest()));
        assertEquals(0, BigDecimal.ZERO.compareTo(r.principal()));
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 3 AND DTTR_CODE = 10 AND DTTR_CTLNO = ?", Integer.class, r.year(), r.controlNo()));
    }

    /** Yearly insurance (docs/loans/calamity_loan.xlsx): an insurance row fallen due is paid after the penalty, before interest, credited to event 37. */
    @Test
    void insuranceFallenDueIsPaidBeforeInterestAndCreditedToTheInsuranceLink() {
        int[] l = loan(false);
        LocalDate day = TODAY.minusDays(1);
        while (jdbc.queryForObject("SELECT COUNT(*) FROM amortsched WHERE BR_CODE = 1 AND CLIENTID = ? AND SLC_CODE = 12 AND SLT_CODE = ? AND REF_NO = ? AND DUEDATE = ?",
            Integer.class, l[0], l[1], l[2], java.sql.Date.valueOf(day)) > 0) day = day.minusDays(1);
        jdbc.update("INSERT INTO amortsched (BR_CODE, CLIENTID, SLC_CODE, SLT_CODE, REF_NO, DUEDATE, PRINDUE, INTDUE, PRINBAL, INSDUE) VALUES (1, ?, 12, ?, ?, ?, 0, 0, 0, 18.00)",
            l[0], l[1], l[2], java.sql.Date.valueOf(day));
        if (jdbc.queryForObject("SELECT COUNT(*) FROM glcontrol WHERE GLControlBR_CODE = 1 AND GLControlSLC_CODE = 12 AND GLControlSLT_CODE = ? AND GLControlSLE_CODE = 37 AND GLControlCTS_NUM = 99",
            Integer.class, l[1]) == 0) {
            jdbc.update("""
                    INSERT INTO glcontrol (GLControlBR_CODE, GLControlSLC_CODE, GLControlSLT_CODE, GLControlSLE_CODE, GLControlCTS_NUM, GLControlACCT_CODE, BAL_TYPE, LoanPayRepClass)
                    SELECT GLControlBR_CODE, GLControlSLC_CODE, GLControlSLT_CODE, 37, 99, GLControlACCT_CODE, BAL_TYPE, LoanPayRepClass FROM glcontrol
                    WHERE GLControlBR_CODE = 1 AND GLControlSLC_CODE = 12 AND GLControlSLT_CODE = ? AND GLControlSLE_CODE = 23 AND GLControlCTS_NUM = 99""", l[1]);
        }
        var terms = book.terms(1, l[0], l[1], l[2]).orElseThrow();
        BigDecimal interest = LoanRules.interest(outstanding(l[0], l[1], l[2]), terms.ratePercent(), terms.interestPaidTo(), TODAY);
        assertEquals(new BigDecimal("18.00"), book.quote(1, l[0], l[1], l[2], terms, TODAY).insuranceDue());

        // a payment smaller than the insurance is all insurance
        Breakdown small = payments.check(new Request(l[0], l[1], l[2], new BigDecimal("10.00"), null, null, false), as(teller));
        assertEquals(0, new BigDecimal("10.00").compareTo(small.insurance()));
        assertEquals(0, BigDecimal.ZERO.compareTo(small.interest()));

        BigDecimal amount = new BigDecimal("18.00").add(interest).add(new BigDecimal("500.00"));
        Receipt r = payments.post(new Request(l[0], l[1], l[2], amount, null, null, false), as(teller));
        assertEquals(0, new BigDecimal("18.00").compareTo(r.insurance()));
        assertEquals(0, interest.compareTo(r.interest()));
        assertEquals(0, new BigDecimal("500.00").compareTo(r.principal()));
        assertEquals(0, new BigDecimal("-18.00").compareTo(jdbc.queryForObject(
            "SELECT SUM(AMT) FROM sldtl WHERE SL_BRCODE = 1 AND SL_CLIENTID = ? AND SLC_CODE = 12 AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = 37 AND TR_DATE = ?",
            BigDecimal.class, l[0], l[1], l[2], java.sql.Date.valueOf(TODAY))));
        // once paid, nothing more is due
        assertEquals(0, BigDecimal.ZERO.compareTo(book.quote(1, l[0], l[1], l[2], book.terms(1, l[0], l[1], l[2]).orElseThrow(), TODAY).insuranceDue()));
    }

    @Test
    void refusesMoreThanThePayoffAndBadAmounts() {
        int[] l = loan(false);
        Breakdown b = payments.check(new Request(l[0], l[1], l[2], new BigDecimal("1000.00"), null, null, false), as(teller));
        BigDecimal tooMuch = b.payoff().add(new BigDecimal("0.01"));
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> payments.post(new Request(l[0], l[1], l[2], tooMuch, null, null, false), as(teller)));
        assertTrue(e.getReason().contains("most that can be paid"));
        assertFalse(payments.check(new Request(l[0], l[1], l[2], BigDecimal.ZERO, null, null, false), as(teller)).ready());
        assertThrows(ResponseStatusException.class, () -> payments.post(new Request(l[0], l[1], l[2], new BigDecimal("1.005"), null, null, false), as(teller)));
        assertThrows(ResponseStatusException.class, () -> payments.post(new Request(l[0], l[1], 99999999, BigDecimal.ONE, null, null, false), as(teller)));
        // paying exactly the payoff clears the loan
        Receipt r = payments.post(new Request(l[0], l[1], l[2], b.payoff(), null, null, false), as(teller));
        assertEquals(0, BigDecimal.ZERO.compareTo(r.balanceAfter()));
        assertEquals(0, BigDecimal.ZERO.compareTo(outstanding(l[0], l[1], l[2])));
    }

    /** A loan that is late beyond its grace period and has a penalty suggestion above zero. */
    private int[] lateLoanWithSuggestion() {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT l.ClientIDLoan AS c, l.LoanSLT_CODE AS t, l.LoanREF_NO AS r FROM loan l JOIN client k ON k.ClientIDBrCode = l.LoanBR_CODE AND k.ClientID = l.ClientIDLoan AND k.AccountStatus = 1
                WHERE l.LoanBR_CODE = 1 AND l.LoanSTATUS = 11 AND l.LoanPEN_MODE = 4 AND l.LoanTR_DATE BETWEEN '2025-03-01' AND '2026-01-31' AND l.LoanPAMT > 5000 ORDER BY l.LoanREF_NO DESC LIMIT 600
                """);
        for (Map<String, Object> r : rows) {
            int c = ((Number) r.get("c")).intValue(), t = ((Number) r.get("t")).intValue(), ref = ((Number) r.get("r")).intValue();
            var terms = book.terms(1, c, t, ref).orElse(null);
            if (terms == null || terms.outstanding().compareTo(new BigDecimal("3000")) < 0) continue;
            var q = book.quote(1, c, t, ref, terms, TODAY);
            if (q.suggestedPenalty() != null && q.suggestedPenalty().signum() > 0 && q.interestDue().signum() > 0) return new int[] {c, t, ref};
        }
        assumeTrue(false, "no late loan with a suggested penalty");
        return null;
    }

    @Test
    void aLateLoanSuggestsAPenaltyThatIsTakenFirstAndPostedAsEvent41() {
        int[] l = lateLoanWithSuggestion();
        var terms = book.terms(1, l[0], l[1], l[2]).orElseThrow();
        var q = book.quote(1, l[0], l[1], l[2], terms, TODAY);
        BigDecimal penalty = q.suggestedPenalty();
        BigDecimal amount = penalty.add(q.interestDue()).add(new BigDecimal("500.00"));
        BigDecimal before = outstanding(l[0], l[1], l[2]);

        Request req = new Request(l[0], l[1], l[2], amount, "itest", null, false);
        Breakdown b = payments.check(req, as(teller));
        assertTrue(b.ready(), String.valueOf(b.problems()));
        assertEquals(0, penalty.compareTo(b.suggestedPenalty()));
        assertEquals(0, penalty.compareTo(b.penalty()));
        assertEquals(null, b.approval(), "the suggested figure needs no approval");
        assertEquals(0, q.interestDue().compareTo(b.interest()));
        assertEquals(0, new BigDecimal("500.00").compareTo(b.principal()));

        Receipt r = payments.post(req, as(teller));
        assertEquals(0, penalty.compareTo(r.penalty()));
        assertEquals(0, before.subtract(new BigDecimal("500.00")).compareTo(outstanding(l[0], l[1], l[2])));
        List<Map<String, Object>> dt = jdbc.queryForList("SELECT * FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 3 AND DTTR_CODE = 10 AND DTTR_CTLNO = ? ORDER BY DTSEQ_NO", r.year(), r.controlNo());
        assertEquals(4, dt.size());
        assertEquals(41, ((Number) dt.get(3).get("DTSLE_CODE")).intValue());
        assertEquals(99, ((Number) dt.get(3).get("DTCTS_NUM")).intValue());
        assertEquals(0, penalty.negate().compareTo((BigDecimal) dt.get(3).get("DTAMT")));
        assertEquals(0, dt.stream().map((x) -> (BigDecimal) x.get("DTAMT")).reduce(BigDecimal.ZERO, BigDecimal::add).signum(), "the entries cancel out");
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM sldtl WHERE SL_BRCODE = 1 AND SL_CLIENTID = ? AND SLC_CODE = 12 AND SLT_CODE = ? AND REF_NO = ? AND TR_CTLNO = ? AND TR_CODE = 10 AND SLE_CODE = 41 AND AMT = ?",
            Integer.class, l[0], l[1], l[2], r.controlNo(), penalty.negate()));
    }

    @Test
    void aPenaltyOtherThanTheSuggestedOneNeedsASupervisorAndTheApprovalIsSpentOnce() {
        int[] l = lateLoanWithSuggestion();
        var terms = book.terms(1, l[0], l[1], l[2]).orElseThrow();
        var q = book.quote(1, l[0], l[1], l[2], terms, TODAY);
        BigDecimal typed = q.suggestedPenalty().add(new BigDecimal("10.00"));
        BigDecimal amount = typed.add(q.interestDue()).add(new BigDecimal("100.00"));
        Request req = new Request(l[0], l[1], l[2], amount, "itest", null, false, typed);

        Breakdown b = payments.check(req, as(teller));
        assertFalse(b.ready());
        assertEquals("NONE", b.approval().status());
        assertEquals(0, new BigDecimal("10.00").compareTo(b.approval().amount()));
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> payments.post(req, as(teller)));
        assertTrue(e.getReason().contains("supervisor"), e.getReason());

        // a supervisor other than the cashier allows exactly this figure
        int boss = jdbc.queryForObject("SELECT AccessID FROM access WHERE AccessBR_CODE = 1 AND AccessID <> ? ORDER BY AccessID LIMIT 1", Integer.class, tellerId);
        jdbc.update("INSERT INTO ecis_fo_override (branch_code, kind, description, amount, requested_by, requested_at, status, decided_by, decided_at) VALUES (1, 'LOAN_PENALTY', ?, ?, ?, NOW(), 'APPROVED', ?, NOW())",
            b.approval().description(), b.approval().amount(), tellerId, boss);
        assertTrue(payments.check(req, as(teller)).ready());
        Receipt r = payments.post(req, as(teller));
        assertEquals(0, typed.compareTo(r.penalty()));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_fo_override WHERE kind = 'LOAN_PENALTY' AND requested_by = ? AND used_ref IS NOT NULL", Integer.class, tellerId));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.payment.override.used' AND username = ? AND at >= ?", Integer.class, teller, java.sql.Timestamp.valueOf(LocalDateTime.now().minusMinutes(5))));

        // the same approval cannot be used again
        assertFalse(payments.check(req, as(teller)).ready());
    }

    @Test
    void aPenaltyHigherThanThePaymentIsRefused() {
        int[] l = lateLoanWithSuggestion();
        var q = book.quote(1, l[0], l[1], l[2], book.terms(1, l[0], l[1], l[2]).orElseThrow(), TODAY);
        BigDecimal tooSmall = q.suggestedPenalty().subtract(new BigDecimal("0.01"));
        assumeTrue(tooSmall.signum() > 0);
        Breakdown b = payments.check(new Request(l[0], l[1], l[2], tooSmall, null, null, false), as(teller));
        assertFalse(b.ready());
        assertTrue(b.problems().stream().anyMatch((p) -> p.contains("cover the penalty")));
    }

    @Test
    void refusesPeopleWhoMayNotTakeCash() {
        int[] l = loan(false);
        List<String> other = jdbc.queryForList("SELECT a.AccessUserName FROM access a WHERE COALESCE(a.AccessIsDisabled, 0) = 0 AND a.AccessLevel <> 'SUPERADMIN' AND COALESCE(a.AccessCanAccessFrontOffice, 0) = 0 LIMIT 1", String.class);
        if (!other.isEmpty()) {
            assertThrows(ResponseStatusException.class, () -> payments.post(new Request(l[0], l[1], l[2], BigDecimal.ONE, null, null, false), as(other.get(0))));
        }
    }
}

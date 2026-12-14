package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
import ph.coop.core.db.Db;
import ph.coop.core.loan.LoanApplicationController;
import ph.coop.core.loan.LoanApplicationController.Create;
import ph.coop.core.loan.LoanApplicationController.Created;
import ph.coop.core.loan.LoanApplicationController.DeductionAmount;
import ph.coop.core.loan.LoanApplicationWorkflowController;
import ph.coop.core.loan.LoanApplicationWorkflowController.Approved;
import ph.coop.core.loan.LoanApplicationWorkflowController.Reason;

/**
 * The whole loan chain through the real code at a fixed date, rolled back: create the application, verify it, approve it (which creates the release
 * voucher), approve and post the voucher. Three people play the parts; their access flags are set inside the transaction. Needs V016 and V017;
 * skips when either, or three people with "new" rights on type 21, are missing. Runs only when DB_PASSWORD is set.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@Import(LoanWorkflowTest.FixedClock.class)
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class LoanWorkflowTest {

    static final LocalDate TODAY = LocalDate.of(2026, 4, 25);

    @TestConfiguration
    static class FixedClock {
        @Bean
        @Primary
        Clock testClock() {
            return Clock.fixed(LocalDateTime.of(TODAY, java.time.LocalTime.of(10, 0)).atZone(ZoneId.systemDefault()).toInstant(), ZoneId.systemDefault());
        }
    }

    @Autowired LoanApplicationController applications;
    @Autowired LoanApplicationWorkflowController workflow;
    @Autowired LoanReleaseController releases;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;
    @Autowired ph.coop.core.loan.CoMakerHolds coMakerHolds;

    private Authentication encoder, verifier, approver;
    private int[] ids = new int[3];
    private int client;
    private long feeRow;

    @BeforeEach
    void setUp() {
        assumeTrue(db.canInsertInto("loanapp", "loan", "amortsched", "loandeduc", "comaker", "slmastersum") && db.tableExists("ecis_single_hand"), "V016 or V017 has not been applied");
        ph.coop.core.loan.LendingTestPolicies.otherRulesOnly(jdbc);
        try {
            jdbc.update("UPDATE loanapp SET STATUSID = STATUSID WHERE ID = -1");
            jdbc.update("UPDATE transdt SET DTPOSTBY = DTPOSTBY WHERE DTTR_YEAR = -1");
        } catch (RuntimeException e) {
            assumeTrue(false, "the UPDATE grants (V015, V017) are missing");
        }
        List<Map<String, Object>> people = jdbc.queryForList("""
                SELECT a.AccessID, a.AccessUserName FROM access a
                JOIN access_trans x ON x.USERID = a.AccessID AND x.BR_CODE = a.AccessBR_CODE AND x.TR_CODE = 21 AND x.CAN_NEW = 1
                WHERE a.AccessBR_CODE = 1 AND COALESCE(a.AccessIsDisabled, 0) = 0 AND COALESCE(a.AccessCanAccessFrontOffice, 0) = 1 AND COALESCE(a.AccessDepartment, 0) > 0
                ORDER BY a.AccessID LIMIT 3
                """);
        assumeTrue(people.size() == 3, "fewer than three people may add vouchers of type 21");
        for (int i = 0; i < 3; i++) ids[i] = ((Number) people.get(i).get("AccessID")).intValue();
        encoder = new TestingAuthenticationToken((String) people.get(0).get("AccessUserName"), "x");
        verifier = new TestingAuthenticationToken((String) people.get(1).get("AccessUserName"), "x");
        approver = new TestingAuthenticationToken((String) people.get(2).get("AccessUserName"), "x");
        try {
            // everyone may do every step of the application; who actually may is decided by the rules under test
            jdbc.update("UPDATE access SET AccessCanAddLoanApplication = 1, AccessCanVerifyLoanApplication = 1, AccessCanApproveLoanApplication = 1 WHERE AccessBR_CODE = 1 AND AccessID IN (?, ?, ?)", ids[0], ids[1], ids[2]);
        } catch (RuntimeException e) {
            assumeTrue(false, "the access flags cannot be changed by this database user");
        }
        List<Map<String, Object>> m = jdbc.queryForList("SELECT MCLIENTID c FROM slmastersum WHERE MBR_CODE = 1 AND MSLC_CODE = 29 AND MSLT_CODE = 1 ORDER BY MCLIENTID DESC LIMIT 1");
        assumeTrue(!m.isEmpty(), "no member with a vouchers-payable account");
        client = ((Number) m.get(0).get("c")).intValue();
        List<Map<String, Object>> fee = jdbc.queryForList("SELECT ID FROM loansldeduc WHERE BR_CODE = 1 AND SLC_CODE = 12 AND SLT_CODE = 48 AND SLBEHAVIOR = 1 ORDER BY DEDUCORDER, ID LIMIT 1");
        assumeTrue(!fee.isEmpty(), "no fee row in the template");
        feeRow = ((Number) fee.get(0).get("ID")).longValue();
    }

    private Created apply() {
        return applications.create(1, client, new Create(48, new BigDecimal("5000.00"), 5, 5, 1, 1, null, null, null, null, List.of(), List.of(new DeductionAmount(feeRow, new BigDecimal("50.00")))), encoder);
    }

    @Test
    void fullChainWithThreePeople() {
        Created c = apply();
        workflow.verify(c.applicationId(), verifier);
        Approved a = workflow.approve(c.applicationId(), approver);
        assertEquals(String.format("%08d", a.voucherControlNo()), a.voucherDocumentNo());
        assertEquals(3, jdbc.queryForObject("SELECT STATUSID FROM loanapp WHERE BR_CODE = 1 AND ID = ?", Integer.class, c.applicationId()));
        assertEquals(a.voucherControlNo(), jdbc.queryForObject("SELECT TR_CTLNO FROM loanapp WHERE BR_CODE = 1 AND ID = ?", Long.class, c.applicationId()));

        List<Map<String, Object>> lines = jdbc.queryForList("SELECT DTACCT_CODE, DTAMT, DTUPD_TAG, DTENCDBY FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 2 AND DTTR_CODE = 21 AND DTTR_CTLNO = ? ORDER BY DTSEQ_NO",
            a.year(), a.voucherControlNo());
        assertEquals(3, lines.size());
        assertEquals(0, new BigDecimal("5000.00").compareTo((BigDecimal) lines.get(0).get("DTAMT")));
        assertEquals(0, new BigDecimal("-50.00").compareTo((BigDecimal) lines.get(1).get("DTAMT")));
        assertEquals(0, new BigDecimal("-4950.00").compareTo((BigDecimal) lines.get(2).get("DTAMT")));
        assertEquals(2, ((Number) lines.get(0).get("DTUPD_TAG")).intValue());
        assertEquals(ids[0], ((Number) lines.get(0).get("DTENCDBY")).intValue());
        // every column of the waiting release voucher, as approval has always written it (golden snapshot: the posting engine must write the same)
        int dept = jdbc.queryForObject("SELECT DTDEPT FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 2 AND DTTR_CODE = 21 AND DTTR_CTLNO = ? AND DTSEQ_NO = 1",
            Integer.class, a.year(), a.voucherControlNo());
        ph.coop.core.accounting.ledger.LedgerSnapshot.assertMatches("loan-application-voucher", ph.coop.core.accounting.ledger.LedgerSnapshot.voucherShape(jdbc, 1, a.year(), 2, 21,
            a.voucherControlNo(), Long.MAX_VALUE, List.of(ph.coop.core.accounting.ledger.LedgerSnapshot.ph("ctl", a.voucherControlNo(), "tr_ctlno", "dttr_ctlno"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("docNo", a.voucherDocumentNo(), "tr_docno"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("client", client, "tr_clientid", "clientiddt"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("encoder", ids[0], "dtencdby"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("dept", dept, "dtdept"))));

        // the voucher: the application's approver may not approve it; the verifier may, and then the approver may post it
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> releases.approve(a.year(), a.voucherControlNo(), approver));
        assertTrue(e.getReason().contains("approved the loan application"));
        releases.approve(a.year(), a.voucherControlNo(), verifier);
        releases.post(a.year(), a.voucherControlNo(), approver);
        // the application now shows who did each step, oldest first, and each voucher line's account title from the chart
        var d = workflow.detail(c.applicationId(), approver);
        assertEquals(List.of("Encoded", "Verified", "Approved", "Release voucher approved", "Released (posted)"),
            d.history().stream().map(ph.coop.core.loan.LoanApplicationWorkflowController.Step::step).filter((x) -> !x.equals("Deductions")).toList());
        assertTrue(d.history().stream().allMatch((h) -> h.by() != null && h.at() != null));
        for (var l : d.lines()) {
            if (l.account() == null) continue;
            List<String> t = jdbc.queryForList("SELECT COADesc FROM coa WHERE COABR_CODE = 1 AND COAID = ?", String.class, l.account());
            assertEquals(t.isEmpty() ? null : t.get(0), l.title(), "title of " + l.account());
        }
        assertEquals(1, jdbc.queryForObject("SELECT MIN(DTUPD_TAG) FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 2 AND DTTR_CODE = 21 AND DTTR_CTLNO = ?", Integer.class, a.year(), a.voucherControlNo()));
    }

    @Test
    void theNetProceedsCanGoStraightIntoTheMembersSavingsInsteadOfTheWindow() {
        List<Map<String, Object>> m = jdbc.queryForList("""
                SELECT s.MCLIENTID c, d.SDSLT_CODE t, d.SDREF_NO r FROM slmastersum s
                JOIN sd d ON d.SDBR_CODE = s.MBR_CODE AND d.ClientIDSD = s.MCLIENTID AND d.SDSLC_CODE = 22 AND d.SDSTATUS = 15
                WHERE s.MBR_CODE = 1 AND s.MSLC_CODE = 29 AND s.MSLT_CODE = 1 ORDER BY s.MCLIENTID DESC LIMIT 1""");
        assumeTrue(!m.isEmpty(), "no member with both vouchers payable and an active savings account");
        int member = ((Number) m.get(0).get("c")).intValue(), slt = ((Number) m.get(0).get("t")).intValue(), ref = ((Number) m.get(0).get("r")).intValue();
        Created c = applications.create(1, member, new Create(48, new BigDecimal("5000.00"), 5, 5, 1, 1, null, null, null, null, List.of(), List.of(new DeductionAmount(feeRow, new BigDecimal("50.00")))), encoder);

        var choice = workflow.netProceeds(c.applicationId(), verifier);
        assertEquals("vp", choice.current(), "vouchers payable unless changed");
        assertTrue(choice.options().stream().anyMatch((o) -> o.key().equals("sd:" + slt + "/" + ref)), "the member's active savings is offered");
        assertEquals("sd:" + slt + "/" + ref, workflow.setNetProceeds(c.applicationId(), new LoanApplicationWorkflowController.NetProceedsIn(slt, ref), verifier).current());

        workflow.verify(c.applicationId(), verifier);
        Approved a = workflow.approve(c.applicationId(), approver);
        Map<String, Object> net = jdbc.queryForMap("SELECT DTSLC_CODE, DTSLT_CODE, DTREF_NO, DTAMT FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 2 AND DTTR_CODE = 21 AND DTTR_CTLNO = ? ORDER BY DTSEQ_NO DESC LIMIT 1",
            a.year(), a.voucherControlNo());
        assertEquals(22, ((Number) net.get("DTSLC_CODE")).intValue(), "the last line credits savings");
        assertEquals(ref, ((Number) net.get("DTREF_NO")).intValue());
        assertEquals(0, new BigDecimal("-4950.00").compareTo((BigDecimal) net.get("DTAMT")));
        ResponseStatusException late = assertThrows(ResponseStatusException.class,
            () -> workflow.setNetProceeds(c.applicationId(), new LoanApplicationWorkflowController.NetProceedsIn(null, null), verifier));
        assertTrue(late.getReason().contains("already approved"));

        BigDecimal before = jdbc.queryForObject("SELECT COALESCE(-SUM(AMT), 0) FROM sldtl WHERE SL_BRCODE = 1 AND SL_CLIENTID = ? AND SLC_CODE = 22 AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = 11", BigDecimal.class, member, slt, ref);
        releases.approve(a.year(), a.voucherControlNo(), verifier);
        releases.post(a.year(), a.voucherControlNo(), approver);
        BigDecimal after = jdbc.queryForObject("SELECT COALESCE(-SUM(AMT), 0) FROM sldtl WHERE SL_BRCODE = 1 AND SL_CLIENTID = ? AND SLC_CODE = 22 AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = 11", BigDecimal.class, member, slt, ref);
        assertEquals(0, new BigDecimal("4950.00").compareTo(after.subtract(before)), "the savings account received the net proceeds when the release was posted");
    }

    @Test
    void theEncoderCannotVerifyOrApproveOwnApplication() {
        Created c = apply();
        assertThrows(ResponseStatusException.class, () -> workflow.verify(c.applicationId(), encoder));
        assertThrows(ResponseStatusException.class, () -> workflow.approve(c.applicationId(), encoder));
        workflow.verify(c.applicationId(), verifier);
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> workflow.approve(c.applicationId(), verifier));
        assertTrue(e.getReason().contains("verified"));
    }

    /** A co-maker (not the borrower) with an active account that has at least this much free, or null. */
    private ph.coop.core.loan.CoMakerHolds.HoldAccount accountWithFree(int[] who, BigDecimal least) {
        for (Map<String, Object> r : jdbc.queryForList("SELECT ClientIDSC c FROM sc WHERE SCBR_CODE = 1 AND SCSTATUS = 15 AND ClientIDSC <> ? ORDER BY ClientIDSC DESC LIMIT 300", client)) {
            int c = ((Number) r.get("c")).intValue();
            for (ph.coop.core.loan.CoMakerHolds.HoldAccount a : coMakerHolds.accounts(1, c)) {
                if (a.available().compareTo(least) >= 0) { who[0] = c; return a; }
            }
        }
        return null;
    }

    @Test
    void aCoMakersAgreedAmountBecomesAHoldWhenTheReleaseIsPosted() {
        int[] cm = new int[1];
        var acct = accountWithFree(cm, new BigDecimal("1000.00"));
        assumeTrue(acct != null, "no co-maker with 1,000 free");
        var req = new ph.coop.core.loan.CoMakerHolds.Request(cm[0], new BigDecimal("1000.00"), acct.slc(), acct.slt(), acct.refNo());
        Created c = applications.create(1, client, new Create(48, new BigDecimal("5000.00"), 5, 5, 1, 1, null, null, null, null, List.of(cm[0]),
            List.of(new DeductionAmount(feeRow, new BigDecimal("50.00"))), List.of(), null, List.of(req)), encoder);
        workflow.verify(c.applicationId(), verifier);
        Approved a = workflow.approve(c.applicationId(), approver);
        String ref = "CV#" + a.voucherControlNo();
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM hold WHERE HOL_REFNO = ?", Integer.class, ref)); // nothing is held before the release is posted
        releases.approve(a.year(), a.voucherControlNo(), verifier);
        releases.post(a.year(), a.voucherControlNo(), approver);
        Map<String, Object> h = jdbc.queryForMap("SELECT * FROM hold WHERE HOL_REFNO = ?", ref);
        assertEquals(cm[0], ((Number) h.get("ClientIDH")).intValue());
        assertEquals(0, new BigDecimal("1000.00").compareTo((BigDecimal) h.get("HHELD_AMT")));
        assertEquals(1, ((Number) h.get("HHOLD_CODE")).intValue());
        assertTrue(((String) h.get("HHOLDDESCR")).startsWith("CM to "));
        assertEquals(acct.refNo(), ((Number) h.get("HREF_NO")).intValue());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_loan_comaker WHERE application_id = ? AND placed_at IS NOT NULL", Integer.class, c.applicationId()));
    }

    @Test
    void anAmountOverWhatTheCoMakerHasFreeIsRefused() {
        int[] cm = new int[1];
        var acct = accountWithFree(cm, new BigDecimal("1.00"));
        assumeTrue(acct != null, "no co-maker with a free balance");
        var req = new ph.coop.core.loan.CoMakerHolds.Request(cm[0], acct.available().add(new BigDecimal("1.00")), acct.slc(), acct.slt(), acct.refNo());
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> applications.create(1, client, new Create(48, new BigDecimal("5000.00"), 5, 5, 1, 1, null, null, null, null,
            List.of(cm[0]), List.of(), List.of(), null, List.of(req)), encoder));
        assertTrue(e.getReason().contains("free"));
    }

    @Test
    void aPersonLetAloneByAnAdministratorCanDoEveryStep() {
        jdbc.update("INSERT INTO ecis_single_hand (username, reason, granted_by, granted_at) VALUES (?, 'test', 'admin', NOW())", encoder.getName());
        Created c = apply();
        workflow.verify(c.applicationId(), encoder);
        Approved a = workflow.approve(c.applicationId(), encoder);
        releases.approve(a.year(), a.voucherControlNo(), encoder);
        releases.post(a.year(), a.voucherControlNo(), encoder);
        assertEquals(1, jdbc.queryForObject("SELECT MIN(DTUPD_TAG) FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 2 AND DTTR_CODE = 21 AND DTTR_CTLNO = ?", Integer.class, a.year(), a.voucherControlNo()));
    }

    @Test
    void cancellingAnApplicationBlocksItsUnpostedVoucher() {
        Created c = apply();
        assertThrows(ResponseStatusException.class, () -> workflow.cancel(c.applicationId(), new Reason(" "), encoder));
        Approved a = workflow.approve(c.applicationId(), approver);
        workflow.cancel(c.applicationId(), new Reason("member changed their mind"), encoder);
        assertEquals(5, jdbc.queryForObject("SELECT STATUSID FROM loanapp WHERE BR_CODE = 1 AND ID = ?", Integer.class, c.applicationId()));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.application.cancel' AND entity_id = ?", Integer.class, "1/" + c.applicationId()));
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> releases.approve(a.year(), a.voucherControlNo(), verifier));
        assertTrue(e.getReason().contains("cancelled"));
        assertThrows(ResponseStatusException.class, () -> workflow.cancel(c.applicationId(), new Reason("again"), encoder));
    }

    @Test
    void anApplicationWhoseVoucherIsPostedCannotBeCancelled() {
        Created c = apply();
        Approved a = workflow.approve(c.applicationId(), approver);
        releases.approve(a.year(), a.voucherControlNo(), verifier);
        releases.post(a.year(), a.voucherControlNo(), approver);
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> workflow.cancel(c.applicationId(), new Reason("too late"), encoder));
        assertTrue(e.getReason().contains("already posted"));
    }

    @Test
    void disapprovingNeedsAReasonAnotherPersonAndAnUnapprovedApplication() {
        Created c = apply();
        assertThrows(ResponseStatusException.class, () -> workflow.disapprove(c.applicationId(), new Reason(" "), approver));
        assertThrows(ResponseStatusException.class, () -> workflow.disapprove(c.applicationId(), new Reason("income too low"), encoder), "the encoder cannot disapprove");
        workflow.disapprove(c.applicationId(), new Reason("income too low"), approver);
        assertEquals(4, jdbc.queryForObject("SELECT STATUSID FROM loanapp WHERE BR_CODE = 1 AND ID = ?", Integer.class, c.applicationId()));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.application.disapprove' AND entity_id = ?", Integer.class, "1/" + c.applicationId()));
        assertThrows(ResponseStatusException.class, () -> workflow.approve(c.applicationId(), approver), "a disapproved application cannot be approved");
        Created d = apply();
        workflow.approve(d.applicationId(), approver);
        assertThrows(ResponseStatusException.class, () -> workflow.disapprove(d.applicationId(), new Reason("late"), approver), "an approved application is cancelled, not disapproved");
    }
}

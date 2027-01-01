package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.db.Db;

/**
 * A co-maker's hold released after the loan is paid: asked by one person, approved by another, refused while anything is owed or the loan was written off.
 * The loan, the hold and the people's steps are planted and rolled back. Needs V087, so it runs on coop_bgempc_test and is skipped on coop.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false", "coop.audit.seal.enabled=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class HoldReleaseTest {

    private static final long APP = 99_000_001L, CTL = 9_900_001L;
    private static final int SLT = 997, REF = 990_001;

    @Autowired HoldReleaseController releases;
    @Autowired CoMakerHolds holds;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;

    private Authentication asker, decider;
    private int borrower, coMaker;
    private long id;

    @BeforeEach
    void plant() {
        assumeTrue(db.tableExists("ecis_hold_release"), "V087 has not been applied");
        List<String> staff = jdbc.queryForList("SELECT AccessUserName FROM access WHERE AccessBR_CODE = 1 AND COALESCE(AccessIsDisabled, 0) = 0 ORDER BY AccessID LIMIT 2", String.class);
        List<Integer> members = jdbc.queryForList("SELECT ClientID FROM client WHERE ClientIDBrCode = 1 ORDER BY ClientID LIMIT 2", Integer.class);
        assumeTrue(staff.size() == 2 && members.size() == 2, "needs two staff and two members in branch 1");
        asker = new TestingAuthenticationToken(staff.get(0), "x");
        decider = new TestingAuthenticationToken(staff.get(1), "x");
        jdbc.update("UPDATE access SET AccessCanAddLoanApplication = 1, AccessCanApproveLoanApplication = 1 WHERE AccessBR_CODE = 1 AND AccessUserName IN (?, ?)", staff.get(0), staff.get(1));
        borrower = members.get(0);
        coMaker = members.get(1);
        for (int slc : new int[] {12, 31}) {
            jdbc.update("INSERT INTO sltype (SLTypeBR_CODE, SLTypeSLC_CODE, SLTypeSLT_CODE, SLTypeM_DESC) VALUES (1, ?, ?, 'Itest type')", slc, SLT);
            jdbc.update("INSERT INTO slmastersum (MBR_CODE, MSLC_CODE, MSLT_CODE, MREF_NO, MCLIENTID) VALUES (1, ?, ?, ?, ?)", slc, SLT, REF, slc == 12 ? borrower : coMaker);
        }
        jdbc.update("INSERT INTO loanapp (BR_CODE, ID, SLC_CODE, SLT_CODE, REF_NO, CLIENTID, STATUSID, TR_DATE, APPRV_DATE, TR_CTLNO, DEPT, ENCDBY, APPRVBY, DEDUCGROUP, NPACCT_CODE, NPSLC_CODE, NPSLT_CODE, NPREF_NO) "
            + "VALUES (1, ?, 12, ?, ?, ?, 3, '2026-04-20', '2026-04-20', ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)",
            APP, SLT, REF, borrower, CTL);
        jdbc.update("INSERT INTO ecis_loan_comaker (branch_code, application_id, comaker_client, amount, hold_slc, hold_slt, hold_ref_no, placed_at, placed_by) VALUES (1, ?, ?, 1000.00, 31, ?, ?, '2026-04-21 09:00:00', 1)",
            APP, coMaker, SLT, REF);
        id = jdbc.queryForObject("SELECT id FROM ecis_loan_comaker WHERE application_id = ? AND branch_code = 1", Long.class, APP);
        jdbc.update("INSERT INTO hold (HBR_CODE, HSLC_CODE, HSLT_CODE, HREF_NO, ClientIDH, HHELD_AMT, HHOLD_CODE, HHOLDDESCR, HHOLDDATE, HOL_REFNO) VALUES (1, 31, ?, ?, ?, 1000.00, 1, 'CM to Itest  Borrower', '2026-04-21', ?)",
            SLT, REF, coMaker, "CV#" + CTL);
    }

    private void loanLedger(String amount, int seq) {
        if (seq == 1) jdbc.update("INSERT INTO slsum (SL_BRCODE, SL_CLIENTID, SLC_CODE, SLT_CODE, REF_NO, SLE_CODE, TR_DATE) VALUES (1, ?, 12, ?, ?, 11, '2026-04-21')", borrower, SLT, REF);
        jdbc.update("INSERT INTO sldtl (SL_BRCODE, SL_CLIENTID, SLC_CODE, SLT_CODE, REF_NO, SLE_CODE, TR_DATE, SEQNO, GL_DATE, TR_CODE, TR_CTLNO, TR_DOCNO, AMT, ADJ_FLAG) VALUES (1, ?, 12, ?, ?, 11, '2026-04-21', ?, '2026-04-21', 96, 1, '001', ?, 1)",
            borrower, SLT, REF, seq, new BigDecimal(amount));
    }

    private BigDecimal held() {
        return jdbc.queryForObject("SELECT COALESCE(SUM(HHELD_AMT), 0) FROM hold WHERE HBR_CODE = 1 AND HSLC_CODE = 31 AND HSLT_CODE = ? AND HREF_NO = ?", BigDecimal.class, SLT, REF);
    }

    private boolean noticed() {
        return holds.noticeFor(1, coMaker).placed().stream().anyMatch((p) -> p.slt() == SLT);
    }

    private static HoldReleaseController.Reason why(String s) {
        return new HoldReleaseController.Reason(s);
    }

    private static String refused(org.junit.jupiter.api.function.Executable e) {
        return assertThrows(ResponseStatusException.class, e).getReason();
    }

    @Test
    void askedByOneApprovedByAnotherTheHoldIsLiftedAndBothRowsStay() {
        loanLedger("5000.00", 1);
        loanLedger("-5000.00", 2);
        assertTrue(noticed());
        assertEquals("READY", releases.list(false, String.valueOf(coMaker), asker).rows().stream().filter((r) -> r.id() == id).findFirst().orElseThrow().state());
        assertTrue(refused(() -> releases.ask(id, why(" "), asker)).contains("reason"));

        long request = releases.ask(id, why("Loan fully paid"), asker).requestId();
        assertEquals(0, new BigDecimal("1000.00").compareTo(held()), "asking lifts nothing");
        assertTrue(refused(() -> releases.ask(id, why("again"), decider)).contains("already waiting"));
        assertTrue(refused(() -> releases.approve(request, asker)).contains("someone else"));

        var done = releases.approve(request, decider);
        assertEquals("RELEASED", done.state());
        assertEquals(0, held().signum());
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM hold WHERE HSLC_CODE = 31 AND HSLT_CODE = ? AND HREF_NO = ?", Integer.class, SLT, REF));
        assertFalse(noticed(), "the co-maker note no longer shows it");
        assertTrue(holds.forApplication(1, APP).get(0).released());
        assertTrue(refused(() -> releases.approve(request, decider)).contains("already decided"));
        assertTrue(refused(() -> releases.ask(id, why("twice"), asker)).contains("already released"));
        assertTrue(releases.list(true, "", asker).rows().stream().anyMatch((r) -> r.id() == id));
        assertFalse(releases.list(false, "", asker).rows().stream().anyMatch((r) -> r.id() == id));
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE entity = 'comaker_hold' AND entity_id = ?", Integer.class, "1/" + id));
    }

    @Test
    void aLoanStillOwedKeepsItsHoldEvenWhenItIsOwedAgainAfterAsking() {
        loanLedger("5000.00", 1);
        assertTrue(refused(() -> releases.ask(id, why("please"), asker)).contains("5000.00"));
        loanLedger("-5000.00", 2);
        long request = releases.ask(id, why("paid"), asker).requestId();
        loanLedger("5000.00", 3); // the payment was reversed
        assertTrue(refused(() -> releases.approve(request, decider)).contains("still has"));
        assertEquals(0, new BigDecimal("1000.00").compareTo(held()));
    }

    @Test
    void aWrittenOffLoanKeepsItsHold() {
        loanLedger("5000.00", 1);
        loanLedger("-5000.00", 2);
        jdbc.update("INSERT INTO ecis_loan_adjustment (branch_code, reference, kind, client_id, type_code, ref_no, amount, reason, status, created_by, created_at) VALUES (1, 'ITEST-WO', 'WRITE_OFF', ?, ?, ?, 5000.00, 'itest', 'POSTED', 'itest', ?)",
            borrower, SLT, REF, java.sql.Timestamp.valueOf(LocalDate.of(2026, 5, 1).atStartOfDay()));
        assertEquals("WRITTEN_OFF", releases.list(false, String.valueOf(borrower), asker).rows().stream().filter((r) -> r.id() == id).findFirst().orElseThrow().state());
        assertTrue(refused(() -> releases.ask(id, why("zero balance"), asker)).contains("written off"));
    }

    @Test
    void aRejectedOrWithdrawnRequestKeepsTheHoldAndCanBeAskedAgain() {
        long first = releases.ask(id, why("paid"), asker).requestId();
        assertTrue(refused(() -> releases.withdraw(first, why("not mine"), decider)).contains("Only"));
        assertEquals("the receipt is missing", releases.reject(first, why("the receipt is missing"), decider).rejectedWhy());
        long second = releases.ask(id, why("receipt attached"), asker).requestId();
        assertEquals("READY", releases.withdraw(second, why("asked too early"), asker).state());
        assertEquals(0, new BigDecimal("1000.00").compareTo(held()));
    }

    @Test
    void askingAndDecidingNeedTheirLoanSteps() {
        long request = releases.ask(id, why("paid"), asker).requestId();
        jdbc.update("UPDATE access SET AccessCanApproveLoanApplication = 0 WHERE AccessUserName = ?", decider.getName());
        assertTrue(refused(() -> releases.approve(request, decider)).contains("Approval step"));
        assertTrue(refused(() -> releases.list(false, "", new TestingAuthenticationToken("zz_nobody", "x"))).contains("staff list"));
    }
}

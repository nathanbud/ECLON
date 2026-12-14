package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import ph.coop.core.frontoffice.UnearnedInterestJob.Result;

/**
 * Runs End Day's unearned interest step on real loans with interest left in Unearned interest, one loan at a time, and checks the loan ledger and the
 * member's vouchers payable, then rolls everything back. Runs only when DB_PASSWORD is set.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false", "coop.audit.seal.enabled=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class UnearnedInterestJobTest {

    @Autowired UnearnedInterestJob job;
    @Autowired JdbcTemplate jdbc;
    @Autowired ph.coop.core.businessday.BusinessDay businessDay;
    @Autowired ph.coop.core.accounting.ProductRoles roles;

    private final int branch = 1;
    private String user;
    private LocalDate day;

    @BeforeEach
    void setUp() {
        List<String> u = jdbc.queryForList("""
                SELECT AccessUserName FROM access WHERE COALESCE(AccessIsDisabled, 0) = 0 AND AccessBR_CODE = 1 AND COALESCE(AccessDepartment, 0) > 0 ORDER BY AccessID LIMIT 1
                """, String.class);
        assumeTrue(!u.isEmpty(), "need an enabled user in branch 1");
        user = u.get(0);
        day = businessDay.postingDate(branch);
        Integer covered = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_accounting_period WHERE branch_code = 1 AND ? BETWEEN start_date AND end_date", Integer.class, day);
        if (covered == null || covered == 0)
            jdbc.update("INSERT INTO ecis_accounting_period (branch_code, name, start_date, end_date, status, updated_by, updated_at) VALUES (1, 'ITEST UID', ?, ?, 'OPEN', 'itest', NOW())",
                day.withDayOfMonth(1), day.withDayOfMonth(day.lengthOfMonth()));
        else assumeTrue("OPEN".equals(jdbc.queryForObject("SELECT status FROM ecis_accounting_period WHERE branch_code = 1 AND ? BETWEEN start_date AND end_date", String.class, day)), "the period of today is not open");
    }

    /** A loan with interest left in Unearned interest, a schedule and both accounts linked; {@code paidOff}: its principal is all paid. */
    private int[] loan(boolean paidOff) {
        List<Map<String, Object>> found = jdbc.queryForList("""
                SELECT u.c, u.t, u.r FROM (
                  SELECT SL_CLIENTID c, SLT_CODE t, REF_NO r FROM sldtl WHERE SL_BRCODE = 1 AND SLC_CODE = 12 AND SLE_CODE = 22 GROUP BY SL_CLIENTID, SLT_CODE, REF_NO HAVING SUM(AMT) < -1) u
                WHERE (SELECT COALESCE(SUM(d.AMT), 0) FROM sldtl d WHERE d.SL_BRCODE = 1 AND d.SL_CLIENTID = u.c AND d.SLC_CODE = 12 AND d.SLT_CODE = u.t AND d.REF_NO = u.r AND d.SLE_CODE = 11)
                  """ + (paidOff ? "= 0" : "> 0") + """
                  AND EXISTS (SELECT 1 FROM amortsched a WHERE a.BR_CODE = 1 AND a.CLIENTID = u.c AND a.SLC_CODE = 12 AND a.SLT_CODE = u.t AND a.REF_NO = u.r)
                  AND EXISTS (SELECT 1 FROM glcontrol g WHERE g.GLControlBR_CODE = 1 AND g.GLControlSLC_CODE = 12 AND g.GLControlSLT_CODE = u.t AND g.GLControlSLE_CODE = 22 AND g.GLControlCTS_NUM = 99)
                  AND EXISTS (SELECT 1 FROM glcontrol g WHERE g.GLControlBR_CODE = 1 AND g.GLControlSLC_CODE = 12 AND g.GLControlSLT_CODE = u.t AND g.GLControlSLE_CODE = 24 AND g.GLControlCTS_NUM = 99)
                ORDER BY u.c, u.t, u.r LIMIT 1
                """);
        assumeTrue(!found.isEmpty(), "no " + (paidOff ? "paid-off" : "running") + " loan with unearned interest left");
        Map<String, Object> r = found.get(0);
        return new int[] {((Number) r.get("c")).intValue(), ((Number) r.get("t")).intValue(), ((Number) r.get("r")).intValue()};
    }

    private BigDecimal sum(int[] l, int slc, int type, int ref, int event) {
        return jdbc.queryForObject("SELECT COALESCE(SUM(AMT), 0) FROM sldtl WHERE SL_BRCODE = 1 AND SL_CLIENTID = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = ?",
            BigDecimal.class, l[0], slc, type, ref, event);
    }

    private BigDecimal sum(int[] l, int event) {
        return sum(l, 12, l[1], l[2], event);
    }

    private Result run(int[] l) {
        return job.post(branch, day, user, (o) -> o.clientId() == l[0] && o.typeCode() == l[1] && o.refNo() == l[2]);
    }

    @Test
    void aRunningLoanEarnsUpToTheCutOffAndASecondRunMovesNothing() {
        int[] l = loan(false);
        BigDecimal unearned = sum(l, 22), earned = sum(l, 24);
        Result r = run(l);
        assertTrue(r.notDone().isEmpty(), String.valueOf(r.notDone()));
        assertEquals(0, r.rebated().signum(), "a running loan gives nothing back");
        assertEquals(unearned.add(r.earned()), sum(l, 22), "Unearned interest is debited with what was earned");
        assertEquals(earned.subtract(r.earned()), sum(l, 24), "Interest earned is credited with the same");
        if (r.documentNo() != null) {
            assertNotNull(jdbc.queryForObject("SELECT COUNT(*) FROM transsum WHERE TR_CODE = 51 AND TR_DOCNO = ?", Integer.class, r.documentNo()));
        }
        Result again = run(l);
        assertEquals(0, again.earned().signum(), "a second run moves nothing more");
        assertEquals(null, again.documentNo());
    }

    @Test
    void aLoanPaidOffEarlyGivesTheRestBackToTheMembersVouchersPayable() {
        Integer vpType = roles.vouchersPayableOrNull(branch);
        assumeTrue(vpType != null, "no vouchers payable type chosen");
        int[] l = loan(true);
        List<Integer> vp = jdbc.queryForList("SELECT OSLREF_NO FROM osl WHERE OSLBR_CODE = 1 AND ClientIDOSL = ? AND OSLSLC_CODE = 29 AND OSLSLT_CODE = ? ORDER BY OSLREF_NO",
            Integer.class, l[0], vpType);
        assumeTrue(!vp.isEmpty(), "the member has no vouchers payable account");
        BigDecimal payable = sum(l, 29, vpType, vp.get(0), 11);
        Result r = run(l);
        assertTrue(r.notDone().isEmpty(), String.valueOf(r.notDone()));
        assertEquals(0, sum(l, 22).signum(), "nothing is left in Unearned interest");
        assertEquals(payable.subtract(r.rebated()), sum(l, 29, vpType, vp.get(0), 11), "the rebate is credited to the member's vouchers payable");
        assertTrue(run(l).documentNo() == null, "a second run moves nothing");
    }
}

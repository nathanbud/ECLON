package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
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
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.frontoffice.LoanAdjustmentController.RequestIn;

/**
 * Posts real loan adjustments through the real code on a real loan and checks the loan ledger, the general ledger and the loan's status, then rolls everything
 * back. Three existing enabled users make, approve and post. Runs only when DB_PASSWORD is set; needs V070.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false", "coop.audit.seal.enabled=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class LoanAdjustmentFlowTest {

    @Autowired LoanAdjustmentController adjustments;
    @Autowired JdbcTemplate jdbc;
    @Autowired ph.coop.core.db.Db db;
    @Autowired ph.coop.core.businessday.BusinessDay businessDay;
    @Autowired DayEndJobs dayEndJobs;

    private String maker, approver, poster;
    private final int branch = 1;
    private int client, type, ref;

    @BeforeEach
    void setUp() {
        assumeTrue(db.tableExists("ecis_loan_adjustment"), "V070 has not been applied");
        List<Map<String, Object>> u = jdbc.queryForList("""
                SELECT AccessUserName FROM access
                WHERE COALESCE(AccessIsDisabled, 0) = 0 AND AccessLevel <> 'SUPERADMIN' AND AccessBR_CODE = 1 AND COALESCE(AccessDepartment, 0) > 0
                ORDER BY AccessID LIMIT 3
                """);
        assumeTrue(u.size() == 3, "need three enabled users in branch 1");
        maker = (String) u.get(0).get("AccessUserName");
        approver = (String) u.get(1).get("AccessUserName");
        poster = (String) u.get(2).get("AccessUserName");
        // a current loan with principal outstanding and interest paid, whose type has receivable accounts for current and past due and an interest account
        List<Map<String, Object>> loans = jdbc.queryForList("""
                SELECT l.ClientIDLoan c, l.LoanSLT_CODE t, l.LoanREF_NO r FROM loan l
                WHERE l.LoanBR_CODE = 1 AND l.LoanSLC_CODE = 12 AND l.LoanSTATUS = 11
                  AND (SELECT COALESCE(SUM(d.AMT), 0) FROM sldtl d WHERE d.SL_BRCODE = 1 AND d.SL_CLIENTID = l.ClientIDLoan AND d.SLC_CODE = 12 AND d.SLT_CODE = l.LoanSLT_CODE AND d.REF_NO = l.LoanREF_NO AND d.SLE_CODE = 11) >= 100
                  AND (SELECT COALESCE(-SUM(d.AMT), 0) FROM sldtl d WHERE d.SL_BRCODE = 1 AND d.SL_CLIENTID = l.ClientIDLoan AND d.SLC_CODE = 12 AND d.SLT_CODE = l.LoanSLT_CODE AND d.REF_NO = l.LoanREF_NO AND d.SLE_CODE = 23) >= 10
                  AND EXISTS (SELECT 1 FROM glcontrol g WHERE g.GLControlBR_CODE = 1 AND g.GLControlSLC_CODE = 12 AND g.GLControlSLT_CODE = l.LoanSLT_CODE AND g.GLControlSLE_CODE = 11 AND g.GLControlCTS_NUM = 12)
                  AND EXISTS (SELECT 1 FROM glcontrol g WHERE g.GLControlBR_CODE = 1 AND g.GLControlSLC_CODE = 12 AND g.GLControlSLT_CODE = l.LoanSLT_CODE AND g.GLControlSLE_CODE = 11 AND g.GLControlCTS_NUM = 11)
                  AND EXISTS (SELECT 1 FROM glcontrol g WHERE g.GLControlBR_CODE = 1 AND g.GLControlSLC_CODE = 12 AND g.GLControlSLT_CODE = l.LoanSLT_CODE AND g.GLControlSLE_CODE = 23 AND g.GLControlCTS_NUM = 99)
                ORDER BY l.LoanTR_DATE DESC LIMIT 1
                """);
        assumeTrue(!loans.isEmpty(), "no current loan with principal outstanding and interest paid");
        client = ((Number) loans.get(0).get("c")).intValue();
        type = ((Number) loans.get(0).get("t")).intValue();
        ref = ((Number) loans.get(0).get("r")).intValue();
        LocalDate day = businessDay.postingDate(branch);
        Integer covered = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_accounting_period WHERE branch_code = 1 AND ? BETWEEN start_date AND end_date", Integer.class, day);
        if (covered == null || covered == 0)
            jdbc.update("INSERT INTO ecis_accounting_period (branch_code, name, start_date, end_date, status, updated_by, updated_at) VALUES (1, 'ITEST LA', ?, ?, 'OPEN', 'itest', NOW())",
                day.withDayOfMonth(1), day.withDayOfMonth(day.lengthOfMonth()));
        else assumeTrue("OPEN".equals(jdbc.queryForObject("SELECT status FROM ecis_accounting_period WHERE branch_code = 1 AND ? BETWEEN start_date AND end_date", String.class, day)), "the period of today is not open");
    }

    private static Authentication as(String name, String... roles) {
        Authentication a = new TestingAuthenticationToken(name, null, roles.length == 0 ? new String[] {"ROLE_ACCOUNTANT"} : roles);
        SecurityContextHolder.getContext().setAuthentication(a);
        return a;
    }

    private RequestIn reallocate(String amount) {
        return new RequestIn(branch, "REALLOCATE", client, type, ref, "INTEREST", "PRINCIPAL", null, null, null, null, new BigDecimal(amount), null,
            "Receipt split wrongly at the window (itest)");
    }

    private BigDecimal sum(int event) {
        return jdbc.queryForObject("SELECT COALESCE(SUM(AMT), 0) FROM sldtl WHERE SL_BRCODE = 1 AND SL_CLIENTID = ? AND SLC_CODE = 12 AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = ?",
            BigDecimal.class, client, type, ref, event);
    }

    private int status() {
        return jdbc.queryForObject("SELECT LoanSTATUS FROM loan WHERE LoanBR_CODE = 1 AND ClientIDLoan = ? AND LoanSLC_CODE = 12 AND LoanSLT_CODE = ? AND LoanREF_NO = ?", Integer.class, client, type, ref);
    }

    /** The supporting document a loan adjustment needs before review (a row only; rolled back with the test). */
    private void attach(long id) {
        String ref = adjustments.get(id).summary().reference();
        jdbc.update("""
                INSERT INTO ecis_document (branch_code, doc_no, entity_type, entity_id, title, object_key, file_name, mime_type, size_bytes, sha256, classification, retention_date, created_by, created_at)
                VALUES (1, ?, 'LOAN_ADJUSTMENT', ?, 'Official receipt', 'test/none', 'or.pdf', 'application/pdf', 1, 'x', 'INTERNAL', '2036-12-31', 'test', CURRENT_TIMESTAMP)
                """, "T" + id, ref);
    }

    private long approvedAndPosted(long id) {
        attach(id);
        adjustments.submit(id, as(maker));
        adjustments.approve(id, as(approver));
        adjustments.post(id, as(poster));
        return id;
    }

    @Test
    void correctsAPaymentSplitOnTheLoanAndTheGeneralLedgerTogether() {
        BigDecimal principal = sum(11), interest = sum(23);
        as(maker);
        var preview = adjustments.preview(reallocate("5.00"));
        assertTrue(preview.ready(), String.join(" ", preview.problems()));
        assertEquals(2, preview.lines().size());

        long id = adjustments.create(reallocate("5.00"), as(maker)).id();
        ResponseStatusException none = assertThrows(ResponseStatusException.class, () -> adjustments.submit(id, as(maker)), "not for review without its supporting document");
        assertTrue(none.getReason().contains("no supporting document"), none.getReason());
        attach(id);
        adjustments.submit(id, as(maker));
        assertThrows(ResponseStatusException.class, () -> adjustments.approve(id, as(maker)), "the maker cannot approve");
        adjustments.approve(id, as(approver));
        assertThrows(ResponseStatusException.class, () -> adjustments.post(id, as(approver)), "the approver cannot post");
        var posted = adjustments.post(id, as(poster));
        assertEquals("POSTED", posted.status());
        assertTrue(posted.reference().startsWith("LA-"));

        // interest paid goes down by 5 (a debit on event 23), principal outstanding goes down by 5 (a credit on event 11)
        assertEquals(0, interest.add(new BigDecimal("5.00")).compareTo(sum(23)));
        assertEquals(0, principal.subtract(new BigDecimal("5.00")).compareTo(sum(11)));
        // one General Journal, balanced, with the loan on its member lines
        Map<String, Object> t = jdbc.queryForMap("SELECT tr_year, tr_ctlno FROM ecis_loan_adjustment WHERE id = ?", id);
        BigDecimal net = jdbc.queryForObject("SELECT SUM(DTAMT) FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 1 AND DTTR_CODE = 1 AND DTTR_CTLNO = ?",
            BigDecimal.class, t.get("tr_year"), t.get("tr_ctlno"));
        assertEquals(0, net.signum());
        Integer members = jdbc.queryForObject("SELECT COUNT(*) FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 1 AND DTTR_CODE = 1 AND DTTR_CTLNO = ? AND DTSLC_CODE = 12 AND ClientIDDT = ?",
            Integer.class, t.get("tr_year"), t.get("tr_ctlno"), client);
        assertEquals(2, members);
    }

    @Test
    void refusesUndoingMoreInterestThanWasPaid() {
        BigDecimal paid = sum(23).negate();
        as(maker);
        var preview = adjustments.preview(reallocate(paid.add(BigDecimal.ONE).toPlainString()));
        assertFalse(preview.ready());
        assertTrue(preview.problems().stream().anyMatch((p) -> p.contains("interest paid")), String.join(" ", preview.problems()));
    }

    @Test
    void reclassifiesToPastDueAndTheReversalBringsItBack() {
        BigDecimal principal = sum(11);
        long id = approvedAndPosted(adjustments.create(new RequestIn(branch, "RECLASSIFY", client, type, ref, null, null, null, null, null, 12, null, null,
            "Over 90 days in arrears at month end (itest)"), as(maker)).id());
        assertEquals(12, status());
        assertEquals(0, principal.compareTo(sum(11)), "the principal owed does not change");
        Integer pastDue = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_loan_adjustment_line WHERE adjustment_id = ? AND event = 11 AND cts = 12 AND amount > 0", Integer.class, id);
        assertEquals(1, pastDue);

        long rev = adjustments.reverse(id, new LoanAdjustmentController.Reason("Reclassified by mistake (itest)"), as(maker)).id();
        approvedAndPosted(rev);
        assertEquals(11, status());
        assertEquals(0, principal.compareTo(sum(11)));
        assertThrows(ResponseStatusException.class, () -> adjustments.reverse(id, new LoanAdjustmentController.Reason("A second reversal (itest)"), as(maker)));
    }

    @Test
    void aCurrentLoanIsNotWrittenOff() {
        as(maker);
        var preview = adjustments.preview(new RequestIn(branch, "WRITE_OFF", client, type, ref, null, null, null, null, null, null, new BigDecimal("10.00"), "BR 2026-01",
            "Uncollectible after demand (itest)"));
        assertFalse(preview.ready());
        assertTrue(preview.problems().stream().anyMatch((p) -> p.contains("past-due")), String.join(" ", preview.problems()));
    }

    private void policy(String key, String value) {
        jdbc.update("DELETE FROM ecis_setting WHERE setting_key = ?", key);
        jdbc.update("INSERT INTO ecis_setting (setting_key, setting_value, updated_by, updated_at) VALUES (?, ?, 'test', CURRENT_TIMESTAMP)", key, value);
    }

    /** The day's aging of the test loan alone, as End Day's aging step would leave it. */
    private void aged(LocalDate day, int daysPastDue, String pastDuePrincipal) {
        jdbc.update("DELETE FROM ecis_loan_aging WHERE branch_code = 1 AND business_date = ?", java.sql.Date.valueOf(day));
        jdbc.update("""
                INSERT INTO ecis_loan_aging (branch_code, business_date, client_id, slt_code, ref_no, outstanding, past_due_principal, days_past_due, past_due_since, interest_due, penalty, bucket)
                VALUES (1, ?, ?, ?, ?, ?, ?, ?, NULL, 0, NULL, ?)
                """, java.sql.Date.valueOf(day), client, type, ref, sum(11), new BigDecimal(pastDuePrincipal), daysPastDue, daysPastDue == 0 ? "CURRENT" : "31-60");
    }

    @Test
    void endDayMovesAnOverdueLoanToPastDueAndACaughtUpOneBackToCurrent() {
        assumeTrue(db.tableExists("ecis_loan_aging") && db.tableExists("ecis_setting"), "End Day's tables are not set up");
        LocalDate day = businessDay.postingDate(branch);
        BigDecimal principal = sum(11);
        Authentication cashier = as(poster, "ROLE_HEAD_CASHIER"); // End Day is often run by a head cashier, not an accountant

        policy(ph.coop.core.config.Policies.LOAN_AUTO_PAST_DUE, "false");
        policy(ph.coop.core.config.Policies.LOAN_AUTO_CURRENT, "false");
        aged(day, 45, "100.00");
        assertTrue(dayEndJobs.loanStatus(branch, day, cashier).startsWith("Off"));
        assertEquals(11, status());

        policy(ph.coop.core.config.Policies.LOAN_AUTO_PAST_DUE, "true");
        policy(ph.coop.core.config.Policies.LOAN_PAST_DUE_DAYS, "60");
        assertTrue(dayEndJobs.loanStatus(branch, day, cashier).startsWith("0 moved to past due"), "45 days is within 60");
        assertEquals(11, status());

        policy(ph.coop.core.config.Policies.LOAN_PAST_DUE_DAYS, "30");
        String result = dayEndJobs.loanStatus(branch, day, cashier);
        assertTrue(result.startsWith("1 moved to past due"), result);
        assertEquals(12, status());
        assertEquals(0, principal.compareTo(sum(11)), "the principal owed does not change");
        Map<String, Object> made = jdbc.queryForMap("SELECT id, created_by, approved_by, posted_by, status, reason FROM ecis_loan_adjustment WHERE client_id = ? AND type_code = ? AND ref_no = ? ORDER BY id DESC LIMIT 1",
            client, type, ref);
        assertEquals("SYSTEM", made.get("created_by"));
        assertEquals("SYSTEM", made.get("approved_by"));
        assertEquals(poster, made.get("posted_by"));
        assertEquals("POSTED", made.get("status"));
        assertTrue(((String) made.get("reason")).contains("overdue 45 days"), (String) made.get("reason"));
        result = dayEndJobs.loanStatus(branch, day, cashier);
        assertTrue(result.startsWith("0 moved to past due") && result.contains(", 0 back to current"), "run again, nothing moves twice: " + result);

        // caught up: back to current only once that switch is on
        aged(day, 0, "0");
        result = dayEndJobs.loanStatus(branch, day, cashier);
        assertTrue(result.startsWith("0 moved to past due") && result.contains(", 0 back to current"), result);
        assertEquals(12, status());
        policy(ph.coop.core.config.Policies.LOAN_AUTO_CURRENT, "true");
        result = dayEndJobs.loanStatus(branch, day, cashier);
        assertTrue(result.contains("1 back to current"), result);
        assertEquals(11, status());

        // an automatic move is undone like any other: Reverse, by three people
        long back = ((Number) jdbc.queryForObject("SELECT MAX(id) FROM ecis_loan_adjustment WHERE client_id = ? AND type_code = ? AND ref_no = ? AND created_by = 'SYSTEM'",
            Long.class, client, type, ref)).longValue();
        long rev = adjustments.reverse(back, new LoanAdjustmentController.Reason("Returned to current too early (itest)"), as(maker)).id();
        approvedAndPosted(rev);
        assertEquals(12, status());
    }
}

package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
import ph.coop.core.accounting.ledger.Ledger;
import ph.coop.core.accounting.ledger.Money;
import ph.coop.core.accounting.ledger.Voucher;
import ph.coop.core.frontoffice.GlSlAdjustmentController.LineIn;
import ph.coop.core.frontoffice.GlSlAdjustmentController.RequestIn;

/**
 * A GL/SL adjustment through the real code on a real loan type's control account, rolled back: a difference is made first (a journal straight to the control
 * account), then an adjustment that would widen it is refused and one that clears it (a ledger line and a member line) goes through review by an administrator
 * and posting by a third person. Runs only when DB_PASSWORD is set; needs V071.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false", "coop.audit.seal.enabled=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class GlSlAdjustmentFlowTest {

    @Autowired GlSlAdjustmentController adjustments;
    @Autowired Ledger ledger;
    @Autowired JdbcTemplate jdbc;
    @Autowired ph.coop.core.db.Db db;
    @Autowired ph.coop.core.businessday.BusinessDay businessDay;

    private static final String WHY = "Journal straight to the loan receivable in the test (itest)";
    private String maker, approver, poster;
    private int makerId, dept, client, type, ref;
    private String control, other;
    private LocalDate day;

    @BeforeEach
    void setUp() {
        assumeTrue(db.tableExists("ecis_glsl_adjustment"), "V071 has not been applied");
        List<Map<String, Object>> u = jdbc.queryForList("""
                SELECT AccessID, AccessUserName, AccessDepartment FROM access
                WHERE COALESCE(AccessIsDisabled, 0) = 0 AND AccessLevel <> 'SUPERADMIN' AND AccessBR_CODE = 1 AND COALESCE(AccessDepartment, 0) > 0
                ORDER BY AccessID LIMIT 3
                """);
        assumeTrue(u.size() == 3, "need three enabled users in branch 1");
        makerId = ((Number) u.get(0).get("AccessID")).intValue();
        dept = ((Number) u.get(0).get("AccessDepartment")).intValue();
        maker = (String) u.get(0).get("AccessUserName");
        approver = (String) u.get(1).get("AccessUserName");
        poster = (String) u.get(2).get("AccessUserName");
        List<Map<String, Object>> loans = jdbc.queryForList("""
                SELECT l.ClientIDLoan c, l.LoanSLT_CODE t, l.LoanREF_NO r, g.GLControlACCT_CODE a FROM loan l
                JOIN glcontrol g ON g.GLControlBR_CODE = 1 AND g.GLControlSLC_CODE = 12 AND g.GLControlSLT_CODE = l.LoanSLT_CODE AND g.GLControlSLE_CODE = 11 AND g.GLControlCTS_NUM = 11
                WHERE l.LoanBR_CODE = 1 AND l.LoanSLC_CODE = 12 AND l.LoanSTATUS = 11
                  AND (SELECT COALESCE(SUM(d.AMT), 0) FROM sldtl d WHERE d.SL_BRCODE = 1 AND d.SL_CLIENTID = l.ClientIDLoan AND d.SLC_CODE = 12 AND d.SLT_CODE = l.LoanSLT_CODE AND d.REF_NO = l.LoanREF_NO AND d.SLE_CODE = 11) >= 100
                ORDER BY l.LoanTR_DATE DESC LIMIT 1
                """);
        assumeTrue(!loans.isEmpty(), "no current loan with principal outstanding");
        client = ((Number) loans.get(0).get("c")).intValue();
        type = ((Number) loans.get(0).get("t")).intValue();
        ref = ((Number) loans.get(0).get("r")).intValue();
        control = ((String) loans.get(0).get("a")).trim();
        List<String> plain = jdbc.queryForList("""
                SELECT COAID FROM coa WHERE COABR_CODE = 1 AND COALESCE(COAacct_tag, '') <> 'S' AND COALESCE(COAisdisabled, 0) = 0
                  AND COAID NOT IN (SELECT GLControlACCT_CODE FROM glcontrol WHERE GLControlBR_CODE = 1) ORDER BY COAID DESC LIMIT 1
                """, String.class);
        assumeTrue(!plain.isEmpty(), "no ordinary account");
        other = plain.get(0).trim();
        day = businessDay.postingDate(1);
        Integer covered = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_accounting_period WHERE branch_code = 1 AND ? BETWEEN start_date AND end_date", Integer.class, day);
        if (covered == null || covered == 0)
            jdbc.update("INSERT INTO ecis_accounting_period (branch_code, name, start_date, end_date, status, updated_by, updated_at) VALUES (1, 'ITEST GSA', ?, ?, 'OPEN', 'itest', NOW())",
                day.withDayOfMonth(1), day.withDayOfMonth(day.lengthOfMonth()));
        else assumeTrue("OPEN".equals(jdbc.queryForObject("SELECT status FROM ecis_accounting_period WHERE branch_code = 1 AND ? BETWEEN start_date AND end_date", String.class, day)), "the period of today is not open");
    }

    private static Authentication as(String name, String... roles) {
        Authentication a = new TestingAuthenticationToken(name, null, roles.length == 0 ? new String[] {"ROLE_ACCOUNTANT"} : roles);
        SecurityContextHolder.getContext().setAuthentication(a);
        return a;
    }

    private static LineIn ledgerLine(String account, BigDecimal amount) {
        return new LineIn("LEDGER", null, null, null, null, account, amount.signum() > 0 ? amount : null, amount.signum() < 0 ? amount.negate() : null, null);
    }

    private LineIn loanLine(BigDecimal amount) {
        return new LineIn("MEMBER", client, 12, type, ref, null, amount.signum() > 0 ? amount : null, amount.signum() < 0 ? amount.negate() : null, "principal not recorded");
    }

    private void attach(long id) {
        String reference = adjustments.get(id).summary().reference();
        jdbc.update("""
                INSERT INTO ecis_document (branch_code, doc_no, entity_type, entity_id, title, object_key, file_name, mime_type, size_bytes, sha256, classification, retention_date, created_by, created_at)
                VALUES (1, ?, 'GLSL_ADJUSTMENT', ?, 'Board resolution', 'test/none', 'br.pdf', 'application/pdf', 1, 'x', 'INTERNAL', '2036-12-31', 'test', CURRENT_TIMESTAMP)
                """, "G" + id, reference);
    }

    @Test
    void anExceptionThatClearsADifferenceIsApprovedByAnAdministratorAndPostedByAThirdPerson() {
        BigDecimal s100 = new BigDecimal("100.00"), s70 = new BigDecimal("70.00"), s30 = new BigDecimal("30.00"), s50 = new BigDecimal("50.00");
        // the clearing adjustment, first only to learn the control account's difference as it is (the sign decides which side makes it wider)
        as(maker);
        var first = adjustments.preview(new GlSlAdjustmentController.PreviewIn(clearing(BigDecimal.ONE), true));
        assertTrue(first.problems().isEmpty() || first.problems().get(0).contains("widen"), first.problems().toString());
        BigDecimal d0 = first.reconciliation().get(0).before();
        BigDecimal sign = d0.signum() < 0 ? BigDecimal.ONE.negate() : BigDecimal.ONE;

        // a journal straight to the control account makes the difference 100 wider (as the old system allowed)
        ledger.write(new Voucher("itest-gsa-difference", "itest", 1, 1, 1, day, "ITEST DIFFERENCE", Voucher.Style.GENERAL_JOURNAL, new Voucher.People(makerId, makerId, makerId),
            List.of(new Voucher.Line(control, dept, Money.of(s100.multiply(sign))), new Voucher.Line(other, dept, Money.of(s100.multiply(sign).negate()))), null));

        // one that would widen it further is refused when sent for review
        long wider = adjustments.create(new RequestIn(1, "SL_GL_DIFFERENCE", "BR 2026-99", WHY,
            List.of(ledgerLine(control, s50.multiply(sign)), ledgerLine(other, s50.multiply(sign).negate()))), as(maker)).id();
        attach(wider);
        ResponseStatusException w = assertThrows(ResponseStatusException.class, () -> adjustments.submit(wider, as(maker)));
        assertTrue(w.getReason().contains("widen the difference"), w.getReason());

        // one that clears it: 70 straight off the control account, and 30 the member's loan ledger lacked (a member line with a ledger line taking it back off)
        var preview = adjustments.preview(new GlSlAdjustmentController.PreviewIn(clearing(sign), true));
        assertTrue(preview.ready(), preview.problems().toString());
        assertEquals(0, preview.reconciliation().get(0).after().compareTo(d0), "back to the difference before the test");
        long id = adjustments.create(clearing(sign), as(maker)).id();
        ResponseStatusException noDoc = assertThrows(ResponseStatusException.class, () -> adjustments.submit(id, as(maker)));
        assertTrue(noDoc.getReason().contains("no supporting document"), noDoc.getReason());
        attach(id);
        adjustments.submit(id, as(maker));
        assertThrows(ResponseStatusException.class, () -> adjustments.approve(id, as(maker, "ROLE_ADMIN")), "not the maker");
        assertThrows(ResponseStatusException.class, () -> adjustments.approve(id, as(approver)), "an administrator approves");
        adjustments.approve(id, as(approver, "ROLE_ADMIN"));
        assertThrows(ResponseStatusException.class, () -> adjustments.post(id, as(approver, "ROLE_ADMIN")), "the approver does not post");
        BigDecimal loanBefore = loanPrincipal();
        var posted = adjustments.post(id, as(poster));
        assertEquals("POSTED", posted.status());
        var detail = adjustments.get(id);
        assertTrue(detail.reconciliation().contains("after"), detail.reconciliation());
        assertEquals(0, loanPrincipal().subtract(loanBefore).compareTo(s30.multiply(sign)), "the member's loan moved by the member line");
        Integer lines = jdbc.queryForObject("SELECT COUNT(*) FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_MODULE = 1 AND DTTR_CODE = 1 AND DTTR_CTLNO = ? AND DTTR_YEAR = ?",
            Integer.class, Long.parseLong(posted.documentNo().substring(1)), day.getYear());
        assertEquals(4, lines);
        assertTrue(s70.signum() > 0);
    }

    /** 70 off the control account to the ordinary account, and a member line of 30 with a ledger line taking 30 off the control account. */
    private RequestIn clearing(BigDecimal sign) {
        BigDecimal s70 = new BigDecimal("70.00").multiply(sign), s30 = new BigDecimal("30.00").multiply(sign);
        return new RequestIn(1, "SL_GL_DIFFERENCE", "BR 2026-14", WHY,
            List.of(ledgerLine(control, s70.negate()), ledgerLine(other, s70), loanLine(s30), ledgerLine(control, s30.negate())));
    }

    private BigDecimal loanPrincipal() {
        return jdbc.queryForObject("SELECT COALESCE(SUM(AMT), 0) FROM sldtl WHERE SL_BRCODE = 1 AND SL_CLIENTID = ? AND SLC_CODE = 12 AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = 11",
            BigDecimal.class, client, type, ref);
    }

    @Test
    void withoutALedgerLineOnAControlAccountItIsSentToTheMemo() {
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> adjustments.create(new RequestIn(1, "OTHER", "BR 1", WHY,
            List.of(loanLine(new BigDecimal("5.00")), ledgerLine(other, new BigDecimal("-5.00")))), as(maker)));
        assertTrue(e.getReason().contains("not an exception"), e.getReason());
    }
}

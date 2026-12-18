package ph.coop.core.accounting;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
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
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.db.Db;

/** CDA codes on this database's own chart: giving, changing and removing them, accepting suggestions, and the statements in the CDA layout agreeing with the books. Rolled back. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
@WithMockUser(username = "tester", roles = "ADMIN")
class CdaChartTest {

    @Autowired CdaChartController cda;
    @Autowired FinancialStatementController statements;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;

    private int branch;

    @BeforeEach
    void ready() {
        assumeTrue(db.tableExists("ecis_cda_account") && db.tableExists("ecis_coa_cda"), "V084 has not been applied here");
        branch = jdbc.queryForObject("SELECT MIN(COABR_CODE) FROM coa", Integer.class);
        jdbc.update("DELETE FROM ecis_coa_cda WHERE branch_code = ?", branch); // start from no codes (rolled back)
    }

    private Authentication me() {
        return SecurityContextHolder.getContext().getAuthentication();
    }

    /** A posting asset account whose heading is an asset heading. */
    private Map<String, Object> assetUnderHeading() {
        List<Map<String, Object>> r = jdbc.queryForList("""
                SELECT TRIM(c.COAID) AS code, TRIM(c.COAacct_sum) AS parent FROM coa c JOIN coa p ON p.COABR_CODE = c.COABR_CODE AND p.COAID = c.COAacct_sum
                WHERE c.COABR_CODE = ? AND c.COAacct_type = 1 AND c.COAacct_tag = 'D' AND p.COAacct_type = 1 AND p.COAacct_tag = 'S' AND COALESCE(c.COAisdisabled, 0) = 0
                ORDER BY c.COAID LIMIT 1""", branch);
        assumeTrue(!r.isEmpty(), "no asset account under an asset heading");
        return r.get(0);
    }

    private CdaChartController.Row row(CdaChartController.Mapping m, String code) {
        return m.accounts().stream().filter((x) -> x.code().equals(code)).findFirst().orElseThrow();
    }

    private int audits(String code) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'accounting.cda.code' AND entity_id = ?", Integer.class, branch + "/" + code);
    }

    @Test void theCircularsListIsLoaded() {
        var list = cda.accounts();
        assertTrue(list.size() > 380, "the whole list of MC 2022-24");
        var cash = list.stream().filter((c) -> c.code().equals("11110")).findFirst().orElseThrow();
        assertEquals("Cash on Hand", cash.title());
        assertEquals("11100", cash.parent());
        assertTrue(list.stream().filter((c) -> c.code().equals("11100")).findFirst().orElseThrow().heading());
        // every code but the top groups has a heading as its parent
        Map<String, CdaRules.Cda> by = new java.util.HashMap<>();
        for (var c : list) by.put(c.code(), c);
        for (var c : list) if (c.parent() != null) assertTrue(by.get(c.parent()).heading(), c.code() + " under " + c.parent());
    }

    @Test void aHeadingsCodeCoversTheAccountsUnderItAndTheCountsAddUp() {
        var acct = assetUnderHeading();
        String code = (String) acct.get("code");
        String heading = (String) acct.get("parent");
        var before = cda.mapping(branch);
        assertEquals(before.postingAccounts(), before.withCode() + before.withoutCode() + before.notFitting());
        assertNull(row(before, code).effectiveCode());
        var after = cda.setCode(branch, heading, new CdaChartController.CodeIn("11110", null), me());
        var r = row(after, code);
        assertEquals("11110", r.effectiveCode());
        assertEquals(heading, r.inheritedFrom());
        assertNull(r.cdaCode());
        assertTrue(r.fits());
        assertTrue(after.withCode() > before.withCode());
        assertEquals(1, audits(heading));
        // the account's own code wins over its heading's
        var own = row(cda.setCode(branch, code, new CdaChartController.CodeIn("11130", null), me()), code);
        assertEquals("11130", own.effectiveCode());
        assertNull(own.inheritedFrom());
    }

    @Test void accountsRecordedAsAnotherTypeThanTheirNumberAreFlagged() {
        int expected = jdbc.queryForObject("""
                SELECT COUNT(*) FROM coa WHERE COABR_CODE = ? AND COALESCE(COAacct_tag, '') <> 'S' AND COALESCE(COAisdisabled, 0) = 0 AND COAacct_type BETWEEN 1 AND 6
                  AND SUBSTRING(TRIM(COAID), 1, 1) IN ('1', '2', '3', '4', '5', '6') AND SUBSTRING(TRIM(COAID), 1, 1) <> CAST(COAacct_type AS CHAR(1))""", Integer.class, branch);
        var m = cda.mapping(branch);
        assertEquals(expected, m.typeDiffers());
        for (var r : m.accounts()) if (r.typeDiffers()) assertTrue(r.code().charAt(0) - '0' != r.type(), r.code());
    }

    @Test void aCodeMustBeInTheListNotAHeadingAndFitTheType() {
        String code = (String) assetUnderHeading().get("code");
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> cda.setCode(branch, code, new CdaChartController.CodeIn("99999", null), me())).getStatusCode().value());
        var heading = assertThrows(ResponseStatusException.class, () -> cda.setCode(branch, code, new CdaChartController.CodeIn("11100", null), me()));
        assertTrue(heading.getReason().contains("CDA heading"));
        var wrong = assertThrows(ResponseStatusException.class, () -> cda.setCode(branch, code, new CdaChartController.CodeIn("21110", null), me()));
        assertTrue(wrong.getReason().contains("asset code"), wrong.getReason());
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> cda.setCode(branch, "no-such", new CdaChartController.CodeIn("11110", null), me())).getStatusCode().value());
        assertEquals(0, audits(code));
    }

    @Test void changingOrRemovingACodeNeedsAReasonAndIsAudited() {
        String code = (String) assetUnderHeading().get("code");
        cda.setCode(branch, code, new CdaChartController.CodeIn("11110", null), me());
        assertThrows(ResponseStatusException.class, () -> cda.setCode(branch, code, new CdaChartController.CodeIn("11130", " "), me()));
        assertEquals("11130", row(cda.setCode(branch, code, new CdaChartController.CodeIn("11130", "it is the bank account"), me()), code).cdaCode());
        assertThrows(ResponseStatusException.class, () -> cda.setCode(branch, code, new CdaChartController.CodeIn("", null), me()));
        assertNull(row(cda.setCode(branch, code, new CdaChartController.CodeIn("", "given by mistake"), me()), code).cdaCode());
        assertEquals(3, audits(code));
        var last = jdbc.queryForMap("SELECT prev_value, new_value, reason FROM ecis_audit_log WHERE action = 'accounting.cda.code' AND entity_id = ? ORDER BY id DESC LIMIT 1", branch + "/" + code);
        assertEquals("11130", last.get("prev_value"));
        assertNull(last.get("new_value"));
        assertEquals("given by mistake", last.get("reason"));
    }

    @Test void acceptingSuggestionsGivesOnlyAccountsWithoutACodeTheirSuggestedOne() {
        var m = cda.mapping(branch);
        List<String> suggested = m.accounts().stream().filter((r) -> r.suggestedCode() != null).map(CdaChartController.Row::code).limit(20).toList();
        assumeTrue(!suggested.isEmpty(), "nothing to suggest on this chart");
        var done = cda.accept(branch, new CdaChartController.AcceptIn(suggested), me());
        assertEquals(suggested.size(), done.accepted());
        for (String c : suggested) {
            var r = row(done.mapping(), c);
            assertEquals(row(m, c).suggestedCode(), r.cdaCode());
            assertTrue(r.fits());
            assertEquals(1, audits(c));
        }
        // asked again: they have codes now, so nothing more is done
        assertEquals(0, cda.accept(branch, new CdaChartController.AcceptIn(suggested), me()).accepted());
    }

    @Test void theStatementsInTheCdaLayoutAgreeWithTheStatementsByAccount() {
        Integer year = jdbc.queryForObject("SELECT MIN(TR_YEAR) FROM transsum WHERE TR_BRCODE = ?", Integer.class, branch);
        LocalDate lastDay = jdbc.queryForObject("SELECT MAX(GLTransTR_DATE) FROM gltrans WHERE GLTransBR_CODE = ? AND EXTRACT(YEAR FROM GLTransTR_DATE) = ?", LocalDate.class, branch, year);
        assumeTrue(lastDay != null, "no ledger entries");
        LocalDate from = lastDay.withDayOfMonth(1);
        // half the chart given its suggested codes, the rest left without: the totals must still agree
        var m = cda.mapping(branch);
        List<String> some = m.accounts().stream().filter((r) -> r.suggestedCode() != null).map(CdaChartController.Row::code).filter((c) -> c.hashCode() % 2 == 0).toList();
        if (!some.isEmpty()) cda.accept(branch, new CdaChartController.AcceptIn(some), me());

        var ops = cda.operations(branch, from, lastDay, null);
        var byAccount = statements.operations(branch, from, lastDay, null);
        // the CDA layout also counts other items kept in accounts of type 6, which the statement by account leaves out
        BigDecimal type6 = jdbc.queryForObject("""
                SELECT COALESCE(SUM(g.GLTransDR_AMT) + SUM(g.GLTransCR_AMT), 0) FROM gltrans g JOIN coa c ON c.COABR_CODE = g.GLTransBR_CODE AND c.COAID = g.GLTransACCT_CODE
                WHERE g.GLTransBR_CODE = ? AND c.COAacct_type = 6 AND g.GLTransTR_DATE BETWEEN ? AND ? AND g.GLTransTR_CODE NOT IN (98, 99)""", BigDecimal.class, branch, from, lastDay);
        assertEquals(0, byAccount.netSurplus().subtract(type6).compareTo(ops.netSurplus()), "net surplus");
        assertEquals("40000", ops.sections().get(0).code());

        var fc = cda.financialCondition(branch, lastDay, null);
        var fcByAccount = statements.financialCondition(branch, lastDay, null);
        assertEquals(0, fcByAccount.totalAssets().compareTo(fc.totalAssets()), "total assets");
        BigDecimal type6ToDate = jdbc.queryForObject("""
                SELECT COALESCE(SUM(g.GLTransDR_AMT) + SUM(g.GLTransCR_AMT), 0) FROM gltrans g JOIN coa c ON c.COABR_CODE = g.GLTransBR_CODE AND c.COAID = g.GLTransACCT_CODE
                WHERE g.GLTransBR_CODE = ? AND c.COAacct_type = 6 AND g.GLTransTR_DATE BETWEEN ? AND ? AND g.GLTransTR_CODE <> 98""", BigDecimal.class, branch, LocalDate.of(lastDay.getYear(), 1, 1), lastDay);
        assertEquals(0, fcByAccount.totalLiabilitiesAndEquity().subtract(type6ToDate).compareTo(fc.totalLiabilitiesAndEquity()), "liabilities and equity");
        if (type6ToDate.signum() == 0) assertEquals(fcByAccount.balanced(), fc.balanced());
        // a line made of accounts names them
        for (var s : fc.sections()) for (var l : s.lines()) if (!l.heading() && !l.code().isEmpty()) assertNotNull(l.accounts());
        assertTrue(fc.totalAssets().compareTo(BigDecimal.ZERO) != 0 || fc.sections().get(0).lines().isEmpty());
    }
}

package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.loan.LoanSecurities.SecurityIn;

/**
 * The mortgage inscription and insurance a release waits for (V077), on the database, rolled back. Where the table is missing (coop, which is no
 * longer changed) it checks the refusals that say so. Runs only when DB_PASSWORD is set.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@Import(LoanApplicationCreateTest.FixedClock.class)
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class LoanSecuritiesTest {

    static final LocalDate TODAY = LoanApplicationCreateTest.TODAY;
    static final long NO_SUCH_APP = 999_999_999L; // records are tied to the application by number; with no loan row, no lien is needed

    @Autowired LoanSecurities securities;
    @Autowired JdbcTemplate jdbc;

    private static SecurityIn insurance(LocalDate from, LocalDate until, String amount) {
        return new SecurityIn("INSURANCE", "CLIMBS Life", "LPP-2026-0042", from, until, new BigDecimal(amount), null);
    }

    @Test
    void releaseWaitsForInsuranceInForceForTheWholeLoan() {
        if (!securities.available()) {
            assertTrue(securities.missing(1, NO_SUCH_APP).get(0).contains("not set up for recording the mortgage inscription and insurance"));
            assertThrows(ResponseStatusException.class, () -> securities.record(1, NO_SUCH_APP, BigDecimal.TEN, insurance(TODAY, TODAY.plusYears(1), "10"), "t"));
            LendingTestPolicies.otherRulesOnly(jdbc);
            assertTrue(securities.missing(1, NO_SUCH_APP).isEmpty(), "switched off, nothing is waited for");
            return;
        }
        assertTrue(securities.missing(1, NO_SUCH_APP).get(0).contains("No insurance or Loan Protection Plan is recorded"));
        securities.record(1, NO_SUCH_APP, new BigDecimal("10000"), insurance(TODAY.minusYears(1), TODAY.minusDays(1), "10000"), "t");
        assertTrue(securities.missing(1, NO_SUCH_APP).get(0).contains("not today"), "an expired cover does not count");
        securities.record(1, NO_SUCH_APP, new BigDecimal("10000"), insurance(TODAY, TODAY.plusYears(1), "10000"), "t");
        assertEquals(List.of(), securities.missing(1, NO_SUCH_APP), "the newest record counts");
        assertEquals(2, securities.all(1, NO_SUCH_APP).size());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.application.insurance' AND entity_id = ? AND new_value LIKE '%to " + TODAY.plusYears(1) + "%'",
            Integer.class, "1/" + NO_SUCH_APP));
        LendingTestPolicies.set(jdbc, ph.coop.core.config.Policies.LOAN_REQUIRE_INSURANCE, "false");
        assertTrue(securities.missing(1, NO_SUCH_APP + 1).isEmpty(), "switched off");
    }

    @Test
    void aLoanOnRealEstateOrAChattelWaitsForItsInscription() {
        assumeTrue(securities.available(), "V077 is not applied here");
        List<Long> secured = jdbc.queryForList("""
                SELECT a.ID FROM loanapp a
                JOIN loan l ON l.LoanBR_CODE = a.BR_CODE AND l.LoanSLC_CODE = a.SLC_CODE AND l.LoanSLT_CODE = a.SLT_CODE AND l.LoanREF_NO = a.REF_NO
                JOIN collateraltype c ON c.CollateralTypeID = l.LoanCOLLTYPE
                WHERE a.BR_CODE = 1 AND c.CollateralTypeOLDID IN ('R', 'C') AND l.LoanCOLLAMT > 0 ORDER BY a.ID LIMIT 1""", Long.class);
        if (secured.isEmpty()) {
            assertFalse(securities.lienNeeded(1, NO_SUCH_APP));
            return; // no secured application here to check against
        }
        long app = secured.get(0);
        assertTrue(securities.lienNeeded(1, app));
        assertTrue(securities.missing(1, app).stream().anyMatch((p) -> p.contains("not recorded as inscribed")));
        securities.record(1, app, BigDecimal.ONE, new SecurityIn("lien", "Registry of Deeds, Benguet", "Entry 12345", TODAY, null, null, "TCT T-998"), "t");
        assertTrue(securities.missing(1, app).stream().noneMatch((p) -> p.contains("inscribed")));
    }

    @Test
    void refusesAnIncompleteRecord() {
        assumeTrue(securities.available(), "V077 is not applied here");
        BigDecimal loan = new BigDecimal("10000");
        assertThrows(ResponseStatusException.class, () -> securities.record(1, 1L, loan, new SecurityIn("LIEN", "Registry of Deeds", "E-1", TODAY.plusDays(1), null, null, null), "t"),
            "not inscribed in the future");
        assertThrows(ResponseStatusException.class, () -> securities.record(1, 1L, loan, new SecurityIn("LIEN", "R", "E-1", TODAY, null, null, null), "t"), "registry named");
        assertThrows(ResponseStatusException.class, () -> securities.record(1, 1L, loan, insurance(TODAY, TODAY.minusDays(1), "10"), "t"), "ends before it starts");
        assertThrows(ResponseStatusException.class, () -> securities.record(1, 1L, loan, new SecurityIn("INSURANCE", "CLIMBS", "P-1", TODAY, TODAY.plusYears(1), null, null), "t"),
            "amount covered");
        assertThrows(ResponseStatusException.class, () -> securities.record(1, 1L, loan, new SecurityIn("OTHER", "CLIMBS", "P-1", TODAY, null, null, null), "t"));
    }
}

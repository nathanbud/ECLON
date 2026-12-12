package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
import ph.coop.core.config.Policies;
import ph.coop.core.loan.LoanReviews.ReviewIn;

/**
 * The credit investigation and counselling records (V076) on the database, rolled back. Where the table is missing (coop, which is no longer changed)
 * it checks the refusals that say so. Runs only when DB_PASSWORD is set.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@Import(LoanApplicationCreateTest.FixedClock.class)
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class LoanReviewsTest {

    static final LocalDate TODAY = LoanApplicationCreateTest.TODAY;

    @Autowired LoanReviews reviews;
    @Autowired JdbcTemplate jdbc;

    private static final BigDecimal AMOUNT = new BigDecimal("10000.00");

    @Test
    void approvalWaitsForBothRecordsWhileTheirSwitchesAreOn() {
        if (!reviews.available()) {
            assertTrue(reviews.missing(1, 999_999_999L).get(0).contains("not set up for recording the credit investigation"));
            assertThrows(ResponseStatusException.class, () -> reviews.record(1, 1L, AMOUNT, ci("APPROVE", null), "tester"));
            LendingTestPolicies.otherRulesOnly(jdbc);
            assertTrue(reviews.missing(1, 999_999_999L).isEmpty(), "switched off, nothing is waited for");
            return;
        }
        long app = 999_999_999L; // no such application: the records are tied to it by number only
        List<String> both = reviews.missing(1, app);
        assertEquals(2, both.size(), both.toString());
        assertTrue(both.get(0).contains("credit investigation is not recorded"));

        reviews.record(1, app, AMOUNT, ci("APPROVE_LOWER", "8000.00"), "tester");
        assertEquals(1, reviews.missing(1, app).size());
        assertTrue(reviews.missing(1, app).get(0).contains("counselling"));
        reviews.record(1, app, AMOUNT, new ReviewIn("counselling", TODAY, "Ana Reyes", null, null, "Explained the schedule, the penalty and the effective rate."), "tester");
        assertTrue(reviews.missing(1, app).isEmpty());

        List<LoanReviews.Review> all = reviews.all(1, app);
        assertEquals(List.of("COUNSELLING", "CREDIT_INVESTIGATION"), all.stream().map(LoanReviews.Review::kind).toList(), "newest first");
        assertEquals(0, new BigDecimal("8000.00").compareTo(all.get(1).recommendedAmount()));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.application.credit_investigation' AND entity_id = ?", Integer.class, "1/" + app));

        LendingTestPolicies.set(jdbc, Policies.LOAN_REQUIRE_COUNSELLING, "false");
        LendingTestPolicies.set(jdbc, Policies.LOAN_REQUIRE_CI, "false");
        assertTrue(reviews.missing(1, app + 1).isEmpty(), "switched off");
    }

    @Test
    void refusesAnIncompleteRecord() {
        assumeTrue(reviews.available(), "V076 is not applied here");
        assertThrows(ResponseStatusException.class, () -> reviews.record(1, 1L, AMOUNT, ci("MAYBE", null), "t"), "unknown recommendation");
        assertThrows(ResponseStatusException.class, () -> reviews.record(1, 1L, AMOUNT, ci("APPROVE_LOWER", "10000.00"), "t"), "the lower amount must be lower");
        assertThrows(ResponseStatusException.class, () -> reviews.record(1, 1L, AMOUNT, new ReviewIn("CREDIT_INVESTIGATION", TODAY.plusDays(1), "Ana Reyes", "APPROVE", null,
            "Visited the home and the business."), "t"), "not in the future");
        assertThrows(ResponseStatusException.class, () -> reviews.record(1, 1L, AMOUNT, new ReviewIn("COUNSELLING", TODAY, "Ana Reyes", null, null, "ok"), "t"), "findings too short");
        assertThrows(ResponseStatusException.class, () -> reviews.record(1, 1L, AMOUNT, new ReviewIn("OTHER", TODAY, "Ana Reyes", null, null, "Something long enough."), "t"));
    }

    private static ReviewIn ci(String recommendation, String lower) {
        return new ReviewIn("CREDIT_INVESTIGATION", TODAY, "Ben Cruz", recommendation, lower == null ? null : new BigDecimal(lower),
            "Visited the home and the business; income verified with payslips; no other debts found in the CIC report.");
    }
}

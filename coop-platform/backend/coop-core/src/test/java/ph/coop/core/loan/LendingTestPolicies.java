package ph.coop.core.loan;

import org.springframework.jdbc.core.JdbcTemplate;
import ph.coop.core.config.Policies;

/**
 * For database tests about something other than the CDA limits (inside the test's rolled-back transaction): a loan without collateral is saved with no
 * co-maker, approval does not wait for a credit investigation or counselling, nor release for a mortgage inscription or insurance.
 */
public final class LendingTestPolicies {

    private LendingTestPolicies() {}

    public static void set(JdbcTemplate jdbc, String key, String value) {
        jdbc.update("DELETE FROM ecis_setting WHERE setting_key = ?", key);
        jdbc.update("INSERT INTO ecis_setting (setting_key, setting_value, updated_by, updated_at) VALUES (?, ?, 'test', CURRENT_TIMESTAMP)", key, value);
    }

    public static void otherRulesOnly(JdbcTemplate jdbc) {
        set(jdbc, Policies.LOAN_UNSECURED_COMAKERS, "0");
        set(jdbc, Policies.LOAN_REQUIRE_CI, "false");
        set(jdbc, Policies.LOAN_REQUIRE_COUNSELLING, "false");
        set(jdbc, Policies.LOAN_REQUIRE_LIEN, "false");
        set(jdbc, Policies.LOAN_REQUIRE_INSURANCE, "false");
    }
}

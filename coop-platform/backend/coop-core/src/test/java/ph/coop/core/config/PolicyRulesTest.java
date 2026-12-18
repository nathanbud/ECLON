package ph.coop.core.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** The policy values: what is stored, what is refused, and what applies without the server (the starting values). */
class PolicyRulesTest {

    private static Policies.Def def(String key) {
        return Policies.def(key);
    }

    @Test
    void typedValuesAreStoredInOneForm() {
        assertEquals("25.00", PolicyRules.clean(def(Policies.TD_CERTIFICATE_FEE), " 25 "));
        assertEquals("2,4", PolicyRules.clean(def(Policies.TD_LOCK_IN_TYPES), "2; 4 2"));
        assertEquals("true", PolicyRules.clean(def(Policies.PROFILE_EDITS), "On"));
        assertEquals(List.of(2, 4), PolicyRules.codes("2, 4,2"));
    }

    @Test
    void valuesOutsideTheLimitsAreRefused() {
        assertNull(PolicyRules.problem(def(Policies.MAX_FAILED_SIGN_INS), "10"));
        assertTrue(PolicyRules.problem(def(Policies.MAX_FAILED_SIGN_INS), "2").contains("at least 3"));
        assertTrue(PolicyRules.problem(def(Policies.MAX_FAILED_SIGN_INS), "4.5").contains("whole number"));
        assertTrue(PolicyRules.problem(def(Policies.TD_CERTIFICATE_FEE), "1.005").contains("2 decimal"));
        assertTrue(PolicyRules.problem(def(Policies.TD_CERTIFICATE_FEE), "abc").contains("number"));
        assertTrue(PolicyRules.problem(def(Policies.PROFILE_EDITS), "maybe").contains("on or off"));
        assertTrue(PolicyRules.problem(def(Policies.DIVIDEND_FUND), "").contains("Choose"));
    }

    @Test
    void everyPolicyIsWellFormed() {
        Set<String> keys = new HashSet<>();
        for (Policies.Def d : Policies.ALL) {
            assertTrue(keys.add(d.key()), "listed once: " + d.key());
            assertFalse(d.label().isBlank(), d.key());
            assertFalse(d.help() == null || d.help().isBlank(), "explained: " + d.key());
            // an account or a type is never assumed: each cooperative chooses its own
            if (Policies.isChoice(d)) assertNull(d.start(), "no starting account or type: " + d.key());
            else if (Policies.ASSIGNED.contains(d.key())) assertNull(d.start(), "a value an outside body assigns is never assumed: " + d.key());
            else assertNull(PolicyRules.problem(d, d.start()), "the starting value fits: " + d.key());
            // what moves money waits for a second administrator
            if (Policies.isChoice(d)) assertTrue(d.approval(), "approval: " + d.key());
        }
    }

    @Test
    void theCicProviderCodeIsKeptAsTheCicGaveIt() {
        Policies.Def d = def(Policies.CIC_PROVIDER_CODE);
        assertEquals("CO008840", PolicyRules.clean(d, " co008840 "));
        assertNull(PolicyRules.problem(d, "CO008840"));
        assertTrue(PolicyRules.problem(d, "CO-0088").contains("capital letters and digits"));
        assertTrue(PolicyRules.problem(d, "").contains("Enter"));
    }

    @Test
    void withoutTheServerTheStartingValuesApply() {
        assertEquals(10, Policies.numberNow(Policies.MAX_FAILED_SIGN_INS));
        assertEquals("25.00", Policies.decimalNow(Policies.TD_CERTIFICATE_FEE).toPlainString());
        assertFalse(Policies.onNow(Policies.PROFILE_EDITS));
    }

    @Test
    void yearlyInsurancePolicies() {
        assertEquals("3,7", PolicyRules.clean(def(Policies.LOAN_YEARLY_INSURANCE_TYPES), "3; 7 3"));
        assertTrue(PolicyRules.problem(def(Policies.LOAN_YEARLY_INSURANCE_TYPES), "").contains("Choose"));
        assertTrue(PolicyRules.problem(def(Policies.LOAN_YEARLY_INSURANCE_TYPES), "x").contains("loan type"));
        assertEquals(12, Policies.typeClass(def(Policies.LOAN_YEARLY_INSURANCE_TYPES)));
        assertEquals(null, PolicyRules.problem(def(Policies.LOAN_YEARLY_INSURANCE_RATE), "0.90"));
        // without the server nothing is chosen, so no loan type collects insurance
        assertEquals(0, Policies.yearlyInsuranceNow(3).signum());
    }
}

package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import ph.coop.core.frontoffice.TellerLimits.Tier;

class TellerLimitRulesTest {

    private static BigDecimal m(String v) { return new BigDecimal(v); }

    @Test
    void ownLimitIsTheSmallerOfTheFieldsThatAreSet() {
        assertEquals(m("5000"), TellerLimitRules.own(m("5000"), m("8000")));
        assertEquals(m("8000"), TellerLimitRules.own(BigDecimal.ZERO, m("8000")), "an empty field no longer pulls the limit down to zero");
        assertEquals(m("5000"), TellerLimitRules.own(m("5000"), null));
        assertNull(TellerLimitRules.own(BigDecimal.ZERO, null), "neither set: the kind's default applies");
    }

    @Test
    void anEmptyApprovalLimitHasNoCeilingAndZeroAllowsNothing() {
        assertTrue(TellerLimitRules.mayAllow(null, m("9999999")));
        assertTrue(TellerLimitRules.mayAllow(m("100000"), m("100000")));
        assertFalse(TellerLimitRules.mayAllow(m("100000"), m("100000.01")));
        assertFalse(TellerLimitRules.mayAllow(BigDecimal.ZERO, m("1")));
    }

    @Test
    void aNamedSupervisorMustBeAnotherSupervisorOfTheBranchWhoMayAllowTheAmount() {
        assertNull(TellerLimitRules.cannotAllow("ana", Tier.HEAD_CASHIER, true, false, m("100000"), m("50000")));
        assertTrue(TellerLimitRules.cannotAllow("x", null, false, false, null, m("1")).contains("no user x"));
        assertTrue(TellerLimitRules.cannotAllow("me", Tier.MANAGER, true, true, null, m("1")).contains("your own"));
        assertTrue(TellerLimitRules.cannotAllow("bo", Tier.TELLER, true, false, BigDecimal.ZERO, m("1")).contains("not a supervisor"));
        assertTrue(TellerLimitRules.cannotAllow("cy", Tier.MANAGER, false, false, null, m("1")).contains("another branch"));
        assertTrue(TellerLimitRules.cannotAllow("ana", Tier.HEAD_CASHIER, true, false, m("100000"), m("150000")).contains("Name a manager"));
    }

    @Test
    void managersAndAdministratorsOutrankHeadCashiers() {
        assertEquals(Tier.MANAGER, TellerLimits.tier(false, List.of(new SimpleGrantedAuthority("ROLE_MANAGER"))));
        assertEquals(Tier.MANAGER, TellerLimits.tier(true, List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))));
        assertEquals(Tier.HEAD_CASHIER, TellerLimits.tier(true, List.of(new SimpleGrantedAuthority("ROLE_USER"))));
        assertEquals(Tier.TELLER, TellerLimits.tier(false, List.of(new SimpleGrantedAuthority("ROLE_USER"))));
    }

    @Test
    void aPolicyNeedsPayOutLimitsAboveZeroAndAReason() {
        assertTrue(TellerLimitRules.policyProblems(m("20000"), m("100000"), m("500000"), m("100000"), null, "set by the board").isEmpty());
        assertEquals(1, TellerLimitRules.policyProblems(BigDecimal.ZERO, m("1"), m("1"), null, null, "why").size());
        assertTrue(TellerLimitRules.policyProblems(m("1"), m("1"), m("1"), m("200000"), m("100000"), "why").get(0).contains("less than a head cashier"));
        assertTrue(TellerLimitRules.policyProblems(m("1"), m("1"), m("1"), null, null, " ").get(0).contains("reason"));
    }
}

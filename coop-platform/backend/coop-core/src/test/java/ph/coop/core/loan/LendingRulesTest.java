package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import ph.coop.core.loan.LendingRules.CollateralKind;

class LendingRulesTest {

    private static BigDecimal d(String v) { return new BigDecimal(v); }

    @Test void collateralKindsComeFromTheOldOneLetterCodes() {
        assertEquals(CollateralKind.REAL_ESTATE, CollateralKind.of("R"));
        assertEquals(CollateralKind.REAL_ESTATE, CollateralKind.of("p"));
        assertEquals(CollateralKind.CHATTEL, CollateralKind.of("V"));
        assertEquals(CollateralKind.CHATTEL, CollateralKind.of("E"));
        assertEquals(CollateralKind.DEPOSIT, CollateralKind.of("S"));
        assertEquals(CollateralKind.OTHER, CollateralKind.of(""));
        assertEquals(CollateralKind.OTHER, CollateralKind.of(null));
        for (CollateralKind k : CollateralKind.values()) assertEquals(k, CollateralKind.of(k.code()));
    }

    @Test void aLoanStaysWithinTheShareOfTheCollateralsValue() {
        assertNull(LendingRules.collateralValue(CollateralKind.REAL_ESTATE, d("100000"), d("80000"), d("80"), d("50")));
        assertTrue(LendingRules.collateralValue(CollateralKind.REAL_ESTATE, d("100000"), d("80000.01"), d("80"), d("50")).contains("at most 80,000.00"));
        assertTrue(LendingRules.collateralValue(CollateralKind.CHATTEL, d("100000"), d("60000"), d("80"), d("50")).contains("50%"));
        assertNull(LendingRules.collateralValue(CollateralKind.DEPOSIT, d("100"), d("60000"), d("80"), d("50")), "a hold-out is limited by the deposit itself");
        assertNull(LendingRules.collateralValue(CollateralKind.CHATTEL, d("100000"), d("60000"), d("80"), d("0")), "0 switches the limit off");
    }

    @Test void theTermLimitAppliesToLoansWithoutCollateral() {
        assertNull(LendingRules.term(60, 60, false));
        assertTrue(LendingRules.term(61, 60, false).contains("longer than 60 months"));
        assertNull(LendingRules.term(120, 60, true));
        assertNull(LendingRules.term(120, 0, false));
    }

    @Test void coMakersTheTypeAsksForAndOneForAnUnsecuredLoan() {
        assertNull(LendingRules.coMakers(1, 0, 1, false));
        assertTrue(LendingRules.coMakers(0, 0, 1, false).contains("because it has no collateral"));
        assertNull(LendingRules.coMakers(0, 0, 1, true));
        assertTrue(LendingRules.coMakers(1, 2, 1, true).contains("at least 2 co-makers (the loan type's minimum)"));
    }

    @Test void theSpouseIsRecognisedByName() {
        assertTrue(LendingRules.sameName("Ma. Clara", "De la Cruz", "ma clara", "DELA CRUZ"), "spaces do not matter");
        assertFalse(LendingRules.sameName("Ma. Clara", "Dela Cruz", "Maria", "Dela Cruz"));
        assertTrue(LendingRules.sameName("Ma. Clara", "Dela Cruz", "MA CLARA", "dela-cruz"));
        assertFalse(LendingRules.sameName("", "", "", ""), "no spouse recorded");
    }

    @Test void directorsOfficersAndCommitteeMembers() {
        assertTrue(LendingRules.directorOrOfficer("Directors"));
        assertTrue(LendingRules.directorOrOfficer("Officers"));
        assertTrue(LendingRules.directorOrOfficer("Credit Committee"));
        assertFalse(LendingRules.directorOrOfficer("Staff"));
        assertFalse(LendingRules.directorOrOfficer("Related Interests"));
        assertFalse(LendingRules.directorOrOfficer(null));
    }

    @Test void theRateCeiling() {
        assertNull(LendingRules.rate(d("3.00"), d("3")));
        assertTrue(LendingRules.rate(d("3.01"), d("3")).contains("3.01% a month"));
        assertNull(LendingRules.rate(null, d("3")));
        assertNull(LendingRules.typeRate(d("36"), d("3")));
        assertTrue(LendingRules.typeRate(d("36.5"), d("3")).contains("above 36% a year"));
    }

    @Test void oneMemberMayOweAtMostAShareOfNetWorth() {
        // net worth 1,000,000 at 10%: at most 100,000 owed
        assertNull(LendingRules.singleBorrower(d("50000"), d("0"), d("50000"), d("1000000"), d("10")));
        assertTrue(LendingRules.singleBorrower(d("50000"), d("0"), d("50000.01"), d("1000000"), d("10")).contains("at most 100,000.00"));
        assertNull(LendingRules.singleBorrower(d("50000"), d("20000"), d("70000"), d("1000000"), d("10")), "what this loan pays off is not owed after");
        assertNull(LendingRules.singleBorrower(d("50000"), d("0"), d("999999"), d("0"), d("10")), "no books yet: nothing to measure against");
    }

    @Test void renewalAfterHalfIsPaid() {
        assertNull(LendingRules.renewal(d("100000"), d("50000"), d("50")));
        assertTrue(LendingRules.renewal(d("100000"), d("50000.01"), d("50")).contains("49.99% paid"));
    }

    @Test void restructuredOnceAndOnlyWithItsInterestPaid() {
        assertTrue(LendingRules.restructure(true, d("0"), d("0")).contains("only once"));
        assertNull(LendingRules.restructure(false, d("1200"), d("1200")));
        assertTrue(LendingRules.restructure(false, d("1200"), d("1000")).contains("interest due (1,200.00)"));
    }
}

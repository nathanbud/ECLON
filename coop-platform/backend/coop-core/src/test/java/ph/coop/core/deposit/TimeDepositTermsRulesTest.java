package ph.coop.core.deposit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/** What a time deposit term must be before it is kept. */
class TimeDepositTermsRulesTest {

    private static BigDecimal d(String s) { return new BigDecimal(s); }

    @Test void aSensibleTermIsKept() {
        assertTrue(TimeDepositTerms.problems(365, d("4"), d("3.5"), d("4.5"), d("20")).isEmpty());
        assertTrue(TimeDepositTerms.problems(1095, d("6"), d("6"), d("6"), d("20")).isEmpty()); // one fixed rate
    }

    @Test void theStandardRateSitsBetweenTheLowestAndHighest() {
        assertEquals(1, TimeDepositTerms.problems(365, d("5"), d("3.5"), d("4.5"), d("20")).size());
    }

    @Test void aTermAndItsRatesHaveLimits() {
        assertEquals(1, TimeDepositTerms.problems(0, d("4"), d("4"), d("4"), d("20")).size());
        assertEquals(1, TimeDepositTerms.problems(3661, d("4"), d("4"), d("4"), d("20")).size());
        assertEquals(1, TimeDepositTerms.problems(365, d("0"), d("0"), d("0"), d("20")).size());
        assertEquals(1, TimeDepositTerms.problems(365, d("4"), d("4"), d("25"), d("20")).size()); // above the cooperative's limit
        assertEquals(1, TimeDepositTerms.problems(365, null, d("4"), d("4"), d("20")).size());
    }
}

package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;

/** Who may post a cash shortage or overage, against which account, and which accounts may hold them. */
class CashDifferenceRulesTest {

    private static final BigDecimal SHORT = new BigDecimal("-50.00"), OVER = new BigDecimal("20.00");

    @Test
    void aShortageGoesToTheShortageAccountAndAnOverageToTheOverageAccount() {
        assertEquals("1301", CashDifferenceRules.accountFor(SHORT, "1301", "2401"));
        assertEquals("2401", CashDifferenceRules.accountFor(OVER, "1301", "2401"));
        assertNull(CashDifferenceRules.accountFor(OVER, "1301", " "));
        assertFalse(CashDifferenceRules.isDifference(new BigDecimal("0.004")));
        assertTrue(CashDifferenceRules.isDifference(new BigDecimal("-0.01")));
    }

    @Test
    void onlyAnotherHeadCashierPostsTheLatestCountOnce() {
        assertNull(CashDifferenceRules.postProblem(SHORT, true, false, true, 7, 3, "1301"));
        assertTrue(CashDifferenceRules.postProblem(SHORT, true, false, false, 7, 3, "1301").contains("Only a head cashier"));
        assertTrue(CashDifferenceRules.postProblem(SHORT, true, false, true, 3, 3, "1301").contains("another head cashier"));
        assertTrue(CashDifferenceRules.postProblem(SHORT, false, false, true, 7, 3, "1301").contains("counted again"));
        assertTrue(CashDifferenceRules.postProblem(SHORT, true, true, true, 7, 3, "1301").contains("already posted"));
        assertTrue(CashDifferenceRules.postProblem(BigDecimal.ZERO, true, false, true, 7, 3, "1301").contains("agrees with the books"));
        assertTrue(CashDifferenceRules.postProblem(OVER, true, false, true, 7, 3, null).contains("No overage account"));
    }

    @Test
    void theAccountMustTakePostingsAndNotBeADrawersCash() {
        assertNull(CashDifferenceRules.accountProblem("shortage", "1301", true, "D", false, java.util.Set.of("10001", "10002", "10003")));
        assertTrue(CashDifferenceRules.accountProblem("shortage", "1301", false, null, false, java.util.Set.of("10001", "10002", "10003")).contains("not in the chart"));
        assertTrue(CashDifferenceRules.accountProblem("shortage", "13", true, "S", false, java.util.Set.of("10001", "10002", "10003")).contains("summary account"));
        assertTrue(CashDifferenceRules.accountProblem("overage", "2401", true, "D", true, java.util.Set.of("10001", "10002", "10003")).contains("switched off"));
        assertTrue(CashDifferenceRules.accountProblem("overage", "10003", true, "D", false, java.util.Set.of("10001", "10002", "10003")).contains("keep their cash"));
        assertTrue(CashDifferenceRules.accountProblem("overage", "", false, null, false, java.util.Set.of("10001", "10002", "10003")).contains("Choose the overage account"));
    }

    @Test
    void theExplanationNamesTheKindTheDrawerAndTheDay() {
        assertEquals("CASH SHORTAGE TELLER 3 2026-11-30", CashDifferenceRules.explanation(SHORT, new HandoverRules.Drawer(HandoverRules.TELLER, 3), LocalDate.of(2026, 11, 30)));
        assertEquals("CASH OVERAGE CASHIER 1 2026-11-30", CashDifferenceRules.explanation(OVER, new HandoverRules.Drawer(HandoverRules.CASHIER, 1), LocalDate.of(2026, 11, 30)));
    }
}

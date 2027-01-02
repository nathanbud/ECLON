package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import ph.coop.core.frontoffice.ReceivableRules.Charge;
import ph.coop.core.frontoffice.ReceivableRules.Movement;

class ReceivableRulesTest {

    private static final LocalDate JAN4 = LocalDate.of(2027, 1, 4), JAN8 = LocalDate.of(2027, 1, 8);

    private static Movement m(LocalDate d, String a) {
        return new Movement(d, new BigDecimal(a));
    }

    private static Charge c(Integer client, String a) {
        return new Charge(client, new BigDecimal(a), null);
    }

    @Test
    void paymentsGoToTheOldestChargesFirst() {
        assertEquals(JAN4, ReceivableRules.oldestUnpaid(List.of(m(JAN4, "100"), m(JAN8, "50"), m(JAN8, "-99.99"))));
        assertEquals(JAN8, ReceivableRules.oldestUnpaid(List.of(m(JAN4, "100"), m(JAN8, "50"), m(JAN8, "-100"))));
        assertNull(ReceivableRules.oldestUnpaid(List.of(m(JAN4, "100"), m(JAN8, "-100"))));
        assertNull(ReceivableRules.oldestUnpaid(List.of()));
    }

    @Test
    void aPaymentIsAtMostWhatIsOwed() {
        BigDecimal owed = new BigDecimal("850.00");
        assertNull(ReceivableRules.paymentProblem(owed, owed, 11));
        assertTrue(ReceivableRules.paymentProblem(new BigDecimal("850.01"), owed, 11).contains("owes 850.00"));
        assertTrue(ReceivableRules.paymentProblem(BigDecimal.ONE, BigDecimal.ZERO, 11).contains("owes nothing"));
        assertTrue(ReceivableRules.paymentProblem(new BigDecimal("1.005"), owed, 11).contains("2 decimal"));
        assertTrue(ReceivableRules.paymentProblem(BigDecimal.ZERO, owed, 11).contains("above zero"));
        assertTrue(ReceivableRules.paymentProblem(BigDecimal.ONE, owed, 17).contains("closed"));
    }

    @Test
    void aSheetNamesEachMemberOnceWithAnAmount() {
        assertEquals(List.of(), ReceivableRules.sheetProblems(List.of(c(1, "50"), c(2, "35.50")), "Canteen, 4 to 8 January", JAN8, JAN8));
        List<String> p = ReceivableRules.sheetProblems(List.of(c(1, "50"), c(1, "0"), c(null, "5"), c(3, "1.234")), " ", JAN8.plusDays(1), JAN8);
        assertEquals(6, p.size(), p::toString);
        assertTrue(p.get(2).startsWith("Line 2: member 1 is already"));
        assertEquals(1, ReceivableRules.sheetProblems(List.of(), "Canteen", JAN8, JAN8).size());
    }
}

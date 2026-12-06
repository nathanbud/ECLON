package ph.coop.core.accounting;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import ph.coop.core.accounting.GlSlAdjustmentRules.Category;
import ph.coop.core.accounting.GlSlAdjustmentRules.Figure;
import ph.coop.core.accounting.GlSlAdjustmentRules.Line;

class GlSlAdjustmentRulesTest {

    // 2010101 is the savings control account; 30101 is not a control account
    private static final java.util.function.Predicate<String> CONTROL = "2010101"::equals;
    private static final String WHY = "Journal 2336 of 2024 posted the savings side twice";

    private static Line ledger(String account, String amount) {
        return new Line(false, null, null, null, null, account, new BigDecimal(amount));
    }

    private static Line member(String amount) {
        return new Line(true, 33189, 22, 1, 45805, null, new BigDecimal(amount));
    }

    @Test
    void aBalancedExceptionOnAControlAccountPasses() {
        assertEquals(List.of(), GlSlAdjustmentRules.problems(Category.SL_GL_DIFFERENCE, "BR 2026-14", WHY, List.of(ledger("2010101", "-500"), ledger("30101", "500")), CONTROL));
    }

    @Test
    void itNeedsItsCategoryAuthorityAndReason() {
        List<String> p = GlSlAdjustmentRules.problems(null, "", "too short", List.of(ledger("2010101", "-5"), ledger("30101", "5")), CONTROL);
        assertEquals(3, p.size(), p.toString());
        assertTrue(p.get(1).contains("authority"));
    }

    @Test
    void itMustBalance() {
        List<String> p = GlSlAdjustmentRules.problems(Category.OTHER, "BR 1", WHY, List.of(ledger("2010101", "-5"), ledger("30101", "4")), CONTROL);
        assertTrue(p.stream().anyMatch((x) -> x.contains("differ by 1")), p.toString());
    }

    @Test
    void withoutALedgerLineOnAControlAccountItIsNotAnException() {
        List<String> p = GlSlAdjustmentRules.problems(Category.OTHER, "BR 1", WHY, List.of(member("-5"), ledger("30101", "5")), CONTROL);
        assertTrue(p.size() == 1 && p.get(0).contains("not an exception") && p.get(0).contains("Debit/Credit Memo"), p.toString());
    }

    @Test
    void aMemberLineOnlyOnLoansSavingsTimeDepositsAndShares() {
        Line payable = new Line(true, 1, 29, 1, 1, null, new BigDecimal("5"));
        List<String> p = GlSlAdjustmentRules.problems(Category.OTHER, "BR 1", WHY, List.of(payable, ledger("2010101", "-5")), CONTROL);
        assertTrue(p.stream().anyMatch((x) -> x.contains("only loans, savings, time deposits and share capital")), p.toString());
    }

    @Test
    void onlyLedgerLinesOnAGroupMoveItsDifference() {
        Map<String, BigDecimal> moves = GlSlAdjustmentRules.ledgerMoves(List.of(member("-500"), ledger("2010101", "500"), ledger("30101", "-500")), Map.of("2010101", "A2010101"));
        assertEquals(Map.of("A2010101", new BigDecimal("500")), moves);
    }

    @Test
    void itMayNarrowADifferenceButNeverWidenIt() {
        Figure narrows = new Figure("g", "Savings: SD - Regular", new BigDecimal("-1000.00"), new BigDecimal("-500.00"));
        Figure widens = new Figure("g", "Savings: SD - Regular", new BigDecimal("-1000.00"), new BigDecimal("-1500.00"));
        Figure overshoots = new Figure("g", "Loans: Salary", new BigDecimal("200.00"), new BigDecimal("-300.00"));
        assertNull(GlSlAdjustmentRules.reconciliationProblem(List.of(narrows)));
        String p = GlSlAdjustmentRules.reconciliationProblem(List.of(narrows, widens, overshoots));
        assertTrue(p.contains("Savings: SD - Regular from 1000.00 to 1500.00") && p.contains("Loans: Salary from 200.00 to 300.00") && p.contains("not accepted"), p);
    }

    @Test
    void threeDifferentPeople() {
        assertTrue(GlSlAdjustmentRules.separation("ana", "ANA", null).contains("approves"));
        assertTrue(GlSlAdjustmentRules.separation("ana", "ben", "ben").contains("approved it"));
        assertNull(GlSlAdjustmentRules.separation("ana", "ben", "cy"));
    }
}

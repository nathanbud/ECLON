package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Facts;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Kind;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Line;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Loan;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Part;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Request;

class LoanAdjustmentRulesTest {

    private static final Loan A = new Loan(10, 48, 5), B = new Loan(11, 49, 6);
    private static final String WHY = "Receipt 123 split wrongly";

    private static Facts facts(int status, String outstanding, String interest, String penalty) {
        return new Facts(status, new BigDecimal("10000"), new BigDecimal(outstanding), new BigDecimal(interest), new BigDecimal(penalty));
    }

    private static BigDecimal n(String s) { return new BigDecimal(s); }

    @Test
    void eachKindBuildsBalancedLines() {
        Map<String, Facts> f = Map.of(A.key(), facts(11, "5000", "300", "50"), B.key(), facts(12, "2000", "0", "0"));
        List<Line> realloc = LoanAdjustmentRules.lines(new Request(Kind.REALLOCATE, A, Part.INTEREST, Part.PRINCIPAL, null, null, n("100"), null, WHY), f, null);
        assertEquals(List.of(new Line(A, 23, 99, null, n("100")), new Line(A, 11, 11, null, n("-100"))), realloc);
        List<Line> move = LoanAdjustmentRules.lines(new Request(Kind.MOVE_PAYMENT, A, Part.PRINCIPAL, Part.PRINCIPAL, B, null, n("200"), null, WHY), f, null);
        assertEquals(new Line(B, 11, 12, null, n("-200")), move.get(1), "the right loan's principal is credited at its own status");
        List<Line> reclass = LoanAdjustmentRules.lines(new Request(Kind.RECLASSIFY, A, null, null, null, 12, null, null, WHY), f, null);
        assertEquals(List.of(new Line(A, 11, 12, null, n("5000")), new Line(A, 11, 11, null, n("-5000"))), reclass);
        List<Line> off = LoanAdjustmentRules.lines(new Request(Kind.WRITE_OFF, B, null, null, null, null, n("2000"), "BR 12", WHY), f, "1012901");
        assertEquals(new Line(null, 0, 0, "1012901", n("2000")), off.get(0));
        for (List<Line> l : List.of(realloc, move, reclass, off)) assertTrue(LoanAdjustmentRules.balanced(l));
    }

    @Test
    void refusesWhatCannotBe() {
        Map<String, Facts> f = Map.of(A.key(), facts(11, "5000", "300", "50"));
        assertTrue(LoanAdjustmentRules.requestProblems(new Request(Kind.REALLOCATE, A, Part.INTEREST, Part.INTEREST, null, null, n("1"), null, WHY)).get(0).contains("different part"));
        assertTrue(LoanAdjustmentRules.requestProblems(new Request(Kind.WRITE_OFF, A, null, null, null, null, n("1"), null, WHY)).get(0).contains("board"));
        assertTrue(LoanAdjustmentRules.requestProblems(new Request(Kind.REALLOCATE, A, Part.INTEREST, Part.PRINCIPAL, null, null, n("1"), null, "short")).get(0).contains("10 characters"));
        assertTrue(LoanAdjustmentRules.loanProblems(new Request(Kind.WRITE_OFF, A, null, null, null, null, n("1"), "BR", WHY), f).get(0).contains("past-due"));
        assertTrue(LoanAdjustmentRules.loanProblems(new Request(Kind.RECLASSIFY, A, null, null, null, 11, null, null, WHY), f).get(0).contains("already current"));
        // a DOSRI loan is never written off (CDA MC 2024-07), even past due
        Map<String, Facts> dosri = Map.of(A.key(), new Facts(14, new BigDecimal("10000"), new BigDecimal("5000"), BigDecimal.ZERO, BigDecimal.ZERO, "Officers"));
        assertTrue(LoanAdjustmentRules.loanProblems(new Request(Kind.WRITE_OFF, A, null, null, null, null, n("1"), "BR", WHY), dosri).stream().anyMatch((p) -> p.contains("may never be written off")));
        // more penalty undone than was paid; principal paid beyond what is owed
        assertTrue(LoanAdjustmentRules.effectProblems(List.of(new Line(A, 41, 99, null, n("60")), new Line(A, 11, 11, null, n("-60"))), f).get(0).contains("penalty paid"));
        assertTrue(LoanAdjustmentRules.effectProblems(List.of(new Line(A, 23, 99, null, n("1")), new Line(A, 11, 11, null, n("-5001"))), f).get(0).contains("below zero"));
    }

    @Test
    void threeDifferentPeople() {
        assertNotNull(LoanAdjustmentRules.separation("ana", "ANA", null));
        assertNotNull(LoanAdjustmentRules.separation("ana", "ben", "ben"));
        assertNull(LoanAdjustmentRules.separation("ana", "ben", "cy"));
    }

    @org.junit.jupiter.api.Test
    void endDayMovesOnlyBetweenCurrentAndPastDueByThePolicy() {
        java.math.BigDecimal none = java.math.BigDecimal.ZERO, some = new java.math.BigDecimal("100.00");
        // current, overdue longer than the days: past due; at the days or less, or with the switch off: stays
        org.junit.jupiter.api.Assertions.assertEquals(12, LoanAdjustmentRules.automaticStatus(11, 31, some, true, 30, false));
        org.junit.jupiter.api.Assertions.assertNull(LoanAdjustmentRules.automaticStatus(11, 30, some, true, 30, false));
        org.junit.jupiter.api.Assertions.assertNull(LoanAdjustmentRules.automaticStatus(11, 90, some, false, 30, true));
        // past due, caught up: current only with its switch on, and only with nothing overdue at all
        org.junit.jupiter.api.Assertions.assertEquals(11, LoanAdjustmentRules.automaticStatus(12, 0, none, false, 30, true));
        org.junit.jupiter.api.Assertions.assertNull(LoanAdjustmentRules.automaticStatus(12, 0, none, true, 30, false));
        org.junit.jupiter.api.Assertions.assertNull(LoanAdjustmentRules.automaticStatus(12, 5, some, true, 30, true));
        org.junit.jupiter.api.Assertions.assertNull(LoanAdjustmentRules.automaticStatus(12, 0, some, true, 30, true));
        // in litigation and restructured are never moved by End Day
        for (int status : new int[] {13, 14}) {
            org.junit.jupiter.api.Assertions.assertNull(LoanAdjustmentRules.automaticStatus(status, 400, some, true, 30, true));
            org.junit.jupiter.api.Assertions.assertNull(LoanAdjustmentRules.automaticStatus(status, 0, none, true, 30, true));
        }
    }
}

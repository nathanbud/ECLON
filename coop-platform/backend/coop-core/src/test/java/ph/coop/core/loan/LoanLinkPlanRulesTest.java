package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import ph.coop.core.loan.LoanLinkPlanRules.Use;

class LoanLinkPlanRulesTest {

    @Test
    void anAccountMostTypesShareIsSharedAndOneEachIsNot() {
        var fee = List.of(new Use("41501", "Service fees", "415", "SALARY LOAN"), new Use("41501", "Service fees", "415", "EMERGENCY LOAN"), new Use("41502", "Other fees", "415", "CAR LOAN"));
        assertEquals("41501", LoanLinkPlanRules.sharedAccount(fee));
        var interest = List.of(new Use("41137", "Interest income - salary loan", "411", "SALARY LOAN"), new Use("41127", "Interest income - emergency loan", "411", "EMERGENCY LOAN"));
        assertNull(LoanLinkPlanRules.sharedAccount(interest), "each type has its own interest income");
        assertEquals("411", LoanLinkPlanRules.usualHeading(interest));
        assertNull(LoanLinkPlanRules.sharedAccount(List.of(new Use("41501", "Service fees", "415", "SALARY LOAN"))), "one type alone shows no sharing");
    }

    @Test
    void aNewAccountIsNamedTheWayItsNeighboursAre() {
        var principal = List.of(new Use("10110129", "Salary loan - current", "101101", "SALARY LOAN"), new Use("10110127", "Emergency loan - current", "101101", "EMERGENCY LOAN"),
            new Use("10110136", "Emergency loan lumpsum - current", "101101", "Industrial- Lumpsum"));
        assertEquals("Housing loan - current", LoanLinkPlanRules.accountName(principal, "{type} - current", "HOUSING LOAN"));
        var interest = List.of(new Use("41137", "Interest income - salary loan", "411", "SALARY LOAN"));
        assertEquals("Interest income - housing loan", LoanLinkPlanRules.accountName(interest, "Interest income - {type}", "HOUSING  LOAN"));
        var another = List.of(new Use("41436", "Penalty on Salary Loan", "414", "Salary Loan"));
        assertEquals("Penalty on housing loan", LoanLinkPlanRules.accountName(another, "Fines - {type}", "Housing Loan"), "a cooperative's own wording is kept");
        assertEquals("Fines - housing loan", LoanLinkPlanRules.accountName(List.of(), "Fines - {type}", "HOUSING LOAN"), "no neighbour: the plain pattern");
        assertTrue(LoanLinkPlanRules.accountName(List.of(), "{type} - in litigation", "X".repeat(80)).length() <= 50, "within the chart's 50 characters");
    }

    @Test
    void theNextNumberFollowsTheHeadingsOwnSteps() {
        var kids = List.of("10110127", "10110129", "10110154");
        assertEquals("10110155", LoanLinkPlanRules.nextCode("101101", kids, Set.of("10110127", "10110129", "10110154")));
        assertEquals("10110156", LoanLinkPlanRules.nextCode("101101", kids, Set.of("10110127", "10110129", "10110154", "10110155")), "a number in use elsewhere is skipped");
        assertEquals("41101", LoanLinkPlanRules.nextCode("411", List.of(), Set.of()), "an empty heading starts at 01");
        assertEquals("101101100", LoanLinkPlanRules.nextCode("101101", List.of("10110199"), Set.of("10110199")), "past 99 it carries on with one digit more");
    }

    @Test
    void principalOfOneStatusMayNotPostUnderAnotherStatussHeading() {
        Map<Integer, String> headings = Map.of(11, "101101", 12, "101102", 13, "101104", 14, "101103");
        Map<String, String> names = Map.of("101103", "LOANS - RESTRUCTURED", "101104", "LOANS - IN LITIGATION");
        String why = LoanLinkPlanRules.wrongHeading(13, "10110338", "101103", headings, names);
        assertTrue(why.contains("under 101103 LOANS - RESTRUCTURED, where this cooperative keeps principal restructured"), why);
        assertTrue(why.contains("Principal in litigation goes under 101104 LOANS - IN LITIGATION"), why);
        assertNull(LoanLinkPlanRules.wrongHeading(13, "10110438", "101104", headings, names));
        assertNull(LoanLinkPlanRules.wrongHeading(13, "19990001", "1999", headings, names), "a heading no status uses is not refused");
        assertNull(LoanLinkPlanRules.wrongHeading(13, "10110338", "101103", Map.of(), names), "nothing to learn from: no guard");
    }
}

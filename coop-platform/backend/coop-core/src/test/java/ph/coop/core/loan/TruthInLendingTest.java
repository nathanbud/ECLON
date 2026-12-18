package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import ph.coop.core.loan.TruthInLending.Deduction;
import ph.coop.core.loan.TruthInLending.Kind;
import ph.coop.core.loan.TruthInLending.Payment;

class TruthInLendingTest {

    private static final LocalDate RELEASE = LocalDate.of(2026, 1, 15);
    private static final int TYPE = 49, REF = 510, VP = 1;

    private static List<Payment> schedule(String amount, int months, String rate) {
        return LoanSchedule.diminishing(new BigDecimal(amount), months, LoanSchedule.MONTHLY, new BigDecimal(rate), RELEASE).stream()
            .map((r) -> new Payment(r.dueDate(), r.principalDue(), r.interestDue())).toList();
    }

    private static Deduction d(String what, Integer slc, Integer slt, Integer ref, Integer event, String account, String amount) {
        return new Deduction(what, slc, slt, ref, event, account, new BigDecimal(amount));
    }

    @Test void chargesAreWhatTheCreditCostsAndNotWhatStaysTheMembersOrPaysOldDebts() {
        assertEquals(Kind.FINANCE_CHARGE, TruthInLending.kind(d("Service fee", 12, TYPE, REF, 31, null, "1"), TYPE, REF, VP));
        assertEquals(Kind.FINANCE_CHARGE, TruthInLending.kind(d("Advance interest", 12, TYPE, REF, 22, null, "1"), TYPE, REF, VP));
        assertEquals(Kind.FINANCE_CHARGE, TruthInLending.kind(d("Loan insurance", null, null, null, null, "51110", "1"), TYPE, REF, VP));
        assertEquals(Kind.FINANCE_CHARGE, TruthInLending.kind(d("Health assistance fund", 29, 7, 3, 11, null, "1"), TYPE, REF, VP));
        assertEquals(Kind.FINANCE_CHARGE, TruthInLending.kind(d("Registry of deeds", 26, 2, 1, 11, null, "1"), TYPE, REF, VP));
        assertEquals(Kind.OWN_ACCOUNT, TruthInLending.kind(d("Share capital", 31, 1, 1, 11, null, "1"), TYPE, REF, VP));
        assertEquals(Kind.OWN_ACCOUNT, TruthInLending.kind(d("Savings deposit", 22, 1, 2, 11, null, "1"), TYPE, REF, VP));
        assertEquals(Kind.OWN_ACCOUNT, TruthInLending.kind(d("Vouchers payable", 29, VP, 4, 11, null, "1"), TYPE, REF, VP));
        assertEquals(Kind.PAYOFF, TruthInLending.kind(d("Salary loan : Principal", 12, 50, 77, 11, null, "1"), TYPE, REF, VP));
        assertEquals(Kind.PAYOFF, TruthInLending.kind(d("Salary loan : Interest", 12, 50, 77, 23, null, "1"), TYPE, REF, VP));
        assertEquals(Kind.PAYOFF, TruthInLending.kind(d("Accounts receivable", 13, 1, 9, 11, null, "1"), TYPE, REF, VP));
    }

    @Test void withNoChargesTheEffectiveRateIsTheContractualRate() {
        var s = TruthInLending.disclose(new BigDecimal("100000.00"), new BigDecimal("12"), RELEASE, TYPE, REF, VP, List.of(), schedule("100000.00", 12, "12"));
        assertEquals(0, s.chargesDeducted().signum());
        assertEquals(0, s.interest().compareTo(s.financeCharge()), "only interest");
        assertEquals(0, s.netProceeds().compareTo(new BigDecimal("100000.00")));
        // 1% a month on a diminishing balance; the due dates fall on calendar months, so it lands within a few hundredths
        assertTrue(s.effectiveMonthly().subtract(BigDecimal.ONE).abs().compareTo(new BigDecimal("0.05")) <= 0, "monthly " + s.effectiveMonthly());
        assertTrue(s.effectiveYearly().subtract(new BigDecimal("12")).abs().compareTo(new BigDecimal("0.6")) <= 0, "yearly " + s.effectiveYearly());
        assertEquals(12, s.payments());
    }

    @Test void feesRaiseTheEffectiveRateButShareCapitalAndPayoffsDoNot() {
        // the old statement's own example: 100,000 at 8%, deductions of 6,323.46 of which 2,000 is share capital
        List<Deduction> ded = List.of(
            d("Share capital", 31, 1, 1, 11, null, "2000.00"),
            d("Filing fee/Service fee", 12, TYPE, REF, 31, null, "1000.00"),
            d("1CISP Loan Insurance", null, null, null, null, "21500", "1000.00"),
            d("CLIMBS Loan Insurance", null, null, null, null, "21510", "1000.00"),
            d("Mutual assistance fund", 29, 8, 1, 11, null, "154.40"),
            d("OONA Insurance", null, null, null, null, "21520", "1000.00"),
            d("Hospitalization Assistance Fund", 29, 9, 1, 11, null, "169.06"));
        List<Payment> sched = schedule("100000.00", 36, "8");
        var s = TruthInLending.disclose(new BigDecimal("100000.00"), new BigDecimal("8"), RELEASE, TYPE, REF, VP, ded, sched);
        assertEquals(0, new BigDecimal("6323.46").compareTo(s.totalDeductions()));
        assertEquals(0, new BigDecimal("93676.54").compareTo(s.netProceeds()), "item 1 less item 2, as the old statement");
        assertEquals(0, new BigDecimal("2000.00").compareTo(s.ownAccounts()));
        assertEquals(0, new BigDecimal("4323.46").compareTo(s.chargesDeducted()));
        assertEquals(0, s.interest().add(new BigDecimal("4323.46")).compareTo(s.financeCharge()));
        // above the contractual 8% (the old system printed 4.12%, below it)
        assertTrue(s.effectiveYearly().compareTo(new BigDecimal("10.5")) > 0 && s.effectiveYearly().compareTo(new BigDecimal("11.5")) < 0, "yearly " + s.effectiveYearly());

        var noShare = TruthInLending.disclose(new BigDecimal("100000.00"), new BigDecimal("8"), RELEASE, TYPE, REF, VP, ded.subList(1, ded.size()), sched);
        assertEquals(0, s.effectiveYearly().compareTo(noShare.effectiveYearly()), "share capital stays the member's: no cost");
        assertEquals(0, s.financeChargePercent().compareTo(noShare.financeChargePercent()));
    }

    @Test void nothingToWorkOutWhenTheChargesTakeTheWholeLoan() {
        var s = TruthInLending.disclose(new BigDecimal("1000.00"), new BigDecimal("12"), RELEASE, TYPE, REF, VP,
            List.of(d("Service fee", 12, TYPE, REF, 31, null, "1000.00")), schedule("1000.00", 12, "12"));
        assertNull(s.effectiveMonthly());
        assertNull(s.effectiveYearly());
    }

    /** Insurance collected with the payments (calamity loan) is a finance charge and part of the total of payments and the effective rate. */
    @Test
    void insuranceWithThePaymentsIsAFinanceCharge() {
        LocalDate release = LocalDate.of(2026, 1, 15);
        List<Payment> schedule = LoanSchedule.withYearlyInsurance(LoanSchedule.annuity(new BigDecimal("30000"), 36, LoanSchedule.MONTHLY, new BigDecimal("6"), release, true), new BigDecimal("0.90"))
            .stream().map((r) -> new Payment(r.dueDate(), r.principalDue(), r.interestDue(), r.insuranceDue())).toList();
        TruthInLending.Disclosure plain = TruthInLending.disclose(new BigDecimal("30000"), new BigDecimal("6"), release, 3, 1, null, List.of(),
            schedule.stream().map((p) -> new Payment(p.due(), p.principal(), p.interest())).toList());
        TruthInLending.Disclosure d = TruthInLending.disclose(new BigDecimal("30000"), new BigDecimal("6"), release, 3, 1, null, List.of(), schedule);
        assertEquals(0, new BigDecimal("324.00").compareTo(d.insurance()));
        assertEquals(0, d.interest().add(new BigDecimal("324.00")).compareTo(d.financeCharge()));
        assertEquals(0, plain.totalOfPayments().add(new BigDecimal("324.00")).compareTo(d.totalOfPayments()));
        assertTrue(d.effectiveYearly().compareTo(plain.effectiveYearly()) > 0);
    }
}

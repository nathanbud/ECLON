package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import ph.coop.core.loan.LoanAging.Standing;
import ph.coop.core.loan.LoanRules.Due;

/** {@link LoanAging#standing}: what a loan's schedule says on a date, as the CIC file reports it. */
class LoanStandingTest {

    /** Four monthly instalments of 1,000 principal and 100 interest, from 31 January. */
    private static final List<Due> FOUR = List.of(
        new Due(LocalDate.of(2024, 1, 31), new BigDecimal("1000"), new BigDecimal("100")),
        new Due(LocalDate.of(2024, 2, 29), new BigDecimal("1000"), new BigDecimal("100")),
        new Due(LocalDate.of(2024, 3, 31), new BigDecimal("1000"), new BigDecimal("80")),
        new Due(LocalDate.of(2024, 4, 30), new BigDecimal("1000"), new BigDecimal("60")));

    @Test
    void aLoanBehindCountsWhatIsDueAndUnpaid() {
        // 1,500 paid by 15 April: the second instalment is half paid (since 29 February), the third unpaid, the fourth not yet due
        Standing s = LoanAging.standing(FOUR, new BigDecimal("1500"), LocalDate.of(2024, 4, 15));
        assertEquals(4, s.instalments());
        assertEquals(0, new BigDecimal("1100").compareTo(s.instalment()));
        assertEquals(LocalDate.of(2024, 1, 31), s.firstDue());
        assertEquals(LocalDate.of(2024, 4, 30), s.nextDue());
        assertEquals(0, new BigDecimal("1060").compareTo(s.nextAmount()));
        assertEquals(3, s.unpaid(), "the half-paid one, the late one and the one to come");
        assertEquals(2, s.overdue());
        assertEquals(0, new BigDecimal("1500").compareTo(s.pastDuePrincipal()));
        assertEquals(46, s.daysPastDue(), "from 29 February");
    }

    @Test
    void aLoanUpToDateOwesNothingPastDue() {
        Standing s = LoanAging.standing(FOUR, new BigDecimal("2000"), LocalDate.of(2024, 3, 10));
        assertEquals(2, s.unpaid());
        assertEquals(0, s.overdue());
        assertEquals(0, s.pastDuePrincipal().signum());
        assertEquals(0, s.daysPastDue());
        assertEquals(LocalDate.of(2024, 3, 31), s.nextDue());
    }

    @Test
    void aPaidOffLoanHasNothingLeft() {
        Standing s = LoanAging.standing(FOUR, new BigDecimal("4000"), LocalDate.of(2024, 5, 1));
        assertEquals(0, s.unpaid());
        assertEquals(0, s.overdue());
        assertNull(s.nextDue());
        assertNull(s.nextAmount());
    }
}

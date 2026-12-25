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

    /** The release row (nothing due), then four monthly instalments of 1,000 principal and falling interest, from 31 January. */
    private static final List<Due> FOUR = List.of(
        new Due(LocalDate.of(2023, 12, 31), BigDecimal.ZERO, BigDecimal.ZERO),
        new Due(LocalDate.of(2024, 1, 31), new BigDecimal("1000"), new BigDecimal("100")),
        new Due(LocalDate.of(2024, 2, 29), new BigDecimal("1000"), new BigDecimal("100")),
        new Due(LocalDate.of(2024, 3, 31), new BigDecimal("1000"), new BigDecimal("80")),
        new Due(LocalDate.of(2024, 4, 30), new BigDecimal("1000"), new BigDecimal("60")));

    @Test
    void aLoanBehindCountsWhatIsDueAndUnpaid() {
        // 1,500 paid by 15 April: the second instalment is half paid (since 29 February), the third unpaid, the fourth not yet due
        Standing s = LoanAging.standing(FOUR, new BigDecimal("1500"), LocalDate.of(2024, 4, 15));
        assertEquals(5, s.instalments(), "schedule rows, the release row too, as the old file counted them");
        assertEquals(0, new BigDecimal("1085").compareTo(s.instalment()), "the average of the four instalments");
        assertEquals(LocalDate.of(2024, 1, 31), s.firstDue(), "the release row is skipped");
        assertEquals(LocalDate.of(2024, 4, 30), s.nextDue());
        assertEquals(0, new BigDecimal("1000").compareTo(s.nextAmount()), "principal only, as the old file");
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

    /** 4,000 at 12 per cent a year from 31 December 2023; nothing paid unless added. */
    private static BigDecimal charges(boolean matured, String penaltyRate, LocalDate asOf, ReceivableAccrual.Entry... paid) {
        List<ReceivableAccrual.Entry> all = new java.util.ArrayList<>(List.of(new ReceivableAccrual.Entry(LocalDate.of(2023, 12, 31), 1, "1", "1", 11, new BigDecimal("4000"))));
        all.addAll(List.of(paid));
        List<LoanWorksheet.ScheduleDate> balances = List.of(new LoanWorksheet.ScheduleDate(LocalDate.of(2024, 1, 31), new BigDecimal("3000")),
            new LoanWorksheet.ScheduleDate(LocalDate.of(2024, 2, 29), new BigDecimal("2000")), new LoanWorksheet.ScheduleDate(LocalDate.of(2024, 3, 31), new BigDecimal("0")));
        return LoanAging.charges(LocalDate.of(2023, 12, 31), matured, new BigDecimal("12"), penaltyRate == null ? null : new BigDecimal(penaltyRate), all, balances, asOf);
    }

    private static void same(String want, BigDecimal got) {
        assertEquals(0, new BigDecimal(want).compareTo(got), "wanted " + want + ", got " + got);
    }

    @Test
    void unpaidInterestIsCountedToTheLastDueDateNotToTheCutOff() {
        same("0", charges(false, null, LocalDate.of(2024, 1, 30)));
        same("40.77", charges(false, null, LocalDate.of(2024, 1, 31)));
        same("40.77", charges(false, null, LocalDate.of(2024, 2, 15)));
        same("78.91", charges(false, null, LocalDate.of(2024, 2, 29)));
        same("0", charges(false, null, LocalDate.of(2024, 2, 15), new ReceivableAccrual.Entry(LocalDate.of(2024, 1, 31), 2, "2", "2", 23, new BigDecimal("-40.77"))));
        same("0", charges(false, null, LocalDate.of(2024, 2, 15), new ReceivableAccrual.Entry(LocalDate.of(2023, 12, 31), 1, "1", "1", 22, new BigDecimal("-120"))));
    }

    @Test
    void afterTheMaturityAllTheInterestIsOwedAndThePenaltyIsAdded() {
        // 40.77 + 38.14 + 40.77 to the maturity, then 30 days more: 39.45
        same("119.68", charges(false, null, LocalDate.of(2024, 4, 30)));
        same("159.13", charges(true, null, LocalDate.of(2024, 4, 30)));
        // 36 per cent a year: 1,000 late for 29 days (28.60), 2,000 for 31 (61.15), 4,000 for 30 (118.36)
        same("367.24", charges(true, "36", LocalDate.of(2024, 4, 30)));
        same("327.24", charges(true, "36", LocalDate.of(2024, 4, 30), new ReceivableAccrual.Entry(LocalDate.of(2024, 4, 30), 3, "3", "3", 42, new BigDecimal("-40"))));
    }
}

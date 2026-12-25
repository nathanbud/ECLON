package ph.coop.cic.ledger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class LoanStandingTest {

    /** 12 monthly instalments of 1,000 principal and 100 interest, the first due 2026-01-31... the last 2026-12-31 (month-ends). */
    static List<LoanStanding.Instalment> twelve() {
        List<LoanStanding.Instalment> s = new ArrayList<>();
        for (int i = 1; i <= 12; i++) s.add(new LoanStanding.Instalment(i, LocalDate.of(2026, i, 1).plusMonths(1).minusDays(1), new BigDecimal("1000.00"), new BigDecimal("100.00")));
        return s;
    }

    private static final LoanStanding.Charges NONE = new LoanStanding.Charges(BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);

    private static String charges(String principalPaid, String opening, String paid, String fees) {
        return LoanStanding.at(twelve(), new BigDecimal(principalPaid), LocalDate.of(2026, 5, 31), new LoanStanding.Charges(new BigDecimal(opening), new BigDecimal(paid), new BigDecimal(fees)))
            .unpaidCharges().toPlainString();
    }

    @Test
    void unpaidInterestAndFeesAreWhatWasChargedLessWhatWasPaidOfThem() {
        assertEquals("250.00", charges("3000", "0", "300", "50"), "April and May's interest and a fee; the 300 paid belongs to the three instalments paid");
        assertEquals("150.00", charges("3000", "0", "400", "50"), "100 more paid than those three carried");
        assertEquals("150.00", charges("3000", "3000", "100", "50"), "the three were paid before the ledger, with their interest");
        assertEquals("0.00", charges("3000", "3000", "900", "50"), "never below zero");
        assertEquals("50.00", charges("5000", "0", "500", "50"), "up to date, a fee still owed");
    }

    @Test
    void paidAheadNothingIsPastDue() {
        var f = LoanStanding.at(twelve(), new BigDecimal("5000"), LocalDate.of(2026, 3, 31), NONE);
        assertEquals(new BigDecimal("0.00"), f.unpaidCharges(), "ahead: the interest left out of the payments is not a debt");
        assertEquals(12, f.instalments());
        assertEquals(new BigDecimal("1100.00"), f.instalment());
        assertEquals(7, f.unpaid());
        assertEquals(0, f.overdue());
        assertEquals(new BigDecimal("0.00"), f.pastDue());
        assertEquals(0, f.daysPastDue());
        assertEquals(LocalDate.of(2026, 4, 30), f.nextDue(), "the first due date after the cut-off");
        assertEquals(new BigDecimal("1100.00"), f.nextAmount());
    }

    @Test
    void behindTheOldestUnpaidInstalmentSetsTheDays() {
        // five due by May 31, three paid in full and part of the fourth
        var f = LoanStanding.at(twelve(), new BigDecimal("3500"), LocalDate.of(2026, 5, 31), NONE);
        assertEquals(new BigDecimal("200.00"), f.unpaidCharges(), "the interest of April and May");
        assertEquals(9, f.unpaid());
        assertEquals(2, f.overdue(), "April and May not covered");
        assertEquals(new BigDecimal("1500.00"), f.pastDue());
        assertEquals(31, f.daysPastDue(), "April 30 to May 31");
    }

    @Test
    void noScheduleNoFigures() {
        assertNull(LoanStanding.at(List.of(), BigDecimal.ZERO, LocalDate.of(2026, 1, 1), NONE));
    }
}

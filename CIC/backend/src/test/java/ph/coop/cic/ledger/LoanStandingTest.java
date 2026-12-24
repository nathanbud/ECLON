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

    @Test
    void paidAheadNothingIsPastDue() {
        var f = LoanStanding.at(twelve(), new BigDecimal("5000"), LocalDate.of(2026, 3, 31));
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
        var f = LoanStanding.at(twelve(), new BigDecimal("3500"), LocalDate.of(2026, 5, 31));
        assertEquals(9, f.unpaid());
        assertEquals(2, f.overdue(), "April and May not covered");
        assertEquals(new BigDecimal("1500.00"), f.pastDue());
        assertEquals(31, f.daysPastDue(), "April 30 to May 31");
    }

    @Test
    void noScheduleNoFigures() {
        assertNull(LoanStanding.at(List.of(), BigDecimal.ZERO, LocalDate.of(2026, 1, 1)));
    }
}

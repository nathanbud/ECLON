package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import ph.coop.core.frontoffice.UnearnedInterestRules.Instalment;
import ph.coop.core.frontoffice.UnearnedInterestRules.Split;

class UnearnedInterestRulesTest {

    private static final LocalDate START = LocalDate.of(2026, 1, 15);
    /** Three monthly instalments of a ₱100,000 loan, interest 1,000, 670, 340. */
    private static final List<Instalment> MONTHLY = List.of(
        new Instalment(LocalDate.of(2026, 2, 15), new BigDecimal("1000.00")),
        new Instalment(LocalDate.of(2026, 3, 15), new BigDecimal("670.00")),
        new Instalment(LocalDate.of(2026, 4, 15), new BigDecimal("340.00")));

    private static BigDecimal b(String v) {
        return new BigDecimal(v);
    }

    @Test
    void theCutOffIsTheMonthEndOrTheOneBefore() {
        assertEquals(LocalDate.of(2026, 1, 31), UnearnedInterestRules.cutoff(LocalDate.of(2026, 1, 31)));
        assertEquals(LocalDate.of(2026, 2, 28), UnearnedInterestRules.cutoff(LocalDate.of(2026, 2, 28)));
        assertEquals(LocalDate.of(2026, 1, 31), UnearnedInterestRules.cutoff(LocalDate.of(2026, 2, 2)), "a month-end with no End Day is caught up");
        assertEquals(LocalDate.of(2025, 12, 31), UnearnedInterestRules.cutoff(LocalDate.of(2026, 1, 30)));
    }

    @Test
    void interestIsEarnedDayByDayAlongTheSchedule() {
        assertEquals(b("0.00"), UnearnedInterestRules.earnedBy(START, MONTHLY, START));
        // 16 of the first instalment's 31 days by 31 January
        assertEquals(b("516.13"), UnearnedInterestRules.earnedBy(START, MONTHLY, LocalDate.of(2026, 1, 31)));
        assertEquals(b("1000.00"), UnearnedInterestRules.earnedBy(START, MONTHLY, LocalDate.of(2026, 2, 15)));
        // all of the first, 13 of the second's 28 days by 28 February
        assertEquals(b("1311.07"), UnearnedInterestRules.earnedBy(START, MONTHLY, LocalDate.of(2026, 2, 28)));
        assertEquals(b("2010.00"), UnearnedInterestRules.earnedBy(START, MONTHLY, LocalDate.of(2026, 12, 31)));
    }

    @Test
    void aOnePaymentLoanEarnsMonthByMonthNotAllAtMaturity() {
        List<Instalment> lump = List.of(new Instalment(LocalDate.of(2026, 7, 15), new BigDecimal("1810.00")));
        BigDecimal byJanuary = UnearnedInterestRules.earnedBy(START, lump, LocalDate.of(2026, 1, 31));
        assertEquals(b("160.00"), byJanuary, "16 of 181 days");
    }

    @Test
    void aReleaseRowDueOnTheStartCountsAsEarned() {
        List<Instalment> withRelease = new java.util.ArrayList<>(MONTHLY);
        withRelease.add(new Instalment(START, BigDecimal.ZERO));
        assertEquals(b("1000.00"), UnearnedInterestRules.earnedBy(START, withRelease, LocalDate.of(2026, 2, 15)));
    }

    @Test
    void aRunningLoanEarnsWhatTheScheduleSaysLessWhatWasMovedAndNeverGivesBack() {
        Split s = UnearnedInterestRules.split(b("2010.00"), b("516.13"), b("1311.07"), false);
        assertEquals(b("794.94"), s.earn());
        assertEquals(b("0.00"), s.rebate());
        assertTrue(UnearnedInterestRules.split(b("2010.00"), b("1311.07"), b("1311.07"), false).nothing(), "a second run moves nothing");
    }

    @Test
    void interestTakenForOnlyPartOfTheTermIsEarnedFromTheStart() {
        // only the first instalment's interest was taken in advance
        Split s = UnearnedInterestRules.split(b("1000.00"), b("0"), b("1311.07"), false);
        assertEquals(b("1000.00"), s.earn());
        assertTrue(UnearnedInterestRules.split(b("1000.00"), b("1000.00"), b("2010.00"), false).nothing());
    }

    @Test
    void aLoanPaidOffEarlyGivesBackTheInterestOfTheTimeNotRun() {
        // paid off on 15 February: the first month is earned, the rest goes back to the member
        Split s = UnearnedInterestRules.split(b("2010.00"), b("516.13"), b("1000.00"), true);
        assertEquals(b("483.87"), s.earn());
        assertEquals(b("1010.00"), s.rebate());
        assertTrue(UnearnedInterestRules.split(b("2010.00"), b("2010.00"), b("1000.00"), true).nothing(), "nothing is left after the rebate");
    }

    @Test
    void aLoanPaidOffAtMaturityEarnsEverythingAndGivesNothingBack() {
        Split s = UnearnedInterestRules.split(b("2010.00"), b("1311.07"), b("2010.00"), true);
        assertEquals(b("698.93"), s.earn());
        assertEquals(b("0.00"), s.rebate());
    }
}

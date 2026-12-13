package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;

/**
 * Interest taken in advance when a loan is released sits in Unearned interest (loan event 22) and is earned as the loan runs, the way the old system's
 * "UID Amortization (Computer Generated)" batch (transaction type 51) moved it into Interest earned (event 24) at each month-end cut-off. Unlike the old
 * batch, a loan paid off early does not earn the rest: the interest of the time not yet run goes back to the member as a rebate. No database access.
 */
final class UnearnedInterestRules {

    private UnearnedInterestRules() {}

    /** One instalment of the loan's schedule (amortsched): when it falls due and the interest in it. */
    record Instalment(LocalDate due, BigDecimal interest) {}

    /** What to do with one loan's unearned interest now: move {@code earn} to Interest earned and give {@code rebate} back to the member. */
    record Split(BigDecimal earn, BigDecimal rebate) {
        static final Split NONE = new Split(BigDecimal.ZERO, BigDecimal.ZERO);

        boolean nothing() {
            return earn.signum() == 0 && rebate.signum() == 0;
        }
    }

    /**
     * The cut-off a run on {@code day} earns up to: the day itself when it is the last of its month, else the last day of the month before (so a month-end
     * that fell on a day with no End Day is caught up by the next one; earning up to a cut-off already used moves nothing).
     */
    static LocalDate cutoff(LocalDate day) {
        return day.getDayOfMonth() == day.lengthOfMonth() ? day : day.withDayOfMonth(1).minusDays(1);
    }

    /**
     * The schedule's interest earned from {@code start} (the day the interest was taken) to {@code cutoff}: an instalment's interest is earned over the days
     * from the instalment before it (or from the start) to its due date, day by day, so a month-end between two due dates earns its share. Rounded to cents.
     */
    static BigDecimal earnedBy(LocalDate start, List<Instalment> schedule, LocalDate cutoff) {
        BigDecimal earned = BigDecimal.ZERO;
        LocalDate from = start;
        for (Instalment i : schedule.stream().sorted(Comparator.comparing(Instalment::due)).toList()) {
            BigDecimal interest = i.interest() == null ? BigDecimal.ZERO : i.interest();
            if (!i.due().isAfter(from)) {
                if (!i.due().isAfter(cutoff)) earned = earned.add(interest);
                continue;
            }
            if (!cutoff.isBefore(i.due())) {
                earned = earned.add(interest);
            } else if (cutoff.isAfter(from)) {
                long run = ChronoUnit.DAYS.between(from, cutoff), whole = ChronoUnit.DAYS.between(from, i.due());
                earned = earned.add(interest.multiply(BigDecimal.valueOf(run)).divide(BigDecimal.valueOf(whole), 10, RoundingMode.HALF_UP));
            }
            from = i.due();
        }
        return earned.setScale(2, RoundingMode.HALF_UP);
    }

    /**
     * {@code taken}: the interest credited to Unearned interest; {@code moved}: what has left it since (earned, or rebated); {@code scheduled}: the
     * schedule's interest earned up to the cut-off ({@link #earnedBy}). The interest taken is earned first, from the start of the schedule. A loan
     * {@code paidOff} earns up to the day it was paid off and the rest of what was taken goes back to the member.
     */
    static Split split(BigDecimal taken, BigDecimal moved, BigDecimal scheduled, boolean paidOff) {
        BigDecimal left = taken.subtract(moved);
        if (left.signum() <= 0) return Split.NONE;
        BigDecimal earn = taken.min(scheduled).subtract(moved);
        if (earn.signum() < 0) earn = BigDecimal.ZERO;
        if (earn.compareTo(left) > 0) earn = left;
        BigDecimal rebate = paidOff ? left.subtract(earn) : BigDecimal.ZERO;
        return new Split(earn.setScale(2, RoundingMode.HALF_UP), rebate.setScale(2, RoundingMode.HALF_UP));
    }
}

package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;

/**
 * How long a member's vouchers payable have waited to be collected. A voucher (a loan's net proceeds, a cash voucher, a dividend) credits the account; a pay-out
 * at the window debits it. Pay-outs clear the oldest credits first, so the money still owed is the newest credits, and the member has been waiting since the
 * oldest credit not yet paid out. Pure, so it is tested without a database.
 */
final class UnclaimedVouchers {

    private UnclaimedVouchers() {}

    /** One movement of a vouchers-payable account as the member ledger keeps it: a credit (money owed to the member) is negative, a pay-out positive. */
    record Movement(LocalDate date, BigDecimal amount) {}

    /** The aging buckets the report and End Day use, by days waited. */
    static final int[] BUCKET_ENDS = {7, 30, 90};

    /** The day of the oldest credit not yet paid out, from the movements in date order; null when nothing is owed. */
    static LocalDate waitingSince(List<Movement> inOrder) {
        Deque<BigDecimal[]> open = new ArrayDeque<>(); // [amount still owed] per credit, oldest first, with its day alongside
        Deque<LocalDate> days = new ArrayDeque<>();
        BigDecimal paid = BigDecimal.ZERO;
        for (Movement m : inOrder) {
            if (m.amount().signum() < 0) {
                open.addLast(new BigDecimal[] {m.amount().negate()});
                days.addLast(m.date());
            } else {
                paid = paid.add(m.amount());
            }
            // a pay-out clears the oldest credits first; a pay-out before any credit (an old balance brought forward) waits for the next credit
            while (paid.signum() > 0 && !open.isEmpty()) {
                BigDecimal[] first = open.peekFirst();
                if (first[0].compareTo(paid) <= 0) {
                    paid = paid.subtract(first[0]);
                    open.removeFirst();
                    days.removeFirst();
                } else {
                    first[0] = first[0].subtract(paid);
                    paid = BigDecimal.ZERO;
                }
            }
        }
        return open.isEmpty() ? null : days.peekFirst();
    }

    static long daysWaiting(LocalDate since, LocalDate asOf) {
        return since == null ? 0 : Math.max(0, ChronoUnit.DAYS.between(since, asOf));
    }

    /** The bucket a wait falls in, in words: "0–7 days", "8–30 days", "31–90 days", "Over 90 days". */
    static String bucket(long days) {
        if (days <= BUCKET_ENDS[0]) return "0–7 days";
        if (days <= BUCKET_ENDS[1]) return "8–30 days";
        if (days <= BUCKET_ENDS[2]) return "31–90 days";
        return "Over 90 days";
    }
}

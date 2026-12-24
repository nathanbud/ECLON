package ph.coop.cic.ledger;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;

/**
 * Where a loan stands at a cut-off, from its schedule and the principal paid by then: the figures the CIC asks for (the import's schedule columns). Principal paid
 * covers the instalments in order; an instalment is unpaid until its principal is covered in full. Interest is shown in the instalment amounts but does not decide
 * what is past due (an instalment of interest only is never past due here).
 */
public final class LoanStanding {

    private LoanStanding() {}

    public record Instalment(int seq, LocalDate dueOn, BigDecimal principal, BigDecimal interest) {}

    /**
     * @param instalments   number of instalments in the schedule
     * @param instalment    the average instalment (principal and interest), two decimals
     * @param firstDue      the first due date
     * @param nextDue       the first due date after the cut-off (null when none is left)
     * @param nextAmount    that instalment's principal and interest
     * @param unpaid        instalments whose principal is not covered in full
     * @param overdue       of those, the ones due by the cut-off
     * @param pastDue       principal due by the cut-off and not paid
     * @param daysPastDue   days since the oldest unpaid instalment fell due (0 when none is overdue)
     */
    public record Figures(int instalments, BigDecimal instalment, LocalDate firstDue, LocalDate nextDue, BigDecimal nextAmount, int unpaid, int overdue,
                          BigDecimal pastDue, int daysPastDue) {}

    private static final BigDecimal CENT = new BigDecimal("0.005");

    /** Null when there is no schedule: the import then leaves the schedule columns out. */
    public static Figures at(List<Instalment> schedule, BigDecimal principalPaid, LocalDate cutOff) {
        if (schedule.isEmpty()) return null;
        List<Instalment> rows = schedule.stream().sorted((a, b) -> a.dueOn().equals(b.dueOn()) ? Integer.compare(a.seq(), b.seq()) : a.dueOn().compareTo(b.dueOn())).toList();
        BigDecimal paid = principalPaid.max(BigDecimal.ZERO);
        BigDecimal cumulative = BigDecimal.ZERO, dueByCutOff = BigDecimal.ZERO, total = BigDecimal.ZERO;
        int unpaid = 0, overdue = 0;
        LocalDate oldestUnpaid = null, nextDue = null;
        BigDecimal nextAmount = null;
        for (Instalment i : rows) {
            cumulative = cumulative.add(i.principal());
            total = total.add(i.principal()).add(i.interest());
            boolean covered = cumulative.subtract(paid).compareTo(CENT) < 0;
            boolean due = !i.dueOn().isAfter(cutOff);
            if (due) dueByCutOff = cumulative;
            if (!covered) {
                unpaid++;
                if (due) {
                    overdue++;
                    if (oldestUnpaid == null) oldestUnpaid = i.dueOn();
                }
            }
            if (!due && nextDue == null) {
                nextDue = i.dueOn();
                nextAmount = i.principal().add(i.interest());
            }
        }
        BigDecimal pastDue = dueByCutOff.subtract(paid).max(BigDecimal.ZERO);
        if (pastDue.compareTo(CENT) < 0) pastDue = BigDecimal.ZERO.setScale(2);
        int days = oldestUnpaid == null ? 0 : (int) ChronoUnit.DAYS.between(oldestUnpaid, cutOff);
        return new Figures(rows.size(), total.divide(BigDecimal.valueOf(rows.size()), 2, RoundingMode.HALF_UP), rows.get(0).dueOn(), nextDue, nextAmount, unpaid, overdue,
            pastDue.setScale(2, RoundingMode.HALF_UP), days);
    }
}

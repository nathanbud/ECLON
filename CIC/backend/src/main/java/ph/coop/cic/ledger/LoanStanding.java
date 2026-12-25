package ph.coop.cic.ledger;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;

/**
 * Where a loan stands at a cut-off, from its schedule and the principal paid by then: the figures the CIC asks for (the import's schedule columns). Principal paid
 * covers the instalments in order; an instalment is unpaid until its principal is covered in full. Interest does not decide
 * what is past due (an instalment of interest only is never past due here); what is owed of it is worked out beside, in {@link #charges}.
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
     * @param unpaidCharges interest and fees charged and not paid by the cut-off
     */
    public record Figures(int instalments, BigDecimal instalment, LocalDate firstDue, LocalDate nextDue, BigDecimal nextAmount, int unpaid, int overdue,
                          BigDecimal pastDue, int daysPastDue, BigDecimal unpaidCharges) {}

    /**
     * What the ledger holds beside principal at the cut-off: the principal already paid when the ledger took the loan over, the interest and fees paid since, and the fees charged
     * since. The interest of the instalments paid before the ledger is taken as paid with them.
     */
    public record Charges(BigDecimal openingPrincipalPaid, BigDecimal paid, BigDecimal fees) {}

    /**
     * Interest and fees owed: the scheduled interest of the instalments due and not covered, plus the fees, less what was paid of them beyond the interest of the instalments
     * covered since the ledger started. Interest of an instalment not yet due is not owed yet; a rebate on one paid ahead is not a debt.
     */
    static BigDecimal charges(List<Instalment> schedule, BigDecimal principalPaid, LocalDate cutOff, Charges c) {
        BigDecimal cumulative = BigDecimal.ZERO, due = c.fees(), covered = BigDecimal.ZERO;
        for (Instalment i : sorted(schedule)) {
            cumulative = cumulative.add(i.principal());
            if (cumulative.subtract(principalPaid).compareTo(CENT) >= 0) {
                if (!i.dueOn().isAfter(cutOff)) due = due.add(i.interest());
            } else if (cumulative.subtract(c.openingPrincipalPaid()).compareTo(CENT) >= 0) covered = covered.add(i.interest());
        }
        BigDecimal beyond = c.paid().subtract(covered).max(BigDecimal.ZERO);
        return due.subtract(beyond).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
    }

    private static List<Instalment> sorted(List<Instalment> schedule) {
        return schedule.stream().sorted((a, b) -> a.dueOn().equals(b.dueOn()) ? Integer.compare(a.seq(), b.seq()) : a.dueOn().compareTo(b.dueOn())).toList();
    }

    private static final BigDecimal CENT = new BigDecimal("0.005");

    /** Null when there is no schedule: the import then leaves the schedule columns out. */
    public static Figures at(List<Instalment> schedule, BigDecimal principalPaid, LocalDate cutOff, Charges charges) {
        if (schedule.isEmpty()) return null;
        List<Instalment> rows = sorted(schedule);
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
            pastDue.setScale(2, RoundingMode.HALF_UP), days, charges(schedule, paid, cutOff, charges));
    }
}

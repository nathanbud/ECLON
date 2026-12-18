package ph.coop.core.loan;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * The figures of the Disclosure Statement on Loan/Credit Transaction (RA 3765, the Truth in Lending Act; CDA MC 2012-05 sec. 6 and MC 2024-07 Art. II sec. 2):
 * the loan amount, the finance charges, the net proceeds, the finance charge as a percentage of the loan, and the true effective rate. Pure logic.
 *
 * <p>A deduction is a finance charge (MC 2012-05 sec. 5: interest, fees, service fees, discounts and other charges incidental to the credit) unless the money stays
 * the member's or pays what the member already owed: share capital, savings and time deposits, the member's own vouchers payable, and pay-offs of other loans and
 * receivables are not. Everything else is: the loan's own charges (service fee, interest taken in advance), insurance and fees credited to chart accounts, and
 * funds and payables collected with the loan (mutual assistance, registry fees).
 *
 * <p>The effective rate is the rate at which the scheduled payments are worth, at release, exactly what the member actually receives for the credit (the loan less
 * its finance charges): the internal rate of return, worked out per month on the days between release and each due date, and given per month (to compare with
 * the 3% a month ceiling of MC 2024-07 Art. II sec. 7) and per year (the monthly rate times twelve).
 */
public final class TruthInLending {

    private TruthInLending() {}

    static final int LOANS = 12, RECEIVABLES = 13, INVESTMENT_PLAN = 25, SAVINGS = 22, TIME_DEPOSIT = 24, SHARE_CAPITAL = 31, PAYABLES = 29, PRINCIPAL = 11;
    private static final Set<Integer> OWN = Set.of(SAVINGS, TIME_DEPOSIT, SHARE_CAPITAL);
    private static final Set<Integer> DEBTS = Set.of(LOANS, RECEIVABLES, INVESTMENT_PLAN);
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    /** What a deduction is, for the statement. */
    public enum Kind {
        FINANCE_CHARGE("Finance charge"), OWN_ACCOUNT("Kept in the member's own account"), PAYOFF("Pays what the member already owes");
        public final String label;
        Kind(String label) { this.label = label; }
    }

    /** A deduction as the application saved it: where it is credited (a member account by class, type, number and event, or a chart account). */
    public record Deduction(String description, Integer slc, Integer slt, Integer refNo, Integer event, String account, BigDecimal amount) {}

    /** One scheduled payment: its due date and what falls due (principal, interest, and insurance collected with it). */
    public record Payment(LocalDate due, BigDecimal principal, BigDecimal interest, BigDecimal insurance) {
        public Payment(LocalDate due, BigDecimal principal, BigDecimal interest) { this(due, principal, interest, BigDecimal.ZERO); }
        BigDecimal total() { return principal.add(interest).add(insurance); }
    }

    public record Item(String description, BigDecimal amount, Kind kind) {}

    /**
     * The statement's figures. {@code financeCharge} = interest over the life of the loan + the finance charges deducted + {@code insurance}, the insurance
     * collected with the payments. {@code effectiveMonthly} and
     * {@code effectiveYearly} are percentages, null when they cannot be worked out (nothing received, or no payment scheduled).
     */
    public record Disclosure(BigDecimal loanAmount, BigDecimal contractualRate, List<Item> items, BigDecimal chargesDeducted, BigDecimal ownAccounts, BigDecimal payoffs,
                             BigDecimal totalDeductions, BigDecimal netProceeds, BigDecimal interest, BigDecimal financeCharge, BigDecimal financeChargePercent,
                             BigDecimal effectiveMonthly, BigDecimal effectiveYearly, int payments, LocalDate firstDue, LocalDate maturity, BigDecimal totalOfPayments,
                             BigDecimal insurance) {}

    /** What a deduction is. {@code memberVouchersPayableType}: the payables type that holds the member's own vouchers payable (Product roles), or null. */
    static Kind kind(Deduction d, int loanType, int loanRef, Integer memberVouchersPayableType) {
        Integer slc = d.slc();
        if (slc == null) return Kind.FINANCE_CHARGE; // a chart account: fees, insurance
        if (slc == LOANS && eq(d.slt(), loanType) && eq(d.refNo(), loanRef)) {
            // the loan's own lines: its service fee, interest taken in advance; its principal is never deducted from itself
            return eq(d.event(), PRINCIPAL) ? Kind.PAYOFF : Kind.FINANCE_CHARGE;
        }
        if (DEBTS.contains(slc)) return Kind.PAYOFF;
        if (OWN.contains(slc)) return Kind.OWN_ACCOUNT;
        if (slc == PAYABLES && memberVouchersPayableType != null && eq(d.slt(), memberVouchersPayableType)) return Kind.OWN_ACCOUNT;
        return Kind.FINANCE_CHARGE; // other payables and funds collected with the loan
    }

    /** The statement for a loan of {@code loanAmount} at {@code contractualRate} % a year, released on {@code released}. */
    public static Disclosure disclose(BigDecimal loanAmount, BigDecimal contractualRate, LocalDate released, int loanType, int loanRef, Integer memberVouchersPayableType,
                                      List<Deduction> deductions, List<Payment> schedule) {
        BigDecimal charges = BigDecimal.ZERO, own = BigDecimal.ZERO, payoffs = BigDecimal.ZERO;
        List<Item> items = new ArrayList<>();
        for (Deduction d : deductions) {
            if (d.amount() == null || d.amount().signum() == 0) continue;
            Kind k = kind(d, loanType, loanRef, memberVouchersPayableType);
            items.add(new Item(d.description() == null ? "" : d.description().trim(), d.amount(), k));
            switch (k) {
                case FINANCE_CHARGE -> charges = charges.add(d.amount());
                case OWN_ACCOUNT -> own = own.add(d.amount());
                case PAYOFF -> payoffs = payoffs.add(d.amount());
            }
        }
        List<Payment> due = schedule.stream().filter((p) -> p.total().signum() > 0).toList();
        BigDecimal interest = due.stream().map(Payment::interest).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal totalPayments = due.stream().map(Payment::total).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal totalDeductions = charges.add(own).add(payoffs);
        BigDecimal insurance = due.stream().map(Payment::insurance).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal finance = interest.add(charges).add(insurance);
        BigDecimal percent = loanAmount.signum() > 0 ? finance.multiply(HUNDRED).divide(loanAmount, 2, RoundingMode.HALF_UP) : null;
        Double monthly = monthlyRate(loanAmount.subtract(charges), released, due);
        BigDecimal m = monthly == null ? null : BigDecimal.valueOf(monthly * 100).setScale(2, RoundingMode.HALF_UP);
        BigDecimal y = monthly == null ? null : BigDecimal.valueOf(monthly * 1200).setScale(2, RoundingMode.HALF_UP);
        return new Disclosure(loanAmount, contractualRate, items, charges, own, payoffs, totalDeductions, loanAmount.subtract(totalDeductions), interest, finance, percent,
            m, y, due.size(), due.isEmpty() ? null : due.get(0).due(), due.isEmpty() ? null : due.get(due.size() - 1).due(), totalPayments, insurance);
    }

    /**
     * The monthly rate r at which the payments, each discounted over the months (days / (365 / 12)) from release to its due date, add up to {@code received}.
     * Found by halving the range: the present value falls as the rate rises. Null when nothing is received or no payment is due.
     */
    static Double monthlyRate(BigDecimal received, LocalDate released, List<Payment> due) {
        if (received.signum() <= 0 || due.isEmpty()) return null;
        double target = received.doubleValue();
        double[] amounts = new double[due.size()], months = new double[due.size()];
        for (int i = 0; i < due.size(); i++) {
            amounts[i] = due.get(i).total().doubleValue();
            months[i] = Math.max(0, ChronoUnit.DAYS.between(released, due.get(i).due())) / (365.0 / 12);
        }
        double lo = -0.99, hi = 1.0; // -99% to 100% a month
        if (presentValue(amounts, months, hi) > target) return null; // dearer than 100% a month: nothing sensible to print
        for (int i = 0; i < 200; i++) {
            double mid = (lo + hi) / 2;
            if (presentValue(amounts, months, mid) > target) lo = mid; else hi = mid;
        }
        return (lo + hi) / 2;
    }

    private static double presentValue(double[] amounts, double[] months, double r) {
        double pv = 0;
        for (int i = 0; i < amounts.length; i++) pv += amounts[i] / Math.pow(1 + r, months[i]);
        return pv;
    }

    private static boolean eq(Integer a, int b) { return a != null && a == b; }
}

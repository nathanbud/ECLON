package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import ph.coop.core.config.Policies;
import ph.coop.core.deposit.TimeDepositAccrualRun.Group;
import ph.coop.core.deposit.TimeDepositRules;

/**
 * Rules for paying out or renewing a matured time deposit, mapped from real vouchers (documentation/time-deposit-map.md): the interest for the whole term is
 * balance x rate x term days / 360; what was already accrued at year end (ledger event 71) is taken back and the rest is expensed to the interest expense account.
 * No database access here. Which types are Lock In or Short Term, the fees and the rates are the cooperative's policies (Settings > System > Policies); a type of
 * neither kind ({@code kind} null) is not paid out or renewed here.
 */
final class TimeDepositClosureRules {

    private TimeDepositClosureRules() {}

    /** What a closing voucher is made of. {@code interest} is for the whole term; {@code expense} is the part not accrued yet. */
    record Amounts(BigDecimal principal, BigDecimal interest, BigDecimal accrued, BigDecimal expense, BigDecimal termFee) {
        Amounts(BigDecimal principal, BigDecimal interest, BigDecimal accrued, BigDecimal expense) { this(principal, interest, accrued, expense, BigDecimal.ZERO); }

        /** What the member is owed: principal plus interest, less the pre-termination charge. */
        BigDecimal due() { return principal.add(interest).subtract(termFee); }
    }

    /** The Short Term pre-termination rate in force (yearly percent) when none is typed. */
    static BigDecimal shortTermRate() {
        return Policies.decimalNow(Policies.TD_PRETERM_RATE);
    }

    /**
     * Pre-termination, mapped on 2026-10-27 from 153 real vouchers of 2025 and 2026 (documentation/time-deposit-map.md). Short Term: interest = balance x 1% x days since
     * placement / 360 (exact on 100 of 131), a flat charge (100.00 there). Lock In: the charge is a percent of the principal (1% in the first year and 5% after there), and the accrued interest is
     * normally taken back with nothing paid ({@code interestPaid}, typed, defaults to 0). What was accrued is debited back and the difference goes to 50105 (a credit when
     * the accrual was more than what is paid).
     */
    static Amounts pretermAmounts(Group kind, BigDecimal balance, int daysHeld, BigDecimal accrued, BigDecimal pretermRate, BigDecimal interestPaid) {
        if (isLockIn(kind)) {
            BigDecimal paid = interestPaid == null ? BigDecimal.ZERO : interestPaid;
            BigDecimal pct = Policies.decimalNow(daysHeld <= 365 ? Policies.TD_LOCK_IN_FEE_FIRST_YEAR : Policies.TD_LOCK_IN_FEE_LATER);
            return new Amounts(balance, paid, accrued, paid.subtract(accrued), balance.multiply(pct).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP));
        }
        BigDecimal rate = pretermRate == null ? shortTermRate() : pretermRate;
        BigDecimal interest = balance.multiply(rate).multiply(BigDecimal.valueOf(Math.max(daysHeld, 0))).divide(BigDecimal.valueOf(36000), 2, RoundingMode.HALF_UP);
        return new Amounts(balance, interest, accrued, interest.subtract(accrued), Policies.decimalNow(Policies.TD_EARLY_CLOSING_FEE));
    }

    static List<String> pretermProblems(Group kind, BigDecimal certRate, BigDecimal pretermRate, BigDecimal interestPaid, BigDecimal accrued, LocalDate placed, LocalDate today) {
        List<String> p = new ArrayList<>();
        if (placed == null || placed.isAfter(today)) p.add("This certificate has no valid placement date.");
        if (isLockIn(kind)) {
            if (interestPaid != null && (interestPaid.signum() < 0 || interestPaid.compareTo(accrued) > 0 || interestPaid.stripTrailingZeros().scale() > 2))
                p.add("The interest paid on a pre-terminated Lock In must be from 0 to what was accrued (" + accrued.toPlainString() + ").");
        } else if (pretermRate != null && (pretermRate.signum() < 0 || (certRate != null && pretermRate.compareTo(certRate) > 0)))
            p.add("The pre-termination rate must be from 0 to the certificate's own rate.");
        return p;
    }

    static Amounts amounts(BigDecimal balance, BigDecimal ratePercent, int termDays, BigDecimal accrued) {
        BigDecimal interest = TimeDepositRules.termInterest(balance, ratePercent, termDays);
        return new Amounts(balance, interest, accrued, interest.subtract(accrued));
    }

    /**
     * Lock In interest withdrawn on an anniversary before maturity, mapped on 2026-10-27 from 183 real vouchers of 2025 and 2026 (documentation/time-deposit-map.md): the
     * member is paid an amount (96 of them one full year, balance x rate%); the accrued interest (event 71) is debited up to that amount (172 of 183) and 50105 takes the rest.
     */
    record InterestAmounts(BigDecimal amount, BigDecimal fromAccrual, BigDecimal expense) {}

    static InterestAmounts interestAmounts(BigDecimal amount, BigDecimal accrued) {
        BigDecimal from = amount.min(accrued.max(BigDecimal.ZERO));
        return new InterestAmounts(amount, from, amount.subtract(from));
    }

    /** What one year of interest is on the balance. */
    static BigDecimal yearInterest(BigDecimal balance, BigDecimal ratePercent) {
        return balance.multiply(ratePercent).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
    }

    /** Anniversaries passed, allowing a withdrawal up to 15 days early (a real one was made at 350 days). */
    static int completedYears(LocalDate placed, LocalDate today) {
        if (placed == null || today.isBefore(placed)) return 0;
        return (int) ((java.time.temporal.ChronoUnit.DAYS.between(placed, today) + 15) / 365);
    }

    /** What may still be withdrawn: a year of interest for each anniversary passed, less what was already withdrawn (the debits of event 71). */
    static BigDecimal interestAvailable(BigDecimal balance, BigDecimal ratePercent, LocalDate placed, LocalDate today, BigDecimal withdrawn) {
        return yearInterest(balance, ratePercent).multiply(BigDecimal.valueOf(completedYears(placed, today))).subtract(withdrawn).max(BigDecimal.ZERO);
    }

    static List<String> interestProblems(Group kind, String status, LocalDate maturity, LocalDate today, BigDecimal amount, BigDecimal available, boolean hasPayableAccount, boolean voucherWaiting) {
        List<String> p = new ArrayList<>();
        if (!isLockIn(kind)) p.add("Only a Lock In certificate pays its interest before it matures.");
        if (!"ACTIVE".equals(status)) p.add("This certificate is not running: " + ("MATURED".equals(status) ? "a matured one is paid out or renewed." : "it holds no money."));
        else if (maturity == null || !maturity.isAfter(today)) p.add("This certificate has matured: pay it out or renew it, which pays the interest.");
        if (voucherWaiting) p.add("A voucher for this certificate is already waiting to be approved and posted.");
        if (!hasPayableAccount) p.add("This member has no vouchers-payable account to credit.");
        if (amount == null || amount.signum() <= 0) p.add("Enter the interest to pay.");
        else if (amount.stripTrailingZeros().scale() > 2) p.add("The interest can have at most 2 decimal places.");
        else if (amount.compareTo(available) > 0) p.add("Only " + available.toPlainString() + " of interest has fallen due so far (a year of interest for each anniversary passed, less what was withdrawn).");
        return p;
    }

    /** Lock In pays its interest a year at a time, so a closing voucher pays the years still unpaid (documentation/time-deposit-map.md). */
    static boolean isLockIn(Group kind) { return kind == Group.LOCK_IN; }

    /** Years of interest a Lock In closing can pay: the term in whole years, at least 1. */
    static int maxYears(int termDays) { return Math.max(1, (int) Math.round(termDays / 365.0)); }

    /**
     * Lock In closing, mapped from real vouchers 2026/21/37997, 38370, 39485, 36232 and 34648: the interest paid is balance x rate% for each unpaid year (the clerk says how
     * many, 1 for the last year), what the monthly accrual already booked is taken back, and the difference goes to 50105 (a credit when the accrual was more).
     */
    static Amounts lockInAmounts(BigDecimal balance, BigDecimal ratePercent, int years, BigDecimal accrued) {
        BigDecimal interest = balance.multiply(ratePercent).multiply(BigDecimal.valueOf(years)).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
        return new Amounts(balance, interest, accrued, interest.subtract(accrued));
    }

    static List<String> yearsProblems(Group kind, Integer years, int termDays) {
        if (!isLockIn(kind)) return List.of();
        int max = maxYears(termDays);
        if (years == null || years < 1 || years > max) return List.of("Choose how many years of interest are paid, from 1 to " + max + ".");
        return List.of();
    }

    /** Why a certificate cannot be closed, empty when it can. */
    static List<String> problems(Group kind, String status, LocalDate maturity, LocalDate today, Amounts a, boolean hasPayableAccount, boolean voucherWaiting) {
        List<String> p = new ArrayList<>();
        if (kind == null) p.add("This kind of certificate is not paid out or renewed here: an administrator names it a Lock In or a Short Term type in Settings > System > Policies.");
        if (!"ACTIVE".equals(status) && !"MATURED".equals(status)) p.add("This certificate holds no money.");
        if (maturity == null) p.add("This certificate has no maturity date.");
        if (voucherWaiting) p.add("A voucher for this certificate is already waiting to be approved and posted.");
        if (!hasPayableAccount) p.add("This member has no vouchers-payable account to credit.");
        if (a.expense().signum() < 0 && !isLockIn(kind) && (maturity == null || !maturity.isAfter(today))) p.add("The interest already accrued (" + a.accrued().toPlainString() + ") is more than the interest for the term (" + a.interest().toPlainString() + "). Ask an accountant to look at it.");
        return p;
    }

    /** What a renewal makes of the money: the new certificate is the balance plus interest, less what is taken out and the renewal fee. */
    record Renewal(BigDecimal newPrincipal, BigDecimal withdraw, BigDecimal fee) {}

    /** Problems with the renewal figures, empty when fine. */
    static List<String> renewalProblems(Amounts a, BigDecimal withdraw, boolean charge, BigDecimal minNewPrincipal, int termDays, BigDecimal rate, List<Integer> knownTerms) {
        List<String> p = new ArrayList<>();
        if (withdraw == null || withdraw.signum() < 0) p.add("The amount taken out cannot be negative.");
        else if (withdraw.stripTrailingZeros().scale() > 2) p.add("The amount taken out can have at most 2 decimal places.");
        BigDecimal fee = charge ? TimeDepositRules.rolloverFee() : BigDecimal.ZERO;
        BigDecimal next = a.due().subtract(withdraw == null ? BigDecimal.ZERO : withdraw).subtract(fee);
        if (next.signum() <= 0) p.add("Nothing is left to renew after what is taken out.");
        else if (minNewPrincipal != null && minNewPrincipal.signum() > 0 && next.compareTo(minNewPrincipal) < 0)
            p.add("The new certificate would be " + next.setScale(2, RoundingMode.HALF_UP).toPlainString() + ", under the minimum of " + minNewPrincipal.setScale(2, RoundingMode.HALF_UP).toPlainString() + ".");
        if (termDays <= 0 || !knownTerms.contains(termDays)) p.add("Choose one of the terms in use: " + knownTerms.stream().sorted().map(String::valueOf).reduce((x, y) -> x + ", " + y).orElse("none") + " days.");
        if (rate == null || rate.signum() <= 0) p.add("Enter the interest rate.");
        else if (rate.compareTo(TimeDepositPlacementRules.maxRate()) > 0) p.add("The rate cannot be above " + TimeDepositPlacementRules.maxRate().toPlainString() + "% a year.");
        return p;
    }

    static Renewal renewal(Amounts a, BigDecimal withdraw, boolean charge) {
        BigDecimal fee = charge ? TimeDepositRules.rolloverFee() : BigDecimal.ZERO;
        return new Renewal(a.due().subtract(withdraw).subtract(fee), withdraw, fee);
    }
}

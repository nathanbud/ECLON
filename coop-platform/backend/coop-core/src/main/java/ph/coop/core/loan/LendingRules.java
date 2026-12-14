package ph.coop.core.loan;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.util.Locale;

/**
 * The limits of CDA MC 2024-07 on a loan, as plain checks: each returns what is wrong in words, or null when the loan is within the limit. The limits
 * themselves are the cooperative's (policies under Loans, starting at the circular's figures); 0 switches a limit off. Pure logic.
 */
final class LendingRules {

    private LendingRules() {}

    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    /** What a collateral type is, from the old system's one-letter code (collateraltype.CollateralTypeOLDID). */
    enum CollateralKind {
        REAL_ESTATE("Real estate"), CHATTEL("Chattel or other personal property"), DEPOSIT("Deposit or share capital (hold-out)"), OTHER("Other");
        final String label;
        CollateralKind(String label) { this.label = label; }

        static CollateralKind of(String code) {
            String c = code == null ? "" : code.trim().toUpperCase(Locale.ENGLISH);
            return switch (c) {
                case "R", "P" -> REAL_ESTATE;
                case "C", "V", "A", "E" -> CHATTEL; // E (chattel and real estate) is one value: the lower, chattel, limit applies
                case "S", "I", "X", "H", "T" -> DEPOSIT;
                default -> OTHER;
            };
        }

        /** The one-letter code a kind is stored as for a collateral type made in this application. */
        String code() {
            return switch (this) { case REAL_ESTATE -> "R"; case CHATTEL -> "C"; case DEPOSIT -> "X"; case OTHER -> "O"; };
        }
    }

    /** Art. II sec. 8: at most {@code realEstate} % of the appraised value of real estate, {@code chattel} % of the fair market value of chattels. */
    static String collateralValue(CollateralKind kind, BigDecimal value, BigDecimal loan, BigDecimal realEstate, BigDecimal chattel) {
        BigDecimal limit = kind == CollateralKind.REAL_ESTATE ? realEstate : kind == CollateralKind.CHATTEL ? chattel : null;
        if (limit == null || limit.signum() <= 0 || value == null || value.signum() <= 0) return null;
        BigDecimal most = value.multiply(limit).divide(HUNDRED, 2, RoundingMode.DOWN);
        if (loan.compareTo(most) <= 0) return null;
        return "The loan (" + money(loan) + ") is more than " + pct(limit) + " of the collateral's value (" + money(value) + "), the most a loan on "
            + (kind == CollateralKind.REAL_ESTATE ? "real estate" : "a chattel or other personal property") + " may be: at most " + money(most) + ". Lower the amount or add collateral.";
    }

    /** Art. III sec. 2: at most {@code maxMonths} unless the loan is secured by collateral. */
    static String term(int termMonths, int maxMonths, boolean secured) {
        if (maxMonths <= 0 || termMonths <= maxMonths || secured) return null;
        return "The term (" + termMonths + " months) is longer than " + maxMonths + " months, the longest for a loan without collateral. Shorten the term, or give the collateral that secures it.";
    }

    /** Art. II sec. 9 and the loan type's own minimum: an unsecured loan needs at least {@code unsecuredMin} co-makers. */
    static String coMakers(int count, int typeMin, int unsecuredMin, boolean secured) {
        int need = Math.max(typeMin, secured ? 0 : unsecuredMin);
        if (count >= need) return null;
        return "This loan needs at least " + need + (need == 1 ? " co-maker" : " co-makers") + (typeMin >= need ? " (the loan type's minimum)" : " because it has no collateral")
            + ", and has " + count + ". Add a co-maker who is a member.";
    }

    /** Art. II sec. 9.2: the co-maker may not be the borrower's spouse. Names compared without case, spaces or punctuation. */
    static boolean sameName(String firstA, String lastA, String firstB, String lastB) {
        String a = norm(firstA) + "|" + norm(lastA), b = norm(firstB) + "|" + norm(lastB);
        return !norm(firstA).isEmpty() && !norm(lastA).isEmpty() && a.equals(b);
    }

    /** A DOSRI tag naming directors or officers (Art. IV: their loans need the board's approval; they may not be co-makers). */
    static boolean directorOrOfficer(String tagDescription) {
        String t = tagDescription == null ? "" : tagDescription.trim().toLowerCase(Locale.ENGLISH);
        return t.startsWith("director") || t.startsWith("officer") || t.contains("committee");
    }

    /** Art. II sec. 7.1: the effective rate, interest and charges together, at most {@code capMonthly} % a month. */
    static String rate(BigDecimal effectiveMonthly, BigDecimal capMonthly) {
        if (capMonthly == null || capMonthly.signum() <= 0 || effectiveMonthly == null || effectiveMonthly.compareTo(capMonthly) <= 0) return null;
        return "The effective rate of this loan, interest and charges together, is " + pct(effectiveMonthly) + " a month, above the " + pct(capMonthly)
            + " a month the cooperative allows (CDA MC 2024-07). Lower the charges or the rate: cancel and encode the application again.";
    }

    /** The rate a loan type may carry: its yearly rate alone may not pass the monthly ceiling times twelve. */
    static String typeRate(BigDecimal yearly, BigDecimal capMonthly) {
        if (capMonthly == null || capMonthly.signum() <= 0 || yearly == null) return null;
        BigDecimal most = capMonthly.multiply(BigDecimal.valueOf(12));
        if (yearly.compareTo(most) <= 0) return null;
        return "The interest rate (" + pct(yearly) + " a year) is above " + pct(most) + " a year, the cooperative's ceiling of " + pct(capMonthly) + " a month (CDA MC 2024-07). Choose a lower rate.";
    }

    /** Art. III sec. 1: what the member owes on loans after this one may not pass {@code percent} % of the cooperative's net worth. */
    static String singleBorrower(BigDecimal owedNow, BigDecimal paidOff, BigDecimal loan, BigDecimal netWorth, BigDecimal percent) {
        if (percent == null || percent.signum() <= 0 || netWorth == null || netWorth.signum() <= 0) return null;
        BigDecimal after = owedNow.subtract(paidOff).add(loan);
        BigDecimal most = netWorth.multiply(percent).divide(HUNDRED, 2, RoundingMode.DOWN);
        if (after.compareTo(most) <= 0) return null;
        return "With this loan the member would owe " + money(after) + " on loans, more than " + pct(percent) + " of the cooperative's net worth (" + money(netWorth)
            + "), the most one member may borrow: at most " + money(most) + ". Lower the amount.";
    }

    /** Art. V sec. 6: a loan is renewed only after {@code minPercent} % of it has been paid. */
    static String renewal(BigDecimal original, BigDecimal outstanding, BigDecimal minPercent) {
        if (minPercent == null || minPercent.signum() <= 0 || original == null || original.signum() <= 0) return null;
        BigDecimal paid = original.subtract(outstanding).multiply(HUNDRED).divide(original, 2, RoundingMode.DOWN);
        if (paid.compareTo(minPercent) >= 0) return null;
        return "The loan being renewed is " + pct(paid) + " paid; a loan is renewed only after " + pct(minPercent) + " of it is paid (CDA MC 2024-07). Encode it as a new loan "
            + "once more is paid.";
    }

    /** Art. V sec. 1.2: a loan is restructured only once, and only once its interest due is paid. */
    static String restructure(boolean alreadyRestructured, BigDecimal interestDue, BigDecimal interestPaidOff) {
        if (alreadyRestructured) return "The loan being restructured was itself a restructured loan, and a loan may be restructured only once (CDA MC 2024-07). Nothing was saved.";
        BigDecimal due = interestDue == null ? BigDecimal.ZERO : interestDue;
        BigDecimal paid = interestPaidOff == null ? BigDecimal.ZERO : interestPaidOff;
        if (paid.compareTo(due) >= 0) return null;
        return "A loan is restructured only once its interest due (" + money(due) + ") is paid (CDA MC 2024-07); this application pays " + money(paid)
            + " of it. Pay off the whole interest due in the pay-offs.";
    }

    private static String norm(String s) {
        return s == null ? "" : s.toLowerCase(Locale.ENGLISH).replaceAll("[^a-z0-9]", "");
    }

    static String money(BigDecimal v) {
        return new DecimalFormat("#,##0.00", DecimalFormatSymbols.getInstance(Locale.ENGLISH)).format(v);
    }

    private static String pct(BigDecimal v) {
        return v.stripTrailingZeros().toPlainString() + "%";
    }
}

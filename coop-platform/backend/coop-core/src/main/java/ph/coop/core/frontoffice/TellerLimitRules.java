package ph.coop.core.frontoffice;

import java.math.BigDecimal;

/** The plain rules behind {@link TellerLimits} and supervisor overrides, with no database access. */
final class TellerLimitRules {

    private TellerLimitRules() {}

    /** A person's own pay-out limit: the smaller of the two old fields that are set (above zero); null when neither is. */
    static BigDecimal own(BigDecimal disbursementLimit, BigDecimal maxWithdrawal) {
        boolean d = disbursementLimit != null && disbursementLimit.signum() > 0;
        boolean m = maxWithdrawal != null && maxWithdrawal.signum() > 0;
        if (d && m) return disbursementLimit.min(maxWithdrawal);
        return d ? disbursementLimit : m ? maxWithdrawal : null;
    }

    /** Whether someone whose approval limit is {@code allows} (null: no ceiling) may allow {@code amount}. */
    static boolean mayAllow(BigDecimal allows, BigDecimal amount) {
        return allows == null || (allows.signum() > 0 && amount.compareTo(allows) <= 0);
    }

    /**
     * Why a named supervisor cannot allow a request, or null when they can. {@code tier} is null for no such enabled user.
     */
    static String cannotAllow(String name, TellerLimits.Tier tier, boolean sameBranch, boolean self, BigDecimal allows, BigDecimal amount) {
        if (tier == null) return "There is no user " + name + " who can sign in. Check the username.";
        if (self) return "You cannot allow your own request. Name another supervisor.";
        if (tier == TellerLimits.Tier.TELLER) return name + " is not a supervisor (a head cashier, a manager or an administrator), so cannot allow this. Name a supervisor.";
        if (!sameBranch) return name + " works at another branch, so cannot allow this. Name a supervisor of this branch.";
        if (!mayAllow(allows, amount)) return name + " may allow up to " + money(allows) + ", less than the " + money(amount) + " asked. Name a manager.";
        return null;
    }

    /** What is wrong with a new Teller limits policy: every pay-out limit above zero, approval limits empty (no ceiling) or above zero, a reason. */
    static java.util.List<String> policyProblems(BigDecimal teller, BigDecimal headCashier, BigDecimal manager, BigDecimal headCashierAllows, BigDecimal managerAllows, String reason) {
        java.util.List<String> p = new java.util.ArrayList<>();
        java.util.Map<String, BigDecimal> payOut = new java.util.LinkedHashMap<>();
        payOut.put("A teller's", teller);
        payOut.put("A head cashier's", headCashier);
        payOut.put("A manager's", manager);
        payOut.forEach((who, v) -> {
            if (v == null || v.signum() <= 0) p.add(who + " pay-out limit must be above zero.");
            else if (v.stripTrailingZeros().scale() > 2) p.add(who + " pay-out limit can have at most 2 decimal places.");
        });
        if (headCashierAllows != null && headCashierAllows.signum() <= 0) p.add("What a head cashier may allow must be above zero, or empty for no ceiling.");
        if (managerAllows != null && managerAllows.signum() <= 0) p.add("What a manager may allow must be above zero, or empty for no ceiling.");
        if (headCashierAllows != null && managerAllows != null && managerAllows.compareTo(headCashierAllows) < 0)
            p.add("A manager may not allow less than a head cashier.");
        if (reason == null || reason.trim().length() < 3) p.add("Give a reason for the change.");
        return p;
    }

    static String money(BigDecimal v) {
        return v == null ? "any amount" : String.format("%,.2f", v);
    }
}

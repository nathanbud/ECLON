package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.time.LocalDate;
import ph.coop.core.frontoffice.HandoverRules.Drawer;

/**
 * Cash shortages and overages, as cooperatives handle them: a drawer counted with a difference is put right in the books the same day, by a head cashier
 * who did not make the count. A shortage takes the missing cash out of the drawer against the shortage account (a receivable from the teller, or an
 * expense, as the cooperative chose); an overage puts the extra cash in against the overage account (a payable until explained, or other income). Pure,
 * so the rules can be tested without a database.
 */
final class CashDifferenceRules {

    /** The ecis_setting keys of the two accounts, chosen by an administrator in Settings > Front Office > Cash and teller drawers. */
    static final String SHORTAGE_ACCOUNT = "cash.shortage_account", OVERAGE_ACCOUNT = "cash.overage_account";
    /** A shortage leaves the drawer as a Misc Disbursement (module 2, type 24); an overage comes in as a Cash Receipt (module 3, type 10). */
    static final int SHORT_MODULE = 2, SHORT_CODE = 24, OVER_MODULE = 3, OVER_CODE = 10;

    private CashDifferenceRules() {}

    /** Counted minus expected: below zero is short, above is over; a difference under half a centavo is none. */
    static boolean isDifference(BigDecimal variance) {
        return variance != null && variance.abs().compareTo(new BigDecimal("0.005")) >= 0;
    }

    static boolean isShort(BigDecimal variance) {
        return variance.signum() < 0;
    }

    /** The account the difference posts against, from the two settings. */
    static String accountFor(BigDecimal variance, String shortageAccount, String overageAccount) {
        String a = isShort(variance) ? shortageAccount : overageAccount;
        return a == null || a.isBlank() ? null : a.trim();
    }

    /**
     * Why this person may not post the difference of this count now, or null when they may.
     *
     * @param latest       whether it is the drawer's latest count of the day (an earlier count was replaced by a recount)
     * @param alreadyDone  whether this count's difference was already posted
     */
    static String postProblem(BigDecimal variance, boolean latest, boolean alreadyDone, boolean posterIsHeadCashier, int posterId, int countedById, String account) {
        if (!isDifference(variance))
            return "This count agrees with the books, so there is no shortage or overage to post. Nothing was posted.";
        if (alreadyDone)
            return "This difference was already posted, so it was not posted again. Its voucher is in the list of cash differences on Handover.";
        if (!latest)
            return "The drawer was counted again after this count, so only the latest count is put right. Post the difference of the latest count instead; nothing was posted.";
        if (!posterIsHeadCashier)
            return "Only a head cashier posts a cash shortage or overage, so nothing was posted. Ask the head cashier to post it on Front Office > Handover.";
        if (posterId == countedById)
            return "You counted this drawer yourself, so another head cashier has to post its difference (the count and its correction are made by two people). Nothing was posted.";
        if (account == null)
            return "No " + (isShort(variance) ? "shortage" : "overage") + " account is chosen yet, so nothing was posted. An administrator chooses it in Settings > Front Office > Cash and teller drawers, under Cash shortages and overages.";
        return null;
    }

    /** Why an account cannot be used for shortages or overages, or null. {@code tag} is the chart's S (summary) or D (detail). */
    static String accountProblem(String which, String account, boolean exists, String tag, boolean switchedOff) {
        if (account == null || account.isBlank()) return "Choose the " + which + " account; both are needed before a difference can be posted. Nothing was saved.";
        if (!exists) return "Account " + account + " is not in the chart of accounts, so it cannot be the " + which + " account. Choose one from the list; nothing was saved.";
        if ("S".equals(tag)) return "Account " + account + " is a summary account and takes no postings. Choose a detail account under it as the " + which + " account; nothing was saved.";
        if (switchedOff) return "Account " + account + " is switched off. Switch it on in Chart of Accounts, or choose another as the " + which + " account; nothing was saved.";
        if (account.equals(HandoverRules.account(HandoverRules.VAULT)) || account.equals(HandoverRules.account(HandoverRules.CASHIER)) || account.equals(HandoverRules.account(HandoverRules.TELLER)))
            return "Account " + account + " is where the drawers keep their cash, so it cannot hold the " + which + ". Choose a receivable, payable, expense or income account; nothing was saved.";
        return null;
    }

    /** The voucher's explanation, as the old system's upper-case one-liners. */
    static String explanation(BigDecimal variance, Drawer d, LocalDate day) {
        return (isShort(variance) ? "CASH SHORTAGE " : "CASH OVERAGE ") + d.label().toUpperCase() + " " + day;
    }
}

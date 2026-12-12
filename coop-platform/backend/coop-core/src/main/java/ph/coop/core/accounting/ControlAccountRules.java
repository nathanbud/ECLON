package ph.coop.core.accounting;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Whether a journal may touch control accounts (the chart accounts that members' accounts post to, see {@link SlReconciliation}). A journal changes
 * the general ledger only, never a member's account, so on a control account it would make the two disagree. It is allowed only to move amounts
 * between control accounts of the same members' accounts, netting to zero for each group (a loan moved from current to past due, a balance moved
 * between departments). Anything else belongs in a debit/credit memo, which changes the member's account and the control account together.
 * Pure, so it is tested on its own.
 * <p>
 * In the old system such journals were made to bring in opening balances (2023 "FS forwarding") and to force the ledger to the members' totals
 * ("to reconcile SL-GL variance", 2025); the first is legitimate, the second hides a difference. Both now need an administrator's written reason.
 */
public final class ControlAccountRules {

    private ControlAccountRules() {}

    /**
     * A line the posting engine is about to write, for {@link #postingProblem}: its account and, when it is on a member's account, that account's class,
     * type, event and status (the member's number itself does not matter here).
     */
    public record Posting(String account, boolean member, Integer slc, Integer slt, Integer event, Integer cts) {}

    /**
     * The posting engine's rule over control accounts, for every voucher but a General Journal (held to {@link #unbalanced} with an administrator's
     * written reason) and the year-end close: a line on a control account must be on a member's account, so the member's ledger moves with it; and a
     * member's principal line (event 11) must use the account its type is linked to for that status (glcontrol), so the two ledgers reconcile.
     *
     * @param isControl  whether an account is a control account
     * @param linksFor   the accounts a member account's principal is linked to, by "class/type/status" (empty when none is linked)
     * @param names      account to its name, for the message
     * @return why the voucher may not be posted, or null
     */
    public static String postingProblem(List<Posting> lines, java.util.function.Predicate<String> isControl, java.util.function.Function<String, java.util.Set<String>> linksFor,
                                        Map<String, String> names) {
        for (Posting l : lines) {
            String account = l.account() == null ? "" : l.account().trim();
            if (!l.member()) {
                if (isControl.test(account))
                    return "Account " + named(account, names) + " is the control account of members' accounts, so it moves only with a member's account and nothing was posted."
                        + " Post it from the member's own screen (the teller window, a debit/credit memo or a loan adjustment); an administrator can make a General Journal"
                        + " with a written reason for an exception.";
                continue;
            }
            if (l.event() == null || l.event() != 11 || l.slc() == null || l.slt() == null || l.cts() == null) continue;
            java.util.Set<String> linked = linksFor.apply(l.slc() + "/" + l.slt() + "/" + l.cts());
            if (!linked.isEmpty() && !linked.contains(account))
                return "Account type " + l.slc() + "/" + l.slt() + " posts its principal to " + String.join(" or ", linked.stream().sorted().map((a) -> named(a, names)).toList())
                    + ", not to " + named(account, names) + ", so nothing was posted. Tell an administrator: the account type's ledger link (Settings > Products)"
                    + " and the account this screen chose must agree before it can be posted.";
        }
        return null;
    }

    private static String named(String account, Map<String, String> names) {
        String n = names.get(account);
        return n == null || n.isBlank() ? account : account + " (" + n + ")";
    }

    /** A journal line's effect on an account: debit positive, credit negative. */
    public record Effect(String account, BigDecimal amount) {}

    /** A group the journal leaves out of balance: its title, the accounts it touched and by how much the group moves. */
    public record Unbalanced(String group, List<String> accounts, BigDecimal net) {}

    /**
     * @param lines   the journal's lines
     * @param groupOf control account to its group (accounts not in it are ordinary accounts)
     * @param titles  group to its title ("Savings Deposit: SD - Regular, Kiddies")
     * @param names   account to its name
     */
    public static List<Unbalanced> unbalanced(List<Effect> lines, Map<String, String> groupOf, Map<String, String> titles, Map<String, String> names) {
        Map<String, BigDecimal> net = new LinkedHashMap<>();
        Map<String, List<String>> touched = new LinkedHashMap<>();
        for (Effect e : lines) {
            String g = groupOf.get(e.account());
            if (g == null) continue;
            net.merge(g, e.amount(), BigDecimal::add);
            List<String> t = touched.computeIfAbsent(g, (k) -> new ArrayList<>());
            String label = e.account() + (names.getOrDefault(e.account(), "").isBlank() ? "" : " " + names.get(e.account()));
            if (!t.contains(label)) t.add(label);
        }
        List<Unbalanced> out = new ArrayList<>();
        for (var e : net.entrySet()) {
            if (e.getValue().signum() != 0) out.add(new Unbalanced(titles.getOrDefault(e.getKey(), e.getKey()), List.copyOf(touched.get(e.getKey())), e.getValue()));
        }
        return out;
    }

    /** The sentence a refused journal gets, or null when it is allowed. */
    public static String problem(List<Unbalanced> unbalanced) {
        if (unbalanced.isEmpty()) return null;
        List<String> parts = new ArrayList<>();
        for (Unbalanced u : unbalanced) parts.add(String.join(", ", u.accounts()) + " (" + u.group() + ")");
        return "A journal cannot change the balance of a control account: " + String.join("; ", parts) + ". A journal changes the general ledger only, so "
            + "the members' accounts would no longer add up to it. To change members' balances use a debit/credit memo, which changes the member's account "
            + "and the control account together. A journal may only move amounts between control accounts of the same members' accounts (for example "
            + "from current to past due), so that they net to zero. An administrator can still make one with a written reason (an opening balance, an approved correction).";
    }
}

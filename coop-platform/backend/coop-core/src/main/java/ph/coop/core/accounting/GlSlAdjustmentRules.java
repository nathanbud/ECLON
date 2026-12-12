package ph.coop.core.accounting;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;

/**
 * The rules of a GL/SL adjustment (Back Office > GL/SL Adjustment), the controlled exception for a correction that must move a control account by
 * itself: what it must say, which lines it may have, and the reconciliation check. Pure, so it is tested on its own ({@code GlSlAdjustmentRulesTest}).
 * <p>
 * Why a control account's difference from its members moves only with the LEDGER lines on it: a MEMBER line changes the member's account and the
 * control account its type is linked to by the same amount, so the two still differ by what they differed by. A LEDGER line on a control account changes
 * the ledger alone. So the difference after posting is the difference now plus the LEDGER lines on the group's accounts.
 */
public final class GlSlAdjustmentRules {

    private GlSlAdjustmentRules() {}

    /** Why the exception is needed; every one also needs the authority and a written reason. */
    public enum Category {
        SL_GL_DIFFERENCE("Clear a difference between a control account and its members"),
        PRIOR_POSTING("Correct an earlier posting in both ledgers"),
        OPENING_BALANCE("Correct an opening balance"),
        OTHER("Other approved correction");

        public final String words;

        Category(String words) { this.words = words; }

        public static Category of(String s) {
            if (s == null) return null;
            try {
                return valueOf(s.trim().toUpperCase());
            } catch (IllegalArgumentException e) {
                return null;
            }
        }
    }

    /** The member accounts a MEMBER line may be on: loans, savings, time deposits and share capital. */
    public static final List<Integer> MEMBER_CLASSES = List.of(12, 22, 24, 31);

    /**
     * One line, + debit and - credit. MEMBER: on a member's account (client, class, type, number), its ledger account worked out from the type's link;
     * LEDGER: on a chart account.
     */
    public record Line(boolean member, Integer clientId, Integer slc, Integer typeCode, Integer refNo, String account, BigDecimal amount) {}

    /** A control account group's difference (ledger less members, debit positive) now and after the adjustment. */
    public record Figure(String group, String title, BigDecimal before, BigDecimal after) {
        public boolean widens() { return after.abs().compareTo(before.abs()) > 0; }
    }

    /** What is missing or wrong in the request itself, in the order a person fixes it. */
    public static List<String> problems(Category category, String authority, String reason, List<Line> lines, Predicate<String> isControl) {
        List<String> out = new ArrayList<>();
        if (category == null) out.add("Choose why the exception is needed.");
        if (authority == null || authority.trim().length() < 3) out.add("Give the authority for it: the board resolution or the approval's reference.");
        if (reason == null || reason.trim().length() < 20) out.add("Say why it is needed and how the difference arose (at least 20 characters).");
        if (lines.size() < 2) {
            out.add("An adjustment needs at least two lines.");
            return out;
        }
        int no = 0;
        BigDecimal total = BigDecimal.ZERO;
        for (Line l : lines) {
            no++;
            if (l.amount() == null || l.amount().signum() == 0) out.add("Line " + no + " has no amount.");
            else if (l.amount().scale() > 2 && l.amount().stripTrailingZeros().scale() > 2) out.add("Line " + no + " has more than two decimals.");
            else total = total.add(l.amount());
            if (l.member()) {
                if (l.clientId() == null || l.slc() == null || l.typeCode() == null || l.refNo() == null) out.add("Line " + no + ": choose the member's account.");
                else if (!MEMBER_CLASSES.contains(l.slc())) out.add("Line " + no + ": only loans, savings, time deposits and share capital can be adjusted here.");
            } else if (l.account() == null || l.account().isBlank()) out.add("Line " + no + ": choose the ledger account.");
        }
        if (total.signum() != 0) out.add("The debits and credits differ by " + total.abs().toPlainString() + "; they must be equal.");
        if (out.isEmpty() && lines.stream().noneMatch((l) -> !l.member() && isControl.test(l.account().trim())))
            out.add("No ledger line is on a control account, so this is not an exception: correct a member's savings or share capital with a Debit/Credit Memo,"
                + " a loan with a Loan Adjustment, and other accounts with a General Journal.");
        return out;
    }

    /** How much the LEDGER lines move each group's ledger side (debit positive); groups the lines do not touch are absent. */
    public static Map<String, BigDecimal> ledgerMoves(List<Line> lines, Map<String, String> groupOfAccount) {
        Map<String, BigDecimal> out = new java.util.LinkedHashMap<>();
        for (Line l : lines) {
            if (l.member() || l.account() == null || l.amount() == null) continue;
            String g = groupOfAccount.get(l.account().trim());
            if (g != null) out.merge(g, l.amount(), BigDecimal::add);
        }
        return out;
    }

    /** Why it may not go ahead because it widens a difference, or null. */
    public static String reconciliationProblem(List<Figure> figures) {
        List<String> worse = new ArrayList<>();
        for (Figure f : figures)
            if (f.widens()) worse.add(f.title() + " from " + f.before().abs().toPlainString() + " to " + f.after().abs().toPlainString());
        if (worse.isEmpty()) return null;
        return "It would widen the difference between the ledger and the members' accounts (" + String.join("; ", worse) + "), so it was not accepted."
            + " An exception may only bring a control account closer to its members: check the amounts and the side of each line against Reports > SL reconciliation.";
    }

    /** The figures as one line of text, kept with the posted adjustment. */
    public static String describe(List<Figure> figures) {
        List<String> parts = new ArrayList<>();
        for (Figure f : figures) parts.add(f.title() + ": difference " + f.before().toPlainString() + " before, " + f.after().toPlainString() + " after");
        String s = String.join("; ", parts);
        return s.length() > 2000 ? s.substring(0, 1997) + "..." : s;
    }

    /** Three different people: the maker, the approver and the person who posts. */
    public static String separation(String maker, String approver, String poster) {
        if (approver != null && approver.equalsIgnoreCase(maker)) return "The person who approves a GL/SL adjustment cannot be the person who made it.";
        if (poster != null && poster.equalsIgnoreCase(maker)) return "The person who posts a GL/SL adjustment cannot be the person who made it.";
        if (poster != null && approver != null && poster.equalsIgnoreCase(approver)) return "The person who posts a GL/SL adjustment cannot be the person who approved it.";
        return null;
    }
}

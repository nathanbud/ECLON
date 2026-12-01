package ph.coop.core.loan;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * How a new loan type's ledger accounts are set up the way this cooperative already sets up its others, learned from its own chart and links (nothing
 * about one cooperative's numbering is assumed for another). For each link a loan type needs:
 * <ul>
 *   <li>if most other types share one account (service fee, on the first cooperative), the new type uses it too;</li>
 *   <li>otherwise each type has its own account under one heading (principal by status, interest income, fines), so the new type gets a new account under
 *       that heading, numbered next and named the way its neighbours are ("Salary loan - current" gives "Emergency loan - current");</li>
 *   <li>with no other type to learn from, the administrator chooses the heading and the account is made under it.</li>
 * </ul>
 * And a guard: principal of one status may not post under the heading the cooperative uses for another status (a past-due account under LOANS - RESTRUCTURED).
 * Pure: the controller reads the chart and links and writes what is planned.
 */
final class LoanLinkPlanRules {

    private LoanLinkPlanRules() {}

    /** One link the plan covers: the kind of posting, the loan status for principal (11 to 14, else 99), and its words. */
    record Link(int event, int status, String label, String fallbackName) {
        String key() { return event + "/" + status; }
    }

    /** The links a loan type is set up with: principal in each status, interest paid, service fee and penalty. */
    static final List<Link> LINKS = List.of(
        new Link(11, 11, "Principal · Current", "{type} - current"),
        new Link(11, 12, "Principal · Past due", "{type} - past due"),
        new Link(11, 13, "Principal · In litigation", "{type} - in litigation"),
        new Link(11, 14, "Principal · Restructured", "{type} - restructured"),
        new Link(23, 99, "Interest paid (income)", "Interest income - {type}"),
        new Link(31, 99, "Service fee", "Service fee - {type}"),
        new Link(41, 99, "Penalty", "Fines - {type}"));

    /** The account another loan type uses for a link: its number, name, heading, and that type's name. */
    record Use(String account, String accountName, String heading, String typeName) {}

    /** What the plan does for one link. */
    enum Action { LINKED, SHARE, CREATE, CHOOSE }

    /** The plan for one link: SHARE uses {@code account}; CREATE makes {@code account} named {@code name} under {@code heading}; CHOOSE waits for a heading. */
    record Step(Link link, Action action, String account, String name, String heading) {}

    /** Balance side and payment class of a new link when no other loan type uses that kind of posting yet (the first cooperative's most common ones). */
    static final Map<Integer, int[]> DEFAULT_SETTINGS = Map.of(11, new int[] {1, 1}, 23, new int[] {2, 2}, 31, new int[] {4, 4}, 41, new int[] {2, 3});

    /**
     * Whether most loan types share one account for this link: the most used account is used by at least half of them, and by two or more. Returns that
     * account, or null when each type has its own.
     */
    static String sharedAccount(List<Use> uses) {
        if (uses.size() < 2) return null;
        Map.Entry<String, Long> top = mostCommon(uses.stream().map(Use::account).toList());
        return top != null && top.getValue() >= 2 && top.getValue() * 2 >= uses.size() ? top.getKey() : null;
    }

    /** The heading most of the other types' accounts for this link sit under, or null when there are none. */
    static String usualHeading(List<Use> uses) {
        Map.Entry<String, Long> top = mostCommon(uses.stream().map(Use::heading).filter((h) -> h != null && !h.isBlank()).toList());
        return top == null ? null : top.getKey();
    }

    /**
     * The name a new type's account gets: the way its neighbours are named, with the new type's name where theirs is. A neighbour whose name holds its type's
     * name ("Interest income - salary loan" for SALARY LOAN) gives the pattern "Interest income - {type}"; the most common pattern wins, else {@code fallback}.
     * The name is written in the case the pattern had it (lower case in "Interest income - salary loan", capitalised at the start of "Salary loan - current")
     * and kept within 50 characters, the chart's longest name.
     */
    static String accountName(List<Use> uses, String fallback, String newType) {
        List<String> patterns = new ArrayList<>();
        for (Use u : uses) {
            if (u.accountName() == null || u.typeName() == null || u.typeName().isBlank()) continue;
            String name = u.accountName().trim();
            int at = name.toLowerCase(Locale.ROOT).indexOf(u.typeName().trim().toLowerCase(Locale.ROOT));
            if (at < 0) continue;
            patterns.add(name.substring(0, at) + "{type}" + name.substring(at + u.typeName().trim().length()));
        }
        Map.Entry<String, Long> top = mostCommon(patterns);
        String pattern = top != null ? top.getKey() : fallback;
        String t = newType.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
        if (pattern.startsWith("{type}") && !t.isEmpty()) t = Character.toUpperCase(t.charAt(0)) + t.substring(1);
        String name = pattern.replace("{type}", t);
        return name.length() <= 50 ? name : name.substring(0, 50).trim();
    }

    /**
     * The next number under a heading, as the Chart of Accounts screen gives it: one more than the highest number of the usual length under it (the heading
     * followed by two digits when it has none), carrying on with one digit more when those run out; never one already in {@code taken}; null past 10 digits.
     */
    static String nextCode(String heading, Collection<String> children, Set<String> taken) {
        List<String> kids = children.stream().filter((c) -> c.startsWith(heading) && c.length() > heading.length() && c.chars().allMatch(Character::isDigit)).toList();
        int width = kids.isEmpty() ? 2 : mostCommon(kids.stream().map((k) -> k.length() - heading.length()).toList()).getKey();
        if (heading.length() + width > 10) return null;
        long n = kids.stream().filter((k) -> k.length() == heading.length() + width).mapToLong((k) -> Long.parseLong(k.substring(heading.length()))).max().orElse(0) + 1;
        for (int w = width; w <= width + 1 && heading.length() + w <= 10; w++) {
            for (; String.valueOf(n).length() <= w; n++) {
                String c = heading + String.format("%0" + w + "d", n);
                if (!taken.contains(c)) return c;
            }
        }
        return null;
    }

    /**
     * Why principal of {@code status} may not post to an account under {@code heading}, or null: the cooperative keeps another status's principal under that
     * heading ({@code headings}: the usual heading of each status, from the other loan types).
     */
    static String wrongHeading(int status, String account, String heading, Map<Integer, String> headings, Map<String, String> headingNames) {
        if (heading == null) return null;
        String own = headings.get(status);
        if (heading.equals(own)) return null;
        for (var e : headings.entrySet()) {
            if (e.getKey() != status && heading.equals(e.getValue())) {
                String where = own == null ? "" : " Principal " + statusWords(status) + " goes under " + own + (headingNames.get(own) == null ? "" : " " + headingNames.get(own)) + ".";
                return "Account " + account + " is under " + heading + (headingNames.get(heading) == null ? "" : " " + headingNames.get(heading)) + ", where this cooperative keeps principal "
                    + statusWords(e.getKey()) + ", so it cannot hold principal " + statusWords(status) + "." + where + " Choose an account under that heading; nothing was changed.";
            }
        }
        return null;
    }

    static String statusWords(int status) {
        return switch (status) {
            case 11 -> "while current";
            case 12 -> "past due";
            case 13 -> "in litigation";
            case 14 -> "restructured";
            default -> "of status " + status;
        };
    }

    private static <T> Map.Entry<T, Long> mostCommon(List<T> xs) {
        Map<T, Long> count = new HashMap<>();
        Map<T, Integer> first = new LinkedHashMap<>();
        for (int i = 0; i < xs.size(); i++) {
            count.merge(xs.get(i), 1L, Long::sum);
            first.putIfAbsent(xs.get(i), i);
        }
        // ties go to the one seen first, so the answer does not depend on the order of a hash map
        return count.entrySet().stream().max(Comparator.<Map.Entry<T, Long>>comparingLong(Map.Entry::getValue).thenComparing((e) -> -first.get(e.getKey()))).orElse(null);
    }
}

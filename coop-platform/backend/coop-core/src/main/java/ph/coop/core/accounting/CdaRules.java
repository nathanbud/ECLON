package ph.coop.core.accounting;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The CDA Revised Standard Chart of Accounts for Cooperatives (MC 2022-24) against a cooperative's own chart, with no database: whether a CDA code fits an
 * account's type, the code suggested for an account from its name and headings, and the statements laid out by CDA code. Used by {@link CdaChartController}.
 */
final class CdaRules {

    private CdaRules() {}

    /** One code of the circular's list; {@code heading} groups the codes under it and is never given to an account. */
    record Cda(String code, String title, String parent, boolean heading, int seq) {}

    /** The circular the list comes from, as shown on screens and statements. */
    static final String CIRCULAR = "CDA MC 2022-24, Revised Standard Chart of Accounts for Cooperatives";

    /**
     * Whether a CDA code may be given to an account of a type (coa.COAacct_type 1 assets, 2 liabilities, 3 equity, 4 revenues, 5 expenses): the code's first
     * digit is its CDA group, 1 to 3 for the same types, 4 for revenues, 5 (cost of goods sold), 6 (cost of services), 7 (expenses) and 9 (income tax) for
     * expenses, and 8 (other items: subsidies, gains and losses) for a revenue, an expense or an account of type 6, the other items below "Net Income Before
     * Other Items" in charts that keep them apart.
     */
    static boolean fits(String cdaCode, int type) {
        if (cdaCode == null || cdaCode.isEmpty()) return false;
        return switch (cdaCode.charAt(0)) {
            case '1' -> type == 1;
            case '2' -> type == 2;
            case '3' -> type == 3;
            case '4' -> type == 4;
            case '5', '6', '7', '9' -> type == 5;
            case '8' -> type == 4 || type == 5 || type == 6;
            default -> false;
        };
    }

    /** The CDA groups an account of a type may take, in words, for a refusal. */
    static String groupsFor(int type) {
        return switch (type) {
            case 1 -> "an asset code (1xxxx)";
            case 2 -> "a liability code (2xxxx)";
            case 3 -> "an equity code (3xxxx)";
            case 4 -> "a revenue code (4xxxx) or an other item (8xxxx)";
            case 5 -> "a cost or expense code (5xxxx, 6xxxx, 7xxxx or 9xxxx) or an other item (8xxxx)";
            case 6 -> "an other item (8xxxx): a subsidy, gain or loss";
            default -> "no CDA code: only asset, liability, equity, revenue, expense and other-item accounts take one";
        };
    }

    private static final Set<String> STOP = Set.of("and", "of", "the", "for", "on", "in", "to", "from", "a", "an", "at", "by", "with", "others", "other", "etc", "term");
    private static final Map<String, String> SAME = Map.ofEntries(
        Map.entry("int", "interest"), Map.entry("inv", "investment"), Map.entry("prop", "property"), Map.entry("bldg", "building"), Map.entry("ret", "retirement"),
        Map.entry("pay", "payable"), Map.entry("accts", "account"), Map.entry("acct", "account"), Map.entry("rental", "rent"), Map.entry("rentals", "rent"),
        Map.entry("st", "short"), Map.entry("lt", "long"), Map.entry("depn", "depreciation"), Map.entry("coop", "cooperative"), Map.entry("educ", "education"), Map.entry("pll", "allowance"),
        Map.entry("apll", "allowance"), Map.entry("receivables", "receivable"), Map.entry("savings", "saving"), Map.entry("loans", "loan"), Map.entry("expenses", "expense"),
        Map.entry("fees", "fee"), Map.entry("funds", "fund"), Map.entry("deposits", "deposit"), Map.entry("losses", "loss"), Map.entry("gains", "gain"),
        Map.entry("penalties", "penalty"), Map.entry("surcharges", "surcharge"), Map.entry("supplies", "supply"), Map.entry("salary", "salaries"), Map.entry("wage", "wages"));

    /** The words of a name that carry meaning: lower case, '&' as 'and', common short forms and plurals made one word, small words left out. */
    static Set<String> words(String text) {
        Set<String> out = new LinkedHashSet<>();
        if (text == null) return out;
        String t = text.toLowerCase().replace("&", " and ").replace("paid-up", "paid up").replaceAll("non[- ]current", "noncurrent")
            .replaceAll("\\bcib\\b", "cash bank").replaceAll("\\blti\\b", "long investment").replaceAll("\\bar\\b", "account receivable")
            .replaceAll("\\bacc\\.", "accumulated ").replaceAll("\\baccum\\b\\.?", "accumulated ").replaceAll("dep'?n\\b", "depreciation");
        // "dep" alone is a deposit ("dep for capital subscription") except beside "accumulated", where it is depreciation
        if (t.contains("accumulated")) t = t.replaceAll("\\bdep\\b", "depreciation");
        for (String w : t.split("[^a-z0-9]+")) {
            if (w.isEmpty() || STOP.contains(w) || w.chars().allMatch(Character::isDigit)) continue;
            String s = SAME.getOrDefault(w, w);
            if (s.startsWith("restruc")) s = "restructured";
            else if (s.startsWith("litig")) s = "litigation";
            else if (s.startsWith("improv")) s = "improvement";
            else if (s.startsWith("equip")) s = "equipment";
            else if (s.equals("off")) s = "office";
            if (s.length() > 4 && s.endsWith("ies") && !SAME.containsValue(s)) s = s.substring(0, s.length() - 3) + "y";
            else if (s.length() > 4 && s.endsWith("s") && !s.endsWith("ss") && !SAME.containsValue(s)) s = s.substring(0, s.length() - 1);
            out.add(s);
        }
        return out;
    }

    /** A suggested code and how well it matched (higher is better). */
    record Suggestion(Cda cda, double score) {}

    /** The list made ready for suggesting: each code's words, and how telling each word is (a word in few titles tells more than one in many). */
    static final class Index {
        private final List<Cda> list;
        private final List<Set<String>> words = new ArrayList<>();
        private final List<Set<String>> parentWords = new ArrayList<>();
        private final Map<String, Double> weight = new HashMap<>();

        Index(List<Cda> list) {
            this.list = list;
            Map<String, Integer> df = new HashMap<>();
            Map<String, String> titles = new HashMap<>();
            for (Cda c : list) titles.put(c.code(), c.title());
            for (Cda c : list) {
                Set<String> pw = words(c.parent() == null ? null : titles.get(c.parent()));
                pw.removeAll(words(c.title()));
                // the words that only name the class (assets, liabilities ...) are true of whole statements, so they tell nothing
                pw.removeAll(Set.of("asset", "liability", "equity", "revenue", "expense", "current", "noncurrent"));
                parentWords.add(pw);
                Set<String> w = words(c.title());
                words.add(w);
                if (!c.heading()) for (String x : w) df.merge(x, 1, Integer::sum);
            }
            int n = Math.max(1, (int) list.stream().filter((c) -> !c.heading()).count());
            for (var e : df.entrySet()) weight.put(e.getKey(), 1.0 + Math.log((double) n / e.getValue()));
        }

        double weight(String w) {
            return weight.getOrDefault(w, 1.0);
        }
    }

    static Suggestion suggest(String name, Collection<String> headings, int type, List<Cda> list) {
        return suggest(name, headings, type, new Index(list));
    }

    /**
     * The CDA code suggested for an account: among the codes that fit its type and are not headings, the one whose title shares the most with the account's
     * name (counted three times), with the names of the headings above it (once) and with the CDA heading over the code (half), each word weighed by how few
     * titles have it, less part of each word of the title matched by neither, so a close title wins over a loose one; ties go to the code earlier in the
     * circular. Short forms are read out ("accum. dep'n", "inv prop", "ST", "LT"), and an investment that is not property or a stake in another entity is
     * taken as a financial asset. Null when no word of the account's own name matches any code.
     */
    static Suggestion suggest(String name, Collection<String> headings, int type, Index index) {
        Set<String> own = words(name);
        // an investment that is not in property, a subsidiary, an associate or a joint venture is a financial asset (bank deposits, bonds, shares in federations)
        if (type == 1 && own.contains("investment") && !own.contains("property") && !own.contains("subsidiary") && !own.contains("associate") && !own.contains("joint")) {
            own.add("financial");
            own.add("asset");
        }
        // office furniture, fixtures and equipment are the circular's FFE
        if (own.contains("office") || own.contains("furniture") || own.contains("fixture")) own.add("ffe");
        Set<String> above = new LinkedHashSet<>();
        for (String h : headings) above.addAll(words(h));
        // "current" in a heading (CURRENT LIABILITIES) is true of everything under it, so it tells nothing; in the account's own name it does
        above.remove("current");
        above.remove("noncurrent");
        Suggestion best = null;
        for (int i = 0; i < index.list.size(); i++) {
            Cda c = index.list.get(i);
            if (c.heading() || !fits(c.code(), type)) continue;
            double hitOwn = 0;
            double hitAbove = 0;
            double missed = 0;
            for (String w : index.words.get(i)) {
                double wt = index.weight(w);
                if (own.contains(w)) hitOwn += wt;
                else if (above.contains(w)) hitAbove += wt;
                else missed += wt;
            }
            if (hitOwn == 0) continue;
            // the CDA heading over the code counts a little too (Other Financial Assets Long Term tells a long-term investment from a short-term one)
            double hitParent = 0;
            for (String w : index.parentWords.get(i)) if (own.contains(w) || above.contains(w)) hitParent += index.weight(w);
            double score = 3.0 * hitOwn + hitAbove + 0.5 * hitParent - 0.6 * missed;
            if (best == null || score > best.score() + 1e-9 || (Math.abs(score - best.score()) < 1e-9 && c.seq() < best.cda().seq())) best = new Suggestion(c, score);
        }
        return best;
    }

    // ---- statements in the CDA layout ----

    /** One of the cooperative's accounts with its type, its CDA code (own or from a heading above; null when none fits) and its net (debit positive). */
    record Account(String code, String name, int type, String cdaCode, BigDecimal net) {}

    /** A line of a CDA statement: a CDA heading (with the total of the codes under it) or code (with its accounts), or an account with no CDA code yet. */
    record Line(String code, String title, int depth, boolean heading, BigDecimal amount, List<String> accounts, boolean unmapped) {}

    /** A part of a statement (Assets, Revenue, Cost of Services ...) with its lines in the circular's order and its total. */
    record Section(String code, String title, List<Line> lines, BigDecimal total) {}

    /**
     * One part of a statement: every account whose CDA code falls under the CDA group {@code top} (10000, 40000 ...), added up by code and shown under the
     * circular's headings, then, as "Not yet given a CDA code", every account of {@code unmappedType} with none (so the totals still agree with the books).
     * {@code creditPositive} shows credit balances as positive (liabilities, equity, revenue, other items). Lines that come to zero are left out.
     */
    static Section section(String top, List<Cda> list, Collection<Account> accounts, boolean creditPositive, int unmappedType) {
        Map<String, Cda> byCode = new HashMap<>();
        for (Cda c : list) byCode.put(c.code(), c);
        Map<String, BigDecimal> own = new HashMap<>();
        Map<String, List<String>> who = new HashMap<>();
        List<Line> unmapped = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        for (Account a : accounts) {
            if (a.net() == null || a.net().signum() == 0) continue;
            BigDecimal amt = creditPositive ? a.net().negate() : a.net();
            if (a.cdaCode() != null && byCode.containsKey(a.cdaCode())) {
                if (!top.equals(root(a.cdaCode(), byCode))) continue;
                own.merge(a.cdaCode(), amt, BigDecimal::add);
                who.computeIfAbsent(a.cdaCode(), (k) -> new ArrayList<>()).add(a.code());
                total = total.add(amt);
            } else if (a.type() == unmappedType) {
                unmapped.add(new Line(a.code(), a.name(), 1, false, amt, List.of(a.code()), true));
                total = total.add(amt);
            }
        }
        // each code's amount with everything under it
        Map<String, BigDecimal> rolled = new HashMap<>();
        for (var e : own.entrySet()) {
            for (String c = e.getKey(); c != null; c = byCode.get(c) == null ? null : byCode.get(c).parent()) rolled.merge(c, e.getValue(), BigDecimal::add);
        }
        List<Line> lines = new ArrayList<>();
        for (Cda c : list) {
            if (c.code().equals(top) || !top.equals(root(c.code(), byCode))) continue;
            BigDecimal v = rolled.get(c.code());
            if (v == null || v.signum() == 0) continue;
            lines.add(new Line(c.code(), c.title(), depth(c.code(), top, byCode), c.heading(), v, c.heading() ? List.of() : who.getOrDefault(c.code(), List.of()), false));
        }
        unmapped.sort((x, y) -> x.code().compareTo(y.code()));
        lines.addAll(unmapped);
        Cda t = byCode.get(top);
        return new Section(top, t == null ? top : t.title(), lines, total);
    }

    /** The top group (10000, 20000 ...) a code is under. */
    static String root(String code, Map<String, Cda> byCode) {
        String c = code;
        for (int i = 0; i < 10; i++) {
            Cda x = byCode.get(c);
            if (x == null || x.parent() == null) return c;
            c = x.parent();
        }
        return c;
    }

    private static int depth(String code, String top, Map<String, Cda> byCode) {
        int d = 0;
        for (String c = code; c != null && !c.equals(top) && d < 10; c = byCode.get(c) == null ? null : byCode.get(c).parent()) d++;
        return Math.max(1, d);
    }
}

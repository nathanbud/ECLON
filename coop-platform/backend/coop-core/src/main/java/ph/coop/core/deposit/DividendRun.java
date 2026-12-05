package ph.coop.core.deposit;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.core.config.Policies;

/**
 * Works out the annual dividend and patronage refund (documentation/dividend-map.md). Read only: it returns what the old system would credit each member.
 * Fitted on the real February 2026 run (25,165 of 25,189 members to the cent):
 * the dividend is the rate (8% in 2026) of the average of the 12 month-end paid-up share capital balances of the year before the cut-off, and the patronage refund
 * is the rate (8.23%) of the loan interest, service fees and event 24 charges paid in that year, each rounded half up. Everyone with a total above zero is included.
 * What is left after the mutual benefit and hospitalization amounts (typed by the accountant, the old rule for them is not known) goes to the member's first active savings
 * account, or to the paid-up share capital when there is none.
 */
@Component
public class DividendRun {

    public static final int ACTIVE = 15;

    /** What the accountant types: the two rates in percent, the insurance amounts every member gets, and the members who get something else. */
    public record Params(BigDecimal dividendRate, BigDecimal patronageRate, BigDecimal mutualBenefit, BigDecimal hospitalization, List<MemberAmounts> overrides,
                         BigDecimal iscAllocation, BigDecimal prAllocation, BigDecimal netSurplus, List<Statutory> statutory, String approvalRef) {
        /** The rates typed in by the accountant, as the old system was run. */
        public Params(BigDecimal dividendRate, BigDecimal patronageRate, BigDecimal mutualBenefit, BigDecimal hospitalization, List<MemberAmounts> overrides) {
            this(dividendRate, patronageRate, mutualBenefit, hospitalization, overrides, null, null, null, null, null);
        }

        /**
         * Whether the rates come from the amounts the general assembly allocated (the specification's method: rate = allocation / total average share capital, and
         * allocation / total qualified patronage) instead of being typed.
         */
        public boolean fromAllocation() {
            return iscAllocation != null || prAllocation != null;
        }
    }

    /** A statutory fund taken out of the net surplus before distribution (reserve, education and training, and so on), by name and percent. The percents are typed, not built in. */
    public record Statutory(String name, BigDecimal percent) {}

    /** A member's own insurance amounts; a null amount keeps the standard one. */
    public record MemberAmounts(int clientId, BigDecimal mutualBenefit, BigDecimal hospitalization) {}

    /** One credit to a member's account: class, type, reference, general ledger account and the amount. */
    public record Credit(int clientId, int slc, int typeCode, int refNo, String kind, BigDecimal amount) {}

    public record Held(int clientId, BigDecimal total, String reason) {}

    public record Member(int clientId, BigDecimal dividend, BigDecimal refund, BigDecimal total, BigDecimal mutualBenefit, BigDecimal hospitalization, BigDecimal rest,
                         BigDecimal averageShareMonth, BigDecimal qualifiedPatronage) {}

    /**
     * Who takes part and what counts, from the settings (ecis_distribution_policy). {@code patronageEvents}: the loan ledger events whose payments are qualified
     * patronage. A null set means everyone: {@code eligibleStatuses} (member statuses that take part at all), {@code iscTypes} (member types earning interest on
     * share capital), {@code prTypes} (member types earning a patronage refund). Below {@code minAverageShare} average share-month, no interest on share capital.
     */
    public record Policy(List<Integer> patronageEvents, java.util.Set<Integer> eligibleStatuses, java.util.Set<Integer> iscTypes, java.util.Set<Integer> prTypes, BigDecimal minAverageShare) {
        /** What the old system did in its 2026 run: loan interest paid (23), interest earned (24) and service fees (31); everyone with something to receive. */
        public static final Policy OLD_SYSTEM = new Policy(List.of(23, 24, 31), null, null, null, BigDecimal.ZERO);

        boolean filters() {
            return eligibleStatuses != null || iscTypes != null || prTypes != null;
        }
    }

    /**
     * The run. {@code excluded}: members the settings leave out, with what they would have received at these rates. {@code patronageByEvent}: the qualified patronage
     * of the members who earn a refund, by loan event, and {@code patronageMembers} how many paid each.
     */
    public record Plan(LocalDate cutoff, int year, Params params, List<Member> members, List<Credit> credits, List<Held> held,
                       BigDecimal totalAverageShareMonth, BigDecimal totalQualifiedPatronage, BigDecimal dividendRate, BigDecimal patronageRate,
                       Policy policy, List<Held> excluded, Map<Integer, BigDecimal> patronageByEvent, Map<Integer, Integer> patronageMembers) {}

    private final JdbcTemplate jdbc;
    private final Policies policies;

    DividendRun(JdbcTemplate jdbc, Policies policies) {
        this.jdbc = jdbc;
        this.policies = policies;
    }

    /** The ledger account the members' interest on share capital and patronage refund are credited to and paid from (Settings > System > Policies). */
    public String fundAccount(String what) {
        return policies.account(Policies.DIVIDEND_FUND, what);
    }

    private static boolean any(BigDecimal standard, List<MemberAmounts> overrides, boolean mutual) {
        if (standard != null && standard.signum() > 0) return true;
        if (overrides == null) return false;
        return overrides.stream().anyMatch((o) -> { BigDecimal v = mutual ? o.mutualBenefit() : o.hospitalization(); return v != null && v.signum() > 0; });
    }

    /** The year the run covers: the calendar year before the cut-off. */
    public static int periodYear(LocalDate cutoff) {
        return cutoff.getYear() - 1;
    }

    /** Dividend: the rate in percent of the average of the twelve month-end balances, whose sum is {@code sumOfMonthEnds}. */
    public static BigDecimal dividend(BigDecimal sumOfMonthEnds, BigDecimal ratePercent) {
        return sumOfMonthEnds.multiply(ratePercent).divide(new BigDecimal("1200"), 2, RoundingMode.HALF_UP);
    }

    /** Patronage refund: the rate in percent of the loan interest, service fees and charges paid in the year. */
    public static BigDecimal refund(BigDecimal paid, BigDecimal ratePercent) {
        return paid.multiply(ratePercent).divide(new BigDecimal("100"), 2, RoundingMode.HALF_UP);
    }

    /** The sum of the balances at the end of each month of {@code year}: {@code opening} before 1 January plus the dated movements. */
    public static BigDecimal sumOfMonthEnds(BigDecimal opening, List<Movement> moves, int year) {
        BigDecimal[] inMonth = new BigDecimal[13];
        for (int i = 0; i < 13; i++) inMonth[i] = BigDecimal.ZERO;
        for (Movement m : moves) {
            if (m.date().getYear() == year) inMonth[m.date().getMonthValue()] = inMonth[m.date().getMonthValue()].add(m.amount());
        }
        BigDecimal balance = opening, sum = BigDecimal.ZERO;
        for (int month = 1; month <= 12; month++) {
            balance = balance.add(inMonth[month]);
            sum = sum.add(balance);
        }
        return sum;
    }

    public record Movement(LocalDate date, BigDecimal amount) {}

    /** Splits a member's total: mutual benefit first, then hospitalization (each only when the member has that account), the rest to savings or share capital. */
    public static BigDecimal[] split(BigDecimal total, BigDecimal mutualBenefit, boolean hasMutualBenefit, BigDecimal hospitalization, boolean hasHospitalization) {
        BigDecimal m = hasMutualBenefit ? mutualBenefit.min(total) : BigDecimal.ZERO;
        BigDecimal h = hasHospitalization ? hospitalization.min(total.subtract(m)) : BigDecimal.ZERO;
        return new BigDecimal[] {m, h, total.subtract(m).subtract(h)};
    }

    /** What is left of the net surplus for distribution once the statutory funds are set aside. */
    public static BigDecimal available(BigDecimal netSurplus, List<Statutory> statutory) {
        BigDecimal pct = BigDecimal.ZERO;
        if (statutory != null) for (Statutory x : statutory) pct = pct.add(x.percent() == null ? BigDecimal.ZERO : x.percent());
        return netSurplus.subtract(netSurplus.multiply(pct).divide(new BigDecimal("100"), 2, RoundingMode.HALF_UP));
    }

    /** The rate in percent that spreads {@code allocation} over {@code base}: allocation / base, to ten decimals. Zero when there is nothing to spread it over. */
    public static BigDecimal rateFor(BigDecimal allocation, BigDecimal base) {
        if (allocation == null || base == null || base.signum() <= 0) return BigDecimal.ZERO;
        return allocation.multiply(new BigDecimal("100")).divide(base, 10, RoundingMode.HALF_UP);
    }

    private static List<String> allocationProblems(Params p) {
        List<String> out = new ArrayList<>();
        if (p.iscAllocation() != null && p.iscAllocation().signum() < 0) out.add("The interest on share capital allocation cannot be negative.");
        if (p.prAllocation() != null && p.prAllocation().signum() < 0) out.add("The patronage refund allocation cannot be negative.");
        if (p.netSurplus() == null || p.netSurplus().signum() <= 0) out.add("Give the approved net surplus: nothing is distributed without one.");
        if (p.approvalRef() == null || p.approvalRef().isBlank()) out.add("Give the general assembly resolution that approved the allocation (its number or date).");
        BigDecimal pct = BigDecimal.ZERO;
        if (p.statutory() != null) {
            for (Statutory x : p.statutory()) {
                if (x.name() == null || x.name().isBlank()) out.add("Every statutory fund needs a name.");
                if (x.percent() == null || x.percent().signum() < 0 || x.percent().compareTo(new BigDecimal("100")) > 0) out.add("The percent of " + (x.name() == null ? "a statutory fund" : x.name()) + " must be between 0 and 100.");
                else pct = pct.add(x.percent());
            }
        }
        if (pct.compareTo(new BigDecimal("100")) > 0) out.add("The statutory funds add up to more than 100 percent of the net surplus.");
        if (out.isEmpty()) {
            BigDecimal allocated = (p.iscAllocation() == null ? BigDecimal.ZERO : p.iscAllocation()).add(p.prAllocation() == null ? BigDecimal.ZERO : p.prAllocation());
            BigDecimal available = available(p.netSurplus(), p.statutory());
            if (allocated.compareTo(available) > 0) out.add("The allocations (" + allocated.toPlainString() + ") are more than what is left of the net surplus after the statutory funds (" + available.toPlainString() + ").");
        }
        return out;
    }

    /** The problems with what was typed, empty when it can be used. */
    public static List<String> problems(Params p) {
        List<String> out = new ArrayList<>();
        if (p == null) { out.add("Give the rates and amounts."); return out; }
        if (p.fromAllocation()) out.addAll(allocationProblems(p));
        if (!p.fromAllocation() && (p.dividendRate() == null || p.dividendRate().signum() < 0 || p.dividendRate().compareTo(new BigDecimal("100")) > 0)) out.add("The dividend rate must be between 0 and 100 percent.");
        if (!p.fromAllocation() && (p.patronageRate() == null || p.patronageRate().signum() < 0 || p.patronageRate().compareTo(new BigDecimal("100")) > 0)) out.add("The patronage refund rate must be between 0 and 100 percent.");
        // The two insurance amounts are the second step, after the dividend and refund are known: left empty, nothing is directed to them and it all goes to savings or share capital.
        if (p.mutualBenefit() != null && p.mutualBenefit().signum() < 0) out.add("The mutual benefit amount cannot be negative.");
        if (p.hospitalization() != null && p.hospitalization().signum() < 0) out.add("The hospitalization amount cannot be negative.");
        if (p.overrides() != null) {
            for (MemberAmounts o : p.overrides()) {
                if ((o.mutualBenefit() != null && o.mutualBenefit().signum() < 0) || (o.hospitalization() != null && o.hospitalization().signum() < 0)) out.add("Member " + o.clientId() + ": an insurance amount cannot be negative.");
            }
        }
        return out;
    }

    private static int[] first(Map<Integer, int[]> map, int client) {
        return map.get(client);
    }

    public Plan plan(int branch, LocalDate cutoff, Params params) {
        return plan(branch, cutoff, params, Policy.OLD_SYSTEM);
    }

    public Plan plan(int branch, LocalDate cutoff, Params params, Policy policy) {
        List<String> bad = problems(params);
        if (!bad.isEmpty()) throw new IllegalArgumentException(String.join(" ", bad));
        int year = periodYear(cutoff);
        int shareType = policies.type(Policies.PAID_UP_SHARE_TYPE, "the dividend run (it averages each member's paid-up share capital)");
        // the insurance funds are needed only when an amount for them is typed
        int mutualType = any(params.mutualBenefit(), params.overrides(), true) ? policies.type(Policies.MUTUAL_BENEFIT_TYPE, "the mutual benefit share of the dividends") : -1;
        int hospitalType = any(params.hospitalization(), params.overrides(), false) ? policies.type(Policies.HOSPITALIZATION_TYPE, "the hospitalization share of the dividends") : -1;
        LocalDate jan1 = LocalDate.of(year, 1, 1), dec31 = LocalDate.of(year, 12, 31);

        Map<Integer, BigDecimal> opening = new HashMap<>();
        jdbc.query("""
                SELECT SL_CLIENTID, -SUM(AMT) FROM sldtl WHERE SL_BRCODE = ? AND SLC_CODE = 31 AND SLT_CODE = ? AND SLE_CODE = 11 AND TR_DATE < ? GROUP BY SL_CLIENTID
                """, rs -> { opening.put(rs.getInt(1), rs.getBigDecimal(2)); }, branch, shareType, jan1);
        Map<Integer, List<Movement>> moves = new HashMap<>();
        jdbc.query("""
                SELECT SL_CLIENTID, TR_DATE, -AMT FROM sldtl WHERE SL_BRCODE = ? AND SLC_CODE = 31 AND SLT_CODE = ? AND SLE_CODE = 11 AND TR_DATE >= ? AND TR_DATE <= ?
                """, rs -> { moves.computeIfAbsent(rs.getInt(1), k -> new ArrayList<>()).add(new Movement(rs.getDate(2).toLocalDate(), rs.getBigDecimal(3))); },
            branch, shareType, jan1, dec31);
        // qualified patronage: what each member paid on their loans in the year, for the loan events the settings count, kept by event
        Map<Integer, BigDecimal> paid = new HashMap<>();
        Map<Integer, Map<Integer, BigDecimal>> paidByEvent = new HashMap<>();
        List<Integer> events = policy.patronageEvents() == null ? List.of() : policy.patronageEvents();
        if (!events.isEmpty()) {
            List<Object> args = new ArrayList<>(List.of(branch, jan1, dec31));
            args.addAll(events);
            jdbc.query("SELECT SL_CLIENTID, SLE_CODE, -SUM(AMT) FROM sldtl WHERE SL_BRCODE = ? AND SLC_CODE = 12 AND TR_DATE >= ? AND TR_DATE <= ? AND SLE_CODE IN ("
                    + String.join(", ", java.util.Collections.nCopies(events.size(), "?")) + ") GROUP BY SL_CLIENTID, SLE_CODE",
                rs -> {
                    paid.merge(rs.getInt(1), rs.getBigDecimal(3), BigDecimal::add);
                    paidByEvent.computeIfAbsent(rs.getInt(1), k -> new HashMap<>()).merge(rs.getInt(2), rs.getBigDecimal(3), BigDecimal::add);
                }, args.toArray());
        }
        // each member's status and type, only when the settings choose by them
        Map<Integer, int[]> kind = new HashMap<>();
        if (policy.filters()) {
            jdbc.query("SELECT ClientID, COALESCE(AccountStatus, 0), COALESCE(ClientType, 0) FROM client WHERE ClientIDBrCode = ?",
                rs -> { kind.put(rs.getInt(1), new int[] {rs.getInt(2), rs.getInt(3)}); }, branch);
        }

        // each member's first account of the kinds that can be credited
        Map<Integer, int[]> savings = new HashMap<>(), shares = new HashMap<>(), mutual = new HashMap<>(), hospital = new HashMap<>();
        jdbc.query("SELECT ClientIDSD, SDSLT_CODE, SDREF_NO FROM sd WHERE SDBR_CODE = ? AND SDSLC_CODE = 22 AND SDSTATUS = ? ORDER BY SDSLT_CODE, SDREF_NO",
            rs -> { savings.putIfAbsent(rs.getInt(1), new int[] {rs.getInt(2), rs.getInt(3)}); }, branch, ACTIVE);
        jdbc.query("SELECT ClientIDSC, SCSLT_CODE, SCREF_NO FROM sc WHERE SCBR_CODE = ? AND SCSLC_CODE = 31 AND SCSLT_CODE = ? AND SCSTATUS = ? ORDER BY SCREF_NO",
            rs -> { shares.putIfAbsent(rs.getInt(1), new int[] {rs.getInt(2), rs.getInt(3)}); }, branch, shareType, ACTIVE);
        jdbc.query("SELECT MCLIENTID, MSLT_CODE, MREF_NO FROM slmastersum WHERE MBR_CODE = ? AND MSLC_CODE = 29 AND MSLT_CODE IN (?, ?) ORDER BY MREF_NO",
            rs -> { (rs.getInt(2) == mutualType ? mutual : hospital).putIfAbsent(rs.getInt(1), new int[] {rs.getInt(2), rs.getInt(3)}); }, branch, mutualType, hospitalType);

        Map<Integer, MemberAmounts> over = new HashMap<>();
        if (params.overrides() != null) for (MemberAmounts o : params.overrides()) over.put(o.clientId(), o);

        java.util.Set<Integer> ids = new java.util.TreeSet<>();
        ids.addAll(opening.keySet());
        ids.addAll(moves.keySet());
        ids.addAll(paid.keySet());

        // Each member's twelve month-end balances added up, and what they paid in qualifying loan charges; who may earn each. The averages and the totals over the
        // members who may earn are what the rates are worked from.
        Map<Integer, BigDecimal> monthEnds = new HashMap<>();
        Map<Integer, String> iscOut = new HashMap<>(), prOut = new HashMap<>();
        BigDecimal minAverage = policy.minAverageShare() == null ? BigDecimal.ZERO : policy.minAverageShare();
        BigDecimal totalSums = BigDecimal.ZERO, totalPatronage = BigDecimal.ZERO;
        for (int client : ids) {
            BigDecimal sum = sumOfMonthEnds(opening.getOrDefault(client, BigDecimal.ZERO), moves.getOrDefault(client, List.of()), year);
            monthEnds.put(client, sum);
            int[] k = kind.get(client);
            String whole = policy.eligibleStatuses() != null && (k == null || !policy.eligibleStatuses().contains(k[0])) ? "member status " + (k == null ? "unknown" : k[0]) + " does not take part" : null;
            String isc = whole != null ? whole
                : policy.iscTypes() != null && (k == null || !policy.iscTypes().contains(k[1])) ? "member type " + (k == null ? "unknown" : k[1]) + " earns no interest on share capital"
                : minAverage.signum() > 0 && sum.divide(new BigDecimal("12"), 2, RoundingMode.HALF_UP).compareTo(minAverage) < 0 ? "average share-month below " + minAverage.toPlainString() : null;
            String pr = whole != null ? whole
                : policy.prTypes() != null && (k == null || !policy.prTypes().contains(k[1])) ? "member type " + (k == null ? "unknown" : k[1]) + " earns no patronage refund" : null;
            if (isc != null) iscOut.put(client, isc);
            if (pr != null) prOut.put(client, pr);
            if (isc == null && sum.signum() > 0) totalSums = totalSums.add(sum);
            BigDecimal pa = paid.getOrDefault(client, BigDecimal.ZERO);
            if (pr == null && pa.signum() > 0) totalPatronage = totalPatronage.add(pa);
        }
        BigDecimal totalAverage = totalSums.divide(new BigDecimal("12"), 2, RoundingMode.HALF_UP);
        BigDecimal dividendRate = params.fromAllocation() ? rateFor(params.iscAllocation(), totalAverage) : params.dividendRate();
        BigDecimal patronageRate = params.fromAllocation() ? rateFor(params.prAllocation(), totalPatronage) : params.patronageRate();
        if (params.fromAllocation()) {
            if (params.iscAllocation() != null && params.iscAllocation().signum() > 0 && totalAverage.signum() <= 0) throw new IllegalArgumentException("No member has share capital in " + year + ", so the interest on share capital allocation cannot be spread.");
            if (params.prAllocation() != null && params.prAllocation().signum() > 0 && totalPatronage.signum() <= 0) throw new IllegalArgumentException("No member paid qualifying loan charges in " + year + ", so the patronage refund allocation cannot be spread.");
        }
        List<Member> members = new ArrayList<>();
        List<Credit> credits = new ArrayList<>();
        List<Held> held = new ArrayList<>();
        List<Held> excluded = new ArrayList<>();
        Map<Integer, BigDecimal> byEvent = new java.util.TreeMap<>();
        Map<Integer, Integer> eventMembers = new java.util.TreeMap<>();
        for (int client : ids) {
            BigDecimal wouldDiv = dividend(monthEnds.get(client), dividendRate);
            BigDecimal wouldRef = refund(paid.getOrDefault(client, BigDecimal.ZERO), patronageRate);
            BigDecimal div = iscOut.containsKey(client) ? BigDecimal.ZERO : wouldDiv;
            BigDecimal ref = prOut.containsKey(client) ? BigDecimal.ZERO : wouldRef;
            BigDecimal lost = wouldDiv.subtract(div).max(BigDecimal.ZERO).add(wouldRef.subtract(ref).max(BigDecimal.ZERO));
            if (lost.signum() > 0) {
                String why = iscOut.containsKey(client) && wouldDiv.signum() > 0 ? iscOut.get(client) : prOut.get(client);
                excluded.add(new Held(client, lost, why));
            }
            BigDecimal total = div.add(ref);
            if (total.signum() <= 0) continue;
            MemberAmounts o = over.get(client);
            BigDecimal mbf = o != null && o.mutualBenefit() != null ? o.mutualBenefit() : params.mutualBenefit() == null ? BigDecimal.ZERO : params.mutualBenefit();
            BigDecimal habp = o != null && o.hospitalization() != null ? o.hospitalization() : params.hospitalization() == null ? BigDecimal.ZERO : params.hospitalization();
            BigDecimal[] s = split(total, mbf, first(mutual, client) != null, habp, first(hospital, client) != null);
            int[] home = first(savings, client) != null ? first(savings, client) : first(shares, client);
            boolean toSavings = first(savings, client) != null;
            if (s[2].signum() > 0 && home == null) {
                held.add(new Held(client, total, "the member has no active savings or share capital account to credit"));
                continue;
            }
            members.add(new Member(client, div, ref, total, s[0], s[1], s[2], monthEnds.get(client).divide(new BigDecimal("12"), 2, RoundingMode.HALF_UP), paid.getOrDefault(client, BigDecimal.ZERO)));
            if (ref.signum() > 0) {
                for (Map.Entry<Integer, BigDecimal> e : paidByEvent.getOrDefault(client, Map.of()).entrySet()) {
                    byEvent.merge(e.getKey(), e.getValue(), BigDecimal::add);
                    if (e.getValue().signum() != 0) eventMembers.merge(e.getKey(), 1, Integer::sum);
                }
            }
            if (s[0].signum() > 0) { int[] a = first(mutual, client); credits.add(new Credit(client, 29, a[0], a[1], "MUTUAL_BENEFIT", s[0])); }
            if (s[1].signum() > 0) { int[] a = first(hospital, client); credits.add(new Credit(client, 29, a[0], a[1], "HOSPITALIZATION", s[1])); }
            if (s[2].signum() > 0) credits.add(new Credit(client, toSavings ? 22 : 31, home[0], home[1], toSavings ? "SAVINGS" : "SHARE_CAPITAL", s[2]));
        }
        return new Plan(cutoff, year, params, members, credits, held, totalAverage, totalPatronage, dividendRate, patronageRate, policy, excluded, byEvent, eventMembers);
    }
}

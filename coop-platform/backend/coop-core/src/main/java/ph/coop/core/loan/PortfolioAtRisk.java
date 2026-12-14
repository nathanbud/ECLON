package ph.coop.core.loan;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Portfolio at Risk as CDA Memorandum Circular 2024-07 (Guidelines Governing the Operations of Cooperatives Engaged in Credit Services) defines it: the
 * outstanding balance of the loans with at least one day of missed payment over the total loans outstanding (Art. I sec. 4), past-due loans aged by PAR
 * (Art. V sec. 1), the allowance for probable losses on loans booked on PAR with a 30-day grace period (Art. V sec. 4), and the DOSRI loans reported to
 * the Board, with the officers' delinquency over 60 days that the Board must act on (Art. IV sec. 1). A loan's whole outstanding balance is at risk once
 * its oldest unpaid instalment is late, not only the instalments missed. Pure: the loans come aged by {@link LoanAging}.
 */
public final class PortfolioAtRisk {

    private PortfolioAtRisk() {}

    /** The aging buckets, in order ({@link LoanAging#bucket}). */
    public static final List<String> BUCKETS = List.of("CURRENT", "1-30", "31-60", "61-90", "91-180", "181-365", "OVER-365");

    static final Map<String, String> LABELS = Map.of("CURRENT", "Current", "1-30", "1 to 30 days", "31-60", "31 to 60 days", "61-90", "61 to 90 days",
        "91-180", "91 to 180 days", "181-365", "181 to 365 days", "OVER-365", "Over 365 days");

    /** The grace period of the allowance: loans this many days late or fewer are past due but not yet counted in PAR 30. */
    public static final int GRACE_DAYS = 30;
    /** Officers' delinquency the Board must act on (Art. IV sec. 1.4). */
    public static final int DOSRI_DAYS = 60;

    /** One open loan; {@code dosri} is the member's DOSRI tag in words, null for none. */
    public record Loan(int clientId, String name, int typeCode, String typeName, int refNo, BigDecimal outstanding, BigDecimal pastDuePrincipal, long daysPastDue,
                       LocalDate pastDueSince, String bucket, String dosri) {}

    /** {@code rate} is the percent chosen for the bucket (null for current loans); {@code allowance} the outstanding times it. */
    public record Bucket(String bucket, String label, int loans, BigDecimal outstanding, BigDecimal share, BigDecimal rate, BigDecimal allowance) {}

    public record Ratio(int loans, BigDecimal outstanding, int pastDueLoans, BigDecimal par1, BigDecimal par1Ratio, BigDecimal par30, BigDecimal par30Ratio) {}

    public record ByType(int typeCode, String name, Ratio ratio) {}

    public record Dosri(Ratio ratio, List<Loan> over60) {}

    /** {@code ratesChosen}: at least one bucket's allowance rate is above 0. */
    public record Result(Ratio total, BigDecimal pastDuePrincipal, List<Bucket> buckets, List<ByType> types, Dosri dosri, List<Loan> pastDue,
                         BigDecimal allowanceRequired, boolean ratesChosen) {}

    static BigDecimal pct(BigDecimal part, BigDecimal whole) {
        return whole.signum() == 0 ? BigDecimal.ZERO.setScale(2) : part.multiply(BigDecimal.valueOf(100)).divide(whole, 2, RoundingMode.HALF_UP);
    }

    static Ratio ratio(List<Loan> loans) {
        BigDecimal total = BigDecimal.ZERO, par1 = BigDecimal.ZERO, par30 = BigDecimal.ZERO;
        int late = 0;
        for (Loan l : loans) {
            total = total.add(l.outstanding());
            if (l.daysPastDue() >= 1) {
                late++;
                par1 = par1.add(l.outstanding());
            }
            if (l.daysPastDue() > GRACE_DAYS) par30 = par30.add(l.outstanding());
        }
        return new Ratio(loans.size(), total, late, par1, pct(par1, total), par30, pct(par30, total));
    }

    /** {@code rates}: the allowance percent per bucket (keys of {@link #BUCKETS} but CURRENT); a missing bucket counts as 0. */
    public static Result of(List<Loan> loans, Map<String, BigDecimal> rates) {
        Ratio total = ratio(loans);
        Map<String, List<Loan>> byBucket = new LinkedHashMap<>();
        for (String b : BUCKETS) byBucket.put(b, new ArrayList<>());
        for (Loan l : loans) byBucket.computeIfAbsent(l.bucket(), (k) -> new ArrayList<>()).add(l);

        List<Bucket> buckets = new ArrayList<>();
        BigDecimal required = BigDecimal.ZERO;
        boolean chosen = false;
        for (Map.Entry<String, List<Loan>> e : byBucket.entrySet()) {
            BigDecimal sum = e.getValue().stream().map(Loan::outstanding).reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal rate = "CURRENT".equals(e.getKey()) ? null : rates.getOrDefault(e.getKey(), BigDecimal.ZERO);
            BigDecimal allowance = rate == null ? null : sum.multiply(rate).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
            if (rate != null && rate.signum() > 0) chosen = true;
            if (allowance != null) required = required.add(allowance);
            buckets.add(new Bucket(e.getKey(), LABELS.getOrDefault(e.getKey(), e.getKey()), e.getValue().size(), sum, pct(sum, total.outstanding()), rate, allowance));
        }

        Map<Integer, List<Loan>> byType = new TreeMap<>();
        Map<Integer, String> typeNames = new LinkedHashMap<>();
        for (Loan l : loans) {
            byType.computeIfAbsent(l.typeCode(), (k) -> new ArrayList<>()).add(l);
            typeNames.putIfAbsent(l.typeCode(), l.typeName());
        }
        List<ByType> types = new ArrayList<>();
        for (Map.Entry<Integer, List<Loan>> e : byType.entrySet()) types.add(new ByType(e.getKey(), typeNames.get(e.getKey()), ratio(e.getValue())));
        types.sort(Comparator.comparing((ByType t) -> t.ratio().par1Ratio()).reversed().thenComparing(Comparator.comparing((ByType t) -> t.ratio().par1()).reversed())
            .thenComparing(ByType::typeCode));

        Comparator<Loan> latest = Comparator.comparingLong(Loan::daysPastDue).reversed().thenComparing(Comparator.comparing(Loan::outstanding).reversed())
            .thenComparing(Loan::clientId).thenComparing(Loan::refNo);
        List<Loan> dosriLoans = loans.stream().filter((l) -> l.dosri() != null).toList();
        List<Loan> over60 = dosriLoans.stream().filter((l) -> l.daysPastDue() > DOSRI_DAYS).sorted(latest).toList();
        List<Loan> pastDue = loans.stream().filter((l) -> l.daysPastDue() >= 1).sorted(latest).toList();
        BigDecimal pastDuePrincipal = loans.stream().map(Loan::pastDuePrincipal).reduce(BigDecimal.ZERO, BigDecimal::add);
        return new Result(total, pastDuePrincipal, buckets, types, new Dosri(ratio(dosriLoans), over60), pastDue, required, chosen);
    }
}

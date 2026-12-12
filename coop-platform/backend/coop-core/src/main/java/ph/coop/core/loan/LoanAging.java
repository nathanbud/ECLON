package ph.coop.core.loan;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Ages every open loan of a branch on a date, in bulk, with the same rules the payment window quotes one loan by ({@link LoanBook#quote}): what is
 * still owed, the principal past due by the schedule and since when, the interest due, and the penalty the formula gives where it applies (penalty
 * mode 4; null elsewhere, where the cashier types it). Nothing is posted: the old system charges interest and penalties when a payment is taken, so
 * this is a record of the day for the reports and the collectors. Three reads (loans, their ledger sums, their schedules) whatever the number of loans.
 */
@Component
public class LoanAging {

    private static final int CLASS_LOANS = 12;
    /** The loan statuses that can still owe money: current, past due, in litigation (13, written off, is left out). */
    static final List<Integer> OPEN = List.of(11, 12, 14);

    public record Aged(int clientId, int typeCode, int refNo, BigDecimal released, BigDecimal outstanding, BigDecimal pastDuePrincipal, long daysPastDue,
                       LocalDate pastDueSince, BigDecimal interestDue, BigDecimal penalty, String bucket) {}

    private record Key(int client, int type, int ref) {}

    private record LoanRow(Key key, BigDecimal amount, BigDecimal rate, LocalDate released, int graceDays, Integer penaltyMode, BigDecimal penaltyRate) {}

    private final JdbcTemplate jdbc;

    LoanAging(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * What a loan's schedule says on a date, as the credit bureau asks for it: the number of schedule rows, the average instalment (principal and
     * interest), the first due date (the release row, which owes nothing, is skipped), the next unpaid instalment after the date and its principal,
     * how many instalments are not fully paid and how many of those are already due, and the principal past due with its days (as {@link #age}).
     * Counted from the principal paid, as the payment window does. Checked against the cooperative's November 2025 CIC file (cic-submission note).
     */
    public record Standing(int instalments, BigDecimal instalment, LocalDate firstDue, LocalDate nextDue, BigDecimal nextAmount, int unpaid, int overdue,
                           BigDecimal pastDuePrincipal, long daysPastDue) {}

    /** {@link Standing} of every loan of the branch released by the date (any status, paid off ones too), keyed by client, loan type and reference. */
    public Map<List<Integer>, Standing> standing(int branch, LocalDate asOf) {
        Map<List<Integer>, BigDecimal> amount = new HashMap<>(), owed = new HashMap<>();
        jdbc.query("SELECT ClientIDLoan, LoanSLT_CODE, LoanREF_NO, COALESCE(LoanPAMT, 0) FROM loan WHERE LoanBR_CODE = ? AND LoanSLC_CODE = ? AND LoanTR_DATE <= ?",
            (rs) -> { amount.put(List.of(rs.getInt(1), rs.getInt(2), rs.getInt(3)), rs.getBigDecimal(4)); }, branch, CLASS_LOANS, java.sql.Date.valueOf(asOf));
        jdbc.query("""
                SELECT SL_CLIENTID, SLT_CODE, REF_NO, COALESCE(SUM(AMT), 0) FROM sldtl WHERE SL_BRCODE = ? AND SLC_CODE = ? AND SLE_CODE = 11 AND TR_DATE <= ?
                GROUP BY SL_CLIENTID, SLT_CODE, REF_NO
                """, (rs) -> { owed.put(List.of(rs.getInt(1), rs.getInt(2), rs.getInt(3)), rs.getBigDecimal(4)); }, branch, CLASS_LOANS, java.sql.Date.valueOf(asOf));
        Map<List<Integer>, List<LoanRules.Due>> dues = new HashMap<>();
        jdbc.query("""
                SELECT CLIENTID, SLT_CODE, REF_NO, DUEDATE, COALESCE(PRINDUE, 0), COALESCE(INTDUE, 0) FROM amortsched
                WHERE BR_CODE = ? AND SLC_CODE = ? ORDER BY CLIENTID, SLT_CODE, REF_NO, DUEDATE
                """, (rs) -> {
            List<Integer> k = List.of(rs.getInt(1), rs.getInt(2), rs.getInt(3));
            if (!amount.containsKey(k) || rs.getDate(4) == null) return;
            dues.computeIfAbsent(k, (x) -> new ArrayList<>()).add(new LoanRules.Due(rs.getDate(4).toLocalDate(), rs.getBigDecimal(5), rs.getBigDecimal(6)));
        }, branch, CLASS_LOANS);
        Map<List<Integer>, Standing> out = new HashMap<>();
        for (var e : dues.entrySet()) {
            BigDecimal paid = amount.get(e.getKey()).subtract(owed.getOrDefault(e.getKey(), BigDecimal.ZERO)).max(BigDecimal.ZERO);
            out.put(e.getKey(), standing(e.getValue(), paid, asOf));
        }
        return out;
    }

    static Standing standing(List<LoanRules.Due> dues, BigDecimal principalPaid, LocalDate asOf) {
        BigDecimal half = new BigDecimal("0.005"), cumulative = BigDecimal.ZERO;
        int unpaid = 0, overdue = 0;
        for (LoanRules.Due d : dues) {
            cumulative = cumulative.add(d.principal());
            if (d.principal().signum() > 0 && cumulative.subtract(principalPaid).compareTo(half) > 0) {
                unpaid++;
                if (!d.date().isAfter(asOf)) overdue++;
            }
        }
        List<LoanRules.Due> owing = dues.stream().filter((d) -> d.principal().add(d.interest()).signum() > 0).toList();
        BigDecimal average = owing.isEmpty() ? null
            : owing.stream().map((d) -> d.principal().add(d.interest())).reduce(BigDecimal.ZERO, BigDecimal::add).divide(BigDecimal.valueOf(owing.size()), 2, java.math.RoundingMode.HALF_UP);
        LoanRules.Due next = LoanRules.nextDue(dues, principalPaid, asOf);
        LoanRules.Arrears a = LoanRules.arrears(dues, principalPaid, asOf);
        return new Standing(dues.size(), average, owing.isEmpty() ? null : owing.get(0).date(), next == null ? null : next.date(), next == null ? null : next.principal(),
            unpaid, overdue, a.pastDuePrincipal(), a.pastDuePrincipal().signum() > 0 ? a.daysPastDue() : 0);
    }

    /** The aging bucket of a number of days past due, as the portfolio-at-risk reports group them. */
    public static String bucket(long daysPastDue) {
        if (daysPastDue <= 0) return "CURRENT";
        if (daysPastDue <= 30) return "1-30";
        if (daysPastDue <= 60) return "31-60";
        if (daysPastDue <= 90) return "61-90";
        if (daysPastDue <= 180) return "91-180";
        if (daysPastDue <= 365) return "181-365";
        return "OVER-365";
    }

    public List<Aged> age(int branch, LocalDate asOf) {
        Map<Key, LoanRow> loans = new HashMap<>();
        jdbc.query("""
                SELECT ClientIDLoan, LoanSLT_CODE, LoanREF_NO, COALESCE(LoanPAMT, 0), LoanINT_RATE, LoanTR_DATE, COALESCE(LoanPENGP, 0), LoanPEN_MODE, LoanPEN_RATE
                FROM loan WHERE LoanBR_CODE = ? AND LoanSLC_CODE = ? AND LoanSTATUS IN (11, 12, 14) AND LoanTR_DATE <= ?
                """, (rs) -> {
            if (rs.getDate(6) == null) return;
            Key k = new Key(rs.getInt(1), rs.getInt(2), rs.getInt(3));
            Object mode = rs.getObject(8);
            loans.put(k, new LoanRow(k, rs.getBigDecimal(4), rs.getBigDecimal(5), rs.getDate(6).toLocalDate(), rs.getInt(7), mode == null ? null : ((Number) mode).intValue(), rs.getBigDecimal(9)));
        }, branch, CLASS_LOANS, java.sql.Date.valueOf(asOf));

        // principal owed (event 11: release a debit, payments credits) and interest paid (event 23 credits) and when interest was last paid
        Map<Key, BigDecimal> outstanding = new HashMap<>(), interestPaid = new HashMap<>();
        Map<Key, LocalDate> interestTo = new HashMap<>();
        jdbc.query("""
                SELECT SL_CLIENTID, SLT_CODE, REF_NO, SLE_CODE, COALESCE(SUM(AMT), 0), COALESCE(SUM(CASE WHEN AMT < 0 THEN AMT ELSE 0 END), 0), MAX(CASE WHEN AMT < 0 THEN TR_DATE END)
                FROM sldtl WHERE SL_BRCODE = ? AND SLC_CODE = ? AND SLE_CODE IN (11, 23) AND TR_DATE <= ?
                GROUP BY SL_CLIENTID, SLT_CODE, REF_NO, SLE_CODE
                """, (rs) -> {
            Key k = new Key(rs.getInt(1), rs.getInt(2), rs.getInt(3));
            if (!loans.containsKey(k)) return;
            if (rs.getInt(4) == 11) outstanding.put(k, rs.getBigDecimal(5));
            else {
                interestPaid.put(k, rs.getBigDecimal(6).negate());
                java.sql.Date d = rs.getDate(7);
                if (d != null) interestTo.put(k, d.toLocalDate());
            }
        }, branch, CLASS_LOANS, java.sql.Date.valueOf(asOf));
        loans.keySet().removeIf((k) -> outstanding.getOrDefault(k, BigDecimal.ZERO).compareTo(new BigDecimal("0.005")) < 0);

        Map<Key, List<LoanRules.Due>> dues = new HashMap<>();
        jdbc.query("""
                SELECT CLIENTID, SLT_CODE, REF_NO, DUEDATE, COALESCE(PRINDUE, 0), COALESCE(INTDUE, 0) FROM amortsched
                WHERE BR_CODE = ? AND SLC_CODE = ? ORDER BY CLIENTID, SLT_CODE, REF_NO, DUEDATE
                """, (rs) -> {
            Key k = new Key(rs.getInt(1), rs.getInt(2), rs.getInt(3));
            if (!loans.containsKey(k) || rs.getDate(4) == null) return;
            dues.computeIfAbsent(k, (x) -> new ArrayList<>()).add(new LoanRules.Due(rs.getDate(4).toLocalDate(), rs.getBigDecimal(5), rs.getBigDecimal(6)));
        }, branch, CLASS_LOANS);

        List<Aged> out = new ArrayList<>();
        for (LoanRow l : loans.values()) {
            Key k = l.key();
            BigDecimal owed = outstanding.get(k);
            List<LoanRules.Due> d = dues.getOrDefault(k, List.of());
            BigDecimal paid = l.amount().subtract(owed).max(BigDecimal.ZERO);
            LoanRules.Arrears a = LoanRules.arrears(d, paid, asOf);
            LocalDate last = interestTo.get(k);
            LocalDate paidTo = last == null || last.isBefore(l.released()) ? l.released() : last;
            BigDecimal interest = LoanRules.interest(owed, l.rate() == null ? BigDecimal.ZERO : l.rate(), paidTo, asOf);
            BigDecimal penalty = null;
            if (l.penaltyMode() != null && l.penaltyMode() == 4 && l.penaltyRate() != null) {
                penalty = a.pastDuePrincipal().signum() <= 0 || a.daysPastDue() <= l.graceDays() ? BigDecimal.ZERO
                    : LoanRules.penalty(d, paid.add(interestPaid.getOrDefault(k, BigDecimal.ZERO)), l.penaltyRate(), asOf);
            }
            long late = a.pastDuePrincipal().signum() > 0 ? a.daysPastDue() : 0;
            out.add(new Aged(k.client(), k.type(), k.ref(), l.amount(), owed, a.pastDuePrincipal(), late, late > 0 ? a.oldestUnpaidDate() : null, interest, penalty, bucket(late)));
        }
        out.sort(java.util.Comparator.comparingLong(Aged::daysPastDue).reversed().thenComparing(Aged::clientId).thenComparing(Aged::refNo));
        return out;
    }
}

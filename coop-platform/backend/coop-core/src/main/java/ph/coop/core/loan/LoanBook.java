package ph.coop.core.loan;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.core.loan.LoanRules.Arrears;
import ph.coop.core.loan.LoanRules.Due;

/**
 * What a payment into a loan needs to know, from the legacy tables: the balance, the rate, the date interest was last paid up to, and how
 * late the loan is. Read-only; the payment itself is written by the front office.
 */
@Component
public class LoanBook {

    private static final int CLASS_LOANS = 12;

    /** status: 11 current, 12 past due, 13 in litigation, 14 restructured. graceDays is the loan's penalty grace period. */
    public record Terms(int status, String type, BigDecimal amount, BigDecimal outstanding, BigDecimal ratePercent, LocalDate released, LocalDate interestPaidTo, int graceDays) {}

    /**
     * suggestedPenalty is what the penalty formula gives (zero when the loan is not late beyond its grace period); it is null when the loan's
     * penalty mode is not one the formula was fitted to, so the cashier has to type the figure. See {@link LoanRules#penalty}.
     * insuranceDue is the schedule's insurance fallen due by {@code asOf} ({@code INSDUE}) less what was credited to the loan's insurance (event 37); payoff includes it.
     */
    public record Quote(Terms terms, LocalDate asOf, int days, BigDecimal interestDue, BigDecimal payoff, BigDecimal pastDuePrincipal, long daysPastDue, BigDecimal suggestedPenalty,
                        LocalDate nextDueDate, LocalDate pastDueSince, BigDecimal insuranceDue) {}

    private final JdbcTemplate jdbc;

    LoanBook(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Terms> terms(int branch, int clientId, int typeCode, int refNo) {
        List<Terms> rows = jdbc.query("""
                SELECT l.LoanSTATUS, t.SLTypeM_DESC, l.LoanPAMT, l.LoanINT_RATE, l.LoanTR_DATE, COALESCE(l.LoanPENGP, 0),
                       (SELECT COALESCE(SUM(d.AMT), 0) FROM sldtl d WHERE d.SL_BRCODE = l.LoanBR_CODE AND d.SL_CLIENTID = l.ClientIDLoan AND d.SLC_CODE = l.LoanSLC_CODE
                          AND d.SLT_CODE = l.LoanSLT_CODE AND d.REF_NO = l.LoanREF_NO AND d.SLE_CODE = 11),
                       (SELECT MAX(d.TR_DATE) FROM sldtl d WHERE d.SL_BRCODE = l.LoanBR_CODE AND d.SL_CLIENTID = l.ClientIDLoan AND d.SLC_CODE = l.LoanSLC_CODE
                          AND d.SLT_CODE = l.LoanSLT_CODE AND d.REF_NO = l.LoanREF_NO AND d.SLE_CODE = 23 AND d.AMT < 0),
                       (SELECT COALESCE(-SUM(d.AMT), 0) FROM sldtl d WHERE d.SL_BRCODE = l.LoanBR_CODE AND d.SL_CLIENTID = l.ClientIDLoan AND d.SLC_CODE = l.LoanSLC_CODE
                          AND d.SLT_CODE = l.LoanSLT_CODE AND d.REF_NO = l.LoanREF_NO AND d.SLE_CODE = 22 AND d.AMT < 0)
                FROM loan l LEFT JOIN sltype t ON t.SLTypeBR_CODE = l.LoanBR_CODE AND t.SLTypeSLC_CODE = l.LoanSLC_CODE AND t.SLTypeSLT_CODE = l.LoanSLT_CODE
                WHERE l.LoanBR_CODE = ? AND l.ClientIDLoan = ? AND l.LoanSLC_CODE = ? AND l.LoanSLT_CODE = ? AND l.LoanREF_NO = ?
                """, (rs, i) -> {
                    LocalDate released = rs.getDate(5).toLocalDate();
                    java.sql.Date last = rs.getDate(8);
                    LocalDate paidTo = last == null || last.toLocalDate().isBefore(released) ? released : last.toLocalDate();
                    // interest taken in advance at release pays the schedule's interest up to the instalment it covers
                    LocalDate covered = LoanRules.advanceCoveredTo(dues(branch, clientId, typeCode, refNo, rs.getBigDecimal(9)), rs.getBigDecimal(9));
                    if (covered != null && covered.isAfter(paidTo)) paidTo = covered;
                    return new Terms(rs.getInt(1), rs.getString(2), rs.getBigDecimal(3), rs.getBigDecimal(7), rs.getBigDecimal(4), released, paidTo, rs.getInt(6));
                }, branch, clientId, CLASS_LOANS, typeCode, refNo);
        return rows.stream().findFirst();
    }

    /** The schedule, read only when interest was taken in advance (it is what the advance covers). */
    private List<Due> dues(int branch, int clientId, int typeCode, int refNo, BigDecimal advance) {
        if (advance == null || advance.signum() <= 0) return List.of();
        return jdbc.query("SELECT DUEDATE, COALESCE(PRINDUE, 0), COALESCE(INTDUE, 0) FROM amortsched WHERE BR_CODE = ? AND CLIENTID = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ? ORDER BY DUEDATE",
            (rs, i) -> new Due(rs.getDate(1).toLocalDate(), rs.getBigDecimal(2), rs.getBigDecimal(3)), branch, clientId, CLASS_LOANS, typeCode, refNo);
    }

    /** The interest due on {@code asOf} and how late the loan is. */
    public Quote quote(int branch, int clientId, int typeCode, int refNo, Terms t, LocalDate asOf) {
        BigDecimal interest = t.outstanding().signum() > 0 ? LoanRules.interest(t.outstanding(), t.ratePercent() == null ? BigDecimal.ZERO : t.ratePercent(), t.interestPaidTo(), asOf) : BigDecimal.ZERO;
        List<Due> dues = new ArrayList<>();
        jdbc.query("SELECT DUEDATE, COALESCE(PRINDUE, 0), COALESCE(INTDUE, 0) FROM amortsched WHERE BR_CODE = ? AND CLIENTID = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ? ORDER BY DUEDATE",
            (rs) -> { dues.add(new Due(rs.getDate(1).toLocalDate(), rs.getBigDecimal(2), rs.getBigDecimal(3))); }, branch, clientId, CLASS_LOANS, typeCode, refNo);
        BigDecimal paid = t.amount().subtract(t.outstanding()).max(BigDecimal.ZERO);
        Arrears a = LoanRules.arrears(dues, paid, asOf);
        Due next = t.outstanding().signum() > 0 ? LoanRules.nextDue(dues, paid, asOf) : null;
        int days = (int) Math.max(0, java.time.temporal.ChronoUnit.DAYS.between(t.interestPaidTo(), asOf));
        BigDecimal insurance = insuranceDue(branch, clientId, typeCode, refNo, asOf);
        return new Quote(t, asOf, days, interest, t.outstanding().add(interest).add(insurance), a.pastDuePrincipal(), a.daysPastDue(), suggestedPenalty(branch, clientId, typeCode, refNo, t, dues, paid, a, asOf),
            next == null ? null : next.date(), a.pastDuePrincipal().signum() > 0 ? a.oldestUnpaidDate() : null, insurance);
    }

    /** The schedule's insurance due by {@code asOf} not yet paid; never below zero. */
    private BigDecimal insuranceDue(int branch, int clientId, int typeCode, int refNo, LocalDate asOf) {
        BigDecimal due = jdbc.queryForObject("SELECT COALESCE(SUM(INSDUE), 0) FROM amortsched WHERE BR_CODE = ? AND CLIENTID = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ? AND DUEDATE <= ?",
            BigDecimal.class, branch, clientId, CLASS_LOANS, typeCode, refNo, java.sql.Date.valueOf(asOf));
        if (due == null || due.signum() <= 0) return BigDecimal.ZERO.setScale(2);
        BigDecimal paid = jdbc.queryForObject("SELECT COALESCE(-SUM(AMT), 0) FROM sldtl WHERE SL_BRCODE = ? AND SL_CLIENTID = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = 37 AND AMT < 0",
            BigDecimal.class, branch, clientId, CLASS_LOANS, typeCode, refNo);
        return due.subtract(paid == null ? BigDecimal.ZERO : paid).max(BigDecimal.ZERO).setScale(2, java.math.RoundingMode.HALF_UP);
    }

    /** Penalty mode 4 at the loan's own yearly rate is the only kind the formula was checked against (documentation/loan-posting-map.md). */
    private BigDecimal suggestedPenalty(int branch, int clientId, int typeCode, int refNo, Terms t, List<Due> dues, BigDecimal principalPaid, Arrears a, LocalDate asOf) {
        List<java.util.Map<String, Object>> setup = jdbc.queryForList("SELECT LoanPEN_MODE, LoanPEN_RATE FROM loan WHERE LoanBR_CODE = ? AND ClientIDLoan = ? AND LoanSLC_CODE = ? AND LoanSLT_CODE = ? AND LoanREF_NO = ?",
            branch, clientId, CLASS_LOANS, typeCode, refNo);
        if (setup.isEmpty() || setup.get(0).get("LoanPEN_MODE") == null || ((Number) setup.get(0).get("LoanPEN_MODE")).intValue() != 4 || setup.get(0).get("LoanPEN_RATE") == null) return null;
        if (a.pastDuePrincipal().signum() <= 0 || a.daysPastDue() <= t.graceDays()) return BigDecimal.ZERO;
        BigDecimal interestPaid = jdbc.queryForObject("SELECT COALESCE(-SUM(AMT), 0) FROM sldtl WHERE SL_BRCODE = ? AND SL_CLIENTID = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = 23 AND AMT < 0",
            BigDecimal.class, branch, clientId, CLASS_LOANS, typeCode, refNo);
        return LoanRules.penalty(dues, principalPaid.add(interestPaid), (BigDecimal) setup.get(0).get("LoanPEN_RATE"), asOf);
    }
}

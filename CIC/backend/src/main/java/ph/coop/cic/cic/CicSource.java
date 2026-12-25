package ph.coop.cic.cic;

import java.math.BigDecimal;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.stereotype.Component;
import ph.coop.cic.cic.Csdf1.Loan;
import ph.coop.cic.cic.Csdf1.Subject;

/**
 * What an import says, as the mapping wants it. In the Coop Platform this read the ledger and the schedules; here the cooperative's own system has worked the figures out as at
 * the cut-off date and they come from the import file: open loans (balance above zero), loans paid off (balance zero with the date), and the borrowers behind them. Read only.
 */
@Component
class CicSource {

    private final JdbcTemplate jdbc;

    CicSource(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static LocalDate localDate(Date d) {
        return d == null ? null : d.toLocalDate();
    }

    private static Integer integer(ResultSet rs, String col) throws SQLException {
        Object v = rs.getObject(col);
        return v == null ? null : ((Number) v).intValue();
    }

    private static final String LOAN_COLUMNS = """
            SELECT branch, member_no, loan_type, reference_no, cic_contract_type, amount, released_on, matures_on, last_payment_on, payment_mode, balance, status,
                   last_payment_amount, paid_off_on, instalments, instalment_amount, first_due_on, next_due_on, next_due_amount, unpaid_instalments, overdue_instalments,
                   past_due_principal, days_past_due, unpaid_charges
            FROM cic_import_loan WHERE import_id = ?
            """;

    private static final String LOAN_ORDER = " ORDER BY branch, member_no, loan_type, reference_no";

    /** Loans with a principal balance above zero at the cut-off, oldest members first. {@code limit} (0 for all) keeps a sample for a trial run. */
    List<Loan> loans(long importId, int limit) {
        return jdbc.query(LOAN_COLUMNS + " AND balance > 0" + LOAN_ORDER + (limit > 0 ? " LIMIT " + limit : ""), (rs, i) -> loan(rs, false), importId);
    }

    /** Every loan of the import paid off by the cut-off, closed; the batch keeps those the CIC has not been told are closed (see {@link LoanHistory}). */
    List<Loan> paidOff(long importId, LocalDate cutOff) {
        return jdbc.query(LOAN_COLUMNS + " AND balance = 0 AND paid_off_on IS NOT NULL AND paid_off_on <= ?" + LOAN_ORDER, (rs, i) -> loan(rs, true), importId, Date.valueOf(cutOff));
    }

    /** The CIC contract numbers of every loan in the import, paid off or not. */
    java.util.Set<String> contracts(long importId) {
        java.util.Set<String> out = new java.util.HashSet<>();
        jdbc.query("SELECT branch, loan_type, reference_no FROM cic_import_loan WHERE import_id = ?",
            (RowCallbackHandler) (rs) -> out.add(Csdf1.contractNo(rs.getInt("branch"), rs.getInt("loan_type"), rs.getLong("reference_no"))), importId);
        return out;
    }

    private static Loan loan(ResultSet rs, boolean closed) throws SQLException {
        Standing s = null;
        Integer count = integer(rs, "instalments");
        if (count != null) {
            s = new Standing(count, rs.getBigDecimal("instalment_amount"), localDate(rs.getDate("first_due_on")), localDate(rs.getDate("next_due_on")),
                rs.getBigDecimal("next_due_amount"), zero(integer(rs, "unpaid_instalments")), zero(integer(rs, "overdue_instalments")),
                rs.getBigDecimal("past_due_principal") == null ? BigDecimal.ZERO : rs.getBigDecimal("past_due_principal"), zero(integer(rs, "days_past_due")));
        }
        return new Loan(rs.getInt("branch"), rs.getInt("member_no"), rs.getInt("loan_type"), rs.getLong("reference_no"), integer(rs, "cic_contract_type"),
            rs.getBigDecimal("amount"), localDate(rs.getDate("released_on")), localDate(rs.getDate("matures_on")), localDate(rs.getDate("last_payment_on")),
            rs.getInt("payment_mode"), closed ? BigDecimal.ZERO : rs.getBigDecimal("balance"), integer(rs, "status"), rs.getBigDecimal("last_payment_amount"),
            closed ? localDate(rs.getDate("paid_off_on")) : null, s, rs.getBigDecimal("unpaid_charges"));
    }

    private static int zero(Integer v) {
        return v == null ? 0 : v;
    }

    /** The borrowers behind these loans, in branch and member order. */
    List<Subject> subjects(long importId, List<Loan> loans) {
        java.util.Set<List<Integer>> wanted = new java.util.HashSet<>();
        for (Loan l : loans) wanted.add(List.of(l.branch(), l.clientId()));
        return jdbc.query("""
                SELECT branch, member_no, last_name, first_name, middle_name, suffix, gender, civil_status, birth_date, tin, sss, gsis, philhealth, pagibig, mobile,
                       street, barangay, city, province, prov_street, prov_barangay, prov_city, prov_province, employer, spouse_first_name, spouse_last_name, spouse_middle_name,
                       beneficiaries
                FROM cic_import_borrower WHERE import_id = ? ORDER BY branch, member_no
                """, (rs, i) -> new Subject(rs.getInt(1), rs.getInt(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8),
                localDate(rs.getDate(9)), rs.getString(10), rs.getString(11), rs.getString(12), rs.getString(13), rs.getString(14), rs.getString(15), rs.getString(16),
                rs.getString(17), rs.getString(18), rs.getString(19), rs.getString(20), rs.getString(21), rs.getString(22), rs.getString(23), rs.getString(24), rs.getString(25),
                rs.getString(26), rs.getString(27), rs.getInt(28)), importId)
            .stream().filter((s) -> wanted.contains(List.of(s.branch(), s.clientId()))).toList();
    }
}

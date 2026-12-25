package ph.coop.cic.ledger;

import static ph.coop.cic.web.ApiErrors.bad;
import static ph.coop.cic.web.ApiErrors.conflict;
import static ph.coop.cic.web.ApiErrors.notFound;

import java.math.BigDecimal;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.cic.cic.Csdf1;

/**
 * The loan ledger's one writer and its readings at a date. Entries are insert-only; a balance at a date is the sum of the loan's entries up to it. A month is
 * closed once a batch of its cut-off reached Generate File: entries dated in it are refused (what the CIC was told stays true), new loans excepted.
 */
@Component
public class Ledger {

    private final JdbcTemplate jdbc;

    Ledger(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ---- readings ---------------------------------------------------------------------------------------------------

    /** The start (import, cut-off), or null when the ledger has not been started. */
    public Map<String, Object> start() {
        List<Map<String, Object>> r = jdbc.queryForList("SELECT s.*, i.ref AS import_ref FROM cic_ledger_start s JOIN cic_import i ON i.id = s.import_id WHERE s.id = 1");
        return r.isEmpty() ? null : r.get(0);
    }

    public Map<String, Object> requireStart() {
        Map<String, Object> s = start();
        if (s == null) throw conflict("The loan ledger has not been started. An administrator starts it from an import under Data imports. Nothing was saved.");
        return s;
    }

    /** The newest cut-off whose file reached Generate File: entries on or before it are refused. Null when none has. */
    public LocalDate closedThrough() {
        Date d = jdbc.queryForObject("SELECT MAX(cut_off_date) FROM cic_batch WHERE status = 'SUBMITTED'", Date.class);
        return d == null ? null : d.toLocalDate();
    }

    public Map<String, Object> loan(long id) {
        List<Map<String, Object>> r = jdbc.queryForList("SELECT * FROM cic_loan WHERE id = ?", id);
        if (r.isEmpty()) throw notFound("Loan not found in the loan ledger.");
        return r.get(0);
    }

    public static String contractNo(Map<String, Object> loan) {
        return Csdf1.contractNo(((Number) loan.get("branch")).intValue(), ((Number) loan.get("loan_type")).intValue(), ((Number) loan.get("reference_no")).longValue());
    }

    public BigDecimal balanceAt(long loanId, LocalDate on) {
        return jdbc.queryForObject("SELECT COALESCE(SUM(principal), 0) FROM cic_loan_entry WHERE loan_id = ? AND entry_on <= ?", BigDecimal.class, loanId, Date.valueOf(on));
    }

    /** The balance after every entry, whatever its date. */
    public BigDecimal balanceNow(long loanId) {
        return jdbc.queryForObject("SELECT COALESCE(SUM(principal), 0) FROM cic_loan_entry WHERE loan_id = ?", BigDecimal.class, loanId);
    }

    /** The lowest balance the loan reaches on or after {@code from}, with every entry counted: a payment must not take any later day below zero. */
    BigDecimal lowestFrom(long loanId, LocalDate from) {
        BigDecimal running = balanceAt(loanId, from), low = running;
        for (BigDecimal p : jdbc.queryForList("SELECT principal FROM cic_loan_entry WHERE loan_id = ? AND entry_on > ? ORDER BY entry_on, id", BigDecimal.class, loanId, Date.valueOf(from))) {
            running = running.add(p);
            if (running.compareTo(low) < 0) low = running;
        }
        return low;
    }

    /** 13 written off, 14 in litigation, or null (current) at the date. */
    public Integer statusAt(long loanId, LocalDate on) {
        List<Integer> r = jdbc.query("SELECT status FROM cic_loan_status WHERE loan_id = ? AND status_on <= ? ORDER BY status_on DESC, id DESC LIMIT 1",
            (rs, i) -> (Integer) rs.getObject(1), loanId, Date.valueOf(on));
        return r.isEmpty() ? null : r.get(0);
    }

    public List<LoanStanding.Instalment> schedule(long loanId) {
        return jdbc.query("SELECT seq, due_on, principal, interest FROM cic_loan_schedule WHERE loan_id = ? ORDER BY seq",
            (rs, i) -> new LoanStanding.Instalment(rs.getInt(1), rs.getDate(2).toLocalDate(), rs.getBigDecimal(3), rs.getBigDecimal(4)), loanId);
    }

    /** The last payment by the date that was not reversed by then (date and amount with interest); null when none was recorded in the ledger. */
    public Map<String, Object> lastPayment(long loanId, LocalDate on) {
        List<Map<String, Object>> r = jdbc.queryForList("""
                SELECT e.entry_on, -e.principal + e.interest AS amount FROM cic_loan_entry e
                WHERE e.loan_id = ? AND e.kind = 'PAYMENT' AND e.entry_on <= ?
                  AND NOT EXISTS (SELECT 1 FROM cic_loan_entry x WHERE x.reverses_id = e.id AND x.entry_on <= ?)
                ORDER BY e.entry_on DESC, e.id DESC LIMIT 1
                """, loanId, Date.valueOf(on), Date.valueOf(on));
        return r.isEmpty() ? null : r.get(0);
    }

    /** When the balance last reached zero by the date (null when it is not zero then). */
    public LocalDate paidOffOn(long loanId, LocalDate on) {
        if (balanceAt(loanId, on).signum() != 0) return null;
        Date d = jdbc.queryForObject("SELECT MAX(entry_on) FROM cic_loan_entry WHERE loan_id = ? AND entry_on <= ? AND principal <> 0", Date.class, loanId, Date.valueOf(on));
        return d == null ? null : d.toLocalDate();
    }

    public LoanStanding.Figures figures(Map<String, Object> loan, LocalDate on) {
        long id = ((Number) loan.get("id")).longValue();
        BigDecimal paid = ((BigDecimal) loan.get("amount")).subtract(balanceAt(id, on));
        LoanStanding.Charges charges = jdbc.queryForObject("""
                SELECT COALESCE(SUM(-principal) FILTER (WHERE kind = 'OPENING'), 0), COALESCE(SUM(interest), 0), COALESCE(SUM(fee), 0)
                FROM cic_loan_entry WHERE loan_id = ? AND entry_on <= ?
                """, (rs, i) -> new LoanStanding.Charges(rs.getBigDecimal(1), rs.getBigDecimal(2), rs.getBigDecimal(3)), id, Date.valueOf(on));
        return LoanStanding.at(schedule(id), paid, on, charges);
    }

    // ---- writing ----------------------------------------------------------------------------------------------------

    /** Refuses a date in a closed month, in the future, or before the ledger's start. */
    void requireOpen(LocalDate on, String what) {
        if (on.isAfter(LocalDate.now())) throw bad(what + " cannot be dated in the future (" + on + "). Nothing was saved.");
        Map<String, Object> s = requireStart();
        LocalDate start = ((Date) s.get("cut_off_date")).toLocalDate();
        if (!on.isAfter(start)) throw conflict(what + " is dated " + on + ", on or before the ledger's start (" + start + "), whose figures came from import " + s.get("import_ref")
            + ". Date it after " + start + ". Nothing was saved.");
        LocalDate closed = closedThrough();
        if (closed != null && !on.isAfter(closed)) throw conflict(what + " is dated " + on + ", but the file as at " + closed + " was already generated for the CIC, so that month is closed."
            + " Date it after " + closed + "; the next file carries it. Nothing was saved.");
    }

    /** A payment: principal lowers the balance, interest is kept beside it. Refused when it would take the balance below zero on any day. */
    public long pay(long loanId, LocalDate paidOn, BigDecimal principal, BigDecimal interest, String receipt, String note, String uploadRef, String user) {
        Map<String, Object> l = loan(loanId);
        String contract = contractNo(l);
        principal = principal == null ? BigDecimal.ZERO : principal;
        interest = interest == null ? BigDecimal.ZERO : interest;
        if (principal.signum() < 0 || interest.signum() < 0) throw bad("Loan " + contract + ": principal and interest cannot be negative. Nothing was saved.");
        if (principal.add(interest).signum() == 0) throw bad("Loan " + contract + ": the payment has no principal or interest. Nothing was saved.");
        if (principal.scale() > 2 || interest.scale() > 2) throw bad("Loan " + contract + ": amounts have at most two decimals. Nothing was saved.");
        if (paidOn.isBefore(((Date) l.get("released_on")).toLocalDate())) throw bad("Loan " + contract + " was released on " + l.get("released_on") + "; a payment cannot come before it. Nothing was saved.");
        requireOpen(paidOn, "The payment on loan " + contract);
        String r = receipt == null || receipt.isBlank() ? null : receipt.trim();
        if (r != null && r.length() > 40) throw bad("The receipt number can be at most 40 characters. Nothing was saved.");
        if (r != null) {
            Integer same = jdbc.queryForObject("""
                    SELECT COUNT(*) FROM cic_loan_entry e WHERE e.loan_id = ? AND e.kind = 'PAYMENT' AND e.receipt_no = ?
                    AND NOT EXISTS (SELECT 1 FROM cic_loan_entry x WHERE x.reverses_id = e.id)
                    """, Integer.class, loanId, r);
            if (same != null && same > 0) throw conflict("Receipt " + r + " is already recorded on loan " + contract + ". Reverse that one first if it was wrong. Nothing was saved.");
        }
        if (lowestFrom(loanId, paidOn).subtract(principal).signum() < 0) {
            throw conflict("Loan " + contract + " has a principal balance of " + balanceAt(loanId, paidOn) + " on " + paidOn + " (and later entries count too), so " + principal
                + " in principal would take it below zero. Check the split between principal and interest. Nothing was saved.");
        }
        return insertEntry(loanId, paidOn, "PAYMENT", principal.negate(), interest, r, null, note, uploadRef, user);
    }

    /** A fee or penalty charged on an open loan, as the cooperative's own system worked it out. It is owed until paid (in the interest and fees of a payment). */
    public long charge(long loanId, LocalDate on, BigDecimal amount, String note, String user) {
        Map<String, Object> l = loan(loanId);
        String contract = contractNo(l);
        if (amount == null || amount.signum() <= 0 || amount.scale() > 2) throw bad("Loan " + contract + ": the fee is above zero, with at most two decimals. Nothing was saved.");
        if (note != null && note.length() > 500) throw bad("The note can be at most 500 characters. Nothing was saved.");
        if (on.isBefore(((Date) l.get("released_on")).toLocalDate())) throw bad("Loan " + contract + " was released on " + l.get("released_on") + "; a fee cannot come before it. Nothing was saved.");
        requireOpen(on, "The fee on loan " + contract);
        if (balanceAt(loanId, on).signum() == 0) throw conflict("Loan " + contract + " is paid off on " + on + ", so no fee can be added to it. Nothing was saved.");
        return insertEntry(loanId, on, "FEE", BigDecimal.ZERO, BigDecimal.ZERO, amount, null, null, note, null, user);
    }

    long insertEntry(long loanId, LocalDate on, String kind, BigDecimal principal, BigDecimal interest, String receipt, Long reverses, String note, String uploadRef, String user) {
        return insertEntry(loanId, on, kind, principal, interest, BigDecimal.ZERO, receipt, reverses, note, uploadRef, user);
    }

    long insertEntry(long loanId, LocalDate on, String kind, BigDecimal principal, BigDecimal interest, BigDecimal fee, String receipt, Long reverses, String note, String uploadRef,
                     String user) {
        return jdbc.queryForObject("""
                INSERT INTO cic_loan_entry (loan_id, entry_on, kind, principal, interest, fee, receipt_no, reverses_id, note, batch_ref, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
                """, Long.class, loanId, Date.valueOf(on), kind, principal, interest, fee, receipt, reverses, note == null || note.isBlank() ? null : note.trim(), uploadRef, user,
            Timestamp.valueOf(LocalDateTime.now()));
    }

    /** Replaces the schedule whole. The principal of the instalments must add up to the amount granted. */
    public void replaceSchedule(long loanId, List<LoanStanding.Instalment> rows) {
        Map<String, Object> l = loan(loanId);
        String contract = contractNo(l);
        if (rows.isEmpty()) throw bad("Loan " + contract + ": the schedule has no instalments. Nothing was saved.");
        BigDecimal sum = BigDecimal.ZERO;
        java.util.Set<Integer> seqs = new java.util.HashSet<>();
        for (LoanStanding.Instalment i : rows) {
            if (i.principal().signum() < 0 || i.interest().signum() < 0) throw bad("Loan " + contract + ", instalment " + i.seq() + ": amounts cannot be negative. Nothing was saved.");
            if (!seqs.add(i.seq())) throw bad("Loan " + contract + ": instalment " + i.seq() + " appears twice. Nothing was saved.");
            sum = sum.add(i.principal());
        }
        BigDecimal amount = (BigDecimal) l.get("amount");
        if (sum.subtract(amount).abs().compareTo(new BigDecimal("0.01")) > 0) {
            throw bad("Loan " + contract + ": the principal of the instalments adds up to " + sum + " but the amount granted is " + amount + ". Copy the whole schedule. Nothing was saved.");
        }
        jdbc.update("DELETE FROM cic_loan_schedule WHERE loan_id = ?", loanId);
        jdbc.batchUpdate("INSERT INTO cic_loan_schedule (loan_id, seq, due_on, principal, interest) VALUES (?, ?, ?, ?, ?)",
            rows.stream().map((i) -> new Object[] {loanId, i.seq(), Date.valueOf(i.dueOn()), i.principal(), i.interest()}).toList());
    }
}

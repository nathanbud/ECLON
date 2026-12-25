package ph.coop.cic.cic;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * What the CIC was told about each loan ({@code cic_loan_history}), written when a batch reaches Generate File. The next batch reads it: a loan the CIC still has
 * open and that is now paid off is sent closed even if a month was missed, a loan already sent closed is not sent again, and a loan the CIC has open that is missing
 * from the new import is pointed out.
 */
@Component
public class LoanHistory {

    public static final String OPEN = "OPEN", CLOSED = "CLOSED";
    private static final Logger log = LoggerFactory.getLogger(LoanHistory.class);

    private final JdbcTemplate jdbc;

    LoanHistory(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** One contract as the CIC last received it. */
    public record Sent(String contractNo, int branch, int memberNo, String loanTypeName, long referenceNo, String standing, LocalDate cutOff, String batchRef) {}

    /** Records the loans a submitted batch carried, from its import; records left out are not. Does nothing when the batch is already recorded. Returns the rows written. */
    int record(long batchId) {
        Integer have = jdbc.queryForObject("SELECT COUNT(*) FROM cic_loan_history WHERE batch_id = ?", Integer.class, batchId);
        if (have != null && have > 0) return 0;
        Map<String, Object> b = jdbc.queryForMap("SELECT import_id, cut_off_date FROM cic_batch WHERE id = ?", batchId);
        if (b.get("import_id") == null) return 0;
        Set<String> carried = new HashSet<>(jdbc.queryForList(
            "SELECT contract_no FROM cic_record WHERE batch_id = ? AND record_type <> 'ID' AND excluded = 0 AND contract_no IS NOT NULL", String.class, batchId));
        if (carried.isEmpty()) return 0;
        Timestamp now = Timestamp.valueOf(LocalDateTime.now());
        List<Object[]> rows = new ArrayList<>();
        for (Map<String, Object> l : jdbc.queryForList("""
                SELECT branch, member_no, loan_type, loan_type_name, reference_no, amount, balance, past_due_principal, days_past_due, status, paid_off_on, unpaid_charges
                FROM cic_import_loan WHERE import_id = ? ORDER BY branch, member_no, loan_type, reference_no
                """, b.get("import_id"))) {
            int branch = ((Number) l.get("branch")).intValue();
            String contract = Csdf1.contractNo(branch, ((Number) l.get("loan_type")).intValue(), ((Number) l.get("reference_no")).longValue());
            if (!carried.remove(contract)) continue;
            boolean closed = ((java.math.BigDecimal) l.get("balance")).signum() == 0;
            rows.add(new Object[] {batchId, contract, b.get("cut_off_date"), branch, l.get("member_no"), l.get("loan_type"), l.get("loan_type_name"), l.get("reference_no"),
                l.get("amount"), l.get("balance"), l.get("past_due_principal"), l.get("days_past_due"), l.get("status"), l.get("paid_off_on"), closed ? CLOSED : OPEN, now, l.get("unpaid_charges")});
        }
        jdbc.batchUpdate("""
                INSERT INTO cic_loan_history (batch_id, contract_no, cut_off_date, branch, member_no, loan_type, loan_type_name, reference_no, amount, balance,
                                              past_due_principal, days_past_due, status, paid_off_on, standing, recorded_at, unpaid_charges)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, rows);
        return rows.size();
    }

    /** Each contract as the CIC last received it in a batch sent before {@code cutOff}, by contract number. */
    public Map<String, Sent> before(LocalDate cutOff) {
        Map<String, Sent> out = new HashMap<>();
        jdbc.query("""
                SELECT DISTINCT ON (h.contract_no) h.contract_no, h.branch, h.member_no, h.loan_type_name, h.reference_no, h.standing, h.cut_off_date, b.ref
                FROM cic_loan_history h JOIN cic_batch b ON b.id = h.batch_id
                WHERE h.cut_off_date < ?
                ORDER BY h.contract_no, h.cut_off_date DESC, h.batch_id DESC
                """, (rs) -> {
            out.put(rs.getString("contract_no"), new Sent(rs.getString("contract_no"), rs.getInt("branch"), rs.getInt("member_no"), rs.getString("loan_type_name"),
                rs.getLong("reference_no"), rs.getString("standing"), rs.getDate("cut_off_date").toLocalDate(), rs.getString("ref")));
        }, Date.valueOf(cutOff));
        return out;
    }

    /** Batches sent before this history was kept are recorded once, when the server starts. */
    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void recordEarlierBatches() {
        int n = 0;
        for (Long id : jdbc.queryForList("""
                SELECT b.id FROM cic_batch b WHERE b.status = 'SUBMITTED'
                AND NOT EXISTS (SELECT 1 FROM cic_loan_history h WHERE h.batch_id = b.id) ORDER BY b.cut_off_date, b.id
                """, Long.class)) {
            n += record(id);
        }
        if (n > 0) log.info("Loan history: {} loans recorded from submissions sent before it was kept.", n);
    }
}

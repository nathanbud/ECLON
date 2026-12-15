package ph.coop.cic.members;

import static ph.coop.cic.web.ApiErrors.notFound;

import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import ph.coop.cic.cic.Csdf1;

/**
 * Members and their loans as the CIC sees them: read only, from one import (the newest unless another is chosen), with what was sent to the CIC about each in
 * the batches made so far. Nothing here changes data: corrections go into the cooperative's own system and come back with the next import.
 */
@RestController
@RequestMapping("/api/members")
@PreAuthorize("hasAnyRole('ADMIN', 'CIC_OFFICER')")
public class MemberController {

    private final JdbcTemplate jdbc;

    MemberController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * The import's borrowers, a page at a time, with their loans summed: {@code q} finds a name or member number, {@code show} is all, open (has an open loan) or
     * pastdue (has days past due). {@code import} is null when nothing has been imported yet.
     */
    @GetMapping
    public Map<String, Object> list(@RequestParam(required = false) Long importId, @RequestParam(required = false) String q, @RequestParam(defaultValue = "all") String show,
                                    @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        Map<String, Object> imp = importOf(importId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("import", imp);
        if (imp == null) {
            out.put("total", 0L);
            out.put("items", List.of());
            return out;
        }
        size = Math.max(1, Math.min(size, 200));
        List<Object> args = new ArrayList<>();
        args.add(imp.get("id"));
        StringBuilder where = new StringBuilder(" WHERE m.import_id = ?");
        String term = q == null ? "" : q.trim();
        if (!term.isEmpty()) {
            where.append(" AND (CAST(m.member_no AS text) = ? OR concat_ws(' ', m.first_name, m.middle_name, m.last_name) ILIKE ? OR concat_ws(', ', m.last_name, m.first_name) ILIKE ?)");
            String like = "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            args.add(term.replaceFirst("^0+(?=\\d)", ""));
            args.add(like);
            args.add(like);
        }
        if (show.equals("open")) where.append(" AND s.open_loans > 0");
        else if (show.equals("pastdue")) where.append(" AND s.days_past_due > 0");
        String from = """
                FROM cic_import_borrower m
                LEFT JOIN (SELECT branch, member_no, COUNT(*) AS loans, COUNT(*) FILTER (WHERE paid_off_on IS NULL AND balance > 0) AS open_loans,
                                  COALESCE(SUM(balance), 0) AS balance, COALESCE(SUM(past_due_principal), 0) AS past_due, COALESCE(MAX(days_past_due), 0) AS days_past_due
                           FROM cic_import_loan WHERE import_id = ? GROUP BY branch, member_no) s ON s.branch = m.branch AND s.member_no = m.member_no
                """;
        List<Object> all = new ArrayList<>();
        all.add(imp.get("id"));
        all.addAll(args);
        long total = jdbc.queryForObject("SELECT COUNT(*) " + from + where, Long.class, all.toArray());
        List<Object> paged = new ArrayList<>(all);
        paged.add(size);
        paged.add(Math.max(0, page) * size);
        List<Map<String, Object>> items = jdbc.queryForList("""
                SELECT m.branch, m.member_no, m.last_name, m.first_name, m.middle_name, m.suffix, m.birth_date, m.tin,
                       COALESCE(s.loans, 0) AS loans, COALESCE(s.open_loans, 0) AS open_loans, COALESCE(s.balance, 0) AS balance,
                       COALESCE(s.past_due, 0) AS past_due, COALESCE(s.days_past_due, 0) AS days_past_due
                """ + from + where + " ORDER BY m.last_name, m.first_name, m.branch, m.member_no LIMIT ? OFFSET ?", paged.toArray())
            .stream().map(MemberController::plain).toList();
        out.put("total", total);
        out.put("items", items);
        return out;
    }

    /** One member in the import: the details the CIC receives, each loan with its CIC contract number, and the batches that carried them. */
    @GetMapping("/{branch}/{memberNo}")
    public Map<String, Object> member(@PathVariable int branch, @PathVariable int memberNo, @RequestParam(required = false) Long importId) {
        Map<String, Object> imp = importOf(importId);
        if (imp == null) throw notFound("Nothing has been imported yet, so there are no members to show. Import the cooperative's file under Data imports.");
        long id = ((Number) imp.get("id")).longValue();
        List<Map<String, Object>> m = jdbc.queryForList("SELECT * FROM cic_import_borrower WHERE import_id = ? AND branch = ? AND member_no = ?", id, branch, memberNo);
        if (m.isEmpty()) throw notFound("Member " + memberNo + " of branch " + branch + " is not in import " + imp.get("ref") + ". Choose another import, or check the member number.");
        String subject = Csdf1.subjectKey(branch, memberNo);

        // the latest batch record of each contract this member had, to show beside the loan what the CIC last received
        Map<String, Map<String, Object>> sent = new HashMap<>();
        for (Map<String, Object> r : jdbc.queryForList("""
                SELECT DISTINCT ON (r.contract_no) r.contract_no, r.status, r.excluded, b.ref, b.cut_off_date, b.status AS batch_status
                FROM cic_record r JOIN cic_batch b ON b.id = r.batch_id
                WHERE r.subject_key = ? AND r.record_type <> 'ID' AND r.contract_no IS NOT NULL
                ORDER BY r.contract_no, b.cut_off_date DESC, b.id DESC
                """, subject)) {
            sent.put((String) r.get("contract_no"), plain(r));
        }
        // what the CIC was told about each of the member's loans, batch by batch (written when a batch is recorded as submitted), newest first
        Map<String, List<Map<String, Object>>> told = new LinkedHashMap<>();
        for (Map<String, Object> h : jdbc.queryForList("""
                SELECT h.contract_no, h.cut_off_date, b.ref, h.balance, h.past_due_principal, h.days_past_due, h.status, h.paid_off_on, h.standing,
                       h.loan_type, h.loan_type_name, h.reference_no, h.amount
                FROM cic_loan_history h JOIN cic_batch b ON b.id = h.batch_id
                WHERE h.branch = ? AND h.member_no = ? AND h.cut_off_date <= ?
                ORDER BY h.contract_no, h.cut_off_date DESC, h.batch_id DESC
                """, branch, memberNo, java.sql.Date.valueOf(String.valueOf(imp.get("cut_off_date"))))) {
            told.computeIfAbsent((String) h.get("contract_no"), (k) -> new ArrayList<>()).add(plain(h));
        }
        List<Map<String, Object>> loans = new ArrayList<>();
        for (Map<String, Object> l : jdbc.queryForList("SELECT * FROM cic_import_loan WHERE import_id = ? AND branch = ? AND member_no = ? ORDER BY released_on DESC, loan_type, reference_no", id, branch, memberNo)) {
            Map<String, Object> row = plain(l);
            String contract = Csdf1.contractNo(branch, ((Number) l.get("loan_type")).intValue(), ((Number) l.get("reference_no")).longValue());
            row.put("contract_no", contract);
            row.put("last_sent", sent.get(contract));
            row.put("history", told.getOrDefault(contract, List.of()));
            told.remove(contract);
            loans.add(row);
        }
        // loans the CIC was last told are open that this import does not have: the next batch neither updates nor closes them
        List<Map<String, Object>> missing = told.values().stream().filter((h) -> "OPEN".equals(h.get(0).get("standing"))).map((h) -> {
            Map<String, Object> row = new LinkedHashMap<>(h.get(0));
            row.put("history", h);
            return row;
        }).toList();
        List<Map<String, Object>> batches = jdbc.queryForList("""
                SELECT b.id, b.ref, b.cut_off_date, b.status, b.submitted_at, b.submission_reference,
                       MAX(CASE WHEN r.record_type = 'ID' THEN r.status END) AS subject_status,
                       COUNT(*) FILTER (WHERE r.record_type <> 'ID') AS contracts,
                       COUNT(*) FILTER (WHERE r.status = 'ERROR') AS errors,
                       COUNT(*) FILTER (WHERE r.status = 'WARNING') AS warnings,
                       BOOL_OR(r.excluded = 1) AS excluded
                FROM cic_record r JOIN cic_batch b ON b.id = r.batch_id
                WHERE r.subject_key = ?
                GROUP BY b.id ORDER BY b.cut_off_date DESC, b.id DESC
                """, subject).stream().map(MemberController::plain).toList();

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("import", imp);
        out.put("subject_key", subject);
        out.put("member", plain(m.get(0)));
        out.put("loans", loans);
        out.put("missing", missing);
        out.put("batches", batches);
        return out;
    }

    /** The chosen import, or the newest (by cut-off, then by when it was taken); null when there is none. */
    private Map<String, Object> importOf(Long importId) {
        List<Map<String, Object>> rows = importId == null
            ? jdbc.queryForList("SELECT id, ref, cut_off_date, borrowers, loans FROM cic_import ORDER BY cut_off_date DESC, id DESC LIMIT 1")
            : jdbc.queryForList("SELECT id, ref, cut_off_date, borrowers, loans FROM cic_import WHERE id = ?", importId);
        if (rows.isEmpty()) {
            if (importId != null) throw notFound("Import not found. It may have been removed; choose another.");
            return null;
        }
        return plain(rows.get(0));
    }

    private static Map<String, Object> plain(Map<String, Object> row) {
        Map<String, Object> out = new LinkedHashMap<>();
        row.forEach((k, v) -> out.put(k, v instanceof Timestamp t ? t.toLocalDateTime().toString() : v instanceof java.util.Date d ? d.toString() : v));
        return out;
    }
}

package ph.coop.cic.ledger;

import static ph.coop.cic.web.ApiErrors.bad;
import static ph.coop.cic.web.ApiErrors.conflict;
import static ph.coop.cic.web.ApiErrors.notFound;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import ph.coop.cic.audit.AuditLog;
import ph.coop.cic.imports.Columns;
import ph.coop.cic.imports.ImportParser;
import ph.coop.cic.imports.Sheets;

/**
 * The loan ledger (see V6): started once from an import, then kept month to month (members, loans with their schedules, payments as on the receipt, status changes),
 * and turned into a month's import as at a cut-off. One person with CIC access may do every step; each is audited; entries are never changed, only reversed.
 */
@RestController
@RequestMapping("/api/ledger")
@PreAuthorize("hasAnyRole('ADMIN', 'CIC_OFFICER')")
public class LedgerController {

    /** The member columns that can be set, as the import names them. */
    static final List<String> MEMBER_FIELDS = List.of("last_name", "first_name", "middle_name", "suffix", "gender", "civil_status", "birth_date", "tin", "sss", "gsis", "philhealth",
        "pagibig", "mobile", "street", "barangay", "city", "province", "prov_street", "prov_barangay", "prov_city", "prov_province", "employer", "spouse_first_name",
        "spouse_last_name", "spouse_middle_name", "beneficiaries");

    public record Start(long importId) {}
    public record MemberIn(Integer branch, Integer memberNo, Map<String, String> fields, String reason) {}
    public record InstalmentIn(Integer seq, String dueOn, BigDecimal principal, BigDecimal interest) {}
    public record LoanIn(Integer branch, Integer memberNo, Integer loanType, String loanTypeName, Long referenceNo, Integer cicContractType, BigDecimal amount, String releasedOn,
                         String maturesOn, String paymentMode, List<InstalmentIn> schedule) {}
    public record ScheduleIn(List<InstalmentIn> schedule, String reason) {}
    public record PaymentIn(String paidOn, BigDecimal principal, BigDecimal interest, String receiptNo, String note) {}
    public record Reason(String reason) {}
    public record StatusIn(String status, String on, String reason) {}
    public record SnapshotIn(String cutOffDate, String note) {}

    private final JdbcTemplate jdbc;
    private final Ledger ledger;

    LedgerController(JdbcTemplate jdbc, Ledger ledger) {
        this.jdbc = jdbc;
        this.ledger = ledger;
    }

    // ---- the ledger as a whole --------------------------------------------------------------------------------------

    @GetMapping
    public Map<String, Object> status() {
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, Object> s = ledger.start();
        out.put("started", s != null);
        if (s != null) {
            out.put("importRef", s.get("import_ref"));
            out.put("startCutOff", s.get("cut_off_date").toString());
            out.put("startedBy", s.get("started_by"));
            out.put("members", jdbc.queryForObject("SELECT COUNT(*) FROM cic_member", Long.class));
            out.put("loans", jdbc.queryForObject("SELECT COUNT(*) FROM cic_loan", Long.class));
            out.put("withoutSchedule", jdbc.queryForObject("SELECT COUNT(*) FROM cic_loan l WHERE NOT EXISTS (SELECT 1 FROM cic_loan_schedule s WHERE s.loan_id = l.id)", Long.class));
        }
        LocalDate closed = ledger.closedThrough();
        out.put("closedThrough", closed == null ? null : closed.toString());
        return out;
    }

    /**
     * Starts the ledger once from an import: its borrowers become the members, its loans with a balance the loans, each opened with its release (the amount granted, on the
     * release date) and the principal already paid (on the import's cut-off). Written-off and litigation status carry over. Schedules are uploaded next.
     */
    @PostMapping("/start")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public Map<String, Object> start(@RequestBody Start in, Authentication auth) {
        if (ledger.start() != null) throw conflict("The loan ledger was already started from import " + ledger.start().get("import_ref") + ". It starts once. Nothing was changed.");
        List<Map<String, Object>> imp = jdbc.queryForList("SELECT id, ref, cut_off_date FROM cic_import WHERE id = ?", in.importId());
        if (imp.isEmpty()) throw notFound("Import not found. Nothing was changed.");
        String ref = (String) imp.get(0).get("ref");
        Date cutOff = (Date) imp.get(0).get("cut_off_date");
        Integer orphans = jdbc.queryForObject("""
                SELECT COUNT(*) FROM cic_import_loan l WHERE l.import_id = ? AND l.balance > 0
                AND NOT EXISTS (SELECT 1 FROM cic_import_borrower b WHERE b.import_id = l.import_id AND b.branch = l.branch AND b.member_no = l.member_no)
                """, Integer.class, in.importId());
        if (orphans != null && orphans > 0) throw conflict(orphans + " open loans in import " + ref + " belong to members who are not in its borrowers, so the ledger cannot start from it."
            + " Import the file again with those members, then start from the new import. Nothing was changed.");
        String user = auth.getName();
        Timestamp now = Timestamp.valueOf(LocalDateTime.now());
        int members = jdbc.update("""
                INSERT INTO cic_member (branch, member_no, last_name, first_name, middle_name, suffix, gender, civil_status, birth_date, tin, sss, gsis, philhealth, pagibig, mobile,
                  street, barangay, city, province, prov_street, prov_barangay, prov_city, prov_province, employer, spouse_first_name, spouse_last_name, spouse_middle_name,
                  beneficiaries, added_by, added_at)
                SELECT branch, member_no, last_name, first_name, middle_name, suffix, gender, civil_status, birth_date, tin, sss, gsis, philhealth, pagibig, mobile,
                  street, barangay, city, province, prov_street, prov_barangay, prov_city, prov_province, employer, spouse_first_name, spouse_last_name, spouse_middle_name,
                  beneficiaries, ?, ? FROM cic_import_borrower WHERE import_id = ?
                """, user, now, in.importId());
        int loans = 0;
        for (Map<String, Object> l : jdbc.queryForList("SELECT * FROM cic_import_loan WHERE import_id = ? AND balance > 0 ORDER BY branch, member_no, loan_type, reference_no", in.importId())) {
            Long id = jdbc.queryForObject("""
                    INSERT INTO cic_loan (branch, member_no, loan_type, loan_type_name, reference_no, cic_contract_type, amount, released_on, matures_on, payment_mode,
                      opening_last_payment_on, opening_last_payment_amount, added_by, added_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
                    """, Long.class, l.get("branch"), l.get("member_no"), l.get("loan_type"), l.get("loan_type_name"), l.get("reference_no"), l.get("cic_contract_type"),
                l.get("amount"), l.get("released_on"), l.get("matures_on"), l.get("payment_mode"), l.get("last_payment_on"), l.get("last_payment_amount"), user, now);
            BigDecimal amount = (BigDecimal) l.get("amount"), balance = (BigDecimal) l.get("balance");
            ledger.insertEntry(id, ((Date) l.get("released_on")).toLocalDate(), "RELEASE", amount, BigDecimal.ZERO, null, null, "Granted, from import " + ref, ref, user);
            if (balance.compareTo(amount) != 0) {
                ledger.insertEntry(id, cutOff.toLocalDate(), "OPENING", balance.subtract(amount), BigDecimal.ZERO, null, null, "Principal paid by " + cutOff + ", from import " + ref, ref, user);
            }
            if (l.get("status") != null) {
                jdbc.update("INSERT INTO cic_loan_status (loan_id, status_on, status, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                    id, cutOff, l.get("status"), "From import " + ref, user, now);
            }
            loans++;
        }
        jdbc.update("INSERT INTO cic_ledger_start (id, import_id, cut_off_date, started_by, started_at) VALUES (1, ?, ?, ?, ?)", in.importId(), cutOff, user, now);
        AuditLog.write(jdbc, user, "ledger.started", "ledger", ref, null, members + " members, " + loans + " open loans as at " + cutOff, null);
        return status();
    }

    // ---- members ----------------------------------------------------------------------------------------------------

    @GetMapping("/members")
    public Map<String, Object> members(@RequestParam(required = false) String q, @RequestParam(defaultValue = "0") int page) {
        ledger.requireStart();
        List<Object> args = new ArrayList<>();
        String where = search(q, "m", args);
        long total = jdbc.queryForObject("SELECT COUNT(*) FROM cic_member m" + where, Long.class, args.toArray());
        args.add(50);
        args.add(Math.max(0, page) * 50);
        List<Map<String, Object>> items = jdbc.queryForList("""
                SELECT m.branch, m.member_no, m.last_name, m.first_name, m.middle_name, m.suffix, m.birth_date, m.tin, m.mobile,
                       (SELECT COUNT(*) FROM cic_loan l WHERE l.branch = m.branch AND l.member_no = m.member_no) AS loans
                FROM cic_member m""" + where + " ORDER BY m.last_name, m.first_name, m.branch, m.member_no LIMIT ? OFFSET ?", args.toArray()).stream().map(LedgerController::plain).toList();
        return Map.of("total", total, "items", items);
    }

    @GetMapping("/members/{branch}/{memberNo}")
    public Map<String, Object> member(@PathVariable int branch, @PathVariable int memberNo) {
        Map<String, Object> m = memberRow(branch, memberNo);
        Map<String, Object> out = new LinkedHashMap<>(plain(m));
        out.put("loans", jdbc.queryForList("SELECT id, loan_type, loan_type_name, reference_no, amount, released_on FROM cic_loan WHERE branch = ? AND member_no = ? ORDER BY released_on DESC, id DESC",
            branch, memberNo).stream().map((l) -> {
                Map<String, Object> r = new LinkedHashMap<>(plain(l));
                r.put("contract_no", Ledger.contractNo(l));
                r.put("balance", ledger.balanceNow(((Number) l.get("id")).longValue()));
                return r;
            }).toList());
        return out;
    }

    @PostMapping("/members")
    @Transactional
    public Map<String, Object> addMember(@RequestBody MemberIn in, Authentication auth) {
        ledger.requireStart();
        if (in.branch() == null || in.branch() < 1 || in.branch() > 99) throw bad("The branch is a number from 1 to 99. Nothing was saved.");
        if (in.memberNo() == null || in.memberNo() < 1) throw bad("The member number is a whole number above 0, up to 9 digits. Nothing was saved.");
        Integer have = jdbc.queryForObject("SELECT COUNT(*) FROM cic_member WHERE branch = ? AND member_no = ?", Integer.class, in.branch(), in.memberNo());
        if (have != null && have > 0) throw conflict("Member " + in.branch() + "-" + in.memberNo() + " is already in the ledger. Open it to change the details. Nothing was saved.");
        Map<String, Object> v = memberValues(in.fields());
        if (v.get("last_name") == null || v.get("first_name") == null) throw bad("The last name and first name are needed. Nothing was saved.");
        List<String> cols = new ArrayList<>(List.of("branch", "member_no", "added_by", "added_at"));
        List<Object> args = new ArrayList<>(List.of(in.branch(), in.memberNo(), auth.getName(), Timestamp.valueOf(LocalDateTime.now())));
        v.forEach((k, x) -> { cols.add(k); args.add(k.equals("beneficiaries") && x == null ? 0 : x instanceof LocalDate d ? Date.valueOf(d) : x); });
        jdbc.update("INSERT INTO cic_member (" + String.join(", ", cols) + ") VALUES (" + "?, ".repeat(cols.size() - 1) + "?)", args.toArray());
        AuditLog.write(jdbc, auth.getName(), "ledger.member.added", "member", in.branch() + "-" + in.memberNo(), null, describe(v), null);
        return member(in.branch(), in.memberNo());
    }

    @PutMapping("/members/{branch}/{memberNo}")
    @Transactional
    public Map<String, Object> changeMember(@PathVariable int branch, @PathVariable int memberNo, @RequestBody MemberIn in, Authentication auth) {
        Map<String, Object> m = memberRow(branch, memberNo);
        String reason = need(in.reason(), "Give the reason for the change; it is kept in the audit log.");
        Map<String, Object> v = memberValues(in.fields());
        Map<String, Object> was = new LinkedHashMap<>(), now = new LinkedHashMap<>();
        for (String k : MEMBER_FIELDS) {
            Object before = m.get(k) instanceof Date d ? d.toLocalDate() : m.get(k);
            Object after = v.get(k);
            if (k.equals("beneficiaries") && after == null) after = 0;
            if (!Objects.equals(before == null ? null : before.toString(), after == null ? null : after.toString())) { was.put(k, before); now.put(k, after); }
        }
        if (now.isEmpty()) throw bad("Nothing was changed: the details are the same as before.");
        if (v.get("last_name") == null || v.get("first_name") == null) throw bad("The last name and first name are needed. Nothing was saved.");
        List<Object> args = new ArrayList<>();
        StringBuilder set = new StringBuilder();
        for (Map.Entry<String, Object> e : now.entrySet()) {
            set.append(e.getKey()).append(" = ?, ");
            args.add(e.getKey().equals("beneficiaries") && e.getValue() == null ? 0 : e.getValue() instanceof LocalDate d ? Date.valueOf(d) : e.getValue());
        }
        args.addAll(List.of(auth.getName(), Timestamp.valueOf(LocalDateTime.now()), branch, memberNo));
        jdbc.update("UPDATE cic_member SET " + set + "changed_by = ?, changed_at = ? WHERE branch = ? AND member_no = ?", args.toArray());
        AuditLog.write(jdbc, auth.getName(), "ledger.member.changed", "member", branch + "-" + memberNo, describe(was), describe(now), reason);
        return member(branch, memberNo);
    }

    // ---- loans ------------------------------------------------------------------------------------------------------

    @GetMapping("/loans")
    public Map<String, Object> loans(@RequestParam(required = false) String q, @RequestParam(defaultValue = "open") String show, @RequestParam(defaultValue = "0") int page) {
        ledger.requireStart();
        List<Object> args = new ArrayList<>();
        String where = search(q, "m", args);
        String bal = "(SELECT COALESCE(SUM(e.principal), 0) FROM cic_loan_entry e WHERE e.loan_id = l.id)";
        if (show.equals("open")) where += (where.isEmpty() ? " WHERE " : " AND ") + bal + " > 0";
        else if (show.equals("noschedule")) where += (where.isEmpty() ? " WHERE " : " AND ") + "NOT EXISTS (SELECT 1 FROM cic_loan_schedule s WHERE s.loan_id = l.id)";
        String from = " FROM cic_loan l JOIN cic_member m ON m.branch = l.branch AND m.member_no = l.member_no";
        long total = jdbc.queryForObject("SELECT COUNT(*)" + from + where, Long.class, args.toArray());
        args.add(50);
        args.add(Math.max(0, page) * 50);
        List<Map<String, Object>> items = jdbc.queryForList("SELECT l.id, l.branch, l.member_no, l.loan_type, l.loan_type_name, l.reference_no, l.amount, l.released_on, "
            + "m.last_name, m.first_name, " + bal + " AS balance, EXISTS (SELECT 1 FROM cic_loan_schedule s WHERE s.loan_id = l.id) AS has_schedule"
            + from + where + " ORDER BY m.last_name, m.first_name, l.released_on DESC, l.id LIMIT ? OFFSET ?", args.toArray()).stream().map((l) -> {
                Map<String, Object> r = new LinkedHashMap<>(plain(l));
                r.put("contract_no", Ledger.contractNo(l));
                r.put("status", ledger.statusAt(((Number) l.get("id")).longValue(), LocalDate.now()));
                return r;
            }).toList();
        return Map.of("total", total, "items", items);
    }

    /** One loan as at a date (today by default): its terms, schedule, entries, status changes and standing. */
    @GetMapping("/loans/{id}")
    public Map<String, Object> loan(@PathVariable long id, @RequestParam(required = false) String asOf) {
        Map<String, Object> l = ledger.loan(id);
        LocalDate on = asOf == null || asOf.isBlank() ? LocalDate.now() : date(asOf, "The date");
        Map<String, Object> out = new LinkedHashMap<>(plain(l));
        out.put("contract_no", Ledger.contractNo(l));
        Map<String, Object> m = memberRow(((Number) l.get("branch")).intValue(), ((Number) l.get("member_no")).intValue());
        out.put("member_name", name(m));
        out.put("as_of", on.toString());
        out.put("balance", ledger.balanceAt(id, on));
        out.put("status", ledger.statusAt(id, on));
        out.put("paid_off_on", str(ledger.paidOffOn(id, on)));
        Map<String, Object> last = ledger.lastPayment(id, on);
        out.put("last_payment_on", last != null ? last.get("entry_on").toString() : str(l.get("opening_last_payment_on")));
        out.put("last_payment_amount", last != null ? last.get("amount") : l.get("opening_last_payment_amount"));
        out.put("figures", ledger.figures(l, on));
        out.put("schedule", ledger.schedule(id));
        out.put("entries", jdbc.queryForList("""
                SELECT e.id, e.entry_on, e.kind, e.principal, e.interest, e.fee, e.receipt_no, e.reverses_id, e.note, e.batch_ref, e.created_by, e.created_at,
                       (SELECT x.id FROM cic_loan_entry x WHERE x.reverses_id = e.id) AS reversed_by
                FROM cic_loan_entry e WHERE e.loan_id = ? ORDER BY e.entry_on, e.id
                """, id).stream().map(LedgerController::plain).toList());
        out.put("statuses", jdbc.queryForList("SELECT status_on, status, reason, created_by, created_at FROM cic_loan_status WHERE loan_id = ? ORDER BY status_on, id", id)
            .stream().map(LedgerController::plain).toList());
        out.put("closed_through", str(ledger.closedThrough()));
        return out;
    }

    @PostMapping("/loans")
    @Transactional
    public Map<String, Object> addLoan(@RequestBody LoanIn in, Authentication auth) {
        ledger.requireStart();
        if (in.branch() == null || in.memberNo() == null) throw bad("Choose the member. Nothing was saved.");
        memberRow(in.branch(), in.memberNo());
        if (in.loanType() == null || in.loanType() < 0 || in.loanType() > 99) throw bad("The loan type code is a number up to 2 digits. Nothing was saved.");
        if (in.referenceNo() == null || in.referenceNo() < 1 || in.referenceNo() > 9_999_999_999L) throw bad("The reference number is a whole number up to 10 digits. Nothing was saved.");
        if (in.cicContractType() != null && (in.cicContractType() < 0 || in.cicContractType() > 99)) throw bad("The CIC contract type is a number up to 2 digits. Nothing was saved.");
        if (in.amount() == null || in.amount().signum() <= 0 || in.amount().scale() > 2) throw bad("The amount granted is above zero, with at most two decimals. Nothing was saved.");
        LocalDate released = date(in.releasedOn(), "The release date");
        if (released.isAfter(LocalDate.now())) throw bad("The release date cannot be in the future. Nothing was saved.");
        LocalDate matures = in.maturesOn() == null || in.maturesOn().isBlank() ? null : date(in.maturesOn(), "The maturity date");
        if (matures != null && matures.isBefore(released)) throw bad("The loan cannot mature before it is released. Nothing was saved.");
        Integer mode = ImportParser.paymentMode(in.paymentMode());
        if (mode == null) throw bad("The payment mode must be Daily, Weekly, Semi-monthly, Monthly, Quarterly, Semi-annual, Annual or Lump sum. Nothing was saved.");
        Integer have = jdbc.queryForObject("SELECT COUNT(*) FROM cic_loan WHERE branch = ? AND loan_type = ? AND reference_no = ?", Integer.class, in.branch(), in.loanType(), in.referenceNo());
        if (have != null && have > 0) throw conflict("A loan of type " + in.loanType() + " with reference " + in.referenceNo() + " is already in branch " + in.branch() + ". Nothing was saved.");
        String typeName = in.loanTypeName() == null || in.loanTypeName().isBlank() ? null : in.loanTypeName().trim();
        Long id = jdbc.queryForObject("""
                INSERT INTO cic_loan (branch, member_no, loan_type, loan_type_name, reference_no, cic_contract_type, amount, released_on, matures_on, payment_mode, added_by, added_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
                """, Long.class, in.branch(), in.memberNo(), in.loanType(), typeName, in.referenceNo(), in.cicContractType(), in.amount(), Date.valueOf(released),
            matures == null ? null : Date.valueOf(matures), mode, auth.getName(), Timestamp.valueOf(LocalDateTime.now()));
        ledger.insertEntry(id, released, "RELEASE", in.amount(), BigDecimal.ZERO, null, null, "Granted", null, auth.getName());
        if (in.schedule() != null && !in.schedule().isEmpty()) ledger.replaceSchedule(id, instalments(in.schedule()));
        Map<String, Object> l = ledger.loan(id);
        AuditLog.write(jdbc, auth.getName(), "ledger.loan.added", "loan", Ledger.contractNo(l), null,
            "member " + in.branch() + "-" + in.memberNo() + ", " + in.amount() + " released " + released + (in.schedule() == null || in.schedule().isEmpty() ? ", no schedule yet" : ", " + in.schedule().size() + " instalments"), null);
        return loan(id, null);
    }

    @PutMapping("/loans/{id}/schedule")
    @Transactional
    public Map<String, Object> schedule(@PathVariable long id, @RequestBody ScheduleIn in, Authentication auth) {
        Map<String, Object> l = ledger.loan(id);
        boolean had = !ledger.schedule(id).isEmpty();
        String reason = had ? need(in.reason(), "The loan has a schedule already: give the reason for replacing it; it is kept in the audit log.") : null;
        List<LoanStanding.Instalment> rows = instalments(in.schedule() == null ? List.of() : in.schedule());
        int before = ledger.schedule(id).size();
        ledger.replaceSchedule(id, rows);
        AuditLog.write(jdbc, auth.getName(), had ? "ledger.schedule.replaced" : "ledger.schedule.added", "loan", Ledger.contractNo(l), had ? before + " instalments" : null,
            rows.size() + " instalments", reason);
        return loan(id, null);
    }

    @PostMapping("/loans/{id}/payments")
    @Transactional
    public Map<String, Object> pay(@PathVariable long id, @RequestBody PaymentIn in, Authentication auth) {
        Map<String, Object> l = ledger.loan(id);
        LocalDate on = date(in.paidOn(), "The payment date");
        long entry = ledger.pay(id, on, in.principal(), in.interest(), in.receiptNo(), in.note(), null, auth.getName());
        AuditLog.write(jdbc, auth.getName(), "ledger.payment", "loan", Ledger.contractNo(l), null,
            "entry " + entry + ": " + on + ", principal " + nz(in.principal()) + ", interest " + nz(in.interest()) + (in.receiptNo() == null || in.receiptNo().isBlank() ? "" : ", receipt " + in.receiptNo().trim()), null);
        return loan(id, null);
    }

    public record FeeIn(String chargedOn, BigDecimal amount, String note) {}

    @PostMapping("/loans/{id}/fees")
    @Transactional
    public Map<String, Object> fee(@PathVariable long id, @RequestBody FeeIn in, Authentication auth) {
        Map<String, Object> l = ledger.loan(id);
        LocalDate on = date(in.chargedOn(), "The date of the fee");
        long entry = ledger.charge(id, on, in.amount(), in.note(), auth.getName());
        AuditLog.write(jdbc, auth.getName(), "ledger.fee", "loan", Ledger.contractNo(l), null, "entry " + entry + ": " + on + ", fee " + in.amount(), null);
        return loan(id, null);
    }

    /** Undoes a payment or a fee by an entry of the opposite sign: on its date while its month is open, otherwise today. */
    @PostMapping("/entries/{entryId}/reverse")
    @Transactional
    public Map<String, Object> reverse(@PathVariable long entryId, @RequestBody Reason in, Authentication auth) {
        String reason = need(in.reason(), "Give the reason for reversing the entry; it is kept in the audit log.");
        List<Map<String, Object>> r = jdbc.queryForList("SELECT * FROM cic_loan_entry WHERE id = ?", entryId);
        if (r.isEmpty()) throw notFound("Entry not found. Nothing was changed.");
        Map<String, Object> e = r.get(0);
        if (!List.of("PAYMENT", "FEE").contains(e.get("kind"))) throw conflict("Only a payment or a fee can be reversed. A loan's release and opening come from how it was set up. Nothing was changed.");
        Integer done = jdbc.queryForObject("SELECT COUNT(*) FROM cic_loan_entry WHERE reverses_id = ?", Integer.class, entryId);
        if (done != null && done > 0) throw conflict("That entry was already reversed. Nothing was changed.");
        long loanId = ((Number) e.get("loan_id")).longValue();
        LocalDate paidOn = ((Date) e.get("entry_on")).toLocalDate();
        LocalDate closed = ledger.closedThrough();
        LocalDate on = closed != null && !paidOn.isAfter(closed) ? LocalDate.now() : paidOn;
        ledger.requireOpen(on, "The reversal");
        long id = ledger.insertEntry(loanId, on, "REVERSAL", ((BigDecimal) e.get("principal")).negate(), ((BigDecimal) e.get("interest")).negate(), ((BigDecimal) e.get("fee")).negate(), (String) e.get("receipt_no"),
            entryId, reason, null, auth.getName());
        AuditLog.write(jdbc, auth.getName(), "FEE".equals(e.get("kind")) ? "ledger.fee.reversed" : "ledger.payment.reversed", "loan", Ledger.contractNo(ledger.loan(loanId)),
            "entry " + entryId + ": " + paidOn + ", principal " + ((BigDecimal) e.get("principal")).negate() + ", interest " + e.get("interest") + ", fee " + e.get("fee"), "entry " + id + " on " + on, reason);
        return loan(loanId, null);
    }

    @PostMapping("/loans/{id}/status")
    @Transactional
    public Map<String, Object> status(@PathVariable long id, @RequestBody StatusIn in, Authentication auth) {
        Map<String, Object> l = ledger.loan(id);
        String reason = need(in.reason(), "Give the reason for the change of status; it is kept in the audit log.");
        Integer status = in.status() == null || in.status().isBlank() ? null : ImportParser.status(in.status());
        if (status != null && status < 0) throw bad("The status is Current, Written off or Litigation. Nothing was saved.");
        LocalDate on = date(in.on(), "The date of the change");
        ledger.requireOpen(on, "The change of status");
        Integer was = ledger.statusAt(id, on);
        if (Objects.equals(was, status)) throw bad("The loan already has that status on " + on + ". Nothing was saved.");
        jdbc.update("INSERT INTO cic_loan_status (loan_id, status_on, status, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            id, Date.valueOf(on), status, reason, auth.getName(), Timestamp.valueOf(LocalDateTime.now()));
        AuditLog.write(jdbc, auth.getName(), "ledger.loan.status", "loan", Ledger.contractNo(l), words(was), words(status) + " from " + on, reason);
        return loan(id, null);
    }

    // ---- uploads: a month's payments, schedules ---------------------------------------------------------------------

    /** A month's payments in one file (taken whole or not at all): branch, loan_type, reference_no, paid_on, principal, interest, receipt_no, note. */
    @PostMapping(value = "/payments/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    public Map<String, Object> uploadPayments(@RequestParam MultipartFile file, Authentication auth) {
        ledger.requireStart();
        Sheets.Table t = table(file);
        List<String> errors = new ArrayList<>();
        record Row(int n, long loanId, LocalDate on, BigDecimal principal, BigDecimal interest, String receipt, String note) {}
        List<Row> rows = new ArrayList<>();
        for (Sheets.Row_ r : t.rows()) {
            try {
                long loanId = loanOf(r);
                rows.add(new Row(r.number(), loanId, date(cell(r, "paid_on"), "paid_on"), money(r, "principal"), money(r, "interest"), cell(r, "receipt_no"), cell(r, "note")));
            } catch (org.springframework.web.server.ResponseStatusException e) {
                errors.add("Row " + r.number() + ": " + plainReason(e));
            }
        }
        String ref = "PAY-" + LocalDateTime.now().format(java.time.format.DateTimeFormatter.ofPattern("yyyyMMddHHmmss"));
        if (errors.isEmpty()) {
            for (Row r : rows.stream().sorted(Comparator.comparing(Row::on).thenComparing(Row::n)).toList()) {
                try {
                    ledger.pay(r.loanId(), r.on(), r.principal(), r.interest(), r.receipt(), r.note(), ref, auth.getName());
                } catch (org.springframework.web.server.ResponseStatusException e) {
                    errors.add("Row " + r.n() + ": " + plainReason(e));
                }
            }
        }
        if (!errors.isEmpty()) {
            org.springframework.transaction.interceptor.TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
            return Map.of("saved", 0, "errors", errors.stream().limit(200).toList(), "errorCount", errors.size(),
                "message", errors.size() + " row" + (errors.size() == 1 ? "" : "s") + " could not be taken, so no payment in the file was saved. Correct them and upload again.");
        }
        BigDecimal principal = rows.stream().map(Row::principal).filter(Objects::nonNull).reduce(BigDecimal.ZERO, BigDecimal::add);
        AuditLog.write(jdbc, auth.getName(), "ledger.payments.uploaded", "ledger", ref, null, rows.size() + " payments, principal " + principal + ", from " + file.getOriginalFilename(), null);
        return Map.of("saved", rows.size(), "errors", List.of(), "errorCount", 0, "ref", ref, "message", rows.size() + " payments saved (" + ref + ").");
    }

    /** Schedules in one file: branch, loan_type, reference_no, seq, due_on, principal, interest. Each loan in the file gets the file's schedule; replacing one needs a reason. */
    @PostMapping(value = "/schedules/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    public Map<String, Object> uploadSchedules(@RequestParam MultipartFile file, @RequestParam(required = false) String reason, Authentication auth) {
        ledger.requireStart();
        Sheets.Table t = table(file);
        List<String> errors = new ArrayList<>();
        Map<Long, List<LoanStanding.Instalment>> byLoan = new LinkedHashMap<>();
        for (Sheets.Row_ r : t.rows()) {
            try {
                long loanId = loanOf(r);
                String s = cell(r, "seq");
                int seq;
                try { seq = Integer.parseInt(s == null ? "" : s.replaceAll("\\.0+$", "")); } catch (NumberFormatException e) { throw bad("seq '" + s + "' is not a whole number"); }
                BigDecimal principal = money(r, "principal"), interest = money(r, "interest");
                if (principal == null) throw bad("principal is empty");
                byLoan.computeIfAbsent(loanId, (k) -> new ArrayList<>()).add(new LoanStanding.Instalment(seq, date(cell(r, "due_on"), "due_on"), principal, interest == null ? BigDecimal.ZERO : interest));
            } catch (org.springframework.web.server.ResponseStatusException e) {
                errors.add("Row " + r.number() + ": " + plainReason(e));
            }
        }
        int replaced = 0;
        if (errors.isEmpty()) {
            for (Map.Entry<Long, List<LoanStanding.Instalment>> e : byLoan.entrySet()) {
                try {
                    if (!ledger.schedule(e.getKey()).isEmpty()) replaced++;
                    ledger.replaceSchedule(e.getKey(), e.getValue());
                } catch (org.springframework.web.server.ResponseStatusException x) {
                    errors.add(plainReason(x));
                }
            }
            if (replaced > 0 && (reason == null || reason.isBlank())) errors.add(replaced + " of the loans in the file have a schedule already. Give the reason for replacing them.");
        }
        if (!errors.isEmpty()) {
            org.springframework.transaction.interceptor.TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
            return Map.of("saved", 0, "errors", errors.stream().limit(200).toList(), "errorCount", errors.size(),
                "message", errors.size() + " problem" + (errors.size() == 1 ? "" : "s") + " in the file, so no schedule was saved. Correct them and upload again.");
        }
        AuditLog.write(jdbc, auth.getName(), "ledger.schedules.uploaded", "ledger", file.getOriginalFilename(), null,
            byLoan.size() + " loans (" + replaced + " replaced), " + t.rows().size() + " instalments", replaced > 0 ? reason.trim() : null);
        return Map.of("saved", byLoan.size(), "replaced", replaced, "errors", List.of(), "errorCount", 0, "message", "Schedules saved for " + byLoan.size() + " loans.");
    }

    /** The upload templates: payments or schedules, one sheet with the headers. */
    @GetMapping("/templates/{what:payments|schedules}")
    public ResponseEntity<byte[]> template(@PathVariable String what) {
        String[] heads = what.equals("payments") ? new String[] {"branch", "loan_type", "reference_no", "paid_on", "principal", "interest", "receipt_no", "note"}
            : new String[] {"branch", "loan_type", "reference_no", "seq", "due_on", "principal", "interest"};
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            var bold = wb.createFont();
            bold.setBold(true);
            var head = wb.createCellStyle();
            head.setFont(bold);
            Sheet s = wb.createSheet(what.equals("payments") ? "Payments" : "Schedules");
            Row h = s.createRow(0);
            for (int c = 0; c < heads.length; c++) { h.createCell(c).setCellValue(heads[c]); h.getCell(c).setCellStyle(head); s.setColumnWidth(c, 16 * 256); }
            s.createFreezePane(0, 1);
            wb.write(out);
            return ResponseEntity.ok().header("Content-Disposition", "attachment; filename=\"CIC_ledger_" + what + "_template.xlsx\"")
                .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).body(out.toByteArray());
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    // ---- the month's import -----------------------------------------------------------------------------------------

    /**
     * Makes the month's import from the ledger as at the cut-off: the loans released by then with a balance, and those paid off since the ledger started, with the
     * figures worked out from the schedule and the payments; their members as the borrowers. A batch of that cut-off then uses it like an uploaded import.
     */
    @PostMapping("/snapshot")
    @Transactional
    public Map<String, Object> snapshot(@RequestBody SnapshotIn in, Authentication auth) {
        Map<String, Object> s = ledger.requireStart();
        LocalDate cutOff = date(in.cutOffDate(), "The cut-off date");
        LocalDate start = ((Date) s.get("cut_off_date")).toLocalDate();
        if (cutOff.isAfter(LocalDate.now())) throw bad("The cut-off date cannot be in the future. Nothing was made.");
        if (!cutOff.isAfter(start)) throw bad("The ledger starts from import " + s.get("import_ref") + " as at " + start + "; for that date use that import. Choose a later cut-off. Nothing was made.");
        String note = in.note() == null || in.note().isBlank() ? null : in.note().trim();
        if (note != null && note.length() > 500) throw bad("The note can be at most 500 characters. Nothing was made.");

        // every ledger change ends with its audit entry, so holding those back until this import is saved keeps "changed since the import" (refresh) true
        jdbc.execute("LOCK TABLE cic_audit_log IN SHARE ROW EXCLUSIVE MODE");
        List<Object[]> loanRows = new ArrayList<>();
        java.util.Set<List<Integer>> people = new java.util.LinkedHashSet<>();
        int open = 0, paidOff = 0, noSchedule = 0, n = 0;
        for (Map<String, Object> l : jdbc.queryForList("SELECT * FROM cic_loan WHERE released_on <= ? ORDER BY branch, member_no, loan_type, reference_no", Date.valueOf(cutOff))) {
            long id = ((Number) l.get("id")).longValue();
            BigDecimal balance = ledger.balanceAt(id, cutOff);
            LocalDate paid = balance.signum() == 0 ? ledger.paidOffOn(id, cutOff) : null;
            if (balance.signum() < 0) throw conflict("Loan " + Ledger.contractNo(l) + " has a balance below zero on " + cutOff + ". Reverse the payment that caused it. Nothing was made.");
            if (balance.signum() == 0 && (paid == null || !paid.isAfter(start))) continue;
            LoanStanding.Figures f = ledger.figures(l, cutOff);
            if (f == null) noSchedule++;
            Map<String, Object> last = ledger.lastPayment(id, cutOff);
            Object lastOn = last != null ? last.get("entry_on") : l.get("opening_last_payment_on");
            Object lastAmount = last != null ? last.get("amount") : l.get("opening_last_payment_amount");
            boolean closed = balance.signum() == 0;
            if (closed) paidOff++; else open++;
            loanRows.add(new Object[] {++n, l.get("branch"), l.get("member_no"), l.get("loan_type"), l.get("loan_type_name"), l.get("reference_no"), l.get("cic_contract_type"),
                l.get("amount"), l.get("released_on"), l.get("matures_on"), l.get("payment_mode"), balance, ledger.statusAt(id, cutOff), lastOn, lastAmount,
                closed ? Date.valueOf(paid) : null, f == null ? null : f.instalments(), f == null ? null : f.instalment(), f == null ? null : Date.valueOf(f.firstDue()),
                f == null || closed || f.nextDue() == null ? null : Date.valueOf(f.nextDue()), f == null || closed ? null : f.nextAmount(), f == null ? null : closed ? 0 : f.unpaid(),
                f == null ? null : closed ? 0 : f.overdue(), f == null ? null : closed ? BigDecimal.ZERO : f.pastDue(), f == null ? null : closed ? 0 : f.daysPastDue(),
                f == null ? null : closed ? BigDecimal.ZERO : f.unpaidCharges()});
            people.add(List.of(((Number) l.get("branch")).intValue(), ((Number) l.get("member_no")).intValue()));
        }
        if (loanRows.isEmpty()) throw conflict("The ledger has no loan with a balance on " + cutOff + " and none paid off since " + start + ", so there is nothing to send. Nothing was made.");

        String fileName = fileName(cutOff);
        Long importId = jdbc.queryForObject("""
                INSERT INTO cic_import (cut_off_date, file_name, borrowers, loans, open_loans, paid_off, note, imported_by, imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
                """, Long.class, Date.valueOf(cutOff), fileName, people.size(), loanRows.size(), open, paidOff,
            (note == null ? "" : note + " | ") + "Made from the loan ledger" + (noSchedule > 0 ? "; " + noSchedule + " loans have no schedule, so their schedule columns are empty" : "") + ".",
            auth.getName(), Timestamp.valueOf(LocalDateTime.now()));
        String ref = "IMP-" + LocalDate.now().getYear() + "-" + String.format("%04d", importId);
        jdbc.update("UPDATE cic_import SET ref = ? WHERE id = ?", ref, importId);
        List<Object[]> b = new ArrayList<>();
        for (List<Integer> p : people) b.add(new Object[] {importId, p.get(0), p.get(1)});
        jdbc.batchUpdate("""
                INSERT INTO cic_import_borrower (import_id, branch, member_no, last_name, first_name, middle_name, suffix, gender, civil_status, birth_date, tin, sss, gsis, philhealth,
                  pagibig, mobile, street, barangay, city, province, prov_street, prov_barangay, prov_city, prov_province, employer, spouse_first_name, spouse_last_name,
                  spouse_middle_name, beneficiaries)
                SELECT ?, branch, member_no, last_name, first_name, middle_name, suffix, gender, civil_status, birth_date, tin, sss, gsis, philhealth,
                  pagibig, mobile, street, barangay, city, province, prov_street, prov_barangay, prov_city, prov_province, employer, spouse_first_name, spouse_last_name,
                  spouse_middle_name, beneficiaries FROM cic_member WHERE branch = ? AND member_no = ?
                """, b);
        List<Object[]> withId = loanRows.stream().map((r) -> { Object[] x = new Object[r.length + 1]; x[0] = importId; System.arraycopy(r, 0, x, 1, r.length); return x; }).toList();
        jdbc.batchUpdate("""
                INSERT INTO cic_import_loan (import_id, row_no, branch, member_no, loan_type, loan_type_name, reference_no, cic_contract_type, amount, released_on, matures_on,
                  payment_mode, balance, status, last_payment_on, last_payment_amount, paid_off_on, instalments, instalment_amount, first_due_on, next_due_on, next_due_amount,
                  unpaid_instalments, overdue_instalments, past_due_principal, days_past_due, unpaid_charges)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, withId);
        AuditLog.write(jdbc, auth.getName(), "import.created", "import", ref, null,
            "cut-off " + cutOff + ", " + people.size() + " borrowers, " + loanRows.size() + " loans (" + open + " open, " + paidOff + " paid off), from the loan ledger", null);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("imported", true);
        out.put("import", plain(jdbc.queryForMap("SELECT i.*, 0 AS batches FROM cic_import i WHERE i.id = ?", importId)));
        out.put("noSchedule", noSchedule);
        out.put("errors", List.of());
        out.put("errorCount", 0);
        out.put("warnings", noSchedule > 0 ? List.of(noSchedule + " loans have no schedule in the ledger, so their instalments and past-due figures are left out. Upload their schedules and make it again.") : List.of());
        return out;
    }

    /**
     * Makes the import of the cut-off from the ledger when a submission needs one: none exists yet, or the newest was made from the ledger and the ledger changed since.
     * An uploaded import is never replaced, and nothing is made before the ledger's start.
     */
    @Transactional
    public void refresh(LocalDate cutOff, Authentication auth) {
        Map<String, Object> s = ledger.start();
        if (s == null || !cutOff.isAfter(((Date) s.get("cut_off_date")).toLocalDate())) return;
        List<Map<String, Object>> newest = jdbc.queryForList("SELECT ref, file_name FROM cic_import WHERE cut_off_date = ? ORDER BY id DESC LIMIT 1", Date.valueOf(cutOff));
        if (!newest.isEmpty()) {
            if (!fileName(cutOff).equals(newest.get(0).get("file_name"))) return;
            // every ledger change is audited, so a ledger entry after the import's own is a change since
            Boolean changed = jdbc.queryForObject("""
                    SELECT EXISTS (SELECT 1 FROM cic_audit_log WHERE action LIKE 'ledger.%' AND id > (SELECT MAX(id) FROM cic_audit_log WHERE action = 'import.created' AND entity_ref = ?))
                    """, Boolean.class, newest.get(0).get("ref"));
            if (!Boolean.TRUE.equals(changed)) return;
        }
        snapshot(new SnapshotIn(cutOff.toString(), null), auth);
    }

    /** Deletes the cut-off's older imports made from the ledger that no submission uses: members' data is kept no longer than needed. Uploaded imports stay. */
    @Transactional
    public void dropReplaced(LocalDate cutOff, Authentication auth) {
        Date on = Date.valueOf(cutOff);
        for (Map<String, Object> i : jdbc.queryForList("""
                DELETE FROM cic_import i WHERE i.cut_off_date = ? AND i.file_name = ? AND i.id < (SELECT MAX(id) FROM cic_import WHERE cut_off_date = ?)
                  AND NOT EXISTS (SELECT 1 FROM cic_batch b WHERE b.import_id = i.id) RETURNING ref, borrowers, loans
                """, on, fileName(cutOff), on)) {
            AuditLog.write(jdbc, auth.getName(), "import.removed", "import", String.valueOf(i.get("ref")), i.get("borrowers") + " borrowers, " + i.get("loans") + " loans, cut-off " + cutOff,
                null, "Replaced by a newer import; no submission uses it");
        }
    }

    // ---- helpers ----------------------------------------------------------------------------------------------------

    /** The file name of an import made from the ledger; it also tells such an import from an uploaded one. */
    private static String fileName(LocalDate cutOff) {
        return "Loan ledger as at " + cutOff;
    }

    private Map<String, Object> memberRow(int branch, int memberNo) {
        List<Map<String, Object>> r = jdbc.queryForList("SELECT * FROM cic_member WHERE branch = ? AND member_no = ?", branch, memberNo);
        if (r.isEmpty()) throw notFound("Member " + branch + "-" + memberNo + " is not in the loan ledger. Add the member first. Nothing was saved.");
        return r.get(0);
    }

    /** The member's fields checked and turned into what is stored (codes for gender and civil status, a date for the birth date). */
    private static Map<String, Object> memberValues(Map<String, String> in) {
        Map<String, Object> v = new LinkedHashMap<>();
        Map<String, String> f = in == null ? Map.of() : in;
        for (String k : f.keySet()) if (!MEMBER_FIELDS.contains(k)) throw bad("'" + k + "' is not a member detail. Nothing was saved.");
        for (String k : MEMBER_FIELDS) {
            String raw = f.get(k);
            String s = raw == null || raw.isBlank() ? null : raw.trim();
            Object val = s;
            if (s != null) {
                switch (k) {
                    case "gender" -> { val = ImportParser.gender(s); if (val == null) throw bad("The gender is M or F. Nothing was saved."); }
                    case "civil_status" -> { val = ImportParser.civil(s) == null ? (s.matches("[1-5]") ? s : null) : ImportParser.civil(s); if (val == null) throw bad("The civil status is Single, Married, Widowed, Separated or Divorced. Nothing was saved."); }
                    case "birth_date" -> { LocalDate d = date(s, "The birth date"); if (d.isAfter(LocalDate.now())) throw bad("The birth date cannot be in the future. Nothing was saved."); val = d; }
                    case "beneficiaries" -> { try { val = Integer.parseInt(s); } catch (NumberFormatException e) { throw bad("The number of beneficiaries is a whole number. Nothing was saved."); } }
                    default -> {
                        int max = k.contains("street") || k.equals("employer") ? 160 : k.equals("suffix") ? 20 : List.of("tin", "sss", "gsis", "philhealth", "pagibig", "mobile").contains(k) ? 30 : 80;
                        if (s.length() > max) throw bad(k.replace('_', ' ') + " can be at most " + max + " characters. Nothing was saved.");
                    }
                }
                if ("".equals(val)) val = null;
            }
            v.put(k, val instanceof LocalDate d ? Date.valueOf(d) : val);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        v.forEach((k, x) -> out.put(k, x instanceof Date d ? d.toLocalDate() : x));
        return out;
    }

    private static String describe(Map<String, Object> v) {
        List<String> parts = new ArrayList<>();
        v.forEach((k, x) -> { if (x != null) parts.add(k + "=" + x); });
        String s = String.join(", ", parts);
        return s.length() > 2000 ? s.substring(0, 2000) : s;
    }

    /** " WHERE ..." finding a name or member number, or "". */
    private static String search(String q, String alias, List<Object> args) {
        String term = q == null ? "" : q.trim();
        if (term.isEmpty()) return "";
        String like = "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        args.add(term.replaceFirst("^0+(?=\\d)", ""));
        args.add(like);
        args.add(like);
        return " WHERE (CAST(" + alias + ".member_no AS text) = ? OR concat_ws(' ', " + alias + ".first_name, " + alias + ".middle_name, " + alias + ".last_name) ILIKE ? OR concat_ws(', ', "
            + alias + ".last_name, " + alias + ".first_name) ILIKE ?)";
    }

    private List<LoanStanding.Instalment> instalments(List<InstalmentIn> in) {
        List<LoanStanding.Instalment> out = new ArrayList<>();
        int auto = 0;
        for (InstalmentIn i : in) {
            auto++;
            if (i.principal() == null) throw bad("Instalment " + (i.seq() == null ? auto : i.seq()) + " has no principal. Nothing was saved.");
            out.add(new LoanStanding.Instalment(i.seq() == null ? auto : i.seq(), date(i.dueOn(), "Instalment " + auto + "'s due date"), i.principal(), i.interest() == null ? BigDecimal.ZERO : i.interest()));
        }
        return out;
    }

    private long loanOf(Sheets.Row_ r) {
        Long branch = whole(r, "branch"), type = whole(r, "loan_type"), ref = whole(r, "reference_no");
        if (branch == null || type == null || ref == null) throw bad("branch, loan_type and reference_no are needed");
        List<Long> ids = jdbc.queryForList("SELECT id FROM cic_loan WHERE branch = ? AND loan_type = ? AND reference_no = ?", Long.class, branch, type, ref);
        if (ids.isEmpty()) throw bad("no loan of type " + type + " with reference " + ref + " in branch " + branch + " is in the ledger");
        return ids.get(0);
    }

    private static Sheets.Table table(MultipartFile file) {
        if (file == null || file.isEmpty()) throw bad("Choose the file (.xlsx or .csv). Nothing was saved.");
        try {
            String name = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase(java.util.Locale.ROOT);
            return name.endsWith(".csv") ? Sheets.csv(file.getBytes()) : Sheets.firstSheet(file.getBytes());
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } catch (Sheets.Unreadable e) {
            throw bad(e.getMessage());
        }
    }

    private static String cell(Sheets.Row_ r, String name) {
        String v = r.values().get(Columns.key(name));
        return v == null || v.isBlank() ? null : v.trim();
    }

    private static Long whole(Sheets.Row_ r, String name) {
        String v = cell(r, name);
        if (v == null) return null;
        try { return Long.parseLong(v.replaceAll("\\.0+$", "")); } catch (NumberFormatException e) { throw bad(name + " '" + v + "' is not a whole number"); }
    }

    private static BigDecimal money(Sheets.Row_ r, String name) {
        String v = cell(r, name);
        if (v == null) return null;
        try { return new BigDecimal(v.replace(",", "")).setScale(2, java.math.RoundingMode.HALF_UP); } catch (NumberFormatException e) { throw bad(name + " '" + v + "' is not an amount"); }
    }

    private static LocalDate date(String v, String what) {
        if (v == null || v.isBlank()) throw bad(what + " is needed. Nothing was saved.");
        try {
            LocalDate d = ImportParser.date(v);
            if (d != null) return d;
        } catch (DateTimeParseException | IllegalArgumentException e) {
            // falls through to the refusal below
        }
        throw bad(what + " '" + v + "' is not a date (use 2026-12-31). Nothing was saved.");
    }

    private static String need(String v, String message) {
        if (v == null || v.isBlank()) throw bad(message + " Nothing was saved.");
        if (v.trim().length() > 500) throw bad("The reason can be at most 500 characters. Nothing was saved.");
        return v.trim();
    }

    private static String plainReason(org.springframework.web.server.ResponseStatusException e) {
        return e.getReason() == null ? "refused" : e.getReason().replace(" Nothing was saved.", "");
    }

    private static String name(Map<String, Object> m) {
        String n = String.join(", ", java.util.stream.Stream.of(m.get("last_name"), m.get("first_name")).filter(Objects::nonNull).map(Object::toString).toList());
        String rest = String.join(" ", java.util.stream.Stream.of(m.get("middle_name"), m.get("suffix")).filter(Objects::nonNull).map(Object::toString).toList());
        return rest.isEmpty() ? n : n + " " + rest;
    }

    private static String words(Integer status) {
        return status == null ? "current" : status == 13 ? "written off" : status == 14 ? "in litigation" : String.valueOf(status);
    }

    private static String nz(BigDecimal v) {
        return v == null ? "0" : v.toPlainString();
    }

    private static String str(Object v) {
        return v == null ? null : v.toString();
    }

    static Map<String, Object> plain(Map<String, Object> row) {
        Map<String, Object> out = new LinkedHashMap<>();
        row.forEach((k, v) -> out.put(k, v instanceof Timestamp t ? t.toLocalDateTime().toString() : v instanceof java.util.Date d ? d.toString() : v));
        return out;
    }
}

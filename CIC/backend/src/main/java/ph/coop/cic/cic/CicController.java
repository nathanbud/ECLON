package ph.coop.cic.cic;

import static ph.coop.cic.web.ApiErrors.bad;
import static ph.coop.cic.web.ApiErrors.conflict;
import static ph.coop.cic.web.ApiErrors.notFound;

import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import ph.coop.cic.audit.AuditLog;
import ph.coop.cic.ledger.LedgerController;
import ph.coop.cic.settings.Settings;

/**
 * CIC submission (copied from the Coop Platform, guide phase 11). A batch is made with its header, GENERATED from the newest import of its cut-off date (borrowers as ID records, loans as CI or CN records, mapping
 * {@link Csdf1}), VALIDATED (VALID, WARNING or ERROR per record), made final (status APPROVED) by anyone with CIC access, the maker included (owner's choice 2026-12-11: one person may do every step), SUBMITTED (Generate File: the file is done and
 * its loans go into the loan history; the last step); a correction batch can follow. Every step is audited. The file is only released as final once made final, which needs the mapping confirmed against a file the CIC accepted.
 * The file sent is the zip encrypted to the CIC's public key. Administrators and CIC officers only; every step is audited.
 */
@RestController
@RequestMapping("/api/cic")
@PreAuthorize("hasAnyRole('ADMIN', 'CIC_OFFICER')")
public class CicController {

    /** Index = the code written in the header's Submission Type column (0 Standard, 1 Correction): the only two the CIC takes. */
    static final List<String> SUBMISSION_TYPES = List.of("Standard", "Correction");

    /** A new batch's header; the provider code is not typed: it is the cooperative's own (CIC settings). */
    public record NewBatch(String submissionType, String cutOffDate, String version, String remarks) {}

    private final JdbcTemplate jdbc;
    private final Settings settings;
    private final CicSource source;
    private final LoanHistory history;
    private final BatchWorkbook workbook;
    private final LedgerController ledger;

    CicController(JdbcTemplate jdbc, Settings settings, CicSource source, LoanHistory history, BatchWorkbook workbook, LedgerController ledger) {
        this.jdbc = jdbc;
        this.settings = settings;
        this.source = source;
        this.history = history;
        this.workbook = workbook;
        this.ledger = ledger;
    }

    private long insertId(String sql, Object... args) {
        return jdbc.queryForObject(sql + " RETURNING id", Long.class, args);
    }

    /** The submission types of the CIC header (their position is the code written in the file), so the screen keeps no copy of its own. */
    @GetMapping("/submission-types")
    public List<String> submissionTypes() {
        return SUBMISSION_TYPES;
    }

    @GetMapping("/batches")
    public List<Map<String, Object>> list() {
        return jdbc.queryForList("SELECT * FROM cic_batch ORDER BY id DESC LIMIT 200").stream().map(CicController::plain).toList();
    }

    /** One batch with its header row as the screen shows it and the status log per tab. */
    @GetMapping("/batches/{id}")
    public Map<String, Object> get(@PathVariable long id) {
        Map<String, Object> b = one(id);
        Map<String, Object> out = new LinkedHashMap<>(b);
        out.put("header", header(b));
        Map<String, List<String>> logs = new LinkedHashMap<>();
        for (String kind : List.of("MEMBERS", "LOANS", "FILES")) logs.put(kind, List.of());
        for (Map<String, Object> r : jdbc.queryForList("SELECT kind, at, line FROM cic_batch_log WHERE batch_id = ? ORDER BY id", id)) {
            logs.merge(String.valueOf(r.get("kind")), List.of(String.valueOf(r.get("line"))), (a, c) -> java.util.stream.Stream.concat(a.stream(), c.stream()).toList());
        }
        out.put("logs", logs);
        out.put("importRef", b.get("import_id") == null ? null : jdbc.queryForObject("SELECT ref FROM cic_import WHERE id = ?", String.class, ((Number) b.get("import_id")).longValue()));
        // the records in the file by kind: the numbers the cooperative types in the CIC's transmittal
        Map<String, Object> inFile = new LinkedHashMap<>(Map.of("ID", 0L, "CI", 0L, "CN", 0L));
        for (Map<String, Object> r : jdbc.queryForList("SELECT record_type, COUNT(*) AS n FROM cic_record WHERE batch_id = ? AND excluded = 0 GROUP BY record_type", id)) {
            inFile.put(String.valueOf(r.get("record_type")), r.get("n"));
        }
        out.put("inFile", inFile);
        out.put("mappingVersion", Csdf1.VERSION);
        out.put("mappingConfirmed", settings.on(Settings.MAPPING_CONFIRMED));
        out.put("unverified", Csdf1.UNVERIFIED);
        return out;
    }

    /** Generate Header Info: records the batch and its HD row. */
    @PostMapping("/batches")
    @Transactional
    public Map<String, Object> create(@RequestBody NewBatch in, Authentication auth) {
        int type = SUBMISSION_TYPES.indexOf(in.submissionType() == null ? "" : in.submissionType().trim());
        if (type < 0) throw bad("Choose the submission type: " + String.join(", ", SUBMISSION_TYPES) + ".");
        String provider = providerCode();
        if (provider == null) throw conflict("The cooperative's CIC provider code is not set, so a submission cannot be made and nothing was saved. An administrator sets it in "
            + "Settings, as the CIC gave it.");
        requireCode(provider);
        String version = in.version() == null ? "" : in.version().trim();
        if (!version.matches("\\d+(\\.\\d+)*")) throw bad("The version must look like 1.0.");
        LocalDate cutOff;
        try {
            cutOff = in.cutOffDate() == null || in.cutOffDate().isBlank() ? LocalDate.now() : LocalDate.parse(in.cutOffDate().trim());
        } catch (DateTimeParseException e) {
            throw bad("The cut-off date must look like 2026-10-31.");
        }
        if (cutOff.isAfter(LocalDate.now())) throw bad("The cut-off date cannot be in the future.");
        String remarks = in.remarks() == null || in.remarks().isBlank() ? null : in.remarks().trim();
        if (remarks != null && remarks.length() > 255) throw bad("Remarks can be at most 255 characters.");
        long id = insertId("INSERT INTO cic_batch (submission_type, cut_off_date, provider_code, version, remarks, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'DRAFT', ?, ?)",
            type, java.sql.Date.valueOf(cutOff), provider, version, remarks, auth.getName(), Timestamp.valueOf(LocalDateTime.now()));
        String ref = "CIC-" + LocalDate.now().getYear() + "-" + String.format("%04d", id);
        jdbc.update("UPDATE cic_batch SET ref = ? WHERE id = ?", ref, id);
        jdbc.update("INSERT INTO cic_batch_log (batch_id, kind, at, line) VALUES (?, 'FILES', ?, ?)", id, Timestamp.valueOf(LocalDateTime.now()), "Header created for cut-off " + cutOff + ".");
        AuditLog.write(jdbc, auth.getName(), "cic.batch.created", "cic_batch", ref, null, SUBMISSION_TYPES.get(type) + ", cut-off " + cutOff + ", provider " + provider, remarks);
        return get(id);
    }

    /** A file under a wrong provider code is refused by the CIC, so it is not made. */
    private static void requireCode(String provider) {
        if (!Settings.isProviderCode(provider)) throw conflict("The provider code " + provider + " is not one of the CIC's: theirs have 8 letters and digits, such as CO008840. Nothing was "
            + "saved. An administrator corrects it in Settings; then make a new submission.");
    }

    // ---- the workflow: generate, validate, approve, file, submit, correction ----------------------------------------------

    private static final String TYPE_ORDER = "CASE r.record_type WHEN 'ID' THEN 1 WHEN 'CI' THEN 2 ELSE 3 END";

    private static final List<String> ORDER = List.of("DRAFT", "GENERATED", "VALIDATED", "APPROVED", "SUBMITTED");
    /** The steps as the screen names them (CIC_WORDS in the desktop app). */
    private static final Map<String, String> WORDS = Map.of("DRAFT", "a draft", "GENERATED", "at Records made", "VALIDATED", "at Checked", "APPROVED", "final",
        "SUBMITTED", "at Generate File");

    public record Approval(boolean excludeErrors, String note) {}

    private static String status(Map<String, Object> b) {
        return String.valueOf(b.get("status"));
    }

    private void require(Map<String, Object> b, String what, String... allowed) {
        if (!List.of(allowed).contains(status(b))) throw conflict(what + " is not possible while submission " + b.get("ref") + " is " + WORDS.getOrDefault(status(b), status(b)) + ". Nothing was changed.");
    }

    private void log(long id, String kind, String line) {
        jdbc.update("INSERT INTO cic_batch_log (batch_id, kind, at, line) VALUES (?, ?, ?, ?)", id, kind, Timestamp.valueOf(LocalDateTime.now()), line);
    }

    private void move(long id, String status) {
        jdbc.update("UPDATE cic_batch SET status = ? WHERE id = ?", status, id);
    }

    /**
     * Builds the batch's records from the newest import of its cut-off date (the borrowers as ID records, their loans as CI or CN records) and checks them. A batch can be generated
     * again until it is made final; the earlier records and findings are replaced. {@code sample} (0 for all) builds only that many loans, for a trial run.
     */
    @PostMapping("/batches/{id}/generate")
    @Transactional
    public Map<String, Object> generate(@PathVariable long id, @RequestParam(defaultValue = "0") int sample, Authentication auth) {
        Map<String, Object> b = one(id);
        require(b, "Generating", "DRAFT", "GENERATED", "VALIDATED");
        if (sample < 0 || sample > 100000) throw bad("The sample must be between 0 and 100000 loans.");
        LocalDate cutOff = LocalDate.parse(String.valueOf(b.get("cut_off_date")));
        String provider = String.valueOf(b.get("provider_code"));
        LocalDate fileDate = cutOff; // the submitted files carry the month-end cut-off as their file date
        // a paid-off loan goes once more, closed: when the CIC still has it open (the loan history), or, for one it has no record of, when it was paid off since the last
        // batch sent (before the first, since the cut-off's month began); never when the CIC was already told it is closed
        List<java.sql.Date> sent = jdbc.queryForList("SELECT MAX(cut_off_date) FROM cic_batch WHERE id <> ? AND cut_off_date < ? AND status = 'SUBMITTED'",
            java.sql.Date.class, id, java.sql.Date.valueOf(cutOff));
        LocalDate paidAfter = sent.isEmpty() || sent.get(0) == null ? cutOff.withDayOfMonth(1).minusDays(1) : sent.get(0).toLocalDate();
        // the data: the newest import of the batch's cut-off date, made from the loan ledger first when that is where the data is kept
        ledger.refresh(cutOff, auth);
        List<Map<String, Object>> imports = jdbc.queryForList("SELECT id, ref FROM cic_import WHERE cut_off_date = ? ORDER BY id DESC LIMIT 1", java.sql.Date.valueOf(cutOff));
        if (imports.isEmpty()) throw conflict("No borrowers and loans have been imported for the cut-off date " + cutOff + ", so there is nothing to build submission " + b.get("ref")
            + " from. Import the cooperative's file as at " + cutOff + " in Data imports, then generate again. Nothing was changed.");
        long importId = ((Number) imports.get(0).get("id")).longValue();
        String importRef = String.valueOf(imports.get(0).get("ref"));
        Map<String, LoanHistory.Sent> told = history.before(cutOff);
        List<Csdf1.Loan> open = source.loans(importId, sample), paidOff = new ArrayList<>();
        int stillOpen = 0;
        for (Csdf1.Loan l : source.paidOff(importId, cutOff)) {
            if (sample > 0 && paidOff.size() >= sample) break;
            LoanHistory.Sent t = told.get(Csdf1.contractNo(l.branch(), l.typeCode(), l.refNo()));
            if (t != null && LoanHistory.CLOSED.equals(t.standing())) continue;
            if (t != null) stillOpen++;
            if (t != null || l.closedOn().isAfter(paidAfter)) paidOff.add(l);
        }
        List<Csdf1.Loan> loans = new ArrayList<>(open);
        loans.addAll(paidOff);
        List<Csdf1.Subject> subjects = source.subjects(importId, loans);
        jdbc.update("DELETE FROM cic_validation WHERE batch_id = ?", id);
        jdbc.update("DELETE FROM cic_record WHERE batch_id = ?", id);
        List<Object[]> rows = new ArrayList<>();
        java.util.Set<String> known = new java.util.HashSet<>();
        int seq = 0;
        for (Csdf1.Subject s : subjects) {
            Csdf.Rec r = Csdf1.individual(s, provider, fileDate);
            known.add(r.get("E"));
            rows.add(new Object[] {id, ++seq, "ID", r.get("E"), null, r.line()});
        }
        int ids = seq, ci = 0, cn = 0, orphans = 0;
        seq = 0;
        for (Csdf1.Loan l : loans) {
            Csdf.Rec r = Csdf1.contract(l, provider, fileDate);
            if (!known.contains(r.get("E"))) orphans++;
            if (l.lumpSum()) cn++; else ci++;
            rows.add(new Object[] {id, ++seq, r.type, r.get("E"), r.get("G"), r.line()});
        }
        jdbc.batchUpdate("INSERT INTO cic_record (batch_id, seq, record_type, subject_key, contract_no, line) VALUES (?, ?, ?, ?, ?, ?)", rows);
        jdbc.update("UPDATE cic_batch SET subjects = ?, installment_contracts = ?, other_contracts = ?, generated_at = ?, status = 'GENERATED', errors = 0, warnings = 0, excluded = 0, import_id = ? WHERE id = ?",
            ids, ci, cn, Timestamp.valueOf(LocalDateTime.now()), importId, id);
        ledger.dropReplaced(cutOff, auth);
        String ref = String.valueOf(b.get("ref"));
        log(id, "MEMBERS", ids + " borrowers read from import " + importRef + ".");
        log(id, "LOANS", ci + " installment and " + cn + " lump-sum loans on " + cutOff + (sample > 0 ? " (sample of " + sample + ")" : "") + ".");
        if (!paidOff.isEmpty()) log(id, "LOANS", paidOff.size() + " of them paid off, sent as closed" + (stillOpen > 0 ? " (" + stillOpen + " the CIC still had open)" : "") + ".");
        AuditLog.write(jdbc, auth.getName(), "cic.batch.generated", "cic_batch", ref, null, ids + " ID, " + ci + " CI, " + cn + " CN records, cut-off " + cutOff + ", from " + importRef, sample > 0 ? "sample " + sample : null);
        if (orphans > 0) log(id, "LOANS", orphans + " loans have no borrower in the import.");
        validateBatch(id, auth.getName(), cutOff, provider, orphans);
        return get(id);
    }

    @PostMapping("/batches/{id}/validate")
    @Transactional
    public Map<String, Object> validate(@PathVariable long id, Authentication auth) {
        Map<String, Object> b = one(id);
        require(b, "Validating", "GENERATED", "VALIDATED");
        validateBatch(id, auth.getName(), LocalDate.parse(String.valueOf(b.get("cut_off_date"))), String.valueOf(b.get("provider_code")), 0);
        return get(id);
    }

    private void validateBatch(long id, String user, LocalDate cutOff, String provider, int orphans) {
        jdbc.update("DELETE FROM cic_validation WHERE batch_id = ?", id);
        List<Object[]> findings = new ArrayList<>();
        List<Object[]> statuses = new ArrayList<>();
        int errors = 0, warnings = 0;
        for (Map<String, Object> r : jdbc.queryForList("SELECT id, line FROM cic_record WHERE batch_id = ?", id)) {
            long rid = ((Number) r.get("id")).longValue();
            List<CicValidator.Finding> f = CicValidator.validate(Csdf.parse(String.valueOf(r.get("line"))), provider, cutOff);
            String worst = CicValidator.worst(f);
            if (CicValidator.ERROR.equals(worst)) errors++;
            else if (CicValidator.WARNING.equals(worst)) warnings++;
            statuses.add(new Object[] {worst, rid});
            for (CicValidator.Finding x : f) findings.add(new Object[] {id, rid, x.severity(), x.field(), x.message()});
        }
        jdbc.batchUpdate("UPDATE cic_record SET status = ? WHERE id = ?", statuses);
        if (orphans > 0) findings.add(new Object[] {id, null, "ERROR", "Borrowers", orphans + " loans belong to a member who is not in the import's borrowers."});
        String missing = missingFromImport(id, cutOff);
        if (missing != null) findings.add(new Object[] {id, null, "WARNING", "Loans", missing});
        Long noCharges = jdbc.queryForObject("SELECT COUNT(*) FROM cic_import_loan l JOIN cic_batch b ON b.import_id = l.import_id WHERE b.id = ? AND l.balance > 0 AND l.past_due_principal > 0 "
            + "AND l.unpaid_charges IS NULL", Long.class, id);
        if (noCharges != null && noCharges > 0) findings.add(new Object[] {id, null, "WARNING", "Interest and fees", noCharges + " past-due loans have no figure for unpaid interest and fees, so "
            + "only their principal is sent; the CIC wants all of it. Fill the column unpaid_charges in the cooperative's file (0 when there is none) and import it again."});
        for (String u : Csdf1.UNVERIFIED) findings.add(new Object[] {id, null, "WARNING", "Mapping " + Csdf1.VERSION, u});
        jdbc.batchUpdate("INSERT INTO cic_validation (batch_id, record_id, severity, field, message) VALUES (?, ?, ?, ?, ?)", findings);
        jdbc.update("UPDATE cic_batch SET errors = ?, warnings = ?, validated_at = ?, status = 'VALIDATED' WHERE id = ?", errors + (orphans > 0 ? 1 : 0), warnings, Timestamp.valueOf(LocalDateTime.now()), id);
        log(id, "FILES", "Validated: " + errors + " records with errors, " + warnings + " with warnings.");
        AuditLog.write(jdbc, user, "cic.batch.validated", "cic_batch", String.valueOf(jdbc.queryForObject("SELECT ref FROM cic_batch WHERE id = ?", String.class, id)), null, errors + " errors, " + warnings + " warnings", null);
    }

    /**
     * Loans the CIC still has open (from the batches sent before) that are not in this batch's import at all, so this batch neither updates nor closes them. Null when there
     * are none. A warning, not an error: the rest of the file is right, and the cooperative adds them to its next export (paid off with the date, or with their balance).
     */
    private String missingFromImport(long id, LocalDate cutOff) {
        Long importId = jdbc.queryForObject("SELECT import_id FROM cic_batch WHERE id = ?", Long.class, id);
        if (importId == null) return null;
        java.util.Set<String> inImport = source.contracts(importId);
        List<LoanHistory.Sent> gone = history.before(cutOff).values().stream()
            .filter((t) -> LoanHistory.OPEN.equals(t.standing()) && !inImport.contains(t.contractNo()))
            .sorted(java.util.Comparator.comparing(LoanHistory.Sent::contractNo)).toList();
        if (gone.isEmpty()) return null;
        String list = String.join("; ", gone.stream().limit(10).map((t) -> "member " + t.branch() + "-" + t.memberNo() + " " + (t.loanTypeName() == null ? "loan" : t.loanTypeName())
            + " ref " + t.referenceNo() + " (sent open in " + t.batchRef() + ")").toList());
        String msg = gone.size() + " loan" + (gone.size() == 1 ? " the CIC still has open is" : "s the CIC still has open are") + " not in this import, so the CIC is not told they changed: "
            + list + (gone.size() > 10 ? "; and " + (gone.size() - 10) + " more (Members shows them)" : "")
            + ". Add them to the cooperative's export, paid off with the date or with their balance, and import again.";
        return msg.length() > 1000 ? msg.substring(0, 997) + "..." : msg;
    }

    @GetMapping("/batches/{id}/records")
    public Map<String, Object> records(@PathVariable long id, @RequestParam(required = false) String type, @RequestParam(required = false) String status,
                                        @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        one(id);
        size = Math.max(1, Math.min(size, 200));
        StringBuilder where = new StringBuilder("WHERE r.batch_id = ?");
        List<Object> args = new ArrayList<>(List.of(id));
        if (type != null && !type.isBlank()) { where.append(" AND r.record_type = ?"); args.add(type); }
        if (status != null && !status.isBlank()) { where.append(" AND r.status = ?"); args.add(status); }
        long total = jdbc.queryForObject("SELECT COUNT(*) FROM cic_record r " + where, Long.class, args.toArray());
        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(size);
        pageArgs.add(Math.max(0, page) * size);
        List<Map<String, Object>> items = jdbc.queryForList("SELECT r.id, r.record_type, r.seq, r.subject_key, r.contract_no, r.status, r.excluded FROM cic_record r " + where + " ORDER BY " + TYPE_ORDER + ", r.seq LIMIT ? OFFSET ?", pageArgs.toArray());
        return Map.of("total", total, "items", items);
    }

    /**
     * What validation found, worst first; {@code record} limits it to one record. Each finding about a record carries the member it is about (member number and name, from the
     * batch's import: the subject key is the branch in two digits and the member number in nine).
     */
    @GetMapping("/batches/{id}/findings")
    public List<Map<String, Object>> findings(@PathVariable long id, @RequestParam(required = false) Long record) {
        one(id);
        return jdbc.queryForList("""
                SELECT v.severity, v.field, v.message, v.record_id, r.record_type, r.subject_key, r.contract_no, m.branch, m.member_no,
                       NULLIF(concat_ws(' ', concat_ws(', ', m.last_name, m.first_name), m.middle_name, m.suffix), '') AS member_name
                FROM cic_validation v
                LEFT JOIN cic_record r ON r.id = v.record_id
                LEFT JOIN cic_batch b ON b.id = v.batch_id
                LEFT JOIN cic_import_borrower m ON m.import_id = b.import_id AND r.subject_key ~ '^[0-9]{11}$'
                     AND m.branch = CAST(substr(r.subject_key, 1, 2) AS integer) AND m.member_no = CAST(substr(r.subject_key, 3) AS integer)
                WHERE v.batch_id = ?""" + (record == null ? "" : " AND v.record_id = " + record) + " ORDER BY v.severity, v.id LIMIT 500", id);
    }

    /**
     * Makes the file final (status APPROVED, kept for the batches already stored). Anyone with CIC access may do it, the person who made the batch included; it must have been
     * validated, and the mapping must be confirmed against a file the CIC has accepted (policy {@code coop.cic.mapping-confirmed}). A batch with errors is made final only with {@code excludeErrors}: records with errors, and the loans of a borrower who
     * is left out, then stay out of the file.
     */
    @PostMapping("/batches/{id}/approve")
    @Transactional
    public Map<String, Object> approve(@PathVariable long id, @RequestBody Approval in, Authentication auth) {
        Map<String, Object> b = one(id);
        require(b, "Making the file final", "VALIDATED");
        requireCode(String.valueOf(b.get("provider_code")));
        if (!settings.on(Settings.MAPPING_CONFIRMED)) throw conflict("The column mapping " + Csdf1.VERSION + " is not confirmed yet: it has not been checked against a file the CIC accepted, so the file can be previewed but not made final. Nothing was changed. An administrator marks it confirmed in Settings once the CIC has accepted a file.");
        int errors = ((Number) b.get("errors")).intValue();
        int excluded = 0;
        if (errors > 0) {
            if (!in.excludeErrors()) throw conflict(errors + " records have errors, so the file was not made final. Correct them, or tick Leave out records with errors and make it final again.");
            excluded = jdbc.update("UPDATE cic_record SET excluded = 1 WHERE batch_id = ? AND status = 'ERROR'", id);
            List<Object[]> left = jdbc.queryForList("SELECT subject_key FROM cic_record WHERE batch_id = ? AND record_type = 'ID' AND excluded = 1", String.class, id).stream().map((k) -> new Object[] {id, k}).toList();
            for (int n : jdbc.batchUpdate("UPDATE cic_record SET excluded = 1 WHERE batch_id = ? AND subject_key = ? AND record_type <> 'ID' AND excluded = 0", left)) excluded += Math.max(n, 0);
        }
        String note = in.note() == null || in.note().isBlank() ? null : in.note().trim();
        jdbc.update("UPDATE cic_batch SET status = 'APPROVED', approved_by = ?, approved_at = ?, approval_note = ?, excluded = ? WHERE id = ?", auth.getName(), Timestamp.valueOf(LocalDateTime.now()), note, excluded, id);
        log(id, "FILES", "Made final by " + auth.getName() + (excluded > 0 ? "; " + excluded + " records left out." : "."));
        AuditLog.write(jdbc, auth.getName(), "cic.batch.approved", "cic_batch", String.valueOf(b.get("ref")), "VALIDATED", "APPROVED, " + excluded + " records left out", note);
        return get(id);
    }

    // ---- the CIC's public key: the file sent is encrypted to it (what Kleopatra did by hand) ---------------------------------

    public record KeyIn(String armored) {}

    private Map<String, Object> keyRow() {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT id, armored, fingerprint, user_ids, created_on, expires_on, added_by, added_at FROM cic_key WHERE active ORDER BY id DESC LIMIT 1");
        return rows.isEmpty() ? null : rows.get(0);
    }

    /** The CIC key in use: its fingerprint (in groups of four, to read against what the CIC publishes), names and dates, and who added it. {@code ready} false when none is set. */
    /** The provider code the CIC assigned (Settings > Compliance and Audit > CIC settings, policy {@code cic.provider_code}), or null while it is not set. */
    private String providerCode() {
        return settings.providerCode();
    }

    /** The provider code new batches carry, for everyone with CIC access (the setting itself is changed by an administrator). */
    @GetMapping("/provider")
    public Map<String, Object> provider() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("providerCode", providerCode());
        return out;
    }

    @GetMapping("/key")
    public Map<String, Object> key() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("setUp", true);
        Map<String, Object> k = keyRow();
        out.put("ready", k != null);
        if (k == null) return out;
        String fp = String.valueOf(k.get("fingerprint"));
        out.put("fingerprint", new CicPgp.KeyInfo(fp, List.of(), null, null).grouped());
        out.put("userIds", k.get("user_ids"));
        out.put("created", k.get("created_on") == null ? null : String.valueOf(k.get("created_on")));
        out.put("expires", k.get("expires_on") == null ? null : String.valueOf(k.get("expires_on")));
        out.put("expired", k.get("expires_on") != null && LocalDate.parse(String.valueOf(k.get("expires_on"))).isBefore(LocalDate.now()));
        out.put("addedBy", k.get("added_by"));
        out.put("addedAt", String.valueOf(k.get("added_at")));
        return out;
    }

    /** An administrator sets the CIC's public key (the text Kleopatra exports, or the CIC's .asc file); the one before is switched off, kept on record. */
    @org.springframework.web.bind.annotation.PutMapping("/key")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public Map<String, Object> setKey(@RequestBody KeyIn in, Authentication auth) {
        CicPgp.KeyInfo info;
        try {
            info = CicPgp.read(in == null ? null : in.armored(), LocalDate.now());
        } catch (CicPgp.BadKey e) {
            throw bad(e.getMessage());
        }
        Map<String, Object> old = keyRow();
        if (old != null && info.fingerprint().equals(old.get("fingerprint"))) throw conflict("This key (" + info.grouped() + ") is already the one in use. Nothing was changed.");
        String ids = String.join("; ", info.userIds());
        if (ids.length() > 500) ids = ids.substring(0, 500);
        jdbc.update("UPDATE cic_key SET active = false WHERE active");
        jdbc.update("INSERT INTO cic_key (armored, fingerprint, user_ids, created_on, expires_on, active, added_by, added_at) VALUES (?, ?, ?, ?, ?, true, ?, ?)",
            in.armored().trim(), info.fingerprint(), ids, info.created() == null ? null : java.sql.Date.valueOf(info.created()),
            info.expires() == null ? null : java.sql.Date.valueOf(info.expires()), auth.getName(), Timestamp.valueOf(LocalDateTime.now()));
        AuditLog.write(jdbc, auth.getName(), "cic.key.set", "cic_key", info.fingerprint(), old == null ? null : String.valueOf(old.get("fingerprint")), info.fingerprint() + " " + ids, null);
        return key();
    }

    /**
     * The file as the CIC reads it: HD, every ID, every CI, every CN, FT, lines ended by CR LF, in a zip. Before it is made final it is a preview, named so.
     * {@code encrypted}: the final zip encrypted to the CIC's public key, {name}.zip.gpg, the file that is sent (as Kleopatra made it by hand).
     */
    @GetMapping("/batches/{id}/file")
    @Transactional
    public org.springframework.http.ResponseEntity<byte[]> file(@PathVariable long id, @RequestParam(defaultValue = "false") boolean encrypted, Authentication auth) {
        Map<String, Object> b = one(id);
        require(b, "The file", "GENERATED", "VALIDATED", "APPROVED", "SUBMITTED");
        boolean final_ = ORDER.indexOf(status(b)) >= ORDER.indexOf("APPROVED");
        Map<String, Object> key = null;
        if (encrypted) {
            if (!final_) throw conflict("Submission " + b.get("ref") + " is not final yet, so only a preview can be downloaded, and a preview is never encrypted for sending. Make the submission final first. Nothing was downloaded.");
            key = keyRow();
            if (key == null) throw conflict("No CIC public key is set, so the file cannot be encrypted. An administrator adds it in Settings, CIC public key. Nothing was downloaded.");
        }
        List<String> lines = fileLines(id, b);
        String base = baseName(id, b);
        String zipName = (final_ ? "" : "PREVIEW_") + base + ".zip";
        byte[] body = zip(base, String.join("\r\n", lines));
        String name = zipName, kind = "application/zip", note = final_ ? null : "preview";
        if (key != null) {
            try {
                body = CicPgp.encrypt(body, zipName, String.valueOf(key.get("armored")), LocalDate.now());
            } catch (CicPgp.BadKey e) {
                throw conflict("The CIC key in use cannot encrypt any more: " + e.getMessage().replace(" Nothing was saved.", "") + " An administrator adds the current one. Nothing was downloaded.");
            }
            name = zipName + ".gpg";
            kind = "application/pgp-encrypted";
            note = "encrypted to " + key.get("fingerprint");
        }
        log(id, "FILES", (final_ ? "File" : "Preview") + " " + name + " downloaded by " + auth.getName() + " (" + (lines.size() - 2) + " records" + (key != null ? ", encrypted to the CIC's key" : "") + ").");
        AuditLog.write(jdbc, auth.getName(), "cic.file.downloaded", "cic_batch", String.valueOf(b.get("ref")), null, name + ", " + (lines.size() - 2) + " records", note);
        return org.springframework.http.ResponseEntity.ok()
            .header("Content-Disposition", "attachment; filename=\"" + name + "\"")
            .header("X-Content-Type-Options", "nosniff")
            .contentType(org.springframework.http.MediaType.parseMediaType(kind))
            .body(body);
    }

    /**
     * The batch's data as an Excel workbook to read and check (Summary, Borrowers, Loans, Findings, and the file's lines a field per cell), named like the file with .xlsx.
     * Never sent to the CIC; it holds the same members' details as the file.
     */
    @GetMapping("/batches/{id}/excel")
    @Transactional
    public org.springframework.http.ResponseEntity<byte[]> excel(@PathVariable long id, Authentication auth) {
        Map<String, Object> b = one(id);
        require(b, "The Excel file", "GENERATED", "VALIDATED", "APPROVED", "SUBMITTED");
        boolean final_ = ORDER.indexOf(status(b)) >= ORDER.indexOf("APPROVED");
        List<String> lines = fileLines(id, b);
        String base = (final_ ? "" : "PREVIEW_") + baseName(id, b);
        byte[] body = workbook.build(b, base + ".zip", lines, findings(id, null));
        String name = base + ".xlsx";
        log(id, "FILES", "Excel " + name + " downloaded by " + auth.getName() + ".");
        AuditLog.write(jdbc, auth.getName(), "cic.excel.downloaded", "cic_batch", String.valueOf(b.get("ref")), null, name + ", " + (lines.size() - 2) + " records", null);
        return org.springframework.http.ResponseEntity.ok()
            .header("Content-Disposition", "attachment; filename=\"" + name + "\"")
            .header("X-Content-Type-Options", "nosniff")
            .contentType(org.springframework.http.MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
            .body(body);
    }

    /** The file's lines: the header, the records kept in the file (ID, then CI, then CN), and the footer. */
    private List<String> fileLines(long id, Map<String, Object> b) {
        String provider = String.valueOf(b.get("provider_code"));
        LocalDate fileDate = LocalDate.parse(String.valueOf(b.get("cut_off_date")));
        List<String> lines = new ArrayList<>();
        lines.add(Csdf1.header(provider, fileDate, String.valueOf(b.get("version")), ((Number) b.get("submission_type")).intValue(), String.valueOf(b.get("remarks") == null ? "" : b.get("remarks"))).line());
        lines.addAll(jdbc.queryForList("SELECT line FROM cic_record WHERE batch_id = ? AND excluded = 0 ORDER BY " + TYPE_ORDER.replace("r.", "") + ", seq", String.class, id));
        lines.add(Csdf1.footer(provider, fileDate, lines.size() - 1).line());
        return lines;
    }

    /** {provider}_CSDF_{yyyyMMddHHmmss}, from when the records were made. */
    private String baseName(long id, Map<String, Object> b) {
        return b.get("provider_code") + "_CSDF_" + ((Timestamp) jdbc.queryForObject("SELECT COALESCE(generated_at, created_at) FROM cic_batch WHERE id = ?", Timestamp.class, id))
            .toLocalDateTime().format(java.time.format.DateTimeFormatter.ofPattern("yyyyMMddHHmmss"));
    }

    /** The CIC's naming, as in every file the cooperative submitted: {provider}_CSDF_{yyyyMMddHHmmss}.zip holding {provider}_CSDF_{yyyyMMddHHmmss}.txt at its root. */
    private static byte[] zip(String base, String text) {
        try (java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream(); java.util.zip.ZipOutputStream z = new java.util.zip.ZipOutputStream(out, java.nio.charset.StandardCharsets.UTF_8)) {
            z.putNextEntry(new java.util.zip.ZipEntry(base + ".txt"));
            z.write(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            z.closeEntry();
            z.finish();
            return out.toByteArray();
        } catch (java.io.IOException e) {
            throw new java.io.UncheckedIOException(e);
        }
    }

    /** Generate File, the last step: the final file is done (sent to the CIC outside this app) and its loans go into the loan history. */
    @PostMapping("/batches/{id}/submit")
    @Transactional
    public Map<String, Object> submit(@PathVariable long id, Authentication auth) {
        Map<String, Object> b = one(id);
        require(b, "Generate File", "APPROVED");
        jdbc.update("UPDATE cic_batch SET status = 'SUBMITTED', submitted_by = ?, submitted_at = ? WHERE id = ?", auth.getName(), Timestamp.valueOf(LocalDateTime.now()), id);
        log(id, "FILES", "File generated by " + auth.getName() + ".");
        int kept = history.record(id);
        if (kept > 0) log(id, "LOANS", kept + " loans kept in the loan history as sent.");
        AuditLog.write(jdbc, auth.getName(), "cic.batch.submitted", "cic_batch", String.valueOf(b.get("ref")), "APPROVED", "SUBMITTED", null);
        return get(id);
    }

    /** Starts a correction batch (submission type 1) for a batch whose file was sent, to resend what the CIC rejected or what was found wrong afterwards. */
    @PostMapping("/batches/{id}/correction")
    @Transactional
    public Map<String, Object> correction(@PathVariable long id, Authentication auth) {
        Map<String, Object> b = one(id);
        require(b, "A correction", "SUBMITTED");
        // the code set now, not the one the first file carried: that may be what was wrong
        String provider = providerCode();
        requireCode(provider);
        long nid = insertId("INSERT INTO cic_batch (submission_type, cut_off_date, provider_code, version, remarks, status, created_by, created_at, corrects_batch_id) VALUES (1, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)",
            java.sql.Date.valueOf(LocalDate.parse(String.valueOf(b.get("cut_off_date")))), provider, b.get("version"), "Corrects " + b.get("ref"), auth.getName(), Timestamp.valueOf(LocalDateTime.now()), id);
        String ref = "CIC-" + LocalDate.now().getYear() + "-" + String.format("%04d", nid);
        jdbc.update("UPDATE cic_batch SET ref = ? WHERE id = ?", ref, nid);
        log(nid, "FILES", "Correction submission for " + b.get("ref") + ".");
        AuditLog.write(jdbc, auth.getName(), "cic.batch.correction", "cic_batch", ref, null, "corrects " + b.get("ref"), null);
        return get(nid);
    }

    public record Removal(String reason) {}

    /** Deletes a draft no records were made for. Its number is not used again; the audit log keeps what it was, by whom it was deleted and why. */
    @DeleteMapping("/batches/{id}")
    @Transactional
    public Map<String, Object> remove(@PathVariable long id, @RequestBody Removal in, Authentication auth) {
        Map<String, Object> b = one(id);
        String reason = in == null || in.reason() == null ? "" : in.reason().trim();
        if (reason.isEmpty()) throw bad("Give the reason for deleting the draft; it is kept in the audit log. Nothing was deleted.");
        if (reason.length() > 500) throw bad("The reason can be at most 500 characters. Nothing was deleted.");
        String kept = "Submission " + b.get("ref") + " already has records, so it is kept. Only a draft without records can be deleted. Nothing was deleted.";
        if (!"DRAFT".equals(status(b))) throw conflict(kept);
        jdbc.update("DELETE FROM cic_batch_log WHERE batch_id = ?", id);
        // the status is asked again: someone may have generated its records in the meantime
        if (jdbc.update("DELETE FROM cic_batch WHERE id = ? AND status = 'DRAFT'", id) == 0) throw conflict(kept);
        AuditLog.write(jdbc, auth.getName(), "cic.batch.deleted", "cic_batch", String.valueOf(b.get("ref")),
            SUBMISSION_TYPES.get(((Number) b.get("submission_type")).intValue()) + ", cut-off " + b.get("cut_off_date") + ", draft made by " + b.get("created_by"), null, reason);
        return Map.of("removed", b.get("ref"));
    }

    // ---- helpers ------------------------------------------------------------------------------------------------------

    private Map<String, Object> one(long id) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM cic_batch WHERE id = ?", id);
        if (rows.isEmpty()) throw notFound("Submission not found.");
        return plain(rows.get(0));
    }

    /** The HD row: record type, provider code, file reference date (DDMMYYYY), version, submission type code and the provider's comments. */
    private static Map<String, Object> header(Map<String, Object> b) {
        LocalDate d = LocalDate.parse(String.valueOf(b.get("cut_off_date")));
        Map<String, Object> h = new LinkedHashMap<>();
        h.put("recordType", "HD");
        h.put("providerCode", b.get("provider_code"));
        h.put("fileReferenceDate", String.format("%02d%02d%04d", d.getDayOfMonth(), d.getMonthValue(), d.getYear()));
        h.put("version", b.get("version"));
        h.put("submissionType", String.valueOf(b.get("submission_type")));
        h.put("providerComments", b.get("remarks") == null ? "" : b.get("remarks"));
        return h;
    }

    private static Map<String, Object> plain(Map<String, Object> row) {
        Map<String, Object> out = new LinkedHashMap<>();
        row.forEach((k, v) -> out.put(k, v instanceof java.sql.Timestamp t ? t.toLocalDateTime().toString() : v instanceof java.util.Date d ? d.toString() : v));
        return out;
    }
}

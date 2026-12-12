package ph.coop.core.accounting.journal;


import ph.coop.core.audit.AuditLog;import java.math.BigDecimal;
import ph.coop.core.accounting.close.ClosedBooks;
import ph.coop.core.accounting.ledger.Ledger;
import ph.coop.core.accounting.ledger.Money;
import ph.coop.core.accounting.ledger.Voucher;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Journal workflow on the ecis_* tables: DRAFT -> FOR_REVIEW -> APPROVED -> POSTED, and reversal.
 * The rules live in {@link Journal}; this class only loads, applies a step and saves, with an audit row per step.
 * Posting marks the journal POSTED and writes it into the legacy ledger as a General Journal (transsum, transdt, gltrans).
 */
@RestController
@RequestMapping("/api/journals")
@PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN')")
class JournalController {

    record LineIn(String accountCode, BigDecimal debit, BigDecimal credit) {}

    /**
     * controlAccountReason: only when the journal changes a control account's balance (see {@link ph.coop.core.accounting.ControlAccountRules}): an
     * administrator's written reason (an opening balance, an approved correction), audited as journal.control-account.override. Otherwise left out.
     */
    /** {@code reference} is the source document's number (optional); the journal's control number is the system's, given when it is saved. */
    record NewJournal(int branchCode, String reference, LocalDate journalDate, String description, List<LineIn> lines, String controlAccountReason) {}

    static final String OVERRIDE = "journal.control-account.override";

    /** {@code reference} is the control number (GJ-year-id, or a system journal's own); {@code sourceRef} the source document's number typed, if any. */
    record Summary(long id, int branchCode, String reference, LocalDate journalDate, String description, String status,
                   String createdBy, String approvedBy, BigDecimal total, String sourceRef) {}

    record Detail(Summary summary, List<LineIn> lines) {}

    record Reason(String reason) {}

    private record Row(long id, int branch, String reference, LocalDate date, String status, String createdBy, String approvedBy) {}

    private static final String SUMMARY = """
            SELECT j.id, j.branch_code, j.reference, j.journal_date, j.description, j.status, j.created_by, j.approved_by,
                   (SELECT COALESCE(SUM(l.debit), 0) FROM ecis_journal_line l WHERE l.journal_id = j.id), j.source_ref
            FROM ecis_journal j
            """;

    private final JdbcTemplate jdbc;
    private final ClosedBooks books;
    private final Ledger ledger;
    private final ph.coop.core.accounting.ControlAccounts controlAccounts;
    private final ph.coop.core.db.Db db;

    JournalController(JdbcTemplate jdbc, ClosedBooks books, Ledger ledger, ph.coop.core.accounting.ControlAccounts controlAccounts, ph.coop.core.db.Db db) {
        this.db = db;
        this.controlAccounts = controlAccounts;
        this.jdbc = jdbc;
        this.books = books;
        this.ledger = ledger;
    }

    private static Summary summary(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
        return new Summary(rs.getLong(1), rs.getInt(2), rs.getString(3), rs.getDate(4).toLocalDate(), rs.getString(5),
                rs.getString(6), rs.getString(7), rs.getString(8), rs.getBigDecimal(9), rs.getString(10));
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','AUDITOR','BOOKKEEPER')")
    List<Summary> list(@RequestParam int branchCode, @RequestParam(required = false) String status) {
        return jdbc.query(SUMMARY + " WHERE j.branch_code = ? AND (CAST(? AS CHAR) IS NULL OR j.status = ?) ORDER BY j.id DESC LIMIT 200",
                JournalController::summary, branchCode, status, status);
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','AUDITOR','BOOKKEEPER')")
    Detail get(@PathVariable long id) {
        List<Summary> s = jdbc.query(SUMMARY + " WHERE j.id = ?", JournalController::summary, id);
        if (s.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such journal.");
        return new Detail(s.get(0), lines(id).stream().map(l -> new LineIn(l.accountCode(), l.debit(), l.credit())).toList());
    }

    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','BOOKKEEPER')") // a bookkeeper encodes; approving and posting stay with accountants
    @PostMapping
    @Transactional
    Summary create(@RequestBody NewJournal in, Authentication auth) {
        List<JournalLine> lines = toLines(in.lines());
        build("NEW", auth.getName(), lines);
        String sourceRef = in.reference() == null || in.reference().isBlank() ? null : in.reference().trim();
        if (sourceRef != null && sourceRef.length() > 40) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The reference number is longer than 40 characters, so the journal was not saved. Shorten it.");
        requireKnownAccounts(in.branchCode(), lines);
        // a journal may not change a control account's balance, unless an administrator gives a written reason
        String problem = controlAccounts.journalProblem(in.branchCode(), effects(lines));
        String reason = in.controlAccountReason() == null ? "" : in.controlAccountReason().trim();
        if (problem != null) {
            if (reason.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, problem);
            if (!admin(auth)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only an administrator can make a journal that changes a control account's balance. " + problem);
            if (reason.length() < 10) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Say why this journal changes a control account (at least 10 characters).");
        }
        long id = insert(in.branchCode(), sourceRef, in.journalDate(), in.description(), auth.getName(), null, lines);
        audit(auth, "JOURNAL_CREATE", id, null, "DRAFT", null);
        if (problem != null) audit(auth, OVERRIDE, id, null, problem, reason.substring(0, Math.min(reason.length(), 250)));
        return get(id).summary();
    }

    private static boolean admin(Authentication auth) {
        return auth.getAuthorities().stream().anyMatch((a) -> a.getAuthority().equals("ROLE_ADMIN"));
    }

    private static List<ph.coop.core.accounting.ControlAccountRules.Effect> effects(List<JournalLine> lines) {
        return lines.stream().map((l) -> new ph.coop.core.accounting.ControlAccountRules.Effect(l.accountCode(), l.debit().subtract(l.credit()))).toList();
    }

    /**
     * Refuses to post a journal that changes a control account's balance unless an administrator allowed it when it was made (an audit row), or it
     * reverses another journal (it undoes an entry already in both ledgers' history). Checked again here, so a journal made before this rule, or by
     * another route (depreciation drafts), is held to it too.
     */
    private void requireControlAccountsKept(Row r) {
        String problem = controlAccounts.journalProblem(r.branch(), effects(lines(r.id())));
        if (problem == null) return;
        Long reverses = jdbc.queryForObject("SELECT reverses_id FROM ecis_journal WHERE id = ?", Long.class, r.id());
        if (reverses != null) return;
        Integer allowed = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = ? AND entity = 'journal' AND entity_id = ?", Integer.class, OVERRIDE, String.valueOf(r.id()));
        if (allowed != null && allowed > 0) return;
        throw new ResponseStatusException(HttpStatus.CONFLICT, problem);
    }

    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','BOOKKEEPER')")
    @PostMapping("/{id}/submit")
    @Transactional
    Summary submit(@PathVariable long id, Authentication auth) {
        return step(id, auth, "JOURNAL_SUBMIT", (j, r) -> j.submitForReview());
    }

    @PostMapping("/{id}/approve")
    @Transactional
    Summary approve(@PathVariable long id, Authentication auth) {
        return step(id, auth, "JOURNAL_APPROVE", (j, r) -> j.approve(auth.getName()));
    }

    @PostMapping("/{id}/post")
    @Transactional
    Summary post(@PathVariable long id, Authentication auth) {
        requireControlAccountsKept(row(id));
        step(id, auth, "JOURNAL_POST", (j, r) -> j.post(periodFor(r.branch(), r.date())));
        postToLegacyLedger(id, auth);
        return get(id).summary();
    }

    private record Person(int id, int dept) {}

    private Person legacyPerson(String username, String role) {
        List<Person> p = jdbc.query("SELECT AccessID, COALESCE(AccessDepartment, 0) FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0 LIMIT 1",
                (rs, i) -> new Person(rs.getInt(1), rs.getInt(2)), username);
        if (p.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The " + role + " (" + username + ") is not an enabled user of the legacy system, so the journal cannot be posted to the ledger.");
        }
        return p.get(0);
    }

    /**
     * Writes the posted journal into the legacy ledger as a General Journal (module 1, type 1), the way the old system records one:
     * a transsum header, one transdt line per journal line (debit positive, credit negative) and one gltrans row per line.
     * Runs inside the posting transaction, so a failure here also undoes the POSTED status.
     */
    private void postToLegacyLedger(long id, Authentication auth) {
        Row r = row(id);
        Person poster = legacyPerson(auth.getName(), "person posting");
        Person creator = legacyPerson(r.createdBy(), "creator");
        Person approver = legacyPerson(r.approvedBy(), "approver");
        List<String> desc = jdbc.queryForList("SELECT description FROM ecis_journal WHERE id = ?", String.class, id);
        String explanation = r.reference() + (desc.get(0) == null ? "" : " - " + desc.get(0));
        // The ledger writes the General Journal (documentation/design/posting-engine.md); the journal's own id is its request key, so it is written once.
        List<Voucher.Line> lines = lines(id).stream()
            .map((l) -> new Voucher.Line(l.accountCode(), creator.dept(), Money.of(l.debit().signum() > 0 ? l.debit() : l.credit().negate()))).toList();
        Ledger.Posted v = ledger.write(new Voucher("journal/" + r.branch() + "/" + id, auth.getName(), r.branch(), 1, 1, r.date(), explanation,
            Voucher.Style.GENERAL_JOURNAL, new Voucher.People(creator.id(), approver.id(), poster.id()), lines, List.of()));
        jdbc.update("UPDATE ecis_journal SET tr_year = ?, tr_ctlno = ? WHERE id = ?", v.year(), v.controlNo(), id);
        AuditLog.write(jdbc, auth.getName(), "JOURNAL_LEDGER_POST", "transsum", r.branch() + "/" + v.year() + "/1/1/" + v.controlNo(), null, "journal " + r.reference(), null);
    }

    /** Creates the DRAFT reversing journal; it then goes through the same review and approval. */
    @PostMapping("/{id}/reverse")
    @Transactional
    Summary reverse(@PathVariable long id, @RequestBody Reason body, Authentication auth) {
        if (body == null || body.reason() == null || body.reason().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A reason is required to reverse a journal.");
        }
        Row r = row(id);
        Journal rev;
        try {
            rev = load(r).reverse(auth.getName());
        } catch (JournalException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
        long revId = insert(r.branch(), null, LocalDate.now(), "Reversal of " + r.reference() + ": " + body.reason(),
                auth.getName(), id, rev.lines());
        audit(auth, "JOURNAL_REVERSE", revId, r.reference(), "DRAFT", body.reason());
        return get(revId).summary();
    }

    // ---- helpers ----

    private interface Action { void run(Journal j, Row r); }

    private Summary step(long id, Authentication auth, String action, Action a) {
        Row r = row(id);
        Journal j = load(r);
        String before = j.status().name();
        try {
            a.run(j, r);
        } catch (JournalException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
        LocalDateTime now = LocalDateTime.now();
        int n = jdbc.update("UPDATE ecis_journal SET status = ?, approved_by = ?, approved_at = ?, posted_at = ? WHERE id = ? AND status = ?",
                j.status().name(), j.approvedBy(),
                action.equals("JOURNAL_APPROVE") ? now : null,
                action.equals("JOURNAL_POST") ? now : null, id, before);
        if (n != 1) throw new ResponseStatusException(HttpStatus.CONFLICT, "The journal changed while you were working. Reload it.");
        audit(auth, action, id, before, j.status().name(), null);
        return get(id).summary();
    }

    private Row row(long id) {
        List<Row> rows = jdbc.query("SELECT id, branch_code, reference, journal_date, status, created_by, approved_by FROM ecis_journal WHERE id = ? FOR UPDATE",
                (rs, i) -> new Row(rs.getLong(1), rs.getInt(2), rs.getString(3), rs.getDate(4).toLocalDate(), rs.getString(5), rs.getString(6), rs.getString(7)), id);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such journal.");
        return rows.get(0);
    }

    private Journal load(Row r) {
        return Journal.restore(r.reference(), r.createdBy(), lines(r.id()), JournalStatus.valueOf(r.status()), r.approvedBy());
    }

    private List<JournalLine> lines(long id) {
        return jdbc.query("SELECT account_code, debit, credit FROM ecis_journal_line WHERE journal_id = ? ORDER BY line_no",
                (rs, i) -> new JournalLine(rs.getString(1), rs.getBigDecimal(2), rs.getBigDecimal(3)), id);
    }

    /** No period covering the date means no posting, and nothing is posted into a year whose books are closed. */
    private PeriodStatus periodFor(int branch, LocalDate date) {
        if (books.isClosed(branch, date.getYear())) {
            throw new JournalException("The books for " + date.getYear() + " are closed (year-end close), so the journal was not posted. Date the correction in an open year.");
        }
        List<String> s = jdbc.queryForList("SELECT status FROM ecis_accounting_period WHERE branch_code = ? AND ? BETWEEN start_date AND end_date",
                String.class, branch, date);
        if (s.isEmpty()) throw new JournalException("No accounting period covers " + date + " for branch " + branch + ", so the journal was not posted; it is still approved."
                + " An accountant adds the period under Accounting > Accounting periods, then Post it again.");
        return PeriodStatus.valueOf(s.get(0));
    }

    private static void build(String reference, String user, List<JournalLine> lines) {
        try {
            new Journal(reference, user, lines);
        } catch (IllegalArgumentException | JournalException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        }
    }

    private static List<JournalLine> toLines(List<LineIn> in) {
        if (in == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A journal needs at least two lines.");
        try {
            return in.stream().map(l -> new JournalLine(l.accountCode(), l.debit(), l.credit())).toList();
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        }
    }

    private void requireKnownAccounts(int branch, List<JournalLine> lines) {
        for (JournalLine l : lines) {
            List<Map<String, Object>> a = jdbc.queryForList("SELECT COAacct_tag, COALESCE(COAisdisabled, 0) AS off FROM coa WHERE COABR_CODE = ? AND COAID = ?", branch, l.accountCode());
            if (a.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown account " + l.accountCode() + ".");
            if ("S".equals(a.get(0).get("COAacct_tag"))) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Account " + l.accountCode() + " is a summary account and takes no postings.");
            if (((Number) a.get(0).get("off")).intValue() != 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Account " + l.accountCode() + " is switched off.");
        }
    }

    /** Saves a journal and gives it its control number, GJ-year-id (the memos' way); a number already used by an older journal gets a letter after it. */
    private long insert(int branch, String sourceRef, LocalDate date, String description, String user, Long reverses, List<JournalLine> lines) {
        String temporary = "NEW-" + java.util.UUID.randomUUID().toString().replace("-", "");
        long id = db.insertReturningId("INSERT INTO ecis_journal (branch_code, reference, source_ref, journal_date, description, status, created_by, created_at, reverses_id) VALUES (?,?,?,?,?,?,?,?,?)", "id",
                branch, temporary, sourceRef, date, description, "DRAFT", user, LocalDateTime.now(), reverses);
        String number = "GJ-" + date.getYear() + "-" + String.format("%04d", id);
        for (String suffix : new String[] {"", "-A", "-B", "-C"}) {
            Integer taken = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_journal WHERE branch_code = ? AND reference = ?", Integer.class, branch, number + suffix);
            if (taken != null && taken == 0) { number = number + suffix; break; }
        }
        jdbc.update("UPDATE ecis_journal SET reference = ? WHERE id = ?", number, id);
        int no = 1;
        for (JournalLine l : lines) {
            jdbc.update("INSERT INTO ecis_journal_line (journal_id, line_no, account_code, debit, credit) VALUES (?,?,?,?,?)",
                    id, no++, l.accountCode(), l.debit(), l.credit());
        }
        return id;
    }

    private void audit(Authentication auth, String action, long id, String prev, String next, String reason) {
        AuditLog.write(jdbc, auth.getName(), action, "journal", String.valueOf(id), prev, next, reason);
    }
}

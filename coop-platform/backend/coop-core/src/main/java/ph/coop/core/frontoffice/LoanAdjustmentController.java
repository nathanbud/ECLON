package ph.coop.core.frontoffice;

import static ph.coop.core.web.ApiErrors.bad;
import static ph.coop.core.web.ApiErrors.conflict;
import static ph.coop.core.web.ApiErrors.forbidden;
import static ph.coop.core.web.ApiErrors.notFound;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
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
import ph.coop.core.accounting.ledger.Ledger;
import ph.coop.core.accounting.ledger.Money;
import ph.coop.core.accounting.ledger.Voucher;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.config.Policies;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Facts;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Kind;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Line;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Loan;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Part;
import ph.coop.core.frontoffice.LoanAdjustmentRules.Request;

/**
 * Loan adjustments (Back Office > Loan Adjustment): the one way to correct a member's loan after it is posted, so the loan ledger (sldtl class 12) and the
 * general ledger move together and the members' loans keep agreeing with the loan receivable accounts. Each kind builds its own lines
 * ({@link LoanAdjustmentRules}); the person making it only says which loan, what and why. DRAFT, FOR_REVIEW, APPROVED, POSTED like a memo, three different
 * people, and a write-off is approved by an administrator. Posted through the {@link Ledger} as a General Journal with member lines, the way the old system
 * recorded loan corrections; a posted adjustment is never edited, it is reversed by another that goes through the same steps.
 */
@RestController
@RequestMapping("/api/loan-adjustments")
@PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN')")
class LoanAdjustmentController {

    static final String TABLE = "ecis_loan_adjustment";
    private static final int LOANS = 12;

    record RequestIn(int branchCode, String kind, Integer clientId, Integer typeCode, Integer refNo, String fromPart, String toPart, Integer toClientId, Integer toTypeCode,
                     Integer toRefNo, Integer toStatus, BigDecimal amount, String authority, String reason) {}

    record LineOut(int lineNo, String account, String accountTitle, Integer clientId, String clientName, Integer typeCode, String loanType, Integer refNo, String part,
                   BigDecimal debit, BigDecimal credit) {}

    record Preview(List<LineOut> lines, List<String> problems, boolean ready) {}

    record Summary(long id, int branchCode, String reference, String kind, String kindWords, int clientId, String clientName, int typeCode, String loanType, int refNo,
                   BigDecimal amount, String reason, String authority, String status, String createdBy, LocalDateTime createdAt, String approvedBy, String postedBy,
                   String documentNo, Long reverses, boolean reversed) {}

    record Detail(Summary summary, List<LineOut> lines, List<String> problems, String cancelReason) {}

    record LoanOut(int typeCode, String type, int refNo, int status, String statusWords, BigDecimal released, BigDecimal outstanding, BigDecimal interestPaid,
                   BigDecimal penaltyPaid) {}

    record MemberLoans(int clientId, String clientName, List<LoanOut> loans) {}

    record Reason(String reason) {}

    private record Person(int id, int dept) {}

    private record Row(long id, int branch, String reference, Kind kind, Request request, String status, String createdBy, String approvedBy, Long reverses,
                       Integer fromStatus) {}

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Clock clock;
    private final MemberLedgerPoster poster;
    private final Ledger ledger;
    private final ph.coop.core.businessday.BusinessDay businessDay;
    @Autowired
    private Policies policies;

    LoanAdjustmentController(JdbcTemplate jdbc, Db db, Clock clock, MemberLedgerPoster poster, Ledger ledger, ph.coop.core.businessday.BusinessDay businessDay) {
        this.jdbc = jdbc;
        this.db = db;
        this.clock = clock;
        this.poster = poster;
        this.ledger = ledger;
        this.businessDay = businessDay;
    }

    private void requireSetUp() {
        if (!db.tableExists(TABLE)) throw new ResponseStatusException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE, DatabaseChanges.notSetUp("loan adjustments"));
    }

    private static boolean admin(Authentication auth) {
        return auth.getAuthorities().stream().anyMatch((a) -> a.getAuthority().equals("ROLE_ADMIN"));
    }

    // ---- reading ------------------------------------------------------------------------------------------------

    /** A member's loans with what their ledger says, to choose the loan an adjustment is on. */
    @GetMapping("/loans")
    MemberLoans loans(@RequestParam int branchCode, @RequestParam int clientId) {
        var c = poster.client(branchCode, clientId);
        List<LoanOut> out = jdbc.query("""
                SELECT l.LoanSLT_CODE, t.SLTypeM_DESC, l.LoanREF_NO, l.LoanSTATUS, COALESCE(l.LoanPAMT, 0)
                FROM loan l LEFT JOIN sltype t ON t.SLTypeBR_CODE = l.LoanBR_CODE AND t.SLTypeSLC_CODE = 12 AND t.SLTypeSLT_CODE = l.LoanSLT_CODE
                WHERE l.LoanBR_CODE = ? AND l.ClientIDLoan = ? AND l.LoanSLC_CODE = 12
                ORDER BY l.LoanTR_DATE DESC, l.LoanSLT_CODE, l.LoanREF_NO
                """, (rs, i) -> {
                Facts f = facts(branchCode, new Loan(clientId, rs.getInt(1), rs.getInt(3)));
                return new LoanOut(rs.getInt(1), rs.getString(2) == null ? "Type " + rs.getInt(1) : rs.getString(2).trim(), rs.getInt(3), f.status(),
                    LoanAdjustmentRules.statusWords(f.status()), f.released(), f.outstanding(), f.interestPaid(), f.penaltyPaid());
            }, branchCode, clientId);
        return new MemberLoans(clientId, c.name(), out);
    }

    @GetMapping
    List<Summary> list(@RequestParam int branchCode) {
        if (!db.tableExists(TABLE)) return List.of();
        return jdbc.query(SUMMARY + " WHERE a.branch_code = ? ORDER BY a.id DESC LIMIT 200", this::summary, branchCode);
    }

    @GetMapping("/{id}")
    Detail get(@PathVariable long id) {
        requireSetUp();
        List<Summary> s = jdbc.query(SUMMARY + " WHERE a.id = ?", this::summary, id);
        if (s.isEmpty()) throw notFound("No such loan adjustment. Reload the list and open it again.");
        Row r = row(id, false);
        List<String> problems = new ArrayList<>();
        List<Line> lines;
        if (r.status().equals("POSTED") || r.kind() == Kind.REVERSAL) lines = storedOrReversed(r);
        else {
            Built b = build(r.branch(), r.request());
            lines = b.lines();
            problems = b.problems();
        }
        List<String> why = jdbc.queryForList("SELECT cancel_reason FROM " + TABLE + " WHERE id = ?", String.class, id);
        return new Detail(s.get(0), out(r.branch(), lines), r.status().equals("POSTED") || r.status().equals("CANCELLED") ? List.of() : problems,
            why.isEmpty() ? null : why.get(0));
    }

    /** The lines an adjustment would post, and what stops it, before it is saved. */
    @PostMapping("/preview")
    Preview preview(@RequestBody RequestIn in) {
        Request r = request(in);
        Built b = build(in.branchCode(), r);
        return new Preview(out(in.branchCode(), b.lines()), b.problems(), b.problems().isEmpty());
    }

    // ---- the steps ----------------------------------------------------------------------------------------------

    @PostMapping
    @Transactional
    Summary create(@RequestBody RequestIn in, Authentication auth) {
        requireSetUp();
        Request r = request(in);
        if (r.kind() == Kind.REVERSAL) throw bad("A reversal is made with Reverse… on a posted loan adjustment.");
        Built b = build(in.branchCode(), r);
        if (!b.problems().isEmpty()) throw bad(String.join(" ", b.problems()) + " Nothing was saved.");
        long id = insert(in.branchCode(), r, auth.getName(), null);
        audit(auth, "LOAN_ADJUSTMENT_CREATE", id, null, "DRAFT", r.reason().trim());
        return get(id).summary();
    }

    @PostMapping("/{id}/submit")
    @Transactional
    Summary submit(@PathVariable long id, Authentication auth) {
        Row r = row(id, true);
        require(r, "DRAFT");
        if (!r.createdBy().equalsIgnoreCase(auth.getName()) && !admin(auth)) throw forbidden("Only the person who made the loan adjustment sends it for review.");
        stillPossible(r);
        requireSupportingDocument(r);
        move(r, "FOR_REVIEW", null);
        audit(auth, "LOAN_ADJUSTMENT_SUBMIT", id, "DRAFT", "FOR_REVIEW", null);
        return get(id).summary();
    }

    /**
     * A correction of a member's loan goes for review only with its supporting document attached (the member's letter, the official receipt that was
     * split wrongly, the board resolution for a write-off), kept under Documents as kind LOAN_ADJUSTMENT with the adjustment's reference. A reversal
     * undoes an adjustment that already had one.
     */
    private void requireSupportingDocument(Row r) {
        if (r.kind() == Kind.REVERSAL) return;
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_document WHERE entity_type = 'LOAN_ADJUSTMENT' AND entity_id = ? AND status = 'ACTIVE'", Integer.class, r.reference());
        if (n == null || n == 0)
            throw conflict("Loan adjustment " + r.reference() + " has no supporting document attached, so it was not sent for review and is still a draft."
                + " Attach the document that proves the correction (the receipt, the member's letter or the board's resolution) under Supporting documents, then send it again.");
    }

    @PostMapping("/{id}/approve")
    @Transactional
    Summary approve(@PathVariable long id, Authentication auth) {
        Row r = row(id, true);
        require(r, "FOR_REVIEW");
        String problem = LoanAdjustmentRules.separation(r.createdBy(), auth.getName(), null);
        if (problem != null) throw forbidden(problem + " Nothing was changed; another accountant or administrator approves it.");
        if (r.kind() == Kind.WRITE_OFF && !admin(auth)) throw forbidden("A write-off is approved by an administrator, on the board's authority. Nothing was changed; ask an administrator to approve it.");
        stillPossible(r);
        jdbc.update("UPDATE " + TABLE + " SET status = 'APPROVED', approved_by = ?, approved_at = ? WHERE id = ? AND status = 'FOR_REVIEW'", auth.getName(),
            Timestamp.valueOf(LocalDateTime.now(clock)), id);
        audit(auth, "LOAN_ADJUSTMENT_APPROVE", id, "FOR_REVIEW", "APPROVED", null);
        return get(id).summary();
    }

    /** Posts an approved adjustment: the loans are locked, the lines built again from the ledger as it is now, checked, and written in this one transaction. */
    @PostMapping("/{id}/post")
    @Transactional
    Summary post(@PathVariable long id, Authentication auth) {
        Row r = row(id, true);
        require(r, "APPROVED");
        String problem = LoanAdjustmentRules.separation(r.createdBy(), r.approvedBy(), auth.getName());
        if (problem != null) throw forbidden(problem + " Nothing was posted; a third person posts it.");
        Person maker = legacyPerson(r.createdBy(), "maker"), approver = legacyPerson(r.approvedBy(), "approver"), posting = legacyPerson(auth.getName(), "person posting");
        lockLoans(r);
        List<Line> lines;
        Integer fromStatus = null;
        Map<String, Facts> facts = factsOf(r.branch(), r.request());
        if (r.kind() == Kind.REVERSAL) {
            lines = storedOrReversed(r);
            Map<String, Facts> touched = factsOfLines(r.branch(), lines);
            List<String> p = LoanAdjustmentRules.effectProblems(lines, touched);
            Row original = row(r.reverses(), false);
            if (original.kind() == Kind.RECLASSIFY) {
                Facts now = touched.get(original.request().loan().key());
                if (now == null || now.status() != original.request().toStatus())
                    p.add("The loan is no longer " + LoanAdjustmentRules.statusWords(original.request().toStatus()) + ", so the reclassification cannot be undone this way.");
            }
            if (!p.isEmpty()) throw conflict(String.join(" ", p) + " Nothing was posted; it is still approved.");
        } else {
            Built b = build(r.branch(), r.request());
            if (!b.problems().isEmpty()) throw conflict(String.join(" ", b.problems()) + " Nothing was posted; it is still approved.");
            lines = b.lines();
            if (r.kind() == Kind.RECLASSIFY) fromStatus = facts.get(r.request().loan().key()).status();
        }
        Ledger.Posted p = write(r, lines, fromStatus, maker, approver, posting, auth.getName());
        audit(auth, "LOAN_ADJUSTMENT_POST", id, "APPROVED", "POSTED", "journal " + p.documentNo() + ", " + lines.size() + " lines");
        return get(id).summary();
    }

    /** Writes an approved adjustment to the ledger, keeps its lines, moves the loan's status, and marks it posted; one transaction with the caller's. */
    private Ledger.Posted write(Row r, List<Line> lines, Integer fromStatus, Person maker, Person approver, Person posting, String postedBy) {
        long id = r.id();
        LocalDate day = businessDay.postingDate(r.branch());
        List<Voucher.Line> vl = new ArrayList<>();
        for (Line l : lines) {
            String account = account(r.branch(), l);
            vl.add(new Voucher.Line(account, maker.dept(), Money.of(l.amount()),
                l.loan() == null ? null : new Voucher.Member(l.loan().clientId(), LOANS, l.loan().typeCode(), l.loan().refNo(), l.event(), l.cts())));
        }
        String explanation = r.reference() + " " + r.kind().words.toUpperCase() + " - " + r.request().reason().trim();
        Ledger.Posted p = ledger.write(new Voucher("loan-adjustment-" + id, postedBy, r.branch(), 1, 1, day, explanation, Voucher.Style.GENERAL_JOURNAL,
            new Voucher.People(maker.id(), approver.id(), posting.id()), vl, null));
        int no = 1;
        for (int i = 0; i < lines.size(); i++) {
            Line l = lines.get(i);
            jdbc.update("INSERT INTO ecis_loan_adjustment_line (adjustment_id, line_no, client_id, type_code, ref_no, event, cts, account_code, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                id, no++, l.loan() == null ? null : l.loan().clientId(), l.loan() == null ? null : l.loan().typeCode(), l.loan() == null ? null : l.loan().refNo(),
                l.loan() == null ? null : l.event(), l.loan() == null ? null : l.cts(), vl.get(i).account(), l.amount());
        }
        // the loan's status follows a reclassification (and goes back when one is reversed); the payments after it credit the new status's receivable
        Request q = r.request();
        if (r.kind() == Kind.RECLASSIFY) setStatus(r.branch(), q.loan(), q.toStatus(), posting.id());
        if (r.kind() == Kind.REVERSAL) {
            Row original = row(r.reverses(), false);
            if (original.kind() == Kind.RECLASSIFY && original.fromStatus() != null) setStatus(r.branch(), original.request().loan(), original.fromStatus(), posting.id());
        }
        int n = jdbc.update("UPDATE " + TABLE + " SET status = 'POSTED', posted_by = ?, posted_at = ?, tr_year = ?, tr_ctlno = ?, from_status = ? WHERE id = ? AND status = 'APPROVED'",
            postedBy, Timestamp.valueOf(LocalDateTime.now(clock)), p.year(), p.controlNo(), fromStatus, id);
        if (n != 1) throw conflict("The loan adjustment changed while you were posting it. Nothing was posted; reload it.");
        return p;
    }

    /** What End Day did with one loan: moved (its reference), or why not. */
    public record AutoMove(int clientId, int typeCode, int refNo, int fromStatus, int toStatus, String reference, String problem) {}

    /** The maker and approver recorded on an automatic reclassification: the rule in Policies made it, not a person. */
    static final String SYSTEM = "SYSTEM";

    /**
     * End Day's automatic reclassification of one loan (policies {@link Policies#LOAN_AUTO_PAST_DUE} and {@link Policies#LOAN_AUTO_CURRENT}): built and
     * checked like any reclassification, recorded as a loan adjustment made and approved by SYSTEM and posted under the person running End Day, so it
     * shows in Back Office > Loan Adjustment and is undone with Reverse. A loan that cannot be moved (its status's receivable not linked, the period closed)
     * is left as it is, with the reason; nothing is saved for it.
     */
    @Transactional
    @PreAuthorize("isAuthenticated()") // End Day calls it for whoever runs End Day; the rule in Policies decides, not the person's role
    public AutoMove autoReclassify(int branch, int clientId, int typeCode, int refNo, int toStatus, String why, Authentication auth) {
        requireSetUp();
        Loan loan = new Loan(clientId, typeCode, refNo);
        jdbc.queryForList("SELECT LoanREF_NO FROM loan WHERE LoanBR_CODE = ? AND ClientIDLoan = ? AND LoanSLC_CODE = 12 AND LoanSLT_CODE = ? AND LoanREF_NO = ? FOR UPDATE",
            Integer.class, branch, clientId, typeCode, refNo);
        Request q = new Request(Kind.RECLASSIFY, loan, null, null, null, toStatus, null, null, why);
        Facts f = facts(branch, loan);
        int from = f == null ? 0 : f.status();
        Built b = build(branch, q);
        if (!b.problems().isEmpty()) return new AutoMove(clientId, typeCode, refNo, from, toStatus, null, String.join(" ", b.problems()));
        Person posting = legacyPerson(auth.getName(), "person running End Day");
        long id = insert(branch, q, SYSTEM, null);
        jdbc.update("UPDATE " + TABLE + " SET status = 'APPROVED', approved_by = ?, approved_at = ? WHERE id = ?", SYSTEM, Timestamp.valueOf(LocalDateTime.now(clock)), id);
        Row r = row(id, true);
        Ledger.Posted p = write(r, b.lines(), from, posting, posting, posting, auth.getName());
        audit(auth, "LOAN_ADJUSTMENT_AUTO", id, LoanAdjustmentRules.statusWords(from), LoanAdjustmentRules.statusWords(toStatus), why + " (journal " + p.documentNo() + ")");
        return new AutoMove(clientId, typeCode, refNo, from, toStatus, r.reference(), null);
    }

    @PostMapping("/{id}/cancel")
    @Transactional
    Summary cancel(@PathVariable long id, @RequestBody Reason body, Authentication auth) {
        String why = body == null || body.reason() == null ? "" : body.reason().trim();
        if (why.length() < 3) throw bad("Give the reason for cancelling the loan adjustment. Nothing was changed.");
        Row r = row(id, true);
        if (!List.of("DRAFT", "FOR_REVIEW", "APPROVED").contains(r.status()))
            throw conflict("A loan adjustment that is " + words(r.status()) + " cannot be cancelled" + (r.status().equals("POSTED") ? "; reverse it instead." : "."));
        if (!r.createdBy().equalsIgnoreCase(auth.getName()) && !admin(auth)) throw forbidden("Only the person who made the loan adjustment, or an administrator, cancels it. Nothing was changed.");
        jdbc.update("UPDATE " + TABLE + " SET status = 'CANCELLED', cancel_reason = ? WHERE id = ? AND status = ?", why.substring(0, Math.min(why.length(), 200)), id, r.status());
        audit(auth, "LOAN_ADJUSTMENT_CANCEL", id, r.status(), "CANCELLED", why);
        return get(id).summary();
    }

    /** Makes the DRAFT that undoes a posted adjustment (its posted lines swapped); it goes through the same review, approval and posting. */
    @PostMapping("/{id}/reverse")
    @Transactional
    Summary reverse(@PathVariable long id, @RequestBody Reason body, Authentication auth) {
        String why = body == null || body.reason() == null ? "" : body.reason().trim();
        if (why.length() < 10) throw bad("Say why the loan adjustment is reversed (at least 10 characters). Nothing was saved.");
        Row r = row(id, true);
        if (!r.status().equals("POSTED")) throw conflict("Only a posted loan adjustment is reversed; one not posted yet is cancelled. Nothing was saved.");
        if (r.kind() == Kind.REVERSAL) throw conflict("A reversal is not reversed again; make a new loan adjustment instead. Nothing was saved.");
        Integer already = jdbc.queryForObject("SELECT COUNT(*) FROM " + TABLE + " WHERE reverses_id = ? AND status <> 'CANCELLED'", Integer.class, id);
        if (already != null && already > 0) throw conflict("This loan adjustment already has a reversal. Nothing was saved.");
        Request q = r.request();
        long revId = insert(r.branch(), new Request(Kind.REVERSAL, q.loan(), null, null, q.toLoan(), null, q.amount(), null, "Reversal of " + r.reference() + ": " + why),
            auth.getName(), id);
        audit(auth, "LOAN_ADJUSTMENT_REVERSE", revId, r.reference(), "DRAFT", why);
        return get(revId).summary();
    }

    // ---- building and checking ----------------------------------------------------------------------------------

    private record Built(List<Line> lines, List<String> problems) {}

    private Built build(int branch, Request r) {
        List<String> problems = new ArrayList<>(LoanAdjustmentRules.requestProblems(r));
        if (!problems.isEmpty()) return new Built(List.of(), problems);
        Map<String, Facts> facts = factsOf(branch, r);
        problems.addAll(LoanAdjustmentRules.loanProblems(r, facts));
        if (!problems.isEmpty()) return new Built(List.of(), problems);
        String allowance = null;
        if (r.kind() == Kind.WRITE_OFF) {
            try {
                allowance = policies.account(Policies.LOAN_LOSS_ALLOWANCE, "the write-off");
            } catch (ResponseStatusException e) {
                problems.add(e.getReason());
                return new Built(List.of(), problems);
            }
        }
        List<Line> lines = LoanAdjustmentRules.lines(r, facts, allowance);
        problems.addAll(LoanAdjustmentRules.effectProblems(lines, facts));
        for (Line l : lines) {
            try {
                account(branch, l);
            } catch (ResponseStatusException e) {
                if (!problems.contains(e.getReason())) problems.add(e.getReason());
            }
        }
        return new Built(lines, problems);
    }

    /** For a step before posting: the adjustment can still be posted as the ledger is now. */
    private void stillPossible(Row r) {
        if (r.kind() == Kind.REVERSAL) {
            List<Line> lines = storedOrReversed(r);
            List<String> p = LoanAdjustmentRules.effectProblems(lines, factsOfLines(r.branch(), lines));
            if (!p.isEmpty()) throw conflict(String.join(" ", p) + " Nothing was changed.");
            return;
        }
        Built b = build(r.branch(), r.request());
        if (!b.problems().isEmpty()) throw conflict(String.join(" ", b.problems()) + " Nothing was changed.");
    }

    private String account(int branch, Line l) {
        return l.loan() == null ? l.account() : poster.glAccount(branch, LOANS, l.loan().typeCode(), l.event(), l.cts());
    }

    private Map<String, Facts> factsOf(int branch, Request r) {
        Map<String, Facts> out = new HashMap<>();
        for (Loan loan : new Loan[] {r.loan(), r.toLoan()}) {
            if (loan == null || out.containsKey(loan.key())) continue;
            Facts f = facts(branch, loan);
            if (f != null) out.put(loan.key(), f);
        }
        return out;
    }

    private Map<String, Facts> factsOfLines(int branch, List<Line> lines) {
        Map<String, Facts> out = new HashMap<>();
        for (Line l : lines) if (l.loan() != null) out.computeIfAbsent(l.loan().key(), (k) -> facts(branch, l.loan()));
        return out;
    }

    /** The loan's status and amount, and what its ledger says; null when the member has no such loan. */
    private Facts facts(int branch, Loan loan) {
        List<Object[]> row = jdbc.query("SELECT LoanSTATUS, COALESCE(LoanPAMT, 0) FROM loan WHERE LoanBR_CODE = ? AND ClientIDLoan = ? AND LoanSLC_CODE = 12 AND LoanSLT_CODE = ? AND LoanREF_NO = ?",
            (rs, i) -> new Object[] {rs.getInt(1), rs.getBigDecimal(2)}, branch, loan.clientId(), loan.typeCode(), loan.refNo());
        if (row.isEmpty()) return null;
        BigDecimal[] sums = {BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO};
        jdbc.query("""
                SELECT SLE_CODE, COALESCE(SUM(AMT), 0) FROM sldtl WHERE SL_BRCODE = ? AND SL_CLIENTID = ? AND SLC_CODE = 12 AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE IN (11, 23, 41)
                GROUP BY SLE_CODE ORDER BY SLE_CODE
                """, (rs) -> {
                int e = rs.getInt(1);
                sums[e == 11 ? 0 : e == 23 ? 1 : 2] = rs.getBigDecimal(2);
            }, branch, loan.clientId(), loan.typeCode(), loan.refNo());
        // interest and penalty paid are credits: their sum is negative
        List<String> dosri = jdbc.queryForList("SELECT t.desc1 FROM client c JOIN dosritag t ON t.id = c.DOSRITag WHERE c.ClientIDBrCode = ? AND c.ClientID = ?", String.class,
            branch, loan.clientId());
        return new Facts((Integer) row.get(0)[0], (BigDecimal) row.get(0)[1], sums[0], sums[1].negate(), sums[2].negate(), dosri.isEmpty() ? null : dosri.get(0));
    }

    private void lockLoans(Row r) {
        List<Loan> loans = new ArrayList<>();
        if (r.request().loan() != null) loans.add(r.request().loan());
        if (r.request().toLoan() != null) loans.add(r.request().toLoan());
        loans.sort((a, b) -> a.key().compareTo(b.key())); // always in the same order, so two postings cannot wait on each other
        for (Loan l : loans)
            jdbc.queryForList("SELECT 1 FROM loan WHERE LoanBR_CODE = ? AND ClientIDLoan = ? AND LoanSLC_CODE = 12 AND LoanSLT_CODE = ? AND LoanREF_NO = ? FOR UPDATE",
                r.branch(), l.clientId(), l.typeCode(), l.refNo());
    }

    private void setStatus(int branch, Loan loan, int status, int posterId) {
        jdbc.update("UPDATE loan SET LoanSTATUS = ?, LoanUPDDATETIME = ?, LoanUPDUSER = ? WHERE LoanBR_CODE = ? AND ClientIDLoan = ? AND LoanSLC_CODE = 12 AND LoanSLT_CODE = ? AND LoanREF_NO = ?",
            status, Timestamp.valueOf(LocalDateTime.now(clock)), posterId, branch, loan.clientId(), loan.typeCode(), loan.refNo());
    }

    /** A reversal's lines: the original's posted lines swapped (as stored on the original); a posted adjustment's lines as posted. */
    private List<Line> storedOrReversed(Row r) {
        long source = r.kind() == Kind.REVERSAL && !r.status().equals("POSTED") ? r.reverses() : r.id();
        boolean swap = source != r.id();
        return jdbc.query("SELECT client_id, type_code, ref_no, event, cts, account_code, amount FROM ecis_loan_adjustment_line WHERE adjustment_id = ? ORDER BY line_no", (rs, i) -> {
            Integer client = integer(rs, 1);
            BigDecimal amount = rs.getBigDecimal(7);
            return new Line(client == null ? null : new Loan(client, rs.getInt(2), rs.getInt(3)), rs.getInt(4), rs.getInt(5), rs.getString(6), swap ? amount.negate() : amount);
        }, source);
    }

    private List<LineOut> out(int branch, List<Line> lines) {
        List<LineOut> out = new ArrayList<>();
        int no = 1;
        for (Line l : lines) {
            String account;
            try {
                account = account(branch, l);
            } catch (ResponseStatusException e) {
                account = null;
            }
            String title = account == null ? null : first(jdbc.queryForList("SELECT COADesc FROM coa WHERE COABR_CODE = ? AND COAID = ?", String.class, branch, account));
            Integer client = l.loan() == null ? null : l.loan().clientId();
            String name = client == null ? null : poster.client(branch, client).name();
            String type = l.loan() == null ? null : first(jdbc.queryForList("SELECT SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = 12 AND SLTypeSLT_CODE = ?",
                String.class, branch, l.loan().typeCode()));
            String part = l.loan() == null ? null : l.event() == 11 ? "Principal (" + LoanAdjustmentRules.statusWords(l.cts()) + ")" : l.event() == 23 ? "Interest" : l.event() == 41 ? "Penalty" : "Event " + l.event();
            out.add(new LineOut(no++, account, title, client, name, l.loan() == null ? null : l.loan().typeCode(), type == null ? null : type.trim(), l.loan() == null ? null : l.loan().refNo(),
                part, l.amount().signum() > 0 ? l.amount() : BigDecimal.ZERO, l.amount().signum() < 0 ? l.amount().negate() : BigDecimal.ZERO));
        }
        return out;
    }

    // ---- rows ---------------------------------------------------------------------------------------------------

    private static final String SUMMARY = """
            SELECT a.id, a.branch_code, a.reference, a.kind, a.client_id, a.type_code, a.ref_no, a.amount, a.reason, a.authority, a.status, a.created_by, a.created_at,
                   a.approved_by, a.posted_by, a.tr_ctlno, a.reverses_id,
                   (SELECT COUNT(*) FROM ecis_loan_adjustment r WHERE r.reverses_id = a.id AND r.status <> 'CANCELLED')
            FROM ecis_loan_adjustment a
            """;

    private Summary summary(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
        int branch = rs.getInt(2), client = rs.getInt(5), type = rs.getInt(6);
        Kind kind = Kind.valueOf(rs.getString(4));
        String name = first(jdbc.queryForList("SELECT COALESCE(NULLIF(AccountName, ''), CONCAT_WS(', ', LName, FName)) FROM client WHERE ClientIDBrCode = ? AND ClientID = ?", String.class, branch, client));
        String loanType = first(jdbc.queryForList("SELECT SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = 12 AND SLTypeSLT_CODE = ?", String.class, branch, type));
        Long ctl = rs.getObject(16) == null ? null : rs.getLong(16);
        return new Summary(rs.getLong(1), branch, rs.getString(3), kind.name(), kind.words, client, name, type, loanType == null ? null : loanType.trim(), rs.getInt(7), rs.getBigDecimal(8),
            rs.getString(9), rs.getString(10), rs.getString(11), rs.getString(12), rs.getTimestamp(13).toLocalDateTime(), rs.getString(14), rs.getString(15),
            ctl == null ? null : String.format("*%07d", ctl), rs.getObject(17) == null ? null : rs.getLong(17), rs.getInt(18) > 0);
    }

    private Row row(long id, boolean lock) {
        requireSetUp();
        List<Row> rows = jdbc.query("""
                SELECT id, branch_code, reference, kind, client_id, type_code, ref_no, from_part, to_part, to_client_id, to_type_code, to_ref_no, to_status, amount, authority,
                       reason, status, created_by, approved_by, reverses_id, from_status
                FROM ecis_loan_adjustment WHERE id = ?""" + (lock ? " FOR UPDATE" : ""), (rs, i) -> {
                Kind kind = Kind.valueOf(rs.getString(4));
                Integer toClient = integer(rs, 10);
                Request q = new Request(kind, new Loan(rs.getInt(5), rs.getInt(6), rs.getInt(7)), Part.of(rs.getString(8)), Part.of(rs.getString(9)),
                    toClient == null ? null : new Loan(toClient, rs.getInt(11), rs.getInt(12)), integer(rs, 13), rs.getBigDecimal(14), rs.getString(15), rs.getString(16));
                return new Row(rs.getLong(1), rs.getInt(2), rs.getString(3), kind, q, rs.getString(17), rs.getString(18), rs.getString(19),
                    rs.getObject(20) == null ? null : rs.getLong(20), integer(rs, 21));
            }, id);
        if (rows.isEmpty()) throw notFound("No such loan adjustment. Reload the list and open it again.");
        return rows.get(0);
    }

    private long insert(int branch, Request r, String user, Long reverses) {
        LocalDateTime now = LocalDateTime.now(clock);
        long id = db.insertReturningId("""
                INSERT INTO ecis_loan_adjustment (branch_code, kind, client_id, type_code, ref_no, from_part, to_part, to_client_id, to_type_code, to_ref_no, to_status, amount,
                  authority, reason, status, created_by, created_at, reverses_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)
                """, "id", branch, r.kind().name(), r.loan().clientId(), r.loan().typeCode(), r.loan().refNo(), r.from() == null ? null : r.from().name(),
            r.to() == null ? null : r.to().name(), r.toLoan() == null ? null : r.toLoan().clientId(), r.toLoan() == null ? null : r.toLoan().typeCode(),
            r.toLoan() == null ? null : r.toLoan().refNo(), r.toStatus(), r.amount() == null ? null : r.amount().setScale(2, java.math.RoundingMode.HALF_UP),
            r.authority() == null || r.authority().isBlank() ? null : r.authority().trim(), r.reason().trim().substring(0, Math.min(r.reason().trim().length(), 500)), user,
            Timestamp.valueOf(now), reverses);
        jdbc.update("UPDATE " + TABLE + " SET reference = ? WHERE id = ?", "LA-" + now.getYear() + "-" + String.format("%04d", id), id);
        return id;
    }

    private static Request request(RequestIn in) {
        Kind kind;
        try {
            kind = in.kind() == null ? null : Kind.valueOf(in.kind().trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            kind = null;
        }
        Loan loan = in.clientId() == null || in.typeCode() == null || in.refNo() == null ? null : new Loan(in.clientId(), in.typeCode(), in.refNo());
        Loan to = in.toClientId() == null || in.toTypeCode() == null || in.toRefNo() == null ? null : new Loan(in.toClientId(), in.toTypeCode(), in.toRefNo());
        return new Request(kind, loan, Part.of(in.fromPart()), Part.of(in.toPart()), to, in.toStatus(), in.amount(), in.authority(), in.reason());
    }

    private void require(Row r, String expected) {
        if (!r.status().equals(expected)) throw conflict("The loan adjustment is " + words(r.status()) + ", not " + words(expected) + ". Nothing was changed; reload it.");
    }

    private void move(Row r, String to, String note) {
        int n = jdbc.update("UPDATE " + TABLE + " SET status = ? WHERE id = ? AND status = ?", to, r.id(), r.status());
        if (n != 1) throw conflict("The loan adjustment changed while you were working. Nothing was changed; reload it.");
    }

    private Person legacyPerson(String username, String role) {
        List<Person> p = jdbc.query("SELECT AccessID, COALESCE(AccessDepartment, 0) FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0 LIMIT 1",
            (rs, i) -> new Person(rs.getInt(1), rs.getInt(2)), username);
        if (p.isEmpty()) throw conflict("The " + role + " (" + username + ") is not an enabled user, so the loan adjustment was not posted; it is still approved.");
        return p.get(0);
    }

    private static String words(String status) {
        return status.toLowerCase().replace('_', ' ');
    }

    private static <T> T first(List<T> values) {
        return values.isEmpty() ? null : values.get(0);
    }

    private static Integer integer(java.sql.ResultSet rs, int column) throws java.sql.SQLException {
        int v = rs.getInt(column);
        return rs.wasNull() ? null : v;
    }

    private void audit(Authentication auth, String action, long id, String prev, String next, String reason) {
        AuditLog.write(jdbc, auth.getName(), action, "loan_adjustment", String.valueOf(id), prev, next, reason);
    }
}

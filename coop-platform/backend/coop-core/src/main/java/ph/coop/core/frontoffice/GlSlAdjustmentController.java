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
import java.util.LinkedHashSet;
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
import ph.coop.core.accounting.ControlAccounts;
import ph.coop.core.accounting.GlSlAdjustmentRules;
import ph.coop.core.accounting.GlSlAdjustmentRules.Category;
import ph.coop.core.accounting.GlSlAdjustmentRules.Figure;
import ph.coop.core.accounting.GlSlAdjustmentRules.Line;
import ph.coop.core.accounting.close.ClosedBooks;
import ph.coop.core.accounting.ledger.Ledger;
import ph.coop.core.accounting.ledger.Money;
import ph.coop.core.accounting.ledger.Voucher;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;

/**
 * GL/SL adjustments (Back Office > GL/SL Adjustment): the controlled exception for a correction that must move a control account by itself, which the
 * General Journal, the Debit/Credit Memo and the Loan Adjustment all refuse (for example a difference between savings in the ledger and the members' savings
 * left by an old posting). Its own fields: why (a category), the authority (the board resolution or approval reference) and a written reason; lines on
 * members' accounts (their ledger account worked out from the account type's link) and on chart accounts, control accounts included.
 * <p>
 * Made by an accountant or administrator, sent for review only with a supporting document, approved by an administrator other than the maker and posted by a
 * third person. When sent for review, approved and posted, the control accounts it touches are reconciled with their members as they are at that moment, and
 * it is refused if it would widen any difference ({@link GlSlAdjustmentRules#reconciliationProblem}); the figures at posting are kept with it. Posted through the
 * {@link Ledger} as a General Journal with member lines. Never edited once posted; another adjustment corrects it.
 */
@RestController
@RequestMapping("/api/glsl-adjustments")
@PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN')")
class GlSlAdjustmentController {

    static final String TABLE = "ecis_glsl_adjustment";
    static final String DOCUMENT_KIND = "GLSL_ADJUSTMENT";

    record LineIn(String kind, Integer clientId, Integer slc, Integer typeCode, Integer refNo, String account, BigDecimal debit, BigDecimal credit, String note) {}

    record RequestIn(int branchCode, String category, String authority, String reason, List<LineIn> lines) {}

    record PreviewIn(RequestIn request, boolean reconcile) {}

    record LineOut(int lineNo, String kind, String account, String accountTitle, boolean control, Integer clientId, String clientName, Integer slc, Integer typeCode,
                   String accountType, Integer refNo, String note, BigDecimal debit, BigDecimal credit) {}

    record FigureOut(String title, BigDecimal before, BigDecimal after, boolean widens) {}

    record Preview(List<LineOut> lines, List<String> problems, List<FigureOut> reconciliation, boolean ready) {}

    record Summary(long id, int branchCode, String reference, String category, String categoryWords, String authority, String reason, BigDecimal total, String status,
                   String createdBy, LocalDateTime createdAt, String approvedBy, String postedBy, String documentNo) {}

    record Detail(Summary summary, List<LineOut> lines, List<String> problems, String reconciliation, String cancelReason) {}

    record AccountOut(int slc, String kind, int typeCode, String type, int refNo, int status, BigDecimal balance) {}

    record MemberAccounts(int clientId, String clientName, List<AccountOut> accounts) {}

    record Reason(String reason) {}

    private record Person(int id, int dept) {}

    private record Row(long id, int branch, String reference, Category category, String authority, String reason, String status, String createdBy, String approvedBy) {}

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Clock clock;
    private final MemberLedgerPoster poster;
    private final Ledger ledger;
    private final ControlAccounts controls;
    private final ph.coop.core.businessday.BusinessDay businessDay;

    GlSlAdjustmentController(JdbcTemplate jdbc, Db db, Clock clock, MemberLedgerPoster poster, Ledger ledger, ControlAccounts controls,
                             ph.coop.core.businessday.BusinessDay businessDay) {
        this.jdbc = jdbc;
        this.db = db;
        this.clock = clock;
        this.poster = poster;
        this.ledger = ledger;
        this.controls = controls;
        this.businessDay = businessDay;
    }

    private void requireSetUp() {
        if (!db.tableExists(TABLE)) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, DatabaseChanges.notSetUp("GL/SL adjustments"));
    }

    private static boolean admin(Authentication auth) {
        return auth.getAuthorities().stream().anyMatch((a) -> a.getAuthority().equals("ROLE_ADMIN"));
    }

    // ---- reading ------------------------------------------------------------------------------------------------

    /** A member's loans, savings, time deposits and share capital, with their balances, to choose a member line's account. */
    @GetMapping("/accounts")
    MemberAccounts accounts(@RequestParam int branchCode, @RequestParam int clientId) {
        var c = poster.client(branchCode, clientId);
        List<AccountOut> out = new ArrayList<>();
        for (Master m : Master.values()) {
            out.addAll(jdbc.query("SELECT s." + m.type + ", t.SLTypeM_DESC, s." + m.ref + ", COALESCE(s." + m.status + ", 0),"
                + " (SELECT COALESCE(SUM(d.AMT), 0) FROM sldtl d WHERE d.SL_BRCODE = s." + m.branch + " AND d.SL_CLIENTID = s." + m.client + " AND d.SLC_CODE = " + m.slc
                + " AND d.SLT_CODE = s." + m.type + " AND d.REF_NO = s." + m.ref + " AND d.SLE_CODE = 11)"
                + " FROM " + m.table + " s LEFT JOIN sltype t ON t.SLTypeBR_CODE = s." + m.branch + " AND t.SLTypeSLC_CODE = " + m.slc + " AND t.SLTypeSLT_CODE = s." + m.type
                + " WHERE s." + m.branch + " = ? AND s." + m.client + " = ? AND s." + m.cls + " = " + m.slc + " ORDER BY s." + m.type + ", s." + m.ref,
                (rs, i) -> new AccountOut(m.slc, m.words, rs.getInt(1), rs.getString(2) == null ? "Type " + rs.getInt(1) : rs.getString(2).trim(), rs.getInt(3), rs.getInt(4),
                    m.slc == 12 ? rs.getBigDecimal(5) : rs.getBigDecimal(5).negate()), branchCode, clientId));
        }
        return new MemberAccounts(clientId, c.name(), out);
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
        if (s.isEmpty()) throw notFound("No such GL/SL adjustment. Reload the list and open it again.");
        Row r = row(id, false);
        List<Line> lines = stored(id);
        List<String> problems = List.of("POSTED", "CANCELLED").contains(r.status()) ? List.of() : problems(r.branch(), r.category(), r.authority(), r.reason(), lines);
        Map<String, Object> extra = jdbc.queryForMap("SELECT reconciliation, cancel_reason FROM " + TABLE + " WHERE id = ?", id);
        return new Detail(s.get(0), out(r.branch(), lines, notes(id)), problems, (String) extra.get("reconciliation"), (String) extra.get("cancel_reason"));
    }

    /** The lines with their ledger accounts, what stops them and, when asked, the reconciliation of the control accounts they touch (it adds up their ledgers). */
    @PostMapping("/preview")
    Preview preview(@RequestBody PreviewIn in) {
        RequestIn r = in.request();
        List<Line> lines = lines(r.lines());
        List<String> problems = problems(r.branchCode(), Category.of(r.category()), r.authority(), r.reason(), lines);
        List<FigureOut> figures = List.of();
        if (in.reconcile() && problems.isEmpty()) {
            List<Figure> f = figures(r.branchCode(), lines);
            figures = f.stream().map((x) -> new FigureOut(x.title(), x.before(), x.after(), x.widens())).toList();
            String p = GlSlAdjustmentRules.reconciliationProblem(f);
            if (p != null) problems = List.of(p);
        }
        return new Preview(out(r.branchCode(), lines, r.lines() == null ? List.of() : r.lines().stream().map(LineIn::note).toList()), problems, figures, problems.isEmpty());
    }

    // ---- the steps ----------------------------------------------------------------------------------------------

    @PostMapping
    @Transactional
    Summary create(@RequestBody RequestIn in, Authentication auth) {
        requireSetUp();
        Category category = Category.of(in.category());
        List<Line> lines = lines(in.lines());
        List<String> problems = problems(in.branchCode(), category, in.authority(), in.reason(), lines);
        if (!problems.isEmpty()) throw bad(String.join(" ", problems) + " Nothing was saved.");
        LocalDateTime now = LocalDateTime.now(clock);
        long id = db.insertReturningId("""
                INSERT INTO ecis_glsl_adjustment (branch_code, category, authority, reason, status, created_by, created_at) VALUES (?, ?, ?, ?, 'DRAFT', ?, ?)
                """, "id", in.branchCode(), category.name(), cut(in.authority().trim(), 120), cut(in.reason().trim(), 500), auth.getName(), Timestamp.valueOf(now));
        jdbc.update("UPDATE " + TABLE + " SET reference = ? WHERE id = ?", "GSA-" + now.getYear() + "-" + String.format("%04d", id), id);
        int no = 1;
        for (int i = 0; i < lines.size(); i++) {
            Line l = lines.get(i);
            String note = in.lines().get(i).note();
            jdbc.update("""
                    INSERT INTO ecis_glsl_adjustment_line (adjustment_id, line_no, kind, client_id, slc_code, type_code, ref_no, account_code, amount, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, id, no++, l.member() ? "MEMBER" : "LEDGER", l.clientId(), l.slc(), l.typeCode(), l.refNo(), l.member() ? null : l.account().trim(),
                l.amount().setScale(2, java.math.RoundingMode.HALF_UP), note == null || note.isBlank() ? null : cut(note.trim(), 120));
        }
        audit(auth, "GLSL_ADJUSTMENT_CREATE", id, null, "DRAFT", category.name() + ", authority " + in.authority().trim() + ": " + in.reason().trim());
        return get(id).summary();
    }

    @PostMapping("/{id}/submit")
    @Transactional
    Summary submit(@PathVariable long id, Authentication auth) {
        Row r = row(id, true);
        require(r, "DRAFT");
        if (!r.createdBy().equalsIgnoreCase(auth.getName()) && !admin(auth)) throw forbidden("Only the person who made the GL/SL adjustment sends it for review. Nothing was changed.");
        Integer docs = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_document WHERE entity_type = ? AND entity_id = ? AND status = 'ACTIVE'", Integer.class, DOCUMENT_KIND, r.reference());
        if (docs == null || docs == 0)
            throw conflict("GL/SL adjustment " + r.reference() + " has no supporting document attached, so it was not sent for review and is still a draft."
                + " Attach the authority and the working papers that show the difference under Supporting documents, then send it again.");
        stillAllowed(r, "sent for review");
        move(r, "FOR_REVIEW");
        audit(auth, "GLSL_ADJUSTMENT_SUBMIT", id, "DRAFT", "FOR_REVIEW", null);
        return get(id).summary();
    }

    @PostMapping("/{id}/approve")
    @Transactional
    Summary approve(@PathVariable long id, Authentication auth) {
        Row r = row(id, true);
        require(r, "FOR_REVIEW");
        if (!admin(auth)) throw forbidden("A GL/SL adjustment is an exception to the control-account rule, so an administrator approves it. Nothing was changed; ask an administrator.");
        String problem = GlSlAdjustmentRules.separation(r.createdBy(), auth.getName(), null);
        if (problem != null) throw forbidden(problem + " Nothing was changed; another administrator approves it.");
        stillAllowed(r, "approved");
        int n = jdbc.update("UPDATE " + TABLE + " SET status = 'APPROVED', approved_by = ?, approved_at = ? WHERE id = ? AND status = 'FOR_REVIEW'", auth.getName(),
            Timestamp.valueOf(LocalDateTime.now(clock)), id);
        if (n != 1) throw conflict("The GL/SL adjustment changed while you were approving it. Nothing was changed; reload it.");
        audit(auth, "GLSL_ADJUSTMENT_APPROVE", id, "FOR_REVIEW", "APPROVED", null);
        return get(id).summary();
    }

    /** Posts an approved adjustment after reconciling again, as the ledgers are now; the figures are kept with it. */
    @PostMapping("/{id}/post")
    @Transactional
    Summary post(@PathVariable long id, Authentication auth) {
        Row r = row(id, true);
        require(r, "APPROVED");
        String problem = GlSlAdjustmentRules.separation(r.createdBy(), r.approvedBy(), auth.getName());
        if (problem != null) throw forbidden(problem + " Nothing was posted; a third person posts it.");
        Person maker = legacyPerson(r.createdBy(), "maker"), approver = legacyPerson(r.approvedBy(), "approver"), posting = legacyPerson(auth.getName(), "person posting");
        List<Line> lines = stored(id);
        List<String> p = problems(r.branch(), r.category(), r.authority(), r.reason(), lines);
        if (!p.isEmpty()) throw conflict(String.join(" ", p) + " Nothing was posted; it is still approved.");
        List<Figure> figures = figures(r.branch(), lines);
        String widens = GlSlAdjustmentRules.reconciliationProblem(figures);
        if (widens != null) throw conflict(widens + " Nothing was posted; it is still approved.");
        List<Voucher.Line> vl = new ArrayList<>();
        for (Line l : lines) {
            if (!l.member()) {
                vl.add(new Voucher.Line(l.account().trim(), maker.dept(), Money.of(l.amount())));
                continue;
            }
            int status = status(r.branch(), l);
            vl.add(new Voucher.Line(account(r.branch(), l, status), maker.dept(), Money.of(l.amount()),
                new Voucher.Member(l.clientId(), l.slc(), l.typeCode(), l.refNo(), 11, status)));
        }
        LocalDate day = businessDay.postingDate(r.branch());
        String explanation = r.reference() + " GL/SL ADJUSTMENT (" + r.authority() + ") - " + r.reason();
        Ledger.Posted posted = ledger.write(new Voucher("glsl-adjustment-" + id, auth.getName(), r.branch(), 1, 1, day, explanation, Voucher.Style.GENERAL_JOURNAL,
            new Voucher.People(maker.id(), approver.id(), posting.id()), vl, null));
        String recon = GlSlAdjustmentRules.describe(figures);
        int n = jdbc.update("UPDATE " + TABLE + " SET status = 'POSTED', posted_by = ?, posted_at = ?, tr_year = ?, tr_ctlno = ?, reconciliation = ? WHERE id = ? AND status = 'APPROVED'",
            auth.getName(), Timestamp.valueOf(LocalDateTime.now(clock)), posted.year(), posted.controlNo(), recon, id);
        if (n != 1) throw conflict("The GL/SL adjustment changed while you were posting it. Nothing was posted; reload it.");
        audit(auth, "GLSL_ADJUSTMENT_POST", id, "APPROVED", "POSTED", "journal " + posted.documentNo() + "; " + recon);
        return get(id).summary();
    }

    @PostMapping("/{id}/cancel")
    @Transactional
    Summary cancel(@PathVariable long id, @RequestBody Reason body, Authentication auth) {
        String why = body == null || body.reason() == null ? "" : body.reason().trim();
        if (why.length() < 3) throw bad("Give the reason for cancelling the GL/SL adjustment. Nothing was changed.");
        Row r = row(id, true);
        if (!List.of("DRAFT", "FOR_REVIEW", "APPROVED").contains(r.status()))
            throw conflict("A GL/SL adjustment that is " + words(r.status()) + " cannot be cancelled" + (r.status().equals("POSTED") ? "; correct it with another adjustment." : ". Nothing was changed."));
        if (!r.createdBy().equalsIgnoreCase(auth.getName()) && !admin(auth)) throw forbidden("Only the person who made the GL/SL adjustment, or an administrator, cancels it. Nothing was changed.");
        jdbc.update("UPDATE " + TABLE + " SET status = 'CANCELLED', cancel_reason = ? WHERE id = ? AND status = ?", cut(why, 200), id, r.status());
        audit(auth, "GLSL_ADJUSTMENT_CANCEL", id, r.status(), "CANCELLED", why);
        return get(id).summary();
    }

    // ---- checking -----------------------------------------------------------------------------------------------

    /** What stops the lines: the request's own rules, then each member account and its ledger account. */
    private List<String> problems(int branch, Category category, String authority, String reason, List<Line> lines) {
        List<String> out = new ArrayList<>(GlSlAdjustmentRules.problems(category, authority, reason, lines, (a) -> controls.isControl(branch, a)));
        if (!out.isEmpty()) return out;
        int no = 0;
        for (Line l : lines) {
            no++;
            try {
                if (l.member()) {
                    poster.client(branch, l.clientId());
                    account(branch, l, status(branch, l));
                } else requirePostable(branch, l.account().trim(), no);
            } catch (ResponseStatusException e) {
                out.add("Line " + no + ": " + e.getReason());
            }
        }
        return out;
    }

    /** Refused at a step when it no longer passes, or would now widen a difference. */
    private void stillAllowed(Row r, String step) {
        List<Line> lines = stored(r.id());
        List<String> p = problems(r.branch(), r.category(), r.authority(), r.reason(), lines);
        if (!p.isEmpty()) throw conflict(String.join(" ", p) + " It was not " + step + "; nothing was changed.");
        String widens = GlSlAdjustmentRules.reconciliationProblem(figures(r.branch(), lines));
        if (widens != null) throw conflict(widens + " It was not " + step + "; nothing was changed.");
    }

    /** Each control account group the LEDGER lines touch: ledger less members (debit positive) now, and after the lines. */
    private List<Figure> figures(int branch, List<Line> lines) {
        List<String> accounts = lines.stream().filter((l) -> !l.member()).map((l) -> l.account().trim()).toList();
        List<ControlAccounts.Scope> scopes = controls.scopes(branch, new LinkedHashSet<>(accounts));
        Map<String, String> groupOf = new java.util.HashMap<>();
        for (ControlAccounts.Scope s : scopes) for (String a : s.accounts()) groupOf.put(a, s.group());
        Map<String, BigDecimal> moves = GlSlAdjustmentRules.ledgerMoves(lines, groupOf);
        List<Figure> out = new ArrayList<>();
        for (ControlAccounts.Scope s : scopes) {
            String in = String.join(", ", s.accounts().stream().map((a) -> "?").toList());
            List<Object> args = new ArrayList<>(List.of(branch, ClosedBooks.PROFIT_LOSS_SUMMARY));
            args.addAll(s.accounts());
            BigDecimal gl = jdbc.queryForObject("SELECT COALESCE(SUM(GLTransDR_AMT), 0) + COALESCE(SUM(GLTransCR_AMT), 0) FROM gltrans WHERE GLTransBR_CODE = ? AND GLTransTR_CODE <> ?"
                + " AND GLTransACCT_CODE IN (" + in + ")", BigDecimal.class, args.toArray());
            StringBuilder types = new StringBuilder();
            List<Object> slArgs = new ArrayList<>(List.of(branch));
            for (int[] t : s.types()) {
                types.append(types.isEmpty() ? "" : " OR ").append("(SLC_CODE = ? AND SLT_CODE = ?)");
                slArgs.add(t[0]);
                slArgs.add(t[1]);
            }
            BigDecimal sl = s.types().isEmpty() ? BigDecimal.ZERO
                : jdbc.queryForObject("SELECT COALESCE(SUM(AMT), 0) FROM sldtl WHERE SL_BRCODE = ? AND SLE_CODE = 11 AND (" + types + ")", BigDecimal.class, slArgs.toArray());
            BigDecimal before = nz(gl).subtract(nz(sl));
            out.add(new Figure(s.group(), s.title(), before, before.add(moves.getOrDefault(s.group(), BigDecimal.ZERO))));
        }
        return out;
    }

    private void requirePostable(int branch, String account, int no) {
        List<Map<String, Object>> a = jdbc.queryForList("SELECT COAacct_tag, COALESCE(COAisdisabled, 0) AS off FROM coa WHERE COABR_CODE = ? AND COAID = ?", branch, account);
        if (a.isEmpty()) throw bad("account " + account + " is not in the chart of accounts. Choose it from the list.");
        if ("S".equals(a.get(0).get("COAacct_tag"))) throw bad("account " + account + " is a summary account and takes no postings. Choose one of its detail accounts.");
        if (((Number) a.get(0).get("off")).intValue() != 0) throw bad("account " + account + " is switched off. Choose another account, or ask an administrator to switch it on.");
    }

    // ---- member accounts ----------------------------------------------------------------------------------------

    /** The master table of each member account class, and the columns read from it. */
    private enum Master {
        LOAN(12, "Loan", "loan", "LoanBR_CODE", "ClientIDLoan", "LoanSLC_CODE", "LoanSLT_CODE", "LoanREF_NO", "LoanSTATUS"),
        SAVINGS(22, "Savings", "sd", "SDBR_CODE", "ClientIDSD", "SDSLC_CODE", "SDSLT_CODE", "SDREF_NO", "SDSTATUS"),
        TIME_DEPOSIT(24, "Time deposit", "td", "TDBR_CODE", "ClientIDTD", "TDSLC_CODE", "TDSLT_CODE", "TDREF_NO", "TDSTATUS"),
        SHARE(31, "Share capital", "sc", "SCBR_CODE", "ClientIDSC", "SCSLC_CODE", "SCSLT_CODE", "SCREF_NO", "SCSTATUS");

        final int slc;
        final String words, table, branch, client, cls, type, ref, status;

        Master(int slc, String words, String table, String branch, String client, String cls, String type, String ref, String status) {
            this.slc = slc;
            this.words = words;
            this.table = table;
            this.branch = branch;
            this.client = client;
            this.cls = cls;
            this.type = type;
            this.ref = ref;
            this.status = status;
        }

        static Master of(int slc) {
            for (Master m : values()) if (m.slc == slc) return m;
            throw new IllegalArgumentException("class " + slc);
        }
    }

    /** The member account's status (it picks the ledger account the principal is linked to). */
    private int status(int branch, Line l) {
        Master m = Master.of(l.slc());
        List<Integer> s = jdbc.queryForList("SELECT COALESCE(" + m.status + ", 0) FROM " + m.table + " WHERE " + m.branch + " = ? AND " + m.client + " = ? AND " + m.cls + " = ? AND "
            + m.type + " = ? AND " + m.ref + " = ?", Integer.class, branch, l.clientId(), m.slc, l.typeCode(), l.refNo());
        if (s.isEmpty()) throw bad("member " + l.clientId() + " has no " + m.words.toLowerCase() + " account " + l.typeCode() + "/" + l.refNo() + ". Choose the account from the member's list.");
        return s.get(0);
    }

    private String account(int branch, Line l, int status) {
        return poster.glAccount(branch, l.slc(), l.typeCode(), 11, status);
    }

    // ---- rows ---------------------------------------------------------------------------------------------------

    private static List<Line> lines(List<LineIn> in) {
        if (in == null) return List.of();
        return in.stream().map((l) -> {
            BigDecimal amount = nz(l.debit()).subtract(nz(l.credit()));
            return new Line("MEMBER".equalsIgnoreCase(l.kind()), l.clientId(), l.slc(), l.typeCode(), l.refNo(), l.account(), amount);
        }).toList();
    }

    private List<Line> stored(long id) {
        return jdbc.query("SELECT kind, client_id, slc_code, type_code, ref_no, account_code, amount FROM ecis_glsl_adjustment_line WHERE adjustment_id = ? ORDER BY line_no",
            (rs, i) -> new Line("MEMBER".equals(rs.getString(1)), integer(rs, 2), integer(rs, 3), integer(rs, 4), integer(rs, 5), rs.getString(6), rs.getBigDecimal(7)), id);
    }

    private List<String> notes(long id) {
        return jdbc.queryForList("SELECT note FROM ecis_glsl_adjustment_line WHERE adjustment_id = ? ORDER BY line_no", String.class, id);
    }

    private List<LineOut> out(int branch, List<Line> lines, List<String> notes) {
        List<LineOut> out = new ArrayList<>();
        int no = 0;
        for (Line l : lines) {
            String account = l.account() == null ? null : l.account().trim();
            String clientName = null, type = null;
            if (l.member() && l.clientId() != null && l.slc() != null && l.typeCode() != null && l.refNo() != null && GlSlAdjustmentRules.MEMBER_CLASSES.contains(l.slc())) {
                try {
                    clientName = poster.client(branch, l.clientId()).name();
                    account = account(branch, l, status(branch, l));
                } catch (ResponseStatusException e) {
                    account = null;
                }
                type = first(jdbc.queryForList("SELECT SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?", String.class, branch, l.slc(), l.typeCode()));
            }
            String title = account == null ? null : first(jdbc.queryForList("SELECT COADesc FROM coa WHERE COABR_CODE = ? AND COAID = ?", String.class, branch, account));
            BigDecimal a = nz(l.amount());
            out.add(new LineOut(no + 1, l.member() ? "MEMBER" : "LEDGER", account, title == null ? null : title.trim(), account != null && controls.isControl(branch, account),
                l.clientId(), clientName, l.slc(), l.typeCode(), type == null ? null : type.trim(), l.refNo(), no < notes.size() ? notes.get(no) : null,
                a.signum() > 0 ? a : BigDecimal.ZERO, a.signum() < 0 ? a.negate() : BigDecimal.ZERO));
            no++;
        }
        return out;
    }

    private static final String SUMMARY = """
            SELECT a.id, a.branch_code, a.reference, a.category, a.authority, a.reason, a.status, a.created_by, a.created_at, a.approved_by, a.posted_by, a.tr_ctlno,
                   (SELECT COALESCE(SUM(l.amount), 0) FROM ecis_glsl_adjustment_line l WHERE l.adjustment_id = a.id AND l.amount > 0)
            FROM ecis_glsl_adjustment a
            """;

    private Summary summary(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
        Category c = Category.of(rs.getString(4));
        Long ctl = rs.getObject(12) == null ? null : rs.getLong(12);
        return new Summary(rs.getLong(1), rs.getInt(2), rs.getString(3), c.name(), c.words, rs.getString(5), rs.getString(6), rs.getBigDecimal(13), rs.getString(7), rs.getString(8),
            rs.getTimestamp(9).toLocalDateTime(), rs.getString(10), rs.getString(11), ctl == null ? null : String.format("*%07d", ctl));
    }

    private Row row(long id, boolean lock) {
        requireSetUp();
        List<Row> rows = jdbc.query("SELECT id, branch_code, reference, category, authority, reason, status, created_by, approved_by FROM ecis_glsl_adjustment WHERE id = ?"
                + (lock ? " FOR UPDATE" : ""),
            (rs, i) -> new Row(rs.getLong(1), rs.getInt(2), rs.getString(3), Category.of(rs.getString(4)), rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8),
                rs.getString(9)), id);
        if (rows.isEmpty()) throw notFound("No such GL/SL adjustment. Reload the list and open it again.");
        return rows.get(0);
    }

    private void require(Row r, String expected) {
        if (!r.status().equals(expected)) throw conflict("The GL/SL adjustment is " + words(r.status()) + ", not " + words(expected) + ". Nothing was changed; reload it.");
    }

    private void move(Row r, String to) {
        int n = jdbc.update("UPDATE " + TABLE + " SET status = ? WHERE id = ? AND status = ?", to, r.id(), r.status());
        if (n != 1) throw conflict("The GL/SL adjustment changed while you were working. Nothing was changed; reload it.");
    }

    private Person legacyPerson(String username, String role) {
        List<Person> p = jdbc.query("SELECT AccessID, COALESCE(AccessDepartment, 0) FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0 ORDER BY AccessID LIMIT 1",
            (rs, i) -> new Person(rs.getInt(1), rs.getInt(2)), username);
        if (p.isEmpty()) throw conflict("The " + role + " (" + username + ") is not an enabled user, so the GL/SL adjustment was not posted; it is still approved.");
        return p.get(0);
    }

    private static String words(String status) {
        return switch (status) {
            case "DRAFT" -> "a draft";
            case "FOR_REVIEW" -> "waiting for approval";
            case "APPROVED" -> "approved";
            case "POSTED" -> "posted";
            case "CANCELLED" -> "cancelled";
            default -> status.toLowerCase();
        };
    }

    private void audit(Authentication auth, String action, long id, String prev, String next, String reason) {
        AuditLog.write(jdbc, auth.getName(), action, "glsl_adjustment", String.valueOf(id), prev, next, reason);
    }

    private static String cut(String s, int max) {
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static String first(List<String> l) {
        return l.isEmpty() || l.get(0) == null ? null : l.get(0);
    }

    private static BigDecimal nz(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }

    private static Integer integer(java.sql.ResultSet rs, int column) throws java.sql.SQLException {
        int v = rs.getInt(column);
        return rs.wasNull() ? null : v;
    }
}

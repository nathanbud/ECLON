package ph.coop.core.loan;


import ph.coop.core.audit.AuditLog;import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.db.Db;
import ph.coop.core.frontoffice.FrontOfficeAccess;

/**
 * Verify and approve a loan application (statuses New 1, Verified 2, Approved 3). Approving creates the release voucher the way the old system
 * does (documentation/loan-posting-map.md, "Approval creates the release voucher"): a Cash Voucher, module 2 type 21, every line tagged 2, encoded by
 * the application's encoder, dated today, its number stored in loanapp.TR_CTLNO. The voucher is then approved and posted on the Disburse screen
 * (LoanReleaseController). Needs AccessCanVerifyLoanApplication / AccessCanApproveLoanApplication. The verifier and the approver must each differ
 * from the encoder, and the approver from the verifier, unless a system administrator has let that person work alone ({@link SingleHandGrants}).
 */
@RestController
@RequestMapping("/api/loan-applications")
public class LoanApplicationWorkflowController {

    private final ph.coop.core.accounting.ledger.Ledger ledger;
    private final LendingChecks lending;
    private final LoanReviews reviews;
    private final LoanSecurities securities;

    private static final int LOAN_CLASS = 12, NEW = 1, VERIFIED = 2, APPROVED = 3, DISAPPROVED = 4, CANCELLED = 5, MODULE = 2, VOUCHER = 21, PENDING = 2;
    static final int FOUND_MAX = 200;

    /**
     * An application as the lists show it. For an approved one, approvedOn is the day it was approved and releaseStatus where its release voucher
     * stands (WAITING FOR APPROVAL, APPROVED, POSTED; null when the voucher is not found), with releasedOn the day it was posted. All three are null
     * before approval.
     */
    public record Item(long id, String documentNo, int clientId, String clientName, int typeCode, String typeName, int refNo, BigDecimal amount, int terms, int status, String statusName,
                String encodedByName, String date, Integer voucherYear, Long voucherControlNo, int branchCode, boolean waitingForDeductions,
                String approvedOn, String releaseStatus, String releasedOn, String approvedByName, String department) {

        Item withRelease(String release, String on) {
            return new Item(id, documentNo, clientId, clientName, typeCode, typeName, refNo, amount, terms, status, statusName, encodedByName, date, voucherYear,
                voucherControlNo, branchCode, waitingForDeductions, approvedOn, release, on, approvedByName, department);
        }
    }


    /** A voucher line; {@code title} is the account's name in the chart (coa.COADesc), null when the line has no account yet. */
    public record Row(String account, String title, String description, BigDecimal amount) {}

    /** One step done on the application or its release voucher, from the audit log: what, who (their name, else the user name), when. */
    public record Step(String step, String by, String at) {}

    /** The audit actions shown as the application's history, with their words. */
    private static final Map<String, String> STEP_WORDS = Map.ofEntries(
        Map.entry("loan.application.create", "Encoded"),
        Map.entry("loan.application.deduction", "Deductions"),
        Map.entry("loan.application.counselling", "Counselling"),
        Map.entry("loan.application.verify", "Verified"),
        Map.entry("loan.application.approve", "Approved"),
        Map.entry("loan.application.disapprove", "Disapproved"),
        Map.entry("loan.application.cancel", "Cancelled"),
        Map.entry("loan.application.lien", "Lien recorded"),
        Map.entry("loan.application.insurance", "Insurance recorded"),
        Map.entry("loan.release.approve", "Release voucher approved"),
        Map.entry("loan.release.post", "Released (posted)"));

    /**
     * {@code boardApproval}: the borrower is tagged a director or officer (DOSRI), so approving takes the board resolution's reference (CDA MC 2024-07
     * Article IV); {@code dosri} is the borrower's tag, if any.
     */
    public record Detail(Item item, List<Row> lines, BigDecimal totalDeductions, BigDecimal netProceeds, List<String> problems, List<CoMakerHolds.Saved> coMakerHolds,
                  boolean boardApproval, String dosri, List<LoanReviews.Review> reviews, boolean reviewsAvailable,
                  List<LoanSecurities.Security> securities, boolean lienNeeded, boolean securitiesAvailable, List<Step> history) {}

    /** What approving may carry: the board resolution approving a director's or officer's loan. */
    public record ApproveIn(String boardResolution) {}

    public record Approved(long applicationId, int year, long voucherControlNo, String voucherDocumentNo) {}

    /** canAdd is "1 · Profiling", canDeduct "2 · Deduction". */
    private record Staff(int id, int branch, boolean canAdd, boolean canVerify, boolean canApprove, boolean canDeduct) {
        boolean anyStep() { return canAdd || canDeduct || canVerify || canApprove; }
    }

    public record Reason(String reason) {}

    private record VLine(String account, Integer slc, Integer slt, Integer ref, Integer event, Integer cts, BigDecimal amount, String description) {}

    private record Prepared(Item item, int encoder, int dept, int loanStatus, int netRef, List<VLine> lines, BigDecimal deductions, BigDecimal net, List<String> problems) {}

    private final JdbcTemplate jdbc;

    private final ph.coop.core.businessday.BusinessDay businessDay;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final Db db;
    private final SingleHandGrants single;
    private final LoanBook book;
    private final CoMakerHolds holds;
    private final LoanSteps steps;
    private final FrontOfficeAccess frontOffice;

    private final ph.coop.core.accounting.ProductRoles roles;
    private final ph.coop.core.feature.Features features;

    /** Savings, the class a loan's net proceeds may go to instead of vouchers payable; an account receives them only while active. */
    private static final int SAVINGS_CLASS = 22, SAVINGS_ACTIVE = 15;

    LoanApplicationWorkflowController(JdbcTemplate jdbc, PlatformTransactionManager txm, Clock clock, Db db, SingleHandGrants single, LoanBook book, CoMakerHolds holds, LoanSteps steps,
                                      FrontOfficeAccess frontOffice, ph.coop.core.businessday.BusinessDay businessDay, ph.coop.core.accounting.ProductRoles roles,
                                      ph.coop.core.feature.Features features, ph.coop.core.accounting.ledger.Ledger ledger, LendingChecks lending, LoanReviews reviews, LoanSecurities securities) {
        this.securities = securities;
        this.ledger = ledger;
        this.lending = lending;
        this.reviews = reviews;
        this.roles = roles;
        this.features = features;

        this.businessDay = businessDay;
        this.steps = steps;
        this.frontOffice = frontOffice;
        this.book = book;
        this.holds = holds;
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txm);
        this.clock = clock;
        this.db = db;
        this.single = single;
    }

    private static final String ITEM_SQL = """
            SELECT a.ID, a.DOC_NO, a.CLIENTID, CONCAT_WS(' ', k.LName, k.FName), a.SLT_CODE, t.SLTypeM_DESC, a.REF_NO, l.LoanPAMT, l.LoanTERMS, a.STATUSID, a.TR_DATE,
                   (SELECT CONCAT_WS(' ', e.AccessFName, e.AccessLName) FROM access e WHERE e.AccessBR_CODE = a.BR_CODE AND e.AccessID = a.ENCDBY),
                   a.TR_CTLNO, a.APPRV_DATE, a.BR_CODE, %s,
                   (SELECT CONCAT_WS(' ', e.AccessFName, e.AccessLName) FROM access e WHERE e.AccessBR_CODE = a.BR_CODE AND e.AccessID = a.APPRVBY),
                   (SELECT d.DeptDesc FROM dept d WHERE d.DeptID = a.DEPT)
            FROM loanapp a
            JOIN loan l ON l.LoanBR_CODE = a.BR_CODE AND l.LoanSLC_CODE = a.SLC_CODE AND l.LoanSLT_CODE = a.SLT_CODE AND l.LoanREF_NO = a.REF_NO
            LEFT JOIN client k ON k.ClientIDBrCode = a.BR_CODE AND k.ClientID = a.CLIENTID
            LEFT JOIN sltype t ON t.SLTypeBR_CODE = a.BR_CODE AND t.SLTypeSLC_CODE = a.SLC_CODE AND t.SLTypeSLT_CODE = a.SLT_CODE
            """;

    /** The item query, with "waiting for deductions" from the step table where this database has it. */
    private String itemSql() {
        return ITEM_SQL.formatted(steps.waitingSql("a"));
    }

    private static Item item(java.sql.ResultSet rs) throws java.sql.SQLException {
        int st = rs.getInt(10);
        // The release voucher's number is set when the application is approved; it was dated that day, which gives its year.
        Number ctl = st == APPROVED ? (Number) rs.getObject(13) : null;
        return new Item(rs.getLong(1), rs.getString(2), rs.getInt(3), rs.getString(4), rs.getInt(5), rs.getString(6), rs.getInt(7), rs.getBigDecimal(8), rs.getInt(9), st,
            st == NEW ? "New" : st == VERIFIED ? "Verified" : st == APPROVED ? "Approved" : st == DISAPPROVED ? "Disapproved" : st == CANCELLED ? "Cancelled" : "Status " + st, rs.getString(12), String.valueOf(rs.getDate(11)),
            ctl == null ? null : rs.getDate(14).toLocalDate().getYear(), ctl == null ? null : ctl.longValue(), rs.getInt(15), rs.getInt(16) > 0,
            st == APPROVED && rs.getDate(14) != null ? rs.getDate(14).toLocalDate().toString() : null, null, null, rs.getString(17), rs.getString(18));
    }

    /**
     * Adds where the release stands to an approved application: read from its release voucher (the lines' update tag and approver, as the Disburse
     * screen reads them) and, once posted, the day from the loan's own release row in the member ledger (class 12, event 11, written by that voucher).
     * Read only; both reads use the tables' primary keys.
     */
    private Item release(Item it) {
        if (it.status() != APPROVED || it.voucherYear() == null || it.voucherControlNo() == null) return it;
        List<Object[]> v = jdbc.query("""
                SELECT COUNT(*), MIN(DTUPD_TAG), MAX(DTAPPRVBY) FROM transdt
                WHERE DTTR_BRCODE = ? AND DTTR_YEAR = ? AND DTTR_MODULE = ? AND DTTR_CODE = ? AND DTTR_CTLNO = ?
                """, (rs, i) -> new Object[] {rs.getInt(1), rs.getInt(2), rs.getObject(3)}, it.branchCode(), it.voucherYear(), MODULE, VOUCHER, it.voucherControlNo());
        if (v.isEmpty() || (int) v.get(0)[0] == 0) return it;
        if ((int) v.get(0)[1] == PENDING) return it.withRelease(v.get(0)[2] == null ? "WAITING FOR APPROVAL" : "APPROVED", null);
        List<java.sql.Date> on = jdbc.queryForList("""
                SELECT MIN(TR_DATE) FROM sldtl
                WHERE SL_BRCODE = ? AND SL_CLIENTID = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = 11 AND TR_CODE = ? AND TR_CTLNO = ?
                """, java.sql.Date.class, it.branchCode(), it.clientId(), LOAN_CLASS, it.typeCode(), it.refNo(), VOUCHER, it.voucherControlNo());
        return it.withRelease("POSTED", on.isEmpty() || on.get(0) == null ? null : on.get(0).toLocalDate().toString());
    }

    /** Applications waiting to be verified or approved. */
    /**
     * What the signed-in person may do with loan applications (the old system's flags in access), so the form can say so before anything is typed.
     * canRelease is 5 · Loan Release: New on the Cash Voucher (type 21), which approving and posting the release voucher checks.
     */
    public record Permissions(boolean canAdd, boolean canVerify, boolean canApprove, boolean canDeduct, boolean canRelease) {}

    @GetMapping("/permissions")
    public Permissions permissions(Authentication auth) {
        Staff s = staff(auth.getName());
        return new Permissions(s.canAdd(), s.canVerify(), s.canApprove(), s.canDeduct(), frontOffice.mayCreate(auth, VOUCHER));
    }

    @GetMapping("/pending")
    List<Item> pending(Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.anyStep()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not work on loan applications.");
        List<Item> out = new ArrayList<>(jdbc.query(itemSql() + " WHERE a.BR_CODE = ? AND a.STATUSID IN (?, ?) ORDER BY a.ID DESC LIMIT 200", (rs, i) -> item(rs), s.branch(), NEW, VERIFIED));
        // then the approved ones on their way to release: waiting in Front Office, or released in the last days the policy says
        LocalDate today = LocalDate.now(clock);
        LocalDate releasedSince = today.minusDays(ph.coop.core.config.Policies.numberNow(ph.coop.core.config.Policies.LOAN_RELEASED_SHOWN_DAYS));
        for (Item it : jdbc.query(itemSql() + " WHERE a.BR_CODE = ? AND a.STATUSID = ? AND a.APPRV_DATE >= ? ORDER BY a.ID DESC LIMIT 200",
                (rs, i) -> item(rs), s.branch(), APPROVED, java.sql.Date.valueOf(today.minusDays(ph.coop.core.config.Policies.numberNow(ph.coop.core.config.Policies.LOAN_RELEASE_WAIT_DAYS))))) {
            Item r = release(it);
            boolean released = "POSTED".equals(r.releaseStatus());
            if (!released || (r.releasedOn() != null && !LocalDate.parse(r.releasedOn()).isBefore(releasedSince))) out.add(r);
        }
        return out;
    }

    /** What Find returns: at most {@link #FOUND_MAX} applications, newest first; more is true when there were others. */
    public record Found(List<Item> items, boolean more) {}

    /**
     * Find loan applications (Loan Module, Ctrl+F), of the person's own branch, by any of: status (new, verified, approved = waiting for release,
     * released, disapproved, cancelled), a Control No. or Doc No. (part of the document number, or the release voucher's control number), the member's
     * name (every word typed found in the last, first or middle name, any case) and the
     * application's date, from and to. Every filter may be left out; read only.
     */
    @GetMapping("/search")
    public Found search(@org.springframework.web.bind.annotation.RequestParam(required = false) String status,
                        @org.springframework.web.bind.annotation.RequestParam(required = false) String number,
                        @org.springframework.web.bind.annotation.RequestParam(required = false) String name,
                        @org.springframework.web.bind.annotation.RequestParam(required = false) String from,
                        @org.springframework.web.bind.annotation.RequestParam(required = false) String to, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.anyStep()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not work on loan applications, so you cannot look them up. An administrator can give the steps in Settings > Users.");
        String st = status == null ? "" : status.trim().toLowerCase(java.util.Locale.ROOT);
        Integer code = switch (st) {
            case "" -> null;
            case "new" -> NEW;
            case "verified" -> VERIFIED;
            case "approved", "released" -> APPROVED;
            case "disapproved" -> DISAPPROVED;
            case "cancelled" -> CANCELLED;
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown status \"" + status + "\". Choose one from the list; nothing was searched.");
        };
        LocalDate fromDay = dateOf(from, "From"), toDay = dateOf(to, "To");
        if (fromDay != null && toDay != null && fromDay.isAfter(toDay))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The From date is after the To date. Swap them, then search again; nothing was searched.");
        StringBuilder where = new StringBuilder(" WHERE a.BR_CODE = ?");
        List<Object> args = new ArrayList<>(List.of(s.branch()));
        if (code != null) { where.append(" AND a.STATUSID = ?"); args.add(code); }
        String n = number == null ? "" : number.trim();
        if (n.length() > 30) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The Control No. or Doc No. is at most 30 characters, so nothing was searched. Shorten it, then search again.");
        if (!n.isEmpty()) {
            where.append(" AND (a.DOC_NO LIKE ?");
            args.add("%" + n.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
            if (n.matches("\\d{1,15}")) { where.append(" OR a.TR_CTLNO = ?"); args.add(Long.parseLong(n)); }
            where.append(")");
        }
        String nm = name == null ? "" : name.trim();
        if (nm.length() > 80) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The member's name is at most 80 characters, so nothing was searched. Shorten it, then search again.");
        for (String w : nm.split("[\\s,]+")) {
            if (w.isEmpty()) continue;
            String like = "%" + w.toLowerCase(java.util.Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            where.append(" AND (LOWER(k.LName) LIKE ? OR LOWER(k.FName) LIKE ? OR LOWER(k.MName) LIKE ?)");
            args.add(like); args.add(like); args.add(like);
        }
        if (fromDay != null) { where.append(" AND a.TR_DATE >= ?"); args.add(java.sql.Date.valueOf(fromDay)); }
        if (toDay != null) { where.append(" AND a.TR_DATE < ?"); args.add(java.sql.Date.valueOf(toDay.plusDays(1))); }
        // approved and released differ only in the release voucher, read per row; read past the cap so the filter still fills it
        boolean split = "approved".equals(st) || "released".equals(st);
        List<Item> rows = jdbc.query(itemSql() + where + " ORDER BY a.ID DESC LIMIT " + (split ? FOUND_MAX * 3 : FOUND_MAX + 1), (rs, i) -> item(rs), args.toArray());
        List<Item> out = new ArrayList<>();
        for (Item it : rows) {
            Item r = release(it);
            if (split && "released".equals(st) != "POSTED".equals(r.releaseStatus())) continue;
            out.add(r);
        }
        boolean more = out.size() > FOUND_MAX;
        return new Found(more ? out.subList(0, FOUND_MAX) : out, more);
    }

    /** One line of a voucher in the general ledger: the account, its title in the chart, and the amount on its side. */
    public record GlLine(String account, String title, BigDecimal debit, BigDecimal credit) {}

    /** One voucher that touched the loan: when, which transaction, its explanation, whether it is posted, and its general-ledger lines. */
    public record GlTransaction(String date, int code, String codeName, long controlNo, String documentNo, String explanation, boolean posted, List<GlLine> lines) {}

    /** The GL transactions of an application's loan, oldest first; more is true when there were more than {@link #FOUND_MAX}. */
    public record GlTransactions(List<GlTransaction> transactions, boolean more) {}

    /**
     * The general-ledger side of an application's loan (Loan applications found window): every voucher that wrote the loan's member ledger (sldtl: the
     * release, payments, adjustments), each with all of its lines (transdt), and, while an approved application's release voucher waits in Front Office,
     * that voucher too, marked not posted. Read only; whoever may work on loan applications may look.
     */
    @GetMapping("/{id}/gl-transactions")
    public GlTransactions glTransactions(@PathVariable long id, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.anyStep()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not work on loan applications, so you cannot see their GL transactions. An administrator can give the steps in Settings > Users.");
        List<Item> found = jdbc.query(itemSql() + " WHERE a.BR_CODE = ? AND a.ID = ?", (rs, i) -> item(rs), s.branch(), id);
        if (found.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such loan application. It may have been cancelled; search again to reload the list.");
        Item it = found.get(0);
        record Key(LocalDate date, int code, long ctl) {}
        List<Key> keys = new ArrayList<>(jdbc.query("""
                SELECT TR_DATE, TR_CODE, TR_CTLNO FROM sldtl WHERE SL_BRCODE = ? AND SL_CLIENTID = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ?
                GROUP BY TR_DATE, TR_CODE, TR_CTLNO ORDER BY TR_DATE, TR_CODE, TR_CTLNO LIMIT ?""",
            (rs, i) -> new Key(rs.getDate(1).toLocalDate(), rs.getInt(2), rs.getLong(3)), it.branchCode(), it.clientId(), LOAN_CLASS, it.typeCode(), it.refNo(), FOUND_MAX + 1));
        boolean more = keys.size() > FOUND_MAX;
        if (more) keys = keys.subList(0, FOUND_MAX);
        List<GlTransaction> out = new ArrayList<>();
        java.util.Map<String, String> titles = new java.util.HashMap<>();
        boolean releasePosted = false;
        for (Key k : keys) {
            GlTransaction t = voucher(it.branchCode(), k.date().getYear(), k.code(), k.ctl(), true, titles);
            if (t == null) continue;
            out.add(t);
            if (k.code() == VOUCHER && it.voucherControlNo() != null && k.ctl() == it.voucherControlNo()) releasePosted = true;
        }
        // an approved application's release voucher, still waiting in Front Office: shown first, not posted
        if (!releasePosted && it.status() == APPROVED && it.voucherYear() != null && it.voucherControlNo() != null) {
            GlTransaction t = voucher(it.branchCode(), it.voucherYear(), VOUCHER, it.voucherControlNo(), false, titles);
            if (t != null) out.add(0, t);
        }
        return new GlTransactions(out, more);
    }

    /** A voucher's header and its lines, or null when it is not there; the module comes from the header, so a code and number shared by modules are not mixed. */
    private GlTransaction voucher(int branch, int year, int code, long ctl, boolean posted, java.util.Map<String, String> titles) {
        List<Map<String, Object>> head = jdbc.queryForList("""
                SELECT s.TR_MODULE, s.TR_DATE, s.TR_DOCNO, COALESCE(s.EXPLANATION, '') AS EXPLANATION, COALESCE(NULLIF(tt.TransTypeDesc2, ''), tt.TransTypeDesc) AS NAME
                FROM transsum s LEFT JOIN transtype tt ON tt.TransTypeID = s.TR_CODE
                WHERE s.TR_BRCODE = ? AND s.TR_YEAR = ? AND s.TR_CODE = ? AND s.TR_CTLNO = ? ORDER BY s.TR_MODULE""", branch, year, code, ctl);
        if (head.isEmpty()) return null;
        Map<String, Object> h = head.get(0);
        List<GlLine> lines = jdbc.query("""
                SELECT DTACCT_CODE, DTAMT FROM transdt WHERE DTTR_BRCODE = ? AND DTTR_YEAR = ? AND DTTR_MODULE = ? AND DTTR_CODE = ? AND DTTR_CTLNO = ? ORDER BY DTSEQ_NO""",
            (rs, i) -> {
                String acct = rs.getString(1) == null ? "" : rs.getString(1).trim();
                BigDecimal amt = rs.getBigDecimal(2) == null ? BigDecimal.ZERO : rs.getBigDecimal(2);
                String title = titles.computeIfAbsent(acct, (a) -> jdbc.queryForList("SELECT COADesc FROM coa WHERE COABR_CODE = ? AND COAID = ?", String.class, branch, a)
                    .stream().filter(java.util.Objects::nonNull).map(String::trim).findFirst().orElse(""));
                return new GlLine(acct, title, amt.signum() > 0 ? amt : null, amt.signum() < 0 ? amt.negate() : null);
            }, branch, year, ((Number) h.get("TR_MODULE")).intValue(), code, ctl);
        Object date = h.get("TR_DATE");
        return new GlTransaction(date == null ? "" : String.valueOf(date).substring(0, Math.min(10, String.valueOf(date).length())), code, h.get("NAME") == null ? "" : String.valueOf(h.get("NAME")).trim(),
            ctl, h.get("TR_DOCNO") == null ? "" : String.valueOf(h.get("TR_DOCNO")).trim(), String.valueOf(h.get("EXPLANATION")).trim(), posted, lines);
    }

    private static LocalDate dateOf(String text, String what) {
        if (text == null || text.isBlank()) return null;
        try {
            return LocalDate.parse(text.trim());
        } catch (java.time.format.DateTimeParseException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The " + what + " date must look like 2026-12-18; nothing was searched.");
        }
    }

    @GetMapping("/{id}")
    public Detail detail(@PathVariable long id, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.anyStep()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not work on loan applications.");
        Prepared p = prepare(s.branch(), id, false);
        List<String> problems = new ArrayList<>(p.problems());
        LendingChecks.Approval a = lendingChecks(s.branch(), p);
        if (a != null) problems.addAll(a.problems());
        return new Detail(release(p.item()), rows(p), p.deductions(), p.net(), problems, holds.forApplication(s.branch(), id),
            a != null && a.boardApproval(), a == null ? null : a.dosri(), reviews.all(s.branch(), id), reviews.available(),
            securities.all(s.branch(), id), securities.lienNeeded(s.branch(), id), securities.available(), history(p.item()));
    }

    /**
     * Who did what, oldest first: the audit rows of the application and of its release voucher. An application saved before its encoding was
     * audited starts with the encoder and date kept on loanapp. Read only.
     */
    private List<Step> history(Item it) {
        String voucher = it.voucherYear() == null || it.voucherControlNo() == null ? "-"
            : it.branchCode() + "/" + it.voucherYear() + "/" + MODULE + "/" + VOUCHER + "/" + it.voucherControlNo();
        List<Step> out = new ArrayList<>(jdbc.query("""
                SELECT g.action, g.username,
                       (SELECT CONCAT_WS(' ', e.AccessFName, e.AccessLName) FROM access e WHERE e.AccessBR_CODE = ? AND e.AccessUserName = g.username),
                       g.at
                FROM ecis_audit_log g
                WHERE (g.entity = 'loanapp' AND g.entity_id = ?) OR (g.entity = 'transsum' AND g.entity_id = ?)
                ORDER BY g.at, g.id
                """, (rs, i) -> {
                    String words = STEP_WORDS.get(rs.getString(1));
                    String name = rs.getString(3);
                    java.sql.Timestamp at = rs.getTimestamp(4);
                    return words == null ? null : new Step(words, name == null || name.isBlank() ? rs.getString(2) : name,
                        at == null ? null : at.toLocalDateTime().withNano(0).toString().replace('T', ' '));
                }, it.branchCode(), it.branchCode() + "/" + it.id(), voucher));
        out.removeIf(java.util.Objects::isNull);
        if (out.stream().noneMatch((x) -> x.step().equals("Encoded"))) out.add(0, new Step("Encoded", it.encodedByName(), it.date()));
        return out;
    }

    /**
     * Records the mortgage's inscription or the loan's insurance (CDA MC 2024-07), by someone who may verify or approve, until the loan is released.
     * Audited as loan.application.lien or loan.application.insurance.
     */
    @PostMapping("/{id}/securities")
    public LoanSecurities.Security recordSecurity(@PathVariable long id, @org.springframework.web.bind.annotation.RequestBody LoanSecurities.SecurityIn in, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.canVerify() && !s.canApprove()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only someone who may verify or approve loan applications records the mortgage inscription and insurance, "
                + "so nothing was saved. Ask an administrator to give you the step (Settings > Users > a person > Loans).");
        }
        return tx.execute((st) -> {
            Prepared p = prepare(s.branch(), id, true);
            Item it = release(p.item());
            boolean open = it.status() == NEW || it.status() == VERIFIED || it.status() == APPROVED;
            if (!open || "POSTED".equals(it.releaseStatus())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This loan is already released, disapproved or cancelled, so nothing was saved. Records are made before release.");
            }
            return securities.record(s.branch(), id, it.amount(), in, auth.getName());
        });
    }

    /** The credit investigation and counselling recorded on the application, newest first. */
    @GetMapping("/{id}/reviews")
    List<LoanReviews.Review> reviews(@PathVariable long id, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.anyStep()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not work on loan applications, so nothing is shown. "
            + "Ask an administrator to give you a loan step (Settings > Users > a person > Loans).");
        prepare(s.branch(), id, false);
        return reviews.all(s.branch(), id);
    }

    /**
     * Records the credit investigation or the borrower's counselling (CDA MC 2024-07), by someone who may verify or approve, while the application is
     * still to be approved. Audited as loan.application.credit_investigation or loan.application.counselling.
     */
    @PostMapping("/{id}/reviews")
    public LoanReviews.Review recordReview(@PathVariable long id, @org.springframework.web.bind.annotation.RequestBody LoanReviews.ReviewIn in, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.canVerify() && !s.canApprove()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only someone who may verify or approve loan applications records the credit investigation and counselling, "
                + "so nothing was saved. Ask an administrator to give you the step (Settings > Users > a person > Loans).");
        }
        return tx.execute((st) -> {
            Prepared p = prepare(s.branch(), id, true);
            if (p.item().status() != NEW && p.item().status() != VERIFIED) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This application is no longer waiting for approval, so nothing was saved. Records are made before approval.");
            }
            return reviews.record(s.branch(), id, p.item().amount(), in, auth.getName());
        });
    }

    /** The CDA limits checked before approval, for an application still to be approved whose deductions are saved; null otherwise. */
    private LendingChecks.Approval lendingChecks(int branch, Prepared p) {
        Item it = p.item();
        if ((it.status() != NEW && it.status() != VERIFIED) || it.waitingForDeductions()) return null;
        LendingChecks.Approval a = lending.beforeApproval(branch, it.id(), it.clientId(), it.amount());
        List<String> problems = new ArrayList<>(reviews.missing(branch, it.id()));
        problems.addAll(a.problems());
        return new LendingChecks.Approval(problems, a.boardApproval(), a.dosri());
    }

    @PostMapping("/{id}/verify")
    public Item verify(@PathVariable long id, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.canVerify()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not verify loan applications.");
        return tx.execute((st) -> {
            Prepared p = prepare(s.branch(), id, true);
            if (p.item().status() != NEW) throw new ResponseStatusException(HttpStatus.CONFLICT, "Only a new application can be verified.");
            if (p.item().waitingForDeductions()) throw new ResponseStatusException(HttpStatus.CONFLICT, "This application is waiting for its deductions. Someone who may do the Deduction step fills them in first.");
            if (p.encoder() == s.id() && !single.has(auth.getName(), SingleHandGrants.LOAN_VERIFY)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You encoded this application, so someone else must verify it.");
            jdbc.update("UPDATE loanapp SET STATUSID = ? WHERE BR_CODE = ? AND ID = ? AND STATUSID = ?", VERIFIED, s.branch(), id, NEW);
            audit(auth, "loan.application.verify", s.branch(), id, "verified");
            return jdbc.query(itemSql() + " WHERE a.BR_CODE = ? AND a.ID = ?", (rs, i) -> item(rs), s.branch(), id).get(0);
        });
    }

    public Approved approve(long id, Authentication auth) {
        return approve(id, null, auth);
    }

    @PostMapping("/{id}/approve")
    public Approved approve(@PathVariable long id, @org.springframework.web.bind.annotation.RequestBody(required = false) ApproveIn in, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.canApprove()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not approve loan applications.");
        return tx.execute((st) -> {
            Prepared p = prepare(s.branch(), id, true);
            if (p.item().status() != NEW && p.item().status() != VERIFIED) throw new ResponseStatusException(HttpStatus.CONFLICT, "Only a new or verified application can be approved.");
            if (p.item().waitingForDeductions()) throw new ResponseStatusException(HttpStatus.CONFLICT, "This application is waiting for its deductions. Someone who may do the Deduction step fills them in first.");
            if (!p.problems().isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, String.join(" ", p.problems()));
            LendingChecks.Approval limits = lendingChecks(s.branch(), p);
            if (limits != null && !limits.problems().isEmpty()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, String.join(" ", limits.problems()) + " The application was not approved.");
            }
            String resolution = in == null || in.boardResolution() == null ? "" : in.boardResolution().trim();
            if (limits != null && limits.boardApproval() && resolution.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "The borrower is tagged " + limits.dosri() + ", and a director's or officer's loan is approved by the board "
                    + "(CDA MC 2024-07). Type the board resolution's number and date, then approve. The application was not approved.");
            }
            if (resolution.length() > 200) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The board resolution's reference is up to 200 characters. Shorten it, then approve.");
            if (!single.has(auth.getName(), SingleHandGrants.LOAN_APPROVE)) {
                if (p.encoder() == s.id()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You encoded this application, so someone else must approve it.");
                List<String> verifiers = jdbc.queryForList("SELECT username FROM ecis_audit_log WHERE action = 'loan.application.verify' AND entity_id = ? ORDER BY at DESC LIMIT 1", String.class, s.branch() + "/" + id);
                if (!verifiers.isEmpty() && verifiers.get(0).equalsIgnoreCase(auth.getName())) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You verified this application, so someone else must approve it.");
            }
            String explanation = "per Approved " + p.item().typeName() + " of " + upperName(s.branch(), p.item().clientId());
            // the posting engine writes the release voucher, waiting for approval, in the old loan approval's form
            List<ph.coop.core.accounting.ledger.WaitingVoucher.Line> lines = p.lines().stream().map((l) -> new ph.coop.core.accounting.ledger.WaitingVoucher.Line(l.account(), p.dept(),
                l.slc(), l.slt(), l.ref(), l.event(), l.cts(), ph.coop.core.accounting.ledger.Money.of(l.amount()))).toList();
            var written = ledger.encodeWaiting(new ph.coop.core.accounting.ledger.WaitingVoucher("loan-application-" + s.branch() + "-" + id, auth.getName(), s.branch(), VOUCHER,
                p.item().clientId(), explanation, p.encoder(), lines, ph.coop.core.accounting.ledger.WaitingVoucher.Form.LOAN_RELEASE));
            LocalDate day = written.date();
            int year = written.year();
            long ctl = written.controlNo();
            String docNo = written.documentNo();
            jdbc.update("UPDATE loanapp SET STATUSID = ?, APPRV_DATE = ?, APPRVBY = ?, TR_CTLNO = ? WHERE BR_CODE = ? AND ID = ? AND STATUSID IN (?, ?)",
                APPROVED, day.toString(), s.id(), ctl, s.branch(), id, NEW, VERIFIED);
            audit(auth, "loan.application.approve", s.branch(), id, "voucher " + year + "/" + ctl + " amount " + p.item().amount().toPlainString()
                + (resolution.isEmpty() ? "" : "; board resolution " + resolution));
            return new Approved(id, year, ctl, docNo);
        });
    }

    /**
     * Cancels an application that is not released (status 5, with the date and the person in APPRV_DATE / APPRVBY, as the old system does; the loan
     * row, schedule and any voucher number stay). A voucher that was already posted blocks it. Anyone who may add, verify or approve applications may cancel;
     * the reason goes to the audit log. An unposted voucher is left in place but can no longer be posted (LoanReleaseController).
     */
    @PostMapping("/{id}/cancel")
    public Item cancel(@PathVariable long id, @org.springframework.web.bind.annotation.RequestBody Reason in, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.canAdd() && !s.canVerify() && !s.canApprove()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not cancel loan applications.");
        if (in == null || in.reason() == null || in.reason().isBlank()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give the reason for cancelling.");
        return tx.execute((st) -> {
            Prepared p = prepare(s.branch(), id, true);
            int status = p.item().status();
            if (status != NEW && status != VERIFIED && status != APPROVED) throw new ResponseStatusException(HttpStatus.CONFLICT, "This application can no longer be cancelled.");
            if (status == APPROVED) {
                List<Map<String, Object>> v = jdbc.queryForList("SELECT TR_CTLNO, APPRV_DATE FROM loanapp WHERE BR_CODE = ? AND ID = ?", s.branch(), id);
                Object ctl = v.get(0).get("TR_CTLNO");
                if (ctl != null) {
                    int year = ((java.sql.Date) v.get(0).get("APPRV_DATE")).toLocalDate().getYear();
                    Integer posted = jdbc.queryForObject("SELECT COUNT(*) FROM transdt WHERE DTTR_BRCODE = ? AND DTTR_YEAR = ? AND DTTR_MODULE = ? AND DTTR_CODE = ? AND DTTR_CTLNO = ? AND DTUPD_TAG <> ?",
                        Integer.class, s.branch(), year, MODULE, VOUCHER, ((Number) ctl).longValue(), PENDING);
                    if (posted != null && posted > 0) throw new ResponseStatusException(HttpStatus.CONFLICT, "The release voucher is already posted, so the application cannot be cancelled.");
                }
            }
            jdbc.update("UPDATE loanapp SET STATUSID = 5, APPRV_DATE = ?, APPRVBY = ? WHERE BR_CODE = ? AND ID = ? AND STATUSID = ?", businessDay.today(s.branch()).toString(), s.id(), s.branch(), id, status);
            audit(auth, "loan.application.cancel", s.branch(), id, in.reason().trim());
            return jdbc.query(itemSql() + " WHERE a.BR_CODE = ? AND a.ID = ?", (rs, i) -> item(rs), s.branch(), id).get(0);
        });
    }

    /**
     * Disapproves an application that is new or verified (status 4, with the date and the person in APPRV_DATE / APPRVBY, as the two real ones from 2023 and 2024
     * show; no voucher is made). Needs the right to approve; the person who encoded it cannot disapprove it (unless allowed to do every step alone). The reason
     * goes to the audit log. An approved application is cancelled, not disapproved.
     */
    @PostMapping("/{id}/disapprove")
    public Item disapprove(@PathVariable long id, @org.springframework.web.bind.annotation.RequestBody Reason in, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.canApprove()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not disapprove loan applications.");
        if (in == null || in.reason() == null || in.reason().isBlank()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give the reason for disapproving.");
        return tx.execute((st) -> {
            Prepared p = prepare(s.branch(), id, true);
            int status = p.item().status();
            if (status != NEW && status != VERIFIED) throw new ResponseStatusException(HttpStatus.CONFLICT, "Only a new or verified application can be disapproved.");
            if (p.encoder() == s.id() && !single.has(auth.getName(), SingleHandGrants.LOAN_APPROVE)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You encoded this application, so someone else must disapprove it.");
            jdbc.update("UPDATE loanapp SET STATUSID = 4, APPRV_DATE = ?, APPRVBY = ? WHERE BR_CODE = ? AND ID = ? AND STATUSID = ?", businessDay.today(s.branch()).toString(), s.id(), s.branch(), id, status);
            audit(auth, "loan.application.disapprove", s.branch(), id, in.reason().trim());
            return jdbc.query(itemSql() + " WHERE a.BR_CODE = ? AND a.ID = ?", (rs, i) -> item(rs), s.branch(), id).get(0);
        });
    }

    // ---- building the voucher -----------------------------------------------------------------------------------

    private List<Row> rows(Prepared p) {
        List<Row> out = new ArrayList<>();
        Map<String, String> titles = new java.util.HashMap<>();
        for (VLine l : p.lines()) {
            String title = l.account() == null ? null : titles.computeIfAbsent(l.account(), (acct) -> jdbc.queryForList(
                "SELECT COADesc FROM coa WHERE COABR_CODE = ? AND COAID = ?", String.class, p.item().branchCode(), acct).stream().findFirst().orElse(null));
            out.add(new Row(l.account(), title, l.description(), l.amount()));
        }
        return out;
    }

    private Prepared prepare(int branch, long id, boolean lock) {
        // locked on its own: PostgreSQL does not lock through the outer joins of ITEM_SQL
        if (lock) jdbc.queryForList("SELECT ID FROM loanapp WHERE BR_CODE = ? AND ID = ? FOR UPDATE", Long.class, branch, id);
        List<Item> found = jdbc.query(itemSql() + " WHERE a.BR_CODE = ? AND a.ID = ?", (rs, i) -> item(rs), branch, id);
        if (found.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such loan application.");
        Item it = found.get(0);
        Map<String, Object> a = jdbc.queryForMap("SELECT ENCDBY, COALESCE(DEPT, 1) DEPT, NPREF_NO, NPSLT_CODE, NPSLC_CODE FROM loanapp WHERE BR_CODE = ? AND ID = ?", branch, id);
        int status = jdbc.queryForObject("SELECT COALESCE(LoanSTATUS, 11) FROM loan WHERE LoanBR_CODE = ? AND LoanSLC_CODE = ? AND LoanSLT_CODE = ? AND LoanREF_NO = ?", Integer.class, branch, LOAN_CLASS, it.typeCode(), it.refNo());
        List<String> problems = new ArrayList<>();
        List<Map<String, Object>> ded = jdbc.queryForList("SELECT * FROM loandeduc WHERE BR_CODE = ? AND LOANAPPID = ? ORDER BY SEQNO", branch, id);
        BigDecimal fee = BigDecimal.ZERO;
        List<ReleasePlan.Deduction> others = new ArrayList<>();
        for (Map<String, Object> d : ded) {
            BigDecimal amt = (BigDecimal) d.get("AMT");
            Integer slc = d.get("SLC_CODE") == null ? null : ((Number) d.get("SLC_CODE")).intValue();
            Integer sle = d.get("SLE_CODE") == null ? null : ((Number) d.get("SLE_CODE")).intValue();
            if (slc != null && slc == LOAN_CLASS && sle != null && sle == 31) { fee = fee.add(amt); continue; }
            String gl = (String) d.get("ACCT_CODE");
            if (slc == null) others.add(new ReleasePlan.Deduction((String) d.get("DEDUCDESC"), 0, 0, 0, 0, gl, amt));
            else others.add(new ReleasePlan.Deduction((String) d.get("DEDUCDESC"), slc, num(d.get("SLT_CODE")), num(d.get("REF_NO")), sle == null ? 0 : sle, null, amt));
        }
        ReleasePlan.Plan plan = ReleasePlan.build(it.amount(), fee, others);
        problems.addAll(plan.problems());
        List<VLine> lines = new ArrayList<>();
        int netRef = ((Number) a.get("NPREF_NO")).intValue();
        if (plan.ok()) {
            int k = 0;
            lines.add(vline(branch, problems, LOAN_CLASS, it.typeCode(), it.refNo(), 11, status, plan.lines().get(k++).amount(), "Loan released"));
            if (fee.signum() > 0) lines.add(vline(branch, problems, LOAN_CLASS, it.typeCode(), it.refNo(), 31, 99, plan.lines().get(k++).amount(), "Filing fee/Service fee"));
            for (ReleasePlan.Deduction d : others) {
                ReleasePlan.Line pl = plan.lines().get(k++);
                if (d.glAccount() != null) lines.add(new VLine(d.glAccount(), null, null, null, null, null, pl.amount(), d.description()));
                else if (d.slc() == LOAN_CLASS && d.event() == 11) lines.add(payoffLine(branch, problems, it, d, pl.amount()));
                else lines.add(vline(branch, problems, d.slc(), d.slt(), d.refNo(), d.event(), d.slc() == LOAN_CLASS ? 99 : 15, pl.amount(), d.description()));
            }
            BigDecimal net = plan.lines().get(k).amount();
            if (a.get("NPSLC_CODE") != null && ((Number) a.get("NPSLC_CODE")).intValue() == SAVINGS_CLASS) {
                // straight into the member's savings account chosen on the application: no cash is handed over
                int slt = ((Number) a.get("NPSLT_CODE")).intValue();
                Integer st = savingsStatus(branch, it.clientId(), slt, netRef);
                if (st == null || st != SAVINGS_ACTIVE)
                    problems.add("The savings account " + slt + "/" + netRef + " the net proceeds go to is " + (st == null ? "not the member's" : "not active")
                        + ". Choose another account, or vouchers payable, under Net proceeds go to.");
                lines.add(vline(branch, problems, SAVINGS_CLASS, slt, netRef, 11, st == null ? SAVINGS_ACTIVE : st, net, "Net proceeds to savings"));
            } else {
                // the net proceeds go to the vouchers-payable type the application recorded when it was encoded
                int netType = a.get("NPSLT_CODE") != null ? ((Number) a.get("NPSLT_CODE")).intValue() : roles.vouchersPayable(branch, "the release (the loan's net proceeds)");
                lines.add(vline(branch, problems, 29, netType, netRef, 11, 15, net, "Net proceeds"));
            }
        }
        return new Prepared(it, ((Number) a.get("ENCDBY")).intValue(), ((Number) a.get("DEPT")).intValue(), status, netRef, lines, plan.totalDeductions(), plan.netProceeds(), problems);
    }

    /** Pays principal of an earlier loan of the member: the line carries that loan's own status as its number, and it must still owe at least that much. */
    private VLine payoffLine(int branch, List<String> problems, Item it, ReleasePlan.Deduction d, BigDecimal amount) {
        var terms = book.terms(branch, it.clientId(), d.slt(), d.refNo());
        if (terms.isEmpty()) {
            problems.add(d.description() + ": loan " + d.slt() + "/" + d.refNo() + " was not found.");
            return new VLine(null, d.slc(), d.slt(), d.refNo(), d.event(), 11, amount, d.description());
        }
        if (terms.get().outstanding().compareTo(d.amount()) < 0) problems.add(d.description() + ": the loan now owes only " + terms.get().outstanding().toPlainString() + " principal.");
        return vline(branch, problems, d.slc(), d.slt(), d.refNo(), d.event(), terms.get().status(), amount, d.description());
    }

    /** One member-ledger voucher line; its general ledger account comes from glcontrol (class, type, event, number). */
    private VLine vline(int branch, List<String> problems, int slc, int slt, int ref, int event, int cts, BigDecimal amount, String description) {
        List<String> gl = jdbc.queryForList("SELECT GLControlACCT_CODE FROM glcontrol WHERE GLControlBR_CODE = ? AND GLControlSLC_CODE = ? AND GLControlSLT_CODE = ? AND GLControlSLE_CODE = ? AND GLControlCTS_NUM = ? LIMIT 1",
            String.class, branch, slc, slt, event, cts);
        if (gl.isEmpty()) {
            problems.add(description + ": no general ledger account is set for " + slc + "/" + slt + " event " + event + " number " + cts + ".");
            return new VLine(null, slc, slt, ref, event, cts, amount, description);
        }
        return new VLine(gl.get(0), slc, slt, ref, event, cts, amount, description);
    }

    private static int num(Object o) {
        return o == null ? 0 : ((Number) o).intValue();
    }

    private String upperName(int branch, int clientId) {
        List<String> n = jdbc.queryForList("SELECT CONCAT_WS(' ', CONCAT(LName, ','), FName, SName, MName) FROM client WHERE ClientIDBrCode = ? AND ClientID = ?", String.class, branch, clientId);
        return n.isEmpty() || n.get(0) == null ? "" : n.get(0).toUpperCase();
    }

    /** The branch of a person who may work on loan applications (any step); refused otherwise. For the documents printed from an application. */
    int workBranch(String username) {
        Staff s = staff(username);
        if (!s.anyStep()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not work on loan applications, so nothing was printed. "
            + "Ask an administrator to give you a loan step (Settings > Users > a person > Loans).");
        return s.branch();
    }

    private Staff staff(String username) {
        List<Staff> r = jdbc.query("SELECT AccessID, AccessBR_CODE, COALESCE(AccessCanAddLoanApplication, 0), COALESCE(AccessCanVerifyLoanApplication, 0), COALESCE(AccessCanApproveLoanApplication, 0), "
                + steps.deductionFlagSql("") + " FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0 LIMIT 1",
            (rs, i) -> new Staff(rs.getInt(1), rs.getInt(2), rs.getInt(3) == 1, rs.getInt(4) == 1, rs.getInt(5) == 1, rs.getInt(6) == 1), username);
        if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You are signed in with an account that is not in the cooperative's staff list, so this cannot be done with it. Sign in with your own staff account, or ask an administrator to add you in Settings > Users.");
        return r.get(0);
    }

    // ---- where the net proceeds go -------------------------------------------------------------------------------

    /** A place the net proceeds can go: the member's vouchers payable (savingsType null) or one of their active savings accounts. */
    public record Destination(String key, String label, Integer savingsType, Integer savingsRef) {}

    /** Where they go now ({@code current}, a key of {@code options}), the places offered, and whether it can still change (before approval). */
    public record NetProceedsTo(String current, List<Destination> options, boolean changeable) {}

    /** The destination chosen: a savings account, or both null for vouchers payable. */
    public record NetProceedsIn(Integer savingsType, Integer savingsRef) {}

    private static final String VP_KEY = "vp";

    private Integer savingsStatus(int branch, int clientId, int slt, int ref) {
        return jdbc.queryForList("SELECT SDSTATUS FROM sd WHERE SDBR_CODE = ? AND SDSLC_CODE = ? AND SDSLT_CODE = ? AND SDREF_NO = ? AND ClientIDSD = ?",
            Integer.class, branch, SAVINGS_CLASS, slt, ref, clientId).stream().findFirst().orElse(null);
    }

    /** The member's active savings accounts, as Net proceeds go to offers them. */
    private List<Destination> savingsOf(int branch, int clientId) {
        if (!features.on("savings")) return List.of();
        return jdbc.query("""
                SELECT d.SDSLT_CODE, d.SDREF_NO, t.SLTypeM_DESC FROM sd d
                LEFT JOIN sltype t ON t.SLTypeBR_CODE = d.SDBR_CODE AND t.SLTypeSLC_CODE = d.SDSLC_CODE AND t.SLTypeSLT_CODE = d.SDSLT_CODE
                WHERE d.SDBR_CODE = ? AND d.SDSLC_CODE = ? AND d.ClientIDSD = ? AND d.SDSTATUS = ? ORDER BY d.SDSLT_CODE, d.SDREF_NO
                """, (rs, i) -> new Destination("sd:" + rs.getInt(1) + "/" + rs.getInt(2),
                "Savings · " + (rs.getString(3) == null ? "type " + rs.getInt(1) : rs.getString(3).trim()) + " · account " + rs.getInt(2), rs.getInt(1), rs.getInt(2)),
            branch, SAVINGS_CLASS, clientId, SAVINGS_ACTIVE);
    }

    /** Where this application's net proceeds go, and the places they could go instead. */
    @GetMapping("/{id}/net-proceeds")
    public NetProceedsTo netProceeds(@PathVariable long id, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.anyStep()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not work on loan applications.");
        return netProceedsOf(s.branch(), id);
    }

    private NetProceedsTo netProceedsOf(int branch, long id) {
        List<Map<String, Object>> found = jdbc.queryForList("SELECT CLIENTID, STATUSID, NPSLC_CODE, NPSLT_CODE, NPREF_NO FROM loanapp WHERE BR_CODE = ? AND ID = ?", branch, id);
        if (found.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such loan application. It may have been cancelled; reload the list of applications.");
        Map<String, Object> a = found.get(0);
        List<Destination> options = new ArrayList<>();
        options.add(new Destination(VP_KEY, "Vouchers payable · paid out at the window", null, null));
        options.addAll(savingsOf(branch, ((Number) a.get("CLIENTID")).intValue()));
        boolean toSavings = a.get("NPSLC_CODE") != null && ((Number) a.get("NPSLC_CODE")).intValue() == SAVINGS_CLASS;
        String current = toSavings ? "sd:" + ((Number) a.get("NPSLT_CODE")).intValue() + "/" + ((Number) a.get("NPREF_NO")).intValue() : VP_KEY;
        // an account chosen earlier that is no longer active is still shown, so the choice can be seen and changed
        if (toSavings && options.stream().noneMatch((o) -> o.key().equals(current)))
            options.add(new Destination(current, "Savings · account " + ((Number) a.get("NPREF_NO")).intValue() + " (no longer active)", ((Number) a.get("NPSLT_CODE")).intValue(), ((Number) a.get("NPREF_NO")).intValue()));
        int status = ((Number) a.get("STATUSID")).intValue();
        return new NetProceedsTo(current, options, status == NEW || status == VERIFIED);
    }

    /**
     * Sends the net proceeds to vouchers payable or to one of the member's active savings accounts. Only before approval: approving builds the release voucher
     * from it. Anyone who may work on applications; audited loan.application.net-proceeds with the place before and after.
     */
    @PutMapping("/{id}/net-proceeds")
    public NetProceedsTo setNetProceeds(@PathVariable long id, @RequestBody NetProceedsIn in, Authentication auth) {
        Staff s = staff(auth.getName());
        if (!s.anyStep()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may not work on loan applications.");
        return tx.execute((st) -> {
            jdbc.queryForList("SELECT ID FROM loanapp WHERE BR_CODE = ? AND ID = ? FOR UPDATE", Long.class, s.branch(), id);
            NetProceedsTo now = netProceedsOf(s.branch(), id);
            if (!now.changeable())
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This application is already approved, so its release voucher is made and where the net proceeds go can no longer change. Nothing was changed.");
            int client = jdbc.queryForObject("SELECT CLIENTID FROM loanapp WHERE BR_CODE = ? AND ID = ?", Integer.class, s.branch(), id);
            boolean toSavings = in != null && in.savingsType() != null && in.savingsRef() != null;
            int slc, slt, ref;
            String label;
            if (toSavings) {
                if (!features.on("savings")) throw new ResponseStatusException(HttpStatus.CONFLICT, "Savings are switched off for this cooperative, so the net proceeds cannot go to a savings account. Choose vouchers payable; nothing was changed.");
                Integer state = savingsStatus(s.branch(), client, in.savingsType(), in.savingsRef());
                if (state == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Savings account " + in.savingsType() + "/" + in.savingsRef() + " is not this member's. Choose one of the member's own accounts from the list; nothing was changed.");
                if (state != SAVINGS_ACTIVE) throw new ResponseStatusException(HttpStatus.CONFLICT, "Savings account " + in.savingsType() + "/" + in.savingsRef() + " is not active, so it cannot receive the net proceeds. Choose an active account or vouchers payable; nothing was changed.");
                slc = SAVINGS_CLASS; slt = in.savingsType(); ref = in.savingsRef();
                label = "savings " + slt + "/" + ref;
            } else {
                slc = 29;
                slt = roles.vouchersPayable(s.branch(), "sending the net proceeds to vouchers payable");
                List<Integer> vp = jdbc.queryForList("SELECT OSLREF_NO FROM osl WHERE OSLBR_CODE = ? AND ClientIDOSL = ? AND OSLSLC_CODE = 29 AND OSLSLT_CODE = ? ORDER BY OSLREF_NO LIMIT 1", Integer.class, s.branch(), client, slt);
                if (vp.isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "The member has no vouchers payable account of the type chosen in Product roles. Encode a new application to open it, or choose a savings account; nothing was changed.");
                ref = vp.get(0);
                label = "vouchers payable " + slt + "/" + ref;
            }
            String was = now.options().stream().filter((o) -> o.key().equals(now.current())).map(Destination::label).findFirst().orElse(now.current());
            jdbc.update("UPDATE loanapp SET NPSLC_CODE = ?, NPSLT_CODE = ?, NPREF_NO = ? WHERE BR_CODE = ? AND ID = ?", slc, slt, ref, s.branch(), id);
            AuditLog.write(jdbc, auth.getName(), "loan.application.net-proceeds", "loanapp", s.branch() + "/" + id, was, label, null);
            return netProceedsOf(s.branch(), id);
        });
    }

    private void audit(Authentication auth, String action, int branch, long id, String detail) {
        AuditLog.write(jdbc, auth.getName(), action, "loanapp", branch + "/" + id, null, detail, null);
    }
}

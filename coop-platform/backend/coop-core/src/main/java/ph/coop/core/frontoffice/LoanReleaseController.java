package ph.coop.core.frontoffice;


import ph.coop.core.audit.AuditLog;import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.frontoffice.FrontOfficeAccess.Perms;
import ph.coop.core.frontoffice.MemberLedgerPoster.Person;
import ph.coop.core.loan.SingleHandGrants;

/**
 * Approves and posts a loan release voucher the old system already encoded (also a share withdrawal or a time deposit payout or renewal voucher, which have a debit on class 31 or 24) (Cash Voucher, module 2 type 21, every line tagged 2; see
 * documentation/loan-posting-map.md). Approving sets DTAPPRVBY. Posting sets DTPOSTBY, moves the lines to tag 1 and writes the
 * member ledger rows (sldtl, slsum) and the general ledger lines, dated today. Encoder, approver and poster must be three different people;
 * each needs "new" rights on transaction type 21. The vouchers, and the loan row and schedule behind them, are never created or edited here.
 */
@RestController
@RequestMapping("/api/front-office/loan-releases")
class LoanReleaseController {

    private static final int MODULE = 2, CODE = 21, PENDING = 2, POSTED = 1;

    private final ph.coop.core.accounting.ledger.Ledger ledger;

    record Voucher(int branchCode, int year, long controlNo, String documentNo, String date, int clientId, String explanation,
                   BigDecimal loanAmount, int encodedBy, Integer approvedBy, String status, String encodedByName, String approvedByName, String clientName) {}

    /** A voucher line; {@code title} is the account's name in the chart (coa.COADesc). */
    record Line(int seq, String account, Integer slc, Integer slt, Integer refNo, Integer event, Integer cts, BigDecimal amount, int dept, String title) {}

    /** notYours: why the person asking may not take the voucher's next step (they encoded or approved it, or approved its application), or null. */
    record Detail(Voucher voucher, List<Line> lines, List<String> problems, String notYours) {
        Detail(Voucher voucher, List<Line> lines, List<String> problems) {
            this(voucher, lines, problems, null);
        }
    }

    private final FrontOfficeAccess access;
    private final LoanReleaseVoucherPrint voucherPrint;

    private final ph.coop.core.businessday.BusinessDay businessDay;
    private final MemberLedgerPoster poster;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final SingleHandGrants single;
    private final ph.coop.core.loan.CoMakerHolds coMakerHolds;
    private final ph.coop.core.loan.LoanSecurities securities;

    LoanReleaseController(FrontOfficeAccess access, MemberLedgerPoster poster, JdbcTemplate jdbc, PlatformTransactionManager txm, Clock clock, SingleHandGrants single, ph.coop.core.loan.CoMakerHolds coMakerHolds, ph.coop.core.businessday.BusinessDay businessDay,
                          ph.coop.core.accounting.ledger.Ledger ledger, ph.coop.core.loan.LoanSecurities securities, LoanReleaseVoucherPrint voucherPrint) {
        this.voucherPrint = voucherPrint;
        this.ledger = ledger;
        this.securities = securities;

        this.businessDay = businessDay;
        this.single = single;
        this.coMakerHolds = coMakerHolds;
        this.access = access;
        this.poster = poster;
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txm);
        this.clock = clock;
    }

    /** Release vouchers waiting to be approved or posted (this year and last). */
    @GetMapping("/pending")
    List<Voucher> pending(Authentication auth) {
        Perms perms = access.of(auth);
        // New (who approves and posts it, and whose Inbox shows it) sees the list too, as the general voucher list does
        if (!perms.canNew(CODE)) access.requireFind(perms, CODE);
        int year = LocalDate.now(clock).getYear();
        return jdbc.query(VOUCHER_SQL + """
                 WHERE s.TR_BRCODE = ? AND s.TR_YEAR >= ? AND s.TR_MODULE = ? AND s.TR_CODE = ?
                   AND EXISTS (SELECT 1 FROM transdt d WHERE d.DTTR_BRCODE = s.TR_BRCODE AND d.DTTR_YEAR = s.TR_YEAR AND d.DTTR_MODULE = s.TR_MODULE
                               AND d.DTTR_CODE = s.TR_CODE AND d.DTTR_CTLNO = s.TR_CTLNO AND d.DTUPD_TAG = ?)
                   AND NOT (1 = 1
                """ + GeneralVoucherController.NOT_A_RELEASE + """
                   ) ORDER BY s.TR_YEAR DESC, s.TR_CTLNO DESC LIMIT 200
                """, (rs, i) -> voucher(rs), perms.branch(), year - 1, MODULE, CODE, PENDING).stream().map((v) -> named(v)).toList();
    }

    @GetMapping("/{year}/{controlNo}")
    Detail detail(@PathVariable int year, @PathVariable long controlNo, Authentication auth) {
        Perms perms = access.of(auth);
        // New (who approves and posts it, and whose Inbox shows it) sees the list too, as the general voucher list does
        if (!perms.canNew(CODE)) access.requireFind(perms, CODE);
        Detail d = load(perms.branch(), year, controlNo, false);
        if (!perms.canNew(CODE)) return d;
        Person p = poster.person(auth.getName());
        return new Detail(d.voucher(), d.lines(), d.problems(), notYours(d.voucher(), p, auth.getName()));
    }

    /**
     * The release voucher as the printed Cash Voucher (CashVoucherPdf), for signing: whoever may look it up may print it, at any stage (a voucher not yet
     * posted says so on the paper). Each print goes to the export log and the audit log, since it holds a member's loan.
     */
    @GetMapping("/{year}/{controlNo}/pdf")
    org.springframework.http.ResponseEntity<byte[]> pdf(@PathVariable int year, @PathVariable long controlNo, Authentication auth) {
        Perms perms = access.of(auth);
        if (!perms.canNew(CODE)) access.requireFind(perms, CODE);
        Detail d = load(perms.branch(), year, controlNo, false);
        java.time.LocalDateTime now = java.time.LocalDateTime.now(clock);
        byte[] pdf = CashVoucherPdf.pdf(voucherPrint.sheet(d, auth.getName()), auth.getName(), now);
        Voucher v = d.voucher();
        jdbc.update("INSERT INTO ecis_data_export (at, username, export_type, subject, row_count, purpose) VALUES (?, ?, 'REPORT', ?, ?, ?)",
            java.sql.Timestamp.valueOf(now), auth.getName(), "release voucher " + v.documentNo() + " of member " + v.branchCode() + "-" + v.clientId(), d.lines().size(), "Cash voucher (pdf)");
        AuditLog.write(jdbc, auth.getName(), "loan.release.voucher.print", "transsum", v.branchCode() + "/" + year + "/" + MODULE + "/" + CODE + "/" + controlNo, null,
            "voucher " + v.documentNo() + ", " + v.status().toLowerCase(java.util.Locale.ENGLISH), "Cash voucher printed");
        return org.springframework.http.ResponseEntity.ok().contentType(org.springframework.http.MediaType.APPLICATION_PDF)
            .header("Content-Disposition", "inline; filename=\"cash-voucher-" + v.branchCode() + "-" + year + "-" + controlNo + ".pdf\"").body(pdf);
    }

    @PostMapping("/{year}/{controlNo}/approve")
    Detail approve(@PathVariable int year, @PathVariable long controlNo, Authentication auth) {
        Perms perms = access.of(auth);
        access.requireNew(perms, CODE);
        Person p = poster.person(auth.getName());
        return tx.execute((st) -> {
            Detail d = load(p.branch(), year, controlNo, true);
            Voucher v = d.voucher();
            if (v.approvedBy() != null) throw new ResponseStatusException(HttpStatus.CONFLICT, "This voucher was already approved, so there is nothing to approve. Reload the list to see where it stands; it can now be posted.");
            if (!d.problems().isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, String.join(" ", d.problems()));
            String notYours = notYours(v, p, auth.getName());
            if (notYours != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, notYours);
            ledger.approveWaiting(p.branch(), year, CODE, controlNo, p.id(), auth.getName());
            audit(auth, "loan.release.approve", p, year, controlNo, "approved by " + p.id());
            return load(p.branch(), year, controlNo, false);
        });
    }

    @PostMapping("/{year}/{controlNo}/post")
    Detail post(@PathVariable int year, @PathVariable long controlNo, Authentication auth) {
        Perms perms = access.of(auth);
        access.requireNew(perms, CODE);
        Person p = poster.person(auth.getName());
        return tx.execute((st) -> {
            Detail d = load(p.branch(), year, controlNo, true);
            Voucher v = d.voucher();
            if (!d.problems().isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, String.join(" ", d.problems()));
            if (v.approvedBy() == null) throw new ResponseStatusException(HttpStatus.CONFLICT, "This voucher cannot be posted yet because nobody has approved it. Another person with the right to approve vouchers must approve it first.");
            String notYours = notYours(v, p, auth.getName());
            if (notYours != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, notYours);
            // the posting engine moves the lines to posted and writes the members' ledger rows and the general ledger
            LocalDate day = ledger.postWaiting(p.branch(), year, CODE, controlNo, v.documentNo(), v.clientId(), p.id(), null, 0, auth.getName());
            int held = coMakerHolds.placeForVoucher(p.branch(), year, controlNo, p.id(), day);
            audit(auth, "loan.release.post", p, year, controlNo, "client " + v.clientId() + " loan " + v.loanAmount().toPlainString() + " doc " + v.documentNo() + (held > 0 ? " co-maker holds " + held : ""));
            return load(p.branch(), year, controlNo, false);
        });
    }

    /**
     * Why this person may not take the voucher's next step, or null: the encoder and whoever approved the loan application do not approve it, and the
     * encoder and the approver do not post it; someone allowed to do loans alone may. The one rule for approve, post and the screen's buttons.
     */
    private String notYours(Voucher v, Person p, String username) {
        if (v.approvedBy() == null) {
            if (single.has(username, SingleHandGrants.RELEASE_APPROVE)) return null;
            if (v.encodedBy() == p.id()) return "You encoded this voucher, so someone else must approve it.";
            if (approvedApplication(p.branch(), v.year(), v.controlNo()) == p.id()) return "You approved the loan application, so someone else must approve its release voucher.";
            return null;
        }
        if (single.has(username, SingleHandGrants.RELEASE_POST)) return null;
        if (v.approvedBy() == p.id()) return "You approved this voucher, so a third person must post it.";
        if (v.encodedBy() == p.id()) return "You encoded this voucher, so a third person must post it.";
        return null;
    }

    // ---- loading ------------------------------------------------------------------------------------------------

    private static final String VOUCHER_SQL = """
            SELECT s.TR_BRCODE, s.TR_YEAR, s.TR_CTLNO, s.TR_DOCNO, s.TR_DATE, s.TR_CLIENTID, COALESCE(s.EXPLANATION, ''),
              (SELECT COALESCE(MAX(d.DTAMT), 0) FROM transdt d WHERE d.DTTR_BRCODE = s.TR_BRCODE AND d.DTTR_YEAR = s.TR_YEAR AND d.DTTR_MODULE = s.TR_MODULE
                 AND d.DTTR_CODE = s.TR_CODE AND d.DTTR_CTLNO = s.TR_CTLNO AND d.DTSLC_CODE IN (12, 24, 31) AND d.DTSLE_CODE = 11),
              (SELECT COALESCE(MAX(d.DTENCDBY), 0) FROM transdt d WHERE d.DTTR_BRCODE = s.TR_BRCODE AND d.DTTR_YEAR = s.TR_YEAR AND d.DTTR_MODULE = s.TR_MODULE
                 AND d.DTTR_CODE = s.TR_CODE AND d.DTTR_CTLNO = s.TR_CTLNO),
              (SELECT MAX(d.DTAPPRVBY) FROM transdt d WHERE d.DTTR_BRCODE = s.TR_BRCODE AND d.DTTR_YEAR = s.TR_YEAR AND d.DTTR_MODULE = s.TR_MODULE
                 AND d.DTTR_CODE = s.TR_CODE AND d.DTTR_CTLNO = s.TR_CTLNO),
              (SELECT MIN(d.DTUPD_TAG) FROM transdt d WHERE d.DTTR_BRCODE = s.TR_BRCODE AND d.DTTR_YEAR = s.TR_YEAR AND d.DTTR_MODULE = s.TR_MODULE
                 AND d.DTTR_CODE = s.TR_CODE AND d.DTTR_CTLNO = s.TR_CTLNO)
            FROM transsum s
            """;

    private static Voucher voucher(java.sql.ResultSet rs) throws java.sql.SQLException {
        int enc = rs.getInt(9);
        int apr = rs.getInt(10);
        boolean aprNull = rs.wasNull();
        int tag = rs.getInt(11);
        return new Voucher(rs.getInt(1), rs.getInt(2), rs.getLong(3), rs.getString(4), rs.getString(5), rs.getInt(6), rs.getString(7), rs.getBigDecimal(8),
            enc, aprNull ? null : apr, tag == POSTED ? "POSTED" : aprNull ? "WAITING FOR APPROVAL" : "APPROVED", null, null, null);
    }

    /** Loads a voucher and checks it is a loan release in the state the old system leaves it in; lock holds its lines for the update. */
    private Detail load(int branch, int year, long ctl, boolean lock) {
        List<Voucher> found = jdbc.query(VOUCHER_SQL + " WHERE s.TR_BRCODE = ? AND s.TR_YEAR = ? AND s.TR_MODULE = ? AND s.TR_CODE = ? AND s.TR_CTLNO = ?",
            (rs, i) -> voucher(rs), branch, year, MODULE, CODE, ctl);
        if (found.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "That voucher was not found. It may have been cancelled or the number mistyped: reload the list and open it from there.");
        List<Line> lines = jdbc.query("""
                SELECT DTSEQ_NO, DTACCT_CODE, DTSLC_CODE, DTSLT_CODE, DTREF_NO, DTSLE_CODE, DTCTS_NUM, DTAMT, COALESCE(DTDEPT, 0)
                FROM transdt WHERE DTTR_BRCODE = ? AND DTTR_YEAR = ? AND DTTR_MODULE = ? AND DTTR_CODE = ? AND DTTR_CTLNO = ? ORDER BY DTSEQ_NO
                """ + (lock ? " FOR UPDATE" : ""), (rs, i) -> new Line(rs.getInt(1), rs.getString(2), (Integer) rs.getObject(3), (Integer) rs.getObject(4), (Integer) rs.getObject(5),
                    (Integer) rs.getObject(6), (Integer) rs.getObject(7), rs.getBigDecimal(8), rs.getInt(9), null), branch, year, MODULE, CODE, ctl);
        // the account titles, read apart so the lines' lock above stays on transdt alone
        java.util.Map<String, String> titles = new java.util.HashMap<>();
        lines = lines.stream().map((l) -> l.account() == null ? l : new Line(l.seq(), l.account(), l.slc(), l.slt(), l.refNo(), l.event(), l.cts(), l.amount(), l.dept(),
            titles.computeIfAbsent(l.account(), (acct) -> jdbc.queryForList("SELECT COADesc FROM coa WHERE COABR_CODE = ? AND COAID = ?", String.class, branch, acct)
                .stream().findFirst().orElse(null)))).toList();
        Voucher v = named(found.get(0));
        List<String> problems = new ArrayList<>();
        if ("POSTED".equals(v.status())) {
            problems.add("This voucher is already posted.");
        } else {
            Integer states = jdbc.queryForObject("SELECT COUNT(DISTINCT DTUPD_TAG) FROM transdt WHERE DTTR_BRCODE = ? AND DTTR_YEAR = ? AND DTTR_MODULE = ? AND DTTR_CODE = ? AND DTTR_CTLNO = ?",
                Integer.class, branch, year, MODULE, CODE, ctl);
            Integer pending = jdbc.queryForObject("SELECT COUNT(*) FROM transdt WHERE DTTR_BRCODE = ? AND DTTR_YEAR = ? AND DTTR_MODULE = ? AND DTTR_CODE = ? AND DTTR_CTLNO = ? AND DTUPD_TAG = ?",
                Integer.class, branch, year, MODULE, CODE, ctl, PENDING);
            if (states == null || states != 1 || pending == null || pending != lines.size()) problems.add("The lines of this voucher are not waiting to be posted.");
        }
        if (lines.stream().map(Line::amount).reduce(BigDecimal.ZERO, BigDecimal::add).signum() != 0) problems.add("The voucher does not balance.");
        if (lines.stream().noneMatch((l) -> l.slc() != null && ((l.slc() == 12 || l.slc() == 24 || l.slc() == 31) && l.event() != null && l.event() == 11 || l.slc() == 24 && l.event() != null && l.event() == 71) && l.amount().signum() > 0)) problems.add("This is not a loan release, share withdrawal or time deposit voucher.");
        if (lines.stream().anyMatch((l) -> l.slc() != null && l.slc() > 0 && (l.slt() == null || l.refNo() == null || l.event() == null))) problems.add("A line has an incomplete ledger account.");
        if (v.clientId() <= 0) problems.add("The voucher has no member.");
        Integer cancelled = jdbc.queryForObject("SELECT COUNT(*) FROM loanapp WHERE BR_CODE = ? AND TR_CODE = ? AND TR_CTLNO = ? AND STATUSID = 5 AND APPRV_DATE >= ? AND APPRV_DATE < ?",
            Integer.class, branch, CODE, ctl, LocalDate.of(year, 1, 1), LocalDate.of(year + 1, 1, 1));
        if (cancelled != null && cancelled > 0 && !"POSTED".equals(v.status())) problems.add("The loan application for this voucher was cancelled, so the voucher cannot be approved or posted.");
        // CDA MC 2024-07: the mortgage inscribed and the loan insured before the money goes out
        if (!"POSTED".equals(v.status())) {
            Long app = securities.applicationOfVoucher(branch, year, ctl, CODE);
            if (app != null) problems.addAll(securities.missing(branch, app));
        }
        return new Detail(v, lines, problems);
    }

    /** Adds the names of the encoder, the approver and the client, for display. */
    private Voucher named(Voucher v) {
        String enc = userName(v.branchCode(), v.encodedBy());
        String apr = v.approvedBy() == null ? null : userName(v.branchCode(), v.approvedBy());
        List<String> client = jdbc.queryForList("SELECT CONCAT_WS(' ', LName, FName) FROM client WHERE ClientIDBrCode = ? AND ClientID = ?", String.class, v.branchCode(), v.clientId());
        return new Voucher(v.branchCode(), v.year(), v.controlNo(), v.documentNo(), v.date(), v.clientId(), v.explanation(), v.loanAmount(), v.encodedBy(), v.approvedBy(), v.status(),
            enc, apr, client.isEmpty() ? null : client.get(0));
    }

    private String userName(int branch, int id) {
        List<String> n = jdbc.queryForList("SELECT CONCAT_WS(' ', AccessFName, AccessLName) FROM access WHERE AccessBR_CODE = ? AND AccessID = ?", String.class, branch, id);
        return n.isEmpty() ? "#" + id : n.get(0);
    }

    /** The person who approved the loan application this voucher was made for, or -1 when it has no application (an older or hand-made voucher). */
    private int approvedApplication(int branch, int year, long ctl) {
        List<Integer> r = jdbc.queryForList("SELECT APPRVBY FROM loanapp WHERE BR_CODE = ? AND TR_CODE = ? AND TR_CTLNO = ? AND APPRV_DATE >= ? AND APPRV_DATE < ? AND APPRVBY IS NOT NULL ORDER BY ID DESC LIMIT 1",
            Integer.class, branch, CODE, ctl, LocalDate.of(year, 1, 1), LocalDate.of(year + 1, 1, 1));
        return r.isEmpty() ? -1 : r.get(0);
    }

    private void audit(Authentication auth, String action, Person p, int year, long ctl, String detail) {
        AuditLog.write(jdbc, auth.getName(), action, "transsum", p.branch() + "/" + year + "/" + MODULE + "/" + CODE + "/" + ctl, null, detail, null);
    }
}

package ph.coop.core.loan;

import static ph.coop.core.web.ApiErrors.bad;
import static ph.coop.core.web.ApiErrors.conflict;
import static ph.coop.core.web.ApiErrors.forbidden;
import static ph.coop.core.web.ApiErrors.notFound;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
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
import ph.coop.core.audit.AuditLog;
import ph.coop.core.businessday.BusinessDay;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;

/**
 * Releasing the hold on a co-maker's account once the loan it protects is paid (PostgreSQL V087). Anyone with a loan application step asks, with a
 * reason; another person with the Approval step approves or rejects. A hold is released whole, and only while the loan's principal is zero and was
 * not written off; both are checked when asking and again when approving. Approving writes an opposite {@code hold} row
 * ({@link CoMakerHolds#release}); no money moves. Holds of the old system that did not come from an application here are not listed.
 */
@RestController
@RequestMapping("/api/loan-hold-releases")
class HoldReleaseController {

    static final int MAX = 300;

    /**
     * One co-maker hold. state: HELD (the loan is not paid), WRITTEN_OFF, READY (can be asked), PENDING or RELEASED. rejectedWhy is why the last
     * request was rejected, until it is asked again. mine: the signed-in person asked for it.
     */
    record Row(long id, int clientId, String name, BigDecimal amount, String accountType, int refNo, int borrowerId, String borrower, String loanType, int loanRefNo,
               BigDecimal outstanding, String state, Long requestId, String reason, String requestedBy, String requestedAt, String decidedBy, String decidedAt, String rejectedWhy, boolean mine, boolean writtenOff) {}

    record Page(boolean setUp, boolean canApprove, List<Row> rows, boolean more) {}

    record Reason(String reason) {}

    private record Staff(int branch, boolean anyStep, boolean approve) {}

    private record Request(long id, long comakerId, String status, String by) {}

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Clock clock;
    private final LoanSteps steps;
    private final CoMakerHolds holds;
    private final BusinessDay businessDay;

    HoldReleaseController(JdbcTemplate jdbc, Db db, Clock clock, LoanSteps steps, CoMakerHolds holds, BusinessDay businessDay) {
        this.jdbc = jdbc;
        this.db = db;
        this.clock = clock;
        this.steps = steps;
        this.holds = holds;
        this.businessDay = businessDay;
    }

    private static final String ROWS = """
            SELECT x.*, CASE WHEN x.live = 'APPROVED' THEN 'RELEASED' WHEN x.live = 'PENDING' THEN 'PENDING' WHEN x.outstanding > 0 THEN 'HELD'
                             WHEN x.written_off > 0 THEN 'WRITTEN_OFF' ELSE 'READY' END AS state
            FROM (
              SELECT c.id, c.comaker_client, CONCAT_WS(', ', k.LName, k.FName) AS comaker, c.amount, t.SLTypeM_DESC AS account_type, c.hold_ref_no,
                     a.CLIENTID AS borrower_id, CONCAT_WS(', ', b.LName, b.FName) AS borrower, lt.SLTypeM_DESC AS loan_type, a.REF_NO AS loan_ref,
                     (SELECT COALESCE(SUM(d.AMT), 0) FROM sldtl d WHERE d.SL_BRCODE = a.BR_CODE AND d.SL_CLIENTID = a.CLIENTID AND d.SLC_CODE = a.SLC_CODE AND d.SLT_CODE = a.SLT_CODE
                        AND d.REF_NO = a.REF_NO AND d.SLE_CODE = 11) AS outstanding,
                     (SELECT COUNT(*) FROM ecis_loan_adjustment w WHERE w.branch_code = a.BR_CODE AND w.client_id = a.CLIENTID AND w.type_code = a.SLT_CODE AND w.ref_no = a.REF_NO
                        AND w.kind = 'WRITE_OFF' AND w.status = 'POSTED'
                        AND NOT EXISTS (SELECT 1 FROM ecis_loan_adjustment v WHERE v.reverses_id = w.id AND v.status = 'POSTED')) AS written_off,
                     r.id AS request_id, r.status AS live, r.reason, r.requested_by, r.requested_at, r.decided_by, r.decided_at,
                     (SELECT j.decision_note FROM ecis_hold_release j WHERE j.comaker_id = c.id AND j.status = 'REJECTED' ORDER BY j.id DESC LIMIT 1) AS rejected_why
              FROM ecis_loan_comaker c
              JOIN loanapp a ON a.BR_CODE = c.branch_code AND a.ID = c.application_id
              LEFT JOIN client k ON k.ClientIDBrCode = c.branch_code AND k.ClientID = c.comaker_client
              LEFT JOIN client b ON b.ClientIDBrCode = a.BR_CODE AND b.ClientID = a.CLIENTID
              LEFT JOIN sltype t ON t.SLTypeBR_CODE = c.branch_code AND t.SLTypeSLC_CODE = c.hold_slc AND t.SLTypeSLT_CODE = c.hold_slt
              LEFT JOIN sltype lt ON lt.SLTypeBR_CODE = a.BR_CODE AND lt.SLTypeSLC_CODE = a.SLC_CODE AND lt.SLTypeSLT_CODE = a.SLT_CODE
              LEFT JOIN ecis_hold_release r ON r.comaker_id = c.id AND r.status IN ('PENDING', 'APPROVED')
              WHERE c.branch_code = ? AND c.placed_at IS NOT NULL
            """;

    private static Row row(java.sql.ResultSet rs, String me) throws java.sql.SQLException {
        String by = rs.getString("requested_by");
        Number request = (Number) rs.getObject("request_id");
        return new Row(rs.getLong("id"), rs.getInt("comaker_client"), rs.getString("comaker"), rs.getBigDecimal("amount"), rs.getString("account_type"), rs.getInt("hold_ref_no"),
            rs.getInt("borrower_id"), rs.getString("borrower"), rs.getString("loan_type"), rs.getInt("loan_ref"), rs.getBigDecimal("outstanding"), rs.getString("state"),
            request == null ? null : request.longValue(), rs.getString("reason"), by, iso(rs.getTimestamp("requested_at")), rs.getString("decided_by"), iso(rs.getTimestamp("decided_at")),
            request == null ? rs.getString("rejected_why") : null, me.equalsIgnoreCase(by), rs.getInt("written_off") > 0);
    }

    private static String iso(Timestamp t) {
        return t == null ? null : t.toLocalDateTime().toString();
    }

    /** The holds still on (released=false: waiting ones first, then those ready to release) or those released, newest first. {@code q}: part of either person's name, or their member number. */
    @GetMapping
    Page list(@RequestParam(defaultValue = "false") boolean released, @RequestParam(defaultValue = "") String q, Authentication auth) {
        Staff s = staff(auth);
        if (!setUp()) return new Page(false, s.approve(), List.of(), false);
        StringBuilder sql = new StringBuilder(ROWS).append(released ? " AND r.status = 'APPROVED'" : " AND (r.status IS NULL OR r.status = 'PENDING')");
        List<Object> args = new java.util.ArrayList<>(List.of(s.branch()));
        if (q.length() > 80) throw bad("The name is at most 80 characters, so nothing was searched. Shorten it, then search again.");
        for (String w : q.trim().split("[\\s,]+")) {
            if (w.isEmpty()) continue;
            if (w.matches("\\d{1,9}")) {
                sql.append(" AND (c.comaker_client = ? OR a.CLIENTID = ?)");
                args.add(Integer.parseInt(w)); args.add(Integer.parseInt(w));
            } else {
                String like = "%" + w.toLowerCase(java.util.Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
                sql.append(" AND (LOWER(CONCAT_WS(' ', k.LName, k.FName)) LIKE ? OR LOWER(CONCAT_WS(' ', b.LName, b.FName)) LIKE ?)");
                args.add(like); args.add(like);
            }
        }
        sql.append(released ? ") x ORDER BY x.decided_at DESC, x.id DESC" :
            ") x ORDER BY CASE WHEN x.live = 'PENDING' THEN 0 WHEN x.outstanding <= 0 AND x.written_off = 0 THEN 1 ELSE 2 END, x.id").append(" LIMIT ").append(MAX + 1);
        List<Row> rows = jdbc.query(sql.toString(), (rs, i) -> row(rs, auth.getName()), args.toArray());
        return new Page(true, s.approve(), rows.size() > MAX ? rows.subList(0, MAX) : rows, rows.size() > MAX);
    }

    /** Asks for the release of one hold. {@code id} is the co-maker entry. */
    @PostMapping("/{id}/request")
    @Transactional
    Row ask(@PathVariable long id, @RequestBody Reason in, Authentication auth) {
        Staff s = staff(auth);
        requireSetUp();
        String why = reason(in, "Give the reason for releasing this hold. Nothing was saved.");
        lock(s.branch(), id);
        Row r = find(s.branch(), id, auth);
        if (r.state().equals("PENDING")) throw conflict("The release of this hold is already waiting for approval, asked by " + r.requestedBy() + ". Nothing was saved again.");
        requirePaid(r);
        jdbc.update("INSERT INTO ecis_hold_release (branch_code, comaker_id, reason, status, requested_by, requested_at) VALUES (?, ?, ?, 'PENDING', ?, ?)",
            s.branch(), id, why, auth.getName(), now());
        audit(auth, "loan.hold.release.request", s.branch(), r, "on hold", "release asked", why);
        return find(s.branch(), id, auth);
    }

    /** Approves the release: another person than the one who asked, with the Approval step. The loan is checked again and the hold is lifted. */
    @PostMapping("/requests/{requestId}/approve")
    @Transactional
    Row approve(@PathVariable long requestId, Authentication auth) {
        Staff s = approver(auth);
        Request q = pending(s.branch(), requestId);
        if (q.by().equalsIgnoreCase(auth.getName())) throw forbidden("You asked for this release, so someone else with the loan Approval step has to approve it. Nothing was released.");
        Row r = find(s.branch(), q.comakerId(), auth);
        requirePaid(r);
        holds.release(s.branch(), q.comakerId(), businessDay.today(s.branch()));
        decide(requestId, "APPROVED", auth.getName(), null);
        audit(auth, "loan.hold.release.approve", s.branch(), r, "on hold", "released", r.reason());
        return find(s.branch(), q.comakerId(), auth);
    }

    @PostMapping("/requests/{requestId}/reject")
    @Transactional
    Row reject(@PathVariable long requestId, @RequestBody Reason in, Authentication auth) {
        Staff s = approver(auth);
        String why = reason(in, "Give the reason for rejecting; the person who asked sees it. Nothing was saved.");
        Request q = pending(s.branch(), requestId);
        if (q.by().equalsIgnoreCase(auth.getName())) throw forbidden("You asked for this release, so you cannot reject it. Withdraw it instead. Nothing was changed.");
        Row r = find(s.branch(), q.comakerId(), auth);
        decide(requestId, "REJECTED", auth.getName(), why);
        audit(auth, "loan.hold.release.reject", s.branch(), r, "release asked", "on hold", why);
        return find(s.branch(), q.comakerId(), auth);
    }

    /** The person who asked takes the request back before it is decided. */
    @PostMapping("/requests/{requestId}/withdraw")
    @Transactional
    Row withdraw(@PathVariable long requestId, @RequestBody Reason in, Authentication auth) {
        Staff s = staff(auth);
        requireSetUp();
        String why = reason(in, "Give the reason for withdrawing the request. Nothing was saved.");
        Request q = pending(s.branch(), requestId);
        if (!q.by().equalsIgnoreCase(auth.getName())) throw forbidden("Only " + q.by() + ", who asked for this release, can withdraw it. Nothing was changed.");
        Row r = find(s.branch(), q.comakerId(), auth);
        decide(requestId, "WITHDRAWN", auth.getName(), why);
        audit(auth, "loan.hold.release.withdraw", s.branch(), r, "release asked", "on hold", why);
        return find(s.branch(), q.comakerId(), auth);
    }

    private static void requirePaid(Row r) {
        if (r.state().equals("RELEASED")) throw conflict("This hold was already released, approved by " + r.decidedBy() + ". Nothing was changed.");
        if (r.outstanding().signum() > 0) throw conflict("The loan of " + r.borrower() + " still has " + r.outstanding().toPlainString()
            + " of principal to pay, so the hold stays. Nothing was released; do this once the loan is paid.");
        if (r.writtenOff()) throw conflict("The loan of " + r.borrower() + " was written off, not paid, so its co-maker still answers for it and the hold stays. Nothing was released.");
    }

    private Row find(int branch, long id, Authentication auth) {
        return jdbc.query(ROWS + " AND c.id = ?) x", (rs, i) -> row(rs, auth.getName()), branch, id).stream().findFirst()
            .orElseThrow(() -> notFound("There is no such co-maker hold in your branch. Reload the list; nothing was changed."));
    }

    /** One request at a time for a hold: two people asking together would otherwise meet at the unique index. */
    private void lock(int branch, long comakerId) {
        jdbc.queryForList("SELECT id FROM ecis_loan_comaker WHERE branch_code = ? AND id = ? FOR UPDATE", branch, comakerId);
    }

    private Request pending(int branch, long requestId) {
        Request q = jdbc.query("SELECT id, comaker_id, status, requested_by FROM ecis_hold_release WHERE branch_code = ? AND id = ? FOR UPDATE",
                (rs, i) -> new Request(rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getString(4)), branch, requestId).stream().findFirst()
            .orElseThrow(() -> notFound("There is no such request in your branch. Reload the list; nothing was changed."));
        if (!q.status().equals("PENDING")) throw conflict("This request was already decided or withdrawn. Reload the list to see it; nothing was changed.");
        return q;
    }

    private void decide(long requestId, String status, String by, String note) {
        jdbc.update("UPDATE ecis_hold_release SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?", status, by, now(), note, requestId);
    }

    private void audit(Authentication auth, String action, int branch, Row r, String prev, String next, String why) {
        String what = r.amount().toPlainString() + " of member " + r.clientId() + " for loan " + r.loanRefNo() + " of member " + r.borrowerId();
        AuditLog.write(jdbc, auth.getName(), action, "comaker_hold", branch + "/" + r.id(), prev + ": " + what, next + ": " + what, why);
    }

    private Timestamp now() {
        return Timestamp.valueOf(LocalDateTime.now(clock).withNano(0));
    }

    private static String reason(Reason in, String missing) {
        if (in == null || in.reason() == null || in.reason().isBlank()) throw bad(missing);
        String t = in.reason().trim();
        if (t.length() > 255) throw bad("The reason is at most 255 characters, so nothing was saved. Shorten it, then try again.");
        return t;
    }

    private boolean setUp() {
        return db.tableExists("ecis_hold_release");
    }

    private void requireSetUp() {
        if (!setUp()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, DatabaseChanges.notSetUp("releasing holds"));
    }

    private Staff approver(Authentication auth) {
        Staff s = staff(auth);
        requireSetUp();
        if (!s.approve()) throw forbidden("Deciding the release of a hold needs the loan Approval step, which your account does not have. Nothing was changed. An administrator can give it in Settings > Users, tab Receivables.");
        return s;
    }

    private Staff staff(Authentication auth) {
        List<Staff> r = jdbc.query("SELECT AccessBR_CODE, COALESCE(AccessCanAddLoanApplication, 0), COALESCE(AccessCanVerifyLoanApplication, 0), COALESCE(AccessCanApproveLoanApplication, 0), "
                + steps.deductionFlagSql("") + " FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0 ORDER BY AccessID LIMIT 1",
            (rs, i) -> new Staff(rs.getInt(1), rs.getInt(2) + rs.getInt(3) + rs.getInt(4) + rs.getInt(5) > 0, rs.getInt(4) == 1), auth.getName());
        if (r.isEmpty()) throw forbidden("You are signed in with an account that is not in the cooperative's staff list, so this cannot be done with it. Sign in with your own staff account, or ask an administrator to add you in Settings > Users.");
        if (!r.get(0).anyStep()) throw forbidden("Co-maker holds are seen and released by people with a loan application step, and your account has none. An administrator can give one in Settings > Users, tab Receivables.");
        return r.get(0);
    }
}

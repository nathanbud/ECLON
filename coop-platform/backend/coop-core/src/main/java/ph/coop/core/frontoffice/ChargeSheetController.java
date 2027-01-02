package ph.coop.core.frontoffice;

import static ph.coop.core.web.ApiErrors.bad;
import static ph.coop.core.web.ApiErrors.conflict;
import static ph.coop.core.web.ApiErrors.forbidden;
import static ph.coop.core.web.ApiErrors.notFound;

import java.math.BigDecimal;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.accounting.ControlAccounts;
import ph.coop.core.accounting.ledger.Ledger;
import ph.coop.core.accounting.ledger.Money;
import ph.coop.core.accounting.ledger.Voucher;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.db.Db;
import ph.coop.core.db.HomeBranch;
import ph.coop.core.frontoffice.ReceivableRules.Charge;

/**
 * Charges to members' receivable accounts (class 13, such as the canteen), entered as one total per member for a day or a week. One person enters the sheet;
 * another accountant or administrator approves it, which posts it at once as one Debit/Credit Memo: each member's account is debited, and the income account
 * the sheet names is credited with the total. A posted sheet is never edited; a wrong charge is corrected with a debit/credit memo.
 */
@RestController
@RequestMapping("/api/charge-sheets")
@PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN')")
class ChargeSheetController {

    /** ready: the type has a chart account for a current balance, so it can be charged. creditAccount: the one its last sheet used, to start the next with. */
    record TypeOut(int typeCode, String name, boolean ready, BigDecimal limit, String creditAccount, String creditTitle) {}

    record Sheet(long id, String reference, int typeCode, String type, LocalDate date, String description, String creditAccount, String creditTitle, String status, String createdBy, String createdAt,
                 String decidedBy, String decidedAt, String decisionNote, String documentNo, int members, BigDecimal total) {}

    /** owed: what the member owes now on this type. overLimit: this charge brings (or brought) it over the type's credit limit. alsoOn: another sheet of the same type and date with the member. */
    record LineOut(int lineNo, int clientId, String name, BigDecimal amount, String note, BigDecimal owed, boolean overLimit, String alsoOn) {}

    record Detail(Sheet sheet, List<LineOut> lines) {}

    record Page(boolean setUp, List<TypeOut> types, List<Sheet> sheets) {}

    record SheetIn(int typeCode, LocalDate date, String description, String creditAccount, List<Charge> lines) {}

    record Reason(String reason) {}

    private record Person(int id, int dept) {}

    private static final String SHEETS = """
            SELECT s.id, s.reference, s.type_code, t.SLTypeM_DESC, s.charge_date, s.description, s.credit_account, c.COADesc, s.status, s.created_by, s.created_at, s.decided_by, s.decided_at,
                   s.decision_note, s.tr_ctlno, (SELECT COUNT(*) FROM ecis_charge_line l WHERE l.sheet_id = s.id), (SELECT COALESCE(SUM(l.amount), 0) FROM ecis_charge_line l WHERE l.sheet_id = s.id)
            FROM ecis_charge_sheet s
            LEFT JOIN sltype t ON t.SLTypeBR_CODE = s.branch_code AND t.SLTypeSLC_CODE = 13 AND t.SLTypeSLT_CODE = s.type_code
            LEFT JOIN coa c ON c.COABR_CODE = s.branch_code AND c.COAID = s.credit_account
            WHERE s.branch_code = ?
            """;

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Clock clock;
    private final Ledger ledger;
    private final MemberLedgerPoster poster;
    private final ControlAccounts controls;
    private final ReceivableAccounts accounts;

    ChargeSheetController(JdbcTemplate jdbc, Db db, Clock clock, Ledger ledger, MemberLedgerPoster poster, ControlAccounts controls, ReceivableAccounts accounts) {
        this.jdbc = jdbc;
        this.db = db;
        this.clock = clock;
        this.ledger = ledger;
        this.poster = poster;
        this.controls = controls;
        this.accounts = accounts;
    }

    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','BOOKKEEPER','AUDITOR')")
    @GetMapping
    Page list() {
        int branch = HomeBranch.code();
        if (!accounts.setUp()) return new Page(false, List.of(), List.of());
        List<TypeOut> types = jdbc.query("""
                SELECT t.SLTypeSLT_CODE, t.SLTypeM_DESC, t.SLTypeMAXBAL,
                       (SELECT COUNT(*) FROM glcontrol g WHERE g.GLControlBR_CODE = t.SLTypeBR_CODE AND g.GLControlSLC_CODE = 13 AND g.GLControlSLT_CODE = t.SLTypeSLT_CODE
                          AND g.GLControlSLE_CODE = 11 AND g.GLControlCTS_NUM = 11),
                       (SELECT s.credit_account FROM ecis_charge_sheet s WHERE s.branch_code = t.SLTypeBR_CODE AND s.type_code = t.SLTypeSLT_CODE ORDER BY s.id DESC LIMIT 1)
                FROM sltype t WHERE t.SLTypeBR_CODE = ? AND t.SLTypeSLC_CODE = 13 AND COALESCE(t.SLTypeIsDisabled, 0) = 0 ORDER BY t.SLTypeSLT_CODE
                """, (rs, i) -> {
                String credit = rs.getString(5);
                return new TypeOut(rs.getInt(1), rs.getString(2), rs.getInt(4) > 0, ReceivableController.limit(rs.getBigDecimal(3)), credit, credit == null ? null : title(branch, credit));
            }, branch);
        return new Page(true, types, jdbc.query(SHEETS + " ORDER BY CASE WHEN s.status = 'PENDING' THEN 0 ELSE 1 END, s.id DESC LIMIT 200", (rs, i) -> sheet(rs), branch));
    }

    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','BOOKKEEPER','AUDITOR')")
    @GetMapping("/{id}")
    Detail get(@PathVariable long id) {
        accounts.requireSetUp();
        int branch = HomeBranch.code();
        Sheet s = find(branch, id);
        BigDecimal limit = jdbc.queryForList("SELECT SLTypeMAXBAL FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = 13 AND SLTypeSLT_CODE = ?", BigDecimal.class, branch, s.typeCode())
            .stream().filter(java.util.Objects::nonNull).findFirst().map(ReceivableController::limit).orElse(null);
        boolean pending = s.status().equals("PENDING");
        List<LineOut> lines = jdbc.query("""
                SELECT l.line_no, l.client_id, COALESCE(NULLIF(c.AccountName, ''), CONCAT_WS(', ', c.LName, c.FName)), l.amount, l.note,
                       (SELECT COALESCE(SUM(d.AMT), 0) FROM sldtl d WHERE d.SL_BRCODE = s.branch_code AND d.SL_CLIENTID = l.client_id AND d.SLC_CODE = 13 AND d.SLT_CODE = s.type_code AND d.SLE_CODE = 11),
                       (SELECT MIN(o.reference) FROM ecis_charge_sheet o JOIN ecis_charge_line ol ON ol.sheet_id = o.id WHERE o.branch_code = s.branch_code AND o.type_code = s.type_code
                          AND o.charge_date = s.charge_date AND o.id <> s.id AND o.status IN ('PENDING', 'POSTED') AND ol.client_id = l.client_id)
                FROM ecis_charge_line l JOIN ecis_charge_sheet s ON s.id = l.sheet_id LEFT JOIN client c ON c.ClientIDBrCode = s.branch_code AND c.ClientID = l.client_id
                WHERE l.sheet_id = ? ORDER BY l.line_no
                """, (rs, i) -> {
                BigDecimal amount = rs.getBigDecimal(4), owed = rs.getBigDecimal(6);
                return new LineOut(rs.getInt(1), rs.getInt(2), rs.getString(3), amount, rs.getString(5), owed,
                    pending && limit != null && owed.add(amount).compareTo(limit) > 0, rs.getString(7));
            }, id);
        return new Detail(s, lines);
    }

    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','BOOKKEEPER')") // a bookkeeper enters; approving, which posts, is for accountants
    @PostMapping
    @Transactional
    Detail create(@RequestBody SheetIn in, Authentication auth) {
        accounts.requireSetUp();
        int branch = HomeBranch.code();
        List<String> problems = new ArrayList<>(ReceivableRules.sheetProblems(in.lines(), in.description(), in.date(), LocalDate.now(clock)));
        String credit = in.creditAccount() == null ? "" : in.creditAccount().trim();
        if (problems.isEmpty()) problems.addAll(check(branch, in.typeCode(), credit, in.lines()));
        if (!problems.isEmpty()) throw bad(first(problems) + " Nothing was saved.");
        LocalDateTime now = now();
        long id = db.insertReturningId("INSERT INTO ecis_charge_sheet (branch_code, type_code, charge_date, description, credit_account, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'PENDING', ?, ?)", "id",
            branch, in.typeCode(), Date.valueOf(in.date()), in.description().trim(), credit, auth.getName(), Timestamp.valueOf(now));
        jdbc.update("UPDATE ecis_charge_sheet SET reference = ? WHERE id = ?", "CHG-" + in.date().getYear() + "-" + String.format("%04d", id), id);
        List<Object[]> rows = new ArrayList<>();
        for (Charge c : in.lines()) rows.add(new Object[] {id, rows.size() + 1, c.clientId(), c.amount(), c.note() == null || c.note().isBlank() ? null : c.note().trim()});
        jdbc.batchUpdate("INSERT INTO ecis_charge_line (sheet_id, line_no, client_id, amount, note) VALUES (?, ?, ?, ?, ?)", rows);
        Detail d = get(id);
        audit(auth, "charge.sheet.create", d.sheet(), null, "PENDING", null);
        return d;
    }

    /** Approves the sheet and posts it, in one transaction: another person than the one who entered it. Everything is checked again. */
    @PostMapping("/{id}/approve")
    @Transactional
    Detail approve(@PathVariable long id, Authentication auth) {
        accounts.requireSetUp();
        int branch = HomeBranch.code();
        Sheet s = pending(branch, id);
        if (s.createdBy().equalsIgnoreCase(auth.getName())) throw forbidden("You entered this sheet, so another accountant or an administrator has to approve it. Nothing was posted.");
        List<Charge> lines = jdbc.query("SELECT client_id, amount, note FROM ecis_charge_line WHERE sheet_id = ? ORDER BY line_no", (rs, i) -> new Charge(rs.getInt(1), rs.getBigDecimal(2), rs.getString(3)), id);
        List<String> problems = check(branch, s.typeCode(), s.creditAccount(), lines);
        if (!problems.isEmpty()) throw conflict(first(problems) + " Nothing was posted; the sheet still waits for approval.");
        Person maker = person(s.createdBy()), approver = person(auth.getName());
        String control = poster.glAccount(branch, ReceivableRules.CLASS, s.typeCode(), 11, ReceivableRules.CURRENT);
        List<Voucher.Line> out = new ArrayList<>();
        // members in one order, so two sheets approved together do not wait for each other in a circle
        for (Charge c : lines.stream().sorted(Comparator.comparing(Charge::clientId)).toList()) {
            int ref = accounts.findOrOpen(branch, c.clientId(), s.typeCode(), s.date());
            int status = poster.account(MemberLedgerPoster.Master.RECEIVABLE, branch, c.clientId(), s.typeCode(), ref).status();
            out.add(new Voucher.Line(status == ReceivableRules.CURRENT ? control : poster.glAccount(branch, ReceivableRules.CLASS, s.typeCode(), 11, status), maker.dept(), Money.of(c.amount()),
                new Voucher.Member(c.clientId(), ReceivableRules.CLASS, s.typeCode(), ref, 11, status), c.note()));
        }
        out.add(new Voucher.Line(s.creditAccount(), maker.dept(), Money.of(s.total().negate()), null, s.reference()));
        Ledger.Posted p = ledger.write(new Voucher("charge-sheet-" + id, auth.getName(), branch, 1, 2, s.date(), s.reference() + " " + s.description(), Voucher.Style.MARKED_POSTED,
            new Voucher.People(maker.id(), approver.id(), approver.id()), out, null));
        jdbc.update("UPDATE ecis_charge_sheet SET status = 'POSTED', decided_by = ?, decided_at = ?, tr_year = ?, tr_ctlno = ? WHERE id = ?", auth.getName(), Timestamp.valueOf(now()), p.year(), p.controlNo(), id);
        audit(auth, "charge.sheet.approve", s, "PENDING", "POSTED as " + p.documentNo(), null);
        return get(id);
    }

    @PostMapping("/{id}/reject")
    @Transactional
    Detail reject(@PathVariable long id, @RequestBody Reason in, Authentication auth) {
        accounts.requireSetUp();
        Sheet s = pending(HomeBranch.code(), id);
        if (s.createdBy().equalsIgnoreCase(auth.getName())) throw forbidden("You entered this sheet, so you cannot reject it. Withdraw it instead. Nothing was changed.");
        return close(s, "REJECTED", "charge.sheet.reject", reason(in), auth);
    }

    /** The person who entered the sheet takes it back before it is approved, to enter it again correctly. */
    @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN','BOOKKEEPER')")
    @PostMapping("/{id}/withdraw")
    @Transactional
    Detail withdraw(@PathVariable long id, @RequestBody Reason in, Authentication auth) {
        accounts.requireSetUp();
        Sheet s = pending(HomeBranch.code(), id);
        if (!s.createdBy().equalsIgnoreCase(auth.getName())) throw forbidden("Only " + s.createdBy() + ", who entered this sheet, can withdraw it. Nothing was changed.");
        return close(s, "WITHDRAWN", "charge.sheet.withdraw", reason(in), auth);
    }

    private Detail close(Sheet s, String status, String action, String why, Authentication auth) {
        jdbc.update("UPDATE ecis_charge_sheet SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?", status, auth.getName(), Timestamp.valueOf(now()), why, s.id());
        audit(auth, action, s, "PENDING", status, why);
        return get(s.id());
    }

    // ---- checks -------------------------------------------------------------------------------------------------

    /** What the database says: the type is in use and linked to a chart account, the credit account takes postings and is no control account, and each member is there and not closed. */
    private List<String> check(int branch, int typeCode, String credit, List<Charge> lines) {
        List<String> out = new ArrayList<>();
        List<Integer> off = jdbc.queryForList("SELECT COALESCE(SLTypeIsDisabled, 0) FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = 13 AND SLTypeSLT_CODE = ?", Integer.class, branch, typeCode);
        if (off.isEmpty() || off.get(0) != 0) return List.of("This account type is not set up or is switched off. An administrator sets it up in Settings > Products > Account types, under accounts receivable.");
        try {
            poster.glAccount(branch, ReceivableRules.CLASS, typeCode, 11, ReceivableRules.CURRENT);
        } catch (ResponseStatusException e) {
            return List.of("This account type has no chart account for a current balance. An administrator links it in Settings > Products > Account types (Balance, Current).");
        }
        List<Map<String, Object>> a = credit.isEmpty() ? List.of() : jdbc.queryForList("SELECT COAacct_tag, COALESCE(COAisdisabled, 0) AS off FROM coa WHERE COABR_CODE = ? AND COAID = ?", branch, credit);
        if (credit.isEmpty()) out.add("Choose the account the charges are credited to, such as canteen sales.");
        else if (a.isEmpty()) out.add("Account " + credit + " is not in the chart of accounts.");
        else if ("S".equals(a.get(0).get("COAacct_tag"))) out.add("Account " + credit + " is a heading and takes no postings. Choose a detail account under it.");
        else if (((Number) a.get(0).get("off")).intValue() != 0) out.add("Account " + credit + " is switched off. Choose another account.");
        else if (controls.isControl(branch, credit)) out.add("Account " + credit + " is the control account of members' accounts, so charges cannot be credited to it. Choose the income account, such as canteen sales.");
        for (Charge c : lines) {
            List<Integer> status = jdbc.queryForList("SELECT AccountStatus FROM client WHERE ClientIDBrCode = ? AND ClientID = ?", Integer.class, branch, c.clientId());
            if (status.isEmpty()) out.add("Member " + c.clientId() + " is not in this branch. Check the member number.");
            else if (status.get(0) != null && List.of(3, 98, 99).contains(status.get(0))) out.add("Member " + c.clientId() + " is closed, disapproved or not yet approved, so cannot be charged. Take the line out.");
        }
        return out;
    }

    private static String first(List<String> problems) {
        return String.join(" ", problems.size() > 5 ? problems.subList(0, 5) : problems) + (problems.size() > 5 ? " And " + (problems.size() - 5) + " more." : "");
    }

    private Person person(String username) {
        Person p = jdbc.query("SELECT AccessID, COALESCE(AccessDepartment, 0) FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0 ORDER BY AccessID LIMIT 1",
                (rs, i) -> new Person(rs.getInt(1), rs.getInt(2)), username).stream().findFirst()
            .orElseThrow(() -> conflict(username + " is not in the staff list or is switched off, so nothing was posted. An administrator checks the account in Settings > Users."));
        if (p.dept() <= 0) throw conflict(username + " has no department, and every entry carries one, so nothing was posted. An administrator sets it in Settings > Users, then approve the sheet again.");
        return p;
    }

    private Sheet pending(int branch, long id) {
        jdbc.queryForList("SELECT id FROM ecis_charge_sheet WHERE branch_code = ? AND id = ? FOR UPDATE", branch, id);
        Sheet s = find(branch, id);
        if (!s.status().equals("PENDING")) throw conflict("This sheet was already " + s.status().toLowerCase(java.util.Locale.ROOT) + " by " + s.decidedBy() + ". Nothing was changed; reload the list to see it.");
        return s;
    }

    private Sheet find(int branch, long id) {
        return jdbc.query(SHEETS + " AND s.id = ?", (rs, i) -> sheet(rs), branch, id).stream().findFirst()
            .orElseThrow(() -> notFound("There is no such charge sheet. Reload the list; nothing was changed."));
    }

    private static Sheet sheet(java.sql.ResultSet rs) throws java.sql.SQLException {
        Object ctl = rs.getObject(15);
        return new Sheet(rs.getLong(1), rs.getString(2), rs.getInt(3), rs.getString(4), rs.getDate(5).toLocalDate(), rs.getString(6), rs.getString(7), rs.getString(8), rs.getString(9), rs.getString(10),
            iso(rs.getTimestamp(11)), rs.getString(12), iso(rs.getTimestamp(13)), rs.getString(14), ctl == null ? null : String.format("*%07d", ((Number) ctl).longValue()), rs.getInt(16), rs.getBigDecimal(17));
    }

    private static String iso(Timestamp t) {
        return t == null ? null : t.toLocalDateTime().toString();
    }

    private String title(int branch, String account) {
        return jdbc.queryForList("SELECT COADesc FROM coa WHERE COABR_CODE = ? AND COAID = ?", String.class, branch, account).stream().filter(java.util.Objects::nonNull).findFirst().orElse(null);
    }

    private static String reason(Reason in) {
        String why = in == null || in.reason() == null ? "" : in.reason().trim();
        if (why.length() < 3) throw bad("Give the reason. Nothing was changed.");
        if (why.length() > 255) throw bad("The reason is at most 255 characters, so nothing was changed. Shorten it, then try again.");
        return why;
    }

    private LocalDateTime now() {
        return LocalDateTime.now(clock).withNano(0);
    }

    private void audit(Authentication auth, String action, Sheet s, String prev, String next, String why) {
        AuditLog.write(jdbc, auth.getName(), action, "charge_sheet", s.reference(), prev, next + ": " + s.members() + " members, " + s.total().toPlainString(), why);
    }
}

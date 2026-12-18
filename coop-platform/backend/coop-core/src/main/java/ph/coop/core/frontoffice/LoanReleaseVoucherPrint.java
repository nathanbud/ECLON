package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.core.config.BrandingController;
import ph.coop.core.db.Db;
import ph.coop.core.frontoffice.CashVoucherPdf.Row;
import ph.coop.core.frontoffice.CashVoucherPdf.Sheet;
import ph.coop.core.frontoffice.CashVoucherPdf.Signer;
import ph.coop.core.frontoffice.LoanReleaseController.Detail;
import ph.coop.core.frontoffice.LoanReleaseController.Line;
import ph.coop.core.frontoffice.LoanReleaseController.Voucher;
import ph.coop.core.loan.AmortizationSchedulePrint;

/**
 * What the printed Cash Voucher of a loan release shows ({@link CashVoucherPdf}), read from the voucher as it is stored (transsum and transdt), so the
 * paper always matches what is or will be posted. The letterhead's address and TIN come from Settings > Coop Information, else from the office.
 * Signatures: processed by the encoder, prepared by whoever prints, verified by whoever verified the loan application, approved by the voucher's approver;
 * each with the first job role they hold (Settings > Roles) as the position. Read only.
 */
@Component
class LoanReleaseVoucherPrint {

    private final JdbcTemplate jdbc;
    private final Db db;
    private final BrandingController branding;
    private final AmortizationSchedulePrint print;

    LoanReleaseVoucherPrint(JdbcTemplate jdbc, Db db, BrandingController branding, AmortizationSchedulePrint print) {
        this.jdbc = jdbc;
        this.db = db;
        this.branding = branding;
        this.print = print;
    }

    Sheet sheet(Detail d, String printedBy) {
        Voucher v = d.voucher();
        int branch = v.branchCode();
        Map<String, Object> o = first("SELECT BranchesDesc, Address, TIN, ACRONYM FROM branches WHERE BranchesID = ?", branch);
        BrandingController.Branding b = branding.get();
        String address = b.address() != null ? b.address() : str(o.get("Address"));
        String tin = b.tin() != null ? b.tin() : str(o.get("TIN"));
        String office = str(o.get("BranchesDesc"));

        Map<String, Object> c = first("""
                SELECT LName, FName, MName, ClientIDChkDgt, TINNum, ResAddHouseNo, ResAddStreet, ResAddSubdivision, ResAddBarangay, ResAddCity, ResAddProvince
                FROM client WHERE ClientIDBrCode = ? AND ClientID = ?""", branch, v.clientId());
        String mn = str(c.get("MName"));
        String payee = c.isEmpty() ? "" : (str(c.get("LName")) + ", " + str(c.get("FName")) + (mn.isBlank() ? "" : " " + mn.charAt(0) + ".")).toUpperCase(Locale.ENGLISH);
        List<String> parts = new ArrayList<>();
        for (String k : new String[] {"ResAddHouseNo", "ResAddStreet", "ResAddSubdivision", "ResAddBarangay", "ResAddCity", "ResAddProvince"}) {
            String p = str(c.get(k));
            if (!p.isBlank()) parts.add(p);
        }
        String payeeNo = String.format("%02d-%07d", branch, v.clientId()) + (c.get("ClientIDChkDgt") == null ? "" : "-" + str(c.get("ClientIDChkDgt")));

        Map<String, String> types = new HashMap<>(), events = new HashMap<>();
        List<Row> rows = new ArrayList<>();
        BigDecimal disbursed = BigDecimal.ZERO;
        for (Line l : d.lines()) {
            boolean sl = l.slc() != null && l.slc() > 0;
            String code = sl ? "S-" + l.slc() + "-" + l.slt() + "-" + l.event() + "-" + l.cts() : str(l.account());
            String desc = sl
                ? types.computeIfAbsent(l.slc() + "/" + l.slt(), (k) -> one("SELECT SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?", branch, l.slc(), l.slt()))
                    + " : " + events.computeIfAbsent(String.valueOf(l.event()), (k) -> one("SELECT MIN(SLE_TypeDesc) FROM sle_type WHERE SLE_TypeCode = ?", l.event()))
                : str(l.title());
            BigDecimal amt = l.amount() == null ? BigDecimal.ZERO : l.amount();
            rows.add(new Row(code, desc, sl && l.refNo() != null ? String.format("%08d", l.refNo()) : "", amt.signum() > 0 ? amt : null, amt.signum() < 0 ? amt.negate() : null));
            // shortcut: the net proceeds are the voucher's last credit line, as approval (and the old system) writes it; read it from loanapp if that ever changes
            if (amt.signum() < 0) disbursed = amt.negate();
        }

        Map<String, Object> s = first("SELECT TR_TIME FROM transsum WHERE TR_BRCODE = ? AND TR_YEAR = ? AND TR_MODULE = 2 AND TR_CODE = 21 AND TR_CTLNO = ?", branch, v.year(), v.controlNo());
        List<Signer> signers = List.of(
            signer("PROCESSED BY:", byId(branch, v.encodedBy())),
            signer("PREPARED BY:", byUser(printedBy)),
            signer("VERIFIED BY:", byUser(verifier(branch, v.year(), v.controlNo()))));
        Signer approved = v.approvedBy() == null ? new Signer("APPROVED BY:", "", "") : signer("APPROVED BY:", byId(branch, v.approvedBy()));
        return new Sheet(print.coopName(str(o.get("ACRONYM"))), office.isBlank() ? "" : "Main Office - " + office, address, tin,
            String.format("%05d-%012d", branch, v.controlNo()), v.documentNo(), date(v.date()), str(s.get("TR_TIME")),
            payeeNo, payee, str(c.get("TINNum")), String.join(", ", parts).toUpperCase(Locale.ENGLISH), v.explanation(), rows, disbursed,
            signers, payee, approved, v.status());
    }

    /** A person as {username, full name}, or null. */
    private String[] byId(int branch, int id) {
        Map<String, Object> a = first("SELECT AccessUserName, CONCAT_WS(' ', AccessFName, AccessLName) AS n FROM access WHERE AccessBR_CODE = ? AND AccessID = ?", branch, id);
        return a.isEmpty() ? null : new String[] {str(a.get("AccessUserName")), str(a.get("n"))};
    }

    private String[] byUser(String username) {
        if (username == null) return null;
        Map<String, Object> a = first("SELECT CONCAT_WS(' ', AccessFName, AccessLName) AS n FROM access WHERE LOWER(AccessUserName) = LOWER(?) ORDER BY AccessID LIMIT 1", username);
        return new String[] {username, a.isEmpty() ? username : str(a.get("n"))};
    }

    /** Who verified the loan application this voucher releases, from the audit log; null when it was approved without a separate verify. */
    private String verifier(int branch, int year, long ctl) {
        List<Long> app = jdbc.queryForList("SELECT ID FROM loanapp WHERE BR_CODE = ? AND TR_CODE = 21 AND TR_CTLNO = ? AND APPRV_DATE >= ? AND APPRV_DATE < ? ORDER BY ID DESC LIMIT 1",
            Long.class, branch, ctl, LocalDate.of(year, 1, 1), LocalDate.of(year + 1, 1, 1));
        if (app.isEmpty()) return null;
        List<String> u = jdbc.queryForList("SELECT username FROM ecis_audit_log WHERE action = 'loan.application.verify' AND entity_id = ? ORDER BY at DESC LIMIT 1",
            String.class, branch + "/" + app.get(0));
        return u.isEmpty() ? null : u.get(0);
    }

    private Signer signer(String label, String[] who) {
        if (who == null) return new Signer(label, "", "");
        String role = !db.allTablesExist("ecis_job_role", "ecis_job_role_holder") ? "" : one("""
                SELECT MIN(r.name) FROM ecis_job_role_holder h JOIN ecis_job_role r ON r.code = h.code WHERE LOWER(h.username) = LOWER(?)""", who[0]);
        return new Signer(label, who[1], role);
    }

    private static LocalDate date(String s) {
        try {
            return s == null || s.length() < 10 ? null : LocalDate.parse(s.substring(0, 10));
        } catch (java.time.format.DateTimeParseException e) {
            return null;
        }
    }

    private Map<String, Object> first(String sql, Object... args) {
        List<Map<String, Object>> r = jdbc.queryForList(sql, args);
        return r.isEmpty() ? Map.of() : r.get(0);
    }

    private String one(String sql, Object... args) {
        List<String> r = jdbc.queryForList(sql, String.class, args);
        return r.isEmpty() || r.get(0) == null ? "" : r.get(0).trim();
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }
}

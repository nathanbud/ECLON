package ph.coop.core.loan;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.accounting.ProductRoles;
import ph.coop.core.audit.AuditLog;

/**
 * The Disclosure Statement on Loan/Credit Transaction of a saved loan application (RA 3765; CDA MC 2012-05 sec. 6; MC 2024-07 Art. II sec. 2), for the member
 * to read and sign before the loan is released. Built from what the application saved: the loan's amount and rate, its schedule ({@code amortsched}) and its
 * deductions ({@code loandeduc}), so it shows exactly what will be released. Refused until the Deduction step is done, since the charges and net proceeds are not
 * known before. Whoever may work on loan applications may print it; each print is written to the export log and the audit log (it holds a member's loan).
 */
@RestController
@RequestMapping("/api/loan-applications")
class LoanDisclosureController {

    private static final int LOAN_CLASS = 12, YEARS = 7;

    private final JdbcTemplate jdbc;
    private final LoanApplicationWorkflowController workflow;
    private final LoanSteps steps;
    private final AmortizationSchedulePrint print;
    private final ProductRoles roles;
    private final Clock clock;

    LoanDisclosureController(JdbcTemplate jdbc, LoanApplicationWorkflowController workflow, LoanSteps steps, AmortizationSchedulePrint print, ProductRoles roles, Clock clock) {
        this.jdbc = jdbc;
        this.workflow = workflow;
        this.steps = steps;
        this.print = print;
        this.roles = roles;
        this.clock = clock;
    }

    /** The statement's figures and who it is about. */
    record Statement(DisclosureStatementPdf.Header header, TruthInLending.Disclosure disclosure, int clientId) {}

    @GetMapping("/{id}/disclosure/pdf")
    ResponseEntity<byte[]> pdf(@PathVariable long id, Authentication auth) {
        int branch = workflow.workBranch(auth.getName());
        Statement st = statement(branch, id);
        LocalDateTime now = LocalDateTime.now(clock);
        byte[] pdf = DisclosureStatementPdf.pdf(st.header(), st.disclosure(), auth.getName(), now);
        String subject = "loan application " + st.header().loanNo() + " of member " + branch + "-" + st.clientId();
        jdbc.update("INSERT INTO ecis_data_export (at, username, export_type, subject, row_count, purpose) VALUES (?, ?, 'REPORT', ?, ?, ?)",
            Timestamp.valueOf(now), auth.getName(), subject, 1, "Disclosure statement (pdf)");
        TruthInLending.Disclosure d = st.disclosure();
        AuditLog.write(jdbc, auth.getName(), "loan.application.disclosure.print", "loan", branch + "-" + st.clientId() + "-" + st.header().loanNo(), null,
            "amount " + d.loanAmount().toPlainString() + " finance charge " + d.financeCharge().toPlainString() + " net proceeds " + d.netProceeds().toPlainString()
                + " effective " + (d.effectiveMonthly() == null ? "n/a" : d.effectiveMonthly().toPlainString() + "% a month"), "Disclosure statement printed");
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF)
            .header("Content-Disposition", "inline; filename=\"disclosure-statement-" + branch + "-" + st.clientId() + "-" + id + ".pdf\"").body(pdf);
    }

    Statement statement(int branch, long id) {
        List<Map<String, Object>> apps = jdbc.queryForList("SELECT CLIENTID, SLT_CODE, REF_NO, DOC_NO FROM loanapp WHERE BR_CODE = ? AND ID = ?", branch, id);
        if (apps.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such loan application. It may have been cancelled; reload the list of applications.");
        Map<String, Object> a = apps.get(0);
        int clientId = num(a.get("CLIENTID")), type = num(a.get("SLT_CODE")), ref = num(a.get("REF_NO"));
        if (steps.waitingForDeductions(branch, id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The deductions of this application are not filled in yet, so its charges and net proceeds are not known and no "
                + "disclosure statement was made. Print it once the Deduction step is saved.");
        }
        Map<String, Object> loan = jdbc.queryForMap("""
                SELECT l.LoanPAMT, l.LoanINT_RATE, l.LoanTERMS, l.LoanTERM_PERD, l.LoanPPMT_MODE, t.SLTypeM_DESC
                FROM loan l LEFT JOIN sltype t ON t.SLTypeBR_CODE = l.LoanBR_CODE AND t.SLTypeSLC_CODE = l.LoanSLC_CODE AND t.SLTypeSLT_CODE = l.LoanSLT_CODE
                WHERE l.LoanBR_CODE = ? AND l.LoanSLC_CODE = ? AND l.LoanSLT_CODE = ? AND l.LoanREF_NO = ?""", branch, LOAN_CLASS, type, ref);
        List<TruthInLending.Payment> schedule = jdbc.query("""
                SELECT DUEDATE, COALESCE(PRINDUE, 0), COALESCE(INTDUE, 0) FROM amortsched
                WHERE BR_CODE = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ? ORDER BY DUEDATE""",
            (rs, i) -> new TruthInLending.Payment(rs.getDate(1).toLocalDate(), rs.getBigDecimal(2), rs.getBigDecimal(3)), branch, LOAN_CLASS, type, ref);
        if (schedule.isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "This application has no amortization schedule, so no disclosure statement was made. Encode it again.");
        LocalDate released = schedule.get(0).due(); // the first row is the release date, with nothing due
        List<TruthInLending.Deduction> deductions = jdbc.query("""
                SELECT DEDUCDESC, SLC_CODE, SLT_CODE, REF_NO, SLE_CODE, ACCT_CODE, AMT FROM loandeduc WHERE BR_CODE = ? AND LOANAPPID = ? ORDER BY SEQNO""",
            (rs, i) -> new TruthInLending.Deduction(rs.getString(1), integer(rs.getObject(2)), integer(rs.getObject(3)), integer(rs.getObject(4)), integer(rs.getObject(5)),
                rs.getString(6), rs.getBigDecimal(7)), branch, id);
        BigDecimal amount = (BigDecimal) loan.get("LoanPAMT");
        BigDecimal rate = loan.get("LoanINT_RATE") == null ? BigDecimal.ZERO : new BigDecimal(loan.get("LoanINT_RATE").toString());
        TruthInLending.Disclosure d = TruthInLending.disclose(amount, rate, released, type, ref, roles.vouchersPayableOrNull(branch), deductions, schedule);
        return new Statement(header(branch, clientId, type, ref, str(a.get("DOC_NO")), loan, released), d, clientId);
    }

    private DisclosureStatementPdf.Header header(int branch, int clientId, int type, int ref, String docNo, Map<String, Object> loan, LocalDate released) {
        Map<String, Object> o = first("SELECT BranchesDesc, Address, ACRONYM FROM branches WHERE BranchesID = ?", branch);
        Map<String, Object> c = first("""
                SELECT LName, FName, MName, ClientIDChkDgt, ResAddHouseNo, ResAddStreet, ResAddSubdivision, ResAddBarangay, ResAddCity, ResAddProvince
                FROM client WHERE ClientIDBrCode = ? AND ClientID = ?""", branch, clientId);
        String mn = str(c.get("MName"));
        String borrower = c.isEmpty() ? "" : (str(c.get("LName")) + ", " + str(c.get("FName")) + (mn.isBlank() ? "" : " " + mn.charAt(0) + ".")).toUpperCase(java.util.Locale.ENGLISH);
        List<String> parts = new ArrayList<>();
        for (String k : new String[] {"ResAddHouseNo", "ResAddStreet", "ResAddSubdivision", "ResAddBarangay", "ResAddCity", "ResAddProvince"}) {
            String v = str(c.get(k));
            if (!v.isBlank()) parts.add(v);
        }
        String chk = c.get("ClientIDChkDgt") == null ? "" : "-" + c.get("ClientIDChkDgt");
        int unit = loan.get("LoanTERM_PERD") == null ? 0 : num(loan.get("LoanTERM_PERD"));
        int terms = loan.get("LoanTERMS") == null ? 0 : num(loan.get("LoanTERMS"));
        String term = terms + (unit == YEARS ? (terms == 1 ? " year" : " years") : (terms == 1 ? " month" : " months"));
        String mode = loan.get("LoanPPMT_MODE") == null ? "" : desc("SELECT PaymentModeDesc FROM paymentmode WHERE PaymentModeID = ?", loan.get("LoanPPMT_MODE"));
        return new DisclosureStatementPdf.Header(print.coopName(str(o.get("ACRONYM"))), str(o.get("BranchesDesc")), str(o.get("Address")),
            String.format("%04d-%07d%s", branch, clientId, chk), borrower, String.join(", ", parts), String.format("%02d%02d-%08d", LOAN_CLASS, type, ref),
            str(loan.get("SLTypeM_DESC")), docNo, released, mode, term);
    }

    private Map<String, Object> first(String sql, Object... args) {
        List<Map<String, Object>> r = jdbc.queryForList(sql, args);
        return r.isEmpty() ? Map.of() : r.get(0);
    }

    private String desc(String sql, Object... args) {
        List<String> r = jdbc.query(sql, (rs, i) -> rs.getString(1), args);
        return r.isEmpty() || r.get(0) == null ? "" : r.get(0).trim();
    }

    private static int num(Object o) { return ((Number) o).intValue(); }

    private static Integer integer(Object o) { return o == null ? null : ((Number) o).intValue(); }

    private static String str(Object o) { return o == null ? "" : String.valueOf(o).trim(); }
}

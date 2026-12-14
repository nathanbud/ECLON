package ph.coop.core.loan;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDateTime;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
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
    private final LoanDisclosures disclosures;
    private final Clock clock;

    private final ph.coop.core.config.Policies policies;

    LoanDisclosureController(JdbcTemplate jdbc, LoanApplicationWorkflowController workflow, LoanDisclosures disclosures, Clock clock, ph.coop.core.config.Policies policies) {
        this.policies = policies;
        this.jdbc = jdbc;
        this.workflow = workflow;
        this.disclosures = disclosures;
        this.clock = clock;
    }

    /** The statement's figures and who it is about. */
    record Statement(DisclosureStatementPdf.Header header, TruthInLending.Disclosure disclosure, int clientId) {}

    @GetMapping("/{id}/disclosure/pdf")
    ResponseEntity<byte[]> pdf(@PathVariable long id, Authentication auth) {
        int branch = workflow.workBranch(auth.getName());
        Statement st = statement(branch, id);
        LocalDateTime now = LocalDateTime.now(clock);
        byte[] pdf = DisclosureStatementPdf.pdf(st.header(), st.disclosure(), policies.value(ph.coop.core.config.Policies.LOAN_PREPAYMENT_TERMS), auth.getName(), now);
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
        return disclosures.statement(branch, id);
    }
}

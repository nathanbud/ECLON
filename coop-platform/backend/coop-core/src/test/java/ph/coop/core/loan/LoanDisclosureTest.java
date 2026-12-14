package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

/** The disclosure statement of a saved application read from the database: its figures agree with what the application saved, and it prints. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
class LoanDisclosureTest {

    @Autowired LoanDisclosureController disclosure;
    @Autowired JdbcTemplate jdbc;

    @Test void theStatementAgreesWithTheSavedApplicationAndPrints() throws java.io.IOException {
        List<Map<String, Object>> apps = jdbc.queryForList("""
                SELECT a.BR_CODE, a.ID, l.LoanPAMT FROM loanapp a
                JOIN loan l ON l.LoanBR_CODE = a.BR_CODE AND l.LoanSLC_CODE = 12 AND l.LoanSLT_CODE = a.SLT_CODE AND l.LoanREF_NO = a.REF_NO
                WHERE EXISTS (SELECT 1 FROM loandeduc d WHERE d.BR_CODE = a.BR_CODE AND d.LOANAPPID = a.ID AND d.AMT > 0)
                  AND EXISTS (SELECT 1 FROM amortsched s WHERE s.BR_CODE = a.BR_CODE AND s.SLC_CODE = 12 AND s.SLT_CODE = a.SLT_CODE AND s.REF_NO = a.REF_NO AND s.INTDUE > 0)
                ORDER BY a.ID DESC LIMIT 1""");
        Assumptions.assumeFalse(apps.isEmpty(), "no saved application with deductions and a schedule on this database");
        int branch = ((Number) apps.get(0).get("BR_CODE")).intValue();
        long id = ((Number) apps.get(0).get("ID")).longValue();
        BigDecimal deducted = jdbc.queryForObject("SELECT COALESCE(SUM(AMT), 0) FROM loandeduc WHERE BR_CODE = ? AND LOANAPPID = ?", BigDecimal.class, branch, id);

        var st = disclosure.statement(branch, id);
        var d = st.disclosure();
        assertEquals(0, ((BigDecimal) apps.get(0).get("LoanPAMT")).compareTo(d.loanAmount()));
        assertEquals(0, deducted.compareTo(d.totalDeductions()), "every saved deduction is on the statement, as a charge or not");
        assertEquals(0, d.loanAmount().subtract(deducted).compareTo(d.netProceeds()));
        assertEquals(0, d.interest().add(d.chargesDeducted()).compareTo(d.financeCharge()));
        assertNotNull(d.effectiveYearly());
        assertTrue(d.effectiveYearly().compareTo(d.contractualRate().subtract(new BigDecimal("1"))) >= 0, "the true cost is not below the contractual rate: " + d.effectiveYearly());
        assertTrue(st.header().loanNo().startsWith("12"));

        byte[] pdf = DisclosureStatementPdf.pdf(st.header(), d, "tester", LocalDateTime.of(2026, 12, 12, 10, 0));
        assertTrue(pdf.length > 1000 && new String(pdf, 0, 4).equals("%PDF"));
        // item 8, paying ahead, from the policy; the statement stays on one page
        byte[] own = DisclosureStatementPdf.pdf(st.header(), d, "No fee for paying ahead.", "tester", LocalDateTime.of(2026, 12, 12, 10, 0));
        com.lowagie.text.pdf.PdfReader reader = new com.lowagie.text.pdf.PdfReader(own);
        assertTrue(reader.getNumberOfPages() == 1, "one page");
        String text = new com.lowagie.text.pdf.parser.PdfTextExtractor(reader).getTextFromPage(1);
        assertTrue(text.contains("PREPAYMENT") && text.contains("No fee for paying ahead."), text);
    }

    @Test void anApplicationThatIsNotThereIsRefused() {
        ResponseStatusException e = org.junit.jupiter.api.Assertions.assertThrows(ResponseStatusException.class, () -> disclosure.statement(1, -42));
        assertTrue(e.getReason().contains("No such loan application"));
    }
}

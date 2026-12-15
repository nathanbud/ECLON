package ph.coop.cic.cic;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;
import ph.coop.cic.imports.ImportController;
import ph.coop.cic.members.MemberController;

/**
 * Two months sent one after the other. November is submitted and its loans kept in the history; December's import has one loan paid off before November's cut-off (the old
 * rule, paid off since the last batch, would have missed it), one loan left out of the export, and one loan the CIC was already told is closed. Rolled back.
 */
@SpringBootTest
@ActiveProfiles("test")
@EnabledIfEnvironmentVariable(named = "CIC_DB_PASSWORD", matches = ".+")
@Transactional
class LoanHistoryTest {

    @Autowired CicController cic;
    @Autowired ImportController imports;
    @Autowired MemberController members;
    @Autowired JdbcTemplate jdbc;

    private final Authentication officer = new TestingAuthenticationToken("officer", "x", "ROLE_CIC_OFFICER");

    @BeforeEach
    void ready() {
        SecurityContextHolder.getContext().setAuthentication(officer);
        jdbc.update("UPDATE cic_setting SET value = 'CO008840' WHERE key = 'provider_code'");
        jdbc.update("UPDATE cic_setting SET value = 'true' WHERE key = 'mapping_confirmed'");
    }

    private static byte[] sample(String name) throws Exception {
        return Files.readAllBytes(Path.of("../samples", name));
    }

    private long importFile(String cutOff, byte[] loans) throws Exception {
        Map<String, Object> r = imports.upload(cutOff, null, new MockMultipartFile("borrowers", "borrowers.csv", "text/csv", sample("borrowers.csv")),
            new MockMultipartFile("loans", "loans.csv", "text/csv", loans), "test", officer);
        assertEquals(true, r.get("imported"), r.toString());
        return ((Number) ((Map<?, ?>) r.get("import")).get("id")).longValue();
    }

    private long sendBatch(String cutOff) {
        long id = ((Number) cic.create(new CicController.NewBatch("Standard", cutOff, "1.0", "test"), officer).get("id")).longValue();
        cic.generate(id, 0, officer);
        return id;
    }

    private List<String> contracts(long batch) {
        return jdbc.queryForList("SELECT contract_no FROM cic_record WHERE batch_id = ? AND record_type <> 'ID' ORDER BY contract_no", String.class, batch);
    }

    @Test
    void theNextBatchClosesWhatTheCicStillHasOpenAndPointsOutLoansMissingFromTheImport() throws Exception {
        importFile("2025-11-30", sample("loans.csv"));
        long nov = sendBatch("2025-11-30");
        cic.approve(nov, new CicController.Approval(true, "ok"), officer);
        cic.submit(nov, new CicController.Submission("CIC-NOV"), officer);
        Map<String, String> kept = Map.copyOf(jdbc.query("SELECT contract_no, standing FROM cic_loan_history WHERE batch_id = ?",
            (rs) -> { Map<String, String> m = new java.util.HashMap<>(); while (rs.next()) m.put(rs.getString(1), rs.getString(2)); return m; }, nov));
        assertEquals(contracts(nov).size(), kept.size(), "every loan the batch carried is kept");
        assertEquals("CLOSED", kept.get("0112210000004100"), "the loan paid off in November went closed");
        assertEquals("OPEN", kept.get("0112210000004321"));

        String[] lines = new String(sample("loans.csv"), StandardCharsets.UTF_8).split("\r?\n");
        StringBuilder dec = new StringBuilder(lines[0]).append('\n');
        for (String l : lines) {
            if (l.contains(",4321,")) dec.append("1,100001,21,Regular loan,4321,15,\"50,000.00\",2025-03-01,2027-03-01,Monthly,0,,2025-11-20,30123.50,2025-11-20,24,2800.00,2025-04-01,,,0,0,0,0\n");
            else if (l.contains(",4322,") || l.contains(",4100,")) dec.append(l).append('\n');
            // the emergency loan (ref 77) is left out of December's export
        }
        long decImport = importFile("2025-12-31", dec.toString().getBytes(StandardCharsets.UTF_8));
        long december = sendBatch("2025-12-31");
        assertEquals(List.of("0112210000004321", "0112210000004322"), contracts(december),
            "4321, paid off before November's cut-off, goes closed because the CIC still has it open; 4100, already sent closed, does not go again");
        List<String> warnings = jdbc.queryForList("SELECT message FROM cic_validation WHERE batch_id = ? AND record_id IS NULL AND field = 'Loans'", String.class, december);
        assertEquals(1, warnings.size(), warnings.toString());
        assertTrue(warnings.get(0).contains("ref 77") && warnings.get(0).contains("not in this import"), warnings.get(0));

        Map<String, Object> m = members.member(1, 100002, decImport);
        @SuppressWarnings("unchecked") List<Map<String, Object>> missing = (List<Map<String, Object>>) m.get("missing");
        assertEquals(1, missing.size(), "the member shows the loan the CIC still has open");
        assertEquals(77L, ((Number) missing.get(0).get("reference_no")).longValue());
        @SuppressWarnings("unchecked") List<Map<String, Object>> loans = (List<Map<String, Object>>) m.get("loans");
        @SuppressWarnings("unchecked") List<Map<String, Object>> history = (List<Map<String, Object>>) loans.get(0).get("history");
        assertEquals(1, history.size(), "the loan's history: November as sent");
        // last: the refused change ends the transaction
        assertThrows(Exception.class, () -> jdbc.update("UPDATE cic_loan_history SET balance = 0"), "the history is insert-only");
    }
}

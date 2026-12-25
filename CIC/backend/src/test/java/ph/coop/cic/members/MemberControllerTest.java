package ph.coop.cic.members;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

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
import org.springframework.web.server.ResponseStatusException;
import ph.coop.cic.cic.CicController;
import ph.coop.cic.imports.ImportController;

/** The member listing and one member's loans, from the sample import, with what a batch carried about them. Rolled back. */
@SpringBootTest
@ActiveProfiles("test")
@EnabledIfEnvironmentVariable(named = "CIC_DB_PASSWORD", matches = ".+")
@Transactional
class MemberControllerTest {

    @Autowired MemberController members;
    @Autowired ImportController imports;
    @Autowired CicController cic;
    @Autowired JdbcTemplate jdbc;

    private final Authentication officer = new TestingAuthenticationToken("officer", "x", "ROLE_CIC_OFFICER");

    @BeforeEach
    void ready() {
        SecurityContextHolder.getContext().setAuthentication(officer);
        jdbc.update("UPDATE cic_setting SET value = 'CO008840' WHERE key = 'provider_code'");
    }

    private long importSamples() throws Exception {
        Map<String, Object> r = imports.upload("2025-11-30", null, file("borrowers", "borrowers.csv"), file("loans", "loans.csv"), "test", officer);
        assertEquals(true, r.get("imported"), r.toString());
        return ((Number) ((Map<?, ?>) r.get("import")).get("id")).longValue();
    }

    private static MockMultipartFile file(String part, String name) throws Exception {
        return new MockMultipartFile(part, name, "text/csv", Files.readAllBytes(Path.of("../samples", name)));
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> items(Map<String, Object> page) {
        return (List<Map<String, Object>>) page.get("items");
    }

    @Test
    void listsTheImportsMembersWithTheirLoansSummed() throws Exception {
        long id = importSamples();
        Map<String, Object> all = members.list(id, null, "all", 0, 50);
        assertEquals(3L, all.get("total"));
        List<Map<String, Object>> rows = items(all);
        assertEquals(List.of("Bautista", "Dela Cruz", "Garcia"), rows.stream().map((r) -> r.get("last_name")).toList(), "by last name");
        assertEquals(2L, ((Number) rows.get(0).get("loans")).longValue());

        assertEquals(1L, members.list(id, "juana", "all", 0, 50).get("total"), "a first name finds the member");
        assertEquals(1L, members.list(id, "dela cruz, juana", "all", 0, 50).get("total"), "last name, first name");
        assertEquals(1L, members.list(id, "100002", "all", 0, 50).get("total"), "the member number");
        assertEquals(0L, members.list(id, "nobody", "all", 0, 50).get("total"));
        long open = (Long) members.list(id, null, "open", 0, 50).get("total");
        assertTrue(open >= 1 && open < 3, "the member whose only loan is paid off has no open loan: " + open);
    }

    @Test
    void oneMembersLoansCarryTheirCicContractNumberAndTheBatchesThatSentThem() throws Exception {
        long id = importSamples();
        Map<String, Object> before = members.member(1, 100003, id);
        assertEquals("01000100003", before.get("subject_key"));
        @SuppressWarnings("unchecked") List<Map<String, Object>> loans = (List<Map<String, Object>>) before.get("loans");
        assertEquals(1, loans.size());
        assertEquals("0112210000004100", loans.get(0).get("contract_no"));
        assertEquals(null, loans.get(0).get("last_sent"), "no batch yet");
        assertEquals(List.of(), before.get("batches"));

        // a detail the CIC needs is missing, so the check has something to say
        jdbc.update("UPDATE cic_import_borrower SET mobile = NULL WHERE import_id = ? AND member_no = 100003", id);
        long batch = ((Number) cic.create(new CicController.NewBatch("Standard", "2025-11-30", "1.0", "test"), officer).get("id")).longValue();
        cic.generate(batch, 0, officer);
        Map<String, Object> after = members.member(1, 100003, id);
        @SuppressWarnings("unchecked") List<Map<String, Object>> sent = (List<Map<String, Object>>) after.get("batches");
        assertEquals(1, sent.size());
        assertNotNull(sent.get(0).get("subject_status"));
        @SuppressWarnings("unchecked") Map<String, Object> last = (Map<String, Object>) ((List<Map<String, Object>>) after.get("loans")).get(0).get("last_sent");
        assertNotNull(last, "the paid-off loan went in the batch");

        List<Map<String, Object>> found = cic.findings(batch, null).stream().filter((f) -> f.get("record_id") != null).toList();
        assertTrue(!found.isEmpty(), "the sample has findings about records");
        for (Map<String, Object> f : found) {
            assertNotNull(f.get("member_no"), "a finding names the member: " + f);
            assertNotNull(f.get("member_name"), "and their name: " + f);
        }

        var e = assertThrows(ResponseStatusException.class, () -> members.member(1, 999999, id));
        assertTrue(e.getReason().contains("is not in import"), e.getReason());
    }
}

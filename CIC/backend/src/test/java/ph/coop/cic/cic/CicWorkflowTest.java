package ph.coop.cic.cic;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipInputStream;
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
import ph.coop.cic.imports.ImportController;

/** Import the sample files, then one CIC officer takes a batch through every step; the file is encrypted to a test CIC key and opened again. Rolled back. */
@SpringBootTest
@ActiveProfiles("test")
@EnabledIfEnvironmentVariable(named = "CIC_DB_PASSWORD", matches = ".+")
@Transactional
class CicWorkflowTest {

    @Autowired CicController cic;
    @Autowired ImportController imports;
    @Autowired JdbcTemplate jdbc;

    private final Authentication officer = new TestingAuthenticationToken("officer", "x", "ROLE_CIC_OFFICER");
    private final Authentication admin = new TestingAuthenticationToken("boss", "x", "ROLE_ADMIN");

    @BeforeEach
    void ready() {
        SecurityContextHolder.getContext().setAuthentication(officer);
        jdbc.update("UPDATE cic_setting SET value = 'CO008840' WHERE key = 'provider_code'");
        jdbc.update("UPDATE cic_setting SET value = 'true' WHERE key = 'mapping_confirmed'");
        jdbc.update("UPDATE cic_key SET active = false WHERE active");
    }

    private static MockMultipartFile file(String part, String name) throws Exception {
        return new MockMultipartFile(part, name, "text/csv", Files.readAllBytes(Path.of("../samples", name)));
    }

    private Map<String, Object> importSamples() throws Exception {
        return imports.upload("2025-11-30", null, file("borrowers", "borrowers.csv"), file("loans", "loans.csv"), "test", officer);
    }

    private long batch() {
        return ((Number) cic.create(new CicController.NewBatch("Standard", "2025-11-30", "1.0", "test"), officer).get("id")).longValue();
    }

    static String unzip(byte[] zip) throws Exception {
        try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(zip))) {
            assertTrue(z.getNextEntry().getName().endsWith(".txt"));
            return new String(z.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    @Test
    void onlyADraftWithoutRecordsIsDeleted() throws Exception {
        long draft = batch();
        assertThrows(ResponseStatusException.class, () -> cic.remove(draft, new CicController.Removal(" "), officer), "a reason");
        String ref = String.valueOf(cic.remove(draft, new CicController.Removal("made twice"), officer).get("removed"));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM cic_batch WHERE id = ?", Integer.class, draft));
        assertEquals("made twice", jdbc.queryForObject("SELECT reason FROM cic_audit_log WHERE action = 'cic.batch.deleted' AND entity_ref = ?", String.class, ref));

        importSamples();
        long made = batch();
        cic.generate(made, 0, officer);
        var e = assertThrows(ResponseStatusException.class, () -> cic.remove(made, new CicController.Removal("no"), officer));
        assertTrue(e.getReason().contains("already has records"), e.getReason());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM cic_batch WHERE id = ?", Integer.class, made));
    }

    @Test
    void withoutAnImportOfTheCutOffThereIsNothingToGenerate() {
        long id = batch();
        var e = assertThrows(ResponseStatusException.class, () -> cic.generate(id, 0, officer));
        assertTrue(e.getReason().contains("Import the cooperative's file"), e.getReason());
    }

    @Test
    void aFileWithProblemsIsNotImported() {
        long before = jdbc.queryForObject("SELECT COUNT(*) FROM cic_import", Long.class);
        var r = imports.upload("2025-11-30", null, new MockMultipartFile("borrowers", "b.csv", "text/csv", "branch,member_no\n1,x\n".getBytes()),
            new MockMultipartFile("loans", "l.csv", "text/csv", "branch\n1\n".getBytes()), null, officer);
        assertEquals(false, r.get("imported"));
        assertEquals(before, jdbc.queryForObject("SELECT COUNT(*) FROM cic_import", Long.class));
    }

    @Test
    void oneOfficerTakesTheBatchThroughEveryStepAndEachIsAudited() throws Exception {
        Map<String, Object> imp = importSamples();
        assertEquals(true, imp.get("imported"), imp.toString());
        long id = batch();
        Map<String, Object> made = cic.generate(id, 0, officer);
        assertEquals("VALIDATED", made.get("status"));
        assertEquals(3L, ((Number) made.get("subjects")).longValue());
        assertEquals(3L, ((Number) made.get("installment_contracts")).longValue(), "two open and one paid off");
        assertEquals(1L, ((Number) made.get("other_contracts")).longValue(), "the lump-sum loan");
        assertTrue(String.valueOf(made.get("importRef")).startsWith("IMP-"));

        String preview = unzip(cic.file(id, false, officer).getBody());
        List<String> lines = List.of(preview.split("\r\n", -1));
        assertTrue(lines.get(0).startsWith("HD|CO008840|30112025|"));
        assertEquals("FT|CO008840|30112025|7", lines.get(lines.size() - 1));
        assertTrue(lines.stream().anyMatch((l) -> l.startsWith("CI|") && l.contains("|0112210000004100|") && l.contains("|CL|")), "the paid-off loan goes closed");
        String[] late = lines.stream().filter((l) -> l.contains("|0112210000004322|")).findFirst().orElseThrow().split("\\|", -1);
        assertEquals("9450", late[Csdf.col("AF") - 1], "9,000 of principal and 450 of unpaid interest and fees");
        assertEquals("5850", late[Csdf.col("AH") - 1], "5,400 past due and the same 450");
        assertTrue(lines.stream().anyMatch((l) -> l.startsWith("CN|") && l.contains("|46|")));

        var excel = cic.excel(id, officer);
        assertTrue(excel.getHeaders().getFirst("Content-Disposition").matches(".*PREVIEW_CO008840_CSDF_\\d{14}\\.xlsx\"$"), "named like the file, a preview before it is final");
        try (var wb = new org.apache.poi.xssf.usermodel.XSSFWorkbook(new ByteArrayInputStream(excel.getBody()))) {
            assertEquals(List.of("Summary", "Borrowers", "Loans", "Findings", "template"), java.util.stream.IntStream.range(0, wb.getNumberOfSheets()).mapToObj(wb::getSheetName).toList());
            assertEquals(3, wb.getSheet("Borrowers").getLastRowNum(), "a row per ID record");
            assertEquals(4, wb.getSheet("Loans").getLastRowNum(), "a row per CI and CN record");
            assertEquals("Dela Cruz", wb.getSheet("Borrowers").getRow(1).getCell(5).getStringCellValue(), "names from the import, in member number order");
            var template = wb.getSheet("template");
            assertEquals("Provider Code", template.getRow(0).getCell(1).getStringCellValue(), "laid out like the CIC's own template: names, then records");
            assertEquals("HD", template.getRow(1).getCell(0).getStringCellValue());
            assertEquals("First Name", template.getRow(3).getCell(6).getStringCellValue());
            assertEquals("ID", template.getRow(4).getCell(0).getStringCellValue());
            assertEquals(lines.size() + 5 + 4, template.getLastRowNum() + 1, "the file's lines, a row of names for each of the 5 kinds and an empty row between them");
        }

        if (((Number) made.get("errors")).intValue() > 0) assertThrows(ResponseStatusException.class, () -> cic.approve(id, new CicController.Approval(false, null), officer));
        assertEquals("APPROVED", cic.approve(id, new CicController.Approval(true, "ok"), officer).get("status"));
        assertThrows(ResponseStatusException.class, () -> cic.file(id, true, officer), "no key yet");

        var ring = CicPgpTest.keyRing("CIC Test <cic-test@example.invalid>", new java.util.Date(), 0);
        String pub = CicPgpTest.armored(ring.generatePublicKeyRing());
        SecurityContextHolder.getContext().setAuthentication(admin);
        assertEquals(true, cic.setKey(new CicController.KeyIn(pub), admin).get("ready"));
        SecurityContextHolder.getContext().setAuthentication(officer);
        var gpg = cic.file(id, true, officer);
        assertTrue(gpg.getHeaders().getFirst("Content-Disposition").endsWith(".zip.gpg\""));
        assertFalse(new String(gpg.getBody(), StandardCharsets.ISO_8859_1).contains("CO008840"), "nothing readable in the encrypted file");

        var sent = cic.submit(id, officer);
        assertEquals("SUBMITTED", sent.get("status"));
        String[] lines2 = unzip(cic.file(id, false, officer).getBody()).split("\r\n");
        for (String type : new String[] {"ID", "CI", "CN"}) {
            assertEquals(java.util.Arrays.stream(lines2).filter((l) -> l.startsWith(type + "|")).count(), ((Map<?, ?>) sent.get("inFile")).get(type), type + " records for the transmittal");
        }
        assertEquals("DRAFT", cic.correction(id, officer).get("status"));
        for (String action : new String[] {"import.created", "cic.batch.generated", "cic.batch.validated", "cic.batch.approved", "cic.key.set", "cic.file.downloaded",
            "cic.batch.submitted", "cic.batch.correction"}) {
            Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM cic_audit_log WHERE action = ?", Integer.class, action);
            assertTrue(n != null && n > 0, action + " is audited");
        }
        assertThrows(Exception.class, () -> jdbc.update("DELETE FROM cic_audit_log"), "the audit log is insert-only");
    }

    @Test
    void aWrongProviderCodeMakesNoSubmissionAndNoFinalFile() throws Exception {
        importSamples();
        long id = batch();
        cic.generate(id, 0, officer);
        jdbc.update("UPDATE cic_batch SET provider_code = 'COOO' WHERE id = ?", id);
        assertThrows(ResponseStatusException.class, () -> cic.approve(id, new CicController.Approval(true, null), officer));
        jdbc.update("UPDATE cic_setting SET value = 'COOO' WHERE key = 'provider_code'");
        assertThrows(ResponseStatusException.class, this::batch);
    }

    @Test
    void theMappingMustBeConfirmedBeforeTheFileIsFinal() throws Exception {
        importSamples();
        jdbc.update("UPDATE cic_setting SET value = 'false' WHERE key = 'mapping_confirmed'");
        long id = batch();
        cic.generate(id, 0, officer);
        assertThrows(ResponseStatusException.class, () -> cic.approve(id, new CicController.Approval(true, null), officer));
    }
}

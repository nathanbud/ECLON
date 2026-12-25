package ph.coop.core.cic;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.time.LocalDate;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** The whole CIC workflow with the mapping treated as confirmed: generate, made final by the same person, file, Generate File (submit), correction. Rolled back. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false", "coop.audit.seal.enabled=false", "coop.cic.mapping-confirmed=true"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class CicWorkflowTest {

    @Autowired CicController cic;
    @Autowired JdbcTemplate jdbc;
    @Autowired ph.coop.core.db.Db db;

    private final Authentication maker = new TestingAuthenticationToken("acct", "x", "ROLE_ACCOUNTANT");
    private final Authentication checker = new TestingAuthenticationToken("boss", "x", "ROLE_ADMIN");

    @BeforeEach
    void ready() {
        assumeTrue(db.tableExists("ecis_cic_record"), "V052 has not been applied");
        SecurityContextHolder.getContext().setAuthentication(maker);
        jdbc.update("DELETE FROM ecis_setting WHERE setting_key = ?", ph.coop.core.config.Policies.CIC_PROVIDER_CODE);
        jdbc.update("INSERT INTO ecis_setting (setting_key, setting_value, updated_by, updated_at) VALUES (?, ?, 'test', CURRENT_TIMESTAMP)",
            ph.coop.core.config.Policies.CIC_PROVIDER_CODE, "CO008840");
    }

    private long batch() {
        return ((Number) cic.create(new CicController.NewBatch("Standard", LocalDate.of(2024, 12, 31).toString(), "1.0", "test"), maker).get("id")).longValue();
    }

    private static String status(Map<String, Object> b) {
        return String.valueOf(b.get("status"));
    }

    @Test
    void onePersonTakesTheBatchThroughEveryStepAndEachIsAudited() throws Exception {
        long id = batch();
        assertEquals("VALIDATED", status(cic.generate(id, 40, maker)));
        assertThrows(ResponseStatusException.class, () -> cic.submit(id, maker), "not final yet");
        // the person who made the batch makes it final themselves (owner's choice 2026-12-11)
        Map<String, Object> made = cic.approve(id, new CicController.Approval(true, "ok"), maker);
        assertEquals("APPROVED", status(made));
        assertEquals(maker.getName(), made.get("approved_by"));
        assertThrows(ResponseStatusException.class, () -> cic.generate(id, 40, maker), "a final batch is not rebuilt");
        var file = cic.file(id, false, maker);
        assertTrue(!file.getHeaders().getFirst("Content-Disposition").contains("PREVIEW_"));
        if (db.tableExists("ecis_cic_key")) encryptedForTheCic(id, file.getBody());
        Map<String, Object> sent = cic.submit(id, maker);
        assertEquals("SUBMITTED", status(sent));
        String[] lines = CicControllerTest.unzip(file.getBody()).split("\r\n");
        for (String type : new String[] {"ID", "CI", "CN"}) {
            assertEquals(java.util.Arrays.stream(lines).filter((l) -> l.startsWith(type + "|")).count(), ((Number) ((Map<?, ?>) sent.get("inFile")).get(type)).longValue(), type + " records for the transmittal");
        }
        assertThrows(ResponseStatusException.class, () -> cic.submit(id, maker), "Generate File is the last step, done once");
        Map<String, Object> fix = cic.correction(id, maker);
        assertEquals("DRAFT", status(fix));
        assertEquals(1, ((Number) fix.get("submission_type")).intValue());
        assertEquals(id, ((Number) fix.get("corrects_batch_id")).longValue());
        for (String action : new String[] {"cic.batch.generated", "cic.batch.validated", "cic.batch.approved", "cic.file.downloaded", "cic.batch.submitted", "cic.batch.correction"}) {
            Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = ?", Integer.class, action);
            assertTrue(n != null && n > 0, action + " is audited");
        }
    }

    @Test
    void aWrongProviderCodeMakesNoBatchAndNoFinalFile() {
        long id = batch();
        cic.generate(id, 5, maker);
        jdbc.update("UPDATE ecis_cic_batch SET provider_code = 'COOO' WHERE id = ?", id);
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> cic.approve(id, new CicController.Approval(true, null), maker));
        assertTrue(e.getReason().contains("COOO"), e.getReason());
        jdbc.update("UPDATE ecis_setting SET setting_value = 'COOO' WHERE setting_key = ?", ph.coop.core.config.Policies.CIC_PROVIDER_CODE);
        assertThrows(ResponseStatusException.class, this::batch);
    }

    /** The file sent: the same zip, encrypted to the CIC key an administrator set; refused before a key is set, and for a preview. */
    private void encryptedForTheCic(long id, byte[] zip) throws Exception {
        jdbc.update("UPDATE ecis_cic_key SET active = false WHERE active");
        assertThrows(ResponseStatusException.class, () -> cic.file(id, true, maker), "no key yet");
        var ring = CicPgpTest.keyRing("CIC Test <cic-test@example.invalid>", new java.util.Date(), 0);
        String pub = CicPgpTest.armored(ring.generatePublicKeyRing());
        assertThrows(org.springframework.security.access.AccessDeniedException.class, () -> cic.setKey(new CicController.KeyIn(pub), maker), "only an administrator sets the key");
        SecurityContextHolder.getContext().setAuthentication(checker);
        Map<String, Object> k = cic.setKey(new CicController.KeyIn(pub), checker);
        assertEquals(true, k.get("ready"));
        assertEquals(49, String.valueOf(k.get("fingerprint")).length());
        assertThrows(ResponseStatusException.class, () -> cic.setKey(new CicController.KeyIn("not a key"), checker));
        assertThrows(ResponseStatusException.class, () -> cic.setKey(new CicController.KeyIn(pub), checker), "the same key again");
        SecurityContextHolder.getContext().setAuthentication(maker);
        var gpg = cic.file(id, true, maker);
        String name = gpg.getHeaders().getFirst("Content-Disposition");
        assertTrue(name.contains("CO008840_CSDF_") && name.endsWith(".zip.gpg\""), name);
        var f = new org.bouncycastle.openpgp.bc.BcPGPObjectFactory(org.bouncycastle.openpgp.PGPUtil.getDecoderStream(new java.io.ByteArrayInputStream(gpg.getBody())));
        Object o = f.nextObject();
        var list = o instanceof org.bouncycastle.openpgp.PGPEncryptedDataList l ? l : (org.bouncycastle.openpgp.PGPEncryptedDataList) f.nextObject();
        var ed = (org.bouncycastle.openpgp.PGPPublicKeyEncryptedData) list.get(0);
        var priv = ring.generateSecretKeyRing().getSecretKey(ed.getKeyID()).extractPrivateKey(
            new org.bouncycastle.openpgp.operator.bc.BcPBESecretKeyDecryptorBuilder(new org.bouncycastle.openpgp.operator.bc.BcPGPDigestCalculatorProvider()).build("test only".toCharArray()));
        var lit = (org.bouncycastle.openpgp.PGPLiteralData) new org.bouncycastle.openpgp.bc.BcPGPObjectFactory(ed.getDataStream(new org.bouncycastle.openpgp.operator.bc.BcPublicKeyDataDecryptorFactory(priv))).nextObject();
        assertEquals(CicControllerTest.unzip(zip), CicControllerTest.unzip(lit.getInputStream().readAllBytes()), "the CIC opens the same file");
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'cic.key.set'", Integer.class);
        assertTrue(n != null && n > 0);
    }
}

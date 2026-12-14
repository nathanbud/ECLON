package ph.coop.core.cic;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Date;
import org.bouncycastle.bcpg.ArmoredOutputStream;
import org.bouncycastle.bcpg.HashAlgorithmTags;
import org.bouncycastle.bcpg.SymmetricKeyAlgorithmTags;
import org.bouncycastle.bcpg.sig.KeyFlags;
import org.bouncycastle.crypto.generators.RSAKeyPairGenerator;
import org.bouncycastle.crypto.params.RSAKeyGenerationParameters;
import org.bouncycastle.openpgp.PGPEncryptedDataList;
import org.bouncycastle.openpgp.PGPKeyPair;
import org.bouncycastle.openpgp.PGPKeyRingGenerator;
import org.bouncycastle.openpgp.PGPLiteralData;
import org.bouncycastle.openpgp.PGPPublicKey;
import org.bouncycastle.openpgp.PGPPublicKeyEncryptedData;
import org.bouncycastle.openpgp.PGPSecretKeyRing;
import org.bouncycastle.openpgp.PGPSignature;
import org.bouncycastle.openpgp.PGPSignatureSubpacketGenerator;
import org.bouncycastle.openpgp.PGPUtil;
import org.bouncycastle.openpgp.bc.BcPGPObjectFactory;
import org.bouncycastle.openpgp.operator.PGPDigestCalculator;
import org.bouncycastle.openpgp.operator.bc.BcPBESecretKeyDecryptorBuilder;
import org.bouncycastle.openpgp.operator.bc.BcPBESecretKeyEncryptorBuilder;
import org.bouncycastle.openpgp.operator.bc.BcPGPContentSignerBuilder;
import org.bouncycastle.openpgp.operator.bc.BcPGPDigestCalculatorProvider;
import org.bouncycastle.openpgp.operator.bc.BcPGPKeyPair;
import org.bouncycastle.openpgp.operator.bc.BcPublicKeyDataDecryptorFactory;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** Encrypting the CIC file to a public key, checked by decrypting it with the matching private key (made here, as the CIC's would be). */
class CicPgpTest {

    private static final char[] PASS = "test only".toCharArray();
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 11);
    private static PGPKeyRingGenerator gen;
    private static String publicKey;
    private static String expiredKey;

    /** A main signing key and an encryption subkey, as GnuPG and Kleopatra make them; {@code validDays} 0 for no expiry. */
    public static PGPKeyRingGenerator keyRing(String id, Date created, long validSeconds) throws Exception {
        RSAKeyPairGenerator kpg = new RSAKeyPairGenerator();
        kpg.init(new RSAKeyGenerationParameters(BigInteger.valueOf(0x10001), new SecureRandom(), 2048, 12));
        PGPKeyPair master = new BcPGPKeyPair(PGPPublicKey.RSA_GENERAL, kpg.generateKeyPair(), created);
        PGPKeyPair sub = new BcPGPKeyPair(PGPPublicKey.RSA_GENERAL, kpg.generateKeyPair(), created);
        PGPDigestCalculator sha1 = new BcPGPDigestCalculatorProvider().get(HashAlgorithmTags.SHA1);
        PGPSignatureSubpacketGenerator sign = new PGPSignatureSubpacketGenerator();
        sign.setKeyFlags(false, KeyFlags.SIGN_DATA | KeyFlags.CERTIFY_OTHER);
        if (validSeconds > 0) sign.setKeyExpirationTime(false, validSeconds);
        PGPSignatureSubpacketGenerator enc = new PGPSignatureSubpacketGenerator();
        enc.setKeyFlags(false, KeyFlags.ENCRYPT_COMMS | KeyFlags.ENCRYPT_STORAGE);
        PGPKeyRingGenerator g = new PGPKeyRingGenerator(PGPSignature.POSITIVE_CERTIFICATION, master, id, sha1, sign.generate(), null,
            new BcPGPContentSignerBuilder(PGPPublicKey.RSA_GENERAL, HashAlgorithmTags.SHA256),
            new BcPBESecretKeyEncryptorBuilder(SymmetricKeyAlgorithmTags.AES_256, sha1).build(PASS));
        g.addSubKey(sub, enc.generate(), null);
        return g;
    }

    static String armored(org.bouncycastle.openpgp.PGPKeyRing ring) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        try (ArmoredOutputStream a = new ArmoredOutputStream(b)) {
            ring.encode(a);
        }
        return b.toString(StandardCharsets.US_ASCII);
    }

    @BeforeAll
    static void keys() throws Exception {
        gen = keyRing("CIC Test <cic-test@example.invalid>", new Date(), 0);
        publicKey = armored(gen.generatePublicKeyRing());
        Date longAgo = Date.from(LocalDate.of(2020, 1, 1).atStartOfDay(ZoneId.systemDefault()).toInstant());
        expiredKey = armored(keyRing("Old <old@example.invalid>", longAgo, 365L * 86400).generatePublicKeyRing());
    }

    private static byte[] decrypt(byte[] message, PGPSecretKeyRing secret) throws Exception {
        BcPGPObjectFactory f = new BcPGPObjectFactory(PGPUtil.getDecoderStream(new ByteArrayInputStream(message)));
        Object o = f.nextObject();
        PGPEncryptedDataList list = o instanceof PGPEncryptedDataList l ? l : (PGPEncryptedDataList) f.nextObject();
        PGPPublicKeyEncryptedData ed = (PGPPublicKeyEncryptedData) list.get(0);
        var priv = secret.getSecretKey(ed.getKeyID()).extractPrivateKey(new BcPBESecretKeyDecryptorBuilder(new BcPGPDigestCalculatorProvider()).build(PASS));
        assertTrue(ed.isIntegrityProtected());
        BcPGPObjectFactory inner = new BcPGPObjectFactory(ed.getDataStream(new BcPublicKeyDataDecryptorFactory(priv)));
        PGPLiteralData lit = (PGPLiteralData) inner.nextObject();
        assertEquals("CO008840_CSDF_20241231120000.zip", lit.getFileName(), "decrypting gives back the zip by its name, as Kleopatra does");
        byte[] out = lit.getInputStream().readAllBytes();
        assertTrue(ed.verify(), "the integrity check passes");
        return out;
    }

    @Test
    void theFileComesBackOnlyWithTheMatchingPrivateKey() throws Exception {
        byte[] zip = "PK... the submission zip".getBytes(StandardCharsets.UTF_8);
        byte[] gpg = CicPgp.encrypt(zip, "CO008840_CSDF_20241231120000.zip", publicKey, TODAY);
        assertFalse(new String(gpg, StandardCharsets.ISO_8859_1).contains("submission zip"), "nothing readable is left");
        assertArrayEquals(zip, decrypt(gpg, gen.generateSecretKeyRing()));
        PGPSecretKeyRing someoneElse = keyRing("Other <other@example.invalid>", new Date(), 0).generateSecretKeyRing();
        assertThrows(Exception.class, () -> decrypt(gpg, someoneElse));
    }

    @Test
    void theKeyIsDescribedForThePersonToCheck() {
        CicPgp.KeyInfo k = CicPgp.read(publicKey, TODAY);
        assertEquals(40, k.fingerprint().length(), "a version 4 fingerprint");
        assertEquals(49, k.grouped().length(), "ten groups of four");
        assertEquals("CIC Test <cic-test@example.invalid>", k.userIds().get(0));
        assertEquals(null, k.expires());
    }

    @Test
    void whatCannotBeUsedIsRefusedInWords() throws Exception {
        assertTrue(assertThrows(CicPgp.BadKey.class, () -> CicPgp.read("", TODAY)).getMessage().contains("Paste the CIC's public key"));
        assertTrue(assertThrows(CicPgp.BadKey.class, () -> CicPgp.read("hello", TODAY)).getMessage().contains("not an OpenPGP public key"));
        assertTrue(assertThrows(CicPgp.BadKey.class, () -> CicPgp.read(armored(gen.generateSecretKeyRing()), TODAY)).getMessage().contains("private key"));
        assertTrue(assertThrows(CicPgp.BadKey.class, () -> CicPgp.read(expiredKey, TODAY)).getMessage().contains("expired on 2020-12-31"));
        assertTrue(assertThrows(CicPgp.BadKey.class, () -> CicPgp.read(publicKey + "\n" + expiredKey, TODAY)).getMessage().contains("2 keys"));
    }
}

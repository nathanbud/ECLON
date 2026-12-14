package ph.coop.core.cic;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Date;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.List;
import org.bouncycastle.bcpg.SymmetricKeyAlgorithmTags;
import org.bouncycastle.openpgp.PGPEncryptedDataGenerator;
import org.bouncycastle.openpgp.PGPException;
import org.bouncycastle.openpgp.PGPLiteralData;
import org.bouncycastle.openpgp.PGPLiteralDataGenerator;
import org.bouncycastle.openpgp.PGPPublicKey;
import org.bouncycastle.openpgp.PGPPublicKeyRing;
import org.bouncycastle.openpgp.PGPPublicKeyRingCollection;
import org.bouncycastle.openpgp.PGPUtil;
import org.bouncycastle.openpgp.operator.bc.BcKeyFingerprintCalculator;
import org.bouncycastle.openpgp.operator.bc.BcPGPDataEncryptorBuilder;
import org.bouncycastle.openpgp.operator.bc.BcPublicKeyKeyEncryptionMethodGenerator;

/**
 * OpenPGP for the CIC submission: reads the CIC's public key and encrypts the submission file to it, as the cooperative did by hand with Kleopatra
 * (GnuPG). The result is a binary .gpg file (AES-256 with an integrity check) that only the holder of the CIC's private key can open. Nothing here holds
 * or accepts a private key.
 */
final class CicPgp {

    private CicPgp() {}

    /** What a public key says about itself: shown to the person, who checks the fingerprint with the CIC before using it. */
    record KeyInfo(String fingerprint, List<String> userIds, LocalDate created, LocalDate expires) {
        /** The fingerprint in groups of four, as Kleopatra shows it. */
        String grouped() {
            StringBuilder s = new StringBuilder();
            for (int i = 0; i < fingerprint.length(); i += 4) s.append(i > 0 ? " " : "").append(fingerprint, i, Math.min(fingerprint.length(), i + 4));
            return s.toString();
        }
    }

    /** A key that cannot be used, with the reason in words. */
    static final class BadKey extends IllegalArgumentException {
        BadKey(String message) { super(message); }
    }

    private static LocalDate dateOf(Date d) {
        return d.toInstant().atZone(ZoneId.systemDefault()).toLocalDate();
    }

    private static LocalDate expiry(PGPPublicKey k) {
        long s = k.getValidSeconds();
        return s <= 0 ? null : dateOf(new Date(k.getCreationTime().getTime() + s * 1000));
    }

    private static PGPPublicKeyRing ring(String armored) {
        if (armored == null || armored.isBlank()) throw new BadKey("No key was given. Paste the CIC's public key, the text from -----BEGIN PGP PUBLIC KEY BLOCK----- to its END line.");
        if (armored.contains("PRIVATE KEY")) throw new BadKey("This is a private key. Only the CIC's public key is needed here; a private key must never leave its owner. Nothing was saved.");
        int blocks = armored.split("BEGIN PGP PUBLIC KEY BLOCK", -1).length - 1;
        if (blocks > 1) throw new BadKey("The text holds " + blocks + " keys. Paste only the CIC's key. Nothing was saved.");
        PGPPublicKeyRingCollection rings;
        try {
            rings = new PGPPublicKeyRingCollection(PGPUtil.getDecoderStream(new ByteArrayInputStream(armored.trim().getBytes(StandardCharsets.UTF_8))), new BcKeyFingerprintCalculator());
        } catch (IOException | PGPException | RuntimeException e) {
            throw new BadKey("This is not an OpenPGP public key. Export the CIC's key from Kleopatra (Export, as text) or use the .asc file the CIC sent. Nothing was saved.");
        }
        List<PGPPublicKeyRing> all = new ArrayList<>();
        rings.getKeyRings().forEachRemaining(all::add);
        if (all.isEmpty()) throw new BadKey("No public key was found in the text. Nothing was saved.");
        if (all.size() > 1) throw new BadKey("The text holds " + all.size() + " keys. Paste only the CIC's key. Nothing was saved.");
        return all.get(0);
    }

    /** The key's fingerprint, names and dates; refused when it is not one public key that can encrypt and is still valid {@code on} that day. */
    static KeyInfo read(String armored, LocalDate on) {
        PGPPublicKeyRing r = ring(armored);
        PGPPublicKey master = r.getPublicKey();
        if (master.hasRevocation()) throw new BadKey("This key has been revoked by its owner. Ask the CIC for its current key. Nothing was saved.");
        LocalDate expires = expiry(master);
        if (expires != null && expires.isBefore(on)) throw new BadKey("This key expired on " + expires + ". Ask the CIC for its current key. Nothing was saved.");
        encryptionKey(r, on);
        List<String> ids = new ArrayList<>();
        for (Iterator<String> it = master.getUserIDs(); it.hasNext(); ) ids.add(it.next());
        return new KeyInfo(HexFormat.of().withUpperCase().formatHex(master.getFingerprint()), ids, dateOf(master.getCreationTime()), expires);
    }

    /** The key to encrypt to: an encryption subkey when there is one (as GnuPG chooses), otherwise the main key if it can encrypt. */
    private static PGPPublicKey encryptionKey(PGPPublicKeyRing r, LocalDate on) {
        PGPPublicKey chosen = null;
        for (Iterator<PGPPublicKey> it = r.getPublicKeys(); it.hasNext(); ) {
            PGPPublicKey k = it.next();
            if (!k.isEncryptionKey() || k.hasRevocation()) continue;
            LocalDate e = expiry(k);
            if (e != null && e.isBefore(on)) continue;
            if (chosen == null || (chosen.isMasterKey() && !k.isMasterKey())) chosen = k;
        }
        if (chosen == null) throw new BadKey("This key has no part that can encrypt that is still valid. Ask the CIC for its current key. Nothing was saved.");
        return chosen;
    }

    /** {@code data} encrypted to the key, as a binary OpenPGP message holding one file named {@code fileName}. */
    static byte[] encrypt(byte[] data, String fileName, String armored, LocalDate on) {
        PGPPublicKey key = encryptionKey(ring(armored), on);
        PGPEncryptedDataGenerator gen = new PGPEncryptedDataGenerator(
            new BcPGPDataEncryptorBuilder(SymmetricKeyAlgorithmTags.AES_256).setWithIntegrityPacket(true).setSecureRandom(new SecureRandom()));
        gen.addMethod(new BcPublicKeyKeyEncryptionMethodGenerator(key));
        ByteArrayOutputStream out = new ByteArrayOutputStream(data.length + 1024);
        try (OutputStream enc = gen.open(out, new byte[1 << 16]);
             OutputStream lit = new PGPLiteralDataGenerator().open(enc, PGPLiteralData.BINARY, fileName, data.length, new Date())) {
            lit.write(data);
        } catch (IOException | PGPException e) {
            throw new IllegalStateException("The file could not be encrypted to the CIC's key.", e);
        }
        return out.toByteArray();
    }
}

package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.frontoffice.ShareWithdrawalController.Encoded;
import ph.coop.core.frontoffice.ShareWithdrawalController.Request;

/**
 * Encodes a share capital withdrawal (Cash Voucher type 21, see documentation/share-withdrawal-posting-map.md), approves it and posts it
 * through the loan release screen's code, compares the rows with the real voucher, then rolls everything back. Needs three people who may
 * add vouchers of type 21 and an active share capital account with capital and a vouchers-payable account; skips when the database has none.
 * Runs only when DB_PASSWORD is set; needs the V015 grants.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class ShareWithdrawalPostingTest {

    @Autowired ShareWithdrawalController withdrawals;
    @Autowired LoanReleaseController releases;
    @Autowired JdbcTemplate jdbc;

    private Authentication encoder, approver, poster;
    private int encoderId, client, type, ref, payableRef;

    @BeforeEach
    void setUp() {
        try {
            jdbc.update("UPDATE transdt SET DTPOSTBY = DTPOSTBY WHERE DTTR_YEAR = -1");
        } catch (RuntimeException e) {
            assumeTrue(false, "the UPDATE grants (V015) are missing, or MySQL is read only");
        }
        List<Map<String, Object>> people = jdbc.queryForList("""
                SELECT a.AccessID, a.AccessUserName FROM access a
                JOIN access_trans x ON x.USERID = a.AccessID AND x.BR_CODE = a.AccessBR_CODE AND x.TR_CODE = 21 AND x.CAN_NEW = 1
                WHERE a.AccessBR_CODE = 1 AND COALESCE(a.AccessIsDisabled, 0) = 0 AND COALESCE(a.AccessCanAccessFrontOffice, 0) = 1 AND COALESCE(a.AccessDepartment, 0) > 0
                ORDER BY a.AccessID LIMIT 3
                """);
        assumeTrue(people.size() == 3, "fewer than three people may add vouchers of type 21");
        encoderId = ((Number) people.get(0).get("AccessID")).intValue();
        encoder = new TestingAuthenticationToken((String) people.get(0).get("AccessUserName"), null);
        approver = new TestingAuthenticationToken((String) people.get(1).get("AccessUserName"), null);
        poster = new TestingAuthenticationToken((String) people.get(2).get("AccessUserName"), null);
        List<Map<String, Object>> a = jdbc.queryForList("""
                SELECT s.ClientIDSC AS client, s.SCSLT_CODE AS typ, s.SCREF_NO AS ref, m.MREF_NO AS pref FROM sc s
                JOIN client c ON c.ClientIDBrCode = s.SCBR_CODE AND c.ClientID = s.ClientIDSC AND c.AccountStatus = 1
                JOIN slmastersum m ON m.MBR_CODE = s.SCBR_CODE AND m.MCLIENTID = s.ClientIDSC AND m.MSLC_CODE = 29 AND m.MSLT_CODE = 1
                JOIN glcontrol g ON g.GLControlBR_CODE = s.SCBR_CODE AND g.GLControlSLC_CODE = 31 AND g.GLControlSLT_CODE = s.SCSLT_CODE AND g.GLControlSLE_CODE = 11 AND g.GLControlCTS_NUM = 15
                WHERE s.SCBR_CODE = 1 AND s.SCSLC_CODE = 31 AND s.SCSTATUS = 15 AND s.SCSLT_CODE = 1
                  AND (SELECT -SUM(d.AMT) FROM sldtl d WHERE d.SL_BRCODE = 1 AND d.SL_CLIENTID = s.ClientIDSC AND d.SLC_CODE = 31 AND d.SLT_CODE = 1 AND d.REF_NO = s.SCREF_NO AND d.SLE_CODE = 11) >= 1000
                  AND NOT EXISTS (SELECT 1 FROM hold h WHERE h.HBR_CODE = s.SCBR_CODE AND h.ClientIDH = s.ClientIDSC AND h.HSLC_CODE = 31 AND h.HSLT_CODE = s.SCSLT_CODE AND h.HREF_NO = s.SCREF_NO)
                ORDER BY s.ClientIDSC DESC LIMIT 1
                """);
        assumeTrue(!a.isEmpty(), "no active share capital account with capital and a vouchers-payable account");
        client = ((Number) a.get(0).get("client")).intValue();
        type = ((Number) a.get(0).get("typ")).intValue();
        ref = ((Number) a.get(0).get("ref")).intValue();
        payableRef = ((Number) a.get(0).get("pref")).intValue();
    }

    private BigDecimal balance(int slc, int typ, int r) {
        return jdbc.queryForObject("SELECT COALESCE(-SUM(AMT), 0) FROM sldtl WHERE SL_BRCODE = 1 AND SL_CLIENTID = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = 11",
            BigDecimal.class, client, slc, typ, r);
    }

    @Test
    void encodesLikeTheOldVoucherThenPostsAfterTwoOthersAct() {
        BigDecimal amount = new BigDecimal("123.45");
        BigDecimal shareBefore = balance(31, type, ref), payableBefore = balance(29, 1, payableRef);

        Encoded e = withdrawals.encode(new Request(client, type, ref, amount, "itest"), encoder);
        assertEquals(String.format("*%07d", e.controlNo()), e.documentNo());
        assertEquals(0, shareBefore.subtract(amount).compareTo(e.availableAfter()));

        Map<String, Object> h = jdbc.queryForMap("SELECT TR_DOCNO, TR_CLIENTID, IS_FO, EXPLANATION FROM transsum WHERE TR_BRCODE = 1 AND TR_YEAR = ? AND TR_MODULE = 2 AND TR_CODE = 21 AND TR_CTLNO = ?",
            e.year(), e.controlNo());
        assertEquals(client, ((Number) h.get("TR_CLIENTID")).intValue());
        assertEquals(0, ((Number) h.get("IS_FO")).intValue(), "a back-office voucher");
        List<Map<String, Object>> dt = jdbc.queryForList("SELECT * FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 2 AND DTTR_CODE = 21 AND DTTR_CTLNO = ? ORDER BY DTSEQ_NO",
            e.year(), e.controlNo());
        assertEquals(2, dt.size());
        assertEquals(31, ((Number) dt.get(0).get("DTSLC_CODE")).intValue());
        assertEquals(0, amount.compareTo((BigDecimal) dt.get(0).get("DTAMT")), "the share capital is debited");
        assertEquals(29, ((Number) dt.get(1).get("DTSLC_CODE")).intValue());
        assertEquals(payableRef, ((Number) dt.get(1).get("DTREF_NO")).intValue());
        assertEquals(0, amount.negate().compareTo((BigDecimal) dt.get(1).get("DTAMT")), "vouchers payable is credited");
        for (Map<String, Object> l : dt) {
            assertEquals(2, ((Number) l.get("DTUPD_TAG")).intValue(), "waiting for approval");
            assertEquals(encoderId, ((Number) l.get("DTENCDBY")).intValue());
            assertEquals(11, ((Number) l.get("DTSLE_CODE")).intValue());
        }
        assertEquals(0, shareBefore.compareTo(balance(31, type, ref)), "nothing reaches the ledger before posting");
        // every column of every row, as the encoded withdrawal has always been written (golden snapshot: the posting engine must write the same)
        java.time.LocalDate day = java.time.LocalDate.parse(String.valueOf(jdbc.queryForObject("SELECT TR_DATE FROM transsum WHERE TR_BRCODE = 1 AND TR_YEAR = ? AND TR_MODULE = 2 AND TR_CODE = 21 AND TR_CTLNO = ?",
            Object.class, e.year(), e.controlNo())).substring(0, 10));
        String snap = ph.coop.core.accounting.ledger.LedgerSnapshot.take(jdbc,
            new ph.coop.core.accounting.ledger.LedgerSnapshot.Where(1, e.year(), 2, 21, e.controlNo(), day, 21, List.of("-")),
            List.of(ph.coop.core.accounting.ledger.LedgerSnapshot.ph("ctl", e.controlNo(), "tr_ctlno", "dttr_ctlno"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("docNo", e.documentNo(), "tr_docno"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("year", e.year(), "tr_year", "dttr_year"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("day", day, "tr_date", "dtsl_date"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("batch", day.format(java.time.format.DateTimeFormatter.BASIC_ISO_DATE), "batch_no"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("encoder", encoderId, "dtencdby"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("dept", ((Number) dt.get(0).get("DTDEPT")).intValue(), "dtdept"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("client", client, "tr_clientid", "clientiddt"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("type", type, "dtslt_code"), ph.coop.core.accounting.ledger.LedgerSnapshot.ph("ref", ref, "dtref_no"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("payableRef", payableRef, "dtref_no"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("status", ((Number) dt.get(0).get("DTCTS_NUM")).intValue(), "dtcts_num"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("shareGl", dt.get(0).get("DTACCT_CODE"), "dtacct_code"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("payableGl", dt.get(1).get("DTACCT_CODE"), "dtacct_code")));
        ph.coop.core.accounting.ledger.LedgerSnapshot.assertMatches("share-withdrawal-encoded", snap);

        assertThrows(ResponseStatusException.class, () -> releases.approve(e.year(), e.controlNo(), encoder), "the encoder cannot approve");
        releases.approve(e.year(), e.controlNo(), approver);
        assertThrows(ResponseStatusException.class, () -> releases.post(e.year(), e.controlNo(), approver), "the approver cannot post");
        releases.post(e.year(), e.controlNo(), poster);

        assertEquals(0, shareBefore.subtract(amount).compareTo(balance(31, type, ref)), "capital went down");
        assertEquals(0, payableBefore.add(amount).compareTo(balance(29, 1, payableRef)), "payable went up");
        Integer ledger = jdbc.queryForObject("SELECT COUNT(*) FROM sldtl WHERE SL_BRCODE = 1 AND TR_CODE = 21 AND TR_CTLNO = ? AND SL_CLIENTID = ?", Integer.class, e.controlNo(), client);
        assertTrue(ledger != null && ledger >= 2);
        // and once approved and posted (golden snapshot of the release voucher's posting: the posting engine must write the same)
        int approverId = ((Number) jdbc.queryForObject("SELECT DTAPPRVBY FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 2 AND DTTR_CODE = 21 AND DTTR_CTLNO = ? AND DTSEQ_NO = 0",
            Number.class, e.year(), e.controlNo())).intValue();
        int posterId = ((Number) jdbc.queryForObject("SELECT DTPOSTBY FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = 2 AND DTTR_CODE = 21 AND DTTR_CTLNO = ? AND DTSEQ_NO = 0",
            Number.class, e.year(), e.controlNo())).intValue();
        int seq0 = jdbc.queryForObject("SELECT MIN(SEQNO) FROM sldtl WHERE SL_BRCODE = 1 AND TR_CODE = 21 AND TR_CTLNO = ? AND SL_CLIENTID = ? AND SLC_CODE = 31", Integer.class, e.controlNo(), client);
        int seq1 = jdbc.queryForObject("SELECT MIN(SEQNO) FROM sldtl WHERE SL_BRCODE = 1 AND TR_CODE = 21 AND TR_CTLNO = ? AND SL_CLIENTID = ? AND SLC_CODE = 29", Integer.class, e.controlNo(), client);
        String posted = ph.coop.core.accounting.ledger.LedgerSnapshot.take(jdbc,
            new ph.coop.core.accounting.ledger.LedgerSnapshot.Where(1, e.year(), 2, 21, e.controlNo(), day, 21, List.of((String) dt.get(0).get("DTACCT_CODE"), (String) dt.get(1).get("DTACCT_CODE"))),
            List.of(ph.coop.core.accounting.ledger.LedgerSnapshot.ph("ctl", e.controlNo(), "tr_ctlno", "dttr_ctlno"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("docNo", e.documentNo(), "tr_docno"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("year", e.year(), "tr_year", "dttr_year"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("day", day, "tr_date", "dtsl_date", "gl_date", "gltranstr_date"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("batch", day.format(java.time.format.DateTimeFormatter.BASIC_ISO_DATE), "batch_no"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("encoder", encoderId, "dtencdby"), ph.coop.core.accounting.ledger.LedgerSnapshot.ph("approver", approverId, "dtapprvby"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("poster", posterId, "dtpostby"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("dept", ((Number) dt.get(0).get("DTDEPT")).intValue(), "dtdept", "gltransdept"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("client", client, "tr_clientid", "clientiddt", "sl_clientid"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("type", type, "dtslt_code", "slt_code"), ph.coop.core.accounting.ledger.LedgerSnapshot.ph("ref", ref, "dtref_no", "ref_no"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("payableRef", payableRef, "dtref_no", "ref_no"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("seq0", seq0, "seqno"), ph.coop.core.accounting.ledger.LedgerSnapshot.ph("seq1", seq1, "seqno"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("status", ((Number) dt.get(0).get("DTCTS_NUM")).intValue(), "dtcts_num"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("shareGl", dt.get(0).get("DTACCT_CODE"), "dtacct_code", "gltransacct_code"),
                ph.coop.core.accounting.ledger.LedgerSnapshot.ph("payableGl", dt.get(1).get("DTACCT_CODE"), "dtacct_code", "gltransacct_code")));
        ph.coop.core.accounting.ledger.LedgerSnapshot.assertMatches("release-voucher-posted", posted);
    }

    @Test
    void refusesMoreThanTheCapitalAndRepeatsThatWaitInOtherVouchers() {
        BigDecimal balance = balance(31, type, ref);
        assertThrows(ResponseStatusException.class, () -> withdrawals.encode(new Request(client, type, ref, balance.add(BigDecimal.ONE), "itest"), encoder));
        withdrawals.encode(new Request(client, type, ref, balance, "itest"), encoder);
        assertThrows(ResponseStatusException.class, () -> withdrawals.encode(new Request(client, type, ref, new BigDecimal("1.00"), "itest"), encoder),
            "the capital is already promised to the first voucher");
    }

    @Test
    void whatIsOnHoldCannotBeWithdrawn() {
        BigDecimal balance = balance(31, type, ref);
        BigDecimal held = balance.subtract(new BigDecimal("100.00"));
        jdbc.update("INSERT INTO hold (HBR_CODE, HSLC_CODE, HSLT_CODE, HREF_NO, ClientIDH, HHELD_AMT, HHOLD_CODE, HHOLDDESCR, HHOLDDATE, HOL_REFNO) VALUES (1, 31, ?, ?, ?, ?, 1, 'CM to Test Borrower', '2026-04-24', 'CV#1')",
            type, ref, client, held);
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> withdrawals.encode(new Request(client, type, ref, new BigDecimal("100.01"), "itest"), encoder));
        assertTrue(e.getReason().contains("on hold"), e.getReason());
        Encoded ok = withdrawals.encode(new Request(client, type, ref, new BigDecimal("100.00"), "itest"), encoder); // exactly what is free
        assertEquals(0, BigDecimal.ZERO.compareTo(ok.availableAfter()));
    }
}

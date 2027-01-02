package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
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
import ph.coop.core.db.Db;
import ph.coop.core.frontoffice.ReceivableRules.Charge;

/**
 * A member's canteen debt from the charge sheet to the ledger, the payment at the window, the correction by memo and the opening balance, through the real
 * code and rolled back. The receivable type and its chart link are planted. Needs V088, so it runs on coop_bgempc_test and is skipped on coop.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false", "coop.audit.seal.enabled=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class ReceivableFlowTest {

    private static final int TYPE = 97;

    @Autowired ChargeSheetController sheets;
    @Autowired ReceivableController receivables;
    @Autowired MemoController memos;
    @Autowired OpeningBalanceController openings;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;

    private List<String> staff;
    private List<Integer> members;
    private String control, income;
    private LocalDate day;

    @BeforeEach
    void plant() {
        assumeTrue(db.tableExists("ecis_charge_sheet"), "V088 has not been applied");
        staff = jdbc.queryForList("SELECT AccessUserName FROM access WHERE AccessBR_CODE = 1 AND COALESCE(AccessIsDisabled, 0) = 0 AND COALESCE(AccessDepartment, 0) > 0 ORDER BY AccessID LIMIT 3", String.class);
        members = jdbc.queryForList("SELECT ClientID FROM client WHERE ClientIDBrCode = 1 AND AccountStatus = 1 ORDER BY ClientID LIMIT 2", Integer.class);
        List<String> free = jdbc.queryForList("SELECT COAID FROM coa WHERE COABR_CODE = 1 AND COAacct_tag <> 'S' AND COALESCE(COAisdisabled, 0) = 0 "
            + "AND COAID NOT IN (SELECT GLControlACCT_CODE FROM glcontrol WHERE GLControlBR_CODE = 1 AND GLControlACCT_CODE IS NOT NULL) ORDER BY COAID LIMIT 2", String.class);
        assumeTrue(staff.size() == 3 && members.size() == 2 && free.size() == 2, "needs three staff with a department, two members and two free accounts");
        control = free.get(0);
        income = free.get(1);
        day = LocalDate.now();
        jdbc.update("INSERT INTO sltype (SLTypeBR_CODE, SLTypeSLC_CODE, SLTypeSLT_CODE, SLTypeM_DESC, SLTypeMAXBAL) VALUES (1, 13, ?, 'Itest canteen', 500.00)", TYPE);
        jdbc.update("INSERT INTO glcontrol (GLControlBR_CODE, GLControlSLC_CODE, GLControlSLT_CODE, GLControlSLE_CODE, GLControlCTS_NUM, GLControlACCT_CODE) VALUES (1, 13, ?, 11, 11, ?)", TYPE, control);
    }

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
    }

    private Authentication as(int who) {
        return as(staff.get(who));
    }

    private static Authentication as(String who) {
        Authentication a = new TestingAuthenticationToken(who, "x", "ROLE_ACCOUNTANT");
        SecurityContextHolder.getContext().setAuthentication(a);
        return a;
    }

    private ChargeSheetController.Detail enter(Charge... lines) {
        return sheets.create(new ChargeSheetController.SheetIn(TYPE, day, "Itest canteen week", income, List.of(lines)), as(0));
    }

    private static Charge charge(int client, String amount) {
        return new Charge(client, new BigDecimal(amount), null);
    }

    private BigDecimal net(String account) {
        return jdbc.queryForObject("SELECT COALESCE(SUM(GLTransDR_AMT) + SUM(GLTransCR_AMT), 0) FROM gltrans WHERE GLTransBR_CODE = 1 AND GLTransACCT_CODE = ?", BigDecimal.class, account);
    }

    private void owes(String amount, int client) {
        assertEquals(0, new BigDecimal(amount).compareTo(receivables.list(1, client).totalOwed()), () -> "owes " + receivables.list(1, client).totalOwed());
    }

    private static String refused(org.junit.jupiter.api.function.Executable e) {
        return assertThrows(ResponseStatusException.class, e).getReason();
    }

    @Test
    void aSheetIsApprovedByAnotherPersonAndChargesEachMember() {
        BigDecimal controlBefore = net(control), incomeBefore = net(income);
        ChargeSheetController.Detail d = enter(charge(members.get(0), "350.00"), charge(members.get(1), "35.50"));
        long id = d.sheet().id();
        assertEquals("PENDING", d.sheet().status());
        owes("0", members.get(0));
        assertTrue(refused(() -> sheets.approve(id, as(0))).contains("another accountant"));

        d = sheets.approve(id, as(1));
        assertEquals("POSTED", d.sheet().status());
        owes("350.00", members.get(0));
        owes("35.50", members.get(1));
        assertEquals(0, controlBefore.add(new BigDecimal("385.50")).compareTo(net(control)), "the control account moves by the members' total");
        assertEquals(0, incomeBefore.subtract(new BigDecimal("385.50")).compareTo(net(income)));
        ReceivableController.Account a = receivables.list(1, members.get(0)).accounts().get(0);
        assertEquals(day, a.oldestUnpaid());
        assertEquals(0, new BigDecimal("500").compareTo(a.limit()));
        assertTrue(refused(() -> sheets.approve(id, as(1))).contains("already posted"));

        // the next sheet: the same account, over the limit, and the day's earlier sheet is pointed out
        ChargeSheetController.Detail second = enter(charge(members.get(0), "200.00"));
        assertTrue(second.lines().get(0).overLimit());
        assertEquals(d.sheet().reference(), second.lines().get(0).alsoOn());
        sheets.approve(second.sheet().id(), as(1));
        assertEquals(1, receivables.list(1, members.get(0)).accounts().size());
        ReceivableController.History h = receivables.history(1, members.get(0), TYPE, a.refNo(), 0, 25);
        assertEquals(2, h.totalEntries());
        assertEquals(0, new BigDecimal("550").compareTo(h.entries().get(0).balanceAfter()));
        assertEquals(0, new BigDecimal("350").compareTo(h.entries().get(1).balanceAfter()));
    }

    @Test
    void aSheetCanBeRejectedOrWithdrawnAndThenPostsNothing() {
        long id = enter(charge(members.get(0), "10")).sheet().id();
        assertTrue(refused(() -> sheets.reject(id, new ChargeSheetController.Reason("wrong day"), as(0))).contains("Withdraw it"));
        assertEquals("REJECTED", sheets.reject(id, new ChargeSheetController.Reason("wrong day"), as(1)).sheet().status());
        assertTrue(refused(() -> sheets.approve(id, as(1))).contains("already rejected"));
        long other = enter(charge(members.get(0), "10")).sheet().id();
        assertTrue(refused(() -> sheets.withdraw(other, new ChargeSheetController.Reason("not mine"), as(1))).contains("Only"));
        assertEquals("WITHDRAWN", sheets.withdraw(other, new ChargeSheetController.Reason("typed twice"), as(0)).sheet().status());
        owes("0", members.get(0));
    }

    @Test
    void aSheetIsRefusedForAnUnknownMemberOrAWrongCreditAccount() {
        assertTrue(refused(() -> enter(charge(999_999_999, "10"))).contains("not in this branch"));
        String loans = jdbc.queryForList("SELECT GLControlACCT_CODE FROM glcontrol WHERE GLControlBR_CODE = 1 AND GLControlSLC_CODE IN (22, 31) AND GLControlSLE_CODE = 11 ORDER BY GLControlACCT_CODE LIMIT 1", String.class).stream().findFirst().orElse(null);
        assumeTrue(loans != null);
        assertTrue(refused(() -> sheets.create(new ChargeSheetController.SheetIn(TYPE, day, "Itest", loans, List.of(charge(members.get(0), "1"))), as(0))).contains("control account"));
        assertTrue(refused(() -> sheets.create(new ChargeSheetController.SheetIn(TYPE, day, "Itest", "", List.of(charge(members.get(0), "1"))), as(0))).contains("Choose the account"));
    }

    @Test
    void theTellerTakesAPaymentUpToWhatIsOwed() {
        List<String> teller = jdbc.queryForList("""
                SELECT a.AccessUserName FROM access a JOIN access_trans x ON x.USERID = a.AccessID AND x.BR_CODE = a.AccessBR_CODE AND x.TR_CODE = 10 AND x.CAN_NEW = 1
                WHERE COALESCE(a.AccessIsDisabled, 0) = 0 AND COALESCE(a.AccessCanAccessFrontOffice, 0) = 1 AND COALESCE(a.AccessDepartment, 0) > 0 AND a.AccessBR_CODE = 1
                  AND a.AccessTellerNumber IN (SELECT GLControlCTS_NUM FROM glcontrol WHERE GLControlBR_CODE = 1 AND GLControlSLC_CODE = 11 AND GLControlSLE_CODE IN (52, 53)) ORDER BY a.AccessID LIMIT 1
                """, String.class);
        assumeTrue(!teller.isEmpty(), "no teller who may add cash receipts");
        sheets.approve(enter(charge(members.get(0), "350.00")).sheet().id(), as(1));
        int ref = receivables.list(1, members.get(0)).accounts().get(0).refNo();
        BigDecimal before = net(control);
        assertTrue(refused(() -> receivables.pay(new ReceivableController.Payment(members.get(0), TYPE, ref, new BigDecimal("350.01"), null, null, false), as(teller.get(0)))).contains("owes 350.00"));
        ReceivableController.Receipt r = receivables.pay(new ReceivableController.Payment(members.get(0), TYPE, ref, new BigDecimal("100"), null, null, false), as(teller.get(0)));
        assertEquals(0, new BigDecimal("250").compareTo(r.balanceAfter()));
        owes("250.00", members.get(0));
        assertEquals(0, before.subtract(new BigDecimal("100")).compareTo(net(control)));
        assertEquals("Itest canteen payment", jdbc.queryForObject("SELECT EXPLANATION FROM transsum WHERE TR_BRCODE = 1 AND TR_YEAR = ? AND TR_MODULE = 3 AND TR_CODE = 10 AND TR_CTLNO = ?", String.class, r.year(), r.controlNo()));
        receivables.pay(new ReceivableController.Payment(members.get(0), TYPE, ref, new BigDecimal("250"), null, null, true), as(teller.get(0)));
        assertNull(receivables.list(1, members.get(0)).accounts().get(0).oldestUnpaid());
    }

    @Test
    void aWrongChargeIsCorrectedWithAMemoButNotBelowZero() {
        sheets.approve(enter(charge(members.get(0), "350.00")).sheet().id(), as(1));
        int ref = receivables.list(1, members.get(0)).accounts().get(0).refNo();
        MemoController.AccountOut shown = memos.accounts(1, members.get(0)).accounts().stream().filter((x) -> x.kind().equals("AR")).findFirst().orElseThrow();
        assertEquals(0, new BigDecimal("350").compareTo(shown.balance()));
        assertTrue(refused(() -> memo(ref, "350.01")).contains("more than is owed"));
        // memos and journals need an open period for the day, which a database may not have yet
        jdbc.update("INSERT INTO ecis_accounting_period (branch_code, name, start_date, end_date, status, updated_by, updated_at) SELECT 1, 'ITEST today', ?, ?, 'OPEN', 'itest', NOW() "
            + "WHERE NOT EXISTS (SELECT 1 FROM ecis_accounting_period WHERE branch_code = 1 AND ? BETWEEN start_date AND end_date)", day, day, day);
        long id = memo(ref, "50.00").id();
        memos.submit(id, as(0));
        memos.approve(id, as(1));
        memos.post(id, as(2));
        owes("300.00", members.get(0));
        assertFalse(memos.get(id).lines().stream().anyMatch((l) -> l.kind().equals("AR") && l.refText() == null));
    }

    private MemoController.Summary memo(int ref, String amount) {
        BigDecimal a = new BigDecimal(amount);
        return memos.create(new MemoController.NewMemo(1, day.toString(), "Itest wrong canteen charge", List.of(
            new MemoController.LineIn("LEDGER", null, null, null, income, a, null, null), new MemoController.LineIn("AR", members.get(0), TYPE, ref, null, null, a, null))), as(0));
    }

    @Test
    void anOpeningBalanceOpensTheAccount() {
        BigDecimal a = new BigDecimal("850.00");
        var lines = List.of(new OpeningBalanceController.LineIn("Receivable", members.get(0), TYPE, null, null, a, null, null), new OpeningBalanceController.LineIn("GL", null, null, null, income, null, a, null));
        long id = openings.create(new OpeningBalanceController.BatchIn(1, day.toString(), "Itest canteen balances", lines), as(0)).id();
        assertEquals(List.of(), openings.get(id).problems());
        openings.submit(id, as(0));
        openings.approve(id, as(1));
        openings.post(id, as(2));
        owes("850.00", members.get(0));
        // a second one for the same member is refused: the account already has its first entry
        long again = openings.create(new OpeningBalanceController.BatchIn(1, day.toString(), "Itest canteen balances", lines), as(0)).id();
        assertTrue(openings.get(again).problems().get(0).contains("already has"));
    }
}

package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.accounting.close.PostingPeriods;
import ph.coop.core.businessday.BusinessDay;
import ph.coop.core.businessday.BusinessDayRules.Check;
import ph.coop.core.db.Db;

/**
 * Cash shortages and overages against the database, rolled back: a teller's count with a difference is posted by a head cashier (not the teller), through
 * the ledger, on the teller's drawer against the chosen account, once; End Day's check fails until it is posted; only the latest count is put right; and
 * only an administrator chooses the accounts.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class CashDifferenceFlowTest {

    @Autowired CashDifferenceController differences;
    @Autowired DayEndChecks dayEnd;
    @Autowired BusinessDay businessDay;
    @Autowired ph.coop.core.businessday.DrawerOpening drawerOpening;
    @Autowired DrawerOpenController drawerOpen;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;

    private String teller, head;
    private int tellerId, tellerNumber;
    private String shortAcct, overAcct;
    private LocalDate day;

    private static Authentication as(String user, String... auths) {
        Authentication a = new TestingAuthenticationToken(user, "x", auths);
        SecurityContextHolder.getContext().setAuthentication(a);
        return a;
    }

    @BeforeEach
    void setUp() {
        assumeTrue(db.allTablesExist("ecis_cash_difference", "ecis_drawer_close", "ecis_setting"), "cash differences are not set up in this database");
        List<Map<String, Object>> t = jdbc.queryForList("""
                SELECT a.AccessID, a.AccessUserName, a.AccessTellerNumber FROM access a
                WHERE a.AccessCurrAssign LIKE '%Teller%' AND COALESCE(a.AccessIsHeadCashier, 0) = 0 AND COALESCE(a.AccessIsDisabled, 0) = 0
                  AND a.AccessTellerNumber IN (SELECT CTS_TypeCode FROM cts_type WHERE CTS_TypeActive LIKE '11%' AND CTS_TypeCode <> 99) AND a.AccessBR_CODE = 1 AND COALESCE(a.AccessCanAccessFrontOffice, 0) = 1 AND COALESCE(a.AccessDepartment, 0) > 0
                ORDER BY a.AccessID LIMIT 1
                """);
        assumeTrue(!t.isEmpty(), "no teller");
        tellerId = ((Number) t.get(0).get("AccessID")).intValue();
        teller = (String) t.get(0).get("AccessUserName");
        tellerNumber = ((Number) t.get(0).get("AccessTellerNumber")).intValue();
        List<String> h = jdbc.queryForList("""
                SELECT AccessUserName FROM access WHERE COALESCE(AccessIsHeadCashier, 0) = 1 AND COALESCE(AccessIsDisabled, 0) = 0 AND AccessTellerNumber IN (SELECT CTS_TypeCode FROM cts_type WHERE CTS_TypeActive LIKE '11%' AND CTS_TypeCode <> 99)
                  AND AccessBR_CODE = 1 AND COALESCE(AccessCanAccessFrontOffice, 0) = 1 AND COALESCE(AccessDepartment, 0) > 0 AND AccessID <> ? ORDER BY AccessID LIMIT 1
                """, String.class, tellerId);
        assumeTrue(!h.isEmpty(), "no head cashier");
        head = h.get(0);
        List<String> accts = jdbc.queryForList("""
                SELECT COAID FROM coa WHERE COABR_CODE = 1 AND COAacct_tag = 'D' AND COALESCE(COAisdisabled, 0) = 0 AND COAID NOT IN ('10001', '10002', '10003')
                ORDER BY COAID DESC LIMIT 2
                """, String.class);
        assumeTrue(accts.size() == 2, "no detail accounts");
        shortAcct = accts.get(0);
        overAcct = accts.get(1);
        day = businessDay.today(1);
        assumeTrue(PostingPeriods.problem(jdbc, 1, day) == null, day + " is in a closed period or year");
        // the teller's drawer was opened for the day (counted on paper here), as the window needs before cash moves
        if (drawerOpening.available() && drawerOpening.required() && !drawerOpening.isOpen(1, day, HandoverRules.TELLER, tellerNumber))
            drawerOpen.open(new DrawerOpenController.OpenIn(HandoverRules.TELLER, Map.of(), "itest: counted on paper"), as(teller));
        differences.setAccounts(new CashDifferenceController.AccountsIn(shortAcct, overAcct, "itest accounts"), as("itest-admin", "ROLE_ADMIN"));
    }

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    /** A count of the teller's drawer with this difference, as Count and close my drawer stores it. */
    private long count(String variance) {
        BigDecimal v = new BigDecimal(variance);
        return db.insertReturningId("""
                INSERT INTO ecis_drawer_close (branch_code, tr_date, event, number, closed_by, expected, counted, variance, counts, reason, closed_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', 'itest count', ?)
                """, "id", 1, java.sql.Date.valueOf(day), HandoverRules.TELLER, tellerNumber, tellerId, new BigDecimal("1000.00"), new BigDecimal("1000.00").add(v), v,
            Timestamp.valueOf(LocalDateTime.now()));
    }

    private Check endDayCheck() {
        return dayEnd.checks(1, day).stream().filter((c) -> c.key().equals("differences")).findFirst().orElseThrow();
    }

    private BigDecimal cashLine(CashDifferenceController.Item it) {
        Map<String, Object> s = jdbc.queryForMap("SELECT tr_year, tr_module, tr_code, tr_ctlno FROM ecis_cash_difference WHERE drawer_close_id = ?", it.closeId());
        return jdbc.queryForObject("""
                SELECT SUM(DTAMT) FROM transdt WHERE DTTR_BRCODE = 1 AND DTTR_YEAR = ? AND DTTR_MODULE = ? AND DTTR_CODE = ? AND DTTR_CTLNO = ?
                  AND DTSLC_CODE = 11 AND DTSLT_CODE = 1 AND DTSLE_CODE = ? AND DTCTS_NUM = ?
                """, BigDecimal.class, s.get("tr_year"), s.get("tr_module"), s.get("tr_code"), s.get("tr_ctlno"), HandoverRules.TELLER, tellerNumber);
    }

    @Test
    void aShortageIsPostedOnceByAHeadCashierOutOfTheTellersDrawerAndEndDayWaitsForIt() {
        long id = count("-50.00");
        Check before = endDayCheck();
        assertFalse(before.ok());
        assertTrue(before.mustPass(), "an unposted difference must be put right before End Day");

        ResponseStatusException byTeller = assertThrows(ResponseStatusException.class, () -> differences.post(id, null, as(teller)));
        assertTrue(byTeller.getReason().contains("Only a head cashier"));

        CashDifferenceController.Item it = differences.post(id, new CashDifferenceController.PostIn("itest short"), as(head));
        assertEquals(head, it.postedBy());
        assertEquals(shortAcct, it.account());
        Map<String, Object> v = jdbc.queryForMap("SELECT tr_module, tr_code, amount FROM ecis_cash_difference WHERE drawer_close_id = ?", id);
        assertEquals(CashDifferenceRules.SHORT_MODULE, ((Number) v.get("tr_module")).intValue());
        assertEquals(CashDifferenceRules.SHORT_CODE, ((Number) v.get("tr_code")).intValue());
        assertEquals(0, new BigDecimal("-50.00").compareTo(cashLine(it)), "the missing cash leaves the teller's drawer in the books");
        assertTrue(endDayCheck().ok());

        ResponseStatusException again = assertThrows(ResponseStatusException.class, () -> differences.post(id, null, as(head)));
        assertTrue(again.getReason().contains("already posted"));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'cash.difference.post' AND new_value LIKE ?", Integer.class, "%count " + id + " %"));
    }

    @Test
    void anOverageComesIntoTheDrawerAndOnlyTheLatestCountIsPutRight() {
        long first = count("-10.00");
        long recount = count("20.00");
        ResponseStatusException old = assertThrows(ResponseStatusException.class, () -> differences.post(first, null, as(head)));
        assertTrue(old.getReason().contains("counted again"));
        CashDifferenceController.Item it = differences.post(recount, null, as(head));
        assertEquals(overAcct, it.account());
        assertEquals(0, new BigDecimal("20.00").compareTo(cashLine(it)), "the extra cash comes into the teller's drawer in the books");
        assertTrue(endDayCheck().ok(), "the earlier count was replaced by the recount");
        assertTrue(differences.list(as(head)).items().stream().anyMatch((i) -> i.closeId() == first && !i.latest()));
    }

    @Test
    void onlyAnAdministratorChoosesTheAccountsAndTheyMustTakePostings() {
        assertThrows(AccessDeniedException.class, () -> differences.setAccounts(new CashDifferenceController.AccountsIn(shortAcct, overAcct, "not mine"), as(head)));
        ResponseStatusException cash = assertThrows(ResponseStatusException.class,
            () -> differences.setAccounts(new CashDifferenceController.AccountsIn("10003", overAcct, "itest"), as("itest-admin", "ROLE_ADMIN")));
        assertTrue(cash.getReason().contains("where the drawers keep their cash"));
        assertEquals(shortAcct, differences.accounts(as("itest-admin", "ROLE_ADMIN")).shortageAccount());
    }
}

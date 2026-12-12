package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.config.Policies;
import ph.coop.core.db.Db;
import ph.coop.core.loan.LoanApplicationController.Create;
import ph.coop.core.loan.LoanApplicationController.Created;

/**
 * The CDA MC 2024-07 limits on saving and approving an application, through the real code on the database, rolled back. Runs only when DB_PASSWORD
 * is set; skips where the application tables cannot be written or nobody may add applications.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@Import(LoanApplicationCreateTest.FixedClock.class)
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class LendingChecksTest {

    @Autowired LoanApplicationController applications;
    @Autowired LendingChecks lending;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;
    @Autowired LoanSteps steps;

    private Authentication clerk;
    private int client;

    @BeforeEach
    void setUp() {
        assumeTrue(db.canInsertInto("loanapp", "loan", "amortsched", "loandeduc", "comaker", "slmastersum"), "V016 (INSERT on the application tables) has not been applied");
        List<Map<String, Object>> who = jdbc.queryForList("SELECT AccessUserName u FROM access WHERE COALESCE(AccessIsDisabled, 0) = 0 AND AccessCanAddLoanApplication = 1 AND "
            + steps.deductionFlagSql("") + " = 1 AND AccessBR_CODE = 1 ORDER BY AccessID LIMIT 1");
        assumeTrue(!who.isEmpty(), "nobody may add loan applications");
        clerk = new TestingAuthenticationToken((String) who.get(0).get("u"), "x");
        List<Integer> m = jdbc.queryForList("""
                SELECT s.MCLIENTID FROM slmastersum s JOIN client c ON c.ClientIDBrCode = s.MBR_CODE AND c.ClientID = s.MCLIENTID
                WHERE s.MBR_CODE = 1 AND s.MSLC_CODE = 29 AND s.MSLT_CODE = 1 AND c.DOSRITag IS NULL ORDER BY s.MCLIENTID DESC LIMIT 1""", Integer.class);
        assumeTrue(!m.isEmpty(), "no member with a vouchers-payable account");
        client = m.get(0);
        List<Integer> t = jdbc.queryForList("SELECT SLTypeSLT_CODE FROM sltype WHERE SLTypeBR_CODE = 1 AND SLTypeSLC_CODE = 12 AND SLTypeSLT_CODE = 48", Integer.class);
        assumeTrue(!t.isEmpty(), "no loan type 48");
    }

    private Create form(String amount, Integer collateralType, String collateralValue, List<Integer> coMakers) {
        return new Create(48, new BigDecimal(amount), 5, 5, 1, 1, collateralType, collateralValue == null ? null : new BigDecimal(collateralValue),
            collateralType == null ? null : "Lot, TCT 123", null, coMakers, List.of());
    }

    private int otherMember(String extra) {
        List<Integer> r = jdbc.queryForList("SELECT ClientID FROM client WHERE ClientIDBrCode = 1 AND ClientID <> ? " + extra + " ORDER BY ClientID LIMIT 1", Integer.class, client);
        assumeTrue(!r.isEmpty(), "no such member");
        return r.get(0);
    }

    private int collateral(String code) {
        List<Integer> r = jdbc.queryForList("SELECT CollateralTypeID FROM collateraltype WHERE CollateralTypeOLDID = ? ORDER BY CollateralTypeID LIMIT 1", Integer.class, code);
        assumeTrue(!r.isEmpty(), "no collateral type " + code);
        return r.get(0);
    }

    @Test
    void aLoanWithoutCollateralNeedsACoMakerWhoIsNotADirectorOrOfficer() {
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> applications.create(1, client, form("5000.00", null, null, List.of()), clerk));
        assertTrue(e.getReason().contains("at least 1 co-maker because it has no collateral"), e.getReason());
        // salary is not security
        assertThrows(ResponseStatusException.class, () -> applications.create(1, client, form("5000.00", collateral("L"), "50000", List.of()), clerk));

        List<Integer> director = jdbc.queryForList("SELECT c.ClientID FROM client c JOIN dosritag t ON t.id = c.DOSRITag WHERE c.ClientIDBrCode = 1 AND LOWER(t.desc1) LIKE 'director%' "
            + "AND c.ClientID <> ? ORDER BY c.ClientID LIMIT 1", Integer.class, client);
        if (!director.isEmpty()) {
            ResponseStatusException d = assertThrows(ResponseStatusException.class, () -> applications.create(1, client, form("5000.00", null, null, List.of(director.get(0))), clerk));
            assertTrue(d.getReason().contains("directors and officers may not be co-makers"), d.getReason());
        }
        int ok = otherMember("AND DOSRITag IS NULL");
        assertTrue(applications.create(1, client, form("5000.00", null, null, List.of(ok)), clerk).refNo() > 0);
    }

    @Test
    void realEstateSecuresUpToEightyPercentOfItsValue() {
        int realEstate = collateral("R");
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> applications.create(1, client, form("8000.01", realEstate, "10000", List.of()), clerk));
        assertTrue(e.getReason().contains("at most 8,000.00"), e.getReason());
        Created c = applications.create(1, client, form("8000.00", realEstate, "10000", List.of()), clerk);
        assertTrue(c.refNo() > 0, "secured: no co-maker needed");
    }

    @Test
    void theTermLimitAppliesWithoutCollateral() {
        LendingTestPolicies.set(jdbc, Policies.LOAN_MAX_TERM_MONTHS, "3");
        int coMaker = otherMember("AND DOSRITag IS NULL");
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> applications.create(1, client, form("5000.00", null, null, List.of(coMaker)), clerk));
        assertTrue(e.getReason().contains("longer than 3 months"), e.getReason());
        assertTrue(applications.create(1, client, form("5000.00", collateral("R"), "10000", List.of()), clerk).refNo() > 0);
    }

    @Test
    void beforeApprovalTheRateCeilingAndTheBoardForDirectors() {
        int coMaker = otherMember("AND DOSRITag IS NULL");
        Created c = applications.create(1, client, form("5000.00", null, null, List.of(coMaker)), clerk);
        assumeTrue(!steps.waitingForDeductions(1, c.applicationId()), "the deductions were not saved");
        LendingChecks.Approval fine = lending.beforeApproval(1, c.applicationId(), client, new BigDecimal("5000.00"));
        assertFalse(fine.boardApproval());

        LendingTestPolicies.set(jdbc, Policies.LOAN_MAX_MONTHLY_RATE, "0.01");
        LendingChecks.Approval high = lending.beforeApproval(1, c.applicationId(), client, new BigDecimal("5000.00"));
        assertTrue(high.problems().stream().anyMatch((p) -> p.contains("effective rate")), high.problems().toString());
        LendingTestPolicies.set(jdbc, Policies.LOAN_MAX_MONTHLY_RATE, "0");
        assertEquals(fine.problems(), lending.beforeApproval(1, c.applicationId(), client, new BigDecimal("5000.00")).problems(), "0 switches it off");

        assertTrue(lending.netWorth(1).signum() != 0, "the books have equity");
    }

    @Test
    void aDirectorsLoanNeedsTheBoard() {
        List<Integer> director = jdbc.queryForList("""
                SELECT c.ClientID FROM client c JOIN dosritag t ON t.id = c.DOSRITag
                WHERE c.ClientIDBrCode = 1 AND (LOWER(t.desc1) LIKE 'director%' OR LOWER(t.desc1) LIKE 'officer%') ORDER BY c.ClientID LIMIT 1""", Integer.class);
        assumeTrue(!director.isEmpty(), "nobody is tagged a director or officer");
        int coMaker = jdbc.queryForObject("SELECT MIN(ClientID) FROM client WHERE ClientIDBrCode = 1 AND DOSRITag IS NULL AND ClientID <> ?", Integer.class, director.get(0));
        Created c = applications.create(1, director.get(0), form("5000.00", null, null, List.of(coMaker)), clerk);
        LendingChecks.Approval a = lending.beforeApproval(1, c.applicationId(), director.get(0), new BigDecimal("5000.00"));
        assertTrue(a.boardApproval());
    }
}

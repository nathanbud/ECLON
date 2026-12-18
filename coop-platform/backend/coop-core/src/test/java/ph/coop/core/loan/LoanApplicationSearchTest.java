package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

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

/** Find loan applications (Loan Module, Ctrl+F): by status, Control No. or Doc No., and date range, on an application the database already has. Read only. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class LoanApplicationSearchTest {

    @Autowired LoanApplicationWorkflowController workflow;
    @Autowired JdbcTemplate jdbc;

    private Authentication staff;
    private Map<String, Object> app;

    @BeforeEach
    void setUp() {
        List<Map<String, Object>> people = jdbc.queryForList("""
                SELECT AccessUserName, AccessBR_CODE FROM access WHERE COALESCE(AccessIsDisabled, 0) = 0
                  AND (COALESCE(AccessCanAddLoanApplication, 0) = 1 OR COALESCE(AccessCanVerifyLoanApplication, 0) = 1 OR COALESCE(AccessCanApproveLoanApplication, 0) = 1)
                ORDER BY AccessID LIMIT 1""");
        assumeTrue(!people.isEmpty(), "nobody may work on loan applications");
        staff = new TestingAuthenticationToken(people.get(0).get("AccessUserName"), "x");
        List<Map<String, Object>> apps = jdbc.queryForList("""
                SELECT a.ID, a.DOC_NO, a.STATUSID, a.TR_DATE FROM loanapp a
                JOIN loan l ON l.LoanBR_CODE = a.BR_CODE AND l.LoanSLC_CODE = a.SLC_CODE AND l.LoanSLT_CODE = a.SLT_CODE AND l.LoanREF_NO = a.REF_NO
                WHERE a.BR_CODE = ? AND a.DOC_NO IS NOT NULL AND a.DOC_NO <> '' AND a.STATUSID IN (1, 2, 4, 5) ORDER BY a.ID DESC LIMIT 1""", people.get(0).get("AccessBR_CODE"));
        assumeTrue(!apps.isEmpty(), "no loan application to find");
        app = apps.get(0);
    }

    private long id() { return ((Number) app.get("ID")).longValue(); }

    @Test
    void findsAnApplicationByItsDocNoStatusAndDate() {
        String day = String.valueOf(app.get("TR_DATE")).substring(0, 10);
        String status = switch (((Number) app.get("STATUSID")).intValue()) { case 1 -> "new"; case 2 -> "verified"; case 4 -> "disapproved"; default -> "cancelled"; };
        var found = workflow.search(status, String.valueOf(app.get("DOC_NO")).trim(), null, day, day, staff);
        assertTrue(found.items().stream().anyMatch((i) -> i.id() == id()), "the application is found by everything at once");
        assertTrue(found.items().stream().allMatch((i) -> i.status() == ((Number) app.get("STATUSID")).intValue()), "only that status");

        String other = status.equals("new") ? "verified" : "new";
        assertTrue(workflow.search(other, String.valueOf(app.get("DOC_NO")).trim(), null, null, null, staff).items().stream().noneMatch((i) -> i.id() == id()), "not under another status");
        assertTrue(workflow.search(null, null, null, "2999-01-01", null, staff).items().isEmpty(), "nothing dated in the future");
    }

    @Test
    void findsItByTheMembersNameInAnyOrderAndCase() {
        Map<String, Object> m = jdbc.queryForMap("SELECT k.LName, k.FName FROM loanapp a JOIN client k ON k.ClientIDBrCode = a.BR_CODE AND k.ClientID = a.CLIENTID WHERE a.ID = ? AND a.BR_CODE = (SELECT AccessBR_CODE FROM access WHERE AccessUserName = ? LIMIT 1)", id(), staff.getName());
        String typed = (String.valueOf(m.get("FName")).trim() + ", " + String.valueOf(m.get("LName")).trim()).toLowerCase(); // first name first, lower case, a comma
        var found = workflow.search(null, null, typed, null, null, staff);
        assertTrue(found.items().stream().anyMatch((i) -> i.id() == id()), "found by " + typed);
        assertTrue(workflow.search(null, null, typed + " zzqxnobody", null, null, staff).items().isEmpty(), "every word must match");
    }

    @Test
    void anEmptySearchListsTheNewestUpToTheCap() {
        var found = workflow.search(null, null, null, null, null, staff);
        assertTrue(found.items().size() <= LoanApplicationWorkflowController.FOUND_MAX);
        assertTrue(!found.items().isEmpty());
        for (int i = 1; i < found.items().size(); i++) assertTrue(found.items().get(i - 1).id() > found.items().get(i).id(), "newest first");
    }

    @Test
    void showsTheGlTransactionsOfAReleasedLoanEachOneBalanced() {
        var released = workflow.search("released", null, null, null, null, staff).items();
        assumeTrue(!released.isEmpty(), "no released loan application on this database");
        var app = released.get(0);
        var gl = workflow.glTransactions(app.id(), staff);
        assertTrue(!gl.transactions().isEmpty(), "a released loan has at least its release");
        assertTrue(gl.transactions().stream().anyMatch((t) -> t.code() == 21 && t.controlNo() == app.voucherControlNo() && t.posted()), "its release voucher, posted");
        for (var t : gl.transactions()) {
            java.math.BigDecimal dr = t.lines().stream().map((l) -> l.debit() == null ? java.math.BigDecimal.ZERO : l.debit()).reduce(java.math.BigDecimal.ZERO, java.math.BigDecimal::add);
            java.math.BigDecimal cr = t.lines().stream().map((l) -> l.credit() == null ? java.math.BigDecimal.ZERO : l.credit()).reduce(java.math.BigDecimal.ZERO, java.math.BigDecimal::add);
            assertEquals(0, dr.compareTo(cr), "transaction " + t.code() + "/" + t.controlNo() + " balances");
            assertTrue(dr.signum() > 0);
        }
    }

    @Test
    void aNewApplicationHasNoGlTransactionsYetAndAnUnknownOneIsRefused() {
        assumeTrue(((Number) app.get("STATUSID")).intValue() == 1 || ((Number) app.get("STATUSID")).intValue() == 2, "the application found is not new or verified");
        assertTrue(workflow.glTransactions(id(), staff).transactions().isEmpty());
        assertEquals(404, assertThrows(ResponseStatusException.class, () -> workflow.glTransactions(-1, staff)).getStatusCode().value());
    }

    @Test
    void refusesAWrongStatusOrDates() {
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> workflow.search("lost", null, null, null, null, staff)).getStatusCode().value());
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> workflow.search(null, null, null, "2026-12-31", "2026-01-01", staff)).getStatusCode().value());
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> workflow.search(null, null, null, "18/12/2026", null, staff)).getStatusCode().value());
    }
}

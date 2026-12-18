package ph.coop.core.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.db.Db;

/**
 * A teller asks for New on Cash Receipt and for a cash drawer; an administrator rejects without a reason (refused), then approves, and exactly that
 * is changed and audited. Temporary users, everything rolled back. Needs V066; runs only when DB_PASSWORD is set.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
@WithMockUser(username = "itest_admin", roles = {"ADMIN"})
class AccessRequestFlowTest {

    @Autowired AccessRequestController requests;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;

    private void user(String name, String level) {
        // the old point-of-sale column (dropped by V075 where it was cleaned out) defaults to a store location that does not exist
        boolean pos = db.columnExists("access", "AccessPOSLocation");
        db.insertReturningId("INSERT INTO access (" + (pos ? "AccessPOSLocation, " : "") + "AccessUserName, AccessFName, AccessLName, AccessLevel, AccessBR_CODE, AccessIsDisabled, AccessStartDay, AccessEndDay, AccessIsHeadCashier, AccessTellerNumber, AccessCurrAssign)"
            + " VALUES (" + (pos ? "NULL, " : "") + "?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", "AccessID", name, "Itest", name, level, 1, 0, 0, 0, 0, 0, "Clerk");
    }

    private static Authentication as(String name, String role) {
        return new TestingAuthenticationToken(name, null, List.of(new SimpleGrantedAuthority(role)));
    }

    private int canNew(String name) {
        return jdbc.queryForObject("SELECT x.CAN_NEW FROM access_trans x JOIN access a ON x.BR_CODE = a.AccessBR_CODE AND x.USERID = a.AccessID WHERE a.AccessUserName = ? AND x.TR_CODE = 10", Integer.class, name);
    }

    @Test void askedRightsAreGivenOnlyWhenAnotherAdministratorApproves() {
        assumeTrue(db.tableExists("ecis_access_request"), "V066 has not been run");
        user("itest_req", "USER");
        user("itest_admin", "ADMIN");
        Authentication teller = as("itest_req", "ROLE_USER");
        Authentication admin = as("itest_admin", "ROLE_ADMIN");

        var asked = requests.ask(new AccessRequestController.Request("TRANSACTION", 10, "I take loan payments at the window"), teller);
        assertEquals("PENDING", asked.status());
        assertTrue(asked.what().contains("transaction type 10"), asked.what());
        assertEquals(asked.id(), requests.ask(new AccessRequestController.Request("TRANSACTION", 10, "asking again for it"), teller).id(), "one waiting request per right");
        assertTrue(requests.list("PENDING").stream().anyMatch((r) -> r.id() == asked.id()));

        var e = assertThrows(ResponseStatusException.class, () -> requests.decide(asked.id(), new AccessRequestController.Decision(false, " ", null, null), admin));
        assertEquals(400, e.getStatusCode().value());
        var approved = requests.decide(asked.id(), new AccessRequestController.Decision(true, "ok", null, null), admin);
        assertEquals("APPROVED", approved.status());
        assertEquals(1, canNew("itest_req"));
        assertEquals(0, jdbc.queryForObject("SELECT x.CAN_FIND FROM access_trans x JOIN access a ON x.BR_CODE = a.AccessBR_CODE AND x.USERID = a.AccessID WHERE a.AccessUserName = 'itest_req' AND x.TR_CODE = 10", Integer.class), "nothing but New");
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'TRANS:10:CAN_NEW' AND entity_id = 'itest_req'", Integer.class));

        var drawer = requests.ask(new AccessRequestController.Request("DRAWER", null, "I am the new teller"), teller);
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> requests.decide(drawer.id(), new AccessRequestController.Decision(true, null, 0, null), admin)).getStatusCode().value());
        // only a drawer added in Cash and teller drawers can be given (94 is a drawer code, but not one added here unless the cooperative did)
        boolean added94 = jdbc.queryForObject("SELECT COUNT(*) FROM glcontrol WHERE GLControlBR_CODE = 1 AND GLControlSLC_CODE = 11 AND GLControlSLT_CODE = 1 AND GLControlSLE_CODE IN (52, 53) AND GLControlCTS_NUM = 94", Integer.class) > 0;
        if (!added94) assertEquals(400, assertThrows(ResponseStatusException.class, () -> requests.decide(drawer.id(), new AccessRequestController.Decision(true, null, 94, null), admin)).getStatusCode().value());
        // the suggestion is the lowest free drawer added for the branch; none when the cooperative has not added any yet
        assumeTrue(drawer.suggestedNumber() > 0, "no free cash drawer is added on this database (Settings > Front Office > Cash and Tellers)");
        requests.decide(drawer.id(), new AccessRequestController.Decision(true, null, drawer.suggestedNumber(), null), admin);
        assertEquals("Clerk,Teller", jdbc.queryForObject("SELECT AccessCurrAssign FROM access WHERE AccessUserName = 'itest_req'", String.class));
        assertEquals(drawer.suggestedNumber(), jdbc.queryForObject("SELECT AccessTellerNumber FROM access WHERE AccessUserName = 'itest_req'", Integer.class));
        assertEquals(2, requests.mine(teller).stream().filter((r) -> "APPROVED".equals(r.status())).count());
    }

    @Test void aSuperAdministratorHasNothingToRequest() {
        assumeTrue(db.tableExists("ecis_access_request"), "V066 has not been run");
        user("itest_super", "SUPERADMIN");
        Authentication sup = new TestingAuthenticationToken("itest_super", null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN"), new SimpleGrantedAuthority("ROLE_SUPERADMIN")));
        var e = assertThrows(ResponseStatusException.class, () -> requests.ask(new AccessRequestController.Request("TRANSACTION", 10, "I take loan payments at the window"), sup));
        assertEquals(409, e.getStatusCode().value());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_access_request WHERE username = 'itest_super'", Integer.class), "nothing was stored");
    }

    @Test void aDepartmentIsTheOneTheAdministratorChoosesAndFrontOfficeOnlySwitchesOn() {
        assumeTrue(db.tableExists("ecis_access_request"), "V066 has not been run");
        user("itest_req", "USER");
        user("itest_admin", "ADMIN");
        Authentication teller = as("itest_req", "ROLE_USER");
        Authentication admin = as("itest_admin", "ROLE_ADMIN");
        Integer dept = jdbc.queryForObject("SELECT MIN(DeptID) FROM dept WHERE COALESCE(DeptIsDisabled, 0) = 0", Integer.class);
        assumeTrue(dept != null, "no department is switched on");

        var asked = requests.ask(new AccessRequestController.Request("DEPARTMENT", null, "My postings are refused for no department"), teller);
        assertEquals("A department on the account", asked.what());
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> requests.decide(asked.id(), new AccessRequestController.Decision(true, null, null, null), admin)).getStatusCode().value(), "a department must be chosen");
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> requests.decide(asked.id(), new AccessRequestController.Decision(true, null, null, 987654), admin)).getStatusCode().value(), "only one of the cooperative's");
        requests.decide(asked.id(), new AccessRequestController.Decision(true, null, null, dept), admin);
        assertEquals(dept, jdbc.queryForObject("SELECT AccessDepartment FROM access WHERE AccessUserName = 'itest_req'", Integer.class));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'UPDATE:AccessDepartment' AND entity_id = 'itest_req'", Integer.class));
        assertEquals(409, assertThrows(ResponseStatusException.class, () -> requests.ask(new AccessRequestController.Request("DEPARTMENT", null, "asking once more"), teller)).getStatusCode().value(), "already has one");

        jdbc.update("UPDATE access SET AccessCanAccessFrontOffice = 0 WHERE AccessUserName = 'itest_req'");
        var fo = requests.ask(new AccessRequestController.Request("FRONT_OFFICE", null, "I work at the teller window"), teller);
        requests.decide(fo.id(), new AccessRequestController.Decision(true, null, null, null), admin);
        assertEquals(1, jdbc.queryForObject("SELECT AccessCanAccessFrontOffice FROM access WHERE AccessUserName = 'itest_req'", Integer.class));
        assertEquals("Clerk", jdbc.queryForObject("SELECT AccessCurrAssign FROM access WHERE AccessUserName = 'itest_req'", String.class), "nothing else changed");
    }

    @Test void aRoleIsTheOneOfThoseAskedForThatTheAdministratorChooses() {
        assumeTrue(db.columnExists("ecis_access_request", "roles"), "V078 has not been run");
        user("itest_req", "USER");
        user("itest_admin", "ADMIN");
        Authentication clerk = as("itest_req", "ROLE_USER");
        Authentication admin = as("itest_admin", "ROLE_ADMIN");

        var asked = requests.ask(new AccessRequestController.Request("ROLE", null, "I encode the journals", List.of("ACCOUNTANT", "BOOKKEEPER")), clerk);
        assertEquals("The Accountant or Bookkeeper role", asked.what());
        assertEquals(List.of("ACCOUNTANT", "BOOKKEEPER"), asked.roles());
        assertEquals(asked.id(), requests.ask(new AccessRequestController.Request("ROLE", null, "asking again", List.of("ACCOUNTANT", "BOOKKEEPER")), clerk).id(), "one waiting request per refusal");
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> requests.decide(asked.id(), new AccessRequestController.Decision(true, null, null, null, "AUDITOR"), admin)).getStatusCode().value(), "only a role asked for");
        var approved = requests.decide(asked.id(), new AccessRequestController.Decision(true, null, null, null, "BOOKKEEPER"), admin);
        assertEquals("Role Bookkeeper given", approved.applied());
        assertEquals(List.of("BOOKKEEPER"), jdbc.queryForList("SELECT role FROM ecis_user_role WHERE username = 'itest_req' ORDER BY role", String.class), "that one role and nothing else");
        assertEquals(409, assertThrows(ResponseStatusException.class, () -> requests.ask(new AccessRequestController.Request("ROLE", null, "once more", List.of("ACCOUNTANT", "BOOKKEEPER")), clerk)).getStatusCode().value(), "already has one");
    }

    @Test void theRequesterCanWithdrawButNotDecide() {
        assumeTrue(db.tableExists("ecis_access_request"), "V066 has not been run");
        user("itest_req", "USER");
        Authentication teller = as("itest_req", "ROLE_ADMIN");
        var asked = requests.ask(new AccessRequestController.Request("TRANSACTION", 10, "I take loan payments at the window"), teller);
        assertEquals(403, assertThrows(ResponseStatusException.class, () -> requests.decide(asked.id(), new AccessRequestController.Decision(true, null, null, null), teller)).getStatusCode().value());
        assertEquals("CANCELLED", requests.cancel(asked.id(), teller).status());
    }
}

package ph.coop.core.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.transaction.annotation.Transactional;

/** Saving a person's account setup (Settings > Users): a switch such as Access disabled is written and audited. Rolled back. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false", "coop.edit.enabled=true"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
@WithMockUser(username = "tester", roles = {"ADMIN", "SUPERADMIN"})
class UserProfileEditTest {

    @Autowired UserProfileController profiles;
    @Autowired JdbcTemplate jdbc;

    private String person;
    private final Authentication tester = new TestingAuthenticationToken("tester", null, "ROLE_ADMIN", "ROLE_SUPERADMIN");

    @BeforeEach
    void ready() {
        assumeTrue(!jdbc.queryForList("SELECT 1 FROM access WHERE AccessUserName = 'tester' AND AccessLevel = 'SUPERADMIN'").isEmpty(), "no tester super administrator");
        List<String> p = jdbc.queryForList("SELECT AccessUserName FROM access WHERE UPPER(AccessLevel) = 'USER' AND COALESCE(AccessIsDisabled, 0) = 0 AND AccessUserName <> 'tester' ORDER BY AccessID LIMIT 1", String.class);
        assumeTrue(!p.isEmpty());
        person = p.get(0);
    }

    private String stored(String column) {
        return jdbc.queryForObject("SELECT CAST(" + column + " AS CHAR(20)) FROM access WHERE AccessUserName = ?", String.class, person);
    }

    @Test void switchesAnAccountOffAndOnAgain() {
        String was = stored("AccessIsDisabled");
        profiles.edit(person, new UserProfileController.EditRequest(Map.of("AccessIsDisabled", new UserProfileController.Change(was, "1"))), tester);
        assertEquals(1, Integer.parseInt(stored("AccessIsDisabled").trim()));
        profiles.edit(person, new UserProfileController.EditRequest(Map.of("AccessIsDisabled", new UserProfileController.Change("1", "0"))), tester);
        assertEquals(0, Integer.parseInt(stored("AccessIsDisabled").trim()));
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'UPDATE:AccessIsDisabled' AND entity_id = ?", Integer.class, person));
    }

    /** The teller number is chosen from the branch's free drawers: a number that is not one (2 is never a drawer) is refused; empty is no drawer. */
    @Test void theTellerNumberIsOnlyAFreeDrawer() {
        String was = stored("AccessTellerNumber");
        var e = org.junit.jupiter.api.Assertions.assertThrows(org.springframework.web.server.ResponseStatusException.class, () ->
            profiles.edit(person, new UserProfileController.EditRequest(Map.of("AccessTellerNumber", new UserProfileController.Change(was, "2"))), tester));
        assertEquals(400, e.getStatusCode().value());
        profiles.edit(person, new UserProfileController.EditRequest(Map.of("AccessTellerNumber", new UserProfileController.Change(was, ""))), tester);
        assertEquals(null, stored("AccessTellerNumber"));
    }

    /** The longest column names still shown: their audit action (UPDATE:<column>) once overflowed the 40 characters the audit log held, and the save failed. */
    @Test void savesTheSettingsWithTheLongestNames() {
        for (String column : List.of("AccessCanApproveLoanApplication", "AccessCanVerifyLoanApplication")) {
            String was = stored(column);
            String to = "1".equals(was == null ? null : was.trim()) ? "0" : "1";
            profiles.edit(person, new UserProfileController.EditRequest(Map.of(column, new UserProfileController.Change(was, to))), tester);
            assertEquals(to, stored(column).trim(), column);
            assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = ? AND entity_id = ?", Integer.class, "UPDATE:" + column, person), column);
        }
    }

    /** A user made without copied permissions has no transaction rights at all: every type is still listed, and ticking New creates the row. */
    @Test void givesATransactionRightThePersonNeverHad() {
        // a person made without copied permissions has no rights at all (rolled back with the rest)
        int branch = jdbc.queryForObject("SELECT AccessBR_CODE FROM access WHERE AccessUserName = ?", Integer.class, this.person);
        String person = accounts.create(new UserAccountController.NewUser("zz.norights", "Nora", null, "Zztest", branch, "USER", null, null), tester).username();
        int code = jdbc.queryForObject("SELECT MIN(TransTypeID) FROM transtype", Integer.class);
        var listed = profiles.transactionTypes(person, tester).rows().stream().filter((r) -> r.code() == code).findFirst().orElseThrow();
        assertFalse(listed.allowed().get(1), "New starts off");
        profiles.editTransactionTypes(person, new UserProfileController.TransEditRequest(List.of(new UserProfileController.TransChange(code, "CAN_NEW", true))), tester);
        assertEquals(1, jdbc.queryForObject("SELECT CAN_NEW FROM access_trans x JOIN access a ON x.BR_CODE = a.AccessBR_CODE AND x.USERID = a.AccessID WHERE a.AccessUserName = ? AND x.TR_CODE = ?", Integer.class, person, code));
        assertEquals(0, jdbc.queryForObject("SELECT CAN_FIND FROM access_trans x JOIN access a ON x.BR_CODE = a.AccessBR_CODE AND x.USERID = a.AccessID WHERE a.AccessUserName = ? AND x.TR_CODE = ?", Integer.class, person, code));
    }

    @Autowired UserAccountController accounts;

    @Test void grantingMembershipOfficerSwitchesOnEveryMemberPermission() {
        List<String> cols = UserAccountController.memberTabSwitches().stream().map(UserProfileController.Spec::column).toList();
        assertEquals(List.of("AccessCanEditClient", "AccessCanEditClientImages"), cols);
        jdbc.update("DELETE FROM ecis_user_role WHERE username = ? AND role = 'MEMBERSHIP_OFFICER'", person);
        jdbc.update("UPDATE access SET " + String.join(", ", cols.stream().map((c) -> c + " = 0").toList()) + " WHERE AccessUserName = ?", person);

        var granted = accounts.grant(person, "MEMBERSHIP_OFFICER", tester);

        assertEquals(cols.size(), granted.switchedOn().size());
        for (String c : cols) assertEquals("1", stored(c).trim(), c);
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_user_role WHERE username = ? AND role = 'MEMBERSHIP_OFFICER'", Integer.class, person));
        assertEquals(cols.size(), jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE entity_id = ? AND action LIKE 'UPDATE:%' AND reason = 'Switched on with the Membership Officer role'", Integer.class, person));

        // granting again changes nothing; taking the role away leaves the permissions on
        assertTrue(accounts.grant(person, "MEMBERSHIP_OFFICER", tester).switchedOn().isEmpty());
        accounts.revoke(person, "MEMBERSHIP_OFFICER", tester);
        for (String c : cols) assertEquals("1", stored(c).trim(), c);
    }

    @Test void nobodyMakesThemselvesAnOfficerThisWay() {
        jdbc.update("DELETE FROM ecis_user_role WHERE username = 'tester' AND role = 'MEMBERSHIP_OFFICER'");
        var e = assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> accounts.grant("tester", "MEMBERSHIP_OFFICER", tester));
        assertTrue(e.getReason().contains("your own account"));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_user_role WHERE username = 'tester' AND role = 'MEMBERSHIP_OFFICER'", Integer.class));
    }

    @Test void nobodyGivesThemselvesOrTakesAwayAnyRole() {
        jdbc.update("DELETE FROM ecis_user_role WHERE username = 'tester'");
        jdbc.update("INSERT INTO ecis_user_role (username, role, granted_by, granted_at) VALUES ('tester', 'AUDITOR', 'someone', NOW())");
        for (String role : List.of("ACCOUNTANT", "BOOKKEEPER", "PURCHASE_APPROVER")) {
            var e = assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> accounts.grant("tester", role, tester), role);
            assertEquals(403, e.getStatusCode().value());
            assertTrue(e.getReason().contains("your own account") && e.getReason().contains("nothing was saved"), e.getReason());
        }
        // any spelling of their own name
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> accounts.grant("TESTER", "ACCOUNTANT", tester));
        var e = assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> accounts.revoke("tester", "AUDITOR", tester));
        assertTrue(e.getReason().contains("take away from yourself"), e.getReason());
        assertEquals(List.of("AUDITOR"), jdbc.queryForList("SELECT role FROM ecis_user_role WHERE username = 'tester'", String.class), "nothing changed");
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE entity_id = 'tester' AND action IN ('ROLE_GRANTED', 'ROLE_REVOKED') AND username = 'tester'", Integer.class));
    }

    @Test void otherRolesTouchNoPermission() {
        jdbc.update("DELETE FROM ecis_user_role WHERE username = ? AND role = 'ACCOUNTANT'", person);
        String was = stored("AccessCanEditClient");
        assertTrue(accounts.grant(person, "ACCOUNTANT", tester).switchedOn().isEmpty());
        assertEquals(was, stored("AccessCanEditClient"));
    }

    @Test void savesAnotherSwitch() {
        String was = stored("AccessCanEditClient");
        String to = "1".equals(was == null ? null : was.trim()) ? "0" : "1";
        profiles.edit(person, new UserProfileController.EditRequest(Map.of("AccessCanEditClient", new UserProfileController.Change(was, to))), tester);
        assertEquals(to, stored("AccessCanEditClient").trim());
    }
}

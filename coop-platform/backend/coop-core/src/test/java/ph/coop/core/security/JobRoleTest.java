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
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.config.Policies;
import ph.coop.core.db.Db;
import ph.coop.core.security.JobRoleController.Change;
import ph.coop.core.security.JobRoleController.Right;

@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false", "coop.edit.enabled=true"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
@WithMockUser(username = "ana", roles = {"ADMIN"})
class JobRoleTest {

    @Autowired JobRoleController roles;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;
    @Autowired Policies policies;

    private final Authentication ana = new TestingAuthenticationToken("ana", "x", "ROLE_ADMIN");

    @Test
    void aJobRoleIsAddedChangedWithAReasonAndRemoved() {
        assumeTrue(db.tableExists("ecis_job_role"), "job roles are set up (V080)");
        int type = jdbc.queryForObject("SELECT MIN(TransTypeID) FROM transtype", Integer.class);
        var made = roles.save("TEST_TELLER", new Change("Test teller", null, List.of("AccessCanAccessFrontOffice"), List.of(new Right(type, "CAN_NEW")), List.of(), null), ana);
        assertEquals(List.of("AccessCanAccessFrontOffice"), made.switches());
        assertEquals(List.of(new Right(type, "CAN_NEW")), made.rights());
        var change = new Change("Test teller", null, List.of("AccessCanAccessFrontOffice", "AccessIsHeadCashier"), List.of(), List.of(), null);
        assertThrows(ResponseStatusException.class, () -> roles.save("TEST_TELLER", change, ana), "a change needs a reason");
        roles.save("TEST_TELLER", new Change("Test teller", null, change.switches(), List.of(), List.of(), "also counts the drawers"), ana);
        assertThrows(ResponseStatusException.class, () -> roles.save("TEST_X", new Change("X", null, List.of("AccessIsDisabled"), List.of(), List.of(), null), ana), "not a switch a role gives");
        assertThrows(ResponseStatusException.class, () -> roles.save("TEST_X", new Change("X", null, List.of(), List.of(new Right(type, "CAN_DELETE")), List.of(), null), ana));
        assertThrows(ResponseStatusException.class, () -> roles.remove("TEST_TELLER", null, ana), "a removal needs a reason");
        roles.remove("TEST_TELLER", "test", ana);
        assertTrue(roles.list().stream().noneMatch((r) -> r.code().equals("TEST_TELLER")));
    }

    @Test
    void theUsualRolesAreAddedOnce() {
        assumeTrue(db.tableExists("ecis_job_role"), "job roles are set up (V080)");
        int before = roles.list().size();
        roles.addUsual(ana);
        int after = roles.list().size();
        assertTrue(roles.list().stream().anyMatch((r) -> r.code().equals("TELLER")));
        assertEquals(after, roles.addUsual(ana).size(), "a second time adds nothing");
        assertTrue(after - before <= 4);
    }

    @Test
    void conflictingRolesNeedAReasonAndAChangedRoleReachesItsHolders() {
        assumeTrue(db.tableExists("ecis_job_role_holder"), "role holders are set up (V081)");
        assumeTrue(policies.on(Policies.PROFILE_EDITS), "person changes are switched on");
        String user = jdbc.queryForObject("SELECT MIN(AccessUserName) FROM access WHERE AccessUserName <> 'ana'", String.class);
        int type = jdbc.queryForObject("SELECT MIN(TransTypeID) FROM transtype", Integer.class);
        roles.save("TEST_MAKER", new Change("Test maker", null, List.of("AccessCanAddLoanApplication"), List.of(), List.of(), null), ana);
        roles.save("TEST_CHECKER", new Change("Test checker", null, List.of("AccessCanApproveLoanApplication"), List.of(), List.of("TEST_MAKER"), null), ana);
        assertThrows(ResponseStatusException.class, () -> roles.hold(user, new JobRoleController.Held(List.of("TEST_MAKER", "TEST_CHECKER"), null), ana), "both need a reason");
        assertEquals(List.of("TEST_CHECKER", "TEST_MAKER"), roles.hold(user, new JobRoleController.Held(List.of("TEST_MAKER", "TEST_CHECKER"), "only two staff"), ana));

        jdbc.update("UPDATE access SET AccessIsHeadCashier = '0' WHERE AccessUserName = ?", user);
        roles.save("TEST_MAKER", new Change("Test maker", null, List.of("AccessCanAddLoanApplication", "AccessIsHeadCashier"), List.of(new Right(type, "CAN_FIND")), List.of(), "counts cash too"), ana);
        assertEquals("1", jdbc.queryForObject("SELECT AccessIsHeadCashier FROM access WHERE AccessUserName = ?", String.class, user).trim(), "an added setting reaches the holder");
        assertEquals(1, jdbc.queryForObject("SELECT t.CAN_FIND FROM access_trans t JOIN access a ON a.AccessBR_CODE = t.BR_CODE AND a.AccessID = t.USERID WHERE a.AccessUserName = ? AND t.TR_CODE = ?", Integer.class, user, type));
        roles.save("TEST_MAKER", new Change("Test maker", null, List.of("AccessCanAddLoanApplication"), List.of(new Right(type, "CAN_FIND")), List.of(), "back to loans"), ana);
        assertEquals("0", jdbc.queryForObject("SELECT AccessIsHeadCashier FROM access WHERE AccessUserName = ?", String.class, user).trim(), "a dropped setting is taken");
        assertEquals(List.of(user), roles.list().stream().filter((r) -> r.code().equals("TEST_MAKER")).findFirst().orElseThrow().holders());
        assertEquals(List.of("TEST_CHECKER"), roles.hold(user, new JobRoleController.Held(List.of("TEST_CHECKER"), null), ana), "taking a role needs no reason");
    }
}

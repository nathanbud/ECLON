package ph.coop.core.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.db.Db;
import ph.coop.core.security.JobRoleController.Change;
import ph.coop.core.security.JobRoleController.Right;

@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@Transactional
@WithMockUser(username = "ana", roles = {"ADMIN"})
class JobRoleTest {

    @Autowired JobRoleController roles;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;

    private final Authentication ana = new TestingAuthenticationToken("ana", "x", "ROLE_ADMIN");

    @Test
    void aJobRoleIsAddedChangedWithAReasonAndRemoved() {
        assumeTrue(db.tableExists("ecis_job_role"), "job roles are set up (V080)");
        int type = jdbc.queryForObject("SELECT MIN(TransTypeID) FROM transtype", Integer.class);
        var made = roles.save("TEST_TELLER", new Change("Test teller", null, List.of("AccessCanAccessFrontOffice"), List.of(new Right(type, "CAN_NEW")), null), ana);
        assertEquals(List.of("AccessCanAccessFrontOffice"), made.switches());
        assertEquals(List.of(new Right(type, "CAN_NEW")), made.rights());
        var change = new Change("Test teller", null, List.of("AccessCanAccessFrontOffice", "AccessIsHeadCashier"), List.of(), null);
        assertThrows(ResponseStatusException.class, () -> roles.save("TEST_TELLER", change, ana), "a change needs a reason");
        roles.save("TEST_TELLER", new Change("Test teller", null, change.switches(), List.of(), "also counts the drawers"), ana);
        assertThrows(ResponseStatusException.class, () -> roles.save("TEST_X", new Change("X", null, List.of("AccessIsDisabled"), List.of(), null), ana), "not a switch a role gives");
        assertThrows(ResponseStatusException.class, () -> roles.save("TEST_X", new Change("X", null, List.of(), List.of(new Right(type, "CAN_DELETE")), null), ana));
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
}

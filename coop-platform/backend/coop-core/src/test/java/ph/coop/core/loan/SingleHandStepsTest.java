package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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

/** Working alone is lifted step by step: only the steps given, a reason when one is added, audited; an older grant covers every step. Rolled back. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
@WithMockUser(username = "itest_admin", roles = {"ADMIN"})
class SingleHandStepsTest {

    @Autowired SingleHandGrants grants;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;

    @Test void storedStepsReadAsAList() {
        assertEquals(SingleHandGrants.STEPS, SingleHandGrants.steps(null), "an older grant covers every step");
        assertEquals(List.of("RELEASE_POST"), SingleHandGrants.steps("RELEASE_POST,NOT_A_STEP"));
    }

    @Test void onlyTheStepsGivenAreLifted() {
        assumeTrue(db.columnExists("ecis_single_hand", "steps"), "V079 has not been run");
        List<String> users = jdbc.queryForList("SELECT AccessUserName FROM access WHERE COALESCE(AccessIsDisabled, 0) = 0 AND AccessUserName <> 'itest_admin' ORDER BY AccessID LIMIT 1", String.class);
        assumeTrue(!users.isEmpty(), "no enabled user");
        String who = users.get(0);
        jdbc.update("DELETE FROM ecis_single_hand WHERE username = ?", who);
        Authentication admin = new TestingAuthenticationToken("itest_admin", null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));

        assertEquals(400, assertThrows(ResponseStatusException.class, () -> grants.grant(who, new SingleHandGrants.Reason(" ", List.of("RELEASE_POST")), admin)).getStatusCode().value(), "adding needs a reason");
        grants.grant(who, new SingleHandGrants.Reason("Only two of us this week", List.of("RELEASE_POST", "VOUCHER_POST")), admin);
        assertTrue(grants.has(who, SingleHandGrants.RELEASE_POST));
        assertFalse(grants.has(who, SingleHandGrants.RELEASE_APPROVE), "a step not given stays with another person");

        grants.grant(who, new SingleHandGrants.Reason(null, List.of("VOUCHER_POST")), admin);
        assertFalse(grants.has(who, SingleHandGrants.RELEASE_POST), "taking one away needs no reason");
        assertTrue(grants.has(who, SingleHandGrants.VOUCHER_POST));
        assertEquals("Only two of us this week", jdbc.queryForObject("SELECT reason FROM ecis_single_hand WHERE username = ?", String.class, who), "the remaining step keeps its reason");
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'loan.single-hand.steps' AND entity_id = ?", Integer.class, who));

        grants.grant(who, new SingleHandGrants.Reason(null, List.of()), admin);
        assertFalse(grants.has(who, SingleHandGrants.VOUCHER_POST), "no steps left: no exception");
    }
}

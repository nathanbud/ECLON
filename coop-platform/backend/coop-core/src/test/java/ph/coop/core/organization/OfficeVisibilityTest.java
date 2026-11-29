package ph.coop.core.organization;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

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
import ph.coop.core.db.Db;

/** Whether offices are shown to administrators and staff, against the database, rolled back: off by default, only a super administrator switches it, with a reason, audited. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class OfficeVisibilityTest {

    @Autowired OfficeVisibility visibility;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;

    private static Authentication as(String user, String... auths) {
        Authentication a = new TestingAuthenticationToken(user, "x", auths);
        SecurityContextHolder.getContext().setAuthentication(a);
        return a;
    }

    @BeforeEach
    void ready() {
        assumeTrue(db.allTablesExist("ecis_setting", "ecis_audit_log"), "a database with the settings table");
        // The app's database user may not delete settings; off is any value but "true" (rolled back after each test).
        jdbc.update("UPDATE ecis_setting SET setting_value = 'false' WHERE setting_key = ?", OfficeVisibility.KEY);
    }

    @Test
    void isOffUntilASuperAdministratorSwitchesItOnAndIsAudited() {
        as("tester", "ROLE_ADMIN");
        assertFalse(visibility.get().shown());
        Authentication sa = as("chief", "ROLE_ADMIN", "ROLE_SUPERADMIN");
        int before = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'office.visibility'", Integer.class);
        assertTrue(visibility.set(new OfficeVisibility.Change(true, "Second office opening"), sa).shown());
        assertEquals(before + 1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'office.visibility'", Integer.class));
        assertFalse(visibility.set(new OfficeVisibility.Change(false, "Back to one office"), sa).shown());
    }

    @Test
    void anAdministratorCannotSwitchIt() {
        Authentication admin = as("tester", "ROLE_ADMIN");
        assertThrows(AccessDeniedException.class, () -> visibility.set(new OfficeVisibility.Change(true, "Want to see offices"), admin));
    }

    @Test
    void needsAReason() {
        Authentication sa = as("chief", "ROLE_ADMIN", "ROLE_SUPERADMIN");
        assertThrows(ResponseStatusException.class, () -> visibility.set(new OfficeVisibility.Change(true, " "), sa));
        assertFalse(visibility.shown());
    }
}

package ph.coop.core.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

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

/** The cooperative's default colour theme: green unless an administrator chooses another, audited; nobody else changes it. Rolled back. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class AppearanceTest {

    @Autowired AppearanceController appearance;
    @Autowired JdbcTemplate jdbc;
    @Autowired ph.coop.core.db.Db db;

    private static Authentication as(String... roles) {
        Authentication a = new TestingAuthenticationToken("boss", "x", roles);
        SecurityContextHolder.getContext().setAuthentication(a);
        return a;
    }

    @Test
    void anUnknownOrMissingValueIsGreen() {
        assertEquals("green", AppearanceController.known(null));
        assertEquals("green", AppearanceController.known("orange"));
        assertEquals("teal", AppearanceController.known(" teal "));
    }

    @Test
    void anAdministratorSetsTheDefaultAndItIsAudited() {
        assumeTrue(db.allTablesExist("ecis_setting", "ecis_audit_log"), "the settings and audit tables");
        String to = "blue".equals(appearance.get().defaultTheme()) ? "teal" : "blue";
        int audits = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'appearance.default_theme'", Integer.class);

        assertEquals(to, appearance.set(new AppearanceController.Change(to), as("ROLE_ADMIN")).defaultTheme());
        assertEquals(to, appearance.get().defaultTheme());
        appearance.set(new AppearanceController.Change(to), as("ROLE_ADMIN"));
        assertEquals(audits + 1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'appearance.default_theme'", Integer.class), "the same colour again changes nothing");

        var e = assertThrows(ResponseStatusException.class, () -> appearance.set(new AppearanceController.Change("neon"), as("ROLE_ADMIN")));
        assertTrue(e.getReason().contains("not one of the colour themes"), e.getReason());
    }

    @Test
    void someoneWhoIsNotAnAdministratorCannot() {
        as("PERM_MEMBER_EDIT");
        assertThrows(AccessDeniedException.class, () -> appearance.set(new AppearanceController.Change("blue"), SecurityContextHolder.getContext().getAuthentication()));
    }
}

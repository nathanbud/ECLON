package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.db.Db;

/**
 * Supervisor overrides sent to one supervisor by name, approval ceilings, the supervisor signing at the teller's window, and End Day lapsing what was not
 * used, on the real tables; everything is rolled back. Reads the limits in force (Teller limits). Needs V065
 * and, in branch 1, a teller and a head cashier who are not administrators; skips otherwise. Runs only when DB_PASSWORD is set.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class OverrideNamedSupervisorTest {

    @Autowired OverrideController overrides;
    @Autowired JdbcTemplate jdbc;
    @Autowired Db db;
    @Autowired TellerLimits limits;

    private static final String NOT_ADMIN = "COALESCE(AccessIsDisabled, 0) = 0 AND UPPER(COALESCE(AccessLevel, '')) NOT IN ('ADMIN', 'SUPERADMIN')";

    private String user(String where) {
        List<Map<String, Object>> r = jdbc.queryForList("SELECT AccessUserName FROM access WHERE AccessBR_CODE = 1 AND " + NOT_ADMIN + " AND " + where
            + " AND AccessUserName NOT IN (SELECT username FROM ecis_user_role WHERE role = 'MANAGER') ORDER BY AccessID LIMIT 1");
        return r.isEmpty() ? null : (String) r.get(0).get("AccessUserName");
    }

    /** A user of branch 1 that lives only inside this test's transaction, for a database without a suitable one (the small test copy). */
    private String temporaryUser(String name, boolean headCashier) {
        boolean pos = db.columnExists("access", "AccessPOSLocation"); // the old point-of-sale column, dropped by V075 where it was cleaned out
        db.insertReturningId("INSERT INTO access (" + (pos ? "AccessPOSLocation, " : "") + "AccessUserName, AccessFName, AccessLName, AccessLevel, AccessBR_CODE, AccessIsDisabled, AccessStartDay, AccessEndDay, AccessIsHeadCashier)"
            + " VALUES (" + (pos ? "NULL, " : "") + "?, ?, ?, ?, ?, ?, ?, ?, ?)", "AccessID", name, "Itest", name, "USER", 1, 0, 0, 0, headCashier ? 1 : 0);
        return name;
    }

    private static Authentication as(String name) {
        return new TestingAuthenticationToken(name, null, List.of(new SimpleGrantedAuthority("ROLE_USER")));
    }

    private static int status(ResponseStatusException e) {
        return e.getStatusCode().value();
    }

    @Test
    void aRequestSentByNameReachesOnlyThatSupervisorWithinTheirCeilingAndLapsesAtEndDay() {
        assumeTrue(db.columnExists("ecis_fo_override", "asked_of"), "V065 has not been run");
        String foundTeller = user("COALESCE(AccessIsHeadCashier, 0) = 0");
        String foundHead = user("COALESCE(AccessIsHeadCashier, 0) = 1");
        final String teller = foundTeller != null ? foundTeller : temporaryUser("itest_teller", false);
        final String head = foundHead != null ? foundHead : temporaryUser("itest_head", true);
        Authentication t = as(teller);
        Authentication h = as(head);
        Authentication boss = new TestingAuthenticationToken("itest-boss", null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));

        // the head cashier is offered up to their ceiling (Teller limits) and not above it
        BigDecimal ceiling = limits.allowLimit(TellerLimits.Tier.HEAD_CASHIER);
        assumeTrue(ceiling != null && ceiling.compareTo(new BigDecimal("50000")) >= 0, "the head cashier's ceiling is set below the 50,000 this test uses");
        BigDecimal above = ceiling.add(BigDecimal.ONE);
        // the picker lists only people who can sign in, which a temporary user cannot
        if (foundHead != null) {
            assertTrue(overrides.approvers(new BigDecimal("50000"), t).stream().anyMatch((a) -> a.username().equals(head)));
            assertFalse(overrides.approvers(above, t).stream().anyMatch((a) -> a.username().equals(head)));
        }

        String what = "itest withdrawal 50000.00 for a named supervisor";
        OverrideController.Override ask = overrides.ask(new OverrideController.Request(null, "SAV_DISB_LIMIT", what, new BigDecimal("50000.00"), new BigDecimal("20000.00"), head), t);
        assertEquals("PENDING", ask.status());
        assertEquals(head, ask.askedOf());
        assertTrue(overrides.pending(h).stream().anyMatch((o) -> o.id() == ask.id()), "it waits on the named supervisor's screen");
        assertTrue(overrides.pending(t).isEmpty(), "a teller decides nothing");

        // only the named supervisor may decide it
        ResponseStatusException other = assertThrows(ResponseStatusException.class, () -> overrides.decide(ask.id(), new OverrideController.Decision(true, null), boss));
        assertEquals(HttpStatus.FORBIDDEN.value(), status(other));

        // over the head cashier's ceiling: refused when naming them
        ResponseStatusException over = assertThrows(ResponseStatusException.class,
            () -> overrides.ask(new OverrideController.Request(null, "SAV_DISB_LIMIT", "itest above the ceiling", above, null, head), t));
        assertTrue(over.getReason().contains("Name a manager"), over.getReason());
        // a teller is no supervisor
        String otherTeller = user("COALESCE(AccessIsHeadCashier, 0) = 0 AND AccessUserName <> '" + teller.replace("'", "''") + "'");
        if (otherTeller != null) {
            assertThrows(ResponseStatusException.class, () -> overrides.ask(new OverrideController.Request(null, "SAV_DISB_LIMIT", "itest x", BigDecimal.TEN, null, otherTeller), t));
        }

        // asking the same thing again replaces the waiting one
        OverrideController.Override again = overrides.ask(new OverrideController.Request(null, "SAV_DISB_LIMIT", what, new BigDecimal("50000.00"), new BigDecimal("20000.00"), head), t);
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM ecis_fo_override WHERE id = ?", String.class, ask.id()));

        OverrideController.Override done = overrides.decide(again.id(), new OverrideController.Decision(true, null), h);
        assertEquals("APPROVED", done.status());
        assertEquals(OverrideController.OWN_SCREEN, done.decidedWhere());

        // a wrong password at the window allows nothing and is a 403, so the teller stays signed in
        OverrideController.Override third = overrides.ask(new OverrideController.Request(null, "SAV_DISB_LIMIT", "itest at the window", new BigDecimal("30000.00"), null, null), t);
        ResponseStatusException wrong = assertThrows(ResponseStatusException.class,
            () -> overrides.approveHere(third.id(), new OverrideController.HereApproval(head, "certainly-not-the-password"), t));
        assertEquals(HttpStatus.FORBIDDEN.value(), status(wrong));
        assertEquals("PENDING", jdbc.queryForObject("SELECT status FROM ecis_fo_override WHERE id = ?", String.class, third.id()));
        ResponseStatusException own = assertThrows(ResponseStatusException.class,
            () -> overrides.approveHere(third.id(), new OverrideController.HereApproval(teller, "x"), t));
        assertTrue(own.getReason().contains("own request"), own.getReason());

        // End Day: the approval not spent and the request still waiting both lapse
        int lapsed = OverrideLapse.lapse(jdbc, 1, "itest");
        assertTrue(lapsed >= 2);
        assertEquals("LAPSED", jdbc.queryForObject("SELECT status FROM ecis_fo_override WHERE id = ?", String.class, again.id()));
        assertEquals("LAPSED", jdbc.queryForObject("SELECT status FROM ecis_fo_override WHERE id = ?", String.class, third.id()));
    }
}

package ph.coop.core.deposit;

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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Time deposit terms set up per type: added, changed with a reason, switched off; once a type has its own, they are what it offers instead of what past certificates used. Rolled back. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
@WithMockUser(username = "tester", roles = "ADMIN")
class TimeDepositTermTest {

    @Autowired TimeDepositTermController controller;
    @Autowired TimeDepositTerms terms;
    @Autowired JdbcTemplate jdbc;
    int type;

    @BeforeEach
    void ready() {
        assumeTrue(!jdbc.queryForList("SELECT 1 FROM access WHERE AccessUserName = 'tester'").isEmpty(), "no tester account");
        assumeTrue(terms.ready(), "V072 has not been applied here");
        List<Integer> t = jdbc.queryForList("SELECT SLTypeSLT_CODE FROM sltype WHERE SLTypeBR_CODE = 1 AND SLTypeSLC_CODE = 24 ORDER BY SLTypeSLT_CODE LIMIT 1", Integer.class);
        assumeTrue(!t.isEmpty(), "no time deposit type here");
        type = t.get(0);
        assumeTrue(!terms.hasOwn(1, type), "time deposit type " + type + " already has its own terms here");
    }

    private Authentication me() {
        return SecurityContextHolder.getContext().getAuthentication();
    }

    private static TimeDepositTermController.TermIn in(String std, String min, String max, boolean off, String reason) {
        return new TimeDepositTermController.TermIn(new BigDecimal(std), new BigDecimal(min), new BigDecimal(max), off, reason);
    }

    @Test void aTypeWithItsOwnTermsOffersOnlyThose() {
        controller.save(type, 400, in("4", "3.5", "4.5", false, null), me());
        Map<Integer, TimeDepositTerms.Rates> offered = terms.offered(1, type);
        assertEquals(List.of(400), List.copyOf(offered.keySet()));
        assertEquals(0, new BigDecimal("4").compareTo(offered.get(400).usual()));
        assertEquals(0, new BigDecimal("3.5").compareTo(offered.get(400).min()));
        assertEquals("Added a 400-day term", jdbc.queryForObject("SELECT reason FROM ecis_audit_log WHERE action = 'td.term.add' AND entity_id = ?", String.class, "1/" + type + "/400"));
    }

    @Test void aChangeNeedsAReasonAndASwitchedOffTermIsNotOffered() {
        controller.save(type, 365, in("4", "4", "4", false, null), me());
        controller.save(type, 730, in("5", "5", "5", false, null), me());
        assertThrows(ResponseStatusException.class, () -> controller.save(type, 365, in("4.25", "4", "4.5", false, " "), me()));
        controller.save(type, 365, in("4", "4", "4", true, "No longer offered"), me());
        assertEquals(List.of(730), List.copyOf(terms.offered(1, type).keySet()));
        assertTrue(controller.list(type, me()).own().stream().anyMatch((t) -> t.termDays() == 365 && t.disabled()));
    }

    @Test void wrongRatesAreRefusedAndNothingIsKept() {
        assertThrows(ResponseStatusException.class, () -> controller.save(type, 365, in("6", "4", "5", false, null), me()));
        assertFalse(terms.hasOwn(1, type));
    }
}

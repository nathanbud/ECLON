package ph.coop.core.loan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.loan.PortfolioAtRisk.Bucket;
import ph.coop.core.loan.PortfolioAtRisk.ByType;

/** The portfolio at risk against the connected database: buckets and types add up to the book, only the books' roles may run it, a run is audited. Rolled back. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class PortfolioAtRiskFlowTest {

    @Autowired PortfolioAtRiskController par;
    @Autowired JdbcTemplate jdbc;

    @Test
    void bucketsAndTypesAddUpToTheBookAndTheRunIsAudited() {
        var r = par.run(1, null, new TestingAuthenticationToken("tester", "x", "ROLE_ACCOUNTANT"));
        var t = r.result().total();
        BigDecimal buckets = r.result().buckets().stream().map(Bucket::outstanding).reduce(BigDecimal.ZERO, BigDecimal::add);
        assertEquals(0, buckets.compareTo(t.outstanding()), "the buckets add up to the book");
        BigDecimal types = r.result().types().stream().map((ByType b) -> b.ratio().outstanding()).reduce(BigDecimal.ZERO, BigDecimal::add);
        assertEquals(0, types.compareTo(t.outstanding()), "the loan types add up to the book");
        assertEquals(t.pastDueLoans(), r.result().pastDue().size());
        assertTrue(t.par30().compareTo(t.par1()) <= 0);
        Integer audited = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'report.run' AND entity_id = ?", Integer.class, PortfolioAtRiskController.REPORT_ID);
        assertTrue(audited != null && audited > 0);
    }

    @Test
    void othersAndFutureDatesAreRefused() {
        assertThrows(ResponseStatusException.class, () -> par.run(1, null, new TestingAuthenticationToken("teller", "x", "ROLE_USER")));
        assertThrows(ResponseStatusException.class, () -> par.run(1, LocalDate.now().plusDays(2), new TestingAuthenticationToken("tester", "x", "ROLE_ACCOUNTANT")));
    }
}

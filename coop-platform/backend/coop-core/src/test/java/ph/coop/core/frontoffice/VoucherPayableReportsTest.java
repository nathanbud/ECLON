package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import ph.coop.core.accounting.ProductRoles;
import ph.coop.core.report.Reports;

/** Vouchers payable not yet collected, on the database's own vouchers payable: what it lists is what the members' ledgers say is owed. Read only. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
class VoucherPayableReportsTest {

    @Autowired VoucherPayableReports reports;
    @Autowired ProductRoles roles;
    @Autowired JdbcTemplate jdbc;

    @Test
    void theReportListsWhatTheMembersLedgersOweOldestFirst() {
        Integer vp = roles.vouchersPayableOrNull(1);
        assumeTrue(vp != null, "no vouchers payable type chosen in this database");
        LocalDate today = LocalDate.now();
        long started = System.currentTimeMillis();
        var waiting = reports.waiting(1, vp, today);
        long took = System.currentTimeMillis() - started;
        BigDecimal owed = jdbc.queryForObject("""
            SELECT COALESCE(SUM(b), 0) FROM (SELECT -SUM(AMT) b FROM sldtl WHERE SL_BRCODE = 1 AND SLC_CODE = 29 AND SLT_CODE = ? AND SLE_CODE = 11 AND TR_DATE <= ?
              GROUP BY SL_CLIENTID, REF_NO HAVING -SUM(AMT) >= 0.005) x""", BigDecimal.class, vp, java.sql.Date.valueOf(today));
        BigDecimal listed = waiting.stream().map(VoucherPayableReports.Waiting::balance).reduce(BigDecimal.ZERO, BigDecimal::add);
        assertEquals(0, owed.compareTo(listed), "the report owes what the ledgers owe");
        for (int i = 1; i < waiting.size(); i++) {
            LocalDate a = waiting.get(i - 1).since(), b = waiting.get(i).since();
            assertTrue(a == null || b == null || !a.isAfter(b), "longest wait first");
        }
        assertTrue(waiting.stream().allMatch((w) -> w.since() != null && !w.since().isAfter(today)), "every amount owed has a day it was credited");
        assertTrue(took < 20_000, "reads in reasonable time (" + took + " ms)");

        var table = reports.reports().get(0).run(new Reports.Args(Map.of("minDays", "90")));
        assertTrue(table.rows().stream().allMatch((r) -> ((Number) r.get(5)).longValue() >= 90), "only waits of 90 days or more");
        assertTrue(table.note() != null && !table.note().isBlank());
        System.out.println("vouchers payable not collected: " + waiting.size() + " accounts, " + listed + " in " + took + " ms; over 90 days: " + table.rows().size());
    }
}

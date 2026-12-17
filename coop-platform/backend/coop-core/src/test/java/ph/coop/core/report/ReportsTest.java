package ph.coop.core.report;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.report.Reports.Table;

/**
 * Runs the reports against the database: every report must run, its rows must be as wide as its columns, who may see what is enforced, and the figures must agree with
 * each other and with the tables they come from. The loan reports are run on the last day of the old data (2026-04-24). Rolled back.
 */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class ReportsTest {

    static final String OLD_DATA_END = "2026-04-24";

    @Autowired ReportController reports;
    @Autowired JdbcTemplate jdbc;
    @Autowired ph.coop.core.db.Db db;

    private Authentication admin() {
        return new TestingAuthenticationToken("tester", "x", "ROLE_ADMIN");
    }

    private Table run(String id, String... kv) {
        Map<String, String> p = new HashMap<>();
        for (int i = 0; i < kv.length; i += 2) p.put(kv[i], kv[i + 1]);
        return reports.run(id, p, admin()).table();
    }

    private static void wellFormed(Table t) {
        for (List<Object> r : t.rows()) assertEquals(t.columns().size(), r.size(), "a row is as wide as the columns");
        if (t.totals() != null) assertEquals(t.columns().size(), t.totals().size(), "the totals row is as wide as the columns");
    }

    private static BigDecimal money(Object o) {
        return o instanceof BigDecimal b ? b : new BigDecimal(o.toString());
    }

    @Test
    void everyReportIsListedForAnAdministratorAndRunsWithItsDefaults() {
        var infos = reports.list(admin());
        assertTrue(infos.size() >= 20, "found " + infos.size());
        for (var info : infos) {
            if (info.group().equals("Loans")) continue; // run apart below, they scan the whole loan ledger
            Map<String, String> defaults = new HashMap<>();
            for (var p : info.params()) if (!p.defaultValue().isBlank()) defaults.put(p.name(), p.defaultValue());
            if (info.id().equals("general-ledger")) defaults.put("account", "10001");
            wellFormed(reports.run(info.id(), defaults, admin()).table());
        }
    }

    @Test
    void whoMayRunWhatIsEnforced() {
        Authentication keeper = new TestingAuthenticationToken("keeper", "x", "ROLE_STOREKEEPER");
        Authentication officer = new TestingAuthenticationToken("officer", "x", "ROLE_MEMBERSHIP_OFFICER");
        Authentication nobody = new TestingAuthenticationToken("nobody", "x", "ROLE_PURCHASER");
        var forKeeper = reports.list(keeper).stream().map((i) -> i.group()).distinct().toList();
        assertEquals(List.of("Inventory"), forKeeper);
        assertEquals(List.of("Membership"), reports.list(officer).stream().map((i) -> i.group()).distinct().toList());
        assertThrows(ResponseStatusException.class, () -> reports.run("loan-par", Map.of(), keeper));
        assertThrows(ResponseStatusException.class, () -> reports.run("members-status", Map.of(), nobody));
        assertThrows(ResponseStatusException.class, () -> reports.run("no-such-report", Map.of(), admin()));
        wellFormed(reports.run("stock-balance", Map.of(), keeper).table());
        assertTrue(jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'report.run' AND username = 'keeper'", Integer.class) >= 1, "runs are audited");
    }

    @Test
    void anAuditorReadsTheAccountingReportsAndTheJournalListingBalances() {
        Authentication auditor = new TestingAuthenticationToken("auditor", "x", "ROLE_AUDITOR");
        var ids = reports.list(auditor).stream().map((i) -> i.id()).toList();
        assertTrue(ids.containsAll(List.of("general-ledger", "journal-listing", "fixed-assets-vs-ledger")), ids.toString());
        Table t = reports.run("journal-listing", Map.of("from", "2025-03-03", "to", "2025-03-03"), auditor).table();
        wellFormed(t);
        assertTrue(t.rows().size() > 0, "coop has entries on 3 March 2025");
        if (!t.note().contains("Only the first")) {
            assertEquals(0, money(t.totals().get(5)).compareTo(money(t.totals().get(6))), "a day of whole entries balances: " + t.totals());
        }
        Table fa = reports.run("fixed-assets-vs-ledger", Map.of("asOf", "2026-11-23"), auditor).table();
        wellFormed(fa);
    }

    @Test
    void theTransactionRegisterAndItsSummaryByTypeAgree() {
        String[] month = {"from", "2025-03-01", "to", "2025-03-31"};
        Table reg = run("transaction-register", month), byType = run("transactions-by-type", month);
        wellFormed(reg);
        wellFormed(byType);
        assertEquals(reg.rows().size(), ((Number) byType.totals().get(1)).intValue(), "one transaction per register line");
        assertEquals(0, money(reg.totals().get(6)).compareTo(money(byType.totals().get(3))), "the same amount");
        assertThrows(ResponseStatusException.class, () -> run("transaction-register", "type", "abc"));
    }

    @Test
    void thePeopleListIsForThoseWhoRunAReportThatAsksForAPerson() {
        assertTrue(!reports.people(admin()).isEmpty(), "the users are listed");
        assertThrows(ResponseStatusException.class, () -> reports.people(new TestingAuthenticationToken("pos", "x", "ROLE_POS_CASHIER")));
    }

    @Autowired TransactionListingController listing;

    @Test
    void theTransactionListingAgreesWithTheRegisterAndBalances() {
        LocalDate from = LocalDate.parse("2025-03-01"), to = LocalDate.parse("2025-03-31");
        var all = listing.run(new TransactionListingController.Request(from, to, List.of(), List.of(), List.of(), null, null, null, null, null, null), admin());
        assumeTrue(!all.cut(), "the month has more lines than the listing returns");
        assertFalse(all.lines().isEmpty(), "the test month has transactions");
        BigDecimal debit = BigDecimal.ZERO, credit = BigDecimal.ZERO;
        for (var l : all.lines()) {
            debit = debit.add(l.debit());
            credit = credit.add(l.credit());
            assertEquals(TransactionListingController.GROUPINGS.keySet(), l.by().keySet(), "every line has a value for every grouping");
        }
        assertEquals(0, debit.compareTo(credit), "every transaction balances, so the lines do");
        assertEquals(0, debit.compareTo(money(run("transaction-register", "from", "2025-03-01", "to", "2025-03-31").totals().get(6))), "the register's amount is the debits");

        var nonZero = listing.run(new TransactionListingController.Request(from, to, List.of(), List.of(), List.of(1), "<>", BigDecimal.ZERO, null, null, null, null), admin());
        assertTrue(nonZero.lines().stream().allMatch((l) -> l.tag().startsWith("1 ") && l.debit().add(l.credit()).signum() != 0), "posted, non-zero lines only");
        String firstEncoder = all.lines().get(0).by().get("encodedBy");
        Integer encoder = jdbc.queryForList("SELECT AccessID FROM access WHERE AccessUserName = ? AND AccessBR_CODE = ?", Integer.class, firstEncoder, ph.coop.core.db.HomeBranch.code()).stream().findFirst().orElse(null);
        if (encoder != null) {
            var mine = listing.run(new TransactionListingController.Request(from, to, null, null, null, null, null, null, List.of(encoder), null, null), admin());
            assertFalse(mine.lines().isEmpty(), "the first line's encoder has lines");
            assertTrue(mine.lines().stream().allMatch((l) -> l.by().get("encodedBy").equals(firstEncoder)), "only that encoder's lines");
            assertTrue(listing.options(admin()).users().stream().anyMatch((u) -> u.code().equals(String.valueOf(encoder))), "the encoder is offered on the User tab");
        }
        assertThrows(ResponseStatusException.class, () -> listing.run(new TransactionListingController.Request(from, to, null, null, null, "; DROP", BigDecimal.ONE, null, null, null, null), admin()));
        assertThrows(ResponseStatusException.class, () -> listing.options(new TestingAuthenticationToken("t", "x", "ROLE_TELLER")));
    }

    @Test
    void theTransactionListingSavesAsExcelAndPdfGroupedAsTheWindowShowsIt() throws Exception {
        var req = new TransactionListingController.Request(LocalDate.parse("2025-03-01"), LocalDate.parse("2025-03-31"), List.of(), List.of(), List.of(1), "<>", BigDecimal.ZERO,
            null, null, null, null);
        var lines = listing.read(req, "tester").lines();
        assertFalse(lines.isEmpty(), "the test month has posted lines");
        var rows = TransactionListingDocuments.rows(lines, List.of("type", "gl"), false);
        var total = rows.get(rows.size() - 1);
        assertEquals("total", total.kind());
        assertEquals(lines.size(), total.count());
        BigDecimal top = rows.stream().filter((r) -> r.kind().equals("group") && r.level() == 0).map(TransactionListingDocuments.Item::debit).reduce(BigDecimal.ZERO, BigDecimal::add);
        assertEquals(0, top.compareTo(total.debit()), "the groups add up to the total");
        assertTrue(TransactionListingDocuments.NATURAL.compare("2 Loan release", "10 Deposit") < 0, "numbers by value, as on screen");

        var xlsx = listing.download("xlsx", new TransactionListingController.FileRequest(req, "March", List.of("type"), false, true), admin());
        try (var book = new org.apache.poi.xssf.usermodel.XSSFWorkbook(new java.io.ByteArrayInputStream(xlsx.getBody()))) {
            var sheet = book.getSheetAt(0);
            var last = sheet.getRow(sheet.getLastRowNum());
            assertEquals(org.apache.poi.ss.usermodel.HorizontalAlignment.CENTER, sheet.getRow(0).getCell(0).getCellStyle().getAlignment(), "the letterhead is centred");
            assertTrue(sheet.getNumMergedRegions() >= 4, "the top lines span the table");
            assertEquals("Total  ·  " + lines.size() + " lines", last.getCell(0).getStringCellValue());
            int debit = -1;
            for (var row : sheet) for (var c : row) if (c.getCellType() == org.apache.poi.ss.usermodel.CellType.STRING && c.getStringCellValue().equals("Debit")) debit = c.getColumnIndex();
            assertEquals(total.debit().doubleValue(), last.getCell(debit).getNumericCellValue(), 0.005, "the file's total is the server's");
        }
        var pdf = listing.download("pdf", new TransactionListingController.FileRequest(req, "March", List.of("type", "gl"), true, false), admin());
        assertEquals("%PDF", new String(pdf.getBody(), 0, 4, java.nio.charset.StandardCharsets.US_ASCII));
        assertThrows(ResponseStatusException.class, () -> listing.download("pdf", new TransactionListingController.FileRequest(req, "x", List.of("nope"), false, false), admin()));
    }

    @Test
    void everyReportSavesAsExcelAndPdfWithTheServersTotals() throws Exception {
        Map<String, String> month = Map.of("from", "2025-03-01", "to", "2025-03-31");
        Table reg = run("transaction-register", "from", "2025-03-01", "to", "2025-03-31");
        var xlsx = reports.file("transaction-register", "xlsx", month, admin());
        try (var book = new org.apache.poi.xssf.usermodel.XSSFWorkbook(new java.io.ByteArrayInputStream(xlsx.getBody()))) {
            var sheet = book.getSheetAt(0);
            assertEquals(org.apache.poi.ss.usermodel.HorizontalAlignment.CENTER, sheet.getRow(0).getCell(0).getCellStyle().getAlignment(), "the letterhead is centred");
            var totals = sheet.getRow(sheet.getLastRowNum() - (reg.note() == null || reg.note().isBlank() ? 0 : 2));
            assertEquals("Total", totals.getCell(0).getStringCellValue());
            assertEquals(money(reg.totals().get(6)).doubleValue(), totals.getCell(6).getNumericCellValue(), 0.005, "the file's total is the report's");
        }
        // every report the administrator sees makes a PDF with its defaults (the loan reports scan the whole loan ledger, so they are left to their own test)
        for (var info : reports.list(admin())) {
            if (info.group().equals("Loans")) continue;
            Map<String, String> defaults = new HashMap<>();
            if (info.id().equals("general-ledger")) defaults.put("account", "10001");
            var pdf = reports.file(info.id(), "pdf", defaults, admin());
            assertEquals("%PDF", new String(pdf.getBody(), 0, 4, java.nio.charset.StandardCharsets.US_ASCII), info.id());
        }
        assertEquals("From: 2025-03-01 · To: 2025-03-31", ReportController.choices(reports.list(admin()).stream().filter((i) -> i.id().equals("transaction-register")).findFirst().orElseThrow(), month));
    }

    @Test
    void theMembershipListingHasEveryMemberWithTheirBalancesAndItsTotalsAddUp() {
        Table all = run("members-listing", "asOf", "2025-03-31");
        long members = jdbc.queryForObject("SELECT COUNT(*) FROM client WHERE ClientIDBrCode = ?", Long.class, ph.coop.core.db.HomeBranch.code());
        assertEquals(members, all.rows().size(), "one row per member of the office");
        assertEquals(17, all.columns().size());
        // each money column's total is the sum of its rows (share capital, savings, time deposits, loan balance)
        for (int c : new int[] {12, 13, 14, 16}) {
            final int col = c;
            BigDecimal sum = all.rows().stream().map((r) -> money(r.get(col))).reduce(BigDecimal.ZERO, BigDecimal::add);
            assertEquals(0, sum.compareTo(money(all.totals().get(col))), all.columns().get(col).label());
        }
        // the savings column is the savings ledger's credit balance for the office's members on that date
        BigDecimal ledger = jdbc.queryForObject("""
                SELECT COALESCE(-SUM(d.AMT), 0) FROM sldtl d WHERE d.SL_BRCODE = ? AND d.SLC_CODE = 22 AND d.SLE_CODE = 11 AND d.TR_DATE <= ?
                  AND EXISTS (SELECT 1 FROM client c WHERE c.ClientIDBrCode = d.SL_BRCODE AND c.ClientID = d.SL_CLIENTID)
                """, BigDecimal.class, ph.coop.core.db.HomeBranch.code(), java.sql.Date.valueOf("2025-03-31"));
        assertEquals(0, ledger.setScale(2, java.math.RoundingMode.HALF_UP).compareTo(money(all.totals().get(13)).setScale(2, java.math.RoundingMode.HALF_UP)), "savings agree with the ledger");
        if (!all.rows().isEmpty()) {
            String who = (String) all.rows().get(0).get(1);
            String part = who.substring(0, Math.min(4, who.length()));
            Table some = run("members-listing", "asOf", "2025-03-31", "name", part.toLowerCase());
            assertTrue(!some.rows().isEmpty() && some.rows().size() <= all.rows().size());
            assertTrue(some.rows().stream().allMatch((r) -> ((String) r.get(1)).toLowerCase().contains(part.toLowerCase())));
            String status = (String) all.rows().get(0).get(2);
            assertTrue(run("members-listing", "status", status.toUpperCase()).rows().stream().allMatch((r) -> status.equals(r.get(2))), "a status is found whatever its case");
        }
        assertEquals("Cruz, Ana B Jr.", MembershipReports.memberName("Cruz ", "Ana", "B", "Jr.", null));
        assertEquals("Dela Cruz, Juan Bautista III", MembershipReports.memberName("DELA CRUZ", "JUAN", "BAUTISTA", "III", null));
        assertEquals("Farmers Group", MembershipReports.memberName(" ", null, null, null, "Farmers Group"));
    }

    @Test
    void badParametersAreRefused() {
        assertThrows(ResponseStatusException.class, () -> run("members-growth", "from", "2026-02-30"));
        assertThrows(ResponseStatusException.class, () -> run("daily-sales", "from", "2026-05-01", "to", "2026-04-01"));
        assertThrows(ResponseStatusException.class, () -> run("daily-sales", "from", "2000-01-01", "to", "2026-04-01"), "too long a period");
        assertThrows(ResponseStatusException.class, () -> run("general-ledger"), "needs an account");
        assertThrows(ResponseStatusException.class, () -> run("general-ledger", "account", "0000000"), "no such account");
        assertThrows(ResponseStatusException.class, () -> run("stock-movement", "warehouseId", "abc"));
    }

    @Test
    void membersByStatusAddUpToTheMemberMaster() {
        Table t = run("members-status");
        wellFormed(t);
        long total = ((Number) t.totals().get(1)).longValue();
        assertEquals(jdbc.queryForObject("SELECT COUNT(*) FROM client WHERE ClientIDBrCode = 1", Long.class), total);
        assertTrue(t.rows().stream().anyMatch((r) -> r.get(0).equals("Active")), "uses the status names of the old lookup");
        Table g = run("members-growth", "from", "2025-01-01", "to", "2025-12-31");
        assertEquals(12, g.rows().size());
        long joined = ((Number) g.totals().get(1)).longValue();
        assertEquals(jdbc.queryForObject("SELECT COUNT(*) FROM client WHERE ClientIDBrCode = 1 AND AccountStatus IN (1, 2, 3) AND DateOpened >= '2025-01-01' AND DateOpened <= '2025-12-31'", Long.class), joined);
    }

    @Test
    void theGeneralLedgerRunsTheOpeningBalanceForwardToTheClosing() {
        Table t = run("general-ledger", "account", "10001", "from", "2026-03-01", "to", "2026-03-31");
        wellFormed(t);
        BigDecimal opening = money(t.rows().get(0).get(5));
        BigDecimal closing = money(t.totals().get(5));
        BigDecimal movement = BigDecimal.ZERO;
        for (int i = 1; i < t.rows().size(); i++) {
            Object dr = t.rows().get(i).get(3), cr = t.rows().get(i).get(4);
            if (dr != null) movement = movement.add(money(dr));
            if (cr != null) movement = movement.subtract(money(cr));
        }
        assertEquals(0, opening.add(movement).compareTo(closing), "opening plus the postings is the closing balance");
        BigDecimal fromLedger = jdbc.queryForObject("SELECT COALESCE(SUM(GLTransDR_AMT + GLTransCR_AMT), 0) FROM gltrans WHERE GLTransBR_CODE = 1 AND GLTransACCT_CODE = '10001' AND GLTransTR_DATE <= '2026-03-31'", BigDecimal.class);
        assertEquals(0, fromLedger.compareTo(closing), "and it equals the ledger balance at that date");
    }

    @Test
    void theLoanReportsAgreeWithEachOther() {
        Table portfolio = run("loan-portfolio", "asOf", OLD_DATA_END);
        wellFormed(portfolio);
        assertTrue(((Number) portfolio.totals().get(1)).longValue() > 1000, "thousands of loans have a balance");
        BigDecimal total = money(portfolio.totals().get(2));
        BigDecimal byRows = portfolio.rows().stream().map((r) -> money(r.get(2))).reduce(BigDecimal.ZERO, BigDecimal::add);
        assertEquals(0, total.compareTo(byRows));
        Table status = run("loan-status", "asOf", OLD_DATA_END);
        wellFormed(status);
        assertEquals(0, total.compareTo(money(status.totals().get(2))), "status totals match the portfolio");

        Table par = run("loan-par", "asOf", OLD_DATA_END);
        wellFormed(par);
        assertEquals(7, par.rows().size());
        assertEquals(0, total.compareTo(money(par.totals().get(2))), "the buckets add up to the portfolio");
        assertEquals(((Number) portfolio.totals().get(1)).longValue(), ((Number) par.totals().get(1)).longValue());
        assertTrue(par.note().startsWith("PAR over 30 days"));

        Table late = run("loan-delinquent", "asOf", OLD_DATA_END, "minDays", "31");
        wellFormed(late);
        BigDecimal lateBalance = money(late.totals().get(4));
        BigDecimal parOver30 = BigDecimal.ZERO;
        for (int i = 2; i < par.rows().size(); i++) parOver30 = parOver30.add(money(par.rows().get(i).get(2)));
        assertEquals(0, parOver30.compareTo(lateBalance), "loans more than 30 days late are the PAR over 30 days");
        long days = -1;
        for (List<Object> r : late.rows()) {
            long d = ((Number) r.get(6)).longValue();
            assertTrue(d >= 31, "listed loans are at least 31 days late");
            assertTrue(days == -1 || d <= days, "worst first");
            days = d;
        }
        System.out.println("LOAN REPORTS at " + OLD_DATA_END + ": " + portfolio.totals().get(1) + " loans, " + total + " outstanding; " + late.totals().get(0) + "; " + par.note());
    }

    @Test
    void theLoanFlowReportsRunOverAQuarter() {
        for (String id : new String[] {"loan-releases", "loan-payments", "loan-collection"}) {
            Table t = run(id, "from", "2026-01-01", "to", "2026-03-31");
            wellFormed(t);
            assertFalse(t.rows().isEmpty(), id + " has activity in the first quarter of 2026");
        }
        Table maturing = run("loan-maturity", "from", "2026-05-01", "to", "2026-07-31");
        wellFormed(maturing);
    }

    @Test
    void inventoryAndPosReportsReadWhatWasWritten() {
        assumeTrue(db.tableExists("ecis_sale") && db.tableExists("ecis_inventory_balance"), "V031 or V033 has not been applied");
        long wh = db.insertReturningId("INSERT INTO ecis_warehouse (branch_code, code, name, active) VALUES (1, 'RPT-T', 'Report test store', 1)", "id");
        long product = db.insertReturningId("INSERT INTO ecis_product (branch_code, sku, name, unit, cost, reorder_level, track_batch, track_expiry, active, created_by, created_at) VALUES (1, 'RPT-P', 'Report test item', 'pc', 25.5, 10, 0, 0, 1, 'test', NOW())", "id");
        jdbc.update("INSERT INTO ecis_inventory_balance (product_id, warehouse_id, batch_id, quantity) VALUES (?, ?, 0, 8)", product, wh);
        Table bal = run("stock-balance", "warehouseId", String.valueOf(wh));
        wellFormed(bal);
        assertEquals(1, bal.rows().size());
        assertEquals(0, new BigDecimal("204.00").compareTo(money(bal.totals().get(8))), "8 at 25.50");
        assertTrue(run("low-stock").rows().stream().anyMatch((r) -> r.get(0).equals("RPT-P")), "8 on hand is under the reorder level of 10");
        assertTrue(run("stock-valuation").rows().stream().anyMatch((r) -> r.get(1).equals("Report test store")));

        long sale = db.insertReturningId("""
                INSERT INTO ecis_sale (branch_code, sale_no, sale_date, sale_time, warehouse_id, cashier, subtotal, discount_total, total, paid, change_given, cost_total, returned_total)
                VALUES (1, 'SL-9999-0001', CURRENT_DATE, NOW(), ?, 'tester', 200.00, 20.00, 180.00, 200.00, 20.00, 100.00, 0)
                """, "id", wh);
        jdbc.update("INSERT INTO ecis_sale_line (sale_id, line_no, product_id, batch_id, quantity, unit_price, promo_off, line_total, unit_cost) VALUES (?, 1, ?, 0, 4, 50.00, 0, 200.00, 25.00)", sale, product);
        String today = LocalDate.now().toString();
        Table daily = run("daily-sales", "from", today, "to", today);
        wellFormed(daily);
        assertEquals(1, daily.rows().size());
        assertEquals(0, new BigDecimal("180.00").compareTo(money(daily.totals().get(4))));
        assertEquals(0, new BigDecimal("80.00").compareTo(money(daily.totals().get(8))), "margin is 180 less the cost of 100");
        Table byProduct = run("sales-by-product", "from", today, "to", today);
        assertEquals(0, new BigDecimal("100.00").compareTo(money(byProduct.rows().get(0).get(5))), "4 units at a cost of 25.00");
        assertEquals(0, new BigDecimal("20.00").compareTo(money(run("pos-discounts", "from", today, "to", today).totals().get(2))));
        assertEquals(0, new BigDecimal("180.00").compareTo(money(run("sales-by-store", "from", today, "to", today).totals().get(2))));
    }
}

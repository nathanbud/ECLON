package ph.coop.core.accounting;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayInputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import ph.coop.core.accounting.SlReconciliation.Link;
import ph.coop.core.report.ReportFiles.Letterhead;
import ph.coop.core.report.TableDocuments;

/** The SL reconciliation as the table of its files, and those files. Pure, no database. */
class SlReconciliationTablesTest {

    @Test void aGroupIsFollowedByItsTypesAndAccountsAndTheFilesCarryTheDifference() throws Exception {
        var r = SlReconciliation.reconcile(List.of(new Link(22, 1, "2010101")), Map.of("22/1", new BigDecimal("-1000.00")), Map.of("2010101", new BigDecimal("-900.00")),
            Map.of("22/1", "SD - Regular"), Map.of(22, "Savings Deposit"), Map.of("2010101", "Savings Deposit"));
        var response = new SlReconciliationController.Response(1, LocalDate.of(2026, 11, 20), r.groups(), r.totalDifference(), r.unreconciled(),
            LocalDateTime.of(2026, 11, 20, 21, 0), "acct", false);
        var table = SlReconciliationTables.of(response);
        assertEquals(3, table.rows().size(), "the group, its type, its account");
        assertEquals("Savings Deposit: SD - Regular", table.rows().get(0).get(0));
        assertEquals("No", table.rows().get(0).get(5));
        assertTrue(((String) table.rows().get(1).get(1)).startsWith("Members' accounts · type 22/1"));
        assertTrue(((String) table.rows().get(2).get(1)).startsWith("Control account · 2010101"));
        assertEquals(r.totalDifference(), table.totals().get(4));

        var heading = new TableDocuments.Heading("SL reconciliation", List.of("As of 2026-11-20 · branch 1", "Run by acct"), table.note(), "SL reconciliation");
        var letterhead = new Letterhead("Test Cooperative", "Main Office", "");
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(TableDocuments.xlsx(table, heading, letterhead)))) {
            var sheet = book.getSheetAt(0);
            assertEquals("Test Cooperative", sheet.getRow(0).getCell(0).getStringCellValue());
            var total = java.util.stream.StreamSupport.stream(sheet.spliterator(), false)
                .filter((row) -> row.getCell(0) != null && "Total difference".equals(row.getCell(0).toString())).findFirst().orElseThrow();
            assertEquals(r.totalDifference().doubleValue(), total.getCell(4).getNumericCellValue(), 0.005);
        }
        assertEquals("%PDF", new String(TableDocuments.pdf(table, heading, letterhead), 0, 4, StandardCharsets.US_ASCII));
    }
}

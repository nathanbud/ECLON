package ph.coop.core.accounting;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.Test;
import ph.coop.core.accounting.ChartImportRules.Existing;
import ph.coop.core.accounting.ChartImportRules.State;
import ph.coop.core.member.SpreadsheetReader;

/**
 * database/sample/loan-starter-chart.csv, the list a new or sample cooperative uploads (Chart of Accounts > Upload from Excel) before setting up its first
 * loan type: checked against the sample cooperative's chart (database/sample/sample-cooperative.sql: only Liabilities and Equity) by the upload's own rules,
 * so every line goes in as new, under a heading in the file or already in the chart.
 */
class LoanStarterChartTest {

    /** The sample cooperative's chart, as loaded by sample-cooperative.sql. */
    private static final Map<String, Existing> SAMPLE = Map.of(
        "2", new Existing("LIABILITIES", true, false, null),
        "3", new Existing("EQUITY", true, false, null),
        "201", new Existing("CURRENT LIABILITIES", true, false, "2"),
        "301", new Existing("MEMBERS EQUITY", true, false, "3"),
        "20101", new Existing("SAVINGS DEPOSITS", true, false, "201"),
        "20116", new Existing("ACCRUED INTEREST EXPENSES", true, false, "201"),
        "30101", new Existing("SHARE CAPITAL", true, false, "301"),
        "2010101", new Existing("Savings Deposit", false, false, "20101"),
        "2011603", new Existing("Accrued int. - SD", false, false, "20116"),
        "3010101", new Existing("Paid-up share capital", false, false, "30101"));

    @Test
    void everyLineGoesInAsNewOnTheSampleCooperativesChart() throws Exception {
        Path file = Path.of("..", "..", "database", "sample", "loan-starter-chart.csv");
        var rows = SpreadsheetReader.read("loan-starter-chart.csv", Files.readAllBytes(file));
        var result = ChartImportRules.check(rows, SAMPLE);
        assertTrue(result.ignoredColumns().isEmpty(), "every column is one the upload reads: " + result.ignoredColumns());
        assertEquals(15, result.rows().size());
        result.rows().forEach((r) -> assertEquals(State.NEW, r.state(), r.code() + " " + r.name() + ": " + r.note()));
        var payable = result.rows().stream().filter((r) -> r.code().equals("2012305")).findFirst().orElseThrow();
        assertEquals("20123", payable.parent());
        assertTrue(!payable.summary() && !payable.glOnly(), "vouchers payable is a detail account posted through members' accounts, not by journal");
        assertEquals("1011", result.rows().stream().filter((r) -> r.code().equals("101101")).findFirst().orElseThrow().parent());
    }
}

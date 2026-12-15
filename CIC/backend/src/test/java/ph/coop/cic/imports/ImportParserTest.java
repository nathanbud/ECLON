package ph.coop.cic.imports;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

class ImportParserTest {

    private static final LocalDate CUT = LocalDate.of(2025, 11, 30);

    private static Sheets.Table csv(String s) {
        return Sheets.csv(s.getBytes(StandardCharsets.UTF_8));
    }

    private static Sheets.Table sample(String name) throws Exception {
        return Sheets.csv(Files.readAllBytes(Path.of("../samples", name)));
    }

    @Test
    void theSampleFilesAreTakenWhole() throws Exception {
        var r = ImportParser.parse(sample("borrowers.csv"), sample("loans.csv"), CUT);
        assertTrue(r.ok(), r.errors().toString());
        assertEquals(3, r.borrowers().size());
        assertEquals(4, r.loans().size());
        var first = r.borrowers().get(0);
        assertEquals("2", first.gender(), "F is the mapping's 2");
        assertEquals("1", first.civilStatus(), "married is the mapping's 1");
        var loan = r.loans().get(0);
        assertEquals(new BigDecimal("50000.00"), loan.amount(), "a quoted amount with a comma");
        assertEquals(4, loan.paymentMode());
        assertEquals(9, r.loans().get(2).paymentMode(), "lump sum");
        assertEquals(LocalDate.of(2025, 11, 3), r.loans().get(3).paidOffOn());
    }

    @Test
    void headersAreMatchedWhateverTheirCaseOrSpacing() {
        var t = csv("Branch,Member No,LAST-NAME\n1,5,Reyes\n");
        assertEquals(List.of("branch", "memberno", "lastname"), t.headers());
        assertEquals("Reyes", t.rows().get(0).values().get("lastname"));
        assertEquals(2, t.rows().get(0).number(), "the header is row 1");
    }

    @Test
    void csvQuotesCommasAndLineBreaksAreRead() {
        var rows = Sheets.parseCsv("a,b\r\n\"x, y\",\"say \"\"hi\"\"\nthere\"\r\n");
        assertEquals(List.of("x, y", "say \"hi\"\nthere"), rows.get(1));
        assertThrows(Sheets.Unreadable.class, () -> Sheets.parseCsv("a\n\"open"));
    }

    @Test
    void aMissingRequiredColumnRefusesTheFile() {
        var r = ImportParser.parse(csv("branch,last_name\n1,Reyes\n"), csv("branch\n1\n"), CUT);
        assertFalse(r.ok());
        assertTrue(r.errors().get(0).contains("member_no"), r.errors().toString());
    }

    @Test
    void badCellsAreNamedByRowAndColumn() {
        String b = "branch,member_no,gender,civil_status,birth_date\n1,5,X,Married,1985-02-30\n1,5,M,,\n";
        String l = "branch,member_no,loan_type,reference_no,amount,released_on,payment_mode,balance,paid_off_on\n"
            + "1,6,21,1,1000,2025-01-01,Monthly,10,\n"
            + "1,5,21,2,1000,2026-01-01,Monthly,10,\n"
            + "1,5,21,3,1000,2025-01-01,Every so often,10,\n"
            + "1,5,21,4,1000,2025-01-01,Monthly,10,2025-10-01\n";
        var r = ImportParser.parse(csv(b), csv(l), CUT);
        assertFalse(r.ok());
        String all = String.join("\n", r.errors());
        assertTrue(all.contains("Borrowers row 2: gender 'X'"), all);
        assertTrue(all.contains("birth_date '1985-02-30' is not a date"), all);
        assertTrue(all.contains("Loans row 2: member 1/6 is not in the Borrowers sheet"), all);
        assertTrue(all.contains("Loans row 3: released_on 2026-01-01 is after the cut-off"), all);
        assertTrue(all.contains("Loans row 4: payment_mode"), all);
        assertTrue(all.contains("Loans row 5: paid_off_on is given but the balance"), all);
    }

    @Test
    void duplicatesAreRefused() {
        String b = "branch,member_no\n1,5\n1,5\n";
        String l = "branch,member_no,loan_type,reference_no,amount,released_on,payment_mode,balance\n1,5,21,1,10,2025-01-01,Monthly,5\n1,5,21,1,10,2025-01-01,Monthly,5\n";
        var r = ImportParser.parse(csv(b), csv(l), CUT);
        assertEquals(2, r.errorCount(), r.errors().toString());
    }

    @Test
    void wordsBecomeTheMappingsCodes() {
        assertEquals("1", ImportParser.gender("Male"));
        assertNull(ImportParser.gender("other"));
        assertEquals("3", ImportParser.civil("Widow"));
        assertEquals("5", ImportParser.civil("annulled"));
        assertEquals(3, ImportParser.paymentMode("Semi-monthly"));
        assertEquals(9, ImportParser.paymentMode("lump sum"));
        assertNull(ImportParser.status("Current"));
        assertEquals(13, ImportParser.status("Written off"));
        assertEquals(-1, ImportParser.status("restructured"));
        assertEquals(LocalDate.of(2025, 3, 9), ImportParser.date("3/9/2025"), "m/d/yyyy as Excel writes it");
        assertEquals(LocalDate.of(2025, 3, 9), ImportParser.date("2025-03-09 00:00:00"));
    }
}

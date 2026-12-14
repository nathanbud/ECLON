package ph.coop.core.member;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Map;
import org.junit.jupiter.api.Test;

class EditRulesTest {

    private static final Map<Integer, String> GENDER = Map.of(1, "Male", 2, "Female");

    @Test void blankClearsTheField() {
        assertNull(EditRules.normalize("Email", "text", null, 50, "   "));
        assertNull(EditRules.normalize("Gender", "text", GENDER, null, ""));
    }

    @Test void textIsTrimmedAndLengthChecked() {
        assertEquals("Osting", EditRules.normalize("Last name", "text", null, 20, "  Osting "));
        assertThrows(IllegalArgumentException.class, () -> EditRules.normalize("Last name", "text", null, 5, "Osting"));
    }

    @Test void codedFieldsOnlyAcceptKnownCodes() {
        assertEquals("2", EditRules.normalize("Gender", "text", GENDER, null, "2"));
        assertThrows(IllegalArgumentException.class, () -> EditRules.normalize("Gender", "text", GENDER, null, "9"));
        assertThrows(IllegalArgumentException.class, () -> EditRules.normalize("Gender", "text", GENDER, null, "Male"));
    }

    @Test void datesMustBeRealDates() {
        assertEquals("1992-09-19", EditRules.normalize("Date of birth", "date", null, null, "1992-09-19"));
        assertEquals("1992-09-19", EditRules.normalize("Date of birth", "date", null, null, "1992-09-19 00:00:00"));
        assertThrows(IllegalArgumentException.class, () -> EditRules.normalize("Date of birth", "date", null, null, "1992-13-40"));
    }

    @Test void yearsAreBounded() {
        assertEquals("2015", EditRules.normalize("Since", "year", null, null, "2015"));
        assertThrows(IllegalArgumentException.class, () -> EditRules.normalize("Since", "year", null, null, "1800"));
        assertThrows(IllegalArgumentException.class, () -> EditRules.normalize("Since", "year", null, null, "soon"));
    }

    @Test void moneyAllowsTwoDecimalsAndCommas() {
        assertEquals("12500.50", EditRules.normalize("Income", "money", null, null, "12,500.50"));
        assertThrows(IllegalArgumentException.class, () -> EditRules.normalize("Income", "money", null, null, "1.234"));
        assertThrows(IllegalArgumentException.class, () -> EditRules.normalize("Income", "money", null, null, "lots"));
    }

    @Test void unchangedValuesAreRecognisedAcrossFormats() {
        assertTrue(EditRules.same("text", false, null, null));
        assertTrue(EditRules.same("text", false, "", null));
        assertTrue(EditRules.same("money", false, "0", "0.00"));
        assertTrue(EditRules.same("text", true, "02", "2"));
        assertTrue(EditRules.same("date", false, "1992-09-19 00:00:00.0", "1992-09-19"));
        assertFalse(EditRules.same("text", false, "A", "B"));
        assertFalse(EditRules.same("text", false, "A", null));
    }

    @Test void timestampsFromDatabaseAndClientCompareEqual() {
        assertEquals(EditRules.stamp("2023-09-12 10:15:00.0"), EditRules.stamp("2023-09-12T10:15:00"));
        assertNull(EditRules.stamp(null));
    }

    @Test void theTinIsNineDigitsOrTwelveWithTheBranchCode() {
        assertEquals("123-456-789", EditRules.check("TINNum", "TIN", "text", null, 20, "123456789"));
        assertEquals("123-456-789", EditRules.check("TINNum", "TIN", "text", null, 20, " 123 456 789 "));
        assertEquals("123-456-789", EditRules.check("TINNum", "TIN", "text", null, 20, "123-456-789"));
        assertEquals("123-456-789-000", EditRules.check("TINNum", "TIN", "text", null, 20, "123456789000"));
        assertEquals("123-456-789-001", EditRules.check("TINNum", "TIN", "text", null, 20, "123-456-789-001"));
        for (String bad : new String[] {"123-456-78", "12345678", "123-456-789-0", "123-456-789-0000", "12a-456-789"}) {
            IllegalArgumentException e = org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class, () -> EditRules.check("TINNum", "TIN", "text", null, 20, bad), bad);
            org.junit.jupiter.api.Assertions.assertTrue(e.getMessage().contains("XXX-XXX-XXX"));
        }
        assertNull(EditRules.check("TINNum", "TIN", "text", null, 20, "  "), "a blank TIN clears it");
        assertEquals("12345678", EditRules.check("SSSGSISNum", "SSS", "text", null, 20, "12345678"), "other IDs keep their own form");
    }

    @Test void thePhilSysNumberIsTheSixteenDigitCardNumber() {
        assertEquals("1234-5678-9012-3456", EditRules.check("PhilSysNum", "PhilSys", "text", null, 19, "1234567890123456"));
        assertEquals("1234-5678-9012-3456", EditRules.check("PhilSysNum", "PhilSys", "text", null, 19, "1234 5678 9012 3456"));
        for (String bad : new String[] {"123456789012", "1234-5678-9012-345", "1234-5678-9012-34567", "abcd-5678-9012-3456"}) {
            IllegalArgumentException e = org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class, () -> EditRules.check("PhilSysNum", "PhilSys", "text", null, 19, bad), bad);
            org.junit.jupiter.api.Assertions.assertTrue(e.getMessage().contains("XXXX-XXXX-XXXX-XXXX"));
        }
    }

    @Test void theSpouseEmailIsKeptInLowerCaseAndMustLookLikeOne() {
        assertEquals("ana.cruz@example.ph", EditRules.check("SpEmailAddress", "Email", "text", null, 100, " Ana.Cruz@Example.PH "));
        IllegalArgumentException e = org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class, () -> EditRules.check("SpEmailAddress", "Email", "text", null, 100, "ana@example"));
        org.junit.jupiter.api.Assertions.assertTrue(e.getMessage().contains("name@example.com"));
        assertNull(EditRules.check("SpEmailAddress", "Email", "text", null, 100, ""), "a blank email clears it");
    }
}

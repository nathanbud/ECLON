package ph.coop.core.report;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.Test;

/** Names and addresses in proper case for the reports, codes kept. Pure. */
class ProperCaseTest {

    @Test void namesAreCapitalisedPartByPart() {
        assertEquals("Dela Cruz", ProperCase.name("DELA CRUZ"));
        assertEquals("Santos-Reyes", ProperCase.name("SANTOS-REYES"));
        assertEquals("O'Neil", ProperCase.name("o'neil"));
        assertEquals("Ma. Theresa B.", ProperCase.name("MA. THERESA  B."));
        assertEquals("III", ProperCase.name("III"));
        assertEquals("Jr.", ProperCase.name("JR."));
        assertEquals("McArthur", ProperCase.name("McArthur"), "mixed case is kept");
        assertNull(ProperCase.name(null));
    }

    @Test void addressesKeepTheirCodes() {
        assertEquals("OE Compound, La Trinidad, Benguet", ProperCase.address("OE COMPOUND, LA TRINIDAD, BENGUET"));
        assertEquals("BLDG 4, #53 KB-077 Street", ProperCase.address("BLDG 4, #53 KB-077 STREET"));
        assertEquals("Phase II, Brgy. Maal-lad", ProperCase.address("PHASE II, BRGY. Maal-lad"));
        assertEquals("Main Office", ProperCase.address("MAIN OFFICE"));
        assertEquals("Baguio City", ProperCase.address("baguio city"));
    }
}

package ph.coop.core.member;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class MemberContactRulesTest {

    @Test
    void aMobileNumberIsKeptInOneFormHoweverItIsTyped() {
        for (String typed : new String[] {"09171234567", "0917 123 4567", "0917-123-4567", "+63 917 123 4567", "639171234567", "9171234567"})
            assertEquals("09171234567", MemberContactRules.normalize("MOBILE", typed), typed);
        assertNull(MemberContactRules.normalize("MOBILE", "0817123456"), "not a Philippine mobile number");
        assertNull(MemberContactRules.normalize("MOBILE", "0917123456x"));
    }

    @Test
    void aTelephoneAndAnEmailAreCheckedForTheirShape() {
        assertEquals("(02) 8123 4567", MemberContactRules.normalize("PHONE", " (02)  8123 4567 "));
        assertNull(MemberContactRules.normalize("PHONE", "12345"), "too few digits");
        assertNull(MemberContactRules.normalize("PHONE", "call 8123 4567"));
        assertEquals("ana.cruz@example.ph", MemberContactRules.normalize("EMAIL", " Ana.Cruz@Example.PH "));
        assertNull(MemberContactRules.normalize("EMAIL", "ana@example"));
        assertNull(MemberContactRules.normalize("EMAIL", "ana cruz@example.com"));
    }

    @Test
    void aRequestNeedsAKindAValueThatFitsItAndAReasonToRemove() {
        assertTrue(MemberContactRules.problems("ADD", "MOBILE", "0917 123 4567", "Office", null, 0).isEmpty());
        assertTrue(MemberContactRules.problems("ADD", "FAX", "123", null, null, 0).get(0).contains("Mobile, Telephone or Email"));
        assertTrue(MemberContactRules.problems("ADD", "MOBILE", "", null, null, 0).get(0).contains("Type the mobile number"));
        assertTrue(MemberContactRules.problems("ADD", "EMAIL", "nope", null, null, 0).get(0).contains("name@example.com"));
        assertTrue(MemberContactRules.problems("ADD", "PHONE", "8123 4567", "x".repeat(41), null, 0).get(0).contains("at most 40"));
        assertTrue(MemberContactRules.problems("ADD", "PHONE", "8123 4567", null, null, MemberContactRules.MAX_PER_MEMBER).get(0).contains("the most kept"));
        assertTrue(MemberContactRules.problems("REMOVE", null, null, null, " ", 3).get(0).contains("reason"));
        assertTrue(MemberContactRules.problems("REMOVE", null, null, null, "No longer used", 3).isEmpty());
        assertTrue(MemberContactRules.problems("EDIT", null, null, null, null, 0).get(0).contains("add or remove"));
    }

    @Test
    void aContactReadsAsKindValueAndLabel() {
        assertEquals("Mobile 09171234567 (Office)", MemberContactRules.describe("MOBILE", "09171234567", "Office"));
        assertEquals("Email a@b.ph", MemberContactRules.describe("EMAIL", "a@b.ph", null));
        assertNull(MemberContactRules.label("   "));
        assertEquals("Mother of member", MemberContactRules.label("  Mother   of member "));
    }
}

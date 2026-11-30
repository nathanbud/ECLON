package ph.coop.core.member;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

/** Fields taken off the member profile stay off: neither shown in a section nor changeable through a profile edit. */
class ProfileFieldsTest {

    @Test
    void theCommunityTaxCertificateIsNotOnTheProfile() {
        assertFalse(ClientDetailController.TABS.get("contacts").containsKey("Community tax certificate"));
        ClientDetailController.TABS.values().forEach((sections) -> sections.values().forEach((specs) ->
            specs.forEach((s) -> assertFalse(s.column().startsWith("CTC"), s.column() + " is still on the profile"))));
        for (String c : new String[] {"CTCNumber", "CTCDateIssued", "CTCPlaceIssued"})
            assertFalse(ClientDetailController.EDITABLE.containsKey(c), c + " can still be changed");
        assertTrue(ClientDetailController.TABS.get("contacts").containsKey("Government IDs"), "the rest of Contacts is still there");
    }

    @Test
    void theBusinessPhoneIsOnlyUnderBusiness() {
        assertFalse(ClientDetailController.TABS.get("contacts").get("Phone and online").stream().anyMatch((s) -> s.column().equals("EmpBusTelNum")));
        assertTrue(ClientDetailController.TABS.get("business").get("Employer address").stream().anyMatch((s) -> s.column().equals("EmpBusTelNum")));
        assertTrue(ClientDetailController.EDITABLE.containsKey("EmpBusTelNum"), "still editable under Business");
    }

    @Test
    void phoneAndOnlineHasNoSmsNumberSpouseMobileOrProvincialPhone() {
        var phones = ClientDetailController.TABS.get("contacts").get("Phone and online").stream().map(ClientDetailController.Spec::column).toList();
        for (String c : new String[] {"SMSNumber", "SpCellNum", "ProvTelNum", "OtherContactNum", "SocialMediaAcct"}) assertFalse(phones.contains(c), c + " is still in Phone and online");
        assertFalse(ClientDetailController.EDITABLE.containsKey("OtherContactNum"), "other contact can still be changed");
        assertFalse(ClientDetailController.EDITABLE.containsKey("SocialMediaAcct"), "social media can still be changed");
        assertFalse(ClientDetailController.EDITABLE.containsKey("SMSNumber"));
        assertFalse(ClientDetailController.EDITABLE.containsKey("ProvTelNum"));
        assertTrue(ClientDetailController.TABS.get("spouse").get("Spouse").stream().anyMatch((s) -> s.column().equals("SpCellNum")), "the spouse's mobile stays on the Spouse tab");
    }

    @Test
    void thePmesDateIsUnderMembershipNotContacts() {
        ClientDetailController.TABS.get("contacts").values().forEach((specs) -> assertFalse(specs.stream().anyMatch((s) -> s.column().equals("PMESDate"))));
        assertTrue(ClientDetailController.EDITABLE.containsKey("PMESDate"), "still editable, from the Membership section");
    }

    @Test
    void neitherPmesBatchNorTheBankSectionIsOnTheProfile() {
        assertFalse(ClientDetailController.TABS.get("contacts").containsKey("Bank"));
        assertFalse(ClientDetailController.TABS.get("contacts").containsKey("Bank and training"));
        for (String c : new String[] {"PMESBatchNum", "ATMBank", "ATMNum"}) {
            ClientDetailController.TABS.values().forEach((sections) -> sections.values().forEach((specs) ->
                specs.forEach((s) -> assertFalse(s.column().equals(c), c + " is still on the profile"))));
            assertFalse(ClientDetailController.EDITABLE.containsKey(c), c + " can still be changed");
        }
    }

    @Test
    void employmentAndTheMembersOwnBusinessAreKeptApart() {
        var business = ClientDetailController.TABS.get("business");
        assertTrue(business.keySet().containsAll(java.util.List.of("Employment", "Salary", "Employer address", "Business", "Business address")));
        assertTrue(business.get("Employment").stream().anyMatch((s) -> s.column().equals("BusName")), "the old Bus* columns hold the employer");
        assertTrue(business.get("Business").stream().anyMatch((s) -> s.column().equals("BizName")), "the member's own business has its own columns");
        assertTrue(business.get("Business address").stream().allMatch((s) -> s.column().startsWith("Biz")));
        for (String c : new String[] {"BizName", "BizNature", "BizAddStreet", "BizTelNum"}) assertTrue(ClientDetailController.EDITABLE.containsKey(c), c + " can be edited");
        assertTrue(business.get("Employment").stream().noneMatch((s) -> s.column().equals("BusNature")), "nature of business is only under Business");
        assertTrue(business.get("Business").stream().anyMatch((s) -> s.column().equals("BizNature")));
        assertTrue(business.values().stream().flatMap(java.util.List::stream).noneMatch((s) -> s.column().equals("BusLevel")), "no Level under Employment");
        assertTrue(!ClientDetailController.EDITABLE.containsKey("BusLevel"), "the level can no longer be changed");
        for (String c : new String[] {"MealAllowance", "BusOtherSourceOfIncome", "BusProfession", "BusOccupation", "EMPNO", "BusNumEmployees"}) {
            assertTrue(business.values().stream().flatMap(java.util.List::stream).noneMatch((s) -> s.column().equals(c)), c + " is still on Business / Employment");
            assertTrue(!ClientDetailController.EDITABLE.containsKey(c), c + " can still be changed");
        }
        assertTrue(business.get("Salary").stream().anyMatch((s) -> s.column().equals("BusinessIncome")), "monthly income stays under Salary");
        assertTrue(!business.containsKey("Profession"), "no Profession card on Business / Employment");
    }

    @Test
    void theSpouseHasNoEducationOrDegree() {
        for (String c : new String[] {"SpEducAttained", "SpDegreeCourse", "SpBusLevel", "SpBusNumEmployees", "SpOtherSourceOfIncome"}) {
            ClientDetailController.TABS.values().forEach((sections) -> sections.values().forEach((specs) ->
                specs.forEach((s) -> assertFalse(s.column().equals(c), c + " is still on the profile"))));
            assertFalse(ClientDetailController.EDITABLE.containsKey(c), c + " can still be changed");
        }
        assertTrue(ClientDetailController.TABS.get("spouse").get("Spouse").stream().anyMatch((s) -> s.column().equals("SpCellNum")));
    }

    @Test
    void theEmployerGroupIsUnderOtherGroupsAsAChoice() {
        var groups = ClientDetailController.TABS.get("groups").get("Groups");
        var spec = groups.stream().filter((s) -> s.column().equals("EmpCode")).findFirst().orElseThrow();
        assertTrue("employer".equals(spec.how()), "chosen from the employer list");
        assertTrue(ClientDetailController.EDITABLE.containsKey("EmpCode"), "changed through the usual approval");
        assertTrue(ClientDetailController.TABS.get("business").values().stream().flatMap(java.util.List::stream).noneMatch((s) -> s.column().equals("EmpCode")));
    }

    @Test
    void theSpouseHasAnEmailAfterTheMobile() {
        var cols = ClientDetailController.TABS.get("spouse").get("Spouse").stream().map(ClientDetailController.Spec::column).toList();
        assertTrue(cols.indexOf("SpEmailAddress") == cols.indexOf("SpCellNum") + 1, "the spouse's email follows the mobile");
        assertTrue(ClientDetailController.EDITABLE.containsKey("SpEmailAddress"));
        assertTrue(ClientDetailController.ADDED_COLUMNS.contains("SpEmailAddress"), "left off on a database without the column");
    }
}

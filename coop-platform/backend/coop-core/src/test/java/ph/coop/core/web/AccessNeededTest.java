package ph.coop.core.web;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** A refusal for a right the person can request answers 403 with its words and what to request, so the pop-up can offer Request access. */
class AccessNeededTest {

    @Test void theRefusalCarriesTheRightToRequest() {
        var r = new ServerErrors(null).accessNeeded(AccessNeeded.transaction("You may not create a Cash Receipt.", 10, "Cash Receipt"), new MockHttpServletRequest("POST", "/api/x"));
        assertEquals(403, r.getStatusCode().value());
        assertEquals("You may not create a Cash Receipt.", r.getBody().get("message"));
        assertEquals(new AccessNeeded.Need("TRANSACTION", 10, "New on Cash Receipt (transaction type 10)"), r.getBody().get("need"));
        assertEquals("DRAWER", AccessNeeded.drawer("No drawer.").need().kind());
    }

    @Test void aRoleCheckNamesTheRolesThatCanBeGivenAndNotTheLevels() {
        var grantable = java.util.Set.of("ACCOUNTANT", "BOOKKEEPER", "AUDITOR", "POS_CASHIER", "CIC_OFFICER");
        var n = AccessNeeded.role("hasAnyRole('ACCOUNTANT','ADMIN','AUDITOR','BOOKKEEPER')", grantable);
        assertEquals(java.util.List.of("ACCOUNTANT", "AUDITOR", "BOOKKEEPER"), n.need().roles());
        assertEquals("ROLE", n.need().kind());
        assertEquals("the Accountant, Auditor or Bookkeeper role", n.need().what());
        org.junit.jupiter.api.Assertions.assertNull(AccessNeeded.role("hasRole('ADMIN')", grantable), "an administrators-only action offers no request");
        org.junit.jupiter.api.Assertions.assertNull(AccessNeeded.role("hasAuthority('PERM_MEMBER_EDIT')", grantable));
        assertEquals("Point of sale cashier", AccessNeeded.roleWord("POS_CASHIER"));
        assertEquals("CIC officer", AccessNeeded.roleWord("CIC_OFFICER"));
    }
}

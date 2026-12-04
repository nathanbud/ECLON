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
}

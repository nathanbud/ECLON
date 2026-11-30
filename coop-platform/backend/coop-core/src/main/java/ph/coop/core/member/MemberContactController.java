package ph.coop.core.member;

import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * A member's additional contacts, read for the profile's Contacts > Phone and online. Adding and removing one is a request to a Membership Officer
 * ({@code POST /api/member-requests/contacts}, {@link MemberLifecycleController#contact}).
 */
@RestController
@RequestMapping("/api/members/{branchCode}/{clientId}/contacts")
class MemberContactController {

    private final MemberContacts contacts;

    MemberContactController(MemberContacts contacts) {
        this.contacts = contacts;
    }

    @GetMapping
    List<MemberContacts.Contact> list(@PathVariable int branchCode, @PathVariable int clientId) {
        return contacts.list(branchCode, clientId);
    }
}

package ph.coop.core.member;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Adding and removing a member's additional contact through a request a Membership Officer approves, against the database and rolled back. */
@SpringBootTest(properties = {"DEV_API_USER=itest", "DEV_API_PASSWORD=itest-unused", "coop.drawer-snapshot.on-start=false", "coop.edit.enabled=true", "coop.audit.seal.enabled=false"})
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".+")
@Transactional
class MemberContactFlowTest {

    @Autowired MemberLifecycleController ctl;
    @Autowired MemberContactController contacts;
    @Autowired JdbcTemplate jdbc;
    @Autowired ph.coop.core.db.Db db;

    private static Authentication me(Authentication a) {
        SecurityContextHolder.getContext().setAuthentication(a);
        return a;
    }

    private final Authentication maker = new TestingAuthenticationToken("maker", "x", "PERM_MEMBER_EDIT");
    private final Authentication officer = new TestingAuthenticationToken("officer", "x", "ROLE_MEMBERSHIP_OFFICER", "PERM_MEMBER_EDIT");

    private int client;

    @BeforeEach
    void ready() {
        assumeTrue(db.tableExists("ecis_member_request") && db.tableExists(MemberContacts.TABLE), "the additional contacts table is not set up in this database");
        client = jdbc.queryForObject("SELECT ClientID FROM client WHERE ClientIDBrCode = 1 AND AccountStatus = 1 ORDER BY ClientID DESC LIMIT 1", Integer.class);
    }

    private MemberLifecycleController.ContactRequest add(String kind, String value, String label) {
        return new MemberLifecycleController.ContactRequest(1, client, "ADD", null, kind, value, label, null);
    }

    @Test
    void addingWaitsForAnotherOfficerThenRemovingMarksTheRowRemoved() {
        int before = contacts.list(1, client).size();
        var req = ctl.contact(add("MOBILE", "+63 917 000 1234", "Office"), me(maker));
        assertEquals("PENDING", req.status());
        assertEquals("CONTACT", req.kind());
        assertEquals(before, contacts.list(1, client).size(), "nothing is added until approval");
        assertThrows(ResponseStatusException.class, () -> ctl.contact(add("MOBILE", "09170001234", null), me(maker)), "the same number waiting is not sent twice");
        assertThrows(ResponseStatusException.class, () -> ctl.approve(req.id(), null, me(maker)), "the maker cannot approve their own request");

        assertEquals("APPROVED", ctl.approve(req.id(), null, me(officer)).status());
        var added = contacts.list(1, client).stream().filter((c) -> c.value().equals("09170001234")).findFirst().orElseThrow();
        assertEquals("MOBILE", added.kind());
        assertEquals("Office", added.label());
        assertEquals("maker", added.addedBy());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_audit_log WHERE action = 'MEMBER_CONTACT_ADDED' AND username = 'officer' AND entity_id = ?", Integer.class, "1-" + client));
        assertThrows(ResponseStatusException.class, () -> ctl.contact(add("MOBILE", "0917 000 1234", null), me(maker)), "already one of the member's contacts");

        ResponseStatusException noReason = assertThrows(ResponseStatusException.class,
            () -> ctl.contact(new MemberLifecycleController.ContactRequest(1, client, "REMOVE", added.id(), null, null, null, ""), me(maker)));
        assertTrue(noReason.getReason().contains("reason"));
        var remove = ctl.contact(new MemberLifecycleController.ContactRequest(1, client, "REMOVE", added.id(), null, null, null, "No longer used"), me(maker));
        ctl.approve(remove.id(), null, me(officer));
        assertTrue(contacts.list(1, client).stream().noneMatch((c) -> c.id() == added.id()), "a removed contact is no longer listed");
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_member_contact WHERE id = ? AND removed_by = 'officer' AND removed_at IS NOT NULL", Integer.class, added.id()),
            "the row is kept, marked removed");
    }

    @Test
    void aBadValueIsRefusedBeforeAnythingIsSent() {
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> ctl.contact(add("EMAIL", "not-an-email", null), me(maker)));
        assertTrue(e.getReason().contains("name@example.com"));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM ecis_member_request WHERE kind = 'CONTACT' AND client_id = ? AND requested_by = 'maker' AND status = 'PENDING'", Integer.class, client));
    }
}

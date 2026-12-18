package ph.coop.core.member;

import static ph.coop.core.web.ApiErrors.bad;
import static ph.coop.core.web.ApiErrors.conflict;
import static ph.coop.core.web.ApiErrors.notFound;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;

/**
 * A member's additional contacts (table {@code ecis_member_contact}): more mobile numbers, telephones and emails besides the client row's own. Added and
 * removed through a request (kind CONTACT in {@code ecis_member_request}) that a Membership Officer other than the requester approves, as beneficiaries are.
 * {@link #prepare} checks a request and builds what is stored with it; {@link #apply} runs on approval and checks again against the table as it is then.
 * A removal marks the row removed; nothing is deleted.
 */
@Component
class MemberContacts {

    static final String TABLE = "ecis_member_contact";

    record Contact(long id, String kind, String kindLabel, String value, String label, String addedBy, LocalDate added) {}

    /** What a person asks for. {@code contactId} names the contact to remove; {@code note} is the reason for a removal. */
    record Change(int branchCode, int clientId, String action, Long contactId, String kind, String value, String label, String note) {}

    record Prepared(String summary, Map<String, String> payload) {}

    private final JdbcTemplate jdbc;
    private final Db db;
    private final ObjectMapper json;

    MemberContacts(JdbcTemplate jdbc, Db db, ObjectMapper json) {
        this.jdbc = jdbc;
        this.db = db;
        this.json = json;
    }

    boolean available() {
        return db.tableExists(TABLE);
    }

    private void requireAvailable() {
        if (!available()) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("a member's additional contacts"));
    }

    /** The member's contacts that are not removed, in the order they were added. Empty where the table is missing. */
    List<Contact> list(int branch, int client) {
        if (!available()) return List.of();
        return jdbc.query("SELECT id, kind, value, label, added_by, added_at FROM ecis_member_contact WHERE branch_code = ? AND client_id = ? AND removed_at IS NULL ORDER BY id",
            (rs, i) -> new Contact(rs.getLong(1), rs.getString(2), MemberContactRules.KINDS.getOrDefault(rs.getString(2), rs.getString(2)), rs.getString(3), rs.getString(4),
                rs.getString(5), rs.getTimestamp(6) == null ? null : rs.getTimestamp(6).toLocalDateTime().toLocalDate()), branch, client);
    }

    // ---- asking -------------------------------------------------------------------------------------------------

    Prepared prepare(Change c) {
        requireAvailable();
        Map<String, Object> member = jdbc.queryForList("SELECT CONCAT_WS(', ', LName, FName) AS Name, CellNum, ResTelNum, EmailAddress FROM client WHERE ClientIDBrCode = ? AND ClientID = ?",
                c.branchCode(), c.clientId()).stream().findFirst()
            .orElseThrow(() -> notFound("That member was not found. The member number may be mistyped, or the member is in another branch: search for the member again."));
        List<Contact> now = list(c.branchCode(), c.clientId());
        List<String> problems = MemberContactRules.problems(c.action(), c.kind(), c.value(), c.label(), c.note(), now.size());
        if (!problems.isEmpty()) throw bad(String.join(" ", problems));
        List<Map<String, String>> waiting = pending(c.branchCode(), c.clientId());
        Map<String, String> payload = new LinkedHashMap<>();
        payload.put("action", c.action());
        String summary;
        if (c.action().equals("ADD")) {
            String value = MemberContactRules.normalize(c.kind(), c.value());
            String label = MemberContactRules.label(c.label());
            if (sameAsProfile(c.kind(), value, member))
                throw conflict("This " + MemberContactRules.what(c.kind()) + " is already the member's own on the profile, so it was not added again. Add a different one, or close without saving.");
            if (now.stream().anyMatch((x) -> x.kind().equals(c.kind()) && x.value().equals(value)))
                throw conflict("This " + MemberContactRules.what(c.kind()) + " is already one of the member's additional contacts, so it was not added twice. Add a different one, or close without saving.");
            if (waiting.stream().anyMatch((p) -> "ADD".equals(p.get("action")) && c.kind().equals(p.get("kind")) && value.equals(p.get("value"))))
                throw conflict("The same contact is already waiting for approval, so it was not sent twice. Wait for a Membership Officer to decide it, or withdraw it first.");
            long waitingAdds = waiting.stream().filter((p) -> "ADD".equals(p.get("action"))).count();
            if (now.size() + waitingAdds >= MemberContactRules.MAX_PER_MEMBER)
                throw conflict("This member would have more than " + MemberContactRules.MAX_PER_MEMBER + " additional contacts with those waiting for approval. Remove one that is no longer used first; nothing was sent.");
            payload.put("kind", c.kind());
            payload.put("value", value);
            if (label != null) payload.put("label", label);
            summary = "Add contact " + MemberContactRules.describe(c.kind(), value, label) + " to " + c.clientId() + " (" + member.get("Name") + ")";
        } else {
            if (c.contactId() == null) throw bad("Choose the contact to remove from the member's additional contacts; nothing was sent for approval.");
            Contact x = now.stream().filter((k) -> k.id() == c.contactId()).findFirst()
                .orElseThrow(() -> notFound("That contact is not recorded for this member; it may have been removed already. Reload the member's profile and choose again."));
            if (waiting.stream().anyMatch((p) -> c.contactId().toString().equals(p.get("contactId"))))
                throw conflict("A removal of this contact is already waiting for approval, so it was not sent twice. Wait for a Membership Officer to decide it, or withdraw it first.");
            payload.put("contactId", c.contactId().toString());
            payload.put("kind", x.kind());
            payload.put("value", x.value());
            if (x.label() != null) payload.put("label", x.label());
            payload.put("note", c.note().trim());
            summary = "Remove contact " + MemberContactRules.describe(x.kind(), x.value(), x.label()) + " of " + c.clientId() + " (" + member.get("Name") + "): " + c.note().trim();
        }
        return new Prepared(summary, payload);
    }

    // ---- approving ----------------------------------------------------------------------------------------------

    /** Writes the change and its audit row. Runs inside the approval's transaction; throws when the request no longer fits the table. */
    String apply(int branch, int client, Map<String, String> payload, long requestId, String requestedBy, String approver) {
        requireAvailable();
        String reason = "Request #" + requestId + " by " + requestedBy;
        String entity = branch + "-" + client;
        String kind = payload.get("kind");
        String value = payload.get("value");
        String label = payload.get("label");
        String what = MemberContactRules.describe(kind, value, label);
        if ("ADD".equals(payload.get("action"))) {
            List<Contact> now = list(branch, client);
            List<String> problems = MemberContactRules.problems("ADD", kind, value, label, null, now.size());
            if (!problems.isEmpty()) throw bad(String.join(" ", problems));
            if (now.stream().anyMatch((x) -> x.kind().equals(kind) && x.value().equals(value)))
                throw conflict("This contact is now already one of the member's additional contacts. Reject this request; nothing was added.");
            jdbc.update("INSERT INTO ecis_member_contact (branch_code, client_id, kind, value, label, added_by, added_at, request_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                branch, client, kind, value, label, requestedBy, Timestamp.valueOf(LocalDateTime.now()), requestId);
            AuditLog.write(jdbc, approver, "MEMBER_CONTACT_ADDED", "client", entity, null, what, reason);
            return "Contact " + what + " added";
        }
        long id = Long.parseLong(payload.get("contactId"));
        List<Map<String, Object>> row = jdbc.queryForList("SELECT kind, value FROM ecis_member_contact WHERE id = ? AND branch_code = ? AND client_id = ? AND removed_at IS NULL", id, branch, client);
        if (row.isEmpty()) throw conflict("This contact has already been removed. Reject this request; nothing was changed.");
        if (!Objects.equals(row.get(0).get("kind"), kind) || !Objects.equals(row.get(0).get("value"), value))
            throw conflict("This contact was changed after the request was made. Reject it and ask again; nothing was changed.");
        int done = jdbc.update("UPDATE ecis_member_contact SET removed_by = ?, removed_at = ?, removal_request_id = ? WHERE id = ? AND removed_at IS NULL",
            approver, Timestamp.valueOf(LocalDateTime.now()), requestId, id);
        if (done == 0) throw conflict("This contact has already been removed. Reject this request; nothing was changed.");
        AuditLog.write(jdbc, approver, "MEMBER_CONTACT_REMOVED", "client", entity, what, null, reason + ". " + payload.get("note"));
        return "Contact " + what + " removed";
    }

    // ---- helpers ------------------------------------------------------------------------------------------------

    /** Whether the value is the member's own mobile, residence telephone or email on the client row. */
    private static boolean sameAsProfile(String kind, String value, Map<String, Object> member) {
        return switch (kind) {
            case "MOBILE" -> value.equals(MemberContactRules.normalize("MOBILE", (String) member.get("CellNum")));
            case "PHONE" -> value.equals(MemberContactRules.normalize("PHONE", (String) member.get("ResTelNum")));
            default -> value.equals(MemberContactRules.normalize("EMAIL", (String) member.get("EmailAddress")));
        };
    }

    private List<Map<String, String>> pending(int branch, int client) {
        return jdbc.queryForList("SELECT payload FROM ecis_member_request WHERE branch_code = ? AND client_id = ? AND kind = 'CONTACT' AND status = 'PENDING' ORDER BY id", String.class, branch, client)
            .stream().map((p) -> {
                try {
                    return json.readValue(p, new TypeReference<Map<String, String>>() {});
                } catch (JsonProcessingException e) {
                    throw new IllegalStateException(e);
                }
            }).toList();
    }
}

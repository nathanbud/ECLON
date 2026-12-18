package ph.coop.core.config;

import static ph.coop.core.web.ApiErrors.bad;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.config.Policies.Def;
import ph.coop.core.config.Policies.Kind;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;
import ph.coop.core.db.HomeBranch;

/**
 * Settings > Policies ({@link Policies}). Administrators see every policy and change those that do not move money at once, with a reason (audited
 * {@code policy.change}). A ledger account, account type, fee or rate is only requested: it waits in {@code ecis_setting_change} until another administrator
 * approves it (then it applies, audited) or rejects it; the requester may withdraw it. System switches are changed by a super administrator only.
 */
@RestController
@RequestMapping("/api/admin/policies")
@PreAuthorize("hasRole('ADMIN')")
class PolicyController {

    static final String CHANGES = "ecis_setting_change";

    record Pending(long id, String value, String valueName, String requestedBy, String requestedAt, String reason) {}

    record Row(String key, String group, String label, String kind, String help, String value, String valueName, String start, boolean chosen, String min,
            String max, boolean approval, boolean superAdmin, String updatedBy, String updatedAt, Pending pending) {}

    record TypeChoice(int classCode, int code, String name, boolean disabled) {}

    record View(List<Row> policies, List<TypeChoice> types, boolean superAdmin, boolean approvalsSetUp, String user) {}

    record Change(String value, String reason) {}

    record Decision(String reason) {}

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Policies policies;

    PolicyController(JdbcTemplate jdbc, Db db, Policies policies) {
        this.jdbc = jdbc;
        this.db = db;
        this.policies = policies;
    }

    private static boolean superAdmin(Authentication auth) {
        return auth.getAuthorities().stream().anyMatch((a) -> "ROLE_SUPERADMIN".equals(a.getAuthority()));
    }

    @GetMapping
    View list(Authentication auth) {
        boolean settings = db.tableExists("ecis_setting");
        boolean changes = db.tableExists(CHANGES);
        Map<String, Object[]> stored = new HashMap<>();
        if (settings) jdbc.query("SELECT setting_key, updated_by, updated_at FROM ecis_setting", (rs) -> {
            Timestamp t = rs.getTimestamp(3);
            stored.put(rs.getString(1), new Object[] {rs.getString(2), t == null ? null : t.toLocalDateTime().withNano(0).toString()});
        });
        Map<String, Pending> pending = new HashMap<>();
        if (changes) jdbc.query("SELECT id, setting_key, new_value, requested_by, requested_at, reason FROM " + CHANGES + " WHERE status = 'PENDING' ORDER BY id", (rs) -> {
            Def d = Policies.find(rs.getString(2));
            if (d != null) pending.put(d.key(), new Pending(rs.getLong(1), rs.getString(3), name(d, rs.getString(3)), rs.getString(4), rs.getTimestamp(5).toLocalDateTime().withNano(0).toString(),
                rs.getString(6)));
        });
        List<Row> rows = Policies.ALL.stream().map((d) -> {
            String chosen = policies.chosen(d.key());
            boolean isChosen = chosen != null && PolicyRules.problem(d, chosen) == null;
            String value = Policies.isChoice(d) ? policies.chosenAccount(d.key()) : policies.value(d.key());
            Object[] s = isChosen ? stored.get(d.key()) : null;
            return new Row(d.key(), d.group(), d.label(), d.kind().name(), d.help(), value, name(d, value), policies.start(d), isChosen,
                d.min() == null ? null : d.min().toPlainString(), d.max() == null ? null : d.max().toPlainString(), d.approval(), d.superAdmin(),
                s == null ? null : (String) s[0], s == null ? null : (String) s[1], pending.get(d.key()));
        }).toList();
        List<TypeChoice> types = jdbc.query("SELECT SLTypeSLC_CODE, SLTypeSLT_CODE, SLTypeM_DESC, COALESCE(SLTypeIsDisabled, 0) FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE IN (12, 24, 29, 31) ORDER BY SLTypeSLC_CODE, SLTypeSLT_CODE",
            (rs, i) -> new TypeChoice(rs.getInt(1), rs.getInt(2), rs.getString(3) == null ? "Type " + rs.getInt(2) : rs.getString(3).trim(), rs.getInt(4) != 0), HomeBranch.code());
        return new View(rows, types, superAdmin(auth), changes, auth.getName());
    }

    /** What a stored value is called: an account's or type's name, else null (the value says it). */
    private String name(Def d, String v) {
        if (v == null) return null;
        if (d.kind() == Kind.ACCOUNT)
            return jdbc.queryForList("SELECT COADesc FROM coa WHERE COABR_CODE = ? AND COAID = ?", String.class, HomeBranch.code(), v).stream().filter((x) -> x != null).map(String::trim).findFirst().orElse(null);
        if (Policies.isTypeList(d)) {
            List<String> names = PolicyRules.codes(v).stream().map((c) -> jdbc.queryForList("SELECT SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?",
                String.class, HomeBranch.code(), Policies.typeClass(d), c).stream().filter((x) -> x != null).map(String::trim).findFirst().orElse("type " + c)).toList();
            return names.isEmpty() ? null : String.join(", ", names);
        }
        if (Policies.isType(d) && v.matches("[0-9]{1,5}"))
            return jdbc.queryForList("SELECT SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?", String.class, HomeBranch.code(), Policies.typeClass(d), Integer.parseInt(v))
                .stream().filter((x) -> x != null).map(String::trim).findFirst().orElse(null);
        return null;
    }

    /** The account or type must exist in this database and be usable: a detail account that is switched on, a type that is switched on. */
    private void requireUsable(Def d, String v) {
        if (d.kind() == Kind.ACCOUNT) {
            List<Object[]> a = jdbc.query("SELECT COAacct_tag, COALESCE(COAisdisabled, 0) FROM coa WHERE COABR_CODE = ? AND COAID = ?", (rs, i) -> new Object[] {rs.getString(1), rs.getInt(2)},
                HomeBranch.code(), v);
            if (a.isEmpty()) throw bad("Account " + v + " is not in this cooperative's chart of accounts. Choose one from the chart. Nothing was saved.");
            if ("S".equals(a.get(0)[0])) throw bad("Account " + v + " is a heading, which takes no entries. Choose an account under it. Nothing was saved.");
            if ((Integer) a.get(0)[1] != 0) throw bad("Account " + v + " is switched off in the chart of accounts. Switch it on there first, or choose another. Nothing was saved.");
        } else if (d.kind() == Kind.LOAN_TYPES) {
            List<Integer> have = jdbc.queryForList("SELECT SLTypeSLT_CODE FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = 12", Integer.class, HomeBranch.code());
            for (int c : PolicyRules.codes(v)) if (!have.contains(c)) throw bad("Type 12/" + c + " is not a loan type of this database. Choose from the list. Nothing was saved.");
        } else if (d.kind() == Kind.TD_TYPES) {
            List<Integer> have = jdbc.queryForList("SELECT SLTypeSLT_CODE FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = 24", Integer.class, HomeBranch.code());
            for (int c : PolicyRules.codes(v)) if (!have.contains(c)) throw bad("Type 24/" + c + " is not a time deposit type of this database. Choose from the list. Nothing was saved.");
            String other = d.key().equals(Policies.TD_LOCK_IN_TYPES) ? Policies.TD_SHORT_TERM_TYPES : Policies.TD_LOCK_IN_TYPES;
            List<Integer> taken = policies.tdTypes(other);
            for (int c : PolicyRules.codes(v)) if (taken.contains(c))
                throw bad("Type 24/" + c + " is already a " + Policies.def(other).label().toLowerCase() + " type; a type is one or the other. Nothing was saved.");
        } else if (Policies.isType(d)) {
            int cls = Policies.typeClass(d);
            List<Integer> off = jdbc.queryForList("SELECT COALESCE(SLTypeIsDisabled, 0) FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?", Integer.class,
                HomeBranch.code(), cls, Integer.parseInt(v));
            if (off.isEmpty()) throw bad("Type " + cls + "/" + v + " is not an account type of this database. Choose one from the list. Nothing was saved.");
            if (off.get(0) != 0) throw bad("Type " + cls + "/" + v + " is switched off in Account Types. Switch it on there first, or choose another. Nothing was saved.");
        }
    }

    private Def definition(String key) {
        try {
            return Policies.def(key);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "There is no policy " + key + ".");
        }
    }

    @PutMapping("/{key:.+}")
    @Transactional
    View change(@PathVariable String key, @RequestBody Change in, Authentication auth) {
        Def d = definition(key);
        if (!db.tableExists("ecis_setting")) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("Policies"));
        if (d.superAdmin() && !superAdmin(auth))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "\"" + d.label() + "\" is a system switch: only a super administrator changes it. Nothing was saved.");
        String reason = in == null || in.reason() == null ? "" : in.reason().trim();
        if (reason.length() < PolicyRules.MIN_REASON)
            throw bad("Give the reason for the change (at least " + PolicyRules.MIN_REASON + " characters); it is kept in the audit log. Nothing was saved.");
        String v = PolicyRules.clean(d, in.value());
        String problem = PolicyRules.problem(d, v);
        if (problem != null) throw bad(d.label() + ": " + problem + " Nothing was saved.");
        requireUsable(d, v);
        String before = Policies.isChoice(d) ? policies.chosenAccount(key) : policies.value(key);
        if (v.equals(before) && policies.chosen(key) != null) return list(auth);
        if (!d.approval()) {
            apply(d, v, before, auth.getName(), reason, null);
            return list(auth);
        }
        if (!db.tableExists(CHANGES)) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("Approving policy changes"));
        List<String> open = jdbc.queryForList("SELECT requested_by FROM " + CHANGES + " WHERE setting_key = ? AND status = 'PENDING' FOR UPDATE", String.class, key);
        if (!open.isEmpty())
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A change to \"" + d.label() + "\" by " + open.get(0) + " is already waiting for approval. Approve or reject "
                + "it first" + (open.get(0).equalsIgnoreCase(auth.getName()) ? ", or withdraw it" : "") + ". Nothing was saved.");
        long id = db.insertReturningId("INSERT INTO " + CHANGES + " (setting_key, old_value, new_value, reason, status, requested_by, requested_at) VALUES (?, ?, ?, ?, 'PENDING', ?, ?)",
            "id", key, before, v, reason, auth.getName(), Timestamp.valueOf(LocalDateTime.now()));
        AuditLog.write(jdbc, auth.getName(), "policy.change.requested", "setting", key, before, v + describe(d, v) + " (request " + id + ")", reason);
        return list(auth);
    }

    private String describe(Def d, String v) {
        String n = name(d, v);
        return n == null ? "" : " " + n;
    }

    private void apply(Def d, String v, String before, String user, String reason, Long request) {
        db.upsert("ecis_setting", Map.of("setting_key", d.key()), Map.of("setting_value", v, "updated_by", user, "updated_at", Timestamp.valueOf(LocalDateTime.now())));
        AuditLog.write(jdbc, user, "policy.change", "setting", d.key(), before, v + describe(d, v) + (request == null ? "" : " (request " + request + ")"), reason);
    }

    private record Request(long id, String key, String newValue, String requestedBy) {}

    private Request pending(long id) {
        if (!db.tableExists(CHANGES)) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("Approving policy changes"));
        List<Request> r = jdbc.query("SELECT id, setting_key, new_value, requested_by FROM " + CHANGES + " WHERE id = ? AND status = 'PENDING' FOR UPDATE",
            (rs, i) -> new Request(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4)), id);
        if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "Request " + id + " is no longer waiting (approved, rejected or withdrawn by someone else). Nothing was changed.");
        return r.get(0);
    }

    private void decide(long id, String status, String user, String note) {
        jdbc.update("UPDATE " + CHANGES + " SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?", status, user, Timestamp.valueOf(LocalDateTime.now()), note, id);
    }

    @PostMapping("/changes/{id}/approve")
    @Transactional
    View approve(@PathVariable long id, Authentication auth) {
        Request r = pending(id);
        if (r.requestedBy().equalsIgnoreCase(auth.getName()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You asked for this change, so another administrator must approve it. Nothing was changed.");
        Def d = Policies.def(r.key());
        String problem = PolicyRules.problem(d, r.newValue());
        if (problem != null) throw bad(d.label() + ": " + problem + " Reject the request instead. Nothing was changed.");
        requireUsable(d, r.newValue());
        String before = Policies.isChoice(d) ? policies.chosenAccount(r.key()) : policies.value(r.key());
        decide(id, "APPROVED", auth.getName(), null);
        apply(d, r.newValue(), before, auth.getName(), "Approved the request of " + r.requestedBy(), id);
        return list(auth);
    }

    @PostMapping("/changes/{id}/reject")
    @Transactional
    View reject(@PathVariable long id, @RequestBody Decision in, Authentication auth) {
        Request r = pending(id);
        String reason = in == null || in.reason() == null ? "" : in.reason().trim();
        if (reason.length() < PolicyRules.MIN_REASON) throw bad("Say why the change is rejected (at least " + PolicyRules.MIN_REASON + " characters). Nothing was changed.");
        if (r.requestedBy().equalsIgnoreCase(auth.getName())) throw bad("This is your own request: withdraw it instead. Nothing was changed.");
        decide(id, "REJECTED", auth.getName(), reason);
        AuditLog.write(jdbc, auth.getName(), "policy.change.rejected", "setting", r.key(), null, r.newValue() + " (request " + id + ")", reason);
        return list(auth);
    }

    @PostMapping("/changes/{id}/withdraw")
    @Transactional
    View withdraw(@PathVariable long id, Authentication auth) {
        Request r = pending(id);
        if (!r.requestedBy().equalsIgnoreCase(auth.getName())) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only " + r.requestedBy() + " can withdraw their request. Nothing was changed.");
        decide(id, "WITHDRAWN", auth.getName(), null);
        AuditLog.write(jdbc, auth.getName(), "policy.change.withdrawn", "setting", r.key(), null, r.newValue() + " (request " + id + ")", "Withdrawn by the requester");
        return list(auth);
    }
}

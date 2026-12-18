package ph.coop.core.security;

import java.sql.Timestamp;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;
import ph.coop.core.frontoffice.DrawerSetup;

/**
 * Access requests: a person who lacks one entitlement asks for it with a reason, from where they found out (the teller window's notice); an
 * administrator other than themselves approves or rejects it (Settings > Users and Access > Access requests, and their Inbox). Approving applies
 * exactly what was asked, nothing more, and is audited like an edit of the user; rejecting needs a reason. The requester sees the outcome.
 * What can be asked: New on one transaction type (TRANSACTION), a cash drawer (DRAWER: the Teller assignment and a teller number), a department,
 * front office access, or one of the roles a refused action needs (ROLE: the administrator chooses which).
 */
@RestController
class AccessRequestController {

    /** roles: for a ROLE request, the roles the refusal named (any one allows what was refused). */
    record Request(String kind, Integer trCode, String reason, List<String> roles) {
        Request(String kind, Integer trCode, String reason) {
            this(kind, trCode, reason, null);
        }
    }

    record Row(long id, String username, String name, String level, String kind, Integer trCode, String what, String reason, String status,
               String requestedAt, String decidedBy, String decidedAt, String note, String applied, String assignment, int tellerNumber, int suggestedNumber, List<String> roles) {}

    /** department: for a DEPARTMENT request, the one the administrator gives; role: for a ROLE request, which of the roles asked for. */
    record Decision(boolean approve, String note, Integer tellerNumber, Integer department, String role) {
        Decision(boolean approve, String note, Integer tellerNumber, Integer department) {
            this(approve, note, tellerNumber, department, null);
        }
    }

    static final String TABLE = "ecis_access_request";
    private static final String NOT_SET_UP = DatabaseChanges.notSetUp("access requests");
    private static final String COLUMNS = "r.id, r.username, CONCAT_WS(' ', a.AccessFName, a.AccessLName), a.AccessLevel, r.kind, r.tr_code, r.reason, r.status,"
        + " r.requested_at, r.decided_by, r.decided_at, r.decision_note, r.applied, a.AccessCurrAssign, COALESCE(a.AccessTellerNumber, 0), a.AccessBR_CODE, ";

    private final JdbcTemplate jdbc;
    private final Db db;
    private final UserAccountController users;

    AccessRequestController(JdbcTemplate jdbc, Db db, UserAccountController users) {
        this.jdbc = jdbc;
        this.db = db;
        this.users = users;
    }

    /** The roles column (PostgreSQL V078); a database without it reads no roles and refuses a role request. */
    private String rolesColumn() {
        return db.columnExists(TABLE, "roles") ? "r.roles" : "NULL";
    }

    private void requireTable() {
        if (!db.tableExists(TABLE)) throw new ResponseStatusException(HttpStatus.CONFLICT, NOT_SET_UP);
    }

    // ---- the requester ------------------------------------------------------------------------------------------------------------

    /** Ask for one entitlement. Asking again for the same thing while it waits returns the waiting request instead of a second one. */
    @PostMapping("/api/access-requests")
    @Transactional
    Row ask(@RequestBody Request req, Authentication auth) {
        requireTable();
        String problem = AccessRequestRules.requestProblem(req.kind(), req.trCode(), req.roles(), req.reason());
        if (problem != null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, problem);
        if (auth.getAuthorities().stream().anyMatch((a) -> "ROLE_SUPERADMIN".equals(a.getAuthority())))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A super administrator already has every right, so there is nothing to request and nothing was sent. "
                + "A department or a cash drawer is part of the account, not a right: another super administrator sets it in Settings > Users.");
        String me = auth.getName();
        List<Object[]> person = jdbc.query("SELECT AccessBR_CODE, AccessID, COALESCE(AccessTellerNumber, 0), COALESCE(AccessIsHeadCashier, 0), AccessCurrAssign,"
            + " COALESCE(AccessDepartment, 0), COALESCE(AccessCanAccessFrontOffice, 0) FROM access WHERE AccessUserName = ? LIMIT 1",
            (rs, i) -> new Object[] {rs.getInt(1), rs.getInt(2), rs.getInt(3), rs.getInt(4) == 1, rs.getString(5), rs.getInt(6), rs.getInt(7)}, me);
        if (person.isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "Your account is not in this cooperative's list of users, so it cannot be given rights here. Nothing was sent. Sign in with your own user account.");
        Object[] p = person.get(0);
        Integer code = AccessRequestRules.TRANSACTION.equals(req.kind()) ? req.trCode() : null;
        if (code != null) {
            Integer known = jdbc.queryForObject("SELECT COUNT(*) FROM transtype WHERE TransTypeID = ?", Integer.class, code);
            if (known == null || known == 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Transaction type " + code + " is not in this cooperative's list of types. Nothing was sent. Reload the window and try again.");
            List<Integer> has = jdbc.query("SELECT CAN_NEW FROM access_trans WHERE BR_CODE = ? AND USERID = ? AND TR_CODE = ?", (rs, i) -> rs.getInt(1), p[0], p[1], code);
            if (!has.isEmpty() && has.get(0) == 1) throw new ResponseStatusException(HttpStatus.CONFLICT, "You already have New on this transaction type, so nothing was sent. Reload the window to see it.");
        } else if (AccessRequestRules.DEPARTMENT.equals(req.kind())) {
            if ((Integer) p[5] > 0) throw new ResponseStatusException(HttpStatus.CONFLICT, "Your account already has a department, so nothing was sent. Reload the window to see it.");
        } else if (AccessRequestRules.FRONT_OFFICE.equals(req.kind())) {
            if ((Integer) p[6] == 1) throw new ResponseStatusException(HttpStatus.CONFLICT, "You already have front office access, so nothing was sent. Reload the window to see it.");
        } else if (AccessRequestRules.ROLE.equals(req.kind())) {
            if (!db.columnExists(TABLE, "roles")) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("role requests"));
            Integer has = jdbc.queryForObject("SELECT COUNT(*) FROM ecis_user_role WHERE username = ? AND role IN (" + String.join(", ", req.roles().stream().map((x) -> "?").toList()) + ")",
                Integer.class, java.util.stream.Stream.concat(java.util.stream.Stream.of(me), req.roles().stream()).toArray());
            if (has != null && has > 0) throw new ResponseStatusException(HttpStatus.CONFLICT, "You already have one of these roles, so nothing was sent. Reload the window to see it.");
        } else if (DrawerSetup.problem(jdbc, (Integer) p[2], (Boolean) p[3], (String) p[4]) == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You already have a cash drawer, so nothing was sent. Reload the window to see it.");
        }
        String roles = AccessRequestRules.ROLE.equals(req.kind()) ? String.join(",", req.roles()) : null;
        List<Long> waiting = jdbc.query("SELECT id FROM " + TABLE + " r WHERE username = ? AND kind = ? AND status = 'PENDING' AND (CAST(? AS CHAR) IS NULL OR tr_code = ?)"
            + " AND (CAST(? AS CHAR) IS NULL OR " + rolesColumn() + " = ?) ORDER BY id", (rs, i) -> rs.getLong(1), me, req.kind(), code, code, roles, roles);
        if (!waiting.isEmpty()) return row(waiting.get(0));
        long id = roles == null
            ? db.insertReturningId("INSERT INTO " + TABLE + " (branch_code, username, kind, tr_code, reason, status, requested_at) VALUES (?, ?, ?, ?, ?, 'PENDING', ?)",
                "id", p[0], me, req.kind(), code, req.reason().trim(), now())
            : db.insertReturningId("INSERT INTO " + TABLE + " (branch_code, username, kind, roles, reason, status, requested_at) VALUES (?, ?, ?, ?, ?, 'PENDING', ?)",
                "id", p[0], me, req.kind(), roles, req.reason().trim(), now());
        AuditLog.write(jdbc, me, "access.request.created", "access_request", String.valueOf(id), null, what(req.kind(), code, req.roles()), req.reason().trim());
        return row(id);
    }

    /** The person's own requests: those waiting, and those decided in the last 30 days. */
    @GetMapping("/api/access-requests/mine")
    List<Row> mine(Authentication auth) {
        if (!db.tableExists(TABLE)) return List.of();
        return jdbc.query("SELECT " + COLUMNS + rolesColumn() + " FROM " + TABLE + " r LEFT JOIN access a ON a.AccessUserName = r.username"
            + " WHERE r.username = ? AND (r.status = 'PENDING' OR r.decided_at >= ?) ORDER BY r.requested_at DESC, r.id DESC",
            this::map, auth.getName(), new Timestamp(System.currentTimeMillis() - 30L * 24 * 3600 * 1000));
    }

    /** Withdraw one's own waiting request. */
    @PostMapping("/api/access-requests/{id}/cancel")
    @Transactional
    Row cancel(@PathVariable long id, Authentication auth) {
        requireTable();
        Row r = locked(id);
        if (!r.username().equalsIgnoreCase(auth.getName())) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the person who asked can withdraw a request. Nothing was changed.");
        if (!AccessRequestRules.PENDING.equals(r.status())) throw new ResponseStatusException(HttpStatus.CONFLICT, "This request was already " + r.status().toLowerCase() + ", so it cannot be withdrawn. Reload to see it.");
        jdbc.update("UPDATE " + TABLE + " SET status = 'CANCELLED', decided_by = ?, decided_at = ? WHERE id = ?", auth.getName(), now(), id);
        AuditLog.write(jdbc, auth.getName(), "access.request.cancelled", "access_request", String.valueOf(id), "PENDING", "CANCELLED", null);
        return row(id);
    }

    // ---- the administrator --------------------------------------------------------------------------------------------------------

    /** Requests to decide (status PENDING by default), oldest first, or the decided ones newest first. */
    @GetMapping("/api/admin/access-requests")
    @PreAuthorize("hasRole('ADMIN')")
    List<Row> list(@RequestParam(defaultValue = "PENDING") String status) {
        if (!db.tableExists(TABLE)) return List.of();
        boolean pending = AccessRequestRules.PENDING.equals(status);
        return jdbc.query("SELECT " + COLUMNS + rolesColumn() + " FROM " + TABLE + " r LEFT JOIN access a ON a.AccessUserName = r.username"
            + " WHERE r.status " + (pending ? "= 'PENDING'" : "<> 'PENDING'") + " ORDER BY r.requested_at " + (pending ? "ASC" : "DESC") + ", r.id LIMIT 200", this::map);
    }

    /** Approve (apply exactly what was asked) or reject (with a reason). Never one's own request; an administrator's needs a super administrator. */
    @PostMapping("/api/admin/access-requests/{id}/decide")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    Row decide(@PathVariable long id, @RequestBody Decision d, Authentication auth) {
        requireTable();
        String by = auth.getName();
        Row r = locked(id);
        if (!AccessRequestRules.PENDING.equals(r.status())) throw new ResponseStatusException(HttpStatus.CONFLICT, "This request was already " + r.status().toLowerCase() + ". Nothing was changed. Reload the list.");
        String who = AccessRequestRules.deciderProblem(by, levelOf(by, "SUPERADMIN"), r.username(), r.level() == null ? "USER" : r.level());
        if (who != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, who);
        String note = d.note() == null ? null : d.note().trim();
        if (!d.approve()) {
            String p = AccessRequestRules.rejectProblem(note);
            if (p != null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, p);
            jdbc.update("UPDATE " + TABLE + " SET status = 'REJECTED', decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?", by, now(), note, id);
            AuditLog.write(jdbc, by, "access.request.rejected", "access_request", String.valueOf(id), "PENDING", "REJECTED", note);
            return row(id);
        }
        if (note != null && note.length() > AccessRequestRules.MAX_TEXT) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, AccessRequestRules.rejectProblem(note));
        int[] ids = jdbc.query("SELECT AccessBR_CODE, AccessID FROM access WHERE AccessUserName = ? FOR UPDATE", (rs, i) -> new int[] {rs.getInt(1), rs.getInt(2)}, r.username())
            .stream().findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "That user is no longer in the list of users. Nothing was changed. Reject the request instead."));
        String applied = switch (r.kind()) {
            case AccessRequestRules.TRANSACTION -> giveNew(by, r, ids);
            case AccessRequestRules.DEPARTMENT -> giveDepartment(by, r, ids, d.department());
            case AccessRequestRules.FRONT_OFFICE -> giveFrontOffice(by, r, ids);
            case AccessRequestRules.ROLE -> giveRole(r, d.role(), auth);
            default -> giveDrawer(by, r, ids, d.tellerNumber());
        };
        jdbc.update("UPDATE " + TABLE + " SET status = 'APPROVED', decided_by = ?, decided_at = ?, decision_note = ?, applied = ? WHERE id = ?", by, now(), note, applied, id);
        AuditLog.write(jdbc, by, "access.request.approved", "access_request", String.valueOf(id), "PENDING", applied, note);
        return row(id);
    }

    /** New on the one transaction type; the person's row for it is made (nothing else allowed; the other rights default to 0 where they remain) when they never had one. */
    private String giveNew(String by, Row r, int[] ids) {
        int code = r.trCode();
        List<Integer> now = jdbc.query("SELECT CAN_NEW FROM access_trans WHERE BR_CODE = ? AND USERID = ? AND TR_CODE = ? FOR UPDATE", (rs, i) -> rs.getInt(1), ids[0], ids[1], code);
        if (now.isEmpty()) {
            List<String> cols = UserProfileController.TRANSACTION_COLUMNS;
            jdbc.update("INSERT INTO access_trans (BR_CODE, USERID, TR_CODE, " + String.join(", ", cols) + ") VALUES (?, ?, ?" + ", 0".repeat(cols.size()) + ")", ids[0], ids[1], code);
        }
        if (now.isEmpty() || now.get(0) != 1) {
            jdbc.update("UPDATE access_trans SET CAN_NEW = 1 WHERE BR_CODE = ? AND USERID = ? AND TR_CODE = ?", ids[0], ids[1], code);
            AuditLog.write(jdbc, by, "TRANS:" + code + ":CAN_NEW", "user", r.username(), now.isEmpty() ? "0" : String.valueOf(now.get(0)), "1", "access request " + r.id());
            return "New on " + typeName(code) + " (type " + code + ") given";
        }
        return "New on " + typeName(code) + " (type " + code + ") was already given";
    }

    /** The Teller assignment (added to what the person has) and, when they have none, a teller number not held by anyone else of the branch. */
    private String giveDrawer(String by, Row r, int[] ids, Integer number) {
        StringBuilder done = new StringBuilder();
        String before = r.assignment() == null ? "" : r.assignment();
        String after = AccessRequestRules.withTeller(before);
        int current = r.tellerNumber();
        // no number, or one that is not a drawer of this cooperative (the ledger would refuse its cash entries): a drawer's number is given
        if (current <= 0 || !DrawerSetup.isDrawer(jdbc, current)) {
            Integer taken = number == null ? 0 : jdbc.queryForObject("SELECT COUNT(*) FROM access WHERE AccessBR_CODE = ? AND AccessTellerNumber = ? AND AccessID <> ?", Integer.class, ids[0], number, ids[1]);
            boolean added = number != null && DrawerSetup.added(jdbc, ids[0]).stream().anyMatch((x) -> x.number() == number);
            String p = AccessRequestRules.numberProblem(number, added, taken != null && taken > 0);
            if (p != null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, p);
            jdbc.update("UPDATE access SET AccessTellerNumber = ? WHERE AccessID = ? AND AccessBR_CODE = ?", number, ids[1], ids[0]);
            AuditLog.write(jdbc, by, "UPDATE:AccessTellerNumber", "user", r.username(), String.valueOf(current), String.valueOf(number), "access request " + r.id());
            done.append("teller number ").append(number);
        }
        if (!after.equals(before)) {
            jdbc.update("UPDATE access SET AccessCurrAssign = ? WHERE AccessID = ? AND AccessBR_CODE = ?", after, ids[1], ids[0]);
            AuditLog.write(jdbc, by, "UPDATE:AccessCurrAssign", "user", r.username(), before, after, "access request " + r.id());
            done.append(done.length() > 0 ? ", " : "").append("assignment ").append(after);
        }
        return done.length() == 0 ? "Cash drawer was already set up" : "Cash drawer: " + done;
    }

    /** The department the administrator chose, when the person has none; one of the cooperative's departments that is switched on. */
    private String giveDepartment(String by, Row r, int[] ids, Integer department) {
        int current = jdbc.queryForObject("SELECT COALESCE(AccessDepartment, 0) FROM access WHERE AccessID = ? AND AccessBR_CODE = ?", Integer.class, ids[1], ids[0]);
        if (current > 0) return "Department " + current + " was already set";
        List<Boolean> off = department == null ? List.of() : jdbc.query("SELECT COALESCE(DeptIsDisabled, 0) FROM dept WHERE DeptID = ?", (rs, i) -> rs.getInt(1) == 1, department);
        String p = AccessRequestRules.departmentProblem(department, off.isEmpty() ? null : off.get(0));
        if (p != null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, p);
        jdbc.update("UPDATE access SET AccessDepartment = ? WHERE AccessID = ? AND AccessBR_CODE = ?", department, ids[1], ids[0]);
        AuditLog.write(jdbc, by, "UPDATE:AccessDepartment", "user", r.username(), String.valueOf(current), String.valueOf(department), "access request " + r.id());
        List<String> name = jdbc.query("SELECT DeptDesc FROM dept WHERE DeptID = ?", (rs, i) -> rs.getString(1), department);
        return "Department " + department + (name.isEmpty() || name.get(0) == null ? "" : " (" + name.get(0).trim() + ")") + " set";
    }

    /** The one role the administrator chose of those asked for, given as Settings > Users > Roles gives it (the same rules and audit row). */
    private String giveRole(Row r, String role, Authentication auth) {
        String p = AccessRequestRules.roleProblem(role, r.roles() == null ? List.of() : r.roles());
        if (p != null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, p);
        users.grant(r.username(), role, auth);
        return "Role " + ph.coop.core.web.AccessNeeded.roleWord(role) + " given";
    }

    /** Front office access switched on, and nothing else. */
    private String giveFrontOffice(String by, Row r, int[] ids) {
        int current = jdbc.queryForObject("SELECT COALESCE(AccessCanAccessFrontOffice, 0) FROM access WHERE AccessID = ? AND AccessBR_CODE = ?", Integer.class, ids[1], ids[0]);
        if (current == 1) return "Front office access was already on";
        jdbc.update("UPDATE access SET AccessCanAccessFrontOffice = 1 WHERE AccessID = ? AND AccessBR_CODE = ?", ids[1], ids[0]);
        AuditLog.write(jdbc, by, "UPDATE:AccessCanAccessFrontOffice", "user", r.username(), "0", "1", "access request " + r.id());
        return "Front office access switched on";
    }

    // ---- reading ------------------------------------------------------------------------------------------------------------------

    private Row locked(long id) {
        List<String> found = jdbc.query("SELECT status FROM " + TABLE + " WHERE id = ? FOR UPDATE", (rs, i) -> rs.getString(1), id);
        if (found.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "That request was not found. Nothing was changed. Reload the list.");
        return row(id);
    }

    private Row row(long id) {
        return jdbc.query("SELECT " + COLUMNS + rolesColumn() + " FROM " + TABLE + " r LEFT JOIN access a ON a.AccessUserName = r.username WHERE r.id = ?", this::map, id).get(0);
    }

    private Row map(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
        String kind = rs.getString(5);
        Integer code = rs.getObject(6) == null ? null : rs.getInt(6);
        int branch = rs.getInt(16);
        int number = rs.getInt(15);
        String roles = rs.getString(17);
        List<String> roleList = roles == null || roles.isBlank() ? null : List.of(roles.split(","));
        int suggested = AccessRequestRules.DRAWER.equals(kind) && (number <= 0 || !DrawerSetup.isDrawer(jdbc, number)) ? freeDrawer(branch) : number;
        return new Row(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), kind, code, what(kind, code, roleList), rs.getString(7), rs.getString(8),
            iso(rs.getTimestamp(9)), rs.getString(10), iso(rs.getTimestamp(11)), rs.getString(12), rs.getString(13), rs.getString(14), number, suggested, roleList);
    }

    /** The lowest drawer added for the branch that nobody holds, or 0 when there is none (every drawer held, or none added yet). */
    private int freeDrawer(int branch) {
        return DrawerSetup.free(jdbc, branch, null).stream().mapToInt(DrawerSetup.Added::number).findFirst().orElse(0);
    }

    /** What was asked, in words: "New on Cash Receipt (transaction type 10)" or "A cash drawer". */
    private String what(String kind, Integer code, List<String> roles) {
        if (AccessRequestRules.ROLE.equals(kind)) return roles == null ? "A role" : "The " + ph.coop.core.web.AccessNeeded.roleWords(roles) + " role";
        if (AccessRequestRules.TRANSACTION.equals(kind) && code != null) return "New on " + typeName(code) + " (transaction type " + code + ")";
        if (AccessRequestRules.DEPARTMENT.equals(kind)) return "A department on the account";
        if (AccessRequestRules.FRONT_OFFICE.equals(kind)) return "Front office access";
        return "A cash drawer (Teller assignment and a teller number)";
    }

    private String typeName(int code) {
        List<String> n = jdbc.query("SELECT TransTypeDesc FROM transtype WHERE TransTypeID = ?", (rs, i) -> rs.getString(1), code);
        return n.isEmpty() || n.get(0) == null ? "type " + code : n.get(0).trim();
    }

    private String levelOf(String username, String fallback) {
        List<String> found = jdbc.query("SELECT AccessLevel FROM access WHERE AccessUserName = ? LIMIT 1", (rs, i) -> rs.getString(1), username);
        return found.isEmpty() ? fallback : found.get(0);
    }

    private static Timestamp now() {
        return new Timestamp(System.currentTimeMillis());
    }

    private static String iso(Timestamp t) {
        return t == null ? null : t.toLocalDateTime().toString();
    }
}

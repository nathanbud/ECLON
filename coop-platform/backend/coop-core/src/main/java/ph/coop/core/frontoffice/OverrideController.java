package ph.coop.core.frontoffice;


import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.audit.AuditLog;import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.config.LoginAttempts;
import ph.coop.core.db.Db;
import ph.coop.core.frontoffice.TellerLimits.Tier;

/**
 * Supervisor override: when something goes over the person's limit, they ask a supervisor (a head cashier, a manager or an administrator) to allow it.
 * The person who asks can never allow their own request, a supervisor may allow only up to their approval limit (Teller limits), and every decision is
 * written to the audit log. Nothing is posted here; the approval is what the posting step requires, and spends once.
 *
 * <p>Two ways to answer. The teller may name a supervisor (askedOf): the request then pops up on that supervisor's screen, wherever they are in the app,
 * and only they may decide it; with no name it waits on every supervisor's Front Office page who may allow the amount. Or the supervisor comes to the
 * teller's window and allows it there with their own username and password (approve-here); a wrong password counts toward their sign-in lock.
 * Requests not used by the end of the business day lapse (End Day, {@link #lapse}).
 */
@RestController
@RequestMapping("/api/front-office/overrides")
class OverrideController {

    record Override(long id, Long draftId, String kind, String description, BigDecimal amount, BigDecimal limitAmount, String requestedBy,
                    String requestedAt, String status, String decidedBy, String note, String askedOf, String decidedWhere) {}

    /** askedOf: the username of the supervisor to send it to; empty for any supervisor who may allow the amount. */
    record Request(Long draftId, String kind, String description, BigDecimal amount, BigDecimal limitAmount, String askedOf) {
        Request(Long draftId, String kind, String description, BigDecimal amount, BigDecimal limitAmount) {
            this(draftId, kind, description, amount, limitAmount, null);
        }
    }

    record Decision(boolean approve, String note) {}

    /** The supervisor standing at the teller's window: their own sign-in. */
    record HereApproval(String username, String password) {}

    /** Someone who may allow an amount: shown to the teller to pick from. allows is null for no ceiling. */
    record Approver(String username, String name, String kind, BigDecimal allows) {}

    private record Who(int id, int branch, boolean head, String username, Tier tier) {}

    static final String OWN_SCREEN = "OWN_SCREEN";
    static final String AT_TELLER = "AT_TELLER";

    private final JdbcTemplate jdbc;
    private final FrontOfficeAccess access;
    private final Db db;
    private final TellerLimits limits;
    private final DaoAuthenticationProvider signIn;
    private final LoginAttempts attempts;

    OverrideController(JdbcTemplate jdbc, FrontOfficeAccess access, Db db, TellerLimits limits, DaoAuthenticationProvider signIn, LoginAttempts attempts) {
        this.jdbc = jdbc;
        this.access = access;
        this.db = db;
        this.limits = limits;
        this.signIn = signIn;
        this.attempts = attempts;
    }

    /** Whether this database has the columns for naming a supervisor (V065); without them the old way still works. */
    private boolean named() {
        return db.columnExists("ecis_fo_override", "asked_of");
    }

    private String select() {
        return named()
            ? """
            SELECT o.id, o.draft_id, o.kind, o.description, o.amount, o.limit_amount, r.AccessUserName, o.requested_at, o.status, d.AccessUserName, o.note, k.AccessUserName, o.decided_where
            FROM ecis_fo_override o
            LEFT JOIN access r ON r.AccessID = o.requested_by
            LEFT JOIN access d ON d.AccessID = o.decided_by
            LEFT JOIN access k ON k.AccessID = o.asked_of
            """
            : """
            SELECT o.id, o.draft_id, o.kind, o.description, o.amount, o.limit_amount, r.AccessUserName, o.requested_at, o.status, d.AccessUserName, o.note, NULL, NULL
            FROM ecis_fo_override o
            LEFT JOIN access r ON r.AccessID = o.requested_by
            LEFT JOIN access d ON d.AccessID = o.decided_by
            """;
    }

    private Who who(Authentication auth) {
        access.of(auth);
        List<Who> rows = jdbc.query("SELECT AccessID, AccessBR_CODE, COALESCE(AccessIsHeadCashier, 0), AccessUserName FROM access WHERE AccessUserName = ? LIMIT 1",
            (rs, i) -> new Who(rs.getInt(1), rs.getInt(2), rs.getInt(3) == 1, rs.getString(4), TellerLimits.tier(rs.getInt(3) == 1, auth.getAuthorities())), auth.getName());
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This account cannot ask for or give overrides.");
        return rows.get(0);
    }

    private static Override map(java.sql.ResultSet rs) throws java.sql.SQLException {
        long draft = rs.getLong(2);
        Long draftId = rs.wasNull() ? null : draft;
        return new Override(rs.getLong(1), draftId, rs.getString(3), rs.getString(4), rs.getBigDecimal(5), rs.getBigDecimal(6), rs.getString(7),
            rs.getTimestamp(8).toLocalDateTime().format(DateTimeFormatter.ofPattern("MMM d HH:mm")), rs.getString(9), rs.getString(10), rs.getString(11),
            rs.getString(12), rs.getString(13));
    }

    private ResponseStatusException notSetUp() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, DatabaseChanges.notSetUp("overrides"));
    }

    private Override byId(long id) {
        return jdbc.queryForObject(select() + " WHERE o.id = ?", (rs, i) -> map(rs), id);
    }

    /** The named supervisor's id, after checking they may allow this amount; null when no one is named. */
    private Integer namedSupervisor(String askedOf, BigDecimal amount, Who w) {
        if (askedOf == null || askedOf.isBlank()) return null;
        if (!named()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, DatabaseChanges.notSetUp("sending a request to one supervisor"));
        String name = askedOf.trim();
        List<Object[]> rows = jdbc.query("SELECT AccessID, AccessBR_CODE, AccessUserName FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0 LIMIT 1",
            (rs, i) -> new Object[] {rs.getInt(1), rs.getInt(2), rs.getString(3)}, name);
        Tier tier = rows.isEmpty() ? null : limits.tierOf((String) rows.get(0)[2]);
        String why = TellerLimitRules.cannotAllow(name, tier, !rows.isEmpty() && (Integer) rows.get(0)[1] == w.branch(), !rows.isEmpty() && (Integer) rows.get(0)[0] == w.id(),
            tier == null ? null : limits.allowLimit(tier), amount);
        if (why != null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The request was not sent. " + why);
        return (Integer) rows.get(0)[0];
    }

    /** Ask a supervisor to approve something over the person's limit, optionally naming who. Asking again for the same thing replaces the waiting request. */
    @PostMapping
    Override ask(@RequestBody Request req, Authentication auth) {
        Who w = who(auth);
        if (req.amount() == null || req.amount().signum() <= 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "There is no amount to approve.");
        String kind = req.kind() == null || req.kind().isBlank() ? "OVER_LIMIT" : req.kind().trim().toUpperCase();
        String text = req.description() == null ? "" : req.description().trim();
        if (text.length() < 3) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Say what needs approval.");
        text = text.substring(0, Math.min(text.length(), 250));
        Integer askedOf = namedSupervisor(req.askedOf(), req.amount(), w);
        try {
            // One open request per draft: asking again returns the one already waiting (sent to whoever is named now).
            if (req.draftId() != null) {
                List<Override> open = jdbc.query(select() + " WHERE o.draft_id = ? AND o.requested_by = ? AND o.status = 'PENDING' ORDER BY o.id DESC LIMIT 1", (rs, i) -> map(rs), req.draftId(), w.id());
                if (!open.isEmpty()) {
                    if (named()) jdbc.update("UPDATE ecis_fo_override SET asked_of = ? WHERE id = ?", askedOf, open.get(0).id());
                    return byId(open.get(0).id());
                }
            } else if (named()) {
                // the same withdrawal asked again (say, of another supervisor): the earlier request stops waiting
                jdbc.update("UPDATE ecis_fo_override SET status = 'CANCELLED' WHERE branch_code = ? AND requested_by = ? AND kind = ? AND amount = ? AND description = ? AND status = 'PENDING' AND draft_id IS NULL",
                    w.branch(), w.id(), kind, req.amount(), text);
            }
            if (named()) {
                jdbc.update("INSERT INTO ecis_fo_override (branch_code, draft_id, kind, description, amount, limit_amount, requested_by, requested_at, asked_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    w.branch(), req.draftId(), kind, text, req.amount(), req.limitAmount(), w.id(), Timestamp.valueOf(LocalDateTime.now()), askedOf);
            } else {
                jdbc.update("INSERT INTO ecis_fo_override (branch_code, draft_id, kind, description, amount, limit_amount, requested_by, requested_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    w.branch(), req.draftId(), kind, text, req.amount(), req.limitAmount(), w.id(), Timestamp.valueOf(LocalDateTime.now()));
            }
            Long id = jdbc.queryForObject("SELECT MAX(id) FROM ecis_fo_override WHERE requested_by = ?", Long.class, w.id());
            return byId(id);
        } catch (org.springframework.dao.DataAccessException e) {
            if (e instanceof org.springframework.dao.EmptyResultDataAccessException) throw e;
            throw notSetUp();
        }
    }

    /** Supervisors of the person's branch who may allow this amount (not the person), for the teller to pick from. */
    @GetMapping("/approvers")
    List<Approver> approvers(@RequestParam BigDecimal amount, Authentication auth) {
        Who w = who(auth);
        boolean roles = db.tableExists("ecis_user_role");
        boolean credentials = db.tableExists("ecis_user_credential");
        List<Object[]> rows = jdbc.query("SELECT AccessUserName, CONCAT_WS(' ', AccessFName, AccessLName) FROM access"
                + " WHERE AccessBR_CODE = ? AND COALESCE(AccessIsDisabled, 0) = 0 AND AccessID <> ?"
                + " AND (COALESCE(AccessIsHeadCashier, 0) = 1 OR UPPER(COALESCE(AccessLevel, '')) IN ('ADMIN', 'SUPERADMIN')"
                + (roles ? " OR AccessUserName IN (SELECT username FROM ecis_user_role WHERE role = 'MANAGER')" : "") + ")"
                + (credentials ? " AND AccessUserName IN (SELECT username FROM ecis_user_credential)" : "")
                + " ORDER BY AccessUserName",
            (rs, i) -> new Object[] {rs.getString(1), rs.getString(2)}, w.branch(), w.id());
        List<Approver> out = new ArrayList<>();
        for (Object[] r : rows) {
            Tier t = limits.tierOf((String) r[0]);
            if (t == null || t == Tier.TELLER) continue;
            BigDecimal allows = limits.allowLimit(t);
            if (amount != null && !TellerLimitRules.mayAllow(allows, amount)) continue;
            out.add(new Approver((String) r[0], ((String) r[1]).trim(), t == Tier.MANAGER ? "Manager" : "Head cashier", allows));
        }
        return out;
    }

    /** The latest request made for a draft by the signed-in person, so the draft can show whether it was approved. */
    @GetMapping("/for-draft")
    Override forDraft(@RequestParam long draftId, Authentication auth) {
        Who w = who(auth);
        try {
            List<Override> rows = jdbc.query(select() + " WHERE o.draft_id = ? AND o.requested_by = ? AND o.status NOT IN ('LAPSED', 'CANCELLED') ORDER BY o.id DESC LIMIT 1", (rs, i) -> map(rs), draftId, w.id());
            return rows.isEmpty() ? null : rows.get(0);
        } catch (org.springframework.dao.DataAccessException e) {
            return null;
        }
    }

    /**
     * Requests this supervisor may decide: those sent to them by name, and those sent to no one in particular, within their approval limit.
     * Empty for anyone who is not a supervisor. The app asks for it on every screen, so a request sent by name pops up wherever the supervisor is.
     */
    @GetMapping("/pending")
    List<Override> pending(Authentication auth) {
        Who w = who(auth);
        if (w.tier() == Tier.TELLER) return List.of();
        BigDecimal allows = limits.allowLimit(w.tier());
        try {
            List<Override> rows = named()
                ? jdbc.query(select() + " WHERE o.branch_code = ? AND o.status = 'PENDING' AND (o.asked_of IS NULL OR o.asked_of = ?) AND o.requested_by <> ? ORDER BY o.id", (rs, i) -> map(rs), w.branch(), w.id(), w.id())
                : jdbc.query(select() + " WHERE o.branch_code = ? AND o.status = 'PENDING' ORDER BY o.id", (rs, i) -> map(rs), w.branch());
            return rows.stream().filter((o) -> TellerLimitRules.mayAllow(allows, o.amount())).toList();
        } catch (org.springframework.dao.DataAccessException e) {
            return List.of();
        }
    }

    private record Open(int requestedBy, String status, String kind, BigDecimal amount, Integer askedOf, String requester) {}

    private Open open(long id, int branch) {
        List<Open> row = jdbc.query("SELECT o.requested_by, o.status, o.kind, o.amount, " + (named() ? "o.asked_of" : "NULL") + ", r.AccessUserName"
                + " FROM ecis_fo_override o LEFT JOIN access r ON r.AccessID = o.requested_by WHERE o.id = ? AND o.branch_code = ?",
            (rs, i) -> new Open(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getBigDecimal(4), (Integer) rs.getObject(5), rs.getString(6)), id, branch);
        if (row.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "There is no such request.");
        if (!"PENDING".equals(row.get(0).status())) throw new ResponseStatusException(HttpStatus.CONFLICT, "This request is no longer waiting (" + row.get(0).status().toLowerCase() + "), so nothing was changed.");
        return row.get(0);
    }

    private void record(long id, boolean approve, int decidedBy, String note, String where) {
        int n = named()
            ? jdbc.update("UPDATE ecis_fo_override SET status = ?, decided_by = ?, decided_at = ?, note = ?, decided_where = ? WHERE id = ? AND status = 'PENDING'",
                approve ? "APPROVED" : "REJECTED", decidedBy, Timestamp.valueOf(LocalDateTime.now()), note, where, id)
            : jdbc.update("UPDATE ecis_fo_override SET status = ?, decided_by = ?, decided_at = ?, note = ? WHERE id = ? AND status = 'PENDING'",
                approve ? "APPROVED" : "REJECTED", decidedBy, Timestamp.valueOf(LocalDateTime.now()), note, id);
        if (n == 0) throw new ResponseStatusException(HttpStatus.CONFLICT, "This request has already been decided.");
    }

    /** Approve or reject on the supervisor's own screen. A supervisor cannot decide their own request, one sent to someone else, or one over their limit. */
    @PostMapping("/{id}/decide")
    Override decide(@PathVariable long id, @RequestBody Decision d, Authentication auth) {
        Who w = who(auth);
        if (w.tier() == Tier.TELLER) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only a head cashier, a manager or an administrator can decide this.");
        Open o = open(id, w.branch());
        if (o.requestedBy() == w.id()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot decide your own request. Ask another supervisor.");
        if (o.askedOf() != null && o.askedOf() != w.id()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This request was sent to another supervisor, so only they can decide it. Nothing was changed.");
        BigDecimal allows = limits.allowLimit(w.tier());
        if (d.approve() && !TellerLimitRules.mayAllow(allows, o.amount()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You may allow up to " + TellerLimitRules.money(allows) + ", less than the " + TellerLimitRules.money(o.amount()) + " asked. A manager has to allow it. Nothing was changed.");
        String note = d.note() == null ? null : d.note().trim();
        if (!d.approve() && (note == null || note.length() < 3)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give a reason when rejecting.");
        record(id, d.approve(), w.id(), note, OWN_SCREEN);
        AuditLog.write(jdbc, w.username(), d.approve() ? "fo.override.approve" : "fo.override.reject", "fo_override", String.valueOf(id), null, o.kind() + " " + o.amount(), note);
        return byId(id);
    }

    /**
     * The supervisor allows the request at the teller's window with their own username and password. Only the teller who asked can send it (it is
     * their screen); the supervisor must be someone else of the branch who may allow the amount. A wrong password counts toward the supervisor's sign-in
     * lock, and is refused with 403, never 401, so the teller stays signed in.
     */
    @PostMapping("/{id}/approve-here")
    Override approveHere(@PathVariable long id, @RequestBody HereApproval h, Authentication auth) {
        Who w = who(auth);
        if (!named()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, DatabaseChanges.notSetUp("allowing at the teller's window"));
        Open o = open(id, w.branch());
        if (o.requestedBy() != w.id()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the person who asked can have a supervisor allow it at their window.");
        String name = h == null || h.username() == null ? "" : h.username().trim();
        if (name.isEmpty() || h.password() == null || h.password().isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Nothing was allowed. The supervisor must type their own username and password.");
        if (name.equalsIgnoreCase(w.username())) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot allow your own request. Ask a supervisor to type their own username and password here.");
        if (attempts.isLocked(name)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "That supervisor's sign-in is locked after too many wrong passwords. Wait, or ask an administrator to unlock it. Nothing was allowed.");
        Authentication sup;
        try {
            sup = signIn.authenticate(new UsernamePasswordAuthenticationToken(name, h.password()));
        } catch (BadCredentialsException e) {
            attempts.failed(name);
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "The supervisor's username or password is not right. Nothing was allowed.");
        } catch (AuthenticationException e) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "That supervisor cannot sign in now (" + e.getMessage() + "). Nothing was allowed.");
        }
        attempts.succeeded(sup.getName());
        if (sup.getAuthorities().stream().anyMatch((a) -> a.getAuthority().equals("PWD_CHANGE_REQUIRED")))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, sup.getName() + " still has a temporary password. They sign in once and choose their own first. Nothing was allowed.");
        List<Object[]> rows = jdbc.query("SELECT AccessID, AccessBR_CODE, COALESCE(AccessIsHeadCashier, 0) FROM access WHERE AccessUserName = ? LIMIT 1",
            (rs, i) -> new Object[] {rs.getInt(1), rs.getInt(2), rs.getInt(3) == 1}, sup.getName());
        Tier tier = rows.isEmpty() ? null : TellerLimits.tier((Boolean) rows.get(0)[2], sup.getAuthorities());
        String why = TellerLimitRules.cannotAllow(sup.getName(), tier, !rows.isEmpty() && (Integer) rows.get(0)[1] == w.branch(),
            !rows.isEmpty() && (Integer) rows.get(0)[0] == w.id(), tier == null ? null : limits.allowLimit(tier), o.amount());
        if (why != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, why.replace("Name a", "Ask a") + " Nothing was allowed.");
        record(id, true, (Integer) rows.get(0)[0], null, AT_TELLER);
        AuditLog.write(jdbc, sup.getName(), "fo.override.approve", "fo_override", String.valueOf(id), null,
            o.kind() + " " + o.amount() + "; allowed at the window of " + w.username(), null);
        return byId(id);
    }

}

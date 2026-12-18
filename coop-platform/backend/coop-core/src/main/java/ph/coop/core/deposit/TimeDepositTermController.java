package ph.coop.core.deposit;

import static ph.coop.core.web.ApiErrors.bad;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.config.Policies;
import ph.coop.core.connection.DatabaseChanges;

/**
 * The terms and rates of a time deposit type (Settings > Products > Savings and deposit products, a time deposit type). Administrators add a term, change its
 * rates and switch it off or on again; a term is never deleted. Each change is audited ({@code td.term.add}, {@code td.term.change}); a change asks for a reason,
 * adding does not. See {@link TimeDepositTerms}.
 */
@RestController
@RequestMapping("/api/admin/td-terms")
@PreAuthorize("hasRole('ADMIN')")
public class TimeDepositTermController {

    private static final ObjectMapper JSON = new ObjectMapper();

    /**
     * A type's terms: kind is LOCK_IN, SHORT_TERM or null (Policies); own is what is set up (switched off ones included); used is what its certificates used in the
     * last year, offered while nothing is set up and shown as a suggestion; ready is false when the database lacks the table.
     */
    public record TypeTerms(int typeCode, String kind, boolean ready, List<TimeDepositTerms.Term> own, List<TimeDepositTerms.Rates> used, BigDecimal maxRate) {}
    public record TermIn(BigDecimal standard, BigDecimal min, BigDecimal max, Boolean disabled, String reason) {}

    private final JdbcTemplate jdbc;
    private final TimeDepositTerms terms;
    private final TimeDepositAccrualRun kinds;
    private final Clock clock;

    public TimeDepositTermController(JdbcTemplate jdbc, TimeDepositTerms terms, TimeDepositAccrualRun kinds, Clock clock) {
        this.jdbc = jdbc;
        this.terms = terms;
        this.kinds = kinds;
        this.clock = clock;
    }

    private int branch(Authentication auth) {
        List<Integer> r = jdbc.queryForList("SELECT AccessBR_CODE FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0 LIMIT 1", Integer.class, auth.getName());
        if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You are signed in with an account that is not in the cooperative's staff list, so this cannot be done with it. Sign in with your own staff account, or ask an administrator to add you in Settings > Users.");
        return r.get(0);
    }

    private void requireType(int branch, int typeCode) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?", Integer.class, branch, TimeDepositTerms.CLASS_TD, typeCode);
        if (n == null || n == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "This database has no time deposit type " + typeCode + ", so nothing was saved. Reload the page and choose one of the types listed.");
    }

    private static BigDecimal maxRate() {
        return Policies.decimalNow(Policies.TD_MAX_RATE);
    }

    @GetMapping("/{type}")
    public TypeTerms list(@PathVariable int type, Authentication auth) {
        int branch = branch(auth);
        requireType(branch, type);
        TimeDepositAccrualRun.Group g = kinds.kindOf(type);
        return new TypeTerms(type, g == null ? null : g.name(), terms.ready(), terms.setUp(branch, type), new ArrayList<>(terms.used(branch, type).values()), maxRate());
    }

    /** Adds a term or changes one: its rates, or switching it off or on. */
    @PutMapping("/{type}/{days}")
    @Transactional
    public TypeTerms save(@PathVariable int type, @PathVariable int days, @RequestBody TermIn in, Authentication auth) {
        if (!terms.ready()) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("time deposit terms"));
        if (in == null) throw bad("Give the term's standard rate and the lowest and highest rate allowed, then save again. Nothing was saved.");
        int branch = branch(auth);
        requireType(branch, type);
        List<String> p = TimeDepositTerms.problems(days, in.standard(), in.min(), in.max(), maxRate());
        if (!p.isEmpty()) throw bad(String.join(" ", p) + " Nothing was saved.");
        TimeDepositTerms.Term was = terms.setUp(branch, type).stream().filter((t) -> t.termDays() == days).findFirst().orElse(null);
        boolean off = Boolean.TRUE.equals(in.disabled());
        Timestamp now = Timestamp.valueOf(LocalDateTime.now(clock).withNano(0));
        Map<String, Object> next = new LinkedHashMap<>();
        next.put("termDays", days);
        next.put("standard", in.standard());
        next.put("min", in.min());
        next.put("max", in.max());
        next.put("disabled", off);
        String id = branch + "/" + type + "/" + days;
        if (was == null) {
            jdbc.update("INSERT INTO " + TimeDepositTerms.TABLE + " (branch_code, type_code, term_days, rate_standard, rate_min, rate_max, disabled, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                branch, type, days, in.standard(), in.min(), in.max(), off, auth.getName(), now);
            String why = in.reason() == null || in.reason().isBlank() ? "Added a " + days + "-day term" : in.reason().trim();
            AuditLog.write(jdbc, auth.getName(), "td.term.add", "td_term", id, null, json(next), why);
        } else {
            boolean same = was.standard().compareTo(in.standard()) == 0 && was.min().compareTo(in.min()) == 0 && was.max().compareTo(in.max()) == 0 && was.disabled() == off;
            if (same) throw bad("Nothing was changed, so nothing was saved. Change a rate, or switch the term on or off, then save again.");
            if (in.reason() == null || in.reason().isBlank()) throw bad("Give the reason for this change. Nothing was saved.");
            jdbc.update("UPDATE " + TimeDepositTerms.TABLE + " SET rate_standard = ?, rate_min = ?, rate_max = ?, disabled = ?, updated_by = ?, updated_at = ? WHERE branch_code = ? AND type_code = ? AND term_days = ?",
                in.standard(), in.min(), in.max(), off, auth.getName(), now, branch, type, days);
            String why = in.reason().trim();
            AuditLog.write(jdbc, auth.getName(), "td.term.change", "td_term", id, json(was), json(next), why.length() > 255 ? why.substring(0, 255) : why);
        }
        return list(type, auth);
    }

    private static String json(Object o) {
        try {
            return JSON.writeValueAsString(o);
        } catch (JsonProcessingException e) {
            return String.valueOf(o);
        }
    }
}

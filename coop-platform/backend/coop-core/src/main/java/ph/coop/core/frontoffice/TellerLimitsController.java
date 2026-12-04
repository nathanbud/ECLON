package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;

/** Settings > Front office > Teller limits: read by anyone signed in (the teller screens show them), changed by administrators with a reason, audited. */
@RestController
class TellerLimitsController {

    /** The whole policy as it should be; an approval limit left empty is no ceiling. */
    record Change(BigDecimal teller, BigDecimal headCashier, BigDecimal manager, BigDecimal headCashierAllows, BigDecimal managerAllows, String reason) {}

    private final JdbcTemplate jdbc;
    private final Db db;
    private final TellerLimits limits;

    TellerLimitsController(JdbcTemplate jdbc, Db db, TellerLimits limits) {
        this.jdbc = jdbc;
        this.db = db;
        this.limits = limits;
    }

    @GetMapping("/api/teller-limits")
    TellerLimits.Policy get() {
        return limits.policy();
    }

    @PutMapping("/api/admin/teller-limits")
    @PreAuthorize("hasRole('ADMIN')")
    TellerLimits.Policy set(@RequestBody Change c, Authentication auth) {
        if (!db.allTablesExist("ecis_setting", "ecis_audit_log")) throw new ResponseStatusException(HttpStatus.FORBIDDEN, DatabaseChanges.notSetUp("the teller limits"));
        List<String> problems = TellerLimitRules.policyProblems(c.teller(), c.headCashier(), c.manager(), c.headCashierAllows(), c.managerAllows(), c.reason());
        if (!problems.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Nothing was saved. " + String.join(" ", problems));
        TellerLimits.Policy before = limits.policy();
        save(TellerLimits.TELLER, before.teller(), c.teller(), c.reason(), auth);
        save(TellerLimits.HEAD_CASHIER, before.headCashier(), c.headCashier(), c.reason(), auth);
        save(TellerLimits.MANAGER, before.manager(), c.manager(), c.reason(), auth);
        save(TellerLimits.HEAD_CASHIER_ALLOWS, before.headCashierAllows(), c.headCashierAllows(), c.reason(), auth);
        save(TellerLimits.MANAGER_ALLOWS, before.managerAllows(), c.managerAllows(), c.reason(), auth);
        return limits.policy();
    }

    private void save(String key, BigDecimal before, BigDecimal after, String reason, Authentication auth) {
        BigDecimal value = after == null ? null : after.setScale(2, java.math.RoundingMode.HALF_UP);
        if (before == null ? value == null : value != null && before.compareTo(value) == 0) return;
        String text = value == null ? "" : value.toPlainString();
        db.upsert("ecis_setting", Map.of("setting_key", key), new LinkedHashMap<>(Map.of("setting_value", text, "updated_by", auth.getName())));
        jdbc.update("UPDATE ecis_setting SET updated_at = NOW() WHERE setting_key = ?", key);
        AuditLog.write(jdbc, auth.getName(), "teller.limits.changed", "setting", key,
            Objects.toString(before == null ? null : before.toPlainString(), "no ceiling"), value == null ? "no ceiling" : text, reason.trim());
    }
}

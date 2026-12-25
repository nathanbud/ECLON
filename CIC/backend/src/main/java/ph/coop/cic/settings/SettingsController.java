package ph.coop.cic.settings;

import static ph.coop.cic.web.ApiErrors.bad;
import static ph.coop.cic.web.ApiErrors.conflict;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import ph.coop.cic.audit.AuditLog;
import ph.coop.cic.cic.Csdf1;

/**
 * The provider code (set by an administrator as the CIC gave it; setting it the first time asks no reason, changing it does) and the switch that says the column mapping has
 * been confirmed against a file the CIC accepted (a reason every time). Everyone signed in may read them.
 */
@RestController
@RequestMapping("/api/settings")
public class SettingsController {

    public record Provider(String value, String reason) {}

    public record Confirmed(boolean on, String reason) {}

    private final JdbcTemplate jdbc;
    private final Settings settings;

    SettingsController(JdbcTemplate jdbc, Settings settings) {
        this.jdbc = jdbc;
        this.settings = settings;
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'CIC_OFFICER')")
    public Map<String, Object> get() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("providerCode", settings.providerCode());
        out.put("mappingConfirmed", settings.on(Settings.MAPPING_CONFIRMED));
        out.put("mappingVersion", Csdf1.VERSION);
        out.put("unverified", Csdf1.UNVERIFIED);
        Map<String, Object> who = jdbc.queryForList("SELECT changed_by, changed_at FROM cic_setting WHERE key = ?", Settings.PROVIDER_CODE).stream().findFirst().orElse(Map.of());
        out.put("providerSetBy", who.get("changed_by"));
        out.put("providerSetAt", who.get("changed_at") == null ? null : who.get("changed_at").toString());
        return out;
    }

    @PutMapping("/provider-code")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public Map<String, Object> provider(@RequestBody Provider in, Authentication auth) {
        String code = in.value() == null ? "" : in.value().trim().toUpperCase();
        if (!Settings.isProviderCode(code)) throw bad("Use the provider code exactly as the CIC gave it: 8 capital letters and digits, such as CO008840. Nothing was saved.");
        String old = settings.providerCode();
        if (code.equals(old)) throw conflict("The provider code is already " + code + ". Nothing was changed.");
        String reason = in.reason() == null || in.reason().isBlank() ? null : in.reason().trim();
        if (old != null && reason == null) throw bad("Give the reason for changing the provider code; it is kept in the audit log. Nothing was changed.");
        settings.set(Settings.PROVIDER_CODE, code, auth.getName());
        AuditLog.write(jdbc, auth.getName(), "setting.provider_code", "setting", Settings.PROVIDER_CODE, old, code, reason);
        return get();
    }

    @PutMapping("/mapping-confirmed")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public Map<String, Object> confirmed(@RequestBody Confirmed in, Authentication auth) {
        boolean old = settings.on(Settings.MAPPING_CONFIRMED);
        if (old == in.on()) throw conflict("The mapping is already marked " + (old ? "confirmed" : "not confirmed") + ". Nothing was changed.");
        String reason = in.reason() == null ? "" : in.reason().trim();
        if (reason.isEmpty()) throw bad("Give the reason, for example the CIC's acceptance of a test file; it is kept in the audit log. Nothing was changed.");
        settings.set(Settings.MAPPING_CONFIRMED, Boolean.toString(in.on()), auth.getName());
        AuditLog.write(jdbc, auth.getName(), "setting.mapping_confirmed", "setting", Settings.MAPPING_CONFIRMED, Boolean.toString(old), Boolean.toString(in.on()), reason);
        return get();
    }
}

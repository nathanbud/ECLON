package ph.coop.cic.settings;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** What the CIC gives the cooperative and the app's switches, kept in {@code cic_setting}: the provider code and whether the column mapping is confirmed. Read fresh each time. */
@Component
public class Settings {

    public static final String PROVIDER_CODE = "provider_code";
    public static final String MAPPING_CONFIRMED = "mapping_confirmed";

    private final JdbcTemplate jdbc;

    Settings(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public String value(String key) {
        List<String> v = jdbc.queryForList("SELECT value FROM cic_setting WHERE key = ?", String.class, key);
        return v.isEmpty() ? null : v.get(0);
    }

    public boolean on(String key) {
        return "true".equals(value(key));
    }

    /** The provider code the CIC assigned, or null while it is not set. */
    public String providerCode() {
        String v = value(PROVIDER_CODE);
        return v == null || v.isBlank() ? null : v;
    }

    /** The CIC's provider codes are 8 capital letters and digits (CO008840): the file's name and header are made of it. */
    public static boolean isProviderCode(String v) {
        return v != null && v.matches("[A-Z0-9]{8}");
    }

    void set(String key, String value, String user) {
        jdbc.update("UPDATE cic_setting SET value = ?, changed_by = ?, changed_at = now() WHERE key = ?", value, user, key);
    }
}

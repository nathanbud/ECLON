package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.stereotype.Component;
import ph.coop.core.db.Db;

/**
 * The cooperative's teller limits (Settings > Front office > Teller limits), kept in {@code ecis_setting}: how much each kind of person may pay out
 * without a supervisor, and how much a supervisor may allow. A person's own Max withdrawal / Disbursement limit (Settings > Users) is an exception
 * and wins when set; left empty, the default of their kind applies (it used to mean zero, so every withdrawal needed a supervisor).
 *
 * <p>Kinds: a manager (role MANAGER, or an administrator), a head cashier (the old access flag), and everyone else a teller. A teller allows
 * nothing; an empty approval limit means no ceiling. The amounts shipped here are placeholders for the cooperative to set.
 */
@Component
public class TellerLimits {

    public enum Tier { TELLER, HEAD_CASHIER, MANAGER }

    static final String TELLER = "teller.limit.teller";
    static final String HEAD_CASHIER = "teller.limit.head_cashier";
    static final String MANAGER = "teller.limit.manager";
    static final String HEAD_CASHIER_ALLOWS = "teller.allow.head_cashier";
    static final String MANAGER_ALLOWS = "teller.allow.manager";

    /** Placeholders until the cooperative sets its own. A null approval limit is no ceiling. */
    static final Map<String, BigDecimal> DEFAULTS = defaults();

    private static Map<String, BigDecimal> defaults() {
        Map<String, BigDecimal> m = new LinkedHashMap<>();
        m.put(TELLER, new BigDecimal("20000.00"));
        m.put(HEAD_CASHIER, new BigDecimal("100000.00"));
        m.put(MANAGER, new BigDecimal("500000.00"));
        m.put(HEAD_CASHIER_ALLOWS, new BigDecimal("100000.00"));
        m.put(MANAGER_ALLOWS, null);
        return m;
    }

    /** What each kind may pay out alone, and what a head cashier and a manager may allow (null: no ceiling). */
    public record Policy(BigDecimal teller, BigDecimal headCashier, BigDecimal manager, BigDecimal headCashierAllows, BigDecimal managerAllows) {}

    private final JdbcTemplate jdbc;
    private final Db db;

    TellerLimits(JdbcTemplate jdbc, Db db) {
        this.jdbc = jdbc;
        this.db = db;
    }

    public Policy policy() {
        Map<String, BigDecimal> v = new LinkedHashMap<>(DEFAULTS);
        if (db.tableExists("ecis_setting")) {
            jdbc.query("SELECT setting_key, setting_value FROM ecis_setting WHERE setting_key LIKE 'teller.%' ORDER BY setting_key", (rs) -> {
                String key = rs.getString(1);
                if (!v.containsKey(key)) return;
                String text = rs.getString(2);
                v.put(key, text == null || text.isBlank() ? null : new BigDecimal(text.trim()));
            });
        }
        return new Policy(v.get(TELLER), v.get(HEAD_CASHIER), v.get(MANAGER), v.get(HEAD_CASHIER_ALLOWS), v.get(MANAGER_ALLOWS));
    }

    /** The kind of person, from the signed-in authorities and the head cashier flag. */
    public static Tier tier(boolean headCashier, Collection<? extends GrantedAuthority> authorities) {
        boolean manager = authorities.stream().anyMatch((a) -> a.getAuthority().equals("ROLE_ADMIN") || a.getAuthority().equals("ROLE_MANAGER"));
        return manager ? Tier.MANAGER : headCashier ? Tier.HEAD_CASHIER : Tier.TELLER;
    }

    /** The kind of someone who is not the signed-in person (the supervisor a teller names), read from the database; null when no such enabled user. */
    public Tier tierOf(String username) {
        return tierWhere("AccessUserName = ?", username);
    }

    private Tier tierWhere(String where, Object key) {
        List<Object[]> rows = jdbc.query("SELECT COALESCE(AccessIsHeadCashier, 0), COALESCE(AccessLevel, ''), AccessUserName FROM access WHERE " + where + " AND COALESCE(AccessIsDisabled, 0) = 0 LIMIT 1",
            (rs, i) -> new Object[] {rs.getInt(1) == 1, rs.getString(2), rs.getString(3)}, key);
        if (rows.isEmpty()) return null;
        String level = (String) rows.get(0)[1];
        boolean manager = "ADMIN".equalsIgnoreCase(level) || "SUPERADMIN".equalsIgnoreCase(level)
            || (db.tableExists("ecis_user_role") && !jdbc.queryForList("SELECT role FROM ecis_user_role WHERE username = ? AND role = 'MANAGER'", String.class, rows.get(0)[2]).isEmpty());
        return manager ? Tier.MANAGER : (Boolean) rows.get(0)[0] ? Tier.HEAD_CASHIER : Tier.TELLER;
    }

    /** What a cashier or teller may pay out without a supervisor (see {@link #payOutLimit(BigDecimal, BigDecimal, Tier)}). */
    public BigDecimal payOutLimit(MemberLedgerPoster.Person p) {
        BigDecimal own = TellerLimitRules.own(p.disbursementLimit(), p.maxWithdrawal());
        if (own != null) return own;
        Tier t = tierWhere("AccessID = ?", p.id());
        return payOutLimit(null, null, t == null ? (p.head() ? Tier.HEAD_CASHIER : Tier.TELLER) : t);
    }
    /** What this person may pay out without a supervisor: their own limit when set (the smaller of the two that are set), else their kind's. */
    public BigDecimal payOutLimit(BigDecimal disbursementLimit, BigDecimal maxWithdrawal, Tier tier) {
        BigDecimal own = TellerLimitRules.own(disbursementLimit, maxWithdrawal);
        if (own != null) return own;
        Policy p = policy();
        return switch (tier) {
            case MANAGER -> p.manager();
            case HEAD_CASHIER -> p.headCashier();
            case TELLER -> p.teller();
        };
    }

    /** The most this kind of person may allow: zero for a teller, null for no ceiling. */
    public BigDecimal allowLimit(Tier tier) {
        Policy p = policy();
        return switch (tier) {
            case MANAGER -> p.managerAllows();
            case HEAD_CASHIER -> p.headCashierAllows();
            case TELLER -> BigDecimal.ZERO;
        };
    }
}

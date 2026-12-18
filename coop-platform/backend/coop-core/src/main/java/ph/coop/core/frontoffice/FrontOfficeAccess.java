package ph.coop.core.frontoffice;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * What the front office window covers, and what the signed-in person may do in it. The legacy setup decides: the
 * "can access front office" flag on {@code access}, and the find/new flags per transaction type on {@code access_trans}.
 */
@Component
public class FrontOfficeAccess {

    /** One tab of the window and the transaction types it handles (the Summary tab has none of its own). */
    record TabDef(String key, String label, List<Integer> types) {}

    /** The tabs of the old window, in order, and the legacy transaction type codes behind each. */
    static final List<TabDef> TABS = List.of(
        new TabDef("summary", "Summary", List.of()),
        new TabDef("receipt", "Receipt", List.of(10, 11, 12, 13, 14, 15, 87)),
        new TabDef("disburse", "Disburse", List.of(20, 21, 22, 24)),
        new TabDef("withdrawal", "Withdrawal", List.of(23)),
        new TabDef("encashment", "Encashment", List.of(25)),
        new TabDef("otc", "OTC Voucher", List.of(30)),
        new TabDef("handover", "Cash Handover", List.of(31, 32)),
        new TabDef("bank", "Bank Trans", List.of(33, 35)),
        new TabDef("accounts", "Member Accounts", List.of()),
        new TabDef("passbook", "Passbook", List.of()),
        new TabDef("sales", "Sales Receipt", List.of(41)),
        new TabDef("salesReturn", "Sales Return", List.of(42)),
        new TabDef("tdmaturity", "TD Maturities", List.of()),
        new TabDef("tdaccrual", "TD Accruals", List.of()),
        new TabDef("savingsinterest", "Savings Interest", List.of()),
        new TabDef("dividend", "Dividends", List.of()));

    /** Every type the window handles. */
    public static final Set<Integer> ALL_TYPES = TABS.stream().flatMap((t) -> t.types().stream()).collect(Collectors.toUnmodifiableSet());

    /** What one person may do. `all` is true for a super administrator and for the bootstrap administrator, who is not in the legacy user list. */
    record Perms(boolean access, boolean all, int branch, int userId, Map<Integer, boolean[]> byType) {
        boolean canFind(int type) { return access && (all || (byType.containsKey(type) && byType.get(type)[0])); }
        boolean canNew(int type) { return access && (all || (byType.containsKey(type) && byType.get(type)[1])); }
    }

    private final JdbcTemplate jdbc;

    FrontOfficeAccess(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    Perms of(Authentication auth) {
        List<int[]> rows = jdbc.query("SELECT AccessBR_CODE, AccessID, COALESCE(AccessCanAccessFrontOffice, 0) FROM access WHERE AccessUserName = ? LIMIT 1",
            (rs, i) -> new int[] {rs.getInt(1), rs.getInt(2), rs.getInt(3)}, auth.getName());
        if (rows.isEmpty()) return new Perms(true, true, 1, 0, Map.of());
        int[] r = rows.get(0);
        Map<Integer, boolean[]> byType = new HashMap<>();
        jdbc.query("SELECT TR_CODE, CAN_FIND, CAN_NEW FROM access_trans WHERE BR_CODE = ? AND USERID = ?",
            (rs) -> { byType.put(rs.getInt(1), new boolean[] {rs.getInt(2) == 1, rs.getInt(3) == 1}); }, r[0], r[1]);
        // a super administrator may do every type, whatever their own rows say
        boolean superAdmin = auth.getAuthorities().stream().anyMatch((a) -> "ROLE_SUPERADMIN".equals(a.getAuthority()));
        return new Perms(superAdmin || r[2] == 1, superAdmin, r[0], r[1], byType);
    }

    /** Whether the person may create this type of transaction (New on it), for screens outside the front office that say who may do what. */
    public boolean mayCreate(Authentication auth, int type) {
        return ALL_TYPES.contains(type) && of(auth).canNew(type);
    }

    /** The types in this list that the person may look up. */
    List<Integer> findable(Perms p, List<Integer> wanted) {
        return (wanted == null || wanted.isEmpty() ? List.copyOf(ALL_TYPES) : wanted).stream().filter(ALL_TYPES::contains).filter(p::canFind).toList();
    }

    void requireFind(Perms p, int type) {
        if (!ALL_TYPES.contains(type) || !p.canFind(type)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot look up this type of transaction.");
    }

    void requireNew(Perms p, int type) {
        if (!ALL_TYPES.contains(type) || !p.canNew(type)) {
            String name = typeNames().getOrDefault(type, "type " + type);
            if (!p.access()) throw ph.coop.core.web.AccessNeeded.frontOffice("Your account may not use the front office, so nothing was posted. Request access here, or ask an administrator to switch on front office access for you in Settings > Users.");
            throw ph.coop.core.web.AccessNeeded.transaction("You may not create a " + name + " (transaction type " + type + "), so nothing was posted. "
                + "Request access here, or ask an administrator to tick New for it in Settings > Users > your account > Transaction Types.", type, name);
        }
    }

    Map<Integer, String> typeNames() {
        Map<Integer, String> out = new LinkedHashMap<>();
        jdbc.query("SELECT TransTypeID, TransTypeDesc FROM transtype ORDER BY TransTypeID", (rs) -> { out.put(rs.getInt(1), rs.getString(2)); });
        return out;
    }
}

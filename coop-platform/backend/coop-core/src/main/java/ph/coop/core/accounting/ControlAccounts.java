package ph.coop.core.accounting;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.core.connection.OnConnectionSwitch;

/**
 * The branch's control accounts (balance-sheet accounts that members' accounts post their principal to, glcontrol event 11), grouped as the SL
 * reconciliation groups them, and the journal rule over them ({@link ControlAccountRules}). Read once per branch and kept five minutes, so a link
 * changed in Settings > Products applies soon after; forgotten when the database is switched.
 */
@Component
public class ControlAccounts implements OnConnectionSwitch {

    private static final long KEEP_MS = 5 * 60_000L;

    private record Kept(SlReconciliation.Groups groups, List<SlReconciliation.Link> links, Map<String, String> names, Map<String, java.util.Set<String>> principal, long at) {}

    private final JdbcTemplate jdbc;
    private final Map<Integer, Kept> kept = new ConcurrentHashMap<>();

    public ControlAccounts(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void connectionSwitched() {
        kept.clear();
    }

    private Kept load(int branch) {
        Kept k = kept.get(branch);
        if (k != null && System.currentTimeMillis() - k.at() < KEEP_MS) return k;
        List<SlReconciliation.Link> links = jdbc.query("""
                SELECT DISTINCT g.GLControlSLC_CODE, g.GLControlSLT_CODE, g.GLControlACCT_CODE FROM glcontrol g
                JOIN coa c ON c.COABR_CODE = g.GLControlBR_CODE AND c.COAID = g.GLControlACCT_CODE
                WHERE g.GLControlBR_CODE = ? AND g.GLControlSLE_CODE = 11 AND c.COAacct_type IN (1, 2, 3)
                ORDER BY g.GLControlSLC_CODE, g.GLControlSLT_CODE, g.GLControlACCT_CODE
                """, (rs, i) -> new SlReconciliation.Link(rs.getInt(1), rs.getInt(2), rs.getString(3).trim()), branch);
        Map<String, String> typeNames = new HashMap<>();
        jdbc.query("SELECT SLTypeSLC_CODE, SLTypeSLT_CODE, SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = ?",
            (rs) -> { typeNames.put(rs.getInt(1) + "/" + rs.getInt(2), rs.getString(3) == null ? "" : rs.getString(3).trim()); }, branch);
        Map<Integer, String> classNames = new HashMap<>();
        jdbc.query("SELECT SLClassID, SLClassDesc FROM slclass", (rs) -> { classNames.put(rs.getInt(1), rs.getString(2) == null ? "" : rs.getString(2).trim()); });
        Map<String, String> names = new HashMap<>();
        jdbc.query("SELECT COAID, COADesc FROM coa WHERE COABR_CODE = ? AND COAID IN (SELECT GLControlACCT_CODE FROM glcontrol WHERE GLControlBR_CODE = ? AND GLControlSLE_CODE = 11)",
            (rs) -> { names.put(rs.getString(1).trim(), rs.getString(2) == null ? "" : rs.getString(2).trim()); }, branch, branch);
        Map<String, java.util.Set<String>> principal = new HashMap<>();
        jdbc.query("SELECT GLControlSLC_CODE, GLControlSLT_CODE, GLControlCTS_NUM, GLControlACCT_CODE FROM glcontrol WHERE GLControlBR_CODE = ? AND GLControlSLE_CODE = 11 ORDER BY 1, 2, 3, 4",
            (rs) -> { if (rs.getString(4) != null) principal.computeIfAbsent(rs.getInt(1) + "/" + rs.getInt(2) + "/" + rs.getInt(3), (x) -> new java.util.TreeSet<>()).add(rs.getString(4).trim()); }, branch);
        k = new Kept(SlReconciliation.groups(links, typeNames, classNames), List.copyOf(links), Map.copyOf(names), Map.copyOf(principal), System.currentTimeMillis());
        kept.put(branch, k);
        return k;
    }

    /** A group of control accounts and the members' account types that post to them, as SL reconciliation compares them. */
    public record Scope(String group, String title, List<String> accounts, List<int[]> types) {}

    /** The groups these accounts belong to (accounts that are not control accounts are left out), each once, in the order first met. */
    public List<Scope> scopes(int branch, java.util.Collection<String> accounts) {
        Kept k = load(branch);
        Map<String, Scope> out = new java.util.LinkedHashMap<>();
        for (String a : accounts) {
            String g = a == null ? null : k.groups().groupOf().get(a.trim());
            if (g == null || out.containsKey(g)) continue;
            List<String> acc = new java.util.ArrayList<>();
            List<int[]> types = new java.util.ArrayList<>();
            for (SlReconciliation.Link l : k.links()) {
                if (!g.equals(k.groups().groupOf().get(l.account()))) continue;
                if (!acc.contains(l.account())) acc.add(l.account());
                if (types.stream().noneMatch((t) -> t[0] == l.slc() && t[1] == l.slt())) types.add(new int[] {l.slc(), l.slt()});
            }
            out.put(g, new Scope(g, k.groups().titles().getOrDefault(g, g), List.copyOf(acc), List.copyOf(types)));
        }
        return List.copyOf(out.values());
    }

    /** An account's name in the chart, as kept for the control accounts (null for another account). */
    public String nameOf(int branch, String account) {
        return account == null ? null : load(branch).names().get(account.trim());
    }

    /** Whether an account is a control account of the branch. */
    public boolean isControl(int branch, String account) {
        return account != null && load(branch).groups().groupOf().containsKey(account.trim());
    }

    /** Why the posting engine may not write these lines ({@link ControlAccountRules#postingProblem}), or null when it may. */
    public String postingProblem(int branch, List<ControlAccountRules.Posting> lines) {
        Kept k = load(branch);
        return ControlAccountRules.postingProblem(lines, (a) -> k.groups().groupOf().containsKey(a), (key) -> k.principal().getOrDefault(key, java.util.Set.of()), k.names());
    }

    /** Why a journal with these lines may not be posted (it changes a control account's balance), or null when it may. */
    public String journalProblem(int branch, List<ControlAccountRules.Effect> lines) {
        Kept k = load(branch);
        List<ControlAccountRules.Effect> trimmed = lines.stream().map((e) -> new ControlAccountRules.Effect(e.account().trim(), e.amount())).toList();
        return ControlAccountRules.problem(ControlAccountRules.unbalanced(trimmed, k.groups().groupOf(), k.groups().titles(), k.names()));
    }
}

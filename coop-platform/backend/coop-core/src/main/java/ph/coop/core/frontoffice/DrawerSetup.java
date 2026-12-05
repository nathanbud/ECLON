package ph.coop.core.frontoffice;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Whether a person has a cash drawer: a teller or cashier number above 0, and the Teller or Cashier assignment or the Head cashier switch
 * (Settings > Users > General > Assignment). The same rule {@link HandoverController#eventsOf} uses to find a person's drawers. The number must also be
 * one of the cooperative's cash drawers: a code of the old status list (`cts_type`) kept for cash (class 11, such as 31 to 94), which every cash entry
 * carries; any other number is refused by the ledger.
 */
public final class DrawerSetup {

    private DrawerSetup() {}

    /** Whether the assignment (comma separated, as stored) or the head cashier switch gives a drawer. */
    public static boolean hasRole(boolean head, String assignment) {
        return !HandoverController.eventsOf(head, assignment).isEmpty();
    }

    /** Whether {@code number} is one of the cooperative's cash drawer numbers (a `cts_type` code kept for cash, not 99). */
    public static boolean isDrawer(JdbcTemplate jdbc, int number) {
        if (number <= 0 || number == 99) return false;
        List<String> active = jdbc.queryForList("SELECT CTS_TypeActive FROM cts_type WHERE CTS_TypeCode = ?", String.class, number);
        return !active.isEmpty() && forCash(active.get(0));
    }

    /** A drawer added in Settings > Front Office > Cash and teller drawers: its kind (52 cashier, 53 teller) and number. */
    public record Added(int event, int number) {
        public String label() { return "Drawer " + number + (event == 52 ? " (cashier)" : " (teller)"); }
    }

    /** The drawers added for a branch (the cash-on-hand ledger link of each drawer number), lowest number first. */
    public static List<Added> added(JdbcTemplate jdbc, int branch) {
        return jdbc.query("""
            SELECT DISTINCT GLControlSLE_CODE, GLControlCTS_NUM FROM glcontrol
            WHERE GLControlBR_CODE = ? AND GLControlSLC_CODE = 11 AND GLControlSLT_CODE = 1 AND GLControlSLE_CODE IN (52, 53) ORDER BY GLControlCTS_NUM, GLControlSLE_CODE
            """, (rs, i) -> new Added(rs.getInt(1), rs.getInt(2)), branch);
    }

    /** The added drawers of a branch that no one holds, plus the one {@code username} holds (so their own stays choosable). */
    public static List<Added> free(JdbcTemplate jdbc, int branch, String username) {
        java.util.Set<Integer> held = new java.util.HashSet<>(jdbc.queryForList(
            "SELECT AccessTellerNumber FROM access WHERE AccessBR_CODE = ? AND AccessTellerNumber > 0 AND (CAST(? AS CHAR) IS NULL OR AccessUserName <> ?) ORDER BY 1",
            Integer.class, branch, username, username));
        return added(jdbc, branch).stream().filter((d) -> !held.contains(d.number())).toList();
    }

    /** Where drawers are added, said in refusals. */
    public static final String WHERE = "Settings > Front Office > Cash and teller drawers";

    /** The cooperative's cash drawer numbers, lowest first. */
    public static List<Integer> drawerNumbers(JdbcTemplate jdbc) {
        return jdbc.query("SELECT CTS_TypeCode, CTS_TypeActive FROM cts_type ORDER BY CTS_TypeCode", (rs, i) -> forCash(rs.getString(2)) ? rs.getInt(1) : null)
            .stream().filter((n) -> n != null && n != 99).toList();
    }

    /** The "active" text of a `cts_type` row lists the classes it applies to (such as 11xx,1101): cash is class 11. */
    static boolean forCash(String active) {
        if (active == null) return false;
        for (String part : active.split(",")) if (part.trim().startsWith("11")) return true;
        return false;
    }

    /** As {@link #problem(int, boolean, boolean, String)}, reading whether the number is a drawer. */
    public static String problem(JdbcTemplate jdbc, int number, boolean head, String assignment) {
        return problem(number, number <= 0 || isDrawer(jdbc, number), head, assignment);
    }

    /** As below, for a number known to be a drawer (or none). */
    public static String problem(int number, boolean head, String assignment) {
        return problem(number, true, head, assignment);
    }

    /**
     * Why this person has no cash drawer, in words that say which setting is missing and where to change it, or null when they have one.
     * {@code known} says whether the number is one of the cooperative's cash drawers.
     */
    public static String problem(int number, boolean known, boolean head, String assignment) {
        if (number > 0 && !known) {
            return "Your account has no cash drawer: its teller number, " + number + ", is not one of this cooperative's cash drawers. Nothing was posted."
                + " Request a drawer here, or ask an administrator to give you one of the drawers in Settings > Users (they are added in " + WHERE + ").";
        }
        boolean noNumber = number <= 0;
        boolean noRole = !hasRole(head, assignment);
        if (!noNumber && !noRole) return null;
        String now = assignment == null || assignment.isBlank() ? "none" : assignment;
        String what = noNumber && noRole ? "it has no teller or cashier number, and its current assignment (" + now + ") is not Teller or Cashier"
            : noNumber ? "it has no teller or cashier number"
            : "its current assignment (" + now + ") is not Teller or Cashier, and it is not a head cashier";
        return "Your account has no cash drawer: " + what + ". Nothing was posted. Ask an administrator to set this in Settings > Users > your account > General > Assignment.";
    }
}

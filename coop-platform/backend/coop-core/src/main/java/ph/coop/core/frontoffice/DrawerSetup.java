package ph.coop.core.frontoffice;

/**
 * Whether a person has a cash drawer: a teller or cashier number above 0, and the Teller or Cashier assignment or the Head cashier switch
 * (Settings > Users > General > Assignment). The same rule {@link HandoverController#eventsOf} uses to find a person's drawers.
 */
public final class DrawerSetup {

    private DrawerSetup() {}

    /** Whether the assignment (comma separated, as stored) or the head cashier switch gives a drawer. */
    public static boolean hasRole(boolean head, String assignment) {
        return !HandoverController.eventsOf(head, assignment).isEmpty();
    }

    /** Why this person has no cash drawer, in words that say which setting is missing and where to change it, or null when they have one. */
    public static String problem(int number, boolean head, String assignment) {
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

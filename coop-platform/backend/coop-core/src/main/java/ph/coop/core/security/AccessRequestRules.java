package ph.coop.core.security;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** The rules of an access request, without the database: what may be asked, who may decide it, and what approving changes. */
final class AccessRequestRules {

    private AccessRequestRules() {}

    static final String TRANSACTION = "TRANSACTION";
    static final String DRAWER = "DRAWER";
    /** A department on the person's account (every entry carries it); the administrator chooses which. */
    static final String DEPARTMENT = "DEPARTMENT";
    /** Front office access switched on for the person. */
    static final String FRONT_OFFICE = "FRONT_OFFICE";
    /** One of the roles a refusal named (roles); the administrator chooses which. */
    static final String ROLE = "ROLE";
    static final String PENDING = "PENDING";
    static final String APPROVED = "APPROVED";
    static final String REJECTED = "REJECTED";
    static final String CANCELLED = "CANCELLED";

    static final int MIN_REASON = 5;
    static final int MAX_TEXT = 500;

    /** Why the request cannot be sent as it is, or null. */
    static String requestProblem(String kind, Integer trCode, java.util.List<String> roles, String reason) {
        if (!TRANSACTION.equals(kind) && !DRAWER.equals(kind) && !DEPARTMENT.equals(kind) && !FRONT_OFFICE.equals(kind) && !ROLE.equals(kind))
            return "Only a transaction right, a cash drawer, a department, front office access or a role can be requested here. Nothing was sent. Use the Request access button where the app said what is missing.";
        if (ROLE.equals(kind) && (roles == null || roles.isEmpty() || !UserAccountController.GRANTABLE_ROLES.containsAll(roles)))
            return "Say which role you need, as the refusal named it. Nothing was sent. Use the Request access button on the refusal.";
        if (TRANSACTION.equals(kind) && (trCode == null || trCode <= 0)) return "Say which transaction type you need. Nothing was sent. Use the Request button beside the missing right.";
        String r = reason == null ? "" : reason.trim();
        if (r.length() < MIN_REASON) return "Write why you need it (at least " + MIN_REASON + " letters), so the administrator can decide. Nothing was sent yet.";
        if (r.length() > MAX_TEXT) return "Keep the reason under " + MAX_TEXT + " letters. Nothing was sent yet. Shorten it and send again.";
        return null;
    }

    /**
     * Why this person may not decide the request, or null. Nobody decides their own request; an administrator's account is changed only by a super
     * administrator (the same rule as editing users, {@link UserEditRules#problem}).
     */
    static String deciderProblem(String decider, String deciderLevel, String requester, String requesterLevel) {
        if (decider.equalsIgnoreCase(requester)) return "You cannot decide your own request. Nothing was changed. Another administrator must approve or reject it.";
        String p = UserEditRules.problem(decider, deciderLevel, requester, requesterLevel, false);
        return p == null ? null : p + " Nothing was changed.";
    }

    /** Why a rejection cannot be saved, or null: it says why, so the requester knows what to do. */
    static String rejectProblem(String note) {
        String n = note == null ? "" : note.trim();
        if (n.length() < 3) return "Write why it is rejected, so the person knows what to do. Nothing was changed yet.";
        if (n.length() > MAX_TEXT) return "Keep the note under " + MAX_TEXT + " letters. Nothing was changed yet. Shorten it and try again.";
        return null;
    }

    /** The current assignment with Teller added, unless it already gives a drawer (Teller or Cashier). Kept as stored: comma separated. */
    static String withTeller(String assignment) {
        List<String> parts = new ArrayList<>(Arrays.stream(assignment == null ? new String[0] : assignment.split(",")).map(String::trim).filter((x) -> !x.isEmpty()).toList());
        boolean has = parts.stream().anyMatch((x) -> x.toLowerCase().contains("teller") || x.toLowerCase().contains("cashier"));
        if (!has) parts.add("Teller");
        return String.join(",", parts);
    }

    /** Why this role cannot be given for the request, or null: it must be one of the roles asked for. */
    static String roleProblem(String role, java.util.List<String> asked) {
        if (role == null || !asked.contains(role)) return "Choose one of the roles asked for. Nothing was changed.";
        return null;
    }

    /** Why this department cannot be given, or null: it must be one of the cooperative's departments and not switched off. */
    static String departmentProblem(Integer department, Boolean switchedOff) {
        if (department == null || department <= 0) return "Choose the department to give. Nothing was changed.";
        if (switchedOff == null) return "Department " + department + " is not in this cooperative's list. Nothing was changed. Choose another one.";
        if (switchedOff) return "Department " + department + " is switched off. Nothing was changed. Choose another one, or switch it on in Settings > Organization > Departments.";
        return null;
    }

    /** Why this teller number cannot be given, or null: it must be a drawer added for the branch and not held by another person of the branch. */
    static String numberProblem(Integer number, boolean isDrawer, boolean takenByOther) {
        if (number == null || number <= 0) return "Give the person a teller number above 0. Nothing was changed. The next free number is suggested.";
        if (!isDrawer) return "Teller number " + number + " is not a cash drawer of this branch. Nothing was changed. Choose a free drawer, or add one first in " + ph.coop.core.frontoffice.DrawerSetup.WHERE + ".";
        if (takenByOther) return "Teller number " + number + " is already another person's. Nothing was changed. Choose a free number.";
        return null;
    }
}

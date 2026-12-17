package ph.coop.core.web;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * A refusal because the person lacks one right they can request (New on a transaction type, or a cash drawer). It answers 403 with the words and
 * a {@code need} the screen uses to offer Request access on the refusal itself ({@link ServerErrors#accessNeeded}).
 */
public class AccessNeeded extends ResponseStatusException {

    /** kind TRANSACTION (with trCode), DRAWER, DEPARTMENT, FRONT_OFFICE or ROLE (with roles: any one of them allows it); what is the right in words. */
    public record Need(String kind, Integer trCode, String what, List<String> roles) {
        public Need(String kind, Integer trCode, String what) {
            this(kind, trCode, what, null);
        }
    }

    private final Need need;

    public AccessNeeded(String message, Need need) {
        super(HttpStatus.FORBIDDEN, message);
        this.need = need;
    }

    public Need need() {
        return need;
    }

    public static AccessNeeded transaction(String message, int trCode, String typeName) {
        return new AccessNeeded(message, new Need("TRANSACTION", trCode, "New on " + typeName + " (transaction type " + trCode + ")"));
    }

    public static AccessNeeded department(String message) {
        return new AccessNeeded(message, new Need("DEPARTMENT", null, "a department on your account"));
    }

    public static AccessNeeded frontOffice(String message) {
        return new AccessNeeded(message, new Need("FRONT_OFFICE", null, "front office access"));
    }

    public static AccessNeeded drawer(String message) {
        return new AccessNeeded(message, new Need("DRAWER", null, "a cash drawer (the Teller assignment and a teller number)"));
    }

    /**
     * A refusal by a role check ({@code @PreAuthorize("hasAnyRole('ACCOUNTANT','ADMIN')")}): the roles in it an administrator can give, or null when
     * none can be given (an administrators-only action), which keeps the usual refusal.
     */
    public static AccessNeeded role(String expression, Set<String> grantable) {
        List<String> roles = new ArrayList<>();
        Matcher m = Pattern.compile("'([A-Z_]+)'").matcher(expression == null ? "" : expression);
        while (m.find()) if (grantable.contains(m.group(1)) && !roles.contains(m.group(1))) roles.add(m.group(1));
        if (roles.isEmpty()) return null;
        String names = roleWords(roles);
        return new AccessNeeded("This needs the " + names + " role, which your account does not have, so nothing was done. Request it here, or ask an administrator.",
            new Need("ROLE", null, "the " + names + " role", roles));
    }

    /** "Accountant", "Accountant or Bookkeeper", "Accountant, Auditor or Bookkeeper". */
    public static String roleWords(List<String> roles) {
        List<String> w = roles.stream().map(AccessNeeded::roleWord).toList();
        return w.size() == 1 ? w.get(0) : String.join(", ", w.subList(0, w.size() - 1)) + " or " + w.get(w.size() - 1);
    }

    /** As Settings > Users > Roles names it (userRoles.ts): ACCOUNTANT is Accountant, POS_CASHIER is Point of sale cashier. */
    public static String roleWord(String role) {
        String w = role.replace("POS_", "POINT_OF_SALE_").replace('_', ' ').toLowerCase();
        return w.startsWith("cic") ? "CIC" + w.substring(3) : Character.toUpperCase(w.charAt(0)) + w.substring(1);
    }
}

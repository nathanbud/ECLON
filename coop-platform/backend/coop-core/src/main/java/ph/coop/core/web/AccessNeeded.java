package ph.coop.core.web;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * A refusal because the person lacks one right they can request (New on a transaction type, or a cash drawer). It answers 403 with the words and
 * a {@code need} the screen uses to offer Request access on the refusal itself ({@link ServerErrors#accessNeeded}).
 */
public class AccessNeeded extends ResponseStatusException {

    /** kind TRANSACTION (with trCode) or DRAWER; what is the right in words, as the request will name it. */
    public record Need(String kind, Integer trCode, String what) {}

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
}

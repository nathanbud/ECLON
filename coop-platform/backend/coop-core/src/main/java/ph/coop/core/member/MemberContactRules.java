package ph.coop.core.member;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * What a request for a member's additional contact must satisfy, apart from the database: a kind (mobile, telephone, email), a value that looks like one,
 * and an optional short label. Values are kept in one form so the same number typed two ways is caught as the same: a mobile as 09XXXXXXXXX, an email in
 * lower case. Pure, so it is tested without a database.
 */
final class MemberContactRules {

    static final Set<String> ACTIONS = Set.of("ADD", "REMOVE");
    /** The kinds, in the order they are offered, with the words the screens use. */
    static final Map<String, String> KINDS = new LinkedHashMap<>();
    static {
        KINDS.put("MOBILE", "Mobile");
        KINDS.put("PHONE", "Telephone");
        KINDS.put("EMAIL", "Email");
    }
    /** At most this many additional contacts per member, besides the profile's own mobile, telephone and email. */
    static final int MAX_PER_MEMBER = 10;
    static final int LABEL_MAX = 40;
    static final int VALUE_MAX = 100;

    private MemberContactRules() {}

    /** The value as it is kept, or null when it does not look like this kind of contact. */
    static String normalize(String kind, String value) {
        if (kind == null || value == null) return null;
        String v = value.trim();
        switch (kind) {
            case "MOBILE": {
                String d = v.replaceAll("[\\s\\-().]", "");
                if (d.matches("\\+639\\d{9}")) return "0" + d.substring(3);
                if (d.matches("639\\d{9}")) return "0" + d.substring(2);
                if (d.matches("9\\d{9}")) return "0" + d;
                return d.matches("09\\d{9}") ? d : null;
            }
            case "PHONE": {
                if (!v.matches("[0-9+()\\-\\s]+")) return null;
                int digits = v.replaceAll("\\D", "").length();
                return digits >= 7 && digits <= 15 ? v.replaceAll("\\s+", " ") : null;
            }
            case "EMAIL": {
                String e = v.toLowerCase();
                return e.length() <= VALUE_MAX && e.matches("[a-z0-9._%+\\-]+@[a-z0-9\\-]+(\\.[a-z0-9\\-]+)*\\.[a-z]{2,}") ? e : null;
            }
            default:
                return null;
        }
    }

    /** The label as it is kept: trimmed, single spaces, null when blank. */
    static String label(String s) {
        if (s == null) return null;
        String t = s.trim().replaceAll("\\s+", " ");
        return t.isEmpty() ? null : t;
    }

    /** Problems with a request to add or remove a contact; empty when it is fine. {@code activeCount} is how many the member has now. */
    static List<String> problems(String action, String kind, String value, String label, String note, int activeCount) {
        List<String> out = new ArrayList<>();
        if (action == null || !ACTIONS.contains(action)) {
            out.add("Say whether to add or remove a contact (ADD or REMOVE); nothing was sent for approval.");
            return out;
        }
        if (action.equals("REMOVE")) {
            if (note == null || note.trim().length() < 3) out.add("Give the reason for removing this contact (at least 3 characters), so the Membership Officer can decide; nothing was sent.");
            return out;
        }
        if (kind == null || !KINDS.containsKey(kind)) {
            out.add("Choose what kind of contact it is: Mobile, Telephone or Email. Nothing was sent for approval.");
            return out;
        }
        if (value == null || value.isBlank()) out.add("Type the " + what(kind) + " to add; nothing was sent for approval.");
        else if (value.trim().length() > VALUE_MAX || normalize(kind, value) == null) out.add(switch (kind) {
            case "MOBILE" -> "The mobile number must be a Philippine mobile number, such as 0917 123 4567 or +63 917 123 4567. Correct it and send again; nothing was sent.";
            case "PHONE" -> "The telephone number can have only digits, spaces, hyphens, brackets and +, with 7 to 15 digits, such as (02) 8123 4567. Correct it and send again; nothing was sent.";
            default -> "The email address does not look right; it should be like name@example.com. Correct it and send again; nothing was sent.";
        });
        String l = label(label);
        if (l != null && l.length() > LABEL_MAX) out.add("The label can be at most " + LABEL_MAX + " characters, such as Office or Mother. Shorten it and send again; nothing was sent.");
        if (activeCount >= MAX_PER_MEMBER) out.add("This member already has " + MAX_PER_MEMBER + " additional contacts, the most kept. Remove one that is no longer used first, then add this one; nothing was sent.");
        return out;
    }

    /** The kind in the screen's words, lower case for the middle of a sentence. */
    static String what(String kind) {
        return switch (kind) {
            case "MOBILE" -> "mobile number";
            case "PHONE" -> "telephone number";
            default -> "email address";
        };
    }

    /** How the contact reads in a summary or an audit row: "Mobile 09171234567 (Office)". */
    static String describe(String kind, String value, String label) {
        return KINDS.getOrDefault(kind, kind) + " " + value + (label == null ? "" : " (" + label + ")");
    }
}

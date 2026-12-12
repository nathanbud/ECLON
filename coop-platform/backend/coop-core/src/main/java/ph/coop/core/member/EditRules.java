package ph.coop.core.member;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Map;

/** Checks and normalises one edited value before it is written. Pure logic, no database access. */
final class EditRules {

    private EditRules() {}

    static final int MIN_YEAR = 1900;
    static final int MAX_YEAR = 2100;

    /**
     * Returns the value in the form to store (or null to clear the field), or throws
     * {@link IllegalArgumentException} with a message fit to show the user.
     *
     * @param kind      text, date, money or year
     * @param lookup    the allowed codes when the field is coded, otherwise null
     * @param maxLength the column's character limit when known, otherwise null
     */
    static String normalize(String label, String kind, Map<Integer, String> lookup, Integer maxLength, String raw) {
        String v = raw == null ? "" : raw.trim();
        if (v.isEmpty()) return null;

        if (lookup != null) {
            try {
                int code = Integer.parseInt(v);
                if (!lookup.containsKey(code)) throw new IllegalArgumentException(label + " is not one of the allowed choices.");
                return Integer.toString(code);
            } catch (NumberFormatException e) {
                throw new IllegalArgumentException(label + " is not one of the allowed choices.");
            }
        }

        switch (kind) {
            case "date" -> {
                try {
                    return LocalDate.parse(v.length() > 10 ? v.substring(0, 10) : v).toString();
                } catch (DateTimeParseException e) {
                    throw new IllegalArgumentException(label + " must be a date.");
                }
            }
            case "year" -> {
                try {
                    int year = Integer.parseInt(v);
                    if (year < MIN_YEAR || year > MAX_YEAR) throw new IllegalArgumentException(label + " must be a year between " + MIN_YEAR + " and " + MAX_YEAR + ".");
                    return Integer.toString(year);
                } catch (NumberFormatException e) {
                    throw new IllegalArgumentException(label + " must be a year.");
                }
            }
            case "money" -> {
                try {
                    BigDecimal amount = new BigDecimal(v.replace(",", ""));
                    if (amount.scale() > 2) throw new IllegalArgumentException(label + " can have at most two decimal places.");
                    if (amount.abs().compareTo(new BigDecimal("9999999999999")) > 0) throw new IllegalArgumentException(label + " is too large.");
                    return amount.toPlainString();
                } catch (NumberFormatException e) {
                    throw new IllegalArgumentException(label + " must be a number.");
                }
            }
            default -> {
                if (maxLength != null && v.length() > maxLength) {
                    throw new IllegalArgumentException(label + " is too long (at most " + maxLength + " characters).");
                }
                return v;
            }
        }
    }

    /** The TIN as it is kept: 9 digits written XXX-XXX-XXX, or with the 3-digit branch code, XXX-XXX-XXX-XXX. */
    static final String TIN_COLUMN = "TINNum";

    /** {@link #normalize}, then what a particular column needs on top (the TIN's form). Profile edits, registrations and imports all go through this. */
    static String check(String column, String label, String kind, Map<Integer, String> lookup, Integer maxLength, String raw) {
        // The fixed-form numbers are checked for their form first, so a wrong one gets the form to follow rather than "too long".
        boolean blank = raw == null || raw.isBlank();
        if (!blank && TIN_COLUMN.equals(column)) return normalize(label, kind, lookup, maxLength, tin(raw));
        if (!blank && PHILSYS_COLUMN.equals(column)) return normalize(label, kind, lookup, maxLength, philsys(raw));
        if (!blank && SPOUSE_EMAIL_COLUMN.equals(column)) return normalize(label, kind, lookup, maxLength, email(label, raw));
        return normalize(label, kind, lookup, maxLength, raw);
    }

    /** The spouse's email address, kept in lower case. */
    static final String SPOUSE_EMAIL_COLUMN = "SpEmailAddress";

    /** An email address in lower case, or refused with how it should look. */
    static String email(String label, String raw) {
        String e = MemberContactRules.normalize("EMAIL", raw);
        if (e == null)
            throw new IllegalArgumentException("The " + label.toLowerCase() + " \"" + raw.trim() + "\" does not look like an email address; it should be like name@example.com. Correct it and save again; nothing was saved.");
        return e;
    }

    /** The PhilSys Card Number printed on the PhilID (not the confidential 12-digit PSN): 16 digits kept as XXXX-XXXX-XXXX-XXXX. */
    static final String PHILSYS_COLUMN = "PhilSysNum";

    static String philsys(String raw) {
        String d = raw.replaceAll("[\\s\\-]", "");
        if (!d.matches("\\d{16}"))
            throw new IllegalArgumentException("The PhilSys number must be the 16-digit PhilSys Card Number on the PhilID, written XXXX-XXXX-XXXX-XXXX (such as 1234-5678-9012-3456); \"" + raw.trim() + "\" is not. Correct it and save again; nothing was saved.");
        return d.substring(0, 4) + "-" + d.substring(4, 8) + "-" + d.substring(8, 12) + "-" + d.substring(12);
    }

    /** A TIN from 9 digits (XXX-XXX-XXX) or 12 with the branch code (XXX-XXX-XXX-XXX), typed with or without hyphens or spaces; anything else is refused with how to write it. */
    static String tin(String raw) {
        String d = raw.replaceAll("[\\s\\-]", "");
        if (!d.matches("\\d{9}|\\d{12}"))
            throw new IllegalArgumentException("The TIN must be 9 digits written XXX-XXX-XXX (such as 123-456-789), or 12 with the 3-digit branch code, XXX-XXX-XXX-XXX (such as 123-456-789-000); \"" + raw.trim() + "\" is neither. Correct it and save again; nothing was saved.");
        String t = d.substring(0, 3) + "-" + d.substring(3, 6) + "-" + d.substring(6, 9);
        return d.length() == 12 ? t + "-" + d.substring(9) : t;
    }

    /** Whether the stored value and the new value are the same, so an unchanged field is not rewritten or audited. */
    static boolean same(String kind, boolean coded, String stored, String updated) {
        String a = stored == null || stored.isBlank() ? null : stored.trim();
        String b = updated;
        if (a == null || b == null) return a == null && b == null;
        try {
            if (coded || kind.equals("year")) return Integer.parseInt(a) == Integer.parseInt(b);
            if (kind.equals("money")) return new BigDecimal(a).compareTo(new BigDecimal(b)) == 0;
        } catch (NumberFormatException e) {
            return a.equals(b);
        }
        if (kind.equals("date")) return a.substring(0, Math.min(10, a.length())).equals(b);
        return a.equals(b);
    }

    /** Legacy datetimes come back as "2023-09-12 00:00:00.0"; clients send "2023-09-12T00:00:00". Make them comparable. */
    static String stamp(String s) {
        if (s == null || s.isBlank()) return null;
        String v = s.trim().replace('T', ' ');
        int dot = v.indexOf('.');
        return dot > 0 ? v.substring(0, dot) : v;
    }
}

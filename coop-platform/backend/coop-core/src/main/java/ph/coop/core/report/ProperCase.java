package ph.coop.core.report;

import java.util.Locale;
import java.util.Set;

/**
 * Names and addresses as people write them, for reports: "DELA CRUZ, JUAN B." becomes "Dela Cruz, Juan B.". Only words typed all in capitals or all in small letters
 * change; a word typed in mixed case ("McArthur", "Maal-lad") is kept. In addresses and other text, codes stay as typed: a word with a digit or # ("KB-077", "#53"),
 * one with no vowel and no dot ("BLDG", "BLK"; "BRGY." becomes "Brgy.") and a two-letter one that is not a common short word ("OE"). In names, roman numerals stay in capitals ("III").
 */
public final class ProperCase {

    private ProperCase() {}

    /** Two-letter words that are words, not codes, so they are capitalised like the rest ("LA TRINIDAD" becomes "La Trinidad"). */
    private static final Set<String> SHORT_WORDS = Set.of("DE", "LA", "EL", "LE", "DI", "DU", "NG", "SA", "NI", "SI", "OF", "AT", "AN", "IN", "ON", "TO", "MA", "NO");
    private static final Set<String> ROMAN = Set.of("II", "III", "IV", "VI", "VII", "VIII", "IX", "XI", "XII");

    /** A person's name, or a part of it. */
    public static String name(String s) {
        return each(s, true);
    }

    /** An address, or any other text of a report (a status, a department), with its codes kept. */
    public static String address(String s) {
        return each(s, false);
    }

    private static String each(String s, boolean name) {
        if (s == null || s.isBlank()) return s == null ? null : s.trim();
        StringBuilder out = new StringBuilder();
        int i = 0, n = s.length();
        while (i < n) {
            int j = i;
            if (Character.isWhitespace(s.charAt(i))) {
                while (j < n && Character.isWhitespace(s.charAt(j))) j++;
                out.append(' ');
            } else {
                while (j < n && !Character.isWhitespace(s.charAt(j))) j++;
                out.append(word(s.substring(i, j), name));
            }
            i = j;
        }
        return out.toString().trim();
    }

    private static String word(String w, boolean name) {
        String letters = w.replaceAll("[^\\p{L}]", "");
        if (letters.isEmpty()) return w;
        boolean upper = letters.equals(letters.toUpperCase(Locale.ROOT)), lower = letters.equals(letters.toLowerCase(Locale.ROOT));
        if (!upper && !lower) return w; // typed in mixed case on purpose
        String key = letters.toUpperCase(Locale.ROOT);
        if (name) {
            if (ROMAN.contains(key)) return w.toUpperCase(Locale.ROOT);
        } else if (upper) {
            // an abbreviation with its dot ("BRGY.", "ST.") is a word ("Brgy.", "St."); without one ("BLDG", "BLK") it is kept as a code
            boolean code = w.matches(".*[0-9#].*") || (!key.matches(".*[AEIOUY].*") && !w.endsWith(".")) || (letters.length() == 2 && !SHORT_WORDS.contains(key));
            if (code) return w;
        }
        // capitals at the start and after anything that is not a letter (a hyphen, an apostrophe, a dot): "SANTOS-REYES" -> "Santos-Reyes", "O'NEIL" -> "O'Neil"
        StringBuilder b = new StringBuilder(w.length());
        boolean start = true;
        for (char c : w.toCharArray()) {
            if (Character.isLetter(c)) {
                b.append(start ? Character.toUpperCase(c) : Character.toLowerCase(c));
                start = false;
            } else {
                b.append(c);
                start = true;
            }
        }
        return b.toString();
    }
}

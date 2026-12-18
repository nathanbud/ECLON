package ph.coop.core.config;

import java.math.BigDecimal;
import ph.coop.core.config.Policies.Def;
import ph.coop.core.config.Policies.Kind;

/** Whether a typed value fits a policy (kind and range), and its stored form. No database: the account itself is checked by {@link PolicyController}. */
final class PolicyRules {

    private PolicyRules() {}

    static final int MIN_REASON = 5;

    /** The stored form of a typed value: trimmed, numbers without trailing zeros past their kind's places, switches as true/false. */
    static String clean(Def d, String typed) {
        String v = typed == null ? "" : typed.trim();
        return switch (d.kind()) {
            case MONEY -> !v.matches("-?[0-9]+(\\.[0-9]{0,2})?") ? v : new BigDecimal(v).setScale(2).toPlainString();
            case TD_TYPES, LOAN_TYPES -> String.join(",", codes(v).stream().map(String::valueOf).toList());
            case TEXT -> Policies.CIC_PROVIDER_CODE.equals(d.key()) ? v.toUpperCase() : v;
            case SWITCH -> v.equalsIgnoreCase("true") || v.equalsIgnoreCase("on") ? "true" : v.equalsIgnoreCase("false") || v.equalsIgnoreCase("off") ? "false" : v;
            default -> v;
        };
    }

    /** The type codes in a typed list ("2, 4" or "2;4"), each once, in order. */
    static java.util.List<Integer> codes(String v) {
        java.util.LinkedHashSet<Integer> out = new java.util.LinkedHashSet<>();
        if (v != null) for (String p : v.split("[,;\\s]+")) if (p.matches("[0-9]{1,5}")) out.add(Integer.valueOf(p));
        return java.util.List.copyOf(out);
    }

    /** Why a value does not fit the policy, or null when it does. */
    static String problem(Def d, String v) {
        if (v == null || v.isBlank()) return Policies.isChoice(d) ? "Choose one." : "Enter a value.";
        switch (d.kind()) {
            case ACCOUNT:
                return v.matches("[0-9A-Za-z.-]{1,20}") ? null : "Choose an account of the chart.";
            case PAYABLE_TYPE:
            case SHARE_TYPE:
                return v.matches("[0-9]{1,5}") ? null : "Choose an account type.";
            case TD_TYPES:
                return v.matches("[0-9]{1,5}(,[0-9]{1,5})*") ? null : "Choose at least one time deposit type.";
            case LOAN_TYPES:
                return v.matches("[0-9]{1,5}(,[0-9]{1,5})*") ? null : "Choose at least one loan type.";
            case SWITCH:
                return v.equals("true") || v.equals("false") ? null : "Choose on or off.";
            case TEXT:
                if (Policies.CIC_PROVIDER_CODE.equals(d.key())) return v.matches("[A-Z0-9]{3,20}") ? null : "Use the code exactly as the CIC gave it: 3 to 20 capital letters and digits.";
                return v.length() <= 80 ? null : "Use at most 80 characters.";
            default:
                break;
        }
        BigDecimal n;
        try {
            n = new BigDecimal(v);
        } catch (NumberFormatException e) {
            return "Enter a number.";
        }
        if (d.kind() == Kind.NUMBER && n.stripTrailingZeros().scale() > 0) return "Enter a whole number.";
        if (d.kind() == Kind.MONEY && n.stripTrailingZeros().scale() > 2) return "Use at most 2 decimal places.";
        if (d.kind() == Kind.PERCENT && n.stripTrailingZeros().scale() > 4) return "Use at most 4 decimal places.";
        if (d.min() != null && n.compareTo(d.min()) < 0) return "Use at least " + d.min().toPlainString() + ".";
        if (d.max() != null && n.compareTo(d.max()) > 0) return "Use at most " + d.max().toPlainString() + ".";
        return null;
    }
}

package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** What members' receivable accounts (class 13, such as the canteen) and the sheets that charge them must satisfy apart from the database. */
final class ReceivableRules {

    private ReceivableRules() {}

    static final int CLASS = 13;
    /** The account status a receivable is opened with and posts its balance under (`cts_type`). */
    static final int CURRENT = 11;
    static final int CLOSED = 17;
    static final int MAX_LINES = 1000;
    static final BigDecimal MAX_AMOUNT = new BigDecimal("999999.99");

    /** One movement of an account, oldest first: a charge is positive, a payment negative. */
    record Movement(LocalDate date, BigDecimal amount) {}

    record Charge(Integer clientId, BigDecimal amount, String note) {}

    /** The day of the oldest charge not fully paid, when payments go to the oldest charges first; null when nothing is owed. */
    static LocalDate oldestUnpaid(List<Movement> movements) {
        BigDecimal paid = movements.stream().map(Movement::amount).filter((a) -> a.signum() < 0).reduce(BigDecimal.ZERO, BigDecimal::add).negate();
        for (Movement m : movements) {
            if (m.amount().signum() <= 0) continue;
            paid = paid.subtract(m.amount());
            if (paid.signum() < 0) return m.date();
        }
        return null;
    }

    /** What is wrong with a payment, or null when it can be taken. */
    static String paymentProblem(BigDecimal amount, BigDecimal owed, int accountStatus) {
        if (amount == null || amount.signum() <= 0) return "Enter an amount above zero. Nothing was posted.";
        if (tooPrecise(amount)) return "An amount can have at most 2 decimal places (centavos). Nothing was posted; round it and try again.";
        if (accountStatus == CLOSED) return "This account is closed, so it cannot take payments. Nothing was posted.";
        if (owed.signum() <= 0) return "The member owes nothing on this account, so nothing was posted. Reload the member to see the balance as it is now.";
        if (amount.compareTo(owed) > 0) return "The member owes " + money(owed) + " on this account, so a payment of " + money(amount) + " is too much. Nothing was posted; take at most what is owed.";
        return null;
    }

    /** What is wrong with a charge sheet as typed. Empty when it is fine. */
    static List<String> sheetProblems(List<Charge> lines, String description, LocalDate date, LocalDate today) {
        List<String> out = new ArrayList<>();
        String d = description == null ? "" : description.trim();
        if (d.length() < 3 || d.length() > 200) out.add("Say what the charges are for, in 3 to 200 characters, for example \"Canteen, 4 to 8 January\".");
        if (date == null) out.add("Give the date of the charges.");
        else if (date.isAfter(today)) out.add("The date of the charges cannot be in the future.");
        if (lines == null || lines.isEmpty()) {
            out.add("Add at least one member with an amount.");
            return out;
        }
        if (lines.size() > MAX_LINES) {
            out.add("A sheet can have at most " + MAX_LINES + " members. Split it over two sheets.");
            return out;
        }
        Set<Integer> seen = new HashSet<>();
        for (int i = 0; i < lines.size(); i++) {
            Charge c = lines.get(i);
            String at = "Line " + (i + 1) + ": ";
            if (c == null || c.clientId() == null || c.clientId() <= 0) {
                out.add(at + "choose the member.");
                continue;
            }
            if (!seen.add(c.clientId())) out.add(at + "member " + c.clientId() + " is already on an earlier line. Add the amounts into one line.");
            if (c.amount() == null || c.amount().signum() <= 0) out.add(at + "the amount must be above zero.");
            else if (tooPrecise(c.amount())) out.add(at + "an amount can have at most two decimals.");
            else if (c.amount().compareTo(MAX_AMOUNT) > 0) out.add(at + "the amount is too large.");
            if (c.note() != null && c.note().length() > 100) out.add(at + "the note can be at most 100 characters.");
        }
        return out;
    }

    static boolean tooPrecise(BigDecimal v) {
        return v.signum() != 0 && v.stripTrailingZeros().scale() > 2;
    }

    static String money(BigDecimal v) {
        return v.setScale(2, RoundingMode.HALF_UP).toPlainString();
    }
}

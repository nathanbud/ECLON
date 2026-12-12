package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The rules of a loan adjustment that need no database: which ledger lines each kind makes, and what may not be done. A loan's ledger is class 12 of sldtl:
 * principal is event 11 (release a debit, payments credits, outstanding = the plain sum, status as the line's number), interest paid event 23 and
 * penalty paid event 41 (credits, number 99). A debit on a part undoes a credit made to it; a credit pays it.
 */
final class LoanAdjustmentRules {

    private LoanAdjustmentRules() {}

    enum Kind {
        REALLOCATE("Correct a payment's split"), MOVE_PAYMENT("Move a payment to another loan"), RECLASSIFY("Reclassify the loan"), WRITE_OFF("Write off"),
        REVERSAL("Reversal");

        final String words;

        Kind(String words) { this.words = words; }
    }

    enum Part {
        PRINCIPAL(11, "principal"), INTEREST(23, "interest"), PENALTY(41, "penalty");

        final int event;
        final String words;

        Part(int event, String words) {
            this.event = event;
            this.words = words;
        }

        static Part of(String s) {
            if (s == null || s.isBlank()) return null;
            try {
                return valueOf(s.trim().toUpperCase());
            } catch (IllegalArgumentException e) {
                return null;
            }
        }
    }

    static final int CURRENT = 11, PAST_DUE = 12, LITIGATION = 13, RESTRUCTURED = 14, OTHER = 99;

    /**
     * Where End Day moves a loan by itself, or null to leave it: a current loan overdue longer than {@code pastDueDays} to past due (when
     * {@code autoPastDue}); a past-due loan with nothing overdue back to current (when {@code autoCurrent}). In litigation and restructured are never moved.
     */
    static Integer automaticStatus(int status, int daysPastDue, BigDecimal pastDuePrincipal, boolean autoPastDue, int pastDueDays, boolean autoCurrent) {
        if (status == CURRENT && autoPastDue && pastDueDays > 0 && daysPastDue > pastDueDays) return PAST_DUE;
        if (status == PAST_DUE && autoCurrent && daysPastDue <= 0 && (pastDuePrincipal == null || pastDuePrincipal.signum() <= 0)) return CURRENT;
        return null;
    }

    static String statusWords(int s) {
        return switch (s) {
            case CURRENT -> "current";
            case PAST_DUE -> "past due";
            case LITIGATION -> "in litigation";
            case RESTRUCTURED -> "restructured";
            default -> "status " + s;
        };
    }

    record Loan(int clientId, int typeCode, int refNo) {
        String key() { return clientId + "/" + typeCode + "/" + refNo; }
    }

    /** What the loan's ledger says now: its status, the amount released, the principal outstanding and the interest and penalty paid. */
    /** {@code dosri}: the borrower's DOSRI tag (director, officer, staff, related interest), or null. */
    record Facts(int status, BigDecimal released, BigDecimal outstanding, BigDecimal interestPaid, BigDecimal penaltyPaid, String dosri) {
        Facts(int status, BigDecimal released, BigDecimal outstanding, BigDecimal interestPaid, BigDecimal penaltyPaid) {
            this(status, released, outstanding, interestPaid, penaltyPaid, null);
        }
    }

    /** One line to post: on a loan's part (loan and part set) or on a ledger account only; + debit, - credit; the account is found later where null. */
    record Line(Loan loan, int event, int cts, String account, BigDecimal amount) {}

    record Request(Kind kind, Loan loan, Part from, Part to, Loan toLoan, Integer toStatus, BigDecimal amount, String authority, String reason) {}

    /** The lines a request makes, given the facts of its loans (by {@link Loan#key}); {@code allowance} is the write-off account. */
    static List<Line> lines(Request r, Map<String, Facts> facts, String allowance) {
        Facts f = facts.get(r.loan().key());
        List<Line> out = new ArrayList<>();
        switch (r.kind()) {
            case REALLOCATE -> {
                out.add(part(r.loan(), r.from(), f.status(), r.amount()));
                out.add(part(r.loan(), r.to(), f.status(), r.amount().negate()));
            }
            case MOVE_PAYMENT -> {
                out.add(part(r.loan(), r.from(), f.status(), r.amount()));
                out.add(part(r.toLoan(), r.to(), facts.get(r.toLoan().key()).status(), r.amount().negate()));
            }
            case RECLASSIFY -> {
                out.add(new Line(r.loan(), Part.PRINCIPAL.event, r.toStatus(), null, f.outstanding()));
                out.add(new Line(r.loan(), Part.PRINCIPAL.event, f.status(), null, f.outstanding().negate()));
            }
            case WRITE_OFF -> {
                out.add(new Line(null, 0, 0, allowance, r.amount()));
                out.add(new Line(r.loan(), Part.PRINCIPAL.event, f.status(), null, r.amount().negate()));
            }
            case REVERSAL -> throw new IllegalArgumentException("A reversal posts the swapped lines of the adjustment it reverses.");
        }
        return out;
    }

    private static Line part(Loan loan, Part p, int status, BigDecimal amount) {
        return new Line(loan, p.event, p == Part.PRINCIPAL ? status : OTHER, null, amount);
    }

    /** What is wrong with the request itself, before the loans are read. */
    static List<String> requestProblems(Request r) {
        List<String> out = new ArrayList<>();
        if (r.kind() == null) {
            out.add("Choose what the adjustment does.");
            return out;
        }
        if (r.loan() == null) out.add("Choose the member's loan.");
        if (r.reason() == null || r.reason().trim().length() < 10) out.add("Say why the loan is adjusted (at least 10 characters), for example the receipt that was split wrongly.");
        if (r.kind() != Kind.RECLASSIFY && r.kind() != Kind.REVERSAL) {
            if (r.amount() == null || r.amount().signum() <= 0) out.add("Enter the amount.");
            else if (r.amount().stripTrailingZeros().scale() > 2) out.add("An amount can have at most 2 decimal places (centavos).");
        }
        switch (r.kind()) {
            case REALLOCATE -> {
                if (r.from() == null || r.to() == null) out.add("Choose the part the amount was credited to and the part it belongs to.");
                else if (r.from() == r.to()) out.add("The amount must move to a different part of the loan.");
            }
            case MOVE_PAYMENT -> {
                if (r.from() == null || r.to() == null) out.add("Choose the part the amount was credited to and the part of the right loan it belongs to.");
                if (r.toLoan() == null) out.add("Choose the loan the payment belongs to.");
                else if (r.loan() != null && r.toLoan().equals(r.loan())) out.add("The payment must move to another loan; to change its split on this loan, correct the payment's split instead.");
            }
            case RECLASSIFY -> {
                if (r.toStatus() == null || r.toStatus() < CURRENT || r.toStatus() > RESTRUCTURED) out.add("Choose the status the loan moves to: current, past due, in litigation or restructured.");
            }
            case WRITE_OFF -> {
                if (r.authority() == null || r.authority().trim().length() < 3) out.add("Give the board resolution or other authority for the write-off.");
            }
            case REVERSAL -> { }
        }
        return out;
    }

    /** What is wrong once the loans are read: the status rules of the kind. */
    static List<String> loanProblems(Request r, Map<String, Facts> facts) {
        List<String> out = new ArrayList<>();
        Facts f = r.loan() == null ? null : facts.get(r.loan().key());
        if (r.loan() != null && f == null) out.add("That member has no such loan. Choose one of the member's loans.");
        if (r.kind() == Kind.MOVE_PAYMENT && r.toLoan() != null && facts.get(r.toLoan().key()) == null) out.add("The member of the right loan has no such loan. Choose one of that member's loans.");
        if (f == null) return out;
        if (r.kind() == Kind.RECLASSIFY && r.toStatus() != null) {
            if (r.toStatus() == f.status()) out.add("The loan is already " + statusWords(f.status()) + ".");
            if (f.outstanding().signum() <= 0) out.add("The loan has no principal outstanding, so there is nothing to reclassify.");
        }
        if (r.kind() == Kind.WRITE_OFF && f.status() != PAST_DUE && f.status() != LITIGATION)
            out.add("Only a past-due loan or one in litigation is written off; this one is " + statusWords(f.status()) + ". Reclassify it first if it is past due.");
        if (r.kind() == Kind.WRITE_OFF && f.dosri() != null && !f.dosri().isBlank())
            out.add("The borrower is tagged " + f.dosri() + " (DOSRI), and a DOSRI loan may never be written off (CDA MC 2024-07). Keep collecting it, or take it to litigation.");
        return out;
    }

    /**
     * What the lines would do to each loan that cannot be: principal below zero or above what was released, more interest or penalty undone than was paid.
     * Run on every kind, reversals included.
     */
    static List<String> effectProblems(List<Line> lines, Map<String, Facts> facts) {
        Map<String, BigDecimal[]> net = new LinkedHashMap<>(); // per loan: principal, interest, penalty (signed sums)
        for (Line l : lines) {
            if (l.loan() == null) continue;
            BigDecimal[] n = net.computeIfAbsent(l.loan().key(), (k) -> new BigDecimal[] {BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO});
            int i = l.event() == Part.PRINCIPAL.event ? 0 : l.event() == Part.INTEREST.event ? 1 : l.event() == Part.PENALTY.event ? 2 : -1;
            if (i >= 0) n[i] = n[i].add(l.amount());
        }
        List<String> out = new ArrayList<>();
        for (var e : net.entrySet()) {
            Facts f = facts.get(e.getKey());
            if (f == null) continue;
            String loan = "Loan " + e.getKey().replaceFirst("^\\d+/", "") + " of member " + e.getKey().split("/")[0];
            BigDecimal outstanding = f.outstanding().add(e.getValue()[0]);
            if (outstanding.signum() < 0) out.add(loan + " has " + f.outstanding().toPlainString() + " principal outstanding; the adjustment would take it below zero.");
            else if (f.released().signum() > 0 && outstanding.compareTo(f.released()) > 0)
                out.add(loan + " would owe more principal than was released (" + f.released().toPlainString() + "); less principal was paid than the adjustment undoes.");
            if (f.interestPaid().subtract(e.getValue()[1]).signum() < 0) out.add(loan + " had " + f.interestPaid().toPlainString() + " interest paid; the adjustment undoes more than that.");
            if (f.penaltyPaid().subtract(e.getValue()[2]).signum() < 0) out.add(loan + " had " + f.penaltyPaid().toPlainString() + " penalty paid; the adjustment undoes more than that.");
        }
        return out;
    }

    /** Debits equal credits. */
    static boolean balanced(List<Line> lines) {
        return lines.stream().map(Line::amount).reduce(BigDecimal.ZERO, BigDecimal::add).signum() == 0;
    }

    /** Three different people: the maker, the approver and the person who posts. */
    static String separation(String maker, String approver, String poster) {
        if (approver != null && approver.equalsIgnoreCase(maker)) return "The person who approves a loan adjustment cannot be the person who made it.";
        if (poster != null && poster.equalsIgnoreCase(maker)) return "The person who posts a loan adjustment cannot be the person who made it.";
        if (poster != null && approver != null && poster.equalsIgnoreCase(approver)) return "The person who posts a loan adjustment cannot be the person who approved it.";
        return null;
    }
}

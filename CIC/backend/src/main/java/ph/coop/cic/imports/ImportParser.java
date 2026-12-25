package ph.coop.cic.imports;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import ph.coop.cic.imports.Columns.Col;
import ph.coop.cic.imports.Sheets.Row_;
import ph.coop.cic.imports.Sheets.Table;

/**
 * Turns the two sheets into typed borrowers and loans and says, row by row, what cannot be taken. It checks the shape of the data only (columns, numbers, dates, codes, keys
 * and that every loan's borrower is there); whether the CIC will accept a record is checked later, record by record, when a batch is generated. Any error refuses the whole
 * file, so an import is always complete.
 */
public final class ImportParser {

    public record Borrower(int row, int branch, int memberNo, String lastName, String firstName, String middleName, String suffix, String gender, String civilStatus,
                           LocalDate birthDate, String tin, String sss, String gsis, String philhealth, String pagibig, String mobile, String street, String barangay, String city,
                           String province, String provStreet, String provBarangay, String provCity, String provProvince, String employer, String spouseFirstName,
                           String spouseLastName, String spouseMiddleName, int beneficiaries) {}

    public record Loan(int row, int branch, int memberNo, int loanType, String loanTypeName, long referenceNo, Integer cicContractType, BigDecimal amount, LocalDate releasedOn,
                       LocalDate maturesOn, int paymentMode, BigDecimal balance, Integer status, LocalDate lastPaymentOn, BigDecimal lastPaymentAmount, LocalDate paidOffOn,
                       Integer instalments, BigDecimal instalmentAmount, LocalDate firstDueOn, LocalDate nextDueOn, BigDecimal nextDueAmount, Integer unpaidInstalments,
                       Integer overdueInstalments, BigDecimal pastDuePrincipal, Integer daysPastDue, BigDecimal unpaidCharges) {
        boolean open() { return balance.signum() > 0; }
    }

    public record Result(List<Borrower> borrowers, List<Loan> loans, List<String> errors, int errorCount, List<String> warnings) {
        public boolean ok() { return errorCount == 0; }
    }

    static final int MAX_LISTED = 100;

    private final LocalDate cutOff;
    private final List<String> errors = new ArrayList<>();
    private int errorCount;
    private final List<String> warnings = new ArrayList<>();

    private ImportParser(LocalDate cutOff) {
        this.cutOff = cutOff;
    }

    public static Result parse(Table borrowers, Table loans, LocalDate cutOff) {
        ImportParser p = new ImportParser(cutOff);
        boolean shape = p.columns("Borrowers", borrowers, Columns.BORROWERS) & p.columns("Loans", loans, Columns.LOANS);
        if (!shape) return new Result(List.of(), List.of(), p.errors, p.errorCount, p.warnings);
        List<Borrower> b = new ArrayList<>();
        Set<List<Integer>> people = new HashSet<>();
        for (Row_ r : borrowers.rows()) {
            Borrower x = p.borrower(r);
            if (x == null) continue;
            if (!people.add(List.of(x.branch(), x.memberNo()))) p.error("Borrowers", r.number(), "member " + x.branch() + "/" + x.memberNo() + " is listed more than once");
            else b.add(x);
        }
        List<Loan> l = new ArrayList<>();
        Set<List<Long>> contracts = new HashSet<>();
        Set<List<Integer>> withLoans = new HashSet<>();
        int notSent = 0;
        for (Row_ r : loans.rows()) {
            Loan x = p.loan(r);
            if (x == null) continue;
            if (!contracts.add(List.of((long) x.branch(), (long) x.memberNo(), (long) x.loanType(), x.referenceNo()))) {
                p.error("Loans", r.number(), "loan " + x.loanType() + "-" + x.referenceNo() + " of member " + x.branch() + "/" + x.memberNo() + " is listed more than once");
                continue;
            }
            if (!people.contains(List.of(x.branch(), x.memberNo()))) p.error("Loans", r.number(), "member " + x.branch() + "/" + x.memberNo() + " is not in the Borrowers sheet");
            if (!x.open() && x.paidOffOn() == null) notSent++;
            withLoans.add(List.of(x.branch(), x.memberNo()));
            l.add(x);
        }
        if (notSent > 0) p.warnings.add(notSent + " loans have no balance and no paid-off date; they are kept but never sent.");
        long idle = people.stream().filter((k) -> !withLoans.contains(k)).count();
        if (idle > 0) p.warnings.add(idle + " borrowers have no loan in the file; they are kept but not sent.");
        return new Result(b, l, p.errors, p.errorCount, p.warnings);
    }

    // ---- shape --------------------------------------------------------------------------------------------------------

    private boolean columns(String sheet, Table t, List<Col> cols) {
        if (t == null || t.headers().isEmpty()) {
            error(sheet + ": the sheet is empty or has no header row. Use the template's headers.");
            return false;
        }
        List<String> missing = new ArrayList<>();
        for (Col c : cols) if (c.required() && !t.headers().contains(Columns.key(c.name()))) missing.add(c.name());
        if (!missing.isEmpty()) {
            error(sheet + ": the required column" + (missing.size() > 1 ? "s " : " ") + String.join(", ", missing) + (missing.size() > 1 ? " are" : " is") + " missing.");
            return false;
        }
        return true;
    }

    private void error(String message) {
        errorCount++;
        if (errors.size() < MAX_LISTED) errors.add(message);
    }

    private void error(String sheet, int row, String message) {
        error(sheet + " row " + row + ": " + message + ".");
    }

    // ---- a row --------------------------------------------------------------------------------------------------------

    /** Reads the cells of one row, noting each problem against the row; null when the row has an error. */
    private final class Cells {
        final String sheet;
        final Row_ r;
        boolean bad;

        Cells(String sheet, Row_ r) {
            this.sheet = sheet;
            this.r = r;
        }

        String text(String name) {
            String v = r.values().get(Columns.key(name));
            return v == null || v.isBlank() ? null : v.trim();
        }

        void fail(String message) {
            bad = true;
            error(sheet, r.number(), message);
        }

        Long whole(String name, boolean required, long max) {
            String v = text(name);
            if (v == null) {
                if (required) fail(name + " is empty");
                return null;
            }
            try {
                BigDecimal d = new BigDecimal(v.replace(",", ""));
                if (d.scale() > 0 && d.stripTrailingZeros().scale() > 0) throw new NumberFormatException();
                long n = d.longValueExact();
                if (n < 0 || n > max) { fail(name + " " + v + " is outside 0 to " + max); return null; }
                return n;
            } catch (NumberFormatException | ArithmeticException e) {
                fail(name + " '" + v + "' is not a whole number");
                return null;
            }
        }

        BigDecimal money(String name, boolean required) {
            String v = text(name);
            if (v == null) {
                if (required) fail(name + " is empty");
                return null;
            }
            try {
                BigDecimal d = new BigDecimal(v.replace(",", "").replace("₱", "").replace("PHP", "").trim()).setScale(2, RoundingMode.HALF_UP);
                if (d.signum() < 0) { fail(name + " " + v + " is negative"); return null; }
                return d;
            } catch (NumberFormatException e) {
                fail(name + " '" + v + "' is not an amount");
                return null;
            }
        }

        LocalDate date(String name, boolean required) {
            String v = text(name);
            if (v == null) {
                if (required) fail(name + " is empty");
                return null;
            }
            LocalDate d = ImportParser.date(v);
            if (d == null) fail(name + " '" + v + "' is not a date (write yyyy-mm-dd)");
            return d;
        }
    }

    private static final List<DateTimeFormatter> DATES = List.of(
        DateTimeFormatter.ofPattern("uuuu-M-d").withResolverStyle(ResolverStyle.STRICT),
        DateTimeFormatter.ofPattern("uuuu/M/d").withResolverStyle(ResolverStyle.STRICT),
        DateTimeFormatter.ofPattern("M/d/uuuu").withResolverStyle(ResolverStyle.STRICT));

    /** yyyy-mm-dd (also with slashes) or m/d/yyyy as Excel writes it here; a time after the date is ignored. */
    public static LocalDate date(String v) {
        String s = v.trim();
        int space = s.indexOf(' '), t = s.indexOf('T');
        int cut = space > 0 ? space : t > 0 ? t : -1;
        if (cut > 0) s = s.substring(0, cut);
        for (DateTimeFormatter f : DATES) {
            try {
                return LocalDate.parse(s, f);
            } catch (DateTimeParseException e) {
                // try the next form
            }
        }
        return null;
    }

    private static String word(String v) {
        return v == null ? "" : v.trim().toLowerCase(Locale.ROOT).replaceAll("[\\s_\\-.]+", " ");
    }

    /** 1 male, 2 female, as the mapping expects. */
    public static String gender(String v) {
        return switch (word(v)) {
            case "" -> "";
            case "m", "male", "1" -> "1";
            case "f", "female", "2" -> "2";
            default -> null;
        };
    }

    /** 1 married, 2 single, 3 widowed, 4 separated, 5 divorced, as the mapping expects. */
    public static String civil(String v) {
        return switch (word(v)) {
            case "" -> "";
            case "married" -> "1";
            case "single" -> "2";
            case "widow", "widowed", "widower" -> "3";
            case "separated", "legally separated" -> "4";
            case "divorced", "annulled" -> "5";
            default -> null;
        };
    }

    /** 1 daily ... 7 annual, 9 lump sum; the system's own digits are taken too. */
    public static Integer paymentMode(String v) {
        return switch (word(v)) {
            case "daily", "1" -> 1;
            case "weekly", "2" -> 2;
            case "semi monthly", "semimonthly", "fortnightly", "bi weekly", "biweekly", "3" -> 3;
            case "monthly", "4" -> 4;
            case "quarterly", "5" -> 5;
            case "semi annual", "semiannual", "semi annually", "6" -> 6;
            case "annual", "annually", "yearly", "7" -> 7;
            case "lump sum", "lumpsum", "lump", "one time", "9" -> 9;
            default -> null;
        };
    }

    /** null current, 13 written off, 14 in litigation; -1 when the word is not known. */
    public static Integer status(String v) {
        return switch (word(v)) {
            case "", "current", "active", "performing", "past due", "pd" -> null;
            case "written off", "write off", "writeoff", "wo" -> 13;
            case "litigation", "in litigation", "lt" -> 14;
            default -> -1;
        };
    }

    private Borrower borrower(Row_ r) {
        Cells c = new Cells("Borrowers", r);
        Long branch = c.whole("branch", true, 99), member = c.whole("member_no", true, 999_999_999L);
        if (member != null && member == 0) c.fail("member_no cannot be 0");
        String gender = gender(c.text("gender"));
        if (gender == null) c.fail("gender '" + c.text("gender") + "' must be M or F");
        String civil = civil(c.text("civil_status"));
        if (civil == null) c.fail("civil_status '" + c.text("civil_status") + "' must be Single, Married, Widowed, Separated or Divorced");
        LocalDate birth = c.date("birth_date", false);
        Long benef = c.whole("beneficiaries", false, 99);
        if (c.bad) return null;
        return new Borrower(r.number(), branch.intValue(), member.intValue(), c.text("last_name"), c.text("first_name"), c.text("middle_name"), c.text("suffix"),
            gender.isEmpty() ? null : gender, civil.isEmpty() ? null : civil, birth, c.text("tin"), c.text("sss"), c.text("gsis"), c.text("philhealth"), c.text("pagibig"),
            c.text("mobile"), c.text("street"), c.text("barangay"), c.text("city"), c.text("province"), c.text("prov_street"), c.text("prov_barangay"), c.text("prov_city"),
            c.text("prov_province"), c.text("employer"), c.text("spouse_first_name"), c.text("spouse_last_name"), c.text("spouse_middle_name"), benef == null ? 0 : benef.intValue());
    }

    private Loan loan(Row_ r) {
        Cells c = new Cells("Loans", r);
        Long branch = c.whole("branch", true, 99), member = c.whole("member_no", true, 999_999_999L), type = c.whole("loan_type", true, 99);
        Long ref = c.whole("reference_no", true, 9_999_999_999L), cic = c.whole("cic_contract_type", false, 99);
        BigDecimal amount = c.money("amount", true), balance = c.money("balance", true);
        LocalDate released = c.date("released_on", true), matures = c.date("matures_on", false), lastPay = c.date("last_payment_on", false), paidOff = c.date("paid_off_on", false);
        Integer mode = null;
        String m = c.text("payment_mode");
        if (m == null) c.fail("payment_mode is empty");
        else if ((mode = paymentMode(m)) == null) c.fail("payment_mode '" + m + "' must be Daily, Weekly, Semi-monthly, Monthly, Quarterly, Semi-annual, Annual or Lump sum");
        Integer status = status(c.text("status"));
        if (status != null && status == -1) c.fail("status '" + c.text("status") + "' must be empty, Current, Written off or Litigation");
        BigDecimal lastAmount = c.money("last_payment_amount", false), instalment = c.money("instalment_amount", false), nextAmount = c.money("next_due_amount", false);
        BigDecimal pastDue = c.money("past_due_principal", false), charges = c.money("unpaid_charges", false);
        LocalDate firstDue = c.date("first_due_on", false), nextDue = c.date("next_due_on", false);
        Long count = c.whole("instalments", false, 9999), unpaid = c.whole("unpaid_instalments", false, 9999), overdue = c.whole("overdue_instalments", false, 9999);
        Long days = c.whole("days_past_due", false, 99_999);
        if (c.bad) return null;
        if (released.isAfter(cutOff)) c.fail("released_on " + released + " is after the cut-off date " + cutOff + "; the file must be as at the cut-off");
        if (paidOff != null && balance.signum() > 0) c.fail("paid_off_on is given but the balance is " + balance.toPlainString() + "; a loan paid off has balance 0");
        if (paidOff != null && paidOff.isAfter(cutOff)) c.fail("paid_off_on " + paidOff + " is after the cut-off date " + cutOff);
        if (lastPay != null && lastPay.isAfter(cutOff)) c.fail("last_payment_on " + lastPay + " is after the cut-off date " + cutOff);
        if (c.bad) return null;
        return new Loan(r.number(), branch.intValue(), member.intValue(), type.intValue(), c.text("loan_type_name"), ref, cic == null ? null : cic.intValue(), amount, released,
            matures, mode, balance, status, lastPay, lastAmount, paidOff, count == null ? null : count.intValue(), instalment, firstDue, nextDue, nextAmount,
            unpaid == null ? null : unpaid.intValue(), overdue == null ? null : overdue.intValue(), pastDue, days == null ? null : days.intValue(), charges);
    }

    static Map<String, Object> summary(Result r) {
        return Map.of("errors", r.errors(), "errorCount", r.errorCount(), "warnings", r.warnings());
    }
}

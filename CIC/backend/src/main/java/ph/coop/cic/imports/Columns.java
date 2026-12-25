package ph.coop.cic.imports;

import java.util.List;

/**
 * The columns of the import file: a sheet (or CSV file) of borrowers and one of loans, as at the cut-off date. Headers are matched without regard to case, spaces,
 * hyphens or underscores ("Member No" is member_no). Columns not listed are ignored; a required column that is missing refuses the whole file. The template
 * (GET /api/imports/template) is made from this list, so the two never differ.
 */
public final class Columns {

    public enum Kind { TEXT, WHOLE, MONEY, DATE, CODE }

    public record Col(String name, Kind kind, boolean required, String help) {}

    private Columns() {}

    public static final List<Col> BORROWERS = List.of(
        new Col("branch", Kind.WHOLE, true, "Branch number, up to 2 digits (1 for the main office)"),
        new Col("member_no", Kind.WHOLE, true, "Member number, up to 9 digits; with the branch it is the CIC subject number"),
        new Col("last_name", Kind.TEXT, false, "Last name"),
        new Col("first_name", Kind.TEXT, false, "First name"),
        new Col("middle_name", Kind.TEXT, false, "Middle name (for a married member it is also sent as the mother's maiden name)"),
        new Col("suffix", Kind.TEXT, false, "Jr., Sr., III ..."),
        new Col("gender", Kind.CODE, false, "M or F (Male, Female)"),
        new Col("civil_status", Kind.CODE, false, "Single, Married, Widowed, Separated or Divorced"),
        new Col("birth_date", Kind.DATE, false, "Date of birth (yyyy-mm-dd, or an Excel date)"),
        new Col("tin", Kind.TEXT, false, "TIN"),
        new Col("sss", Kind.TEXT, false, "SSS number"),
        new Col("gsis", Kind.TEXT, false, "GSIS number"),
        new Col("philhealth", Kind.TEXT, false, "PhilHealth number"),
        new Col("pagibig", Kind.TEXT, false, "Pag-IBIG (HDMF) number"),
        new Col("mobile", Kind.TEXT, false, "Mobile number"),
        new Col("street", Kind.TEXT, false, "Residence: house, street"),
        new Col("barangay", Kind.TEXT, false, "Residence: barangay"),
        new Col("city", Kind.TEXT, false, "Residence: city or municipality"),
        new Col("province", Kind.TEXT, false, "Residence: province"),
        new Col("prov_street", Kind.TEXT, false, "Provincial address: house, street"),
        new Col("prov_barangay", Kind.TEXT, false, "Provincial address: barangay"),
        new Col("prov_city", Kind.TEXT, false, "Provincial address: city or municipality"),
        new Col("prov_province", Kind.TEXT, false, "Provincial address: province"),
        new Col("employer", Kind.TEXT, false, "Employer or business name"),
        new Col("spouse_first_name", Kind.TEXT, false, "Spouse's first name"),
        new Col("spouse_last_name", Kind.TEXT, false, "Spouse's last name"),
        new Col("spouse_middle_name", Kind.TEXT, false, "Spouse's middle name"),
        new Col("beneficiaries", Kind.WHOLE, false, "Number of beneficiaries (dependents)"));

    public static final List<Col> LOANS = List.of(
        new Col("branch", Kind.WHOLE, true, "Branch number of the borrower"),
        new Col("member_no", Kind.WHOLE, true, "Member number of the borrower (must be in the borrowers sheet)"),
        new Col("loan_type", Kind.WHOLE, true, "Loan type code, up to 2 digits"),
        new Col("loan_type_name", Kind.TEXT, false, "Loan type name, for messages"),
        new Col("reference_no", Kind.WHOLE, true, "Loan reference number, up to 10 digits; with branch and loan type it makes the contract number"),
        new Col("cic_contract_type", Kind.WHOLE, false, "The CIC contract type of the loan type (CIC code list); lump-sum loans are always sent as 46"),
        new Col("amount", Kind.MONEY, true, "Amount granted"),
        new Col("released_on", Kind.DATE, true, "Date released"),
        new Col("matures_on", Kind.DATE, false, "Maturity date"),
        new Col("payment_mode", Kind.CODE, true, "Daily, Weekly, Semi-monthly, Monthly, Quarterly, Semi-annual, Annual or Lump sum"),
        new Col("balance", Kind.MONEY, true, "Principal still owed at the cut-off date (0 for a loan paid off)"),
        new Col("status", Kind.CODE, false, "Empty or Current; Written off; Litigation"),
        new Col("last_payment_on", Kind.DATE, false, "Date of the last payment by the cut-off date"),
        new Col("last_payment_amount", Kind.MONEY, false, "Amount of that last payment"),
        new Col("paid_off_on", Kind.DATE, false, "Date the loan was paid off (only for a loan with balance 0); it is sent once, as closed"),
        new Col("instalments", Kind.WHOLE, false, "Number of instalments in the schedule (empty: the schedule columns are left out)"),
        new Col("instalment_amount", Kind.MONEY, false, "Amount of one instalment"),
        new Col("first_due_on", Kind.DATE, false, "First due date"),
        new Col("next_due_on", Kind.DATE, false, "Next due date after the cut-off"),
        new Col("next_due_amount", Kind.MONEY, false, "Amount of the next instalment"),
        new Col("unpaid_instalments", Kind.WHOLE, false, "Instalments not yet paid"),
        new Col("overdue_instalments", Kind.WHOLE, false, "Instalments due and not paid"),
        new Col("past_due_principal", Kind.MONEY, false, "Principal due and not paid at the cut-off"),
        new Col("days_past_due", Kind.WHOLE, false, "Days the oldest unpaid instalment is late at the cut-off"),
        new Col("unpaid_charges", Kind.MONEY, false, "Interest, penalties and other fees charged and not paid at the cut-off; the CIC's balance and overdue amount include them"));

    /** "Member No", "member-no" and "MEMBER_NO" are the same header. */
    public static String key(String header) {
        return header == null ? "" : header.replace("﻿", "").trim().toLowerCase().replaceAll("[\\s_\\-.]+", "");
    }
}

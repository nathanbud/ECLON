package ph.coop.core.cic;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import ph.coop.core.cic.Csdf.Rec;
import ph.coop.core.cic.Csdf1.Loan;
import ph.coop.core.cic.Csdf1.Subject;
import ph.coop.core.loan.LoanAging.Standing;

/** The CSDF line format and mapping CSDF-1, with values and shapes taken from the cooperative's own November 2025 submission file. */
class CsdfTest {

    private static final LocalDate CUT = LocalDate.of(2024, 12, 31);
    private static final String P = "CO008840";

    @Test
    void columnLettersCountLikeASpreadsheet() {
        assertEquals(1, Csdf.col("A"));
        assertEquals(26, Csdf.col("Z"));
        assertEquals(27, Csdf.col("AA"));
        assertEquals(55, Csdf.col("BC"));
        assertEquals(143, Csdf.col("EM"), "the CI record is 143 columns wide");
        for (int n : new int[] {1, 26, 27, 52, 53, 123, 143}) assertEquals(n, Csdf.col(Csdf.letters(n)));
    }

    @Test
    void aRecordIsAFixedNumberOfPipeSeparatedFieldsAndRefusesAColumnOutsideIt() {
        Rec r = new Rec("HD", 6).set("B", "CO008840").set("F", "a|b\r\nc ");
        assertEquals("HD|CO008840||||a b  c", r.line(), "a pipe or line break inside a value would break the line");
        assertEquals(6, Csdf.parse(r.line()).length);
        assertThrows(IllegalArgumentException.class, () -> r.set("G", "x"));
    }

    @Test
    void theHeaderAndFooterAreWrittenAsInTheOldFile() {
        LocalDate fileDate = LocalDate.of(2025, 11, 30);
        assertEquals("HD|CO008840|30112025|1.0|0|November 2024", Csdf1.header(P, fileDate, "1.0", 0, "November 2024 ").line());
        assertEquals("FT|CO008840|30112025|14517", Csdf1.footer(P, fileDate, 14517).line());
    }

    @Test
    void subjectsAndContractsAreNumberedAsInTheOldFile() {
        assertEquals("01000100523", Csdf1.subjectKey(1, 100523));
        assertEquals(11, Csdf1.subjectKey(1, 100523).length());
        assertEquals("0112210000004321", Csdf1.contractNo(1, 21, 4321));
        assertEquals(16, Csdf1.contractNo(1, 21, 4321).length());
    }

    @Test
    void ourCodesBecomeTheCicCodes() {
        assertEquals("1", Csdf1.civilStatus("2"), "single");
        assertEquals("2", Csdf1.civilStatus("1"), "married");
        assertEquals("4", Csdf1.civilStatus("3"), "widow");
        assertEquals("3", Csdf1.civilStatus("4"), "separated");
        assertEquals("3", Csdf1.civilStatus("5"), "divorced");
        assertEquals("", Csdf1.civilStatus("6"), "not applicable");
        assertEquals("M", Csdf1.gender("1"));
        assertEquals("F", Csdf1.gender("2"));
        assertEquals("", Csdf1.gender("3"));
        assertEquals("M", Csdf1.periodicity(4).equals("M") ? "M" : "?");
        assertEquals("Q", Csdf1.periodicity(5));
        assertEquals("S", Csdf1.periodicity(6));
    }

    private static Subject subject(String civil, String tin, String sss, String cell) {
        return new Subject(1, 100523, "Reyes", "Ana", "Santos", "", "2", civil, LocalDate.of(1985, 3, 9), tin, sss, "", "", "1234-5678", cell, "12 Main St", "", "Baguio", "Benguet",
            "", "", "", "", "ACME Co", "Juan", "Reyes", "Perez", 2);
    }

    @Test
    void anIndividualFillsTheColumnsTheOldFileFilled() {
        Rec r = Csdf1.individual(subject("1", "123-456-789", "", "0917 123 4567"), P, LocalDate.of(2025, 11, 30));
        assertEquals(Csdf1.ID_WIDTH, r.fields.length);
        assertEquals("ID", r.get("A"));
        assertEquals(P, r.get("B"));
        assertEquals("01", r.get("C"));
        assertEquals("30112025", r.get("D"));
        assertEquals("01000100523", r.get("E"));
        assertEquals("Ana", r.get("G"), "the first name comes before the last, as in the old file");
        assertEquals("Reyes", r.get("H"));
        assertEquals("Santos", r.get("I"));
        assertEquals("Santos", r.get("L"), "a married woman's last name before is her middle name");
        assertEquals("F", r.get("M"));
        assertEquals("09031985", r.get("N"));
        assertEquals("PH", r.get("P"));
        assertEquals("2", r.get("S"), "married");
        assertEquals("2", r.get("T"), "number of beneficiaries");
        assertEquals("Juan", r.get("V"));
        assertEquals("Reyes", r.get("W"));
        assertEquals("Perez", r.get("X"), "the spouse's whole middle name");
        assertEquals("MI", r.get("AF"));
        assertEquals("12 Main St, Baguio, Benguet", r.get("AG"));
        assertEquals("AI", r.get("AQ"));
        assertEquals(r.get("AG"), r.get("AR"), "no second address: the first is repeated, as the CIC's template says");
        assertEquals("10", r.get("BB"));
        assertEquals("123456789", r.get("BC"), "identification numbers are digits only");
        assertEquals("23", r.get("BH"));
        assertEquals("12345678", r.get("BI"));
        assertEquals("3", r.get("BZ"));
        assertEquals("09171234567", r.get("CA"));
        assertEquals("ACME Co", r.get("CD"));
    }

    @Test
    void withoutATinTheNextIdentificationNumberTakesItsPlaceAsInTheOldFile() {
        Rec r = Csdf1.individual(subject("2", "", "33-1234567-8", ""), P, CUT);
        assertEquals("11", r.get("BB"), "SSS");
        assertEquals("3312345678", r.get("BC"));
        assertEquals("", r.get("BD"));
        assertEquals("", r.get("L"), "only a married member has it");
        assertEquals("1", r.get("S"), "single");
        assertEquals("", r.get("CA"));
        Rec both = Csdf1.individual(subject("2", "111111111", "2222222222", ""), P, CUT);
        assertEquals("10", both.get("BB"));
        assertEquals("11", both.get("BD"));
        assertEquals("2222222222", both.get("BE"));
    }

    private static Loan loan(int mode, Integer cic) {
        return new Loan(1, 100523, 21, 4321, cic, new BigDecimal("50000.40"), LocalDate.of(2024, 3, 1), LocalDate.of(2026, 3, 1), LocalDate.of(2024, 12, 15), mode, new BigDecimal("30123.50"));
    }

    @Test
    void anInstallmentLoanBecomesACiRecordWithTheColumnsThatWereChecked() {
        Rec r = Csdf1.contract(loan(4, 15), P, LocalDate.of(2025, 11, 30));
        assertEquals("CI", r.type);
        assertEquals(Csdf1.CI_WIDTH, r.fields.length);
        assertEquals("01000100523", r.get("E"));
        assertEquals("B", r.get("F"));
        assertEquals("0112210000004321", r.get("G"));
        assertEquals("15", r.get("H"), "the CIC contract type of the loan type");
        assertEquals("AC", r.get("I"));
        assertEquals("PHP", r.get("K"));
        assertEquals("01032024", r.get("M"));
        assertEquals("01032024", r.get("N"));
        assertEquals("01032026", r.get("O"), "maturity");
        assertEquals("15122024", r.get("Q"), "last payment");
        assertEquals("50000", r.get("T"), "whole pesos");
        assertEquals("M", r.get("X"));
        assertEquals("30123", r.get("AF"), "outstanding balance, the template's column AF, centavos dropped");
        assertEquals("", r.get("AH"), "AH is the overdue amount, not the balance");
        assertEquals("", r.get("J"), "left empty: not verified");
        assertEquals("", r.get("AI"), "left empty: not verified");
    }

    @Test
    void aLumpSumLoanBecomesAnCnRecordOfTypeFortySix() {
        Rec r = Csdf1.contract(loan(9, 22), P, CUT);
        assertEquals("CN", r.type);
        assertEquals(Csdf1.CN_WIDTH, r.fields.length);
        assertEquals("46", r.get("H"), "the old file gave every lump-sum loan this type, whatever the loan type was mapped to");
        assertEquals("50000", r.get("T"));
        assertEquals("50000", r.get("Y"), "the amount is repeated, as in the old file");
        assertEquals("NA", r.get("U"));
        assertEquals("30123", r.get("W"), "utilisation / outstanding balance");
        assertEquals("", r.get("X"));
    }

    @Test
    void aLoanTypeWithNoCicTypeLeavesTheTypeEmptyForValidationToCatch() {
        assertEquals("", Csdf1.contract(loan(4, null), P, CUT).get("H"));
        assertEquals("09", Csdf1.contract(loan(4, 9), P, CUT).get("H"), "two digits");
    }

    @Test
    void whatIsNotVerifiedIsListedAndTheMappingIsNamed() {
        assertEquals("CSDF-1", Csdf1.VERSION);
        assertFalse(Csdf1.UNVERIFIED.isEmpty());
        assertTrue(Csdf1.UNVERIFIED.stream().anyMatch((s) -> s.contains("overdue days bucket")));
        assertEquals(List.of("ID", "CI", "CN"), List.of(Csdf1.individual(subject("1", "1", "", ""), P, CUT).type, Csdf1.contract(loan(4, 15), P, CUT).type, Csdf1.contract(loan(9, 15), P, CUT).type));
    }

    /** 24 monthly instalments of 2,500 principal and 300 interest; 3 of the 14 unpaid are due, 7,500 principal 45 days late. */
    private static final Standing LATE = new Standing(24, new BigDecimal("2800.00"), LocalDate.of(2024, 4, 1), LocalDate.of(2025, 1, 1), new BigDecimal("2800.00"), 14, 3,
        new BigDecimal("7500.00"), 45);

    private static Loan withStatus(int mode, Integer status, Standing s, LocalDate closedOn) {
        Loan l = loan(mode, 15);
        return new Loan(l.branch(), l.clientId(), l.typeCode(), l.refNo(), l.cicType(), l.amount(), l.released(), l.matures(), l.lastPayment(), l.paymentMode(),
            closedOn == null ? l.balance() : BigDecimal.ZERO, status, new BigDecimal("2800.40"), closedOn, s, null);
    }

    @Test
    void anInstalmentLoanCarriesItsScheduleAndWhatIsPastDue() {
        Rec r = Csdf1.contract(withStatus(4, 12, LATE, null), P, CUT);
        assertEquals("AC", r.get("I"));
        assertEquals("PD", r.get("J"), "past due");
        assertEquals("24", r.get("U"), "number of instalments");
        assertEquals("2800", r.get("Z"), "instalment amount");
        assertEquals("01042024", r.get("AA"), "first payment date");
        assertEquals("2800", r.get("AB"), "last payment amount");
        assertEquals("01012025", r.get("AC"), "next payment date");
        assertEquals("2800", r.get("AD"), "next payment");
        assertEquals("14", r.get("AE"), "instalments still to pay");
        assertEquals("30123", r.get("AF"), "outstanding balance");
        assertEquals("3", r.get("AG"), "instalments overdue");
        assertEquals("7500", r.get("AH"), "overdue amount");
        assertEquals("2", r.get("AI"), "31 to 60 days");
        assertEquals("", r.get("P"), "not closed");
    }

    @Test
    void unpaidInterestAndFeesAreAddedToTheBalanceAndTheOverdueAmount() {
        for (int mode : new int[] {4, 9}) {
            Loan l = withStatus(mode, 12, LATE, null);
            Loan charged = new Loan(l.branch(), l.clientId(), l.typeCode(), l.refNo(), l.cicType(), l.amount(), l.released(), l.matures(), l.lastPayment(), l.paymentMode(), l.balance(),
                l.status(), l.lastPaymentAmount(), null, LATE, new BigDecimal("900.60"));
            Rec r = Csdf1.contract(charged, P, CUT);
            assertEquals("31024", r.get(mode == 4 ? "AF" : "W"), "30,123.50 and 900.60, centavos dropped after adding");
            assertEquals("8400", r.get(mode == 4 ? "AH" : "X"), "7,500 and 900.60");
            Standing current = new Standing(24, new BigDecimal("2800"), LocalDate.of(2024, 4, 1), null, null, 12, 0, BigDecimal.ZERO, 0);
            assertEquals("0", Csdf1.contract(charged.with(current, charged.charges()), P, CUT).get(mode == 4 ? "AH" : "X"), "nothing past due: a fee alone does not make it so");
        }
    }

    @Test
    void aLoanPayingAsAgreedHasNoStatusAndBucketZero() {
        Standing current = new Standing(24, new BigDecimal("2800"), LocalDate.of(2024, 4, 1), LocalDate.of(2025, 1, 1), new BigDecimal("2800"), 12, 0, BigDecimal.ZERO, 0);
        Rec r = Csdf1.contract(withStatus(4, 11, current, null), P, CUT);
        assertEquals("", r.get("J"));
        assertEquals("0", r.get("AH"));
        assertEquals("0", r.get("AG"));
        assertEquals("0", r.get("AI"));
    }

    @Test
    void writtenOffAndLitigationLoansSaySo() {
        assertEquals("WO", Csdf1.contract(withStatus(4, 13, LATE, null), P, CUT).get("J"));
        assertEquals("LT", Csdf1.contract(withStatus(4, 14, LATE, null), P, CUT).get("J"));
        assertEquals("LT", Csdf1.contract(withStatus(9, 14, LATE, null), P, CUT).get("J"), "the CN list has LT too");
    }

    @Test
    void aPaidOffLoanIsSentClosedWithNothingOwed() {
        Rec r = Csdf1.contract(withStatus(4, 12, LATE, LocalDate.of(2024, 12, 20)), P, CUT);
        assertEquals("CL", r.get("I"));
        assertEquals("20122024", r.get("P"), "date paid off");
        assertEquals("", r.get("J"));
        assertEquals("", r.get("AF"), "empty for a closed contract, as the CIC's manual says");
        assertEquals("", r.get("AE"));
        assertEquals("0", r.get("AG"));
        assertEquals("0", r.get("AH"));
        assertEquals("0", r.get("AI"));
        assertEquals("", r.get("AC"), "no next payment");
        Rec cn = Csdf1.contract(withStatus(9, 12, LATE, LocalDate.of(2024, 12, 20)), P, CUT);
        assertEquals("CL", cn.get("I"));
        assertEquals("0", cn.get("W"));
        assertEquals("0", cn.get("X"));
    }

    @Test
    void aLumpSumLoanShowsWhatIsPastDueByItsAmountNotAStatus() {
        Rec r = Csdf1.contract(withStatus(9, 12, LATE, null), P, CUT);
        assertEquals("7500", r.get("X"), "overdue payments amount");
        assertEquals("", r.get("J"), "the CIC's non-installment statuses have no past due");
    }

    @Test
    void theMonthlyPaymentIsWhatTheInstalmentsComeToAMonth() {
        Standing s = new Standing(24, new BigDecimal("3000"), LocalDate.of(2024, 4, 1), null, null, 24, 0, BigDecimal.ZERO, 0);
        int[] modes = {1, 2, 3, 4, 5, 6, 7, 8};
        // the last one has no fixed period: 72,000 over the 23 months from the first due date to the maturity
        String[] want = {"91250", "13000", "6000", "3000", "1000", "500", "250", "3130"};
        for (int i = 0; i < modes.length; i++) assertEquals(want[i], Csdf1.contract(withStatus(modes[i], 11, s, null), P, CUT).get("Z"), "payment mode " + modes[i]);
    }

    @Test
    void aPaymentOnTheDayOfReleaseLeavesTheLastPaymentDateEmpty() {
        Loan l = loan(4, 15);
        Rec r = Csdf1.contract(new Loan(l.branch(), l.clientId(), l.typeCode(), l.refNo(), l.cicType(), l.amount(), l.released(), l.matures(), l.released(), 4, l.balance()), P, CUT);
        assertEquals("", r.get("Q"));
    }

    @Test
    void theTemplatesColumnsFitTheRecords() {
        for (var e : java.util.Map.of("HD", Csdf1.HD_WIDTH, "ID", Csdf1.ID_WIDTH, "CI", Csdf1.CI_WIDTH, "CN", Csdf1.CN_WIDTH, "FT", Csdf1.FT_WIDTH).entrySet()) {
            var fields = CsdfFields.of(e.getKey());
            assertEquals(e.getValue(), fields.size(), e.getKey());
            for (int i = 0; i < fields.size(); i++) assertEquals(Csdf.letters(i + 1), fields.get(i).letter(), e.getKey());
        }
        assertEquals("Monthly Payment Amount", CsdfFields.name("CI", "Z"));
        assertEquals("Outstanding Balance", CsdfFields.name("CI", "AF"));
    }

    @Test
    void daysLateFallInTheCicBuckets() {
        long[] days = {0, 1, 30, 31, 60, 61, 90, 91, 180, 181, 365, 366};
        String[] want = {"0", "1", "1", "2", "2", "3", "3", "4", "4", "5", "5", "6"};
        for (int i = 0; i < days.length; i++) assertEquals(want[i], Csdf1.overdueBucket(days[i]), days[i] + " days");
    }
}

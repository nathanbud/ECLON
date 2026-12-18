package ph.coop.core.accounting;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;

/** CDA codes against the cooperative's own accounts: which codes fit a type, the suggestion from names, and the statements by CDA code. */
class CdaRulesTest {

    private static CdaRules.Cda h(String code, String title, String parent, int seq) {
        return new CdaRules.Cda(code, title, parent, true, seq);
    }

    private static CdaRules.Cda a(String code, String title, String parent, int seq) {
        return new CdaRules.Cda(code, title, parent, false, seq);
    }

    /** A small piece of the circular's list, in its shape. */
    static final List<CdaRules.Cda> LIST = List.of(
        h("10000", "ASSETS", null, 1), h("11000", "CURRENT ASSETS", "10000", 2), h("11100", "Cash and Cash Equivalents", "11000", 3),
        a("11110", "Cash on Hand", "11100", 4), a("11130", "Cash in Bank", "11100", 5), a("11150", "Petty Cash Fund", "11100", 6),
        h("11200", "Loans And Receivables", "11000", 7), a("11210", "Loans Receivable – Current", "11200", 8), a("11220", "Loans Receivable - Past Due", "11200", 9),
        a("11242", "Allowance for Probable Losses – Loans", "11200", 10), a("11260", "Accounts Receivables Trade - Past Due", "11200", 11),
        a("11350", "Accounts Receivable – non trade", "11200", 12), h("11400", "Other Financial Assets", "11000", 13), a("11420", "Financial asset at cost", "11400", 14),
        h("13000", "NON CURRENT ASSETS", "10000", 15), h("13100", "Other Financial Assets Long Term", "13000", 16), a("13120", "Financial asset at cost", "13100", 17),
        a("13500", "Investment Property", "13000", 18), a("13521", "Accumulated Depreciation – Investment Property- Building", "13000", 19),
        a("18200", "Other Funds and Deposits", "13000", 19), a("11230", "Loans Receivable Restructured", "11200", 9),
        h("14000", "Property, Plant and Equipment", "13000", 19), a("14180", "Furniture, Fixtures & Equipment (FFE)", "14000", 19),
        a("14181", "Accumulated Depreciation -FFE", "14000", 19), a("14190", "Machineries, Tools and Equipment", "14000", 19),
        a("14191", "Accumulated Depreciation – Machineries, Tools and Equipment", "14000", 19),
        h("20000", "LIABILITIES", null, 20), h("21000", "CURRENT LIABILITIES", "20000", 21), h("21100", "Deposit Liabilities", "21000", 22),
        a("21110", "Saving Deposits", "21100", 23), a("21120", "Time Deposits", "21100", 24), h("21200", "Trade and Other Payables", "21000", 25),
        a("21220", "Accounts Payable-Non Trade", "21200", 26), a("21230", "Loans Payable - Current", "21200", 27), a("21290", "Other Payables", "21200", 28),
        h("22000", "NON-CURRENT LIABILITIES", "20000", 29), a("22100", "Loans Payable", "22000", 29),
        h("30000", "EQUITY", null, 30), a("30810", "Reserve Fund", "30000", 31),
        h("40000", "REVENUE", null, 40), h("40100", "Income from Credit Operations", "40000", 41), a("40110", "Interest Income from Loans", "40100", 42),
        a("40140", "Fines, Penalties, Surcharges", "40100", 43),
        h("70000", "EXPENSES", null, 70), h("73000", "Administrative Cost", "70000", 71), a("73100", "Salaries & Wages", "73000", 72),
        h("80000", "Other Items – Subsidy/ Gain (Losses)", null, 80), a("80800", "Gains or Losses on Sale of Property & Equipment", "80000", 81),
        a("81300", "Gains or Losses on Sale of Repossessed Item", "80000", 82));

    @Test void aCodeFitsOnlyItsKindOfAccount() {
        assertTrue(CdaRules.fits("11110", 1));
        assertFalse(CdaRules.fits("11110", 2));
        assertTrue(CdaRules.fits("21110", 2));
        assertTrue(CdaRules.fits("30810", 3));
        assertTrue(CdaRules.fits("40110", 4));
        assertFalse(CdaRules.fits("40110", 5));
        for (String c : List.of("51000", "61110", "73100", "91000")) assertTrue(CdaRules.fits(c, 5), c);
        assertTrue(CdaRules.fits("80800", 4));
        assertTrue(CdaRules.fits("80800", 5));
        assertFalse(CdaRules.fits("80800", 1));
        assertFalse(CdaRules.fits("11110", 6));
        // type 6: the other items some charts keep below "Net Income Before Other Items"
        assertTrue(CdaRules.fits("81300", 6));
        assertFalse(CdaRules.fits("73100", 6));
        assertFalse(CdaRules.fits("", 1));
    }

    @Test void theSuggestionComesFromTheNameAndTheHeadingsAbove() {
        assertEquals("11110", CdaRules.suggest("Cash on hand - tellers", List.of("CASH ON HAND", "CASH AND CASH EQUIVALENTS"), 1, LIST).cda().code());
        assertEquals("11130", CdaRules.suggest("Cash in bank - main", List.of("CASH IN BANK"), 1, LIST).cda().code());
        // the heading says these are loans, so a loan's past due goes to loans, not to trade receivables, and a "petty cash loan" is a loan, not the petty cash fund
        assertEquals("11220", CdaRules.suggest("Agri credit - past due", List.of("LOANS - PAST DUE", "LOANS RECEIVABLES"), 1, LIST).cda().code());
        assertEquals("11210", CdaRules.suggest("Petty cash loan - current", List.of("LOANS - CURRENT", "LOANS RECEIVABLES"), 1, LIST).cda().code());
        assertEquals("11242", CdaRules.suggest("Allowance for probable losses on loans", List.of("LOANS & RECEIVABLES"), 1, LIST).cda().code());
        assertEquals("21110", CdaRules.suggest("Savings Deposit", List.of("SAVINGS DEPOSITS"), 2, LIST).cda().code());
        assertEquals("21120", CdaRules.suggest("Time deposit - short term", List.of("TIME DEPOSITS"), 2, LIST).cda().code());
        assertEquals("40110", CdaRules.suggest("Interest income - salary loan", List.of("INTEREST INCOME FROM LOANS"), 4, LIST).cda().code());
        assertEquals("40140", CdaRules.suggest("Penalties on loans", List.of(), 4, LIST).cda().code());
        assertEquals("73100", CdaRules.suggest("Salaries and wages", List.of("ADMINISTRATIVE COST"), 5, LIST).cda().code());
        // short forms read out: "accum. dep'n" is accumulated depreciation, not a deposit
        assertEquals("13521", CdaRules.suggest("Accum. dep'n-inv.bldg. pico", List.of("INVESTMENT PROPERTY"), 1, LIST).cda().code());
        assertEquals("13521", CdaRules.suggest("Accum. dep,-inv prop alumni", List.of(), 1, LIST).cda().code());
        // an investment in a bank is a financial asset, short or long term by its heading, not investment property
        assertEquals("11420", CdaRules.suggest("Investment ST - RCBC (RTB)", List.of("OTHER FINANCIAL ASSETS - SHORT TERM"), 1, LIST).cda().code());
        assertEquals("13120", CdaRules.suggest("Investment LT - BDO (TD)", List.of("OTHER FINANCIAL ASSETS - LONG TERM"), 1, LIST).cda().code());
        assertEquals("13500", CdaRules.suggest("Investment property - land", List.of(), 1, LIST).cda().code());
        assertEquals("21290", CdaRules.suggest("Other payable - pico", List.of(), 2, LIST).cda().code());
        assertEquals("11350", CdaRules.suggest("Accounts receivable", List.of("LOANS & RECEIVABLES"), 1, LIST).cda().code());
        // "non-current" is not "current"; payables that are not loans are other payables
        assertEquals("21290", CdaRules.suggest("Vouchers payable", List.of("CURRENT LIABILITIES"), 2, LIST).cda().code());
        assertEquals("11130", CdaRules.suggest("Cib - pnb", List.of(), 1, LIST).cda().code());
        assertEquals("11230", CdaRules.suggest("Agri credit - restructed", List.of("LOANS RECEIVABLES"), 1, LIST).cda().code());
        assertEquals("14180", CdaRules.suggest("Office equipment", List.of("PROPERTY AND EQUIPMENT"), 1, LIST).cda().code());
        assertEquals("14181", CdaRules.suggest("Acc. depreciation-off. equip", List.of("PROPERTY AND EQUIPMENT"), 1, LIST).cda().code());
        assertEquals("81300", CdaRules.suggest("Gain on sale of repossessed item", List.of("OTHER ITEMS"), 6, LIST).cda().code());
        // only codes that fit the type: a liability named like an asset gets no asset code
        assertNull(CdaRules.suggest("Cash on hand", List.of(), 2, LIST));
        // no word of its own name matches: nothing suggested
        assertNull(CdaRules.suggest("Miscellaneous", List.of("CASH AND CASH EQUIVALENTS"), 1, LIST));
    }

    @Test void aStatementAddsUpByCodeUnderTheCircularsHeadingsAndListsAccountsWithoutACode() {
        var accounts = List.of(
            new CdaRules.Account("10002", "Cash on hand - cashiers", 1, "11110", new BigDecimal("100.00")),
            new CdaRules.Account("10003", "Cash on hand - tellers", 1, "11110", new BigDecimal("50.00")),
            new CdaRules.Account("100303", "Cash in bank", 1, "11130", new BigDecimal("1000.00")),
            new CdaRules.Account("10120", "Allowance", 1, "11242", new BigDecimal("-30.00")),
            new CdaRules.Account("19999", "Odd asset", 1, null, new BigDecimal("5.00")),
            new CdaRules.Account("10004", "Nothing in it", 1, "11150", BigDecimal.ZERO),
            new CdaRules.Account("2010101", "Savings", 2, "21110", new BigDecimal("-700.00")));
        var s = CdaRules.section("10000", LIST, accounts, false, 1);
        assertEquals(new BigDecimal("1125.00"), s.total());
        assertEquals("ASSETS", s.title());
        // headings first with their totals, then codes, in the circular's order; zero lines left out; accounts with no code at the end
        assertEquals(List.of("11000", "11100", "11110", "11130", "11200", "11242", "19999"), s.lines().stream().map(CdaRules.Line::code).toList());
        var cash = s.lines().get(1);
        assertTrue(cash.heading());
        assertEquals(new BigDecimal("1150.00"), cash.amount());
        assertEquals(2, cash.depth());
        var onHand = s.lines().get(2);
        assertEquals(new BigDecimal("150.00"), onHand.amount());
        assertEquals(List.of("10002", "10003"), onHand.accounts());
        assertTrue(s.lines().get(6).unmapped());
        // credit balances shown positive for liabilities
        var l = CdaRules.section("20000", LIST, accounts, true, 2);
        assertEquals(new BigDecimal("700.00"), l.total());
        assertEquals(List.of("21000", "21100", "21110"), l.lines().stream().map(CdaRules.Line::code).toList());
    }

    @Test void wordsIgnoreCaseSmallWordsAndPlurals() {
        assertEquals(java.util.Set.of("saving", "deposit"), CdaRules.words("SAVINGS DEPOSITS"));
        assertEquals(java.util.Set.of("check", "cash", "item", "coci"), CdaRules.words("Checks & Other Cash Items (COCI)"));
        assertEquals(java.util.Set.of("paid", "up", "share", "capital"), CdaRules.words("Paid-up share capital"));
    }
}

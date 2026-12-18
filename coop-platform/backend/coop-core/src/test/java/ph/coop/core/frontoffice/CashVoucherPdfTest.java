package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The printed Cash Voucher: the amount in words as the old voucher writes it, and a page that builds. */
class CashVoucherPdfTest {

    @Test
    void writesTheAmountInWordsAsTheOldVoucherDid() {
        assertEquals("ONE MILLION EIGHTY-FIVE THOUSAND AND XX / 100 PESOS ONLY", CashVoucherPdf.words(new BigDecimal("1085000.00")));
        assertEquals("TWELVE THOUSAND THREE HUNDRED FORTY-FIVE AND 67 / 100 PESOS ONLY", CashVoucherPdf.words(new BigDecimal("12345.67")));
        assertEquals("ZERO AND 50 / 100 PESOS ONLY", CashVoucherPdf.words(new BigDecimal("0.50")));
        assertEquals("ONE HUNDRED AND XX / 100 PESOS ONLY", CashVoucherPdf.words(new BigDecimal("100")));
        assertEquals("TWO BILLION ONE AND 05 / 100 PESOS ONLY", CashVoucherPdf.words(new BigDecimal("2000000001.05")));
    }

    @Test
    void buildsAOnePagePdf() {
        var rows = List.of(new CashVoucherPdf.Row("S-12-3-11-11", "Back to back First Time Loan : Principal", "00000531", new BigDecimal("1120000"), null),
            new CashVoucherPdf.Row("S-29-1-11-15", "Vouchers Payable : Principal", "00014349", null, new BigDecimal("1120000")));
        var sheet = new CashVoucherPdf.Sheet("Test Cooperative", "Main Office - MAIN OFFICE", "La Trinidad, Benguet", "004-034-232-000", "00001-000000049721", "12345678",
            LocalDate.of(2026, 12, 14), "09:53:26", "01-0026408-4", "DELA CRUZ, JUAN A.", "252-209-784", "LA TRINIDAD", "per Approved Loan of DELA CRUZ, JUAN", rows,
            new BigDecimal("1120000"), List.of(new CashVoucherPdf.Signer("PROCESSED BY:", "Ana Cruz", "Accounts Officer"), new CashVoucherPdf.Signer("PREPARED BY:", "Ben Reyes", ""),
                new CashVoucherPdf.Signer("VERIFIED BY:", "", "")), "DELA CRUZ, JUAN A.", new CashVoucherPdf.Signer("APPROVED BY:", "", ""), "WAITING FOR APPROVAL");
        byte[] pdf = CashVoucherPdf.pdf(sheet, "tester", LocalDateTime.of(2026, 12, 14, 9, 50));
        assertTrue(pdf.length > 1000 && new String(pdf, 0, 5, java.nio.charset.StandardCharsets.US_ASCII).equals("%PDF-"));
    }
}

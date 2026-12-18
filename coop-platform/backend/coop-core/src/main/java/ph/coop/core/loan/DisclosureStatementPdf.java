package ph.coop.core.loan;

import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import ph.coop.core.loan.TruthInLending.Disclosure;
import ph.coop.core.loan.TruthInLending.Item;
import ph.coop.core.loan.TruthInLending.Kind;

/**
 * The Disclosure Statement on Loan/Credit Transaction as a one-page PDF (letter, portrait), laid out after the old system's (pics/disclosureagreement.pdf):
 * the cooperative, the borrower and the loan, then the numbered items RA 3765 and CDA MC 2012-05 sec. 6 ask for (loan amount, finance charges, net proceeds,
 * schedule of payments, finance charge as a percentage of the loan, effective rate), what is deducted that is not a charge, the creditor's certification and
 * the borrower's acknowledgement, signed before the loan is released. Pure: the figures come from {@link TruthInLending}.
 */
final class DisclosureStatementPdf {

    private DisclosureStatementPdf() {}

    /** Who and what the statement is about. */
    record Header(String coopName, String officeName, String officeAddress, String accountNo, String borrower, String borrowerAddress, String loanNo,
                  String loanType, String documentNo, LocalDate released, String paymentMode, String term) {}

    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("MMMM d, yyyy", Locale.ENGLISH);
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("MMMM d, yyyy h:mm a", Locale.ENGLISH);
    private static final Font TITLE = new Font(Font.HELVETICA, 11, Font.BOLD), HEAD = new Font(Font.HELVETICA, 10, Font.BOLD),
        BODY = new Font(Font.HELVETICA, 9), BOLD = new Font(Font.HELVETICA, 9, Font.BOLD), SMALL = new Font(Font.HELVETICA, 7.5f),
        ITALIC = new Font(Font.HELVETICA, 8, Font.ITALIC);

    static byte[] pdf(Header h, Disclosure d, String generatedBy, LocalDateTime printedAt) {
        return pdf(h, d, "May be paid ahead in full or in part at any time, with no prepayment fee.", generatedBy, printedAt);
    }

    /** {@code prepayment}: what paying ahead costs, item 8 (policy loans.prepayment_terms). */
    static byte[] pdf(Header h, Disclosure d, String prepayment, String generatedBy, LocalDateTime printedAt) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document doc = new Document(PageSize.LETTER, 54, 54, 40, 40);
        PdfWriter.getInstance(doc, out);
        doc.open();
        center(doc, h.coopName(), HEAD);
        center(doc, h.officeName(), BODY);
        if (!h.officeAddress().isBlank()) center(doc, h.officeAddress(), BODY);
        doc.add(space(8));
        center(doc, "DISCLOSURE STATEMENT ON LOAN/CREDIT TRANSACTION", TITLE);
        center(doc, "(As required under R.A. 3765, the Truth in Lending Act, and CDA MC 2012-05)", ITALIC);
        doc.add(space(10));

        PdfPTable who = table(new float[] {1.3f, 3f, 1.1f, 2f});
        pair(who, "Name of borrower", h.borrower(), "Account no.", h.accountNo());
        pair(who, "Address", h.borrowerAddress(), "Loan no.", h.loanNo());
        pair(who, "Loan type", h.loanType(), "Document no.", h.documentNo());
        pair(who, "Term", h.term() + (h.paymentMode().isBlank() ? "" : ", paid " + h.paymentMode().toLowerCase(Locale.ENGLISH)), "Date", h.released() == null ? "" : h.released().format(DAY));
        doc.add(who);
        doc.add(space(10));

        PdfPTable t = table(new float[] {0.35f, 4.4f, 1.4f});
        item(t, "1.", "LOAN AMOUNT (amount of credit granted)", money(d.loanAmount()), true);
        item(t, "2.", "FINANCE CHARGES", "", true);
        sub(t, "a.  Interest over the life of the loan (" + rate(d.contractualRate()) + " a year, diminishing balance)", money(d.interest()));
        sub(t, "b.  Charges deducted from the loan:", "");
        for (Item i : d.items()) if (i.kind() == Kind.FINANCE_CHARGE) sub(t, "        " + i.description(), money(i.amount()));
        if (d.chargesDeducted().signum() == 0) sub(t, "        None", money(BigDecimal.ZERO));
        boolean insured = d.insurance() != null && d.insurance().signum() > 0;
        if (insured) sub(t, "c.  Insurance collected with the payments", money(d.insurance()));
        sub(t, insured ? "     Total finance charges (a + b + c)" : "     Total finance charges (a + b)", money(d.financeCharge()), true);
        item(t, "3.", "OTHER DEDUCTIONS, NOT FINANCE CHARGES (the member's own money or debts already owed)", "", true);
        boolean anyOther = false;
        for (Item i : d.items()) {
            if (i.kind() == Kind.FINANCE_CHARGE) continue;
            anyOther = true;
            sub(t, "        " + i.description() + (i.kind() == Kind.OWN_ACCOUNT ? " (to the member's account)" : " (pays an amount owed)"), money(i.amount()));
        }
        if (!anyOther) sub(t, "        None", money(BigDecimal.ZERO));
        item(t, "4.", "NET PROCEEDS OF THE LOAN (item 1 less the charges in 2b and the deductions in 3)", money(d.netProceeds()), true);
        item(t, "5.", "SCHEDULE OF PAYMENTS: " + d.payments() + (d.payments() == 1 ? " payment" : " payments")
            + (d.firstDue() == null ? "" : ", first due " + d.firstDue().format(DAY)) + (d.maturity() == null ? "" : ", last due (maturity) " + d.maturity().format(DAY))
            + ". Total of payments (principal and interest" + (insured ? ", with the insurance" : "") + ") " + money(d.totalOfPayments()) + ". See the attached amortization schedule.", "", false);
        item(t, "6.", "FINANCE CHARGE AS A PERCENTAGE OF THE LOAN AMOUNT (item 2 ÷ item 1)", d.financeChargePercent() == null ? "" : d.financeChargePercent().toPlainString() + " %", true);
        item(t, "7.", insured ? "EFFECTIVE INTEREST RATE (interest, the charges in 2b and the insurance in 2c, on what is received)" : "EFFECTIVE INTEREST RATE (interest and the charges in 2b, on what is received)",
            d.effectiveMonthly() == null ? "Cannot be worked out" : d.effectiveMonthly().toPlainString() + " % a month", true);
        if (d.effectiveYearly() != null) sub(t, "     (" + d.effectiveYearly().toPlainString() + " % a year)", "");
        doc.add(t);

        doc.add(space(4));
        Paragraph prepay = new Paragraph();
        prepay.add(new com.lowagie.text.Chunk("8.  PREPAYMENT:  ", BOLD));
        prepay.add(new com.lowagie.text.Chunk(prepayment, BODY));
        doc.add(prepay);

        doc.add(space(6));
        Paragraph why = new Paragraph("The effective interest rate is higher than the contractual rate of " + rate(d.contractualRate())
            + " a year because the charges in item 2b are taken from the loan at release, so less is received than is repaid. It is the rate at which the"
            + " scheduled payments are worth, at release, what is received for the credit (the loan amount less the charges in 2b). Deductions in item 3"
            + " stay the member's or pay what was already owed, so they are not part of the cost of this loan.", SMALL);
        why.setAlignment(Element.ALIGN_JUSTIFIED);
        doc.add(why);
        doc.add(space(22));

        PdfPTable sign = table(new float[] {1f, 0.2f, 1f});
        signCell(sign, "CERTIFIED CORRECT:", "Signature of creditor or authorized representative over printed name", "Position");
        sign.addCell(blank());
        signCell(sign, "I ACKNOWLEDGE RECEIPT OF A COPY OF THIS STATEMENT PRIOR TO THE CONSUMMATION OF THE CREDIT TRANSACTION.",
            h.borrower() + "\nSignature of borrower over printed name", "Date");
        doc.add(sign);
        doc.add(space(16));
        Paragraph foot = new Paragraph("Printed " + printedAt.format(STAMP) + " by " + generatedBy + ".", SMALL);
        doc.add(foot);
        doc.close();
        return out.toByteArray();
    }

    private static void center(Document doc, String text, Font f) {
        if (text == null || text.isBlank()) return;
        Paragraph p = new Paragraph(text, f);
        p.setAlignment(Element.ALIGN_CENTER);
        doc.add(p);
    }

    private static Paragraph space(float h) {
        Paragraph p = new Paragraph(" ", new Font(Font.HELVETICA, 1));
        p.setSpacingAfter(h);
        return p;
    }

    private static PdfPTable table(float[] widths) {
        PdfPTable t = new PdfPTable(widths);
        t.setWidthPercentage(100);
        return t;
    }

    private static PdfPCell cell(String text, Font f, int align) {
        PdfPCell c = new PdfPCell(new Phrase(text == null ? "" : text, f));
        c.setBorder(Rectangle.NO_BORDER);
        c.setHorizontalAlignment(align);
        c.setPaddingTop(2.5f);
        c.setPaddingBottom(2.5f);
        return c;
    }

    private static PdfPCell blank() { return cell("", BODY, Element.ALIGN_LEFT); }

    private static void pair(PdfPTable t, String l1, String v1, String l2, String v2) {
        t.addCell(cell(l1 + ":", BODY, Element.ALIGN_LEFT));
        t.addCell(cell(v1, BOLD, Element.ALIGN_LEFT));
        t.addCell(cell(l2 + ":", BODY, Element.ALIGN_LEFT));
        t.addCell(cell(v2, BOLD, Element.ALIGN_LEFT));
    }

    private static void item(PdfPTable t, String no, String text, String amount, boolean bold) {
        t.addCell(cell(no, BOLD, Element.ALIGN_LEFT));
        t.addCell(cell(text, bold ? BOLD : BODY, Element.ALIGN_LEFT));
        PdfPCell a = cell(amount, BOLD, Element.ALIGN_RIGHT);
        if (!amount.isBlank()) a.setBorder(Rectangle.BOTTOM);
        t.addCell(a);
    }

    private static void sub(PdfPTable t, String text, String amount) { sub(t, text, amount, false); }

    private static void sub(PdfPTable t, String text, String amount, boolean bold) {
        t.addCell(blank());
        t.addCell(cell(text, bold ? BOLD : BODY, Element.ALIGN_LEFT));
        t.addCell(cell(amount, bold ? BOLD : BODY, Element.ALIGN_RIGHT));
    }

    private static void signCell(PdfPTable t, String heading, String line1, String line2) {
        PdfPTable inner = new PdfPTable(1);
        inner.addCell(cell(heading, BOLD, Element.ALIGN_LEFT));
        PdfPCell gap = cell(" ", BODY, Element.ALIGN_LEFT);
        gap.setFixedHeight(34);
        inner.addCell(gap);
        PdfPCell l = cell(line1, SMALL, Element.ALIGN_CENTER);
        l.setBorder(Rectangle.TOP);
        inner.addCell(l);
        PdfPCell gap2 = cell(" ", BODY, Element.ALIGN_LEFT);
        gap2.setFixedHeight(18);
        inner.addCell(gap2);
        PdfPCell p = cell(line2, SMALL, Element.ALIGN_CENTER);
        p.setBorder(Rectangle.TOP);
        inner.addCell(p);
        PdfPCell holder = new PdfPCell(inner);
        holder.setBorder(Rectangle.NO_BORDER);
        holder.setVerticalAlignment(Element.ALIGN_TOP);
        t.addCell(holder);
    }

    static String money(BigDecimal v) {
        return v == null ? "" : new DecimalFormat("#,##0.00", DecimalFormatSymbols.getInstance(Locale.ENGLISH)).format(v);
    }

    private static String rate(BigDecimal v) { return v == null ? "" : v.stripTrailingZeros().toPlainString() + " %"; }
}

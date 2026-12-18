package ph.coop.core.frontoffice;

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
import java.math.RoundingMode;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;

/**
 * A Cash Voucher as a one-page PDF (letter, portrait), laid out after the old system's (pics/forms/voucher.pdf): the cooperative's letterhead with its
 * address and TIN, the control number, the payee, the description, the transaction details (debits and credits), the disbursed amount in words and
 * figures, and the signatures. Pure: everything comes in the {@link Sheet}.
 */
final class CashVoucherPdf {

    private CashVoucherPdf() {}

    /** One line of the voucher; debit or credit is null when the line is on the other side. */
    record Row(String code, String description, String accountNo, BigDecimal debit, BigDecimal credit) {}

    /** A signature block: the label, the name and the position (either may be blank). */
    record Signer(String label, String name, String position) {}

    record Sheet(String coopName, String officeName, String address, String tin, String controlNo, String reference, LocalDate date, String time,
                 String payeeNo, String payeeName, String payeeTin, String payeeAddress, String description, List<Row> rows, BigDecimal disbursed,
                 List<Signer> signers, String receivedBy, Signer approvedBy, String status) {}

    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("MMMM d, yyyy", Locale.ENGLISH);
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("MMMM d, yyyy   hh:mm a", Locale.ENGLISH);
    private static final Font COOP = new Font(Font.HELVETICA, 12, Font.BOLD), BODY = new Font(Font.HELVETICA, 9), BOLD = new Font(Font.HELVETICA, 9, Font.BOLD),
        TITLE = new Font(Font.HELVETICA, 15, Font.BOLD), NUMBER = new Font(Font.HELVETICA, 14), SMALL = new Font(Font.HELVETICA, 8),
        ITALIC = new Font(Font.HELVETICA, 7.5f, Font.ITALIC), MARK = new Font(Font.HELVETICA, 9, Font.BOLD);

    static byte[] pdf(Sheet s, String generatedBy, LocalDateTime printedAt) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document doc = new Document(PageSize.LETTER, 36, 36, 32, 32);
        PdfWriter.getInstance(doc, out);
        doc.open();

        center(doc, s.coopName(), COOP);
        center(doc, s.officeName(), BODY);
        center(doc, s.address(), BODY);
        if (!blank(s.tin())) center(doc, "NON VAT REG. TIN " + s.tin(), BODY);
        Paragraph no = new Paragraph(s.controlNo(), NUMBER);
        no.setAlignment(Element.ALIGN_RIGHT);
        doc.add(no);
        center(doc, "CASH VOUCHER", TITLE);
        if (!"POSTED".equals(s.status())) center(doc, "(" + (blank(s.status()) ? "NOT YET POSTED" : s.status()) + ")", MARK);
        doc.add(space(6));

        PdfPTable top = table(new float[] {1f, 1f});
        top.addCell(plain("Control No.:  " + s.controlNo(), BODY, Element.ALIGN_LEFT));
        top.addCell(plain("Date Printed:  " + printedAt.format(STAMP), BODY, Element.ALIGN_RIGHT));
        top.addCell(plain("Reference:  " + nz(s.reference()), BODY, Element.ALIGN_LEFT));
        top.addCell(plain("Date:  " + (s.date() == null ? "" : s.date().format(DAY)) + (blank(s.time()) ? "" : "  " + s.time()), BODY, Element.ALIGN_RIGHT));
        doc.add(top);

        PdfPTable who = table(new float[] {3.2f, 1f});
        Phrase name = new Phrase();
        name.add(new com.lowagie.text.Chunk("NAME:  ", BODY));
        name.add(new com.lowagie.text.Chunk(nz(s.payeeNo()) + "   " + nz(s.payeeName()), BOLD));
        name.add(new com.lowagie.text.Chunk("\nTIN: " + nz(s.payeeTin()) + "  |  Address: " + nz(s.payeeAddress()), BODY));
        who.addCell(boxed(name));
        who.addCell(boxed(new Phrase("Check Date:\n\nCheck No.:", BODY)));
        PdfPCell desc = boxed(new Phrase("DESCRIPTION:\n" + nz(s.description()), BODY));
        desc.setColspan(2);
        desc.setMinimumHeight(40);
        who.addCell(desc);
        doc.add(who);
        doc.add(space(4));
        center(doc, "TRANSACTION DETAILS", BODY);
        doc.add(space(3));

        PdfPTable t = table(new float[] {1.25f, 3.1f, 1.3f, 1.6f, 1.6f});
        for (String h : new String[] {"ACCT CODE", "DESCRIPTION", "ACCT NO.", "DEBIT", "CREDIT"}) {
            PdfPCell c = boxed(new Phrase(h, BODY));
            if (h.equals("DEBIT") || h.equals("CREDIT")) c.setHorizontalAlignment(Element.ALIGN_RIGHT);
            t.addCell(c);
        }
        BigDecimal dr = BigDecimal.ZERO, cr = BigDecimal.ZERO;
        for (Row r : s.rows()) {
            t.addCell(line(r.code(), Element.ALIGN_LEFT));
            t.addCell(line(r.description(), Element.ALIGN_LEFT));
            t.addCell(line(r.accountNo(), Element.ALIGN_LEFT));
            t.addCell(line(r.debit() == null ? "" : money(r.debit()), Element.ALIGN_RIGHT));
            t.addCell(line(r.credit() == null ? "" : money(r.credit()), Element.ALIGN_RIGHT));
            if (r.debit() != null) dr = dr.add(r.debit());
            if (r.credit() != null) cr = cr.add(r.credit());
        }
        PdfPCell total = boxed(new Phrase("TOTAL", BOLD));
        total.setColspan(3);
        t.addCell(total);
        PdfPCell d = boxed(new Phrase(money(dr), BOLD)), c = boxed(new Phrase(money(cr), BOLD));
        d.setHorizontalAlignment(Element.ALIGN_RIGHT);
        c.setHorizontalAlignment(Element.ALIGN_RIGHT);
        t.addCell(d);
        t.addCell(c);
        doc.add(t);
        doc.add(space(8));

        PdfPTable paid = table(new float[] {4f, 1f});
        PdfPCell label = plain("DISBURSED AMOUNT:", BOLD, Element.ALIGN_LEFT);
        label.setColspan(2);
        paid.addCell(label);
        paid.addCell(plain("      " + words(s.disbursed()), BODY, Element.ALIGN_LEFT));
        paid.addCell(plain(money(s.disbursed()), BOLD, Element.ALIGN_RIGHT));
        doc.add(paid);
        doc.add(space(14));

        PdfPTable sign = table(new float[] {1f, 1f, 1f});
        for (Signer g : s.signers()) sign.addCell(signer(g));
        for (int i = s.signers().size() % 3; i > 0 && i < 3; i++) sign.addCell(plain("", BODY, Element.ALIGN_LEFT));
        doc.add(sign);
        doc.add(space(16));
        PdfPTable rec = table(new float[] {1f, 1f, 1f});
        rec.addCell(signer(new Signer("RECEIVED BY:", s.receivedBy(), "Signature over Printed Name")));
        rec.addCell(plain("DATE:", BODY, Element.ALIGN_LEFT));
        rec.addCell(plain("", BODY, Element.ALIGN_LEFT));
        doc.add(rec);
        doc.add(space(10));
        PdfPTable apr = table(new float[] {1f, 2f});
        apr.addCell(signer(s.approvedBy()));
        apr.addCell(plain("", BODY, Element.ALIGN_LEFT));
        doc.add(apr);
        doc.add(space(18));

        doc.add(new Paragraph("Software: Coop Platform  |  Generated by: " + generatedBy + " on " + printedAt.format(STAMP), ITALIC));
        doc.add(space(4));
        doc.add(new Paragraph("This is a System Generated Document.", ITALIC));
        doc.close();
        return out.toByteArray();
    }

    // ---- the amount in words ----------------------------------------------------------------------------------------

    private static final String[] ONES = {"", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN", "ELEVEN", "TWELVE", "THIRTEEN",
        "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN", "EIGHTEEN", "NINETEEN"};
    private static final String[] TENS = {"", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"};
    private static final String[] GROUPS = {"", " THOUSAND", " MILLION", " BILLION"};

    /** As the old voucher writes it: "ONE MILLION EIGHTY-FIVE THOUSAND AND XX / 100 PESOS ONLY" (XX when there are no centavos). */
    static String words(BigDecimal amount) {
        BigDecimal a = amount == null ? BigDecimal.ZERO : amount.abs().setScale(2, RoundingMode.HALF_UP);
        long pesos = a.longValue();
        int cents = a.remainder(BigDecimal.ONE).movePointRight(2).intValue();
        StringBuilder sb = new StringBuilder();
        if (pesos == 0) sb.append("ZERO");
        for (int g = GROUPS.length - 1; g >= 0; g--) {
            int part = (int) (pesos / (long) Math.pow(1000, g) % 1000);
            if (part == 0) continue;
            if (sb.length() > 0) sb.append(' ');
            sb.append(hundreds(part)).append(GROUPS[g]);
        }
        return sb + " AND " + (cents == 0 ? "XX" : String.format("%02d", cents)) + " / 100 PESOS ONLY";
    }

    private static String hundreds(int n) {
        StringBuilder sb = new StringBuilder();
        if (n >= 100) sb.append(ONES[n / 100]).append(" HUNDRED");
        int r = n % 100;
        if (r == 0) return sb.toString();
        if (sb.length() > 0) sb.append(' ');
        if (r < 20) return sb.append(ONES[r]).toString();
        sb.append(TENS[r / 10]);
        if (r % 10 != 0) sb.append('-').append(ONES[r % 10]);
        return sb.toString();
    }

    // ---- layout -----------------------------------------------------------------------------------------------------

    private static PdfPCell signer(Signer g) {
        Phrase p = new Phrase();
        p.add(new com.lowagie.text.Chunk(g.label() + "\n\n\n", BODY));
        p.add(new com.lowagie.text.Chunk("      " + nz(g.name()).toUpperCase(Locale.ENGLISH) + "\n", BODY));
        p.add(new com.lowagie.text.Chunk("      " + nz(g.position()).toUpperCase(Locale.ENGLISH), SMALL));
        PdfPCell c = new PdfPCell(p);
        c.setBorder(Rectangle.NO_BORDER);
        return c;
    }

    private static void center(Document doc, String text, Font f) {
        if (blank(text)) return;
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

    private static PdfPCell plain(String text, Font f, int align) {
        PdfPCell c = new PdfPCell(new Phrase(text, f));
        c.setBorder(Rectangle.NO_BORDER);
        c.setHorizontalAlignment(align);
        c.setPaddingBottom(3);
        return c;
    }

    private static PdfPCell boxed(Phrase p) {
        PdfPCell c = new PdfPCell(p);
        c.setPadding(5);
        return c;
    }

    private static PdfPCell line(String text, int align) {
        PdfPCell c = new PdfPCell(new Phrase(nz(text), SMALL));
        c.setHorizontalAlignment(align);
        c.setBorder(Rectangle.LEFT | Rectangle.RIGHT);
        c.setPaddingTop(1.5f);
        c.setPaddingBottom(2.5f);
        return c;
    }

    private static String money(BigDecimal v) {
        DecimalFormat f = new DecimalFormat("#,##0.00", DecimalFormatSymbols.getInstance(Locale.ENGLISH));
        return f.format(v == null ? BigDecimal.ZERO : v);
    }

    private static boolean blank(String s) {
        return s == null || s.isBlank();
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }
}

package ph.coop.core.report;

import com.lowagie.text.Document;
import com.lowagie.text.DocumentException;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.pdf.BaseFont;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;
import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import org.apache.poi.ss.usermodel.BorderStyle;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.usermodel.IndexedColors;
import org.apache.poi.ss.usermodel.PrintSetup;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFFont;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import ph.coop.core.report.ReportFiles.Letterhead;
import ph.coop.core.report.Reports.Column;
import ph.coop.core.report.Reports.Table;

/**
 * Any report of the framework ({@link Reports}) as a file, from its typed columns: an Excel workbook (amounts and counts stay numbers, dates are dates, the header row stays
 * in view and can filter, the totals row under the rows) and a PDF on legal paper, landscape (the header repeats, page x of y at the foot). Both start with the centred
 * letterhead, the title and the lines about the run ({@link ReportFiles#heading}). No database here.
 */
public final class TableDocuments {

    private TableDocuments() {}

    /** What is written above the tables: the title and the lines about the run (choices, who ran it and when), the note under them and the PDF's foot line. */
    public record Heading(String title, List<String> lines, String note, String footer) {}

    /** One table of a report with several (Portfolio at Risk: summary, ages, loan types…): its own sheet in Excel, its own titled part in the PDF. */
    public record Section(String title, Table table) {}

    private static boolean right(Column c) {
        return switch (c.type()) { case "money", "number", "percent" -> true; default -> false; };
    }

    // ---- Excel ------------------------------------------------------------------------------------------------------------------

    public static byte[] xlsx(Table t, Heading hd, Letterhead h) {
        return xlsx(List.of(new Section("Report", t)), hd, h);
    }

    /** A workbook with a sheet per section, each headed by the letterhead, the title, the section's name (when there are several) and the lines about the run. */
    public static byte[] xlsx(List<Section> sections, Heading hd, Letterhead h) {
        try (XSSFWorkbook book = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            var df = book.createDataFormat();
            XSSFFont bold = book.createFont();
            bold.setBold(true);
            XSSFFont big = book.createFont();
            big.setBold(true);
            big.setFontHeightInPoints((short) 14);
            XSSFFont grey = book.createFont();
            grey.setColor(IndexedColors.GREY_50_PERCENT.getIndex());
            grey.setFontHeightInPoints((short) 9);
            CellStyle title = book.createCellStyle();
            title.setFont(big);
            CellStyle note = book.createCellStyle();
            note.setFont(grey);
            CellStyle head = book.createCellStyle();
            head.setFont(bold);
            head.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex());
            head.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            head.setBorderBottom(BorderStyle.THIN);
            head.setWrapText(true);
            CellStyle headRight = book.createCellStyle();
            headRight.cloneStyleFrom(head);
            headRight.setAlignment(HorizontalAlignment.RIGHT);
            // [row, totals] x [text, money, number, percent, date]
            String[] formats = {null, "#,##0.00;(#,##0.00);\"-\"", "#,##0", "0.00\"%\"", "yyyy-mm-dd"};
            CellStyle[][] st = new CellStyle[2][formats.length];
            for (int k = 0; k < 2; k++) {
                for (int f = 0; f < formats.length; f++) {
                    CellStyle s = book.createCellStyle();
                    if (formats[f] != null) s.setDataFormat(df.getFormat(formats[f]));
                    if (k == 1) {
                        s.setFont(bold);
                        s.setBorderTop(BorderStyle.DOUBLE);
                        s.setFillForegroundColor(IndexedColors.PALE_BLUE.getIndex());
                        s.setFillPattern(FillPatternType.SOLID_FOREGROUND);
                    }
                    st[k][f] = s;
                }
            }

            for (Section sec : sections) {
            Table t = sec.table();
            XSSFSheet sheet = book.createSheet(org.apache.poi.ss.util.WorkbookUtil.createSafeSheetName(sec.title()));
            List<Column> cols = t.columns();
            List<String> lines = new java.util.ArrayList<>();
            if (sections.size() > 1) lines.add(sec.title());
            lines.addAll(hd.lines());
            int at = ReportFiles.heading(sheet, cols.size(), h, hd.title(), lines, title, note);
            int headRow = at;
            Row hr = sheet.createRow(at++);
            for (int c = 0; c < cols.size(); c++) text(hr, c, cols.get(c).label(), right(cols.get(c)) ? headRight : head);
            for (List<Object> r : t.rows()) write(sheet.createRow(at++), cols, r, st[0]);
            int last = at - 1;
            if (t.totals() != null) write(sheet.createRow(at++), cols, t.totals(), st[1]);
            String foot = t.note() != null && !t.note().isBlank() ? t.note() : sections.size() == 1 ? hd.note() : null;
            if (foot != null && !foot.isBlank()) text(sheet.createRow(++at), 0, foot, note);

            sheet.createFreezePane(0, headRow + 1);
            if (last > headRow) sheet.setAutoFilter(new CellRangeAddress(headRow, last, 0, cols.size() - 1));
            for (int c = 0; c < cols.size(); c++) sheet.setColumnWidth(c, (switch (cols.get(c).type()) { case "money" -> 17; case "date" -> 12; case "number", "percent" -> 11; default -> 30; }) * 256);
            sheet.getPrintSetup().setLandscape(true);
            sheet.getPrintSetup().setPaperSize(PrintSetup.LEGAL_PAPERSIZE);
            sheet.setFitToPage(true);
            sheet.getPrintSetup().setFitWidth((short) 1);
            sheet.getPrintSetup().setFitHeight((short) 0);
            sheet.setRepeatingRows(new CellRangeAddress(headRow, headRow, -1, -1));
            }
            book.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static void text(Row row, int c, String s, CellStyle style) {
        Cell cell = row.createCell(c);
        cell.setCellValue(s);
        cell.setCellStyle(style);
    }

    /** One row by the column types: numbers as numbers, an ISO date as a date, anything else (a label in a totals row) as text. */
    private static void write(Row row, List<Column> cols, List<Object> values, CellStyle[] st) {
        for (int c = 0; c < cols.size(); c++) {
            Object v = c < values.size() ? values.get(c) : null;
            Cell cell = row.createCell(c);
            String type = cols.get(c).type();
            int f = switch (type) { case "money" -> 1; case "number" -> 2; case "percent" -> 3; case "date" -> 4; default -> 0; };
            cell.setCellStyle(st[f]);
            if (v == null) continue;
            if (v instanceof Number n && f != 0) cell.setCellValue(n.doubleValue());
            else if (f == 4 && v instanceof String s && s.matches("\\d{4}-\\d{2}-\\d{2}")) cell.setCellValue(LocalDate.parse(s));
            else {
                cell.setCellValue(v.toString());
                cell.setCellStyle(st[0]);
            }
        }
    }

    // ---- PDF --------------------------------------------------------------------------------------------------------------------

    private static final float MARGIN = 28f, PAD = 2f, SIZE = 7f;
    private static final Color TOTAL_FILL = new Color(0xE3, 0xEC, 0xF8), HEAD_FILL = new Color(0xDD, 0xDF, 0xE4), MUTED = new Color(0x63, 0x63, 0x66),
        RULE = new Color(0xD8, 0xD8, 0xDC);
    private static final ThreadLocal<DecimalFormat> MONEY = ThreadLocal.withInitial(() -> new DecimalFormat("#,##0.00;(#,##0.00)", DecimalFormatSymbols.getInstance(Locale.US)));
    private static final ThreadLocal<DecimalFormat> WHOLE = ThreadLocal.withInitial(() -> new DecimalFormat("#,##0.##", DecimalFormatSymbols.getInstance(Locale.US)));

    /** A cell as the screen writes it: amounts with two decimals (a dash for zero), counts grouped, percents with a sign. */
    static String shown(Column c, Object v) {
        if (v == null) return "";
        if (!(v instanceof Number n)) return v.toString();
        return switch (c.type()) {
            case "money" -> new BigDecimal(n.toString()).signum() == 0 ? "-" : MONEY.get().format(n);
            case "percent" -> new BigDecimal(n.toString()).setScale(2, java.math.RoundingMode.HALF_UP).toPlainString() + "%";
            default -> WHOLE.get().format(n);
        };
    }

    public static byte[] pdf(Table t, Heading hd, Letterhead h) {
        return pdf(List.of(new Section("", t)), hd, h);
    }

    /** A PDF with the sections one after another, each under its name (when there are several); the heading once, at the top. */
    public static byte[] pdf(List<Section> sections, Heading hd, Letterhead h) {
        try {
            BaseFont regular = BaseFont.createFont(BaseFont.HELVETICA, BaseFont.WINANSI, false);
            BaseFont boldFace = BaseFont.createFont(BaseFont.HELVETICA_BOLD, BaseFont.WINANSI, false);
            Font f = new Font(regular, SIZE), fb = new Font(boldFace, SIZE);

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            Document doc = new Document(PageSize.LEGAL.rotate(), MARGIN, MARGIN, MARGIN, MARGIN + 14);
            PdfWriter writer = PdfWriter.getInstance(doc, out);
            writer.setPageEvent(new ReportFiles.Footer(regular, hd.footer(), MARGIN, MUTED));
            doc.addTitle(hd.title());
            doc.addCreator("Coop Platform");
            doc.open();
            ReportFiles.heading(doc, h, hd.title(), hd.lines(), regular, boldFace, MUTED);
            for (Section sec : sections) {
            Table t = sec.table();
            if (sections.size() > 1) {
                Paragraph st = new Paragraph(sec.title(), new Font(boldFace, 9.5f));
                st.setSpacingBefore(10);
                st.setSpacingAfter(4);
                doc.add(st);
            }
            List<Column> cols = t.columns();
            // each column as wide as its longest text (heading included), within limits, so a narrow report does not stretch and a wide one still fits
            float[] widths = new float[cols.size()];
            for (int c = 0; c < cols.size(); c++) {
                float w = boldFace.getWidthPoint(cols.get(c).label(), SIZE);
                for (List<Object> r : t.rows()) w = Math.max(w, regular.getWidthPoint(shown(cols.get(c), c < r.size() ? r.get(c) : null), SIZE));
                if (t.totals() != null) w = Math.max(w, boldFace.getWidthPoint(shown(cols.get(c), c < t.totals().size() ? t.totals().get(c) : null), SIZE));
                widths[c] = Math.max(30, Math.min(220, w)) + 2 * PAD + 2;
            }

            PdfPTable table = new PdfPTable(widths);
            float sum = 0;
            for (float w : widths) sum += w;
            table.setTotalWidth(Math.min(sum, doc.getPageSize().getWidth() - 2 * MARGIN));
            table.setLockedWidth(true);
            table.setHeaderRows(1);
            table.setComplete(false);
            for (Column c : cols) {
                PdfPCell hc = cell(c.label(), fb, right(c));
                hc.setBackgroundColor(HEAD_FILL);
                hc.setBorderWidthBottom(0.75f);
                table.addCell(hc);
            }
            int count = 0;
            for (List<Object> r : t.rows()) {
                for (int c = 0; c < cols.size(); c++) table.addCell(cell(shown(cols.get(c), c < r.size() ? r.get(c) : null), f, right(cols.get(c))));
                if (++count % 400 == 0) doc.add(table); // hand finished rows to the page so a long report does not stay in memory
            }
            if (t.totals() != null) {
                for (int c = 0; c < cols.size(); c++) {
                    PdfPCell tc = cell(shown(cols.get(c), c < t.totals().size() ? t.totals().get(c) : null), fb, right(cols.get(c)));
                    tc.setBackgroundColor(TOTAL_FILL);
                    tc.setBorderWidthTop(1f);
                    tc.setBorderColorTop(Color.DARK_GRAY);
                    table.addCell(tc);
                }
            }
            if (t.rows().isEmpty()) {
                PdfPCell none = cell("Nothing to show for these choices.", f, false);
                none.setColspan(cols.size());
                table.addCell(none);
            }
            table.setComplete(true);
            doc.add(table);
            if (t.note() != null && !t.note().isBlank()) note(doc, t.note(), regular);
            }
            if (sections.size() > 1 && hd.note() != null && !hd.note().isBlank()) note(doc, hd.note(), regular);
            doc.close();
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } catch (DocumentException e) {
            throw new IllegalStateException("The PDF could not be made: " + e.getMessage(), e);
        }
    }

    private static void note(Document doc, String text, BaseFont regular) throws DocumentException {
        Paragraph n = new Paragraph(text, new Font(regular, 7, Font.NORMAL, MUTED));
        n.setSpacingBefore(6);
        doc.add(n);
    }

    private static PdfPCell cell(String s, Font font, boolean right) {
        PdfPCell c = new PdfPCell(new Phrase(s, font));
        c.setHorizontalAlignment(right ? Element.ALIGN_RIGHT : Element.ALIGN_LEFT);
        c.setPadding(PAD);
        c.setBorderWidth(0);
        c.setBorderWidthBottom(0.25f);
        c.setBorderColorBottom(RULE);
        return c;
    }
}

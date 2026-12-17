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
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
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
import ph.coop.core.report.TransactionListingController.Line;

/**
 * The transaction listing as files, grouped as the report window shows it (the same nesting and order as {@code reports/listing.ts}): an Excel workbook (numbers stay
 * numbers, the groups fold with Excel's outline buttons, the header row stays in view) and a PDF on legal paper, landscape (the header repeats, page x of y at the foot).
 * No database here.
 */
final class TransactionListingDocuments {

    private TransactionListingDocuments() {}

    /** How the window shows the run: its title, groupings (keys, then their names) and whether lines or only totals. */
    record View(String title, List<String> groupBy, List<String> groupLabels, boolean totalsOnly, boolean explanation, String note, String ranBy, String ranAt) {}

    /** One row of the grouped listing: a group with its totals, a ledger line, or the total. */
    record Item(String kind, int level, String label, int count, BigDecimal debit, BigDecimal credit, Line line) {}

    /** Groups in natural order (numbers by value, then text without case), lines in the server's order, the total last; totals only drops the lines. */
    static List<Item> rows(List<Line> lines, List<String> groupBy, boolean totalsOnly) {
        List<Item> out = new ArrayList<>();
        build(lines, groupBy, 0, totalsOnly, out);
        out.add(sum("total", 0, "Total", lines));
        return out;
    }

    private static void build(List<Line> lines, List<String> keys, int level, boolean totalsOnly, List<Item> out) {
        if (keys.isEmpty()) {
            if (!totalsOnly) for (Line l : lines) out.add(new Item("line", level, "", 1, l.debit(), l.credit(), l));
            return;
        }
        Map<String, List<Line>> groups = new LinkedHashMap<>();
        for (Line l : lines) groups.computeIfAbsent(l.by().getOrDefault(keys.get(0), "–"), (k) -> new ArrayList<>()).add(l);
        List<String> values = new ArrayList<>(groups.keySet());
        values.sort(NATURAL);
        for (String v : values) {
            out.add(sum("group", level, v, groups.get(v)));
            build(groups.get(v), keys.subList(1, keys.size()), level + 1, totalsOnly, out);
        }
    }

    private static Item sum(String kind, int level, String label, List<Line> lines) {
        BigDecimal d = BigDecimal.ZERO, c = BigDecimal.ZERO;
        for (Line l : lines) {
            d = d.add(l.debit());
            c = c.add(l.credit());
        }
        return new Item(kind, level, label, lines.size(), d, c, null);
    }

    /** As the screen's localeCompare with numeric: runs of digits compare by value, the rest without case. */
    static final Comparator<String> NATURAL = (a, b) -> {
        int i = 0, j = 0;
        while (i < a.length() && j < b.length()) {
            char x = a.charAt(i), y = b.charAt(j);
            if (Character.isDigit(x) && Character.isDigit(y)) {
                int si = i, sj = j;
                while (i < a.length() && Character.isDigit(a.charAt(i))) i++;
                while (j < b.length() && Character.isDigit(b.charAt(j))) j++;
                int cmp = new java.math.BigInteger(a.substring(si, i)).compareTo(new java.math.BigInteger(b.substring(sj, j)));
                if (cmp != 0) return cmp;
            } else {
                int cmp = Character.compare(Character.toLowerCase(x), Character.toLowerCase(y));
                if (cmp != 0) return cmp;
                i++;
                j++;
            }
        }
        return Integer.compare(a.length() - i, b.length() - j);
    };

    /** The headings: a line's columns, or with totals only the group, its line count and the amounts. */
    private static List<String> heads(View v) {
        if (v.totalsOnly()) return List.of(v.groupLabels().isEmpty() ? "Lines" : String.join(" › ", v.groupLabels()), "Lines", "Debit", "Credit");
        List<String> h = new ArrayList<>(List.of("Date", "Type", "Ctrl no.", "Member", "GL account"));
        if (v.explanation()) h.add("Explanation");
        h.addAll(List.of("Debit", "Credit", "Tag", "Encoded / approved / posted"));
        return h;
    }

    /** A line's cells, in the order of {@link #heads}. */
    private static List<Object> cells(View v, Line l) {
        List<Object> c = new ArrayList<>(List.of(l.date(), l.type(), l.ctl(), l.member(), l.account()));
        if (v.explanation()) c.add(l.explanation());
        c.addAll(List.of(l.debit(), l.credit(), l.tag(), l.people()));
        return c;
    }

    private static String groupText(View v, Item r) {
        return r.kind().equals("line") || v.totalsOnly() ? r.label() : r.label() + "  ·  " + r.count() + (r.count() == 1 ? " line" : " lines");
    }

    // ---- Excel ------------------------------------------------------------------------------------------------------------------

    static byte[] xlsx(List<Item> rows, View v, Letterhead h) {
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
            CellStyle headRight = book.createCellStyle();
            headRight.cloneStyleFrom(head);
            headRight.setAlignment(HorizontalAlignment.RIGHT);
            // [line, group at level 0, deeper group, total] x [text, money, count]
            CellStyle[][] st = new CellStyle[4][3];
            for (int k = 0; k < 4; k++) {
                for (int t = 0; t < 3; t++) {
                    CellStyle s = book.createCellStyle();
                    if (k > 0) s.setFont(bold);
                    if (k == 1) {
                        s.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex());
                        s.setFillPattern(FillPatternType.SOLID_FOREGROUND);
                    }
                    if (k == 3) {
                        s.setBorderTop(BorderStyle.DOUBLE);
                        s.setFillForegroundColor(IndexedColors.PALE_BLUE.getIndex());
                        s.setFillPattern(FillPatternType.SOLID_FOREGROUND);
                    }
                    if (t == 1) s.setDataFormat(df.getFormat("#,##0.00;(#,##0.00);\"-\""));
                    if (t == 2) s.setDataFormat(df.getFormat("#,##0"));
                    st[k][t] = s;
                }
            }

            XSSFSheet sheet = book.createSheet("Transactions");
            List<String> heads = heads(v);
            int debitCol = heads.indexOf("Debit"), at = 0;
            // the letterhead, title and run lines are centred across the table's width (each merged over its columns); the table keeps its own alignment
            title.setAlignment(HorizontalAlignment.CENTER);
            note.setAlignment(HorizontalAlignment.CENTER);
            List<String[]> top = new ArrayList<>();
            top.add(new String[] {h.coopName(), "title"});
            if (!h.officeName().isBlank() || !h.address().isBlank()) top.add(new String[] {join(h.officeName(), h.address()), "note"});
            top.add(new String[] {v.title(), "title"});
            top.add(new String[] {v.note(), "note"});
            top.add(new String[] {"Run by " + v.ranBy() + " on " + v.ranAt(), "note"});
            for (String[] line : top) {
                text(sheet.createRow(at), 0, line[0], line[1].equals("title") ? title : note);
                if (heads.size() > 1) sheet.addMergedRegion(new CellRangeAddress(at, at, 0, heads.size() - 1));
                at++;
            }
            at++;
            int headRow = at;
            Row hr = sheet.createRow(at++);
            for (int c = 0; c < heads.size(); c++) text(hr, c, heads.get(c), c >= debitCol && c <= debitCol + 1 || v.totalsOnly() && c == 1 ? headRight : head);

            List<int[]> open = new ArrayList<>(); // [first row inside, level] of each open group
            for (Item r : rows) {
                while (!open.isEmpty() && (r.kind().equals("total") || !r.kind().equals("line") && open.get(open.size() - 1)[1] >= r.level())) {
                    int[] g = open.remove(open.size() - 1);
                    if (at - 1 >= g[0]) sheet.groupRow(g[0], at - 1);
                }
                Row row = sheet.createRow(at);
                int k = switch (r.kind()) { case "line" -> 0; case "total" -> 3; default -> r.level() == 0 ? 1 : 2; };
                if (r.line() != null) {
                    List<Object> cells = cells(v, r.line());
                    for (int c = 0; c < cells.size(); c++) put(row, c, cells.get(c), st[k]);
                } else {
                    for (int c = 0; c < heads.size(); c++) put(row, c, null, st[k]);
                    put(row, 0, "  ".repeat(r.level()) + groupText(v, r), st[k]);
                    if (v.totalsOnly()) put(row, 1, r.count(), st[k]);
                    put(row, debitCol, r.debit(), st[k]);
                    put(row, debitCol + 1, r.credit(), st[k]);
                }
                if (r.kind().equals("group")) open.add(new int[] {at + 1, r.level()});
                at++;
            }
            sheet.setRowSumsBelow(false); // a group's total is on the row above what it holds
            sheet.createFreezePane(0, headRow + 1);
            for (int c = 0; c < heads.size(); c++) {
                String hd = heads.get(c);
                int w = switch (hd) { case "Debit", "Credit" -> 16; case "Date", "Ctrl no.", "Lines" -> 11; case "Tag" -> 14; case "Explanation" -> 40; default -> 28; };
                sheet.setColumnWidth(c, (c == 0 && v.totalsOnly() ? 60 : w) * 256);
            }
            sheet.getPrintSetup().setLandscape(true);
            sheet.getPrintSetup().setPaperSize(PrintSetup.LEGAL_PAPERSIZE);
            sheet.setFitToPage(true);
            sheet.getPrintSetup().setFitWidth((short) 1);
            sheet.getPrintSetup().setFitHeight((short) 0);
            sheet.setRepeatingRows(new CellRangeAddress(headRow, headRow, -1, -1));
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

    /** A cell by its value: money with two decimals, whole numbers as counts, the rest as text. */
    private static void put(Row row, int c, Object v, CellStyle[] st) {
        Cell cell = row.getCell(c) == null ? row.createCell(c) : row.getCell(c);
        if (v instanceof BigDecimal b) {
            cell.setCellValue(b.doubleValue());
            cell.setCellStyle(st[1]);
        } else if (v instanceof Number n) {
            cell.setCellValue(n.doubleValue());
            cell.setCellStyle(st[2]);
        } else {
            if (v != null) cell.setCellValue(v.toString());
            cell.setCellStyle(st[0]);
        }
    }

    private static String join(String... parts) {
        List<String> out = new ArrayList<>();
        for (String p : parts) if (p != null && !p.isBlank()) out.add(p);
        return String.join(" · ", out);
    }

    // ---- PDF --------------------------------------------------------------------------------------------------------------------

    private static final float MARGIN = 28f, PAD = 2f, SIZE = 7f;
    private static final Color GROUP_FILL = new Color(0xEE, 0xEF, 0xF2), TOTAL_FILL = new Color(0xE3, 0xEC, 0xF8), HEAD_FILL = new Color(0xDD, 0xDF, 0xE4),
        MUTED = new Color(0x63, 0x63, 0x66), RULE = new Color(0xD8, 0xD8, 0xDC);
    private static final ThreadLocal<DecimalFormat> MONEY = ThreadLocal.withInitial(() -> new DecimalFormat("#,##0.00;(#,##0.00)", DecimalFormatSymbols.getInstance(Locale.US)));

    static byte[] pdf(List<Item> rows, View v, Letterhead h) {
        try {
            BaseFont regular = BaseFont.createFont(BaseFont.HELVETICA, BaseFont.WINANSI, false);
            BaseFont boldFace = BaseFont.createFont(BaseFont.HELVETICA_BOLD, BaseFont.WINANSI, false);
            Font f = new Font(regular, SIZE), fb = new Font(boldFace, SIZE);
            List<String> heads = heads(v);
            int debitCol = heads.indexOf("Debit");
            float[] widths = new float[heads.size()];
            for (int c = 0; c < heads.size(); c++) {
                widths[c] = switch (heads.get(c)) { case "Debit", "Credit" -> 9; case "Date", "Ctrl no.", "Lines" -> 6.5f; case "Tag" -> 8; case "Explanation" -> 20; case "Type" -> 13; default -> 15; };
                if (c == 0 && v.totalsOnly()) widths[c] = 40;
            }

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            Document doc = new Document(PageSize.LEGAL.rotate(), MARGIN, MARGIN, MARGIN, MARGIN + 14);
            PdfWriter writer = PdfWriter.getInstance(doc, out);
            writer.setPageEvent(new ReportFiles.Footer(regular, v.title() + " · " + v.note() + " · run by " + v.ranBy() + " on " + v.ranAt(), MARGIN, MUTED));
            doc.addTitle(v.title());
            doc.addCreator("Coop Platform");
            doc.open();
            // the letterhead, title and run lines are centred; the table keeps its own alignment
            Paragraph coop = new Paragraph(h.coopName(), new Font(boldFace, 13));
            coop.setAlignment(Element.ALIGN_CENTER);
            doc.add(coop);
            String office = join(h.officeName(), h.address());
            if (!office.isBlank()) {
                Paragraph o = new Paragraph(office, new Font(regular, 8, Font.NORMAL, MUTED));
                o.setAlignment(Element.ALIGN_CENTER);
                doc.add(o);
            }
            Paragraph t = new Paragraph(v.title().toUpperCase(Locale.ROOT), new Font(boldFace, 12));
            t.setAlignment(Element.ALIGN_CENTER);
            t.setSpacingBefore(6);
            doc.add(t);
            Paragraph n = new Paragraph(v.note() + "\nRun by " + v.ranBy() + " on " + v.ranAt(), new Font(regular, 7.5f, Font.NORMAL, MUTED));
            n.setAlignment(Element.ALIGN_CENTER);
            n.setSpacingAfter(6);
            doc.add(n);

            PdfPTable table = new PdfPTable(widths);
            table.setWidthPercentage(100);
            table.setHeaderRows(1);
            table.setComplete(false);
            for (int c = 0; c < heads.size(); c++) {
                PdfPCell hc = cell(heads.get(c), fb, c >= debitCol && c <= debitCol + 1 || v.totalsOnly() && c == 1);
                hc.setBackgroundColor(HEAD_FILL);
                hc.setBorderWidthBottom(0.75f);
                table.addCell(hc);
            }
            int count = 0;
            for (Item r : rows) {
                Color fill = r.kind().equals("total") ? TOTAL_FILL : r.kind().equals("group") && r.level() == 0 ? GROUP_FILL : null;
                Font font = r.kind().equals("line") ? f : fb;
                List<PdfPCell> cs = new ArrayList<>();
                if (r.line() != null) {
                    for (Object o : cells(v, r.line())) cs.add(cell(o instanceof BigDecimal b ? money(b) : String.valueOf(o), f, o instanceof Number));
                } else {
                    PdfPCell name = cell(groupText(v, r), font, false);
                    name.setPaddingLeft(PAD + r.level() * SIZE * 1.4f);
                    name.setColspan(v.totalsOnly() ? 1 : debitCol);
                    cs.add(name);
                    if (v.totalsOnly()) cs.add(cell(String.valueOf(r.count()), font, true));
                    cs.add(cell(money(r.debit()), font, true));
                    cs.add(cell(money(r.credit()), font, true));
                    if (!v.totalsOnly()) {
                        PdfPCell rest = cell("", font, false);
                        rest.setColspan(heads.size() - debitCol - 2);
                        cs.add(rest);
                    }
                }
                for (PdfPCell c : cs) {
                    if (fill != null) c.setBackgroundColor(fill);
                    if (r.kind().equals("total")) {
                        c.setBorderWidthTop(1f);
                        c.setBorderColorTop(Color.DARK_GRAY);
                    }
                    table.addCell(c);
                }
                if (++count % 400 == 0) doc.add(table); // hand finished rows to the page so a long run does not stay in memory
            }
            table.setComplete(true);
            doc.add(table);
            doc.close();
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } catch (DocumentException e) {
            throw new IllegalStateException("The PDF could not be made: " + e.getMessage(), e);
        }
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

    private static String money(BigDecimal b) {
        return b.signum() == 0 ? "-" : MONEY.get().format(b);
    }
}

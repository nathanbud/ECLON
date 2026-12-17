package ph.coop.core.report;

import com.lowagie.text.Document;
import com.lowagie.text.DocumentException;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.Paragraph;
import com.lowagie.text.pdf.BaseFont;
import com.lowagie.text.pdf.PdfContentByte;
import com.lowagie.text.pdf.PdfPageEventHelper;
import com.lowagie.text.pdf.PdfTemplate;
import com.lowagie.text.pdf.PdfWriter;
import java.awt.Color;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.springframework.jdbc.core.JdbcTemplate;
import ph.coop.core.db.Db;
import ph.coop.core.db.HomeBranch;

/**
 * What the report files (Excel, PDF) share: the letterhead read from the database, the centred heading above the table (letterhead, title and the lines
 * about the run), and the PDF's foot with the run and page x of y.
 */
public final class ReportFiles {

    private ReportFiles() {}

    /** The letterhead: the cooperative's name and the office's name and address. */
    public record Letterhead(String coopName, String officeName, String address) {}

    /** The cooperative's name (report header or branding, else the office's acronym) and the home office's name and address. */
    public static Letterhead letterhead(JdbcTemplate jdbc, Db db) {
        String coop = null;
        for (String[] src : new String[][] {{"coopsystem_report_header", "SELECT coop_name FROM coopsystem_report_header"}, {"ecis_branding", "SELECT coop_name FROM ecis_branding"}}) {
            if (coop != null || !db.tableExists(src[0])) continue;
            List<String> n = jdbc.query(src[1], (rs, i) -> rs.getString(1));
            if (!n.isEmpty() && n.get(0) != null && !n.get(0).isBlank()) coop = n.get(0).trim();
        }
        List<String[]> office = jdbc.query("SELECT BranchesDesc, Address, ACRONYM FROM branches WHERE BranchesID = ?",
            (rs, i) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)}, HomeBranch.code());
        String[] o = office.isEmpty() ? new String[3] : office.get(0);
        if (coop == null) coop = o[2] == null || o[2].isBlank() ? "Cooperative" : o[2].trim();
        return new Letterhead(coop, o[0] == null ? "" : o[0].trim(), o[1] == null ? "" : o[1].trim());
    }

    private static final org.springframework.http.MediaType XLSX = org.springframework.http.MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    /**
     * Hands a report file to the person who asked: writes it to the export log ({@code ecis_data_export}) and the audit log ({@code report.export}, with the
     * choices in {@code detail}), and returns it as a download named {@code <id>.<kind>}.
     */
    public static org.springframework.http.ResponseEntity<byte[]> send(JdbcTemplate jdbc, java.time.Clock clock, String username, String id, String title, String kind,
                                                                       int rows, String detail, byte[] bytes) {
        jdbc.update("INSERT INTO ecis_data_export (at, username, export_type, subject, row_count, purpose) VALUES (?, ?, 'REPORT', ?, ?, ?)",
            java.sql.Timestamp.valueOf(java.time.LocalDateTime.now(clock)), username, title, rows, title + " (" + kind + ")");
        ph.coop.core.audit.AuditLog.write(jdbc, username, "report.export", "report", id, null, kind + ": " + detail + " -> " + rows + " rows", null);
        return org.springframework.http.ResponseEntity.ok().contentType(kind.equals("pdf") ? org.springframework.http.MediaType.APPLICATION_PDF : XLSX)
            .header("Content-Disposition", "attachment; filename=\"" + id + "." + kind + "\"").body(bytes);
    }

    /** The letterhead's lines under the cooperative's name: the office and its address, or nothing. */
    static String office(Letterhead h) {
        List<String> out = new ArrayList<>();
        for (String p : new String[] {h.officeName(), h.address()}) if (p != null && !p.isBlank()) out.add(p);
        return String.join(" · ", out);
    }

    /**
     * Writes the centred heading at the top of a sheet: the cooperative, its office, the title, then each line about the run, each merged across the table's
     * {@code width} columns. Returns the next free row (one blank row is left before the table).
     */
    public static int heading(XSSFSheet sheet, int width, Letterhead h, String title, List<String> lines, CellStyle titleStyle, CellStyle noteStyle) {
        titleStyle.setAlignment(HorizontalAlignment.CENTER);
        noteStyle.setAlignment(HorizontalAlignment.CENTER);
        List<Object[]> top = new ArrayList<>();
        top.add(new Object[] {h.coopName(), titleStyle});
        if (!office(h).isBlank()) top.add(new Object[] {office(h), noteStyle});
        top.add(new Object[] {title, titleStyle});
        for (String l : lines) if (l != null && !l.isBlank()) top.add(new Object[] {l, noteStyle});
        int at = 0;
        for (Object[] line : top) {
            var cell = sheet.createRow(at).createCell(0);
            cell.setCellValue((String) line[0]);
            cell.setCellStyle((CellStyle) line[1]);
            if (width > 1) sheet.addMergedRegion(new CellRangeAddress(at, at, 0, width - 1));
            at++;
        }
        return at + 1;
    }

    /** Adds the centred heading at the top of a PDF: the cooperative, its office, the title in capitals, then the lines about the run. */
    public static void heading(Document doc, Letterhead h, String title, List<String> lines, BaseFont regular, BaseFont bold, Color muted) throws DocumentException {
        Paragraph coop = new Paragraph(h.coopName(), new Font(bold, 13));
        coop.setAlignment(Element.ALIGN_CENTER);
        doc.add(coop);
        if (!office(h).isBlank()) {
            Paragraph o = new Paragraph(office(h), new Font(regular, 8, Font.NORMAL, muted));
            o.setAlignment(Element.ALIGN_CENTER);
            doc.add(o);
        }
        Paragraph t = new Paragraph(title.toUpperCase(Locale.ROOT), new Font(bold, 12));
        t.setAlignment(Element.ALIGN_CENTER);
        t.setSpacingBefore(6);
        doc.add(t);
        Paragraph n = new Paragraph(String.join("\n", lines.stream().filter((l) -> l != null && !l.isBlank()).toList()), new Font(regular, 7.5f, Font.NORMAL, muted));
        n.setAlignment(Element.ALIGN_CENTER);
        n.setSpacingAfter(6);
        doc.add(n);
    }

    /** Page x of y and a line about the run at the foot of every page. */
    public static final class Footer extends PdfPageEventHelper {
        private final BaseFont font;
        private final String text;
        private final float margin;
        private final Color colour;
        private PdfTemplate totalPages;

        public Footer(BaseFont font, String text, float margin, Color colour) {
            this.font = font;
            this.text = text;
            this.margin = margin;
            this.colour = colour;
        }

        @Override
        public void onOpenDocument(PdfWriter writer, Document document) {
            totalPages = writer.getDirectContent().createTemplate(40, 10);
        }

        @Override
        public void onEndPage(PdfWriter writer, Document document) {
            PdfContentByte cb = writer.getDirectContent();
            float y = margin - 6;
            cb.beginText();
            cb.setFontAndSize(font, 7);
            cb.setColorFill(colour);
            cb.showTextAligned(Element.ALIGN_LEFT, text, margin, y, 0);
            float right = document.getPageSize().getWidth() - margin - 20;
            cb.showTextAligned(Element.ALIGN_RIGHT, "Page " + writer.getPageNumber() + " of ", right, y, 0);
            cb.endText();
            cb.addTemplate(totalPages, right, y);
        }

        @Override
        public void onCloseDocument(PdfWriter writer, Document document) {
            totalPages.beginText();
            totalPages.setFontAndSize(font, 7);
            totalPages.setColorFill(colour);
            totalPages.showText(String.valueOf(writer.getPageNumber() - 1));
            totalPages.endText();
        }
    }
}

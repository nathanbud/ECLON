package ph.coop.core.report;

import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.pdf.BaseFont;
import com.lowagie.text.pdf.PdfContentByte;
import com.lowagie.text.pdf.PdfPageEventHelper;
import com.lowagie.text.pdf.PdfTemplate;
import com.lowagie.text.pdf.PdfWriter;
import java.awt.Color;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import ph.coop.core.db.Db;
import ph.coop.core.db.HomeBranch;

/** What the report files (Excel, PDF) share: the letterhead read from the database, and the PDF's foot with the run and page x of y. */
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

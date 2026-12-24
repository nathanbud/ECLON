package ph.coop.cic.imports;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;

/** Reads a sheet of an Excel workbook or a CSV file into rows of text keyed by the header ({@link Columns#key}). Dates in Excel cells become yyyy-mm-dd. */
public final class Sheets {

    /** One row: its number as the person sees it in Excel (the header is row 1) and its values. */
    public record Row_(int number, Map<String, String> values) {}

    /** A sheet: the headers as found (keyed) and the rows that are not empty. */
    public record Table(List<String> headers, List<Row_> rows) {}

    public static final class Unreadable extends IllegalArgumentException {
        public Unreadable(String message) { super(message); }
    }

    private Sheets() {}

    // ---- Excel ------------------------------------------------------------------------------------------------------

    /** The first sheet of an .xlsx workbook, whatever its name: for the loan ledger's uploads (payments, schedules), which have one sheet. */
    public static Table firstSheet(byte[] data) {
        try (Workbook wb = WorkbookFactory.create(new ByteArrayInputStream(data))) {
            if (wb.getNumberOfSheets() == 0) throw new Unreadable("The workbook has no sheet. Nothing was saved.");
            return sheet(wb.getSheetAt(0), new DataFormatter());
        } catch (IOException | RuntimeException e) {
            if (e instanceof Unreadable u) throw u;
            throw new Unreadable("The file could not be read as an Excel workbook (.xlsx). Save it from Excel as .xlsx, or use a CSV file. Nothing was saved.");
        }
    }

    /** The named sheets of an .xlsx workbook; a sheet is found by name without regard to case ("Borrowers", "borrowers"). */
    public static Map<String, Table> workbook(byte[] data, List<String> names) {
        Map<String, Table> out = new LinkedHashMap<>();
        try (Workbook wb = WorkbookFactory.create(new ByteArrayInputStream(data))) {
            DataFormatter fmt = new DataFormatter();
            for (String name : names) {
                Sheet found = null;
                for (Sheet s : wb) if (s.getSheetName().trim().equalsIgnoreCase(name)) found = s;
                if (found == null) throw new Unreadable("The workbook has no sheet named " + name + ". Use the template: it has the sheets Borrowers and Loans. Nothing was imported.");
                out.put(name, sheet(found, fmt));
            }
        } catch (IOException | RuntimeException e) {
            if (e instanceof Unreadable u) throw u;
            throw new Unreadable("The file could not be read as an Excel workbook (.xlsx). Save it from Excel as .xlsx, or import two CSV files. Nothing was imported.");
        }
        return out;
    }

    private static Table sheet(Sheet s, DataFormatter fmt) {
        Row head = s.getRow(s.getFirstRowNum());
        if (head == null) return new Table(List.of(), List.of());
        List<String> headers = new ArrayList<>();
        for (int c = 0; c < head.getLastCellNum(); c++) headers.add(Columns.key(text(head.getCell(c), fmt)));
        List<Row_> rows = new ArrayList<>();
        for (int r = head.getRowNum() + 1; r <= s.getLastRowNum(); r++) {
            Row row = s.getRow(r);
            if (row == null) continue;
            Map<String, String> v = new LinkedHashMap<>();
            boolean any = false;
            for (int c = 0; c < headers.size(); c++) {
                String t = text(row.getCell(c), fmt);
                if (!t.isEmpty()) any = true;
                if (!headers.get(c).isEmpty()) v.put(headers.get(c), t);
            }
            if (any) rows.add(new Row_(r + 1, v));
        }
        return new Table(headers, rows);
    }

    private static String text(Cell c, DataFormatter fmt) {
        if (c == null) return "";
        CellType t = c.getCellType() == CellType.FORMULA ? c.getCachedFormulaResultType() : c.getCellType();
        if (t == CellType.NUMERIC) {
            if (DateUtil.isCellDateFormatted(c)) {
                return c.getLocalDateTimeCellValue().toLocalDate().toString();
            }
            return BigDecimal.valueOf(c.getNumericCellValue()).stripTrailingZeros().toPlainString();
        }
        if (t == CellType.BOOLEAN) return Boolean.toString(c.getBooleanCellValue());
        if (t == CellType.STRING) return c.getStringCellValue().trim();
        return fmt.formatCellValue(c).trim();
    }

    // ---- CSV --------------------------------------------------------------------------------------------------------

    /** A CSV file (comma separated, fields in double quotes when they hold a comma, quote or line break; UTF-8, a byte order mark allowed). */
    public static Table csv(byte[] data) {
        String text = new String(data, StandardCharsets.UTF_8);
        if (text.startsWith("﻿")) text = text.substring(1);
        List<List<String>> lines = parseCsv(text);
        if (lines.isEmpty()) return new Table(List.of(), List.of());
        List<String> headers = lines.get(0).stream().map(Columns::key).toList();
        List<Row_> rows = new ArrayList<>();
        for (int i = 1; i < lines.size(); i++) {
            List<String> f = lines.get(i);
            if (f.stream().allMatch(String::isBlank)) continue;
            Map<String, String> v = new LinkedHashMap<>();
            for (int c = 0; c < headers.size(); c++) if (!headers.get(c).isEmpty()) v.put(headers.get(c), c < f.size() ? f.get(c).trim() : "");
            rows.add(new Row_(i + 1, v));
        }
        return new Table(headers, rows);
    }

    static List<List<String>> parseCsv(String text) {
        List<List<String>> out = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder f = new StringBuilder();
        boolean quoted = false, any = false;
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (quoted) {
                if (ch == '"') {
                    if (i + 1 < text.length() && text.charAt(i + 1) == '"') { f.append('"'); i++; }
                    else quoted = false;
                } else f.append(ch);
                continue;
            }
            switch (ch) {
                case '"' -> { quoted = true; any = true; }
                case ',' -> { row.add(f.toString()); f.setLength(0); any = true; }
                case '\r' -> { }
                case '\n' -> { row.add(f.toString()); f.setLength(0); out.add(row); row = new ArrayList<>(); any = false; }
                default -> { f.append(ch); any = true; }
            }
        }
        if (quoted) throw new Unreadable("A quoted field in the CSV file is never closed. Nothing was imported.");
        if (any || f.length() > 0) { row.add(f.toString()); out.add(row); }
        return out;
    }
}

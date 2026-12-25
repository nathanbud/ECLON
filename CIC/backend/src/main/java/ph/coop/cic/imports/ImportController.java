package ph.coop.cic.imports;

import static ph.coop.cic.web.ApiErrors.bad;
import static ph.coop.cic.web.ApiErrors.conflict;
import static ph.coop.cic.web.ApiErrors.notFound;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import ph.coop.cic.audit.AuditLog;
import ph.coop.cic.imports.Columns.Col;
import ph.coop.cic.imports.ImportParser.Borrower;
import ph.coop.cic.imports.ImportParser.Loan;
import ph.coop.cic.imports.Sheets.Table;

/**
 * Borrowers and loans as at a cut-off date, imported from the cooperative's system: one Excel workbook (sheets Borrowers and Loans) or two CSV files. An import is taken
 * whole or not at all. A batch is generated from the newest import of its cut-off date. The data is members' personal data: it stays in this app's database.
 */
@RestController
@RequestMapping("/api/imports")
@PreAuthorize("hasAnyRole('ADMIN', 'CIC_OFFICER')")
public class ImportController {

    public record Removal(String reason) {}

    private final JdbcTemplate jdbc;

    ImportController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping
    public List<Map<String, Object>> list() {
        return jdbc.queryForList("""
                SELECT i.*, (SELECT COUNT(*) FROM cic_batch b WHERE b.import_id = i.id) AS batches
                FROM cic_import i ORDER BY i.id DESC LIMIT 200
                """).stream().map(ImportController::plain).toList();
    }

    @GetMapping("/{id}")
    public Map<String, Object> get(@PathVariable long id) {
        return one(id);
    }

    /** The import's borrowers or loans, a page at a time, to check what came in. */
    @GetMapping("/{id}/{what:borrowers|loans}")
    public Map<String, Object> rows(@PathVariable long id, @PathVariable String what, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        one(id);
        size = Math.max(1, Math.min(size, 200));
        String table = what.equals("borrowers") ? "cic_import_borrower" : "cic_import_loan";
        String order = what.equals("borrowers") ? "branch, member_no" : "branch, member_no, loan_type, reference_no";
        long total = jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE import_id = ?", Long.class, id);
        List<Map<String, Object>> items = jdbc.queryForList("SELECT * FROM " + table + " WHERE import_id = ? ORDER BY " + order + " LIMIT ? OFFSET ?", id, size, Math.max(0, page) * size)
            .stream().map(ImportController::plain).toList();
        return Map.of("total", total, "items", items);
    }

    /**
     * Takes the file: {@code workbook} (.xlsx with sheets Borrowers and Loans), or {@code borrowers} and {@code loans} (.csv). Refused, with the rows that are wrong, when any
     * row cannot be taken; nothing is kept then.
     */
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    public Map<String, Object> upload(@RequestParam String cutOffDate, @RequestParam(required = false) MultipartFile workbook, @RequestParam(required = false) MultipartFile borrowers,
                                      @RequestParam(required = false) MultipartFile loans, @RequestParam(required = false) String note, Authentication auth) {
        LocalDate cutOff;
        try {
            cutOff = LocalDate.parse(cutOffDate.trim());
        } catch (DateTimeParseException e) {
            throw bad("The cut-off date must look like 2026-11-30. Nothing was imported.");
        }
        if (cutOff.isAfter(LocalDate.now())) throw bad("The cut-off date cannot be in the future. Nothing was imported.");
        String n = note == null || note.isBlank() ? null : note.trim();
        if (n != null && n.length() > 500) throw bad("The note can be at most 500 characters. Nothing was imported.");
        Table b, l;
        String fileName;
        try {
            if (workbook != null && !workbook.isEmpty()) {
                Map<String, Table> sheets = Sheets.workbook(workbook.getBytes(), List.of("Borrowers", "Loans"));
                b = sheets.get("Borrowers");
                l = sheets.get("Loans");
                fileName = workbook.getOriginalFilename();
            } else if (borrowers != null && !borrowers.isEmpty() && loans != null && !loans.isEmpty()) {
                b = Sheets.csv(borrowers.getBytes());
                l = Sheets.csv(loans.getBytes());
                fileName = borrowers.getOriginalFilename() + " + " + loans.getOriginalFilename();
            } else {
                throw bad("Choose the Excel workbook, or both CSV files (borrowers and loans). Nothing was imported.");
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } catch (Sheets.Unreadable e) {
            throw bad(e.getMessage());
        }
        ImportParser.Result r = ImportParser.parse(b, l, cutOff);
        if (!r.ok()) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("imported", false);
            out.put("message", r.errorCount() + " problem" + (r.errorCount() == 1 ? "" : "s") + " in the file, so nothing was imported. Correct them in the cooperative's export and import again.");
            out.putAll(ImportParser.summary(r));
            return out;
        }
        int open = (int) r.loans().stream().filter(Loan::open).count();
        int paidOff = (int) r.loans().stream().filter((x) -> x.paidOffOn() != null).count();
        String summary = r.warnings().isEmpty() ? n : (n == null ? "" : n + " | ") + String.join(" ", r.warnings());
        if (summary != null && summary.length() > 1000) summary = summary.substring(0, 1000);
        Long id = jdbc.queryForObject("INSERT INTO cic_import (cut_off_date, file_name, borrowers, loans, open_loans, paid_off, note, imported_by, imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
            Long.class, Date.valueOf(cutOff), cut(fileName, 255), r.borrowers().size(), r.loans().size(), open, paidOff, summary, auth.getName(), Timestamp.valueOf(LocalDateTime.now()));
        String ref = "IMP-" + LocalDate.now().getYear() + "-" + String.format("%04d", id);
        jdbc.update("UPDATE cic_import SET ref = ? WHERE id = ?", ref, id);
        insertBorrowers(id, r.borrowers());
        insertLoans(id, r.loans());
        AuditLog.write(jdbc, auth.getName(), "import.created", "import", ref, null,
            "cut-off " + cutOff + ", " + r.borrowers().size() + " borrowers, " + r.loans().size() + " loans (" + open + " open, " + paidOff + " paid off), from " + fileName, null);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("imported", true);
        out.put("import", one(id));
        out.putAll(ImportParser.summary(r));
        return out;
    }

    private void insertBorrowers(long id, List<Borrower> rows) {
        List<Object[]> args = new ArrayList<>(rows.size());
        for (Borrower x : rows) args.add(new Object[] {id, x.branch(), x.memberNo(), x.lastName(), x.firstName(), x.middleName(), x.suffix(), x.gender(), x.civilStatus(),
            x.birthDate() == null ? null : Date.valueOf(x.birthDate()), x.tin(), x.sss(), x.gsis(), x.philhealth(), x.pagibig(), x.mobile(), x.street(), x.barangay(), x.city(),
            x.province(), x.provStreet(), x.provBarangay(), x.provCity(), x.provProvince(), x.employer(), x.spouseFirstName(), x.spouseLastName(), x.spouseMiddleName(), x.beneficiaries()});
        jdbc.batchUpdate("""
                INSERT INTO cic_import_borrower (import_id, branch, member_no, last_name, first_name, middle_name, suffix, gender, civil_status, birth_date, tin, sss, gsis, philhealth,
                  pagibig, mobile, street, barangay, city, province, prov_street, prov_barangay, prov_city, prov_province, employer, spouse_first_name, spouse_last_name,
                  spouse_middle_name, beneficiaries)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, args);
    }

    private static Date d(LocalDate v) {
        return v == null ? null : Date.valueOf(v);
    }

    private void insertLoans(long id, List<Loan> rows) {
        List<Object[]> args = new ArrayList<>(rows.size());
        for (Loan x : rows) args.add(new Object[] {id, x.row(), x.branch(), x.memberNo(), x.loanType(), x.loanTypeName(), x.referenceNo(), x.cicContractType(), x.amount(),
            d(x.releasedOn()), d(x.maturesOn()), x.paymentMode(), x.balance(), x.status(), d(x.lastPaymentOn()), x.lastPaymentAmount(), d(x.paidOffOn()), x.instalments(),
            x.instalmentAmount(), d(x.firstDueOn()), d(x.nextDueOn()), x.nextDueAmount(), x.unpaidInstalments(), x.overdueInstalments(), x.pastDuePrincipal(), x.daysPastDue(), x.unpaidCharges()});
        jdbc.batchUpdate("""
                INSERT INTO cic_import_loan (import_id, row_no, branch, member_no, loan_type, loan_type_name, reference_no, cic_contract_type, amount, released_on, matures_on,
                  payment_mode, balance, status, last_payment_on, last_payment_amount, paid_off_on, instalments, instalment_amount, first_due_on, next_due_on, next_due_amount,
                  unpaid_instalments, overdue_instalments, past_due_principal, days_past_due, unpaid_charges)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, args);
    }

    /** Removes an import no batch was made from (members' data kept no longer than needed). A reason is asked and kept in the audit log. */
    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public Map<String, Object> remove(@PathVariable long id, @RequestBody Removal in, Authentication auth) {
        Map<String, Object> i = one(id);
        String reason = in == null || in.reason() == null ? "" : in.reason().trim();
        if (reason.isEmpty()) throw bad("Give the reason for removing the import; it is kept in the audit log. Nothing was removed.");
        long used = jdbc.queryForObject("SELECT COUNT(*) FROM cic_batch WHERE import_id = ?", Long.class, id);
        if (used > 0) throw conflict("Import " + i.get("ref") + " was used by " + used + " submission" + (used == 1 ? "" : "s") + ", so it is kept as their record. Nothing was removed.");
        Long start = jdbc.queryForObject("SELECT COUNT(*) FROM cic_ledger_start WHERE import_id = ?", Long.class, id);
        if (start != null && start > 0) throw conflict("Import " + i.get("ref") + " is where the loan ledger started, so it is kept as its record. Nothing was removed.");
        jdbc.update("DELETE FROM cic_import WHERE id = ?", id);
        AuditLog.write(jdbc, auth.getName(), "import.removed", "import", String.valueOf(i.get("ref")), i.get("borrowers") + " borrowers, " + i.get("loans") + " loans, cut-off " + i.get("cut_off_date"), null, reason);
        return Map.of("removed", i.get("ref"));
    }

    /** The template: the two sheets with their headers, and a sheet that says what each column holds. */
    @GetMapping("/template")
    public ResponseEntity<byte[]> template() {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            CellStyle head = wb.createCellStyle();
            Font bold = wb.createFont();
            bold.setBold(true);
            head.setFont(bold);
            sheet(wb, "Borrowers", Columns.BORROWERS, head);
            sheet(wb, "Loans", Columns.LOANS, head);
            Sheet help = wb.createSheet("Columns");
            Row h = help.createRow(0);
            String[] titles = {"Sheet", "Column", "Required", "What it holds"};
            for (int c = 0; c < titles.length; c++) { h.createCell(c).setCellValue(titles[c]); h.getCell(c).setCellStyle(head); }
            int r = 1;
            for (String sheet : List.of("Borrowers", "Loans")) {
                for (Col col : sheet.equals("Borrowers") ? Columns.BORROWERS : Columns.LOANS) {
                    Row row = help.createRow(r++);
                    row.createCell(0).setCellValue(sheet);
                    row.createCell(1).setCellValue(col.name());
                    row.createCell(2).setCellValue(col.required() ? "Yes" : "");
                    row.createCell(3).setCellValue(col.help());
                }
            }
            for (int c = 0; c < 4; c++) help.autoSizeColumn(c);
            wb.write(out);
            return ResponseEntity.ok()
                .header("Content-Disposition", "attachment; filename=\"CIC_import_template.xlsx\"")
                .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .body(out.toByteArray());
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static void sheet(XSSFWorkbook wb, String name, List<Col> cols, CellStyle head) {
        Sheet s = wb.createSheet(name);
        Row h = s.createRow(0);
        for (int c = 0; c < cols.size(); c++) {
            h.createCell(c).setCellValue(cols.get(c).name());
            h.getCell(c).setCellStyle(head);
            s.setColumnWidth(c, Math.max(12, cols.get(c).name().length() + 4) * 256);
        }
        s.createFreezePane(0, 1);
    }

    private Map<String, Object> one(long id) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT i.*, (SELECT COUNT(*) FROM cic_batch b WHERE b.import_id = i.id) AS batches FROM cic_import i WHERE i.id = ?", id);
        if (rows.isEmpty()) throw notFound("Import not found.");
        return plain(rows.get(0));
    }

    private static String cut(String v, int n) {
        return v == null ? "" : v.length() > n ? v.substring(0, n) : v;
    }

    static Map<String, Object> plain(Map<String, Object> row) {
        Map<String, Object> out = new LinkedHashMap<>();
        row.forEach((k, v) -> out.put(k, v instanceof Timestamp t ? t.toLocalDateTime().toString() : v instanceof java.util.Date d ? d.toString() : v));
        return out;
    }
}

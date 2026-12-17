package ph.coop.core.report;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.db.HomeBranch;

/**
 * Transaction listing (Reports > Transactions): the old system's TRANSACTION LISTING FILTER rebuilt. One line per ledger line (transdt under its transsum) of a period,
 * filtered by transaction types, GL accounts, posting tags, the line's amount, the explanation and the users who encoded, approved and posted it. Each line carries its
 * value for every grouping, so the screen nests, totals and folds without asking again. Read only; who may run it as the aging of receivables; every run is audited.
 */
@RestController
@RequestMapping("/api/reports/transaction-listing")
class TransactionListingController {

    static final String REPORT_ID = "transaction-listing";
    static final int LIMIT = 5000;

    /** The old system's posting tags (transdt.DTUPD_TAG); an empty tag counts as not posted. */
    static final Map<Integer, String> TAGS = new LinkedHashMap<>();
    /** Every grouping the screen offers, in the old screen's order. */
    static final Map<String, String> GROUPINGS = new LinkedHashMap<>();
    static final List<String> OPERATORS = List.of("<>", "=", ">", ">=", "<", "<=");

    static {
        TAGS.put(0, "Not posted");
        TAGS.put(1, "Posted");
        TAGS.put(2, "Cancelled");
        TAGS.put(3, "GL account error");
        TAGS.put(4, "SL information error");
        TAGS.put(5, "Reversed");
        TAGS.put(6, "Pending");
        GROUPINGS.put("type", "Transaction type");
        GROUPINGS.put("dept", "Department");
        GROUPINGS.put("tag", "Posting tag");
        GROUPINGS.put("geo", "Geographical area");
        GROUPINGS.put("gender", "Gender");
        GROUPINGS.put("encodedBy", "Encoded by");
        GROUPINGS.put("collector", "Collector");
        GROUPINGS.put("memberName", "Member name");
        GROUPINGS.put("memberId", "Member ID");
        GROUPINGS.put("gl", "GL account");
        GROUPINGS.put("slClass", "SL class");
        GROUPINGS.put("slType", "SL type");
        GROUPINGS.put("slEntry", "SL entry");
        GROUPINGS.put("date", "Transaction date");
        GROUPINGS.put("ctl", "Control no.");
    }

    record Choice(String key, String label) {}

    record Code(String code, String name) {}

    record Options(LocalDate from, LocalDate to, List<Code> types, List<Code> accounts, List<Code> tags, List<Code> users, List<Choice> groupings, List<String> operators) {}

    /**
     * What the screen sends; an empty list means all. amountOp and amount compare the line's amount without its sign (the old "<> 0"). The User tab: the system users
     * (access ids) who encoded, approved and posted the line.
     */
    record Request(LocalDate from, LocalDate to, List<Integer> types, List<String> accounts, List<Integer> tags, String amountOp, BigDecimal amount,
                   String explanation, List<Integer> encodedBy, List<Integer> approvedBy, List<Integer> postedBy) {}

    /** One ledger line; {@code by} holds its value (code and name) for every grouping. Debits positive, credits shown in their own column. */
    record Line(String date, long ctl, String doc, String type, String member, String account, String explanation, BigDecimal debit, BigDecimal credit,
                String tag, String people, Map<String, String> by) {}

    record Response(LocalDate from, LocalDate to, List<Line> lines, boolean cut, String ranBy, LocalDateTime ranAt) {}

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final ph.coop.core.db.Db db;

    TransactionListingController(JdbcTemplate jdbc, Clock clock, ph.coop.core.db.Db db) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.db = db;
    }

    private static void check(Authentication auth) {
        boolean may = auth.getAuthorities().stream().anyMatch((a) -> List.of("ROLE_ADMIN", "ROLE_ACCOUNTANT", "ROLE_BOOKKEEPER", "ROLE_AUDITOR").contains(a.getAuthority()));
        if (!may) throw new ResponseStatusException(HttpStatus.FORBIDDEN,
            "Only administrators, accountants, bookkeepers and auditors can run the transaction listing. Nothing was read; ask an administrator for one of those roles.");
    }

    @GetMapping("/options")
    Options options(Authentication auth) {
        check(auth);
        LocalDate today = LocalDate.now(clock);
        List<Code> types = jdbc.query("SELECT TransTypeID, TransTypeDesc FROM transtype ORDER BY TransTypeDesc, TransTypeID",
            (rs, i) -> new Code(String.valueOf(rs.getInt(1)), trim(rs.getString(2))));
        List<Code> accounts = jdbc.query("SELECT COAID, COADesc FROM coa WHERE COABR_CODE = ? ORDER BY COAID",
            (rs, i) -> new Code(trim(rs.getString(1)), trim(rs.getString(2))), HomeBranch.code());
        List<Code> tags = TAGS.entrySet().stream().map((e) -> new Code(String.valueOf(e.getKey()), e.getKey() + " " + e.getValue())).toList();
        // every user of the branch, disabled ones too: their old transactions still list
        List<Code> users = jdbc.query("""
            SELECT AccessID, CONCAT_WS(', ', NULLIF(TRIM(AccessLName), ''), NULLIF(TRIM(CONCAT_WS(' ', AccessFName, AccessMName)), '')), AccessUserName
            FROM access WHERE AccessBR_CODE = ? ORDER BY AccessID
            """, (rs, i) -> new Code(String.valueOf(rs.getInt(1)), trim(rs.getString(2)).isEmpty() ? trim(rs.getString(3)) : trim(rs.getString(2))), HomeBranch.code());
        List<Choice> groupings = GROUPINGS.entrySet().stream().map((e) -> new Choice(e.getKey(), e.getValue())).toList();
        return new Options(today, today, types, accounts, tags, users, groupings, OPERATORS);
    }

    @PostMapping
    Response run(@RequestBody Request req, Authentication auth) {
        check(auth);
        Response r = read(req, auth.getName());
        AuditLog.write(jdbc, auth.getName(), "report.run", "report", REPORT_ID, null, req + " -> " + r.lines().size() + " lines" + (r.cut() ? " (cut)" : ""), null);
        return r;
    }

    /** A file's choices: the run, and how the window shows it. */
    record FileRequest(Request request, String title, List<String> groupBy, Boolean totalsOnly, Boolean showExplanation) {}

    /**
     * The listing as an Excel workbook or a PDF, grouped as the window shows it. It is read again here, so the file holds the server's figures, never the screen's;
     * written to the export log and the audit log.
     */
    @PostMapping("/{kind:pdf|xlsx}")
    ResponseEntity<byte[]> download(@PathVariable String kind, @RequestBody FileRequest f, Authentication auth) {
        check(auth);
        if (f.request() == null) throw bad("The report's choices are missing. Nothing was saved; run the report again and save it from its window.");
        List<String> groupBy = f.groupBy() == null ? List.of() : f.groupBy();
        if (groupBy.size() > 3 || !GROUPINGS.keySet().containsAll(groupBy)) throw bad("Choose at most three of the listed groupings. Nothing was saved.");
        Response r = read(f.request(), auth.getName());
        // the headings come from the server's names, not the request
        List<String> labels = groupBy.stream().map(GROUPINGS::get).toList();
        boolean totalsOnly = Boolean.TRUE.equals(f.totalsOnly());
        String title = f.title() == null || f.title().isBlank() ? "Transactions listing" : f.title().trim();
        String note = r.from() + " to " + r.to() + (labels.isEmpty() ? "" : " · grouped by " + String.join(" › ", labels))
            + (r.cut() ? " · only the first " + r.lines().size() + " lines; choose a shorter period or fewer types" : "");
        var view = new TransactionListingDocuments.View(title, groupBy, labels, totalsOnly, Boolean.TRUE.equals(f.showExplanation()), note, r.ranBy(),
            r.ranAt().toString().replace('T', ' '));
        var rows = TransactionListingDocuments.rows(r.lines(), groupBy, totalsOnly);
        boolean pdf = kind.equals("pdf");
        var letterhead = ReportFiles.letterhead(jdbc, db);
        byte[] bytes = pdf ? TransactionListingDocuments.pdf(rows, view, letterhead) : TransactionListingDocuments.xlsx(rows, view, letterhead);
        jdbc.update("INSERT INTO ecis_data_export (at, username, export_type, subject, row_count, purpose) VALUES (?, ?, 'REPORT', ?, ?, ?)",
            java.sql.Timestamp.valueOf(LocalDateTime.now(clock)), auth.getName(), title + " " + r.from() + " to " + r.to(), r.lines().size(), "Transaction listing (" + kind + ")");
        AuditLog.write(jdbc, auth.getName(), "report.export", "report", REPORT_ID, null, kind + ": " + f.request() + " -> " + r.lines().size() + " lines", null);
        String name = "transaction-listing-" + r.from() + "-" + r.to() + "." + kind;
        return ResponseEntity.ok().contentType(pdf ? MediaType.APPLICATION_PDF : XLSX).header("Content-Disposition", "attachment; filename=\"" + name + "\"").body(bytes);
    }

    private static final MediaType XLSX = MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    /** One run, checked, without the audit row (the caller writes it). */
    Response read(Request req, String user) {
        LocalDate today = LocalDate.now(clock);
        LocalDate from = req.from() == null ? today : req.from(), to = req.to() == null ? today : req.to();
        if (to.isBefore(from)) throw bad("The To date is before the From date. Nothing was read; change one of the dates and run it again.");
        if (ChronoUnit.DAYS.between(from, to) > 370) throw bad("Choose a period of at most 370 days. Nothing was read; shorten the period and run it again.");
        String op = req.amountOp() == null || req.amountOp().isBlank() ? null : req.amountOp().trim();
        if (op != null && !OPERATORS.contains(op)) throw bad("The amount filter must be one of " + String.join(" ", OPERATORS) + ". Nothing was read.");
        if (op != null && req.amount() == null) throw bad("Give the amount to compare with, or clear the amount filter. Nothing was read.");

        StringBuilder sql = new StringBuilder("""
            SELECT s.TR_DATE, s.TR_CODE, t.TransTypeDesc, s.TR_CTLNO, s.TR_DOCNO, s.TR_CLIENTID,
              COALESCE(NULLIF(k.AccountName, ''), CONCAT_WS(', ', k.LName, k.FName)), d.DTACCT_CODE, c.COADesc, d.DTSLC_CODE, d.DTSLT_CODE, d.DTSLE_CODE,
              d.DTDEPT, COALESCE(d.DTUPD_TAG, 0), k.Gender, k.Geographical, k.Collector, e.AccessUserName, ap.AccessUserName, po.AccessUserName, d.DTAMT, s.EXPLANATION
            FROM transsum s
            JOIN transdt d ON d.DTTR_BRCODE = s.TR_BRCODE AND d.DTTR_YEAR = s.TR_YEAR AND d.DTTR_MODULE = s.TR_MODULE AND d.DTTR_CODE = s.TR_CODE AND d.DTTR_CTLNO = s.TR_CTLNO
            LEFT JOIN transtype t ON t.TransTypeID = s.TR_CODE
            LEFT JOIN client k ON k.ClientIDBrCode = s.TR_BRCODE AND k.ClientID = s.TR_CLIENTID
            LEFT JOIN coa c ON c.COABR_CODE = d.DTTR_BRCODE AND c.COAID = d.DTACCT_CODE
            LEFT JOIN access e ON e.AccessID = d.DTENCDBY AND e.AccessBR_CODE = s.TR_BRCODE
            LEFT JOIN access ap ON ap.AccessID = d.DTAPPRVBY AND ap.AccessBR_CODE = s.TR_BRCODE
            LEFT JOIN access po ON po.AccessID = d.DTPOSTBY AND po.AccessBR_CODE = s.TR_BRCODE
            WHERE s.TR_BRCODE = ? AND s.TR_DATE BETWEEN ? AND ?
            """);
        List<Object> args = new ArrayList<>(List.of(HomeBranch.code(), from, to));
        in(sql, args, "s.TR_CODE", req.types());
        in(sql, args, "d.DTACCT_CODE", req.accounts());
        in(sql, args, "COALESCE(d.DTUPD_TAG, 0)", req.tags());
        if (op != null) {
            sql.append(" AND ABS(d.DTAMT) ").append(op).append(" ?"); // op is one of OPERATORS, checked above
            args.add(req.amount().abs());
        }
        String words = req.explanation() == null || req.explanation().isBlank() ? null : "%" + req.explanation().trim().toLowerCase() + "%";
        if (words != null) {
            sql.append(" AND LOWER(s.EXPLANATION) LIKE ?");
            args.add(words);
        }
        in(sql, args, "d.DTENCDBY", req.encodedBy());
        in(sql, args, "d.DTAPPRVBY", req.approvedBy());
        in(sql, args, "d.DTPOSTBY", req.postedBy());
        sql.append(" ORDER BY s.TR_DATE, s.TR_CODE, s.TR_CTLNO, d.DTSEQ_NO LIMIT ").append(LIMIT + 1);

        Names n = names();
        List<Line> lines = jdbc.query(sql.toString(), (rs, i) -> line(rs, n), args.toArray());
        boolean cut = lines.size() > LIMIT;
        if (cut) lines = lines.subList(0, LIMIT);
        return new Response(from, to, lines, cut, user, LocalDateTime.now(clock).withNano(0));
    }

    /** Adds {@code AND col IN (?, ...)} for a non-empty list. */
    private static void in(StringBuilder sql, List<Object> args, String col, List<?> values) {
        if (values == null || values.isEmpty()) return;
        sql.append(" AND ").append(col).append(" IN (").append(String.join(", ", values.stream().map((v) -> "?").toList())).append(")");
        args.addAll(values);
    }

    /** The words for the codes a line carries. */
    private record Names(Map<Integer, String> classes, Map<String, String> slTypes, Map<Integer, String> entries, Map<Integer, String> dept,
                         Map<Integer, String> gender, Map<Integer, String> geo, Map<Integer, String> collector) {}

    private Names names() {
        var br = HomeBranch.code();
        Map<String, String> slTypes = new HashMap<>();
        jdbc.query("SELECT SLTypeSLC_CODE, SLTypeSLT_CODE, SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = ?", (rs) -> { slTypes.put(rs.getInt(1) + ":" + rs.getInt(2), trim(rs.getString(3))); }, br);
        return new Names(lookup("SELECT SLClassID, SLClassDesc FROM slclass"), slTypes, lookup("SELECT SLE_TypeCode, SLE_TypeDesc FROM sle_type"),
            lookup("SELECT DeptID, DeptDesc FROM dept"), lookup("SELECT GenderID, GenderDesc FROM gender"),
            lookup("SELECT GeoID, GeoDesc FROM geo WHERE GeoBR_CODE = ?", br), lookup("SELECT CollChartID, CollChartDesc FROM collchart WHERE CollChartBR_CODE = ?", br));
    }

    private Map<Integer, String> lookup(String sql, Object... args) {
        Map<Integer, String> m = new HashMap<>();
        jdbc.query(sql, (rs) -> { m.put(rs.getInt(1), trim(rs.getString(2))); }, args);
        return m;
    }

    private static Line line(ResultSet rs, Names n) throws SQLException {
        String date = rs.getDate(1).toLocalDate().toString();
        String type = rs.getInt(2) + " " + trim(rs.getString(3));
        long ctl = rs.getLong(4);
        Integer client = intOrNull(rs, 6);
        String memberName = client == null || client == 0 ? "–" : trim(rs.getString(7));
        String gl = trim(rs.getString(8));
        String account = gl.isEmpty() ? "–" : gl + " " + trim(rs.getString(9));
        Integer slc = intOrNull(rs, 10), slt = intOrNull(rs, 11), sle = intOrNull(rs, 12), dept = intOrNull(rs, 13);
        int tag = rs.getInt(14);
        String enc = trim(rs.getString(18));
        BigDecimal amt = rs.getBigDecimal(21) == null ? BigDecimal.ZERO : rs.getBigDecimal(21);
        Map<String, String> by = new HashMap<>();
        by.put("type", type);
        by.put("dept", named(dept, n.dept()));
        by.put("tag", tag + " " + TAGS.getOrDefault(tag, "Tag " + tag));
        by.put("geo", named(intOrNull(rs, 16), n.geo()));
        by.put("gender", named(intOrNull(rs, 15), n.gender()));
        by.put("encodedBy", enc.isEmpty() ? "–" : enc);
        by.put("collector", named(intOrNull(rs, 17), n.collector()));
        by.put("memberName", memberName);
        by.put("memberId", client == null || client == 0 ? "–" : String.valueOf(client));
        by.put("gl", account);
        by.put("slClass", named(slc, n.classes()));
        by.put("slType", slc == null || slt == null || slt == 0 ? "–" : slc + "-" + slt + " " + n.slTypes().getOrDefault(slc + ":" + slt, ""));
        by.put("slEntry", named(sle, n.entries()));
        by.put("date", date);
        by.put("ctl", type + " · " + ctl);
        String member = client == null || client == 0 ? "–" : client + " " + memberName;
        String people = String.join(" / ", enc.isEmpty() ? "–" : enc, dash(rs.getString(19)), dash(rs.getString(20)));
        return new Line(date, ctl, trim(rs.getString(5)), type, member, account, trim(rs.getString(22)),
            amt.signum() > 0 ? amt : BigDecimal.ZERO, amt.signum() < 0 ? amt.negate() : BigDecimal.ZERO, by.get("tag"), people, by);
    }

    /** "code name", or a dash when there is no code. */
    private static String named(Integer code, Map<Integer, String> names) {
        if (code == null || code == 0) return "–";
        String name = names.get(code);
        return name == null || name.isEmpty() ? String.valueOf(code) : code + " " + name;
    }

    private static Integer intOrNull(ResultSet rs, int col) throws SQLException {
        int v = rs.getInt(col);
        return rs.wasNull() ? null : v;
    }

    private static String trim(String s) {
        return s == null ? "" : s.trim();
    }

    private static String dash(String s) {
        return s == null || s.isBlank() ? "–" : s.trim();
    }

    private static ResponseStatusException bad(String why) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, why);
    }
}

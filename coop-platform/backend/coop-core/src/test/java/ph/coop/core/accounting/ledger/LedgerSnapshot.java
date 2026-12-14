package ph.coop.core.accounting.ledger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.fail;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Characterization ("golden") snapshots of what a posting writes into the old system's ledger: every column of every row of the voucher's header
 * ({@code transsum}), lines ({@code transdt}), subsidiary ledger ({@code sldtl}) and general ledger ({@code gltrans}), as text. Columns that change on
 * every run (time stamps, generated row ids) are left out, and values that differ per run (the control number, people's ids) are written as
 * placeholders. A flow moved onto the posting engine must give exactly the snapshot it gave before (see documentation/design/posting-engine.md).
 *
 * <p>The first run writes {@code src/test/resources/ledger-golden/<name>.txt} and fails so it can be read and committed; later runs compare.
 */
public final class LedgerSnapshot {

    private static final Set<String> VOLATILE = Set.of("tr_time", "datetimeadded", "gltranslastupdated", "gltransid", "id", "sldtl_id", "transdt_id", "dtupd_datetime");

    private LedgerSnapshot() {}

    /** What identifies the rows of one posting. The general ledger has no voucher number, so it is found by branch, date, transaction code and accounts. */
    public record Where(int branch, int year, int module, int code, long ctl, java.time.LocalDate glDate, int glCode, List<String> glAccounts) {}

    /** A value written as {name} where it appears in one of these columns (anywhere else, or with another value, it is written as it is). */
    public record Placeholder(String name, Object value, Set<String> columns) {}

    public static Placeholder ph(String name, Object value, String... columns) {
        Set<String> c = new java.util.HashSet<>();
        for (String x : columns) c.add(x.toLowerCase());
        return new Placeholder(name, value, c);
    }

    public static String take(JdbcTemplate jdbc, Where w, List<Placeholder> placeholders) {
        StringBuilder out = new StringBuilder();
        section(out, "transsum", jdbc.queryForList("SELECT * FROM transsum WHERE TR_BRCODE = ? AND TR_YEAR = ? AND TR_MODULE = ? AND TR_CODE = ? AND TR_CTLNO = ?",
            w.branch(), w.year(), w.module(), w.code(), w.ctl()), placeholders);
        section(out, "transdt", jdbc.queryForList("SELECT * FROM transdt WHERE DTTR_BRCODE = ? AND DTTR_YEAR = ? AND DTTR_MODULE = ? AND DTTR_CODE = ? AND DTTR_CTLNO = ? ORDER BY DTSEQ_NO",
            w.branch(), w.year(), w.module(), w.code(), w.ctl()), placeholders);
        section(out, "sldtl", jdbc.queryForList("SELECT * FROM sldtl WHERE SL_BRCODE = ? AND TR_DATE = ? AND TR_CODE = ? AND TR_CTLNO = ? ORDER BY SLC_CODE, SLT_CODE, REF_NO, SLE_CODE, SEQNO",
            w.branch(), w.glDate(), w.code(), w.ctl()), placeholders);
        List<Map<String, Object>> gl = new ArrayList<>();
        for (String acct : w.glAccounts()) {
            gl.addAll(jdbc.queryForList("SELECT * FROM gltrans WHERE GLTransBR_CODE = ? AND GLTransTR_DATE = ? AND GLTransTR_CODE = ? AND GLTransACCT_CODE = ? ORDER BY GLTransDEPT, GLTransDR_AMT, GLTransCR_AMT",
                w.branch(), w.glDate(), w.glCode(), acct));
        }
        section(out, "gltrans", gl, placeholders);
        return out.toString();
    }

    private static void section(StringBuilder out, String table, List<Map<String, Object>> rows, List<Placeholder> placeholders) {
        out.append("## ").append(table).append(" (").append(rows.size()).append(" rows)\n");
        for (Map<String, Object> r : rows) {
            Map<String, Object> sorted = new TreeMap<>();
            r.forEach((k, v) -> { if (!VOLATILE.contains(k.toLowerCase())) sorted.put(k.toLowerCase(), v); });
            List<String> cells = new ArrayList<>();
            sorted.forEach((k, v) -> cells.add(k + "=" + text(k, v, placeholders)));
            out.append(String.join(" | ", cells)).append('\n');
        }
    }

    private static String text(String column, Object v, List<Placeholder> placeholders) {
        if (v == null) return "null";
        String s = v instanceof BigDecimal b ? b.stripTrailingZeros().toPlainString() : v.toString().trim();
        for (Placeholder p : placeholders) if (p.columns().contains(column) && String.valueOf(p.value()).equals(s)) return "{" + p.name() + "}";
        return s;
    }

    /** Columns that carry the data rather than the format: left out of a {@link #shape}. */
    private static final Set<String> DATA = Set.of("dtacct_code", "dtdept", "dtamt", "dtseq_no", "gltransacct_code", "gltransdept", "gltransdr_amt", "gltranscr_amt",
        "explanation", "tr_date", "dtsl_date", "gltranstr_date", "batch_no", "tr_year", "dttr_year");

    /**
     * The format of a posting whose figures depend on live data (the year-end close of a real year): every distinct row once, without the
     * account, department, amount, sequence and dates, and for a general-ledger row whether it is a debit (D), a credit (C) or zero (0).
     */
    public static String shape(JdbcTemplate jdbc, Where w, List<Placeholder> placeholders) {
        StringBuilder out = new StringBuilder();
        shapeSection(out, "transsum", jdbc.queryForList("SELECT * FROM transsum WHERE TR_BRCODE = ? AND TR_YEAR = ? AND TR_MODULE = ? AND TR_CODE = ? AND TR_CTLNO = ?",
            w.branch(), w.year(), w.module(), w.code(), w.ctl()), placeholders);
        shapeSection(out, "transdt", jdbc.queryForList("SELECT * FROM transdt WHERE DTTR_BRCODE = ? AND DTTR_YEAR = ? AND DTTR_MODULE = ? AND DTTR_CODE = ? AND DTTR_CTLNO = ?",
            w.branch(), w.year(), w.module(), w.code(), w.ctl()), placeholders);
        shapeSection(out, "gltrans", jdbc.queryForList("SELECT * FROM gltrans WHERE GLTransBR_CODE = ? AND GLTransTR_DATE = ? AND GLTransTR_CODE = ?",
            w.branch(), w.glDate(), w.glCode()), placeholders);
        return out.toString();
    }

    private static void shapeSection(StringBuilder out, String table, List<Map<String, Object>> rows, List<Placeholder> placeholders) {
        java.util.TreeSet<String> distinct = new java.util.TreeSet<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> sorted = new TreeMap<>();
            r.forEach((k, v) -> { String c = k.toLowerCase(); if (!VOLATILE.contains(c) && !DATA.contains(c)) sorted.put(c, v); });
            if (table.equals("gltrans")) {
                BigDecimal dr = (BigDecimal) r.get("gltransdr_amt"), cr = (BigDecimal) r.get("gltranscr_amt");
                sorted.put("side", dr != null && dr.signum() > 0 ? "D" : cr != null && cr.signum() < 0 ? "C" : "0");
            }
            List<String> cells = new ArrayList<>();
            sorted.forEach((k, v) -> cells.add(k + "=" + text(k, v, placeholders)));
            distinct.add(String.join(" | ", cells));
        }
        out.append("## ").append(table).append(rows.isEmpty() ? " (none)" : "").append('\n');
        distinct.forEach((d) -> out.append(d).append('\n'));
    }

    /** Columns that carry a member voucher's figures and dates rather than its format. */
    private static final Set<String> VOUCHER_DATA = Set.of("dtamt", "dtseq_no", "gltransdr_amt", "gltranscr_amt", "amt", "ckamt", "seqno", "ckseq_no",
        "tr_date", "dtsl_date", "gltranstr_date", "gl_date", "batch_no", "tr_year", "dttr_year", "cktr_year", "ckcheckdate", "explanation");

    /**
     * The format of one front-office voucher: its header, lines, member ledger rows and tender rows (found by its number) and the general-ledger rows
     * written after {@code glIdAfter} (the posting's own; other postings on the same day are not taken). Figures and dates are left out; who and
     * what are placeholders.
     */
    public static String voucherShape(JdbcTemplate jdbc, int branch, int year, int module, int code, long ctl, long glIdAfter, List<Placeholder> placeholders) {
        StringBuilder out = new StringBuilder();
        Set<String> data = VOUCHER_DATA;
        rows(out, "transsum", jdbc.queryForList("SELECT * FROM transsum WHERE TR_BRCODE = ? AND TR_YEAR = ? AND TR_MODULE = ? AND TR_CODE = ? AND TR_CTLNO = ?", branch, year, module, code, ctl), placeholders, data);
        rows(out, "transdt", jdbc.queryForList("SELECT * FROM transdt WHERE DTTR_BRCODE = ? AND DTTR_YEAR = ? AND DTTR_MODULE = ? AND DTTR_CODE = ? AND DTTR_CTLNO = ? ORDER BY DTSEQ_NO", branch, year, module, code, ctl), placeholders, data);
        rows(out, "sldtl", jdbc.queryForList("SELECT * FROM sldtl WHERE SL_BRCODE = ? AND TR_CODE = ? AND TR_CTLNO = ? AND TR_DATE >= ? ORDER BY SLC_CODE, SLE_CODE, SEQNO", branch, code, ctl, java.time.LocalDate.of(year, 1, 1)), placeholders, data);
        rows(out, "transck", jdbc.queryForList("SELECT * FROM transck WHERE CKTR_BRCODE = ? AND CKTR_YEAR = ? AND CKTR_MODULE = ? AND CKTR_CODE = ? AND CKTR_CTLNO = ? ORDER BY CKSEQ_NO", branch, year, module, code, ctl), placeholders, data);
        rows(out, "gltrans", jdbc.queryForList("SELECT * FROM gltrans WHERE GLTransBR_CODE = ? AND GLTransTR_CODE = ? AND GLTransID > ? ORDER BY GLTransID", branch, code, glIdAfter), placeholders, data);
        return out.toString();
    }

    /**
     * The format of a computer-generated batch voucher (interest, accruals, dividends: thousands of member lines): its header, its first two lines and its
     * last, the members' ledger rows of those two lines, and each distinct general-ledger row written after {@code glIdAfter} (account, department,
     * side). Figures and dates are left out.
     */
    public static String batchShape(JdbcTemplate jdbc, int branch, int year, int module, int code, long ctl, long glIdAfter, List<Placeholder> placeholders) {
        StringBuilder out = new StringBuilder();
        rows(out, "transsum", jdbc.queryForList("SELECT * FROM transsum WHERE TR_BRCODE = ? AND TR_YEAR = ? AND TR_MODULE = ? AND TR_CODE = ? AND TR_CTLNO = ?", branch, year, module, code, ctl), placeholders, VOUCHER_DATA);
        List<Map<String, Object>> lines = jdbc.queryForList("""
                SELECT * FROM transdt WHERE DTTR_BRCODE = ? AND DTTR_YEAR = ? AND DTTR_MODULE = ? AND DTTR_CODE = ? AND DTTR_CTLNO = ?
                  AND (DTSEQ_NO IN (1, 2) OR DTSEQ_NO = (SELECT MAX(x.DTSEQ_NO) FROM transdt x WHERE x.DTTR_BRCODE = ? AND x.DTTR_YEAR = ? AND x.DTTR_MODULE = ? AND x.DTTR_CODE = ? AND x.DTTR_CTLNO = ?))
                ORDER BY DTSEQ_NO
                """, branch, year, module, code, ctl, branch, year, module, code, ctl);
        rows(out, "transdt", lines, placeholders, VOUCHER_DATA);
        List<Map<String, Object>> sl = new ArrayList<>();
        for (Map<String, Object> l : lines.subList(0, Math.min(2, lines.size()))) {
            if (l.get("ClientIDDT") == null && l.get("clientiddt") == null) continue;
            Object client = l.get("clientiddt") != null ? l.get("clientiddt") : l.get("ClientIDDT");
            Object ref = l.get("dtref_no") != null ? l.get("dtref_no") : l.get("DTREF_NO");
            sl.addAll(jdbc.queryForList("SELECT * FROM sldtl WHERE SL_BRCODE = ? AND TR_CODE = ? AND TR_CTLNO = ? AND SL_CLIENTID = ? AND REF_NO = ? AND TR_DATE >= ? ORDER BY SLC_CODE, SLE_CODE, SEQNO",
                branch, code, ctl, client, ref, java.time.LocalDate.of(year, 1, 1)));
        }
        rows(out, "sldtl", sl, placeholders, VOUCHER_DATA);
        rows(out, "gltrans", jdbc.queryForList("""
                SELECT DISTINCT GLTransBR_CODE, GLTransACCT_CODE, GLTransDEPT, GLTransTR_CODE, GLTransSYNC, GLTransDR_BALB4, GLTransCR_BALB4, GLTransSUM_BALB4,
                  CASE WHEN GLTransDR_AMT > 0 THEN 1 ELSE 0 END AS dr_side, CASE WHEN GLTransCR_AMT < 0 THEN 1 ELSE 0 END AS cr_side
                FROM gltrans WHERE GLTransBR_CODE = ? AND GLTransTR_CODE = ? AND GLTransID > ? ORDER BY 2, 3, 9, 10
                """, branch, code, glIdAfter), placeholders, VOUCHER_DATA);
        return out.toString();
    }

    /** Rows in the order written, without the data columns; a general-ledger row also says whether it is a debit (D) or a credit (C). */
    private static void rows(StringBuilder out, String table, List<Map<String, Object>> rows, List<Placeholder> placeholders, Set<String> data) {
        out.append("## ").append(table).append(" (").append(rows.size()).append(" rows)\n");
        for (Map<String, Object> r : rows) {
            Map<String, Object> sorted = new TreeMap<>();
            r.forEach((k, v) -> { String c = k.toLowerCase(); if (!VOLATILE.contains(c) && !data.contains(c)) sorted.put(c, v); });
            if (table.equals("gltrans")) {
                BigDecimal dr = (BigDecimal) r.get("gltransdr_amt"), cr = (BigDecimal) r.get("gltranscr_amt");
                sorted.put("side", dr != null && dr.signum() > 0 ? "D" : cr != null && cr.signum() < 0 ? "C" : "0");
            }
            if (table.equals("transdt")) {
                BigDecimal amt = (BigDecimal) r.get("dtamt");
                sorted.put("side", amt == null ? "?" : amt.signum() > 0 ? "D" : amt.signum() < 0 ? "C" : "0");
            }
            List<String> cells = new ArrayList<>();
            sorted.forEach((k, v) -> cells.add(k + "=" + text(k, v, placeholders)));
            out.append(String.join(" | ", cells)).append('\n');
        }
    }

    /** The usual placeholders of a teller's voucher: who posted it, from which drawer and department, for which member account. */
    public static List<Placeholder> teller(long ctl, String docNo, int tellerId, int tellerNumber, int dept, int client, int type, int ref) {
        return List.of(ph("ctl", ctl, "tr_ctlno", "dttr_ctlno", "cktr_ctlno"), ph("docNo", docNo, "tr_docno"),
            ph("teller", tellerId, "dtencdby", "dtpostby", "ckencdby", "ckpostby"), ph("drawer", tellerNumber, "dtcts_num"),
            ph("dept", dept, "dtdept", "gltransdept", "ckdept"), ph("client", client, "tr_clientid", "clientiddt", "sl_clientid"),
            ph("type", type, "dtslt_code", "slt_code"), ph("ref", ref, "dtref_no", "ref_no"));
    }

    /** The general ledger's highest row id now, to take only the rows a posting writes after it. */
    public static long glMark(JdbcTemplate jdbc) {
        Long m = jdbc.queryForObject("SELECT COALESCE(MAX(GLTransID), 0) FROM gltrans", Long.class);
        return m == null ? 0 : m;
    }

    /** Compares with the golden file, writing it on the first run. */
    public static void assertMatches(String name, String snapshot) {
        Path file = Path.of("src/test/resources/ledger-golden", name + ".txt");
        try {
            if (!Files.exists(file)) {
                Files.createDirectories(file.getParent());
                Files.writeString(file, snapshot, StandardCharsets.UTF_8);
                fail("Wrote the golden snapshot " + file + " from the current code. Read it, commit it, and run again.");
            }
            // a Windows checkout may turn the file's line ends into CRLF; the rows are what is compared
            assertEquals(Files.readString(file, StandardCharsets.UTF_8).replace("\r\n", "\n"), snapshot, "the rows written differ from " + file);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

}

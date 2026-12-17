package ph.coop.core.report;

import static ph.coop.core.report.Reports.date;
import static ph.coop.core.report.Reports.dateParam;
import static ph.coop.core.report.Reports.money;
import static ph.coop.core.report.Reports.number;
import static ph.coop.core.report.Reports.numberParam;
import static ph.coop.core.report.Reports.of;
import static ph.coop.core.report.Reports.row;
import static ph.coop.core.report.Reports.text;
import static ph.coop.core.report.Reports.textParam;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.core.report.Reports.Provider;
import ph.coop.core.report.Reports.Report;
import ph.coop.core.report.Reports.Table;

/**
 * Transaction reports: the transactions of a period one per line (the register), and their count and amount per transaction type. A transaction is
 * one header of the ledger (transsum) with its lines (transdt); its amount is the sum of its debits. Optionally one type and one person (who encoded,
 * approved or posted it). Status as the voucher screens say it: posted, approved, or waiting for approval.
 */
@Component
class TransactionReports implements Provider {

    private static final int LIMIT = 3000;

    /** One row per transaction of the period, with the people by sign-in name; filtered by type and person when given. */
    private static final String SQL = """
            SELECT x.TR_DATE, x.TR_CODE, t.TransTypeDesc, x.TR_CTLNO, x.TR_DOCNO, x.TR_CLIENTID,
              COALESCE(NULLIF(k.AccountName, ''), CONCAT_WS(', ', k.LName, k.FName)), x.EXPLANATION, x.amt, x.posted, x.apr,
              e.AccessUserName, ap.AccessUserName, po.AccessUserName
            FROM (
              SELECT s.TR_BRCODE, s.TR_DATE, s.TR_CODE, s.TR_CTLNO, s.TR_DOCNO, s.TR_CLIENTID, s.EXPLANATION,
                SUM(CASE WHEN d.DTAMT > 0 THEN d.DTAMT ELSE 0 END) AS amt,
                MAX(CASE WHEN d.DTUPD_TAG IN (1, 5) THEN 1 ELSE 0 END) AS posted,
                MAX(d.DTENCDBY) AS enc, MAX(d.DTAPPRVBY) AS apr, MAX(d.DTPOSTBY) AS pst
              FROM transsum s
              JOIN transdt d ON d.DTTR_BRCODE = s.TR_BRCODE AND d.DTTR_YEAR = s.TR_YEAR AND d.DTTR_MODULE = s.TR_MODULE AND d.DTTR_CODE = s.TR_CODE AND d.DTTR_CTLNO = s.TR_CTLNO
              WHERE s.TR_BRCODE = ? AND s.TR_DATE BETWEEN ? AND ? AND (CAST(? AS CHAR) IS NULL OR s.TR_CODE = ?)
              GROUP BY s.TR_BRCODE, s.TR_YEAR, s.TR_MODULE, s.TR_CODE, s.TR_CTLNO, s.TR_DATE, s.TR_DOCNO, s.TR_CLIENTID, s.EXPLANATION
            ) x
            LEFT JOIN transtype t ON t.TransTypeID = x.TR_CODE
            LEFT JOIN client k ON k.ClientIDBrCode = x.TR_BRCODE AND k.ClientID = x.TR_CLIENTID
            LEFT JOIN access e ON e.AccessID = x.enc AND e.AccessBR_CODE = x.TR_BRCODE
            LEFT JOIN access ap ON ap.AccessID = x.apr AND ap.AccessBR_CODE = x.TR_BRCODE
            LEFT JOIN access po ON po.AccessID = x.pst AND po.AccessBR_CODE = x.TR_BRCODE
            WHERE (CAST(? AS CHAR) IS NULL OR LOWER(e.AccessUserName) = ? OR LOWER(ap.AccessUserName) = ? OR LOWER(po.AccessUserName) = ?)
            ORDER BY x.TR_DATE, x.TR_CODE, x.TR_CTLNO
            LIMIT %d
            """.formatted(LIMIT + 1);

    private final JdbcTemplate jdbc;
    private final Clock clock;

    TransactionReports(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** One transaction as read for both reports. */
    record Txn(String date, int code, String type, long ctl, String doc, String member, String explanation, BigDecimal amount, String status, String by) {}

    @Override
    public List<Report> reports() {
        LocalDate today = LocalDate.now(clock);
        var params = List.of(dateParam("from", "From", today.withDayOfMonth(1)), dateParam("to", "To", today),
            numberParam("type", "Transaction type (optional)", ""), textParam("user", "Encoded, approved or posted by (optional, sign-in name)", ""));
        return List.of(
            of("transaction-register", "Transactions", "Transaction register",
                "Every transaction in a period, one per line: date, type, control and document number, member, explanation, amount, status and who encoded, approved and posted it.",
                params, Set.of(), (a) -> {
                    List<Txn> found = read(a, today);
                    boolean cut = found.size() > LIMIT;
                    List<List<Object>> rows = new ArrayList<>();
                    BigDecimal total = BigDecimal.ZERO;
                    for (Txn t : found.subList(0, Math.min(LIMIT, found.size()))) {
                        rows.add(row(t.date(), t.code() + " " + t.type(), t.ctl(), t.doc(), t.member(), t.explanation(), t.amount(), t.status(), t.by()));
                        total = total.add(t.amount());
                    }
                    return new Table(List.of(date("date", "Date"), text("type", "Type"), number("ctl", "Control no."), text("doc", "Document"), text("member", "Member"),
                            text("explanation", "Explanation"), money("amount", "Amount"), text("status", "Status"), text("by", "Encoded / approved / posted by")),
                        rows, row("Total", "", "", "", "", "", total, "", ""), note(a, today, rows.size(), cut));
                }),
            of("transactions-by-type", "Transactions", "Transactions by type",
                "How many transactions of each type a period has and their amount, with how many are posted and how many still wait.",
                params, Set.of(), (a) -> {
                    List<Txn> found = read(a, today);
                    boolean cut = found.size() > LIMIT;
                    java.util.Map<String, Object[]> by = new java.util.TreeMap<>();
                    for (Txn t : found.subList(0, Math.min(LIMIT, found.size()))) {
                        Object[] s = by.computeIfAbsent(String.format("%04d", t.code()) + "|" + t.code() + " " + t.type(), (k) -> new Object[] {0, 0, BigDecimal.ZERO});
                        s[0] = (int) s[0] + 1;
                        if (!"Posted".equals(t.status())) s[1] = (int) s[1] + 1;
                        s[2] = ((BigDecimal) s[2]).add(t.amount());
                    }
                    List<List<Object>> rows = new ArrayList<>();
                    int count = 0, waiting = 0;
                    BigDecimal total = BigDecimal.ZERO;
                    for (var e : by.entrySet()) {
                        Object[] s = e.getValue();
                        rows.add(row(e.getKey().substring(5), s[0], s[1], s[2]));
                        count += (int) s[0];
                        waiting += (int) s[1];
                        total = total.add((BigDecimal) s[2]);
                    }
                    return new Table(List.of(text("type", "Type"), number("count", "Transactions"), number("waiting", "Not posted yet"), money("amount", "Amount")),
                        rows, row("Total", count, waiting, total), note(a, today, count, cut));
                }));
    }

    private List<Txn> read(Reports.Args a, LocalDate today) {
        LocalDate[] p = a.period(today.withDayOfMonth(1), today, 370);
        Long type = a.number("type");
        String user = a.text("user") == null ? null : a.text("user").toLowerCase();
        return jdbc.query(SQL, (rs, i) -> new Txn(rs.getDate(1).toLocalDate().toString(), rs.getInt(2), nz(rs.getString(3)), rs.getLong(4), nz(rs.getString(5)),
                rs.getInt(6) > 0 ? rs.getInt(6) + " " + nz(rs.getString(7)) : "–", nz(rs.getString(8)), rs.getBigDecimal(9) == null ? BigDecimal.ZERO : rs.getBigDecimal(9),
                rs.getInt(10) == 1 ? "Posted" : rs.getObject(11) == null || rs.getInt(11) == 0 ? "Waiting for approval" : "Approved",
                String.join(" / ", nz(rs.getString(12)), nz(rs.getString(13)), nz(rs.getString(14)))),
            ph.coop.core.db.HomeBranch.code(), p[0], p[1], type, type, user, user, user, user);
    }

    private static String note(Reports.Args a, LocalDate today, int count, boolean cut) {
        LocalDate[] p = a.period(today.withDayOfMonth(1), today, 370);
        return p[0] + " to " + p[1] + (a.number("type") == null ? "" : ", type " + a.number("type")) + (a.text("user") == null ? "" : ", " + a.text("user"))
            + (cut ? ". Only the first " + LIMIT + " transactions are counted; choose a shorter period or one type." : "");
    }

    private static String nz(String s) {
        return s == null || s.isBlank() ? "–" : s.trim();
    }
}

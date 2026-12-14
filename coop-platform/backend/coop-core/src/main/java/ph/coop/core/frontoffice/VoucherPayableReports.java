package ph.coop.core.frontoffice;

import static ph.coop.core.report.Reports.date;
import static ph.coop.core.report.Reports.dateParam;
import static ph.coop.core.report.Reports.money;
import static ph.coop.core.report.Reports.number;
import static ph.coop.core.report.Reports.numberParam;
import static ph.coop.core.report.Reports.of;
import static ph.coop.core.report.Reports.row;
import static ph.coop.core.report.Reports.text;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.core.accounting.ProductRoles;
import ph.coop.core.report.Reports.Provider;
import ph.coop.core.report.Reports.Report;
import ph.coop.core.report.Reports.Table;

/**
 * Reports > Front office > Vouchers payable not yet collected: every member whose vouchers payable still hold money (a released loan's net proceeds, a cash
 * voucher, a dividend) with how long it has waited, oldest first, by bucket (0–7, 8–30, 31–90, over 90 days). Money left uncollected is the gap the voucher
 * system leaves open: a member who never came back, or a voucher released by mistake. Read only. Also gives End Day its count of long waits ({@link #waiting}).
 */
@Component
class VoucherPayableReports implements Provider, ph.coop.core.connection.OnConnectionSwitch {

    /** One member account still owed money: who, how much, and since when. */
    record Waiting(int clientId, String name, int refNo, BigDecimal balance, LocalDate since) {}

    private final JdbcTemplate jdbc;
    private final ProductRoles roles;
    private final Clock clock;

    VoucherPayableReports(JdbcTemplate jdbc, ProductRoles roles, Clock clock) {
        this.jdbc = jdbc;
        this.roles = roles;
        this.clock = clock;
    }

    /** How long a reading is kept: the member ledger is large, and End Day and the report both ask (as the SL reconciliation keeps its own). */
    static final long KEEP_MS = 5 * 60_000L;

    private record Kept(String key, long at, List<Waiting> list) {}

    private volatile Kept kept;

    /** The reading belongs to the database that was read. */
    @Override
    public void connectionSwitched() {
        kept = null;
    }

    @Override
    public List<Report> reports() {
        LocalDate today = LocalDate.now(clock);
        return List.of(of("vouchers-payable-unclaimed", "Front office", "Vouchers payable not yet collected",
            "Members whose vouchers payable (loan proceeds, cash vouchers, dividends) still wait to be paid out, oldest first, with how long each has waited.",
            List.of(dateParam("asOf", "As of", today), numberParam("minDays", "Waiting at least (days)", "0")), Set.of(), (a) -> {
                LocalDate asOf = a.date("asOf", today);
                long min = a.number("minDays") == null ? 0 : Math.max(0, a.number("minDays"));
                Integer vp = roles.vouchersPayableOrNull(ph.coop.core.db.HomeBranch.code());
                var columns = List.of(number("member", "Member no."), text("name", "Member"), number("account", "Account"), money("balance", "Not collected"),
                    date("since", "Waiting since"), number("days", "Days waiting"), text("bucket", "Waited"));
                if (vp == null)
                    return new Table(columns, List.of(), null, "No vouchers payable type is chosen yet, so there is nothing to list. An administrator chooses it in Settings > Products > Product roles.");
                List<Waiting> all = waiting(ph.coop.core.db.HomeBranch.code(), vp, asOf);
                List<List<Object>> rows = new ArrayList<>();
                BigDecimal total = BigDecimal.ZERO;
                Map<String, BigDecimal[]> byBucket = new LinkedHashMap<>();
                for (String b : List.of("0–7 days", "8–30 days", "31–90 days", "Over 90 days")) byBucket.put(b, new BigDecimal[] {BigDecimal.ZERO, BigDecimal.ZERO});
                for (Waiting w : all) {
                    long days = UnclaimedVouchers.daysWaiting(w.since(), asOf);
                    if (days < min) continue;
                    String bucket = UnclaimedVouchers.bucket(days);
                    rows.add(row(w.clientId(), w.name(), w.refNo(), w.balance(), w.since() == null ? null : w.since().toString(), days, bucket));
                    total = total.add(w.balance());
                    BigDecimal[] t = byBucket.get(bucket);
                    t[0] = t[0].add(BigDecimal.ONE);
                    t[1] = t[1].add(w.balance());
                }
                List<String> parts = new ArrayList<>();
                byBucket.forEach((b, t) -> { if (t[0].signum() > 0) parts.add(b + ": " + t[0].toPlainString() + " (" + t[1].toPlainString() + ")"); });
                String note = rows.isEmpty() ? "Nothing is waiting to be collected" + (min > 0 ? " for " + min + " days or more" : "") + " as of " + asOf + "."
                    : String.join(" · ", parts) + ". Pay-outs clear the oldest vouchers first, so a member waits since the oldest one not yet paid. Pay out at Front Office > Disbursements > Pay out vouchers payable.";
                return new Table(columns, rows, row(null, "Total", null, total, null, null, null), note);
            }));
    }

    /** Every vouchers-payable account of the branch still owed money as of {@code asOf}, with the day its oldest unpaid credit was made; longest wait first. */
    List<Waiting> waiting(int branch, int vp, LocalDate asOf) {
        String key = branch + "|" + vp + "|" + asOf;
        Kept k = kept;
        if (k != null && k.key().equals(key) && System.currentTimeMillis() - k.at() < KEEP_MS) return k.list();
        List<Waiting> list = read(branch, vp, asOf);
        kept = new Kept(key, System.currentTimeMillis(), list);
        return list;
    }

    private List<Waiting> read(int branch, int vp, LocalDate asOf) {
        Map<String, List<UnclaimedVouchers.Movement>> moves = new LinkedHashMap<>();
        jdbc.query("""
                SELECT SL_CLIENTID, REF_NO, TR_DATE, AMT FROM sldtl
                WHERE SL_BRCODE = ? AND SLC_CODE = ? AND SLT_CODE = ? AND SLE_CODE = 11 AND TR_DATE <= ?
                ORDER BY SL_CLIENTID, REF_NO, TR_DATE, SEQNO
                """, (rs) -> {
            moves.computeIfAbsent(rs.getInt(1) + "/" + rs.getInt(2), (k) -> new ArrayList<>())
                .add(new UnclaimedVouchers.Movement(rs.getDate(3).toLocalDate(), rs.getBigDecimal(4)));
        }, branch, ProductRoles.PAYABLE_CLASS, vp, java.sql.Date.valueOf(asOf));
        Map<Integer, String> names = new HashMap<>();
        List<Waiting> out = new ArrayList<>();
        for (var e : moves.entrySet()) {
            BigDecimal owed = e.getValue().stream().map(UnclaimedVouchers.Movement::amount).reduce(BigDecimal.ZERO, BigDecimal::add).negate();
            if (owed.compareTo(new BigDecimal("0.005")) < 0) continue;
            String[] k = e.getKey().split("/");
            int client = Integer.parseInt(k[0]);
            out.add(new Waiting(client, null, Integer.parseInt(k[1]), owed, UnclaimedVouchers.waitingSince(e.getValue())));
            names.put(client, null);
        }
        if (!names.isEmpty()) {
            jdbc.query("SELECT ClientID, COALESCE(NULLIF(AccountName, ''), CONCAT_WS(', ', LName, FName)) FROM client WHERE ClientIDBrCode = ?",
                (rs) -> { if (names.containsKey(rs.getInt(1))) names.put(rs.getInt(1), rs.getString(2)); }, branch);
        }
        return out.stream().map((w) -> new Waiting(w.clientId(), names.get(w.clientId()), w.refNo(), w.balance(), w.since()))
            .sorted(Comparator.comparing(Waiting::since, Comparator.nullsLast(Comparator.naturalOrder())).thenComparing(Waiting::clientId)).toList();
    }
}

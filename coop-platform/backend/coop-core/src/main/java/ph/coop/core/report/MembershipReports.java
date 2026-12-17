package ph.coop.core.report;

import static ph.coop.core.report.Reports.date;
import static ph.coop.core.report.Reports.dateParam;
import static ph.coop.core.report.Reports.money;
import static ph.coop.core.report.Reports.number;
import static ph.coop.core.report.Reports.of;
import static ph.coop.core.report.Reports.percent;
import static ph.coop.core.report.Reports.pct;
import static ph.coop.core.report.Reports.row;
import static ph.coop.core.report.Reports.text;
import static ph.coop.core.report.Reports.textParam;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.Period;
import java.time.YearMonth;
import java.util.HashMap;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.core.report.Reports.Provider;
import ph.coop.core.report.Reports.Report;
import ph.coop.core.report.Reports.Table;

/**
 * Membership reports (guide phase 20): the members by status (active, dormant, closed ...), the growth of the membership month by month, and the membership listing
 * (every member with their details and balances on a date).
 */
@Component
class MembershipReports implements Provider {

    private static final Set<String> ROLES = Set.of("MEMBERSHIP_OFFICER");

    private final JdbcTemplate jdbc;
    private final Clock clock;

    MembershipReports(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** Month key such as 2026-04 for a date. */
    static String monthKey(LocalDate d) {
        return YearMonth.from(d).toString();
    }

    @Override
    public List<Report> reports() {
        LocalDate today = LocalDate.now(clock);
        return List.of(
            of("members-status", "Membership", "Members by status", "How many members are active, dormant, closed and so on, from the member master.", List.of(), ROLES, (a) -> {
                List<Object[]> data = jdbc.query("""
                        SELECT COALESCE(s.AcctStatDesc, CONCAT('Status ', c.AccountStatus)), COUNT(*) FROM client c LEFT JOIN acctstat s ON s.AcctStatID = c.AccountStatus
                        WHERE c.ClientIDBrCode = ? GROUP BY c.AccountStatus, s.AcctStatDesc ORDER BY COUNT(*) DESC
                        """, (rs, i) -> new Object[] {rs.getString(1), rs.getLong(2)}, ph.coop.core.db.HomeBranch.code());
                long total = data.stream().mapToLong((d) -> (Long) d[1]).sum();
                List<List<Object>> rows = new ArrayList<>();
                for (Object[] d : data) rows.add(row(ProperCase.address((String) d[0]), d[1], pct(BigDecimal.valueOf((Long) d[1]), BigDecimal.valueOf(total))));
                long dead = jdbc.queryForObject("SELECT COUNT(*) FROM client WHERE ClientIDBrCode = ? AND DateDeceased IS NOT NULL", Long.class, ph.coop.core.db.HomeBranch.code());
                return new Table(List.of(text("status", "Status"), number("members", "Members"), percent("share", "Share")), rows, row("Total", total, new BigDecimal("100.00")),
                    dead + " of these members are recorded as deceased. Applicants (New) and disapproved ones are listed apart from active members.");
            }),
            of("members-growth", "Membership", "Membership growth", "Members who joined and members who left each month, with the running net.", List.of(dateParam("from", "From", today.minusMonths(11).withDayOfMonth(1)), dateParam("to", "To", today)), ROLES, (a) -> {
                LocalDate[] p = a.period(today.minusMonths(11).withDayOfMonth(1), today, 3700);
                Map<String, long[]> months = new TreeMap<>();
                for (YearMonth m = YearMonth.from(p[0]); !m.isAfter(YearMonth.from(p[1])); m = m.plusMonths(1)) months.put(m.toString(), new long[2]);
                jdbc.query("SELECT DateOpened FROM client WHERE ClientIDBrCode = ? AND AccountStatus IN (1, 2, 3) AND DateOpened >= ? AND DateOpened <= ?",
                    (rs) -> { long[] x = months.get(monthKey(rs.getDate(1).toLocalDate())); if (x != null) x[0]++; }, ph.coop.core.db.HomeBranch.code(), p[0], p[1]);
                jdbc.query("SELECT ClosedDate FROM client WHERE ClientIDBrCode = ? AND AccountStatus IN (1, 2, 3) AND ClosedDate >= ? AND ClosedDate <= ?",
                    (rs) -> { long[] x = months.get(monthKey(rs.getDate(1).toLocalDate())); if (x != null) x[1]++; }, ph.coop.core.db.HomeBranch.code(), p[0], p[1]);
                List<List<Object>> rows = new ArrayList<>();
                long joined = 0, left = 0, running = 0;
                for (Map.Entry<String, long[]> e : months.entrySet()) {
                    joined += e.getValue()[0];
                    left += e.getValue()[1];
                    running += e.getValue()[0] - e.getValue()[1];
                    rows.add(row(e.getKey(), e.getValue()[0], e.getValue()[1], e.getValue()[0] - e.getValue()[1], running));
                }
                return new Table(List.of(text("month", "Month"), number("joined", "Joined"), number("left", "Left (closed)"), number("net", "Net"), number("running", "Running net")), rows, row("Total", joined, left, joined - left, null),
                    "Joined counts members opened in the month whatever their status now; left counts members with a closing date in the month.");
            }),
            of(LISTING, "Membership", "Membership listing", "Every member with their details (status, joined, gender, birth date, civil status, address, contact, department) and their balances on a date: share capital, savings, time deposits and loans.",
                List.of(dateParam("asOf", "Balances as of", today), textParam("status", "Status (optional)", ""), textParam("name", "Name contains (optional)", "")), ROLES,
                (a) -> listing(a.date("asOf", today), a.text("status"), a.text("name"))));
    }

    static final String LISTING = "members-listing";
    /** The member account classes with a balance in the listing: loans (debit balances), savings, time deposits and share capital (credit balances). */
    private static final int LOANS = 12, SAVINGS = 22, TIME_DEPOSITS = 24, SHARE_CAPITAL = 31;

    /**
     * One row per member of the home office: who they are and what they hold on {@code asOf}. Balances are each account's principal in the member ledger (sldtl,
     * entry 11) up to that date; the credit balances (share capital, savings, time deposits) are shown positive. {@code status} and {@code name} narrow the list
     * (the status's name, or a part of it; a part of the member's name, or their number), case ignored.
     */
    Table listing(LocalDate asOf, String status, String name) {
        int br = ph.coop.core.db.HomeBranch.code();
        Map<Integer, String> statuses = lookup("SELECT AcctStatID, AcctStatDesc FROM acctstat");
        Map<Integer, String> genders = lookup("SELECT GenderID, GenderDesc FROM gender");
        Map<Integer, String> civil = lookup("SELECT CivilStatID, CivilStatDesc FROM civilstat");
        Map<Integer, String> depts = lookup("SELECT DeptID, DeptDesc FROM dept");

        // per member: [share capital, savings, time deposits, loan balance, loans with a balance]
        Map<Integer, BigDecimal[]> held = new HashMap<>();
        jdbc.query("""
                SELECT SL_CLIENTID, SLC_CODE, SUM(AMT) FROM sldtl
                WHERE SL_BRCODE = ? AND SLE_CODE = 11 AND TR_DATE <= ? AND SLC_CODE IN (?, ?, ?, ?)
                GROUP BY SL_CLIENTID, SLC_CODE, SLT_CODE, REF_NO
                """, (rs) -> {
            BigDecimal amt = rs.getBigDecimal(3);
            if (amt == null || amt.abs().compareTo(new BigDecimal("0.004")) <= 0) return;
            BigDecimal[] h = held.computeIfAbsent(rs.getInt(1), (k) -> new BigDecimal[] {BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO});
            switch (rs.getInt(2)) {
                case SHARE_CAPITAL -> h[0] = h[0].subtract(amt);
                case SAVINGS -> h[1] = h[1].subtract(amt);
                case TIME_DEPOSITS -> h[2] = h[2].subtract(amt);
                default -> {
                    h[3] = h[3].add(amt);
                    if (amt.signum() > 0) h[4] = h[4].add(BigDecimal.ONE);
                }
            }
        }, br, java.sql.Date.valueOf(asOf), SHARE_CAPITAL, SAVINGS, TIME_DEPOSITS, LOANS);

        String wantStatus = status == null ? null : status.toLowerCase(Locale.ROOT);
        // a status named exactly as typed is taken alone ("Active" leaves out "Inactive"); otherwise any status whose name contains it
        boolean exactStatus = wantStatus != null && statuses.values().stream().anyMatch((v) -> v.toLowerCase(Locale.ROOT).equals(wantStatus));
        String wantName = name == null ? null : name.toLowerCase(Locale.ROOT);
        BigDecimal[] sum = {BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO};
        List<List<Object>> rows = new ArrayList<>();
        jdbc.query("""
                SELECT ClientID, LName, FName, MName, SName, AccountName, AccountStatus, DateOpened, Gender, DateOfBirth, CivilStatus,
                       ResAddHouseNo, ResAddStreet, ResAddSubdivision, ResAddBarangay, ResAddCity, ResAddProvince, CellNum, EmailAddress, ClientDEPT
                FROM client WHERE ClientIDBrCode = ? ORDER BY LName, FName, MName, ClientID
                """, (rs) -> {
            int id = rs.getInt("ClientID");
            String who = memberName(rs.getString("LName"), rs.getString("FName"), rs.getString("MName"), rs.getString("SName"), rs.getString("AccountName"));
            String st = word(statuses, rs.getObject("AccountStatus"), "Status ");
            if (wantStatus != null && !(exactStatus ? st.toLowerCase(Locale.ROOT).equals(wantStatus) : st.toLowerCase(Locale.ROOT).contains(wantStatus))) return;
            if (wantName != null && !who.toLowerCase(Locale.ROOT).contains(wantName) && !String.valueOf(id).equals(name)) return;
            LocalDate born = rs.getDate("DateOfBirth") == null ? null : rs.getDate("DateOfBirth").toLocalDate();
            List<String> address = new ArrayList<>();
            for (String k : new String[] {"ResAddHouseNo", "ResAddStreet", "ResAddSubdivision", "ResAddBarangay", "ResAddCity", "ResAddProvince"}) {
                String v = rs.getString(k);
                if (v != null && !v.isBlank()) address.add(ProperCase.address(v));
            }
            BigDecimal[] h = held.getOrDefault(id, new BigDecimal[] {BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO});
            for (int i = 0; i < sum.length; i++) sum[i] = sum[i].add(h[i]);
            rows.add(row(id, who, st, rs.getTimestamp("DateOpened") == null ? null : rs.getTimestamp("DateOpened").toLocalDateTime().toLocalDate().toString(),
                word(genders, rs.getObject("Gender"), ""), born == null ? null : born.toString(),
                born == null || born.isAfter(asOf) ? null : Period.between(born, asOf).getYears(), word(civil, rs.getObject("CivilStatus"), ""),
                String.join(", ", address), trim(rs.getString("CellNum")), trim(rs.getString("EmailAddress")).toLowerCase(Locale.ROOT), word(depts, rs.getObject("ClientDEPT"), ""),
                h[0], h[1], h[2], h[4].intValue(), h[3]));
        }, br);
        return new Table(List.of(number("id", "Member no."), text("name", "Name"), text("status", "Status"), date("joined", "Joined"), text("gender", "Gender"),
                date("born", "Birth date"), number("age", "Age"), text("civil", "Civil status"), text("address", "Address"), text("mobile", "Mobile"), text("email", "Email"),
                text("dept", "Department"), money("share", "Share capital"), money("savings", "Savings"), money("td", "Time deposits"), number("loans", "Loans"),
                money("loanBalance", "Loan balance")),
            rows, row("Total (" + rows.size() + " members)", null, null, null, null, null, null, null, null, null, null, null, sum[0], sum[1], sum[2], sum[4].intValue(), sum[3]),
            "Balances on " + asOf + ": each account's principal in the member ledger up to that date. Share capital, savings and time deposits are credit balances shown positive; "
                + "Loans counts the loans with principal still owed and Loan balance adds it up. Age is on the same date.");
    }

    private Map<Integer, String> lookup(String sql) {
        Map<Integer, String> out = new HashMap<>();
        jdbc.query(sql, (rs) -> { if (rs.getString(2) != null) out.put(rs.getInt(1), ProperCase.address(rs.getString(2))); });
        return out;
    }

    private static String word(Map<Integer, String> names, Object code, String prefix) {
        if (code == null) return "";
        int c = ((Number) code).intValue();
        return names.getOrDefault(c, prefix.isEmpty() ? "" : prefix + c);
    }

    private static String trim(String s) {
        return s == null ? "" : s.trim();
    }

    /**
     * "Last, First Middle Suffix" in proper case ({@link ProperCase#name}), or the account name of a member that is not a person, kept as typed (its acronyms
     * are not names).
     */
    static String memberName(String last, String first, String middle, String suffix, String account) {
        String l = ProperCase.name(trim(last)), f = ProperCase.name(trim(first)), m = ProperCase.name(trim(middle)), x = ProperCase.name(trim(suffix));
        if (l.isEmpty() && f.isEmpty()) return trim(account).isEmpty() ? "(no name)" : trim(account);
        StringBuilder b = new StringBuilder(l);
        if (!f.isEmpty()) b.append(l.isEmpty() ? "" : ", ").append(f);
        if (!m.isEmpty()) b.append(' ').append(m);
        if (!x.isEmpty()) b.append(' ').append(x);
        return b.toString();
    }
}

package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.core.businessday.BusinessDayRules.Check;
import ph.coop.core.frontoffice.HandoverRules.Drawer;

/**
 * What End Day checks before closing a business day, read only. Must pass (End Day needs a reason otherwise): every teller who handled cash that day
 * counted and closed the drawer, no hand-off of cash is waiting, and every voucher posted that day balances (its lines add up to zero), and every
 * drawer's shortage or overage is posted. For review:
 * vouchers dated that day still waiting for approval or posting, supervisor approvals and front-office drafts still open. A drawer whose latest count
 * has a shortage or overage not posted must be put right first (CashDifferenceController). A table this database does not have yet counts as nothing waiting.
 */
@Component
public class DayEndChecks {

    private final JdbcTemplate jdbc;
    private final ph.coop.core.db.Db db;

    private final ph.coop.core.accounting.DailyReconciliation reconciliation;

    DayEndChecks(JdbcTemplate jdbc, ph.coop.core.db.Db db, VoucherPayableReports vouchers, ph.coop.core.accounting.ProductRoles roles,
                 ph.coop.core.accounting.DailyReconciliation reconciliation) {
        this.reconciliation = reconciliation;
        this.jdbc = jdbc;
        this.db = db;
        this.vouchers = vouchers;
        this.roles = roles;
    }

    private final VoucherPayableReports vouchers;
    private final ph.coop.core.accounting.ProductRoles roles;

    /** Vouchers payable waiting longer than this are listed for review at End Day. */
    /** Vouchers payable not collected after this many days are listed for review (Settings > System > Policies). */
    static int uncollectedDays() {
        return ph.coop.core.config.Policies.numberNow(ph.coop.core.config.Policies.VOUCHER_UNCOLLECTED_DAYS);
    }

    public List<Check> checks(int branch, LocalDate day) {
        List<Check> out = new ArrayList<>();
        out.add(drawers(branch, day));
        out.add(handoffs(branch));
        out.add(balanced(branch, day));
        out.add(reconciled(branch, day));
        out.add(suspense(branch, day));
        out.add(waitingVouchers(branch, day));
        out.add(approvals(branch));
        out.add(drafts(branch));
        out.add(differences(branch, day));
        Check uncollected = uncollected(branch, day);
        if (uncollected != null) out.add(uncollected);
        out.add(posted(branch, day));
        return out;
    }

    /**
     * To review, never blocking: vouchers payable not collected after {@link #uncollectedDays()} days (a member who did not come back, or a voucher released
     * by mistake), with the longest wait. Left out where no vouchers payable type is chosen.
     */
    private Check uncollected(int branch, LocalDate day) {
        Integer vp = roles.vouchersPayableOrNull(branch);
        if (vp == null) return null;
        int uncollected = uncollectedDays();
        String label = "Vouchers payable collected within " + uncollected + " days";
        var late = vouchers.waiting(branch, vp, day).stream().filter((w) -> UnclaimedVouchers.daysWaiting(w.since(), day) > uncollected).toList();
        if (late.isEmpty()) return new Check("uncollected", label, true, "None has waited longer.", false);
        BigDecimal total = late.stream().map(VoucherPayableReports.Waiting::balance).reduce(BigDecimal.ZERO, BigDecimal::add);
        long oldest = UnclaimedVouchers.daysWaiting(late.get(0).since(), day);
        return new Check("uncollected", label, false, late.size() + (late.size() == 1 ? " member has" : " members have") + " not collected " + peso(total)
            + " (the longest for " + oldest + " days). See Reports > Front office > Vouchers payable not yet collected.", false);
    }

    private static String join(List<String> items) {
        if (items.size() <= 6) return String.join(", ", items);
        return String.join(", ", items.subList(0, 6)) + " and " + (items.size() - 6) + " more";
    }

    private static String peso(BigDecimal v) {
        return v.setScale(2, RoundingMode.HALF_UP).toPlainString();
    }

    /** Teller drawers that took or paid cash that day and have no count (ecis_drawer_close) for it. */
    private Check drawers(int branch, LocalDate day) {
        List<Integer> active = jdbc.query("""
                SELECT DISTINCT x.DTCTS_NUM FROM transsum t
                JOIN transdt x ON t.TR_BRCODE = x.DTTR_BRCODE AND t.TR_YEAR = x.DTTR_YEAR AND t.TR_MODULE = x.DTTR_MODULE AND t.TR_CODE = x.DTTR_CODE AND t.TR_CTLNO = x.DTTR_CTLNO
                WHERE t.TR_BRCODE = ? AND t.TR_YEAR = ? AND t.TR_DATE = ? AND x.DTSLC_CODE = 11 AND x.DTSLT_CODE = 1 AND x.DTSLE_CODE = ?
                ORDER BY x.DTCTS_NUM
                """, (rs, i) -> rs.getInt(1), branch, day.getYear(), java.sql.Date.valueOf(day), HandoverRules.TELLER);
        Set<Integer> closed = new HashSet<>();
        try {
            jdbc.query("SELECT number FROM ecis_drawer_close WHERE branch_code = ? AND tr_date = ? AND event = ?", (rs) -> { closed.add(rs.getInt(1)); },
                branch, java.sql.Date.valueOf(day), HandoverRules.TELLER);
        } catch (DataAccessException e) {
            // drawer controls are not set up yet: nothing counted
        }
        List<String> open = active.stream().filter((n) -> !closed.contains(n)).map((n) -> new Drawer(HandoverRules.TELLER, n).label()).toList();
        String label = "Every teller who handled cash closed the drawer";
        if (active.isEmpty()) return new Check("drawers", label, true, "No teller handled cash.", true);
        if (open.isEmpty()) return new Check("drawers", label, true, active.size() + (active.size() == 1 ? " drawer" : " drawers") + " counted and closed.", true);
        return new Check("drawers", label, false, join(open) + (open.size() == 1 ? " has" : " have") + " not counted and closed the drawer (Front Office > Handover).", true);
    }

    /** Cash handed from one drawer to another and not yet counted by the receiver, or disputed. */
    private Check handoffs(int branch) {
        int waiting = count("SELECT COUNT(*) FROM ecis_cash_handover WHERE branch_code = ? AND status IN ('PENDING', 'DISPUTED')", branch);
        String label = "No cash hand-off is waiting";
        return waiting == 0 ? new Check("handoffs", label, true, "All hand-offs are settled.", true)
            : new Check("handoffs", label, false, waiting + (waiting == 1 ? " hand-off is" : " hand-offs are") + " waiting to be counted or settled (Front Office > Handover).", true);
    }

    /** Posted vouchers of the day whose lines do not add up to zero (debits not equal to credits). */
    private Check balanced(int branch, LocalDate day) {
        List<String> off = jdbc.query("""
                SELECT t.TR_DOCNO, SUM(d.DTAMT) FROM transsum t
                JOIN transdt d ON d.DTTR_BRCODE = t.TR_BRCODE AND d.DTTR_YEAR = t.TR_YEAR AND d.DTTR_MODULE = t.TR_MODULE AND d.DTTR_CODE = t.TR_CODE AND d.DTTR_CTLNO = t.TR_CTLNO
                WHERE t.TR_BRCODE = ? AND t.TR_YEAR = ? AND t.TR_DATE = ? AND d.DTUPD_TAG = 1
                GROUP BY t.TR_MODULE, t.TR_CODE, t.TR_CTLNO, t.TR_DOCNO
                HAVING ABS(SUM(d.DTAMT)) >= 0.005
                ORDER BY t.TR_MODULE, t.TR_CODE, t.TR_CTLNO
                """, (rs, i) -> "voucher " + rs.getString(1) + " (off by " + peso(rs.getBigDecimal(2).abs()) + ")", branch, day.getYear(), java.sql.Date.valueOf(day));
        String label = "Debits equal credits";
        return off.isEmpty() ? new Check("balanced", label, true, "Every voucher posted on the day balances.", true)
            : new Check("balanced", label, false, "Not balanced: " + join(off) + ". Tell the accountant.", true);
    }

    /**
     * The day's reconciliation: the members' ledgers and their control accounts moved by the same amounts that day. A difference means a posting wrote one
     * side and not the other, or the wrong account; it must be found before the day is closed.
     */
    private Check reconciled(int branch, LocalDate day) {
        String label = "Members' ledgers agree with their control accounts";
        List<ph.coop.core.accounting.SlReconciliation.Group> off;
        try {
            off = reconciliation.differences(branch, day);
        } catch (DataAccessException e) {
            return new Check("reconciled", label, false, "The day's movements could not be compared (" + e.getMostSpecificCause().getMessage() + "). Tell the accountant.", true);
        }
        if (off.isEmpty()) return new Check("reconciled", label, true, "The day's movements on members' accounts equal those on their control accounts.", true);
        List<String> items = off.stream().map((g) -> g.title() + " (members " + peso(g.members()) + ", ledger " + peso(g.ledger()) + ")").toList();
        return new Check("reconciled", label, false, "Moved differently today: " + join(items) + ". Tell the accountant; Reports > SL reconciliation shows the accounts.", true);
    }

    /**
     * The suspense account (policy {@code gl.suspense}): what is still in it and how much of that has waited longer than the policy's days, oldest first
     * (each clearing is taken against the oldest amount, {@link ph.coop.core.accounting.SuspenseAging}). For review; nothing chosen means nothing to list.
     */
    private Check suspense(int branch, LocalDate day) {
        String label = "Suspense account cleared on time";
        String account = ph.coop.core.config.Policies.chosenAccountNow(ph.coop.core.config.Policies.SUSPENSE);
        if (account == null) return new Check("suspense", label, true, "No suspense account is chosen (Settings > System > Policies).", false);
        int days = ph.coop.core.config.Policies.numberNow(ph.coop.core.config.Policies.SUSPENSE_DAYS);
        java.sql.Date upTo = java.sql.Date.valueOf(day), since = java.sql.Date.valueOf(day.minusDays(days));
        Map<String, Object> t = jdbc.queryForMap("""
                SELECT COALESCE(SUM(GLTransDR_AMT), 0) + COALESCE(SUM(GLTransCR_AMT), 0) AS bal,
                  COALESCE(SUM(CASE WHEN GLTransTR_DATE > ? THEN GLTransDR_AMT ELSE 0 END), 0) AS dr,
                  COALESCE(SUM(CASE WHEN GLTransTR_DATE > ? THEN -GLTransCR_AMT ELSE 0 END), 0) AS cr
                FROM gltrans WHERE GLTransBR_CODE = ? AND GLTransACCT_CODE = ? AND GLTransTR_DATE <= ? AND GLTransTR_CODE <> ?
                """, since, since, branch, account, upTo, ph.coop.core.accounting.close.ClosedBooks.PROFIT_LOSS_SUMMARY);
        BigDecimal balance = (BigDecimal) t.get("bal");
        if (balance.abs().compareTo(new BigDecimal("0.005")) < 0) return new Check("suspense", label, true, "Nothing is waiting in the suspense account " + account + ".", false);
        BigDecimal recent = balance.signum() > 0 ? (BigDecimal) t.get("dr") : (BigDecimal) t.get("cr");
        BigDecimal aged = ph.coop.core.accounting.SuspenseAging.aged(balance, recent);
        if (aged.signum() == 0)
            return new Check("suspense", label, true, peso(balance.abs()) + " is in the suspense account " + account + ", all of it from the last " + days + " days.", false);
        return new Check("suspense", label, false, peso(aged) + " of the " + peso(balance.abs()) + " in the suspense account " + account + " has waited longer than " + days
            + " days. Tell the accountant to move it to the right accounts (Back Office > General Journal).", false);
    }

    /** Vouchers dated that day that are encoded but not yet approved or posted, by kind. */
    private Check waitingVouchers(int branch, LocalDate day) {
        Map<String, Integer> byKind = new LinkedHashMap<>();
        jdbc.query("""
                SELECT y.TransTypeDesc, t.TR_CODE, COUNT(DISTINCT t.TR_CTLNO) FROM transsum t
                JOIN transdt d ON d.DTTR_BRCODE = t.TR_BRCODE AND d.DTTR_YEAR = t.TR_YEAR AND d.DTTR_MODULE = t.TR_MODULE AND d.DTTR_CODE = t.TR_CODE AND d.DTTR_CTLNO = t.TR_CTLNO
                LEFT JOIN transtype y ON y.TransTypeID = t.TR_CODE
                WHERE t.TR_BRCODE = ? AND t.TR_YEAR = ? AND t.TR_DATE = ? AND d.DTUPD_TAG = 2
                GROUP BY y.TransTypeDesc, t.TR_CODE
                ORDER BY t.TR_CODE
                """, (rs) -> { byKind.merge(rs.getString(1) == null ? "type " + rs.getInt(2) : rs.getString(1).trim(), rs.getInt(3), Integer::sum); },
            branch, day.getYear(), java.sql.Date.valueOf(day));
        String label = "Vouchers of the day approved and posted";
        if (byKind.isEmpty()) return new Check("vouchers", label, true, "Nothing is waiting.", false);
        List<String> parts = byKind.entrySet().stream().map((e) -> e.getValue() + " " + e.getKey()).toList();
        return new Check("vouchers", label, false, "Still waiting for approval or posting: " + join(parts) + ". They keep their date and can be finished after End Day.", false);
    }

    private Check approvals(int branch) {
        int n = count("SELECT COUNT(*) FROM ecis_fo_override WHERE branch_code = ? AND status = 'PENDING'", branch);
        String label = "Supervisor approvals answered";
        return n == 0 ? new Check("approvals", label, true, "None waiting.", false)
            : new Check("approvals", label, false, n + (n == 1 ? " request waits" : " requests wait") + " for a supervisor. A transaction waiting for one was not posted.", false);
    }

    private Check drafts(int branch) {
        int n = count("SELECT COUNT(*) FROM ecis_fo_draft WHERE branch_code = ?", branch);
        String label = "Front office drafts finished";
        return n == 0 ? new Check("drafts", label, true, "None open.", false)
            : new Check("drafts", label, false, n + (n == 1 ? " draft is" : " drafts are") + " not posted. Drafts are never posted by themselves.", false);
    }

    /**
     * Drawers whose latest count that day has a difference (short or over) not yet posted (Handover, Cash differences; {@code ecis_cash_difference}): must
     * pass, since until it is posted the books say the drawer holds cash it does not. Where cash differences are not set up, differences are only for review.
     */
    private Check differences(int branch, LocalDate day) {
        String label = "Cash shortages and overages posted";
        List<String> open = new ArrayList<>();
        List<String> done = new ArrayList<>();
        boolean posting = db.tableExists("ecis_cash_difference");
        try {
            Map<String, Object[]> latest = new LinkedHashMap<>();
            jdbc.query("SELECT id, event, number, variance FROM ecis_drawer_close WHERE branch_code = ? AND tr_date = ? ORDER BY event, number, id",
                (rs) -> { latest.put(rs.getInt(2) + "/" + rs.getInt(3), new Object[] {rs.getLong(1), new Drawer(rs.getInt(2), rs.getInt(3)), rs.getBigDecimal(4)}); },
                branch, java.sql.Date.valueOf(day));
            Set<Long> posted = new HashSet<>();
            if (posting) jdbc.query("SELECT drawer_close_id FROM ecis_cash_difference WHERE branch_code = ? AND tr_date = ?", (rs) -> { posted.add(rs.getLong(1)); },
                branch, java.sql.Date.valueOf(day));
            for (Object[] c : latest.values()) {
                BigDecimal v = (BigDecimal) c[2];
                if (!CashDifferenceRules.isDifference(v)) continue;
                String what = ((Drawer) c[1]).label() + " " + (v.signum() > 0 ? "over " : "short ") + peso(v.abs());
                (posted.contains((Long) c[0]) ? done : open).add(what);
            }
        } catch (DataAccessException e) {
            // drawer controls are not set up yet
        }
        if (!posting)
            return open.isEmpty() ? new Check("differences", "Drawers counted without a difference", true, "No differences.", false)
                : new Check("differences", "Drawers counted without a difference", false, "Counted with a difference: " + join(open) + ". The reasons were given at the count.", false);
        if (!open.isEmpty())
            return new Check("differences", label, false, "Not posted yet: " + join(open) + ". A head cashier who did not count the drawer posts it on Front Office > Handover, Cash differences.", true);
        return new Check("differences", label, true, done.isEmpty() ? "No drawer was counted with a difference." : "Posted: " + join(done) + ".", true);
    }

    private Check posted(int branch, LocalDate day) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM transsum WHERE TR_BRCODE = ? AND TR_YEAR = ? AND TR_DATE = ?", Integer.class, branch, day.getYear(), java.sql.Date.valueOf(day));
        int c = n == null ? 0 : n;
        return new Check("posted", "Transactions of the day", true, c == 0 ? "Nothing was posted." : c + (c == 1 ? " transaction" :  " transactions") + " dated on the day.", false);
    }

    private int count(String sql, int branch) {
        try {
            Integer n = jdbc.queryForObject(sql, Integer.class, branch);
            return n == null ? 0 : n;
        } catch (DataAccessException e) {
            return 0;
        }
    }
}

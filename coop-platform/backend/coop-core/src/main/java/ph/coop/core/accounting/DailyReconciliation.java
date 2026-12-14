package ph.coop.core.accounting;

import java.math.BigDecimal;
import java.sql.Date;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * The day's reconciliation, run by End Day: what the members' ledgers moved that day (sldtl, principal event 11) against what their control accounts moved
 * that day in the general ledger (gltrans), grouped as the SL reconciliation report groups them ({@link SlReconciliation}). A posting that wrote one side
 * and not the other, or the wrong account, shows here the same day, instead of in a month-end report. Only the day's rows are read (both tables are indexed
 * by date), so it takes a moment even on a large database; the full balance comparison stays on Reports > SL reconciliation.
 */
@Component
public class DailyReconciliation {

    private final JdbcTemplate jdbc;

    DailyReconciliation(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** The groups whose day's movements differ; empty when everything moved together (or nothing posts to a control account). */
    public List<SlReconciliation.Group> differences(int branch, LocalDate day) {
        List<SlReconciliation.Link> links = jdbc.query("""
                SELECT DISTINCT g.GLControlSLC_CODE, g.GLControlSLT_CODE, g.GLControlACCT_CODE FROM glcontrol g
                JOIN coa c ON c.COABR_CODE = g.GLControlBR_CODE AND c.COAID = g.GLControlACCT_CODE
                WHERE g.GLControlBR_CODE = ? AND g.GLControlSLE_CODE = 11 AND c.COAacct_type IN (1, 2, 3)
                ORDER BY g.GLControlSLC_CODE, g.GLControlSLT_CODE, g.GLControlACCT_CODE
                """, (rs, i) -> new SlReconciliation.Link(rs.getInt(1), rs.getInt(2), rs.getString(3).trim()), branch);
        if (links.isEmpty()) return List.of();
        List<Integer> classes = links.stream().map(SlReconciliation.Link::slc).distinct().sorted().toList();
        String in = String.join(", ", classes.stream().map((c) -> "?").toList());
        List<Object> args = new ArrayList<>(List.of(Date.valueOf(day), branch));
        args.addAll(classes);
        Map<String, BigDecimal> sl = new HashMap<>();
        jdbc.query("SELECT SLC_CODE, SLT_CODE, SUM(AMT) FROM sldtl WHERE TR_DATE = ? AND SL_BRCODE = ? AND SLE_CODE = 11 AND SLC_CODE IN (" + in + ") GROUP BY SLC_CODE, SLT_CODE ORDER BY SLC_CODE, SLT_CODE",
            (rs) -> { sl.put(rs.getInt(1) + "/" + rs.getInt(2), nz(rs.getBigDecimal(3))); }, args.toArray());
        Map<String, BigDecimal> gl = new HashMap<>();
        jdbc.query("""
                SELECT GLTransACCT_CODE, SUM(GLTransDR_AMT) + SUM(GLTransCR_AMT) FROM gltrans
                WHERE GLTransBR_CODE = ? AND GLTransTR_DATE = ? AND GLTransTR_CODE <> ?
                  AND GLTransACCT_CODE IN (SELECT GLControlACCT_CODE FROM glcontrol WHERE GLControlBR_CODE = ? AND GLControlSLE_CODE = 11)
                GROUP BY GLTransACCT_CODE ORDER BY GLTransACCT_CODE
                """, (rs) -> { gl.merge(rs.getString(1).trim(), nz(rs.getBigDecimal(2)), BigDecimal::add); },
            branch, Date.valueOf(day), ph.coop.core.accounting.close.ClosedBooks.PROFIT_LOSS_SUMMARY, branch);
        if (sl.isEmpty() && gl.isEmpty()) return List.of();
        Map<String, String> typeNames = new HashMap<>();
        jdbc.query("SELECT SLTypeSLC_CODE, SLTypeSLT_CODE, SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = ?",
            (rs) -> { typeNames.put(rs.getInt(1) + "/" + rs.getInt(2), rs.getString(3) == null ? "" : rs.getString(3).trim()); }, branch);
        Map<Integer, String> classNames = new HashMap<>();
        jdbc.query("SELECT SLClassID, SLClassDesc FROM slclass", (rs) -> { classNames.put(rs.getInt(1), rs.getString(2) == null ? "" : rs.getString(2).trim()); });
        SlReconciliation.Result r = SlReconciliation.reconcile(links, sl, gl, typeNames, classNames, Map.of());
        return r.groups().stream().filter((g) -> !g.reconciled()).toList();
    }

    private static BigDecimal nz(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }
}

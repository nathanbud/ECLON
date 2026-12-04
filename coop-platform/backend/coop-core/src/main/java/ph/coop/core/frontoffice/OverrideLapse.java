package ph.coop.core.frontoffice;

import org.springframework.jdbc.core.JdbcTemplate;
import ph.coop.core.audit.AuditLog;

/** End Day's part of the supervisor overrides ({@link OverrideController}). */
public final class OverrideLapse {

    private OverrideLapse() {}

    /**
     * Requests of the branch still waiting, and approvals not used, lapse when the business day ends, so one day's approval is never spent on a later day.
     * Does nothing on a database without the override table. Returns how many lapsed; each End Day that lapses any writes one audit row.
     */
    public static int lapse(JdbcTemplate jdbc, int branch, String by) {
        int n;
        try {
            n = jdbc.update("UPDATE ecis_fo_override SET status = 'LAPSED' WHERE branch_code = ? AND used_ref IS NULL AND status IN ('PENDING', 'APPROVED')", branch);
        } catch (org.springframework.dao.DataAccessException e) {
            return 0;
        }
        if (n > 0) AuditLog.write(jdbc, by, "fo.override.lapsed", "fo_override", String.valueOf(branch), null, n + " request(s) not used by the end of the business day lapsed", null);
        return n;
    }
}

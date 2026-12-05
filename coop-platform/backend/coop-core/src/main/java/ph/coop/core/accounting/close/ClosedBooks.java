package ph.coop.core.accounting.close;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import ph.coop.core.config.Policies;

/**
 * Which years are closed. A year counts as closed once it has a Closing Entry in the legacy ledger (transsum module 1, type 99), whether the
 * old system wrote it or this application did; the old system keeps no other closing date.
 */
@Component
public class ClosedBooks {

    /** Legacy transaction type of the year-end Closing Entry. */
    public static final int CLOSING_ENTRY = 99;
    /** Legacy transaction type 98 (Profit Loss Summ): one-sided running rows on the net surplus for the period account. */
    public static final int PROFIT_LOSS_SUMMARY = 98;
    private final JdbcTemplate jdbc;
    private final Policies policies;

    ClosedBooks(JdbcTemplate jdbc, Policies policies) {
        this.jdbc = jdbc;
        this.policies = policies;
    }

    /** The net surplus account the year-end close moves income and expenses to (Settings > System > Policies), or a refusal naming {@code what} cannot be done. */
    public String surplusAccount(String what) {
        return policies.account(Policies.YEAR_END_SURPLUS, what);
    }

    public boolean isClosed(int branch, int year) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM transsum WHERE TR_BRCODE = ? AND TR_YEAR = ? AND TR_MODULE = 1 AND TR_CODE = ?",
                Integer.class, branch, year, CLOSING_ENTRY);
        return n != null && n > 0;
    }

    /** The latest closed year, or null when none was ever closed. */
    public Integer lastClosedYear(int branch) {
        return jdbc.queryForObject("SELECT MAX(TR_YEAR) FROM transsum WHERE TR_BRCODE = ? AND TR_MODULE = 1 AND TR_CODE = ?", Integer.class, branch, CLOSING_ENTRY);
    }

    /**
     * The net surplus for the period account: the one chosen in Settings > System > Policies, else the branch's own (branches.ProfitLossAcct_Code), else none
     * (an empty code, which leaves nothing out). The old system's daily type 98 rows run on it, and the closing cancels them there with one-sided type 99 rows,
     * so both are left out wherever the ledger must balance.
     */
    public String profitLossAccount(int branch) {
        String chosen = policies.chosenAccount(Policies.PERIOD_SURPLUS);
        if (chosen != null) return chosen;
        List<String> a = jdbc.queryForList("SELECT ProfitLossAcct_Code FROM branches WHERE BranchesID = ?", String.class, branch);
        return a.isEmpty() || a.get(0) == null || a.get(0).isBlank() ? "" : a.get(0).trim();
    }
}

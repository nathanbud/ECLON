package ph.coop.core.frontoffice;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * The chart accounts the vault and the drawers keep their money in, as the cooperative linked them when it set up the cash types (glcontrol class 11: type 1
 * cash on hand, 3 cheques and other cash items, 97 ATM items; event 50 vault, 51 on hand, 52 cashier, 53 teller; the drawer number, 99 for a link that is not
 * per drawer). Nothing is assumed from another cooperative's chart; a drawer with no link is refused with directions to set it up.
 */
@Component
public class CashAccounts {

    static final int CASH = 1, CHEQUES = 3;

    private final JdbcTemplate jdbc;

    CashAccounts(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** The account a drawer (or the vault) keeps its cash in. */
    public String cash(int branch, int event, int number) {
        return link(branch, CASH, event, number);
    }

    /** The account a drawer (or the vault) keeps its cheques in; the vault's cheques are the ones on hand (event 51). */
    public String cheques(int branch, int event, int number) {
        return link(branch, CHEQUES, HandoverRules.chequeEvent(event), number);
    }

    private String link(int branch, int type, int event, int number) {
        int cts = event == HandoverRules.VAULT || event == HandoverRules.chequeEvent(HandoverRules.VAULT) ? HandoverRules.VAULT_NUMBER : number;
        List<String> a = jdbc.queryForList("""
                SELECT GLControlACCT_CODE FROM glcontrol WHERE GLControlBR_CODE = ? AND GLControlSLC_CODE = 11 AND GLControlSLT_CODE = ? AND GLControlSLE_CODE = ?
                  AND GLControlCTS_NUM IN (?, ?) ORDER BY CASE WHEN GLControlCTS_NUM = ? THEN 0 ELSE 1 END
                """, String.class, branch, type, event, cts, HandoverRules.VAULT_NUMBER, cts);
        if (a.isEmpty() || a.get(0) == null || a.get(0).isBlank()) {
            String what = (type == CHEQUES ? "cheques" : "cash") + " of " + (event == HandoverRules.VAULT || cts == HandoverRules.VAULT_NUMBER ? "the vault"
                : (event == HandoverRules.CASHIER ? "cashier " : "teller ") + number);
            throw new ResponseStatusException(HttpStatus.CONFLICT, "No chart account is set up for the " + what + ", so nothing was saved. An administrator sets up the cash "
                + "types and the drawer in Settings > Front Office > Cash and Tellers.");
        }
        return a.get(0).trim();
    }

    /** Every account a drawer or the vault keeps money in: the window side of a receipt or a payment. */
    public Set<String> all(int branch) {
        return new LinkedHashSet<>(jdbc.queryForList("SELECT DISTINCT GLControlACCT_CODE FROM glcontrol WHERE GLControlBR_CODE = ? AND GLControlSLC_CODE = 11 "
            + "AND GLControlSLT_CODE IN (1, 3, 97) AND GLControlSLE_CODE IN (50, 51, 52, 53) ORDER BY GLControlACCT_CODE", String.class, branch));
    }
}

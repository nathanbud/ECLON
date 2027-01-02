package ph.coop.core.frontoffice;

import static ph.coop.core.web.ApiErrors.conflict;

import java.sql.Date;
import java.time.LocalDate;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;

/** Members' receivable accounts ({@code ar}, class 13): one per member and type, opened by the first charge or an opening balance. Needs PostgreSQL V088. */
@Component
class ReceivableAccounts {

    private final JdbcTemplate jdbc;
    private final Db db;

    ReceivableAccounts(JdbcTemplate jdbc, Db db) {
        this.jdbc = jdbc;
        this.db = db;
    }

    boolean setUp() {
        return db.tableExists("ecis_charge_sheet");
    }

    void requireSetUp() {
        if (!setUp()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, DatabaseChanges.notSetUp("members' receivables"));
    }

    /** The member's account of the type that is not closed, or null. */
    Integer find(int branch, int clientId, int typeCode) {
        List<Integer> ref = jdbc.queryForList("SELECT ARREF_NO FROM ar WHERE ARBR_CODE = ? AND ClientIDAR = ? AND ARSLC_CODE = 13 AND ARSLT_CODE = ? AND COALESCE(ARSTATUS, 0) <> ? ORDER BY ARREF_NO LIMIT 1",
            Integer.class, branch, clientId, typeCode, ReceivableRules.CLOSED);
        return ref.isEmpty() ? null : ref.get(0);
    }

    /** The member's account of the type, opened when there is none. Inside the posting's transaction; the member is locked so two postings cannot both open one. */
    int findOrOpen(int branch, int clientId, int typeCode, LocalDate opened) {
        Integer ref = find(branch, clientId, typeCode);
        if (ref != null) return ref;
        if (jdbc.queryForList("SELECT ClientID FROM client WHERE ClientIDBrCode = ? AND ClientID = ? FOR UPDATE", branch, clientId).isEmpty())
            throw conflict("Member " + clientId + " is no longer in this branch, so nothing was posted. Reload, then check the member number.");
        ref = find(branch, clientId, typeCode);
        if (ref != null) return ref;
        List<Integer> top = jdbc.queryForList("SELECT MREF_NO FROM slmastersum WHERE MBR_CODE = ? AND MSLC_CODE = 13 AND MSLT_CODE = ? ORDER BY MREF_NO DESC LIMIT 1", Integer.class, branch, typeCode);
        int next = (top.isEmpty() ? 0 : top.get(0)) + 1;
        jdbc.update("INSERT INTO slmastersum (MBR_CODE, MSLC_CODE, MSLT_CODE, MREF_NO, MCLIENTID) VALUES (?, 13, ?, ?, ?)", branch, typeCode, next, clientId);
        jdbc.update("INSERT INTO ar (ARBR_CODE, ARSLC_CODE, ARSLT_CODE, ARREF_NO, ClientIDAR, ARSTATUS, ARTR_DATE, ARINT_RATE) VALUES (?, 13, ?, ?, ?, ?, ?, 0)",
            branch, typeCode, next, clientId, ReceivableRules.CURRENT, Date.valueOf(opened));
        return next;
    }
}

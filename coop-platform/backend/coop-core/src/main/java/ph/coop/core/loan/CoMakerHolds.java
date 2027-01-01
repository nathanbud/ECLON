package ph.coop.core.loan;


import static ph.coop.core.web.ApiErrors.bad;import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * The amount each co-maker agreed to cover on a loan application, and the hold that protects it.
 * <p>
 * The amount is recorded with the application ({@code ecis_loan_comaker}) together with the co-maker's own account it will be held on: a savings
 * account (class 22), time deposit (class 24) or share capital (class 31), which is where the old system's holds of this kind sit. The hold itself is written when the
 * release voucher is posted, like the old system's: a {@code hold} row of reason 1 (Collateral), described "CM to &lt;borrower&gt;" and
 * referencing "CV#&lt;voucher number&gt;". An amount can only be held if the account's balance, less holds already on it, covers it, and this is
 * checked again at posting. {@link #release} lifts it once the loan is paid (see {@link HoldReleaseController}): an opposite row is
 * added, as posted holds are never changed, so every sum of an account's holds counts it at once.
 */
@Component
public class CoMakerHolds {

    private static final int SAVINGS = 22, TIME_DEPOSIT = 24, SHARE_CAPITAL = 31, ACTIVE = 15, COLLATERAL = 1;

    /** What the clerk typed for one co-maker. */
    public record Request(int clientId, BigDecimal amount, int slc, int slt, int refNo) {}

    /** An account of a co-maker a hold can go on. */
    public record HoldAccount(int slc, int slt, int refNo, String type, BigDecimal balance, BigDecimal held, BigDecimal available, boolean preferred) {}

    /** A saved co-maker amount, with the hold's state. */
    public record Saved(int clientId, String name, BigDecimal amount, int slc, int slt, int refNo, String accountType, boolean placed, boolean released) {}

    private final JdbcTemplate jdbc;

    private final Clock clock;
    private final ph.coop.core.db.Db db;

    CoMakerHolds(JdbcTemplate jdbc, Clock clock, ph.coop.core.db.Db db) {
        this.db = db;
        this.jdbc = jdbc;
        this.clock = clock;
    }


    /** The active accounts of a member of a type the administrator allows holds on (see {@code ecis_hold_setting}), with what is on hold and what is free. */
    public List<HoldAccount> accounts(int branch, int client) {
        List<HoldAccount> out = new ArrayList<>(accounts("sd", "SD", SAVINGS, "", branch, client));
        out.addAll(accounts("sc", "SC", SHARE_CAPITAL, "", branch, client));
        // a certificate already on a voucher that pays it out or renews it is leaving, so nothing more can be held on it
        accounts("td", "TD", TIME_DEPOSIT, """
                 AND NOT EXISTS (SELECT 1 FROM transdt w WHERE w.DTTR_BRCODE = s.TDBR_CODE AND w.DTTR_YEAR >= %d AND w.DTTR_MODULE = 2 AND w.DTTR_CODE = 21 AND w.DTUPD_TAG = 2
                   AND w.ClientIDDT = s.ClientIDTD AND w.DTSLC_CODE = s.TDSLC_CODE AND w.DTSLT_CODE = s.TDSLT_CODE AND w.DTREF_NO = s.TDREF_NO AND w.DTSLE_CODE = 11 AND w.DTAMT > 0)
                """.formatted(LocalDate.now(clock).getYear() - 1), branch, client).stream().filter((a) -> a.balance().signum() > 0).forEach(out::add); // a paid-out certificate keeps its active row
        return out;
    }

    /** {@code p} is the prefix of the master table's columns (sd: SD, sc: SC, td: TD). */
    private List<HoldAccount> accounts(String table, String p, int slc, String and, int branch, int client) {
        return jdbc.query("""
                SELECT s.@SLC_CODE, s.@SLT_CODE, s.@REF_NO, t.SLTypeM_DESC,
                       (SELECT COALESCE(-SUM(d.AMT), 0) FROM sldtl d WHERE d.SL_BRCODE = s.@BR_CODE AND d.SL_CLIENTID = s.ClientID@ AND d.SLC_CODE = s.@SLC_CODE
                          AND d.SLT_CODE = s.@SLT_CODE AND d.REF_NO = s.@REF_NO AND d.SLE_CODE = 11),
                       (SELECT COALESCE(SUM(h.HHELD_AMT), 0) FROM hold h WHERE h.HBR_CODE = s.@BR_CODE AND h.ClientIDH = s.ClientID@ AND h.HSLC_CODE = s.@SLC_CODE
                          AND h.HSLT_CODE = s.@SLT_CODE AND h.HREF_NO = s.@REF_NO),
                       hs.is_default
                FROM %s s LEFT JOIN sltype t ON t.SLTypeBR_CODE = s.@BR_CODE AND t.SLTypeSLC_CODE = s.@SLC_CODE AND t.SLTypeSLT_CODE = s.@SLT_CODE
                JOIN ecis_hold_setting hs ON hs.branch_code = s.@BR_CODE AND hs.slc_code = s.@SLC_CODE AND hs.slt_code = s.@SLT_CODE AND hs.holdable = 1
                WHERE s.@BR_CODE = ? AND s.ClientID@ = ? AND s.@SLC_CODE = ? AND s.@STATUS = ?
                """.formatted(table).replace("@", p) + and + " ORDER BY s." + p + "SLT_CODE, s." + p + "REF_NO", (rs, i) -> account(rs), branch, client, slc, ACTIVE);
    }

    private static HoldAccount account(java.sql.ResultSet rs) throws java.sql.SQLException {
        BigDecimal balance = rs.getBigDecimal(5), held = rs.getBigDecimal(6);
        BigDecimal free = balance.subtract(held);
        return new HoldAccount(rs.getInt(1), rs.getInt(2), rs.getInt(3), rs.getString(4), balance, held, free.signum() < 0 ? BigDecimal.ZERO : free, rs.getInt(7) == 1);
    }

    private Optional<HoldAccount> find(int branch, int client, int slc, int slt, int ref) {
        return accounts(branch, client).stream().filter((a) -> a.slc() == slc && a.slt() == slt && a.refNo() == ref).findFirst();
    }

    /** Refuses the request unless every amount belongs to a co-maker of the application and fits in the free balance of their own account. */
    public void validate(int branch, int borrower, List<Integer> coMakers, List<Request> requests) {
        if (requests == null || requests.isEmpty()) return;
        Set<Integer> seen = new HashSet<>();
        for (Request r : requests) {
            if (coMakers == null || !coMakers.contains(r.clientId())) throw bad("Member " + r.clientId() + " is not one of the co-makers.");
            if (r.clientId() == borrower) throw bad("A borrower cannot be their own co-maker.");
            if (!seen.add(r.clientId())) throw bad("Member " + r.clientId() + " is listed twice.");
            if (r.amount() == null || r.amount().signum() <= 0 || r.amount().scale() > 2) throw bad("The amount co-made by member " + r.clientId() + " must be more than zero, with at most 2 decimals.");
            if (r.slc() != SAVINGS && r.slc() != TIME_DEPOSIT && r.slc() != SHARE_CAPITAL) throw bad("A hold can only go on a savings, time deposit or share capital account.");
            HoldAccount a = find(branch, r.clientId(), r.slc(), r.slt(), r.refNo())
                .orElseThrow(() -> bad("Member " + r.clientId() + " has no active account " + r.slc() + "/" + r.slt() + "/" + r.refNo() + " to hold the amount on."));
            if (r.amount().compareTo(a.available()) > 0) throw bad("Member " + r.clientId() + " has only " + a.available().toPlainString() + " free on that account, not " + r.amount().toPlainString() + ".");
        }
    }

    /** Records the amounts with the application. No hold is written yet. */
    public void save(int branch, long applicationId, List<Request> requests) {
        if (requests == null) return;
        for (Request r : requests) {
            jdbc.update("INSERT INTO ecis_loan_comaker (branch_code, application_id, comaker_client, amount, hold_slc, hold_slt, hold_ref_no) VALUES (?, ?, ?, ?, ?, ?, ?)",
                branch, applicationId, r.clientId(), r.amount(), r.slc(), r.slt(), r.refNo());
        }
    }

    /** The amounts saved for an application. */
    public List<Saved> forApplication(int branch, long applicationId) {
        return jdbc.query("""
                SELECT c.comaker_client, CONCAT_WS(' ', k.FName, k.LName), c.amount, c.hold_slc, c.hold_slt, c.hold_ref_no, t.SLTypeM_DESC, c.placed_at, %s
                FROM ecis_loan_comaker c
                LEFT JOIN client k ON k.ClientIDBrCode = c.branch_code AND k.ClientID = c.comaker_client
                LEFT JOIN sltype t ON t.SLTypeBR_CODE = c.branch_code AND t.SLTypeSLC_CODE = c.hold_slc AND t.SLTypeSLT_CODE = c.hold_slt
                WHERE c.branch_code = ? AND c.application_id = ? ORDER BY c.id
                """.formatted(db.tableExists("ecis_hold_release") ? "(SELECT COUNT(*) FROM ecis_hold_release r WHERE r.comaker_id = c.id AND r.status = 'APPROVED')" : "0"), (rs, i) -> new Saved(rs.getInt(1), rs.getString(2), rs.getBigDecimal(3), rs.getInt(4), rs.getInt(5), rs.getInt(6), rs.getString(7), rs.getTimestamp(8) != null, rs.getInt(9) > 0),
            branch, applicationId);
    }

    /**
     * Writes the holds for the application whose release voucher is being posted. Must run inside the posting transaction. Each amount is checked
     * again; if a co-maker has spent the balance since the application, posting stops with a message saying who.
     */
    public int placeForVoucher(int branch, int year, long controlNo, int userId, LocalDate day) {
        List<long[]> apps = jdbc.query("SELECT ID, CLIENTID FROM loanapp WHERE BR_CODE = ? AND TR_CTLNO = ? AND APPRV_DATE >= ? AND APPRV_DATE < ?",
            (rs, i) -> new long[] { rs.getLong(1), rs.getLong(2) }, branch, controlNo, LocalDate.of(year, 1, 1).toString(), LocalDate.of(year + 1, 1, 1).toString());
        int placed = 0;
        for (long[] app : apps) {
            List<String> borrower = jdbc.query("SELECT CONCAT_WS(' ', FName, LName) FROM client WHERE ClientIDBrCode = ? AND ClientID = ?", (rs, i) -> rs.getString(1), branch, app[1]);
            String text = "CM to " + (borrower.isEmpty() ? app[1] : borrower.get(0));
            List<Object[]> rows = jdbc.query("SELECT id, comaker_client, amount, hold_slc, hold_slt, hold_ref_no FROM ecis_loan_comaker WHERE branch_code = ? AND application_id = ? AND placed_at IS NULL ORDER BY id FOR UPDATE",
                (rs, i) -> new Object[] { rs.getLong(1), rs.getInt(2), rs.getBigDecimal(3), rs.getInt(4), rs.getInt(5), rs.getInt(6) }, branch, app[0]);
            for (Object[] r : rows) {
                int client = (Integer) r[1], slc = (Integer) r[3], slt = (Integer) r[4], ref = (Integer) r[5];
                BigDecimal amount = (BigDecimal) r[2];
                HoldAccount a = find(branch, client, slc, slt, ref).orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT,
                    "Co-maker " + client + " no longer has an active account " + slc + "/" + slt + "/" + ref + " that can take a hold, to hold " + amount.toPlainString() + " on."));
                if (amount.compareTo(a.available()) > 0) throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Co-maker " + client + " has only " + a.available().toPlainString() + " free on account " + slc + "/" + slt + "/" + ref + ", not the " + amount.toPlainString() + " agreed.");
                jdbc.update("INSERT INTO hold (HBR_CODE, HSLC_CODE, HSLT_CODE, HREF_NO, ClientIDH, HHELD_AMT, HHOLD_CODE, HHOLDDESCR, HHOLDDATE, HOL_REFNO) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    branch, slc, slt, ref, client, amount, COLLATERAL, text.length() > 200 ? text.substring(0, 200) : text, day.toString(), "CV#" + controlNo);
                jdbc.update("UPDATE ecis_loan_comaker SET placed_at = NOW(), placed_by = ? WHERE id = ?", userId, r[0]);
                placed++;
            }
        }
        return placed;
    }

    /** How a release row names the hold it lifts: the same account and reference, and the hold's own words and date (voucher numbers start again each year). */
    private static String releaseText(String holdText, LocalDate heldOn) {
        String end = " (held " + heldOn + ")", text = "Released " + holdText.replaceAll("\\s+", " ").strip();
        return (text.length() + end.length() > 200 ? text.substring(0, 200 - end.length()) : text) + end;
    }

    private record Held(String text, LocalDate on, String reference) {}

    /** Lifts the placed hold of one co-maker entry by adding its opposite row. The caller has checked the loan and holds the request's lock. */
    void release(int branch, long coMakerId, LocalDate day) {
        Object[] c = jdbc.query("""
                SELECT c.comaker_client, c.amount, c.hold_slc, c.hold_slt, c.hold_ref_no, a.TR_CTLNO, a.APPRV_DATE
                FROM ecis_loan_comaker c JOIN loanapp a ON a.BR_CODE = c.branch_code AND a.ID = c.application_id
                WHERE c.branch_code = ? AND c.id = ? AND c.placed_at IS NOT NULL
                """, (rs, i) -> new Object[] { rs.getInt(1), rs.getBigDecimal(2), rs.getInt(3), rs.getInt(4), rs.getInt(5), rs.getLong(6), rs.getDate(7) }, branch, coMakerId).stream().findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "Nothing is on hold for this co-maker, so nothing was released."));
        BigDecimal amount = (BigDecimal) c[1];
        // the account's rows with this voucher's reference: the hold, and its release if there is one
        List<Held> on = new ArrayList<>();
        Set<String> gone = new HashSet<>();
        jdbc.query("""
                SELECT HHELD_AMT, HHOLDDESCR, HHOLDDATE, HOL_REFNO FROM hold
                WHERE HBR_CODE = ? AND ClientIDH = ? AND HSLC_CODE = ? AND HSLT_CODE = ? AND HREF_NO = ? AND HOL_REFNO = ? AND HHOLD_CODE = ? AND HHOLDDATE >= ? ORDER BY HHOLDDATE
                """, (rs) -> {
                BigDecimal held = rs.getBigDecimal(1);
                if (held.signum() < 0) gone.add(rs.getString(2));
                else if (held.compareTo(amount) == 0) on.add(new Held(rs.getString(2), rs.getDate(3).toLocalDate(), rs.getString(4)));
            }, branch, c[0], c[2], c[3], c[4], "CV#" + c[5], COLLATERAL, c[6]);
        Held h = on.stream().filter((x) -> !gone.contains(releaseText(x.text(), x.on()))).findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT,
            "The hold of " + amount.toPlainString() + " for voucher " + c[5] + " was not found on the co-maker's account, so nothing was released. Ask an administrator to check the account's holds."));
        jdbc.update("INSERT INTO hold (HBR_CODE, HSLC_CODE, HSLT_CODE, HREF_NO, ClientIDH, HHELD_AMT, HHOLD_CODE, HHOLDDESCR, HHOLDDATE, HOL_REFNO) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            branch, c[2], c[3], c[4], c[0], amount.negate(), COLLATERAL, releaseText(h.text(), h.on()), java.sql.Date.valueOf(day), h.reference());
    }

    /** An amount already on hold on the member's account because they are a co-maker. */
    public record PlacedNotice(BigDecimal amount, int slc, int slt, int refNo, String accountType, String borrower, String reference, java.time.LocalDate since) {}

    /** An amount the member agreed to cover on an application whose release has not been posted yet, so nothing is held for it yet. */
    public record PendingNotice(BigDecimal amount, int slc, int slt, int refNo, String accountType, String borrower, long applicationId) {}

    public record Notice(List<PlacedNotice> placed, List<PendingNotice> pending, BigDecimal totalHeld, BigDecimal totalPending) {}

    /**
     * What the member is bound to as a co-maker: holds placed for it (the old system's own "CM to ..." holds included) and amounts agreed on
     * applications that are not released yet. Shown on the member's share capital, savings and time deposit tabs.
     */
    public Notice noticeFor(int branch, int client) {
        Set<String> gone = new HashSet<>(jdbc.query("""
                SELECT HSLC_CODE, HSLT_CODE, HREF_NO, HOL_REFNO, HHOLDDESCR FROM hold WHERE HBR_CODE = ? AND ClientIDH = ? AND HHOLD_CODE = ? AND HHELD_AMT < 0 ORDER BY HHOLDDATE
                """, (rs, i) -> rs.getInt(1) + "/" + rs.getInt(2) + "/" + rs.getInt(3) + "/" + rs.getString(4) + "/" + rs.getString(5), branch, client, COLLATERAL));
        List<PlacedNotice> placed = jdbc.query("""
                SELECT h.HHELD_AMT, h.HSLC_CODE, h.HSLT_CODE, h.HREF_NO, t.SLTypeM_DESC, h.HHOLDDESCR, h.HOL_REFNO, h.HHOLDDATE
                FROM hold h LEFT JOIN sltype t ON t.SLTypeBR_CODE = h.HBR_CODE AND t.SLTypeSLC_CODE = h.HSLC_CODE AND t.SLTypeSLT_CODE = h.HSLT_CODE
                WHERE h.HBR_CODE = ? AND h.ClientIDH = ? AND h.HHOLD_CODE = ? AND h.HHOLDDESCR LIKE 'CM to %' AND h.HHELD_AMT > 0
                ORDER BY h.HHOLDDATE DESC
                """, (rs, i) -> new PlacedNotice(rs.getBigDecimal(1), rs.getInt(2), rs.getInt(3), rs.getInt(4), rs.getString(5), rs.getString(6).substring(6).trim(), rs.getString(7),
                    rs.getDate(8) == null ? null : rs.getDate(8).toLocalDate()), branch, client, COLLATERAL)
            .stream().filter((p) -> p.since() == null || !gone.contains(p.slc() + "/" + p.slt() + "/" + p.refNo() + "/" + p.reference() + "/" + releaseText("CM to " + p.borrower(), p.since()))).toList();
        List<PendingNotice> pending = jdbc.query("""
                SELECT c.amount, c.hold_slc, c.hold_slt, c.hold_ref_no, t.SLTypeM_DESC, CONCAT_WS(' ', k.FName, k.LName), c.application_id
                FROM ecis_loan_comaker c
                JOIN loanapp a ON a.BR_CODE = c.branch_code AND a.ID = c.application_id AND a.STATUSID IN (1, 2, 3)
                LEFT JOIN client k ON k.ClientIDBrCode = a.BR_CODE AND k.ClientID = a.CLIENTID
                LEFT JOIN sltype t ON t.SLTypeBR_CODE = c.branch_code AND t.SLTypeSLC_CODE = c.hold_slc AND t.SLTypeSLT_CODE = c.hold_slt
                WHERE c.branch_code = ? AND c.comaker_client = ? AND c.placed_at IS NULL ORDER BY c.id
                """, (rs, i) -> new PendingNotice(rs.getBigDecimal(1), rs.getInt(2), rs.getInt(3), rs.getInt(4), rs.getString(5), rs.getString(6), rs.getLong(7)), branch, client);
        return new Notice(placed, pending, placed.stream().map(PlacedNotice::amount).reduce(BigDecimal.ZERO, BigDecimal::add),
            pending.stream().map(PendingNotice::amount).reduce(BigDecimal.ZERO, BigDecimal::add));
    }
}

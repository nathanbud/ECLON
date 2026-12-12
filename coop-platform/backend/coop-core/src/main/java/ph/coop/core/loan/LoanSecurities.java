package ph.coop.core.loan;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.config.Policies;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;

/**
 * What a loan needs before its money is released (ecis_loan_security, V077; CDA MC 2024-07 Article II sections 1 and 4): the inscription of its real
 * estate or chattel mortgage, and insurance or a Loan Protection Plan covering it. Insert-only; the newest record of a kind counts. The release
 * voucher (Front Office > Disbursements) is refused until they are recorded, while their policies are on.
 */
@Component
public class LoanSecurities {

    static final String LIEN = "LIEN", INSURANCE = "INSURANCE";
    private static final int LOAN_CLASS = 12;

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Policies policies;
    private final Clock clock;

    LoanSecurities(JdbcTemplate jdbc, Db db, Policies policies, Clock clock) {
        this.jdbc = jdbc;
        this.db = db;
        this.policies = policies;
        this.clock = clock;
    }

    /** One record: for a lien, provider is the registry and reference the entry number; for insurance, the insurer and the policy or certificate. */
    public record Security(long id, String kind, String provider, String reference, LocalDate doneOn, LocalDate validUntil, BigDecimal amount, String note,
                           String recordedBy, LocalDateTime recordedAt) {}

    public record SecurityIn(String kind, String provider, String reference, LocalDate doneOn, LocalDate validUntil, BigDecimal amount, String note) {}

    boolean available() {
        return db.tableExists("ecis_loan_security");
    }

    List<Security> all(int branch, long applicationId) {
        if (!available()) return List.of();
        return jdbc.query("""
                SELECT id, kind, provider, reference, done_on, valid_until, amount, note, recorded_by, recorded_at FROM ecis_loan_security
                WHERE branch_code = ? AND application_id = ? ORDER BY id DESC""",
            (rs, i) -> new Security(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getDate(5).toLocalDate(),
                rs.getDate(6) == null ? null : rs.getDate(6).toLocalDate(), rs.getBigDecimal(7), rs.getString(8), rs.getString(9), rs.getTimestamp(10).toLocalDateTime()),
            branch, applicationId);
    }

    /** Whether the loan's collateral is a mortgage that is inscribed: real estate or a chattel, with a value. */
    boolean lienNeeded(int branch, long applicationId) {
        List<Map<String, Object>> r = jdbc.queryForList("""
                SELECT c.CollateralTypeOLDID code, l.LoanCOLLAMT val FROM loanapp a
                JOIN loan l ON l.LoanBR_CODE = a.BR_CODE AND l.LoanSLC_CODE = a.SLC_CODE AND l.LoanSLT_CODE = a.SLT_CODE AND l.LoanREF_NO = a.REF_NO
                JOIN collateraltype c ON c.CollateralTypeID = l.LoanCOLLTYPE
                WHERE a.BR_CODE = ? AND a.ID = ? AND a.SLC_CODE = ?""", branch, applicationId, LOAN_CLASS);
        if (r.isEmpty()) return false;
        String code = (String) r.get(0).get("code");
        BigDecimal value = (BigDecimal) r.get(0).get("val");
        if (!LendingChecks.secures(code, value)) return false;
        LendingRules.CollateralKind k = LendingRules.CollateralKind.of(code);
        return k == LendingRules.CollateralKind.REAL_ESTATE || k == LendingRules.CollateralKind.CHATTEL;
    }

    /** Records one; the caller has checked the person may and the loan is not released. */
    Security record(int branch, long applicationId, BigDecimal loanAmount, SecurityIn in, String username) {
        if (!available()) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("recording mortgage inscriptions and loan insurance"));
        if (in == null) throw bad("Fill in the record, then save it.");
        String kind = in.kind() == null ? "" : in.kind().trim().toUpperCase(Locale.ENGLISH);
        if (!kind.equals(LIEN) && !kind.equals(INSURANCE)) throw bad("Choose whether this is the mortgage's inscription or the loan's insurance. Nothing was saved.");
        boolean lien = kind.equals(LIEN);
        String provider = trim(in.provider()), reference = trim(in.reference()), note = trim(in.note());
        if (provider.length() < 2 || provider.length() > 120) {
            throw bad((lien ? "Give the registry where the mortgage is inscribed (Registry of Deeds, LTO …)" : "Give the insurer or the Loan Protection Plan") + ", 2 to 120 characters. Nothing was saved.");
        }
        if (reference.isEmpty() || reference.length() > 60) {
            throw bad((lien ? "Give the entry number of the inscription" : "Give the policy or certificate number") + ", up to 60 characters. Nothing was saved.");
        }
        if (note.length() > 500) throw bad("Shorten the note to 500 characters. Nothing was saved.");
        LocalDate today = LocalDate.now(clock);
        if (in.doneOn() == null || (lien && in.doneOn().isAfter(today)) || in.doneOn().isBefore(today.minusYears(5))) {
            throw bad((lien ? "Give the day it was inscribed: today or earlier" : "Give the day the cover starts") + ", within the past five years. Nothing was saved.");
        }
        LocalDate until = null;
        BigDecimal amount = null;
        if (!lien) {
            until = in.validUntil();
            if (until == null || until.isBefore(in.doneOn())) throw bad("Give the day the cover ends, on or after the day it starts. Nothing was saved.");
            amount = in.amount();
            if (amount == null || amount.signum() <= 0 || amount.scale() > 2) throw bad("Give the amount covered, more than zero with at most 2 decimals. Nothing was saved.");
        }
        LocalDateTime now = LocalDateTime.now(clock);
        long id = db.insertReturningId("""
                INSERT INTO ecis_loan_security (branch_code, application_id, kind, provider, reference, done_on, valid_until, amount, note, recorded_by, recorded_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""", "id", branch, applicationId, kind, provider, reference, in.doneOn(), until, amount,
            note.isEmpty() ? null : note, username, now);
        AuditLog.write(jdbc, username, lien ? "loan.application.lien" : "loan.application.insurance", "loanapp", branch + "/" + applicationId, null,
            provider + " " + reference + " " + in.doneOn() + (lien ? "" : " to " + until + ", covers " + amount.toPlainString()), null);
        return new Security(id, kind, provider, reference, in.doneOn(), until, amount, note.isEmpty() ? null : note, username, now);
    }

    /** What stands in the way of releasing an application's loan today; empty when nothing does. */
    public List<String> missing(int branch, long applicationId) {
        boolean needLien = policies.on(Policies.LOAN_REQUIRE_LIEN), needInsurance = policies.on(Policies.LOAN_REQUIRE_INSURANCE);
        List<String> out = new ArrayList<>();
        if (!needLien && !needInsurance) return out;
        if (!available()) {
            out.add(DatabaseChanges.notSetUp("recording the mortgage inscription and insurance a release waits for").replace("so nothing was done", "so this loan cannot be released"));
            return out;
        }
        if (needLien && lienNeeded(branch, applicationId)
            && jdbc.queryForObject("SELECT COUNT(*) FROM ecis_loan_security WHERE branch_code = ? AND application_id = ? AND kind = ?", Integer.class, branch, applicationId, LIEN) == 0) {
            out.add("The mortgage on the loan's collateral is not recorded as inscribed, and no loan on real estate or a chattel is released before it is (CDA MC 2024-07). "
                + "Record the inscription in the loan application (Lien and insurance).");
        }
        if (needInsurance) {
            List<Map<String, Object>> ins = jdbc.queryForList("""
                    SELECT done_on, valid_until, amount FROM ecis_loan_security WHERE branch_code = ? AND application_id = ? AND kind = ? ORDER BY id DESC LIMIT 1""",
                branch, applicationId, INSURANCE);
            if (ins.isEmpty()) {
                out.add("No insurance or Loan Protection Plan is recorded for this loan, and every loan is covered before release (CDA MC 2024-07). "
                    + "Record it in the loan application (Lien and insurance).");
            } else {
                LocalDate today = LocalDate.now(clock);
                LocalDate from = ((java.sql.Date) ins.get(0).get("done_on")).toLocalDate(), until = ((java.sql.Date) ins.get(0).get("valid_until")).toLocalDate();
                BigDecimal covered = (BigDecimal) ins.get(0).get("amount");
                BigDecimal loan = loanAmount(branch, applicationId);
                if (today.isBefore(from) || today.isAfter(until)) {
                    out.add("The loan's insurance is in force from " + from + " to " + until + ", not today. Record the cover in force on the day of release.");
                } else if (loan != null && covered.compareTo(loan) < 0) {
                    out.add("The loan's insurance covers " + LendingRules.money(covered) + ", less than the " + LendingRules.money(loan) + " loan. Record a cover for the whole loan.");
                }
            }
        }
        return out;
    }

    /** The application a release voucher belongs to, or null when it is not a loan application's. */
    public Long applicationOfVoucher(int branch, int year, long controlNo, int code) {
        List<Long> r = jdbc.queryForList("""
                SELECT ID FROM loanapp WHERE BR_CODE = ? AND TR_CODE = ? AND TR_CTLNO = ? AND STATUSID = 3 AND APPRV_DATE >= ? AND APPRV_DATE < ? ORDER BY ID""",
            Long.class, branch, code, controlNo, LocalDate.of(year, 1, 1), LocalDate.of(year + 1, 1, 1));
        return r.isEmpty() ? null : r.get(0);
    }

    private BigDecimal loanAmount(int branch, long applicationId) {
        List<BigDecimal> r = jdbc.queryForList("""
                SELECT l.LoanPAMT FROM loanapp a JOIN loan l ON l.LoanBR_CODE = a.BR_CODE AND l.LoanSLC_CODE = a.SLC_CODE AND l.LoanSLT_CODE = a.SLT_CODE AND l.LoanREF_NO = a.REF_NO
                WHERE a.BR_CODE = ? AND a.ID = ?""", BigDecimal.class, branch, applicationId);
        return r.isEmpty() ? null : r.get(0);
    }

    private static String trim(String s) {
        return s == null ? "" : s.trim();
    }

    private static ResponseStatusException bad(String m) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
    }
}

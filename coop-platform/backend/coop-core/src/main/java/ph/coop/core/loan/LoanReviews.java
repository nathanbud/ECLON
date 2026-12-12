package ph.coop.core.loan;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.config.Policies;
import ph.coop.core.connection.DatabaseChanges;
import ph.coop.core.db.Db;

/**
 * The credit investigation and the borrower's counselling recorded on a loan application (ecis_loan_review, V076; CDA MC 2024-07 Article II section 4
 * and Article V section 2). Insert-only: every record is kept, the newest of a kind counts. Approval waits for both while their policies are on.
 */
@Component
class LoanReviews {

    static final String CI = "CREDIT_INVESTIGATION", COUNSELLING = "COUNSELLING";
    static final Set<String> RECOMMENDATIONS = Set.of("APPROVE", "APPROVE_LOWER", "DECLINE");

    private final JdbcTemplate jdbc;
    private final Db db;
    private final Policies policies;
    private final Clock clock;

    LoanReviews(JdbcTemplate jdbc, Db db, Policies policies, Clock clock) {
        this.jdbc = jdbc;
        this.db = db;
        this.policies = policies;
        this.clock = clock;
    }

    /** One record. {@code recommendation} and {@code recommendedAmount} only for a credit investigation. */
    public record Review(long id, String kind, LocalDate doneOn, String doneBy, String recommendation, BigDecimal recommendedAmount, String findings,
                         String recordedBy, LocalDateTime recordedAt) {}

    /** What the person types. */
    public record ReviewIn(String kind, LocalDate doneOn, String doneBy, String recommendation, BigDecimal recommendedAmount, String findings) {}

    boolean available() {
        return db.tableExists("ecis_loan_review");
    }

    /** Every record of the application, newest first. Empty where the database is not set up for them. */
    List<Review> all(int branch, long applicationId) {
        if (!available()) return List.of();
        return jdbc.query("""
                SELECT id, kind, done_on, done_by, recommendation, recommended_amount, findings, recorded_by, recorded_at FROM ecis_loan_review
                WHERE branch_code = ? AND application_id = ? ORDER BY id DESC""",
            (rs, i) -> new Review(rs.getLong(1), rs.getString(2), rs.getDate(3).toLocalDate(), rs.getString(4), rs.getString(5), rs.getBigDecimal(6), rs.getString(7),
                rs.getString(8), rs.getTimestamp(9).toLocalDateTime()), branch, applicationId);
    }

    /** Records one; the caller has checked the person may and the application is still to be approved. */
    Review record(int branch, long applicationId, BigDecimal loanAmount, ReviewIn in, String username) {
        if (!available()) throw new ResponseStatusException(HttpStatus.CONFLICT, DatabaseChanges.notSetUp("recording credit investigations and counselling"));
        if (in == null) throw bad("Fill in the record, then save it.");
        String kind = in.kind() == null ? "" : in.kind().trim().toUpperCase(Locale.ENGLISH);
        if (!kind.equals(CI) && !kind.equals(COUNSELLING)) throw bad("Choose whether this is the credit investigation or the counselling. Nothing was saved.");
        LocalDate today = LocalDate.now(clock);
        if (in.doneOn() == null || in.doneOn().isAfter(today) || in.doneOn().isBefore(today.minusYears(1))) {
            throw bad("Give the day it was done: today or earlier, within the past year. Nothing was saved.");
        }
        String by = in.doneBy() == null ? "" : in.doneBy().trim();
        if (by.length() < 2 || by.length() > 120) throw bad("Give the name of the person who did it (2 to 120 characters). Nothing was saved.");
        String findings = in.findings() == null ? "" : in.findings().trim();
        if (findings.length() < 10 || findings.length() > 2000) {
            throw bad((kind.equals(CI) ? "Write what the investigation found" : "Write what was discussed with the borrower") + " (10 to 2,000 characters). Nothing was saved.");
        }
        String rec = null;
        BigDecimal lower = null;
        if (kind.equals(CI)) {
            rec = in.recommendation() == null ? "" : in.recommendation().trim().toUpperCase(Locale.ENGLISH);
            if (!RECOMMENDATIONS.contains(rec)) throw bad("Choose the investigation's recommendation: approve, approve a lower amount, or decline. Nothing was saved.");
            if (rec.equals("APPROVE_LOWER")) {
                lower = in.recommendedAmount();
                if (lower == null || lower.signum() <= 0 || lower.scale() > 2 || lower.compareTo(loanAmount) >= 0) {
                    throw bad("Give the lower amount recommended: more than zero and less than the " + LendingRules.money(loanAmount) + " applied for. Nothing was saved.");
                }
            }
        }
        LocalDateTime now = LocalDateTime.now(clock);
        long id = db.insertReturningId("""
                INSERT INTO ecis_loan_review (branch_code, application_id, kind, done_on, done_by, recommendation, recommended_amount, findings, recorded_by, recorded_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""", "id", branch, applicationId, kind, in.doneOn(), by, rec, lower, findings, username, now);
        AuditLog.write(jdbc, username, kind.equals(CI) ? "loan.application.credit_investigation" : "loan.application.counselling", "loanapp", branch + "/" + applicationId,
            null, "done " + in.doneOn() + " by " + by + (rec == null ? "" : ", recommends " + rec + (lower == null ? "" : " " + lower.toPlainString())), null);
        return new Review(id, kind, in.doneOn(), by, rec, lower, findings, username, now);
    }

    /** What is missing before approval, in words; empty when nothing is. */
    List<String> missing(int branch, long applicationId) {
        boolean needCi = policies.on(Policies.LOAN_REQUIRE_CI), needCounselling = policies.on(Policies.LOAN_REQUIRE_COUNSELLING);
        List<String> out = new ArrayList<>();
        if (!needCi && !needCounselling) return out;
        if (!available()) {
            out.add(DatabaseChanges.notSetUp("recording the credit investigation and counselling an approval waits for")
                .replace("so nothing was done", "so this application cannot be approved"));
            return out;
        }
        List<String> kinds = jdbc.queryForList("SELECT DISTINCT kind FROM ecis_loan_review WHERE branch_code = ? AND application_id = ? ORDER BY kind", String.class, branch, applicationId);
        if (needCi && !kinds.contains(CI)) {
            out.add("The credit investigation is not recorded, and no loan is approved without one (CDA MC 2024-07). Record it under Credit investigation and counselling.");
        }
        if (needCounselling && !kinds.contains(COUNSELLING)) {
            out.add("The borrower's counselling is not recorded (CDA MC 2024-07: before release). Record it under Credit investigation and counselling.");
        }
        return out;
    }

    private static ResponseStatusException bad(String m) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
    }
}

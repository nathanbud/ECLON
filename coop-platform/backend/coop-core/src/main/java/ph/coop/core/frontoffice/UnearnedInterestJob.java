package ph.coop.core.frontoffice;

import java.math.BigDecimal;
import java.sql.Date;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.accounting.ProductRoles;
import ph.coop.core.accounting.ledger.Ledger;
import ph.coop.core.accounting.ledger.Money;
import ph.coop.core.accounting.ledger.Voucher;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.businessday.BusinessDay;
import ph.coop.core.config.Policies;
import ph.coop.core.db.Db;
import ph.coop.core.frontoffice.UnearnedInterestRules.Instalment;
import ph.coop.core.frontoffice.UnearnedInterestRules.Split;

/**
 * End Day's unearned interest step ({@link UnearnedInterestRules}): for every loan with interest left in Unearned interest (event 22), the part earned up
 * to the cut-off moves to Interest earned (event 24), and a loan paid off early gives the rest back to the member's vouchers payable, all in one voucher
 * (General Ledger transaction type 51, "Unearned Amortization", as the old system's computer-generated batch) posted through the {@link Ledger} under
 * the person running End Day. The amounts come from what is on the ledger, so running it again moves nothing more. A loan that cannot be done (an
 * account not linked, no schedule, no vouchers payable account) is listed with why and left out; the rest are posted.
 */
@Component
class UnearnedInterestJob {

    static final int LOANS = 12, PAYABLES = 29, UNEARNED = 22, EARNED = 24, PRINCIPAL = 11, LOAN_CHARGE_STATUS = 99, PAYABLE_STATUS = 15;
    static final int MODULE = 1, CODE = 51;

    private final JdbcTemplate jdbc;
    private final Db db;
    private final MemberLedgerPoster poster;
    private final Ledger ledger;
    private final BusinessDay businessDay;
    private final ProductRoles roles;
    private final Policies policies;
    private final TransactionTemplate tx;

    UnearnedInterestJob(JdbcTemplate jdbc, Db db, MemberLedgerPoster poster, Ledger ledger, BusinessDay businessDay, ProductRoles roles, Policies policies,
                        PlatformTransactionManager txm) {
        this.jdbc = jdbc;
        this.db = db;
        this.poster = poster;
        this.ledger = ledger;
        this.businessDay = businessDay;
        this.roles = roles;
        this.policies = policies;
        this.tx = new TransactionTemplate(txm);
    }

    /** One loan with interest left in Unearned interest. */
    record Open(int clientId, int typeCode, int refNo, BigDecimal taken, BigDecimal moved, LocalDate takenOn) {}

    /** What was done: the voucher (null when nothing moved), totals, and the loans left out with why. */
    record Result(LocalDate cutoff, String documentNo, int earnedLoans, BigDecimal earned, int rebatedLoans, BigDecimal rebated, List<String> notDone) {}

    String run(int branch, LocalDate day, Authentication auth) {
        if (!policies.on(Policies.LOAN_EARN_UNEARNED)) {
            return "Off: unearned interest is moved by hand (Settings > System > Policies, Loans, switches it on).";
        }
        if (!db.canInsertInto("transsum", "transdt", "gltrans", "sldtl")) return "Skipped: the app cannot post to the ledger in this database.";
        Result r = tx.execute((st) -> post(branch, day, auth.getName()));
        String done = r.documentNo() == null
            ? "Cut-off " + r.cutoff() + ": nothing to move."
            : "Cut-off " + r.cutoff() + ": " + r.earnedLoans() + " loans earned " + peso(r.earned()) + " (Interest earned)"
              + (r.rebatedLoans() > 0 ? ", " + r.rebatedLoans() + " paid off early gave back " + peso(r.rebated()) + " to the members' vouchers payable" : "")
              + ", voucher " + r.documentNo() + ".";
        if (r.notDone().isEmpty()) return done;
        throw new IllegalStateException(done + " " + r.notDone().size() + " loans not done, nothing posted for them: "
            + String.join("; ", r.notDone().subList(0, Math.min(5, r.notDone().size()))) + (r.notDone().size() > 5 ? "; and " + (r.notDone().size() - 5) + " more." : "."));
    }

    Result post(int branch, LocalDate day, String username) {
        return post(branch, day, username, (o) -> true);
    }

    /** {@code which}: the loans to do (all of them at End Day; one in the tests). */
    Result post(int branch, LocalDate day, String username, java.util.function.Predicate<Open> which) {
        LocalDate cutoff = UnearnedInterestRules.cutoff(day);
        List<int[]> person = jdbc.query("SELECT AccessID, COALESCE(AccessDepartment, 0) FROM access WHERE AccessUserName = ? AND COALESCE(AccessIsDisabled, 0) = 0",
            (rs, i) -> new int[] {rs.getInt(1), rs.getInt(2)}, username);
        if (person.isEmpty()) throw new IllegalStateException("The person running End Day (" + username + ") is not an enabled user, so no unearned interest was moved.");
        int who = person.get(0)[0], dept = person.get(0)[1];
        Integer vpType = roles.vouchersPayableOrNull(branch);

        List<Open> open = jdbc.query("""
                SELECT SL_CLIENTID, SLT_CODE, REF_NO, SUM(CASE WHEN AMT < 0 THEN -AMT ELSE 0 END), SUM(CASE WHEN AMT > 0 THEN AMT ELSE 0 END),
                  MIN(CASE WHEN AMT < 0 THEN TR_DATE END)
                FROM sldtl WHERE SL_BRCODE = ? AND SLC_CODE = ? AND SLE_CODE = ?
                GROUP BY SL_CLIENTID, SLT_CODE, REF_NO HAVING SUM(AMT) < 0
                ORDER BY SL_CLIENTID, SLT_CODE, REF_NO
                """, (rs, i) -> new Open(rs.getInt(1), rs.getInt(2), rs.getInt(3), rs.getBigDecimal(4), rs.getBigDecimal(5), rs.getDate(6).toLocalDate()),
            branch, LOANS, UNEARNED);

        List<Voucher.Line> lines = new ArrayList<>();
        List<String> notDone = new ArrayList<>();
        int earnedLoans = 0, rebatedLoans = 0;
        BigDecimal earned = BigDecimal.ZERO, rebated = BigDecimal.ZERO;
        for (Open o : open) {
            if (!which.test(o)) continue;
            String loan = "member " + o.clientId() + " loan " + o.typeCode() + "/" + o.refNo();
            try {
                List<Object[]> principal = jdbc.query("SELECT SUM(AMT), MAX(TR_DATE) FROM sldtl WHERE SL_BRCODE = ? AND SL_CLIENTID = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ? AND SLE_CODE = ?",
                    (rs, i) -> new Object[] {rs.getBigDecimal(1), rs.getDate(2)}, branch, o.clientId(), LOANS, o.typeCode(), o.refNo(), PRINCIPAL);
                BigDecimal owed = principal.isEmpty() || principal.get(0)[0] == null ? BigDecimal.ZERO : (BigDecimal) principal.get(0)[0];
                boolean paidOff = owed.signum() <= 0 && principal.get(0)[1] != null;
                // a loan paid off earns up to the day it was paid off and gives back the rest
                LocalDate upTo = paidOff ? ((Date) principal.get(0)[1]).toLocalDate() : cutoff;
                List<Instalment> schedule = jdbc.query("""
                        SELECT DUEDATE, INTDUE FROM amortsched WHERE BR_CODE = ? AND CLIENTID = ? AND SLC_CODE = ? AND SLT_CODE = ? AND REF_NO = ? ORDER BY DUEDATE
                        """, (rs, i) -> new Instalment(rs.getDate(1).toLocalDate(), rs.getBigDecimal(2)), branch, o.clientId(), LOANS, o.typeCode(), o.refNo());
                if (schedule.isEmpty()) {
                    notDone.add(loan + ": it has no amortization schedule to earn the interest by");
                    continue;
                }
                Split s = UnearnedInterestRules.split(o.taken(), o.moved(), UnearnedInterestRules.earnedBy(o.takenOn(), schedule, upTo), paidOff);
                if (s.nothing()) continue;
                String unearned = poster.glAccount(branch, LOANS, o.typeCode(), UNEARNED, LOAN_CHARGE_STATUS);
                List<Voucher.Line> mine = new ArrayList<>();
                mine.add(new Voucher.Line(unearned, dept, Money.of(s.earn().add(s.rebate())),
                    new Voucher.Member(o.clientId(), LOANS, o.typeCode(), o.refNo(), UNEARNED, LOAN_CHARGE_STATUS), null));
                if (s.earn().signum() > 0) {
                    mine.add(new Voucher.Line(poster.glAccount(branch, LOANS, o.typeCode(), EARNED, LOAN_CHARGE_STATUS), dept, Money.of(s.earn().negate()),
                        new Voucher.Member(o.clientId(), LOANS, o.typeCode(), o.refNo(), EARNED, LOAN_CHARGE_STATUS), null));
                }
                if (s.rebate().signum() > 0) {
                    if (vpType == null) {
                        notDone.add(loan + ": paid off early, but the cooperative has not chosen its vouchers payable type for the rebate (Settings > Products > Product roles)");
                        continue;
                    }
                    List<Integer> vp = jdbc.queryForList("SELECT OSLREF_NO FROM osl WHERE OSLBR_CODE = ? AND ClientIDOSL = ? AND OSLSLC_CODE = ? AND OSLSLT_CODE = ? ORDER BY OSLREF_NO",
                        Integer.class, branch, o.clientId(), PAYABLES, vpType);
                    if (vp.isEmpty()) {
                        notDone.add(loan + ": paid off early, but the member has no vouchers payable account for the rebate");
                        continue;
                    }
                    mine.add(new Voucher.Line(poster.glAccount(branch, PAYABLES, vpType, PRINCIPAL, PAYABLE_STATUS), dept, Money.of(s.rebate().negate()),
                        new Voucher.Member(o.clientId(), PAYABLES, vpType, vp.get(0), PRINCIPAL, PAYABLE_STATUS), "Rebate of unearned interest, loan " + o.typeCode() + "/" + o.refNo()));
                    rebatedLoans++;
                    rebated = rebated.add(s.rebate());
                }
                lines.addAll(mine);
                if (s.earn().signum() > 0) {
                    earnedLoans++;
                    earned = earned.add(s.earn());
                }
            } catch (ResponseStatusException e) {
                notDone.add(loan + ": " + e.getReason());
            }
        }
        if (lines.isEmpty()) return new Result(cutoff, null, 0, BigDecimal.ZERO, 0, BigDecimal.ZERO, notDone);
        LocalDate posted = businessDay.postingDate(branch);
        String explanation = "UID Amortization (Computer Generated): Cut-Off Date: " + cutoff.format(DateTimeFormatter.ofPattern("MM/dd/yyyy"))
            + "; earned " + earned.toPlainString() + (rebated.signum() > 0 ? ", rebated on early payoff " + rebated.toPlainString() : "");
        String key = "unearned-" + branch + "-" + posted + "-" + Integer.toHexString(lines.hashCode());
        Ledger.Posted p = ledger.write(new Voucher(key, username, branch, MODULE, CODE, posted, explanation, Voucher.Style.MARKED_POSTED,
            new Voucher.People(who, who, who), lines, null));
        AuditLog.write(jdbc, username, "loan.unearned.earn", "transsum", branch + "/" + p.year() + "/" + MODULE + "/" + CODE + "/" + p.controlNo(), null,
            "cut-off " + cutoff + ": " + earnedLoans + " loans earned " + earned.toPlainString() + ", " + rebatedLoans + " rebated " + rebated.toPlainString(), null);
        return new Result(cutoff, p.documentNo(), earnedLoans, earned, rebatedLoans, rebated, notDone);
    }

    private static String peso(BigDecimal v) {
        return "₱" + String.format("%,.2f", v);
    }
}

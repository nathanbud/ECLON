package ph.coop.core.loan;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.accounting.close.ClosedBooks;
import ph.coop.core.config.Policies;
import ph.coop.core.connection.OnConnectionSwitch;
import ph.coop.core.loan.LendingRules.CollateralKind;

/**
 * The CDA MC 2024-07 limits on loans, read from the database and the cooperative's policies (LendingRules holds the rules themselves).
 * When the application is saved: the term, co-makers (number, spouse, directors and officers), the collateral's value, renewal and restructuring.
 * Before approval: the effective rate and the single-borrower limit, shown as the application's problems; a director's or officer's loan needs the
 * board resolution approving it.
 */
@Component
class LendingChecks implements OnConnectionSwitch {

    private static final int LOAN_CLASS = 12, RENEWAL = 2, RESTRUCTURED = 3;

    private final JdbcTemplate jdbc;
    private final Policies policies;
    private final LoanBook book;
    private final LoanDisclosures disclosures;
    private final ClosedBooks closed;
    private final Clock clock;
    /** Net worth per branch for the day: summing the ledger takes seconds on a long history. */
    private final Map<Integer, Map.Entry<LocalDate, BigDecimal>> netWorth = new ConcurrentHashMap<>();

    LendingChecks(JdbcTemplate jdbc, Policies policies, LoanBook book, LoanDisclosures disclosures, ClosedBooks closed, Clock clock) {
        this.jdbc = jdbc;
        this.policies = policies;
        this.book = book;
        this.disclosures = disclosures;
        this.closed = closed;
        this.clock = clock;
    }

    @Override
    public void connectionSwitched() {
        netWorth.clear();
    }

    private static ResponseStatusException bad(String m) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
    }

    /** Whether the collateral secures the loan: a type other than None or Salary, with a value. */
    static boolean secures(String code, BigDecimal value) {
        String c = code == null ? "" : code.trim().toUpperCase(java.util.Locale.ENGLISH);
        return value != null && value.signum() > 0 && !c.equals("N") && !c.equals("L");
    }

    private String collateralCode(Integer type) {
        if (type == null) return null;
        List<String> c = jdbc.queryForList("SELECT CollateralTypeOLDID FROM collateraltype WHERE CollateralTypeID = ?", String.class, type);
        if (c.isEmpty()) throw bad("Collateral type " + type + " is not on the list. Choose one from the list, or add it in Loan Setup > Collateral types.");
        return c.get(0);
    }

    /** The checks on what the Profiling step saves. */
    void onApplication(int branch, int borrower, int typeCode, BigDecimal amount, int termMonths, Integer collateralType, BigDecimal collateralValue, List<Integer> coMakers) {
        String code = collateralCode(collateralType);
        boolean secured = collateralType != null && secures(code, collateralValue);
        refuse(LendingRules.term(termMonths, policies.number(Policies.LOAN_MAX_TERM_MONTHS), secured));
        if (secured) {
            refuse(LendingRules.collateralValue(CollateralKind.of(code), collateralValue, amount, policies.decimal(Policies.LOAN_LTV_REAL_ESTATE), policies.decimal(Policies.LOAN_LTV_CHATTEL)));
        }
        Set<Integer> distinct = new LinkedHashSet<>(coMakers == null ? List.of() : coMakers);
        distinct.remove(borrower);
        List<Integer> typeMin = jdbc.queryForList("SELECT COALESCE(SLTypeMINCOMKR, 0) FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ? AND SLTypeSLT_CODE = ?",
            Integer.class, branch, LOAN_CLASS, typeCode);
        refuse(LendingRules.coMakers(distinct.size(), typeMin.isEmpty() ? 0 : typeMin.get(0), policies.number(Policies.LOAN_UNSECURED_COMAKERS), secured));
        if (distinct.isEmpty()) return;
        Map<String, Object> b = person(branch, borrower);
        for (Integer cm : distinct) {
            Map<String, Object> c = person(branch, cm);
            if (c == null) continue; // the save says the co-maker is not a member
            if (b != null && (LendingRules.sameName(s(b, "SPFNAME"), s(b, "SPLNAME"), s(c, "FNAME"), s(c, "LNAME"))
                || LendingRules.sameName(s(c, "SPFNAME"), s(c, "SPLNAME"), s(b, "FNAME"), s(b, "LNAME")))) {
                throw bad("Co-maker " + cm + " (" + name(c) + ") is the borrower's spouse, and a spouse may not be a co-maker (CDA MC 2024-07). Choose another member.");
            }
            if (LendingRules.directorOrOfficer(s(c, "DOSRI"))) {
                throw bad("Co-maker " + cm + " (" + name(c) + ") is tagged " + s(c, "DOSRI") + " in their profile, and directors and officers may not be co-makers "
                    + "(CDA MC 2024-07). Choose another member.");
            }
        }
    }

    /** The checks on what the Deduction step pays off: a renewal only after enough is paid, a restructuring once and only with its interest due paid. */
    void onPayoffs(int branch, int borrower, Integer borrowerClass, List<LoanApplicationController.Payoff> payoffs) {
        if (borrowerClass == null || payoffs == null || payoffs.isEmpty()) return;
        if (borrowerClass != RENEWAL && borrowerClass != RESTRUCTURED) return;
        LoanApplicationController.Payoff first = payoffs.get(0);
        LoanBook.Terms t = book.terms(branch, borrower, first.typeCode(), first.refNo()).orElse(null);
        if (t == null) return; // the save says the loan was not found
        if (borrowerClass == RENEWAL) {
            refuse(LendingRules.renewal(t.amount(), t.outstanding(), policies.decimal(Policies.LOAN_RENEWAL_PAID)));
        } else {
            List<Integer> r = jdbc.queryForList("SELECT COALESCE(LoanRESTRUCT, 0) FROM loan WHERE LoanBR_CODE = ? AND LoanSLC_CODE = ? AND LoanSLT_CODE = ? AND LoanREF_NO = ?",
                Integer.class, branch, LOAN_CLASS, first.typeCode(), first.refNo());
            BigDecimal due = book.quote(branch, borrower, first.typeCode(), first.refNo(), t, LocalDate.now(clock)).interestDue();
            refuse(LendingRules.restructure(!r.isEmpty() && r.get(0) != 0, due, first.interest()));
        }
    }

    /** What stands in the way of approving an application, and whether the borrower's loan needs the board's approval. */
    record Approval(List<String> problems, boolean boardApproval, String dosri) {}

    Approval beforeApproval(int branch, long applicationId, int borrower, BigDecimal amount) {
        List<String> problems = new ArrayList<>();
        BigDecimal cap = policies.decimal(Policies.LOAN_MAX_MONTHLY_RATE);
        if (cap.signum() > 0) {
            TruthInLending.Disclosure d = disclosures.statement(branch, applicationId).disclosure();
            if (d.effectiveMonthly() == null) {
                problems.add("The charges taken from this loan leave the member too little for an effective rate to be worked out (over 100% a month), far above the "
                    + cap.stripTrailingZeros().toPlainString() + "% a month the cooperative allows (CDA MC 2024-07). Lower the deductions: cancel and encode the application again.");
            } else {
                String r = LendingRules.rate(d.effectiveMonthly().setScale(2, RoundingMode.HALF_UP), cap);
                if (r != null) problems.add(r);
            }
        }
        BigDecimal percent = policies.decimal(Policies.LOAN_SINGLE_BORROWER);
        if (percent.signum() > 0) {
            BigDecimal owed = jdbc.queryForObject("""
                    SELECT COALESCE(SUM(d.AMT), 0) FROM sldtl d
                    JOIN loan l ON l.LoanBR_CODE = d.SL_BRCODE AND l.LoanSLC_CODE = d.SLC_CODE AND l.LoanSLT_CODE = d.SLT_CODE AND l.LoanREF_NO = d.REF_NO
                    WHERE d.SL_BRCODE = ? AND d.SL_CLIENTID = ? AND d.SLC_CODE = ? AND d.SLE_CODE = 11 AND l.LoanSTATUS IN (11, 12, 14)""",
                BigDecimal.class, branch, borrower, LOAN_CLASS);
            BigDecimal paidOff = jdbc.queryForObject("SELECT COALESCE(SUM(AMT), 0) FROM loandeduc WHERE BR_CODE = ? AND LOANAPPID = ? AND SLC_CODE = ? AND SLE_CODE = 11",
                BigDecimal.class, branch, applicationId, LOAN_CLASS);
            String r = LendingRules.singleBorrower(owed, paidOff, amount, netWorth(branch), percent);
            if (r != null) problems.add(r);
        }
        Map<String, Object> b = person(branch, borrower);
        String dosri = b == null ? null : s(b, "DOSRI");
        return new Approval(problems, LendingRules.directorOrOfficer(dosri), dosri == null || dosri.isBlank() ? null : dosri);
    }

    /** The cooperative's net worth today: equity and this year's surplus (types 3, 4 and 5 of the chart), as the Statement of Financial Condition adds it. */
    BigDecimal netWorth(int branch) {
        LocalDate today = LocalDate.now(clock);
        Map.Entry<LocalDate, BigDecimal> hit = netWorth.get(branch);
        if (hit != null && hit.getKey().equals(today)) return hit.getValue();
        BigDecimal v = jdbc.queryForObject("""
                SELECT COALESCE(-SUM(g.GLTransDR_AMT + g.GLTransCR_AMT), 0) FROM gltrans g
                JOIN coa c ON c.COABR_CODE = g.GLTransBR_CODE AND c.COAID = g.GLTransACCT_CODE
                WHERE g.GLTransBR_CODE = ? AND c.COAacct_type IN (3, 4, 5) AND g.GLTransTR_DATE <= ? AND g.GLTransTR_CODE <> ?
                  AND NOT (g.GLTransTR_CODE = ? AND g.GLTransACCT_CODE = ?)""",
            BigDecimal.class, branch, today, ClosedBooks.PROFIT_LOSS_SUMMARY, ClosedBooks.CLOSING_ENTRY, closed.profitLossAccount(branch));
        netWorth.put(branch, Map.entry(today, v));
        return v;
    }

    private Map<String, Object> person(int branch, int client) {
        List<Map<String, Object>> r = jdbc.queryForList("""
                SELECT c.FName FNAME, c.LName LNAME, c.SPFName SPFNAME, c.SPLName SPLNAME, t.desc1 DOSRI FROM client c
                LEFT JOIN dosritag t ON t.id = c.DOSRITag WHERE c.ClientIDBrCode = ? AND c.ClientID = ?""", branch, client);
        return r.isEmpty() ? null : r.get(0);
    }

    private static String s(Map<String, Object> m, String k) {
        Object v = m.get(k);
        if (v == null) v = m.get(k.toLowerCase(java.util.Locale.ENGLISH));
        return v == null ? null : v.toString().trim();
    }

    private static String name(Map<String, Object> m) {
        return (s(m, "FNAME") == null ? "" : s(m, "FNAME")) + " " + (s(m, "LNAME") == null ? "" : s(m, "LNAME"));
    }

    private static void refuse(String problem) {
        if (problem != null) throw bad(problem);
    }
}

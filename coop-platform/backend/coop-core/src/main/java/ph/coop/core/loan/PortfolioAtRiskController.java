package ph.coop.core.loan;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import ph.coop.core.audit.AuditLog;
import ph.coop.core.config.Policies;

/**
 * Portfolio at Risk (Reports > Loans > Portfolio at Risk): the loan portfolio's PAR as CDA MC 2024-07 asks for it, from {@link LoanAging} (open loans of a
 * branch aged by their oldest unpaid instalment), with the allowance for probable losses the cooperative's own rates give (Settings > System > Policies,
 * Loans) against the balance of its allowance account. Read only; administrators, accountants and auditors, like the aging of receivables; every run is
 * audited as {@code report.run}.
 */
@RestController
@RequestMapping("/api/reports/par")
class PortfolioAtRiskController {

    static final String REPORT_ID = "portfolio-at-risk";
    private static final int CLASS_LOANS = 12;

    /** The allowance account's balance on the date (a credit balance, shown positive); null fields when no account is chosen. */
    record Booked(String account, String name, BigDecimal balance, BigDecimal difference) {}

    record Response(LocalDate asOf, int branchCode, PortfolioAtRisk.Result result, Booked booked, LocalDateTime ranAt, String ranBy) {}

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final LoanAging aging;
    private final Policies policies;

    PortfolioAtRiskController(JdbcTemplate jdbc, Clock clock, LoanAging aging, Policies policies) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.aging = aging;
        this.policies = policies;
    }

    @GetMapping
    Response run(@RequestParam(defaultValue = "1") int branchCode, @RequestParam(required = false) LocalDate asOf, Authentication auth) {
        if (!ReceivablesAgingController.may(auth))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only administrators, accountants and auditors can run the portfolio at risk report.");
        LocalDate today = LocalDate.now(clock);
        LocalDate day = asOf == null ? today : asOf;
        if (day.isAfter(today))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The date " + day + " is after today; the portfolio at risk can only be worked out up to today. Nothing was run.");

        Map<Integer, String> typeNames = new HashMap<>();
        jdbc.query("SELECT SLTypeSLT_CODE, SLTypeM_DESC FROM sltype WHERE SLTypeBR_CODE = ? AND SLTypeSLC_CODE = ?",
            (rs) -> { typeNames.put(rs.getInt(1), rs.getString(2)); }, branchCode, CLASS_LOANS);
        Map<Integer, String> dosriWords = new HashMap<>();
        jdbc.query("SELECT ID, Desc1 FROM dosritag", (rs) -> { dosriWords.put(rs.getInt(1), rs.getString(2)); });
        Map<Integer, String[]> clients = new HashMap<>();
        jdbc.query("SELECT ClientID, COALESCE(NULLIF(AccountName, ''), CONCAT_WS(', ', LName, FName)), DOSRITag FROM client WHERE ClientIDBrCode = ?", (rs) -> {
            Object tag = rs.getObject(3);
            String dosri = tag == null || ((Number) tag).intValue() <= 0 ? null : dosriWords.getOrDefault(((Number) tag).intValue(), "DOSRI " + tag);
            clients.put(rs.getInt(1), new String[] {rs.getString(2) == null ? null : rs.getString(2).trim(), dosri});
        }, branchCode);

        List<PortfolioAtRisk.Loan> loans = new ArrayList<>();
        for (LoanAging.Aged a : aging.age(branchCode, day)) {
            String[] c = clients.getOrDefault(a.clientId(), new String[2]);
            loans.add(new PortfolioAtRisk.Loan(a.clientId(), c[0] == null || c[0].isBlank() ? "Member " + a.clientId() : c[0], a.typeCode(),
                typeNames.getOrDefault(a.typeCode(), "Type " + a.typeCode()), a.refNo(), a.outstanding(), a.pastDuePrincipal(), a.daysPastDue(), a.pastDueSince(),
                a.bucket(), c[1]));
        }
        Map<String, BigDecimal> rates = new LinkedHashMap<>();
        Policies.APLL_RATES.forEach((bucket, key) -> rates.put(bucket, policies.decimal(key)));
        PortfolioAtRisk.Result result = PortfolioAtRisk.of(loans, rates);

        Booked booked = new Booked(null, null, null, null);
        String account = policies.chosenAccount(Policies.LOAN_LOSS_ALLOWANCE);
        if (account != null) {
            BigDecimal net = jdbc.queryForObject("SELECT COALESCE(SUM(GLTransDR_AMT) + SUM(GLTransCR_AMT), 0) FROM gltrans WHERE GLTransBR_CODE = ? AND GLTransACCT_CODE = ? AND GLTransTR_DATE <= ?",
                BigDecimal.class, branchCode, account, java.sql.Date.valueOf(day));
            List<String> name = jdbc.queryForList("SELECT COADesc FROM coa WHERE COABR_CODE = ? AND COAID = ?", String.class, branchCode, account);
            BigDecimal balance = net == null ? BigDecimal.ZERO : net.negate();
            booked = new Booked(account, name.isEmpty() ? null : name.get(0), balance, balance.subtract(result.allowanceRequired()));
        }
        AuditLog.write(jdbc, auth.getName(), "report.run", "report", REPORT_ID, null, "branch " + branchCode + ", as of " + day + " -> " + result.total().loans()
            + " loans, PAR " + result.total().par1Ratio() + "%, PAR 30 " + result.total().par30Ratio() + "%", null);
        return new Response(day, branchCode, result, booked, LocalDateTime.now(clock), auth.getName());
    }
}

package ph.coop.core.loan;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import ph.coop.core.loan.PortfolioAtRisk.Bucket;
import ph.coop.core.loan.PortfolioAtRisk.Loan;
import ph.coop.core.loan.PortfolioAtRisk.Result;

class PortfolioAtRiskTest {

    private static Loan loan(int client, int type, String amount, String pastDue, long days, String dosri) {
        return new Loan(client, "Member " + client, type, "Type " + type, client, new BigDecimal(amount), new BigDecimal(pastDue), days,
            days > 0 ? LocalDate.of(2026, 1, 1) : null, LoanAging.bucket(days), dosri);
    }

    private static final List<Loan> BOOK = List.of(
        loan(1, 1, "10000.00", "0", 0, null),
        loan(2, 1, "5000.00", "500.00", 10, null),     // late a few days: in PAR, not in PAR 30
        loan(3, 2, "3000.00", "1200.00", 45, "Officers"),
        loan(4, 2, "2000.00", "2000.00", 400, null),
        loan(5, 1, "0.00", "0", 0, "Directors"));

    @Test
    void parIsTheWholeBalanceOfLoansWithAMissedPaymentOverTheBook() {
        Result r = PortfolioAtRisk.of(BOOK, Map.of());
        assertThat(r.total().outstanding()).isEqualByComparingTo("20000");
        assertThat(r.total().pastDueLoans()).isEqualTo(3);
        assertThat(r.total().par1()).isEqualByComparingTo("10000");
        assertThat(r.total().par1Ratio()).isEqualByComparingTo("50.00");
        // the 30-day grace period: only loans over 30 days late
        assertThat(r.total().par30()).isEqualByComparingTo("5000");
        assertThat(r.total().par30Ratio()).isEqualByComparingTo("25.00");
        assertThat(r.pastDuePrincipal()).isEqualByComparingTo("3700");
        assertThat(r.pastDue()).extracting(Loan::clientId).containsExactly(4, 3, 2);
    }

    @Test
    void bucketsCarryTheirShareAndTheAllowanceTheRatesGive() {
        Result r = PortfolioAtRisk.of(BOOK, Map.of("1-30", new BigDecimal("0"), "31-60", new BigDecimal("25"), "OVER-365", new BigDecimal("100")));
        assertThat(r.buckets()).extracting(Bucket::bucket).containsExactlyElementsOf(PortfolioAtRisk.BUCKETS);
        Bucket current = r.buckets().get(0);
        assertThat(current.loans()).isEqualTo(2);
        assertThat(current.rate()).isNull();
        assertThat(current.allowance()).isNull();
        assertThat(r.buckets().get(2).allowance()).isEqualByComparingTo("750.00");
        assertThat(r.buckets().get(2).share()).isEqualByComparingTo("15.00");
        assertThat(r.buckets().get(3).allowance()).isEqualByComparingTo("0.00");
        assertThat(r.allowanceRequired()).isEqualByComparingTo("2750.00");
        assertThat(r.ratesChosen()).isTrue();
        assertThat(PortfolioAtRisk.of(BOOK, Map.of()).ratesChosen()).isFalse();
    }

    @Test
    void typesAndDosriAreRatedOnTheirOwn() {
        Result r = PortfolioAtRisk.of(BOOK, Map.of());
        assertThat(r.types()).hasSize(2);
        assertThat(r.types().get(0).typeCode()).isEqualTo(2);   // most at risk first
        assertThat(r.types().get(0).ratio().par1Ratio()).isEqualByComparingTo("100.00");
        assertThat(r.types().get(1).ratio().par1Ratio()).isEqualByComparingTo("33.33");
        assertThat(r.dosri().ratio().loans()).isEqualTo(2);
        assertThat(r.dosri().ratio().par1()).isEqualByComparingTo("3000");
        assertThat(r.dosri().over60()).isEmpty();
        Result later = PortfolioAtRisk.of(List.of(loan(3, 2, "3000.00", "1200.00", 61, "Officers")), Map.of());
        assertThat(later.dosri().over60()).extracting(Loan::clientId).containsExactly(3);
    }

    @Test
    void anEmptyBookHasNoRisk() {
        Result r = PortfolioAtRisk.of(List.of(), Map.of());
        assertThat(r.total().par1Ratio()).isEqualByComparingTo("0");
        assertThat(r.buckets()).allSatisfy((b) -> assertThat(b.loans()).isZero());
    }
}

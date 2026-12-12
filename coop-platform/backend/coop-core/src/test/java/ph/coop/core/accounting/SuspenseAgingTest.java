package ph.coop.core.accounting;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

class SuspenseAgingTest {

    private static BigDecimal aged(String balance, String recent) {
        return SuspenseAging.aged(new BigDecimal(balance), new BigDecimal(recent));
    }

    @Test
    void whatCameInRecentlyIsNotOld() {
        assertEquals(0, aged("500", "500").signum());
        assertEquals(0, aged("500", "800").signum(), "old amounts were cleared, what is left is recent");
    }

    @Test
    void theRestOfTheBalanceIsOld() {
        assertEquals(0, new BigDecimal("300").compareTo(aged("500", "200")));
        assertEquals(0, new BigDecimal("300").compareTo(aged("-500", "200")), "a credit balance ages the same way");
        assertEquals(0, new BigDecimal("500").compareTo(aged("500", "0")));
    }
}

package ph.coop.core.frontoffice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import ph.coop.core.frontoffice.UnclaimedVouchers.Movement;

class UnclaimedVouchersTest {

    private static Movement credit(String day, String amount) { return new Movement(LocalDate.parse(day), new BigDecimal(amount).negate()); }
    private static Movement payout(String day, String amount) { return new Movement(LocalDate.parse(day), new BigDecimal(amount)); }

    @Test
    void aPayOutClearsTheOldestCreditFirst() {
        // released 1 March and 20 March, paid 1 March's on 2 March: waiting since 20 March
        assertEquals(LocalDate.parse("2026-03-20"),
            UnclaimedVouchers.waitingSince(List.of(credit("2026-03-01", "40500"), payout("2026-03-02", "40500"), credit("2026-03-20", "1500"))));
        // a part payment leaves the rest of the oldest credit waiting from its own day
        assertEquals(LocalDate.parse("2026-03-01"),
            UnclaimedVouchers.waitingSince(List.of(credit("2026-03-01", "1000"), credit("2026-03-10", "500"), payout("2026-03-11", "600"))));
        // paid past the first credit and into the second
        assertEquals(LocalDate.parse("2026-03-10"),
            UnclaimedVouchers.waitingSince(List.of(credit("2026-03-01", "1000"), credit("2026-03-10", "500"), payout("2026-03-11", "1200"))));
    }

    @Test
    void nothingOwedMeansNotWaiting() {
        assertNull(UnclaimedVouchers.waitingSince(List.of(credit("2026-03-01", "1000"), payout("2026-03-05", "1000"))));
        assertNull(UnclaimedVouchers.waitingSince(List.of()));
        // a pay-out of a balance brought forward is taken from the next credit
        assertEquals(LocalDate.parse("2026-04-01"), UnclaimedVouchers.waitingSince(List.of(payout("2026-03-01", "200"), credit("2026-04-01", "500"))));
    }

    @Test
    void waitsFallInBuckets() {
        assertEquals(45, UnclaimedVouchers.daysWaiting(LocalDate.parse("2026-03-01"), LocalDate.parse("2026-04-15")));
        assertEquals("0–7 days", UnclaimedVouchers.bucket(7));
        assertEquals("8–30 days", UnclaimedVouchers.bucket(8));
        assertEquals("31–90 days", UnclaimedVouchers.bucket(90));
        assertEquals("Over 90 days", UnclaimedVouchers.bucket(91));
    }
}

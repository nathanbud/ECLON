package ph.coop.core.accounting;

import java.math.BigDecimal;

/**
 * How much of a suspense account's balance is old, first in first out: each clearing is taken against the oldest amount, so what is left of the balance
 * beyond the amounts that came in recently has waited longer than the limit.
 */
public final class SuspenseAging {

    private SuspenseAging() {
    }

    /**
     * @param balance the account's balance (debit positive)
     * @param recent  what came in on the balance's side within the limit (debits for a debit balance, credits for a credit one), as a positive amount
     * @return the part of the balance older than the limit, as a positive amount (zero when none)
     */
    public static BigDecimal aged(BigDecimal balance, BigDecimal recent) {
        BigDecimal old = balance.abs().subtract(recent.max(BigDecimal.ZERO));
        return old.signum() > 0 ? old : BigDecimal.ZERO;
    }
}

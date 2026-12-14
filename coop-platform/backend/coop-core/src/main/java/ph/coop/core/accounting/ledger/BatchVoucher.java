package ph.coop.core.accounting.ledger;

import java.time.LocalDate;
import java.util.List;

/**
 * A computer-generated voucher with many members on it (savings interest 8/53, time deposit accruals 8/52, dividends and patronage refunds 6/54), for
 * {@link Ledger#encodeBatch}: dated the period it is for, numbered in 8 digits, with no member on the header and each member line carrying its own;
 * it waits for approval (tag 2) and is posted by {@link Ledger#postBatch} on its own date.
 *
 * @param tender the tender type written on every line and on the members' ledger rows when posted (1, as interest and dividends have), or null (accruals)
 */
public record BatchVoucher(String requestKey, String username, int branch, int module, int code, LocalDate date, String explanation, int encodedBy, Integer tender,
                           List<Line> lines) {

    public BatchVoucher {
        if (requestKey == null || requestKey.isBlank()) throw new IllegalArgumentException("A voucher needs a request key.");
        lines = List.copyOf(lines);
    }

    /** One line, + debit and - credit. With {@code clientId} null it is a plain general-ledger line (the expense); otherwise it is on that member's account. */
    public record Line(String account, int dept, Integer clientId, Integer slc, Integer slt, Integer refNo, Integer event, Integer cts, Money amount) {
        boolean member() { return clientId != null; }

        /** A plain general-ledger line. */
        public static Line plain(String account, int dept, Money amount) {
            return new Line(account, dept, null, null, null, null, null, null, amount);
        }
    }
}

package ph.coop.cic.cic;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * What a loan's schedule says at the cut-off date, as the cooperative's system worked it out and wrote it in the import file (in the Coop Platform it comes from
 * {@code LoanAging.standing}): number of instalments and their amount, first and next due date and amount, instalments still unpaid and overdue, principal past due and its days.
 */
public record Standing(int instalments, BigDecimal instalment, LocalDate firstDue, LocalDate nextDue, BigDecimal nextAmount, int unpaid, int overdue,
                       BigDecimal pastDuePrincipal, long daysPastDue) {}

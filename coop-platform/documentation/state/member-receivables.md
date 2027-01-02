# Member receivables (the canteen and other store credit)

What a member owes the cooperative apart from loans. The old system's accounts receivable, class 13: each kind (Canteen) is an account type with its own chart
account; a member has one account of it in `ar` + `slmastersum`. It is not a loan type: no terms, interest or schedule. This is stage 1. **Stage 2, not built**: Charge
to member in the point of sale.

## Before first use

An administrator adds the type in Settings > Products > Account types (accounts receivable), links its current balance (`glcontrol` class 13, event 11, status 11) and, if
wanted, sets a credit limit (`sltype.SLTypeMAXBAL`; 999,999,999 = none). Neither `coop_bgempc` nor its test copy had a class 13 type on 2027-01-02. Needs PostgreSQL `V088`
(applied to the test copy and `coop_bgempc`; not to the frozen `coop`, where charging and paying are refused as not set up).

## Where

- **Charge sheets**: Accounting > Member charges (`ChargesPage`, `/api/charge-sheets`, `ChargeSheetController`, `ecis_charge_sheet` + `ecis_charge_line`): one total per
  member for a day or a week. Entered by a bookkeeper, accountant or administrator; approved by another accountant or administrator, which posts at once as one debit/credit
  memo (debit each member, credit the income account chosen on the sheet; the next sheet starts with the same one). Pending sheets are in Waiting for you. Over the limit and
  "also on another sheet for the same day" are warnings to the approver, not refusals. The member's account opens with the first charge.
- **Payment**: the teller window, cash only, never more than is owed (`/api/front-office/receivable-payments`, Cash Receipt type 10). Cheques are not taken.
- **Profile**: Accounts > Receivables (key R; `profile/Receivables.tsx`, `GET /api/members/{b}/{c}/receivables`), read only. Oldest unpaid: payments go to the oldest
  charge first. The tag at the top (`OwesChip`) shows while something is owed, here and at the teller window.
- **Loan application**: the Existing loans tab says what is owed here too. There is no general member statement in the application, so it is on none.
- **Starting balances**: a Receivable line (kind `AR`, a debit) in Opening balances; posting opens the account.
- **Corrections**: a debit/credit memo on the member's receivable (memo kind `AR`); it cannot take the account below zero.

Rules `ReceivableRules` (pure); accounts `ReceivableAccounts`; posting `MemberLedgerPoster` (`Master.RECEIVABLE`). Tests `ReceivableRulesTest`, `ReceivableFlowTest` (posts and
rolls back on the test copy), `Receivables.test.tsx`, `ChargesPage.test.tsx`.

`api/memberReceivables.ts` holds these calls; `api/receivables.ts` is the receivables aging report.

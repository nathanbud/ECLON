# Loan adjustments (Back Office > Loan Adjustment)

Built 2026-12-06 at the owner's request, after asking for the standard way to correct loans: a loan is corrected only through a typed loan adjustment,
never through a General Journal line, so each loan's ledger (sldtl class 12) and the loan receivable accounts always agree (SL reconciliation shows no
difference). The General Journal takes ledger accounts only (its entries heading reads GL Entries); the Debit/Credit Memo corrects savings and share capital.

## Kinds (the server builds the lines; `LoanAdjustmentRules`)

- **REALLOCATE** (Correct a payment's split): debit the part credited wrongly, credit the part it belongs to, on one loan. Parts: principal (event 11,
  number = loan status), interest (23, 99), penalty (41, 99).
- **MOVE_PAYMENT**: debit the wrong loan's part, credit the right loan's part (any member).
- **RECLASSIFY**: the whole principal outstanding moves from the receivable of the loan's status to that of the new one (11 current, 12 past due, 13 in
  litigation, 14 restructured; both lines event 11), and `loan.LoanSTATUS` changes; later payments credit the new status's account.
- **WRITE_OFF**: debit the allowance for credit losses (policy `gl.loan_loss_allowance`, Settings > System > Policies), credit the principal. Only a
  past-due loan or one in litigation, with the board resolution in `authority`, approved by an administrator. Recoveries after a write-off are not built.
- **REVERSAL**: made with Reverse… on a posted one; posts its stored lines swapped, and puts back the status a reclassification changed (refused if the
  loan has moved status since). A reversal is not reversed.

Refused for every kind: principal below zero or above the amount released, more interest or penalty undone than was paid, a part or loan the same as
the one it moves from, a reason under 10 characters.

## Flow

DRAFT, FOR_REVIEW, APPROVED, POSTED (or CANCELLED before posting), like memos; maker, approver and poster differ (`separation`). Every step checks again
against the ledger as it is; posting locks the loans and rebuilds the lines. Posted through `Ledger.write` as a General Journal (module 1 type 1) with class
12 member lines, dated the business date, request key `loan-adjustment-<id>`; the lines written are kept in `ecis_loan_adjustment_line`. Number
`LA-<year>-<id>`. Audit actions `LOAN_ADJUSTMENT_*`.

## Where

`LoanAdjustmentController` (`/api/loan-adjustments`: `GET ?branchCode`, `GET /{id}`, `GET /loans`, `POST /preview`, `POST`, `/{id}/submit|approve|post|cancel|reverse`),
`LoanAdjustmentsTab.tsx` (chosen in the Back Office Transaction type list; side menu and search "Loan adjustments"), `api/loanAdjustments.ts`.

## Database

`V070__loan_adjustments.sql`: `ecis_loan_adjustment`, `ecis_loan_adjustment_line`, and `legacy.loan` changed from insert-only to a row trigger that lets only
`loanstatus` (between 11 and 14) and the update stamps change (`loan_status_only`, as V021 for savings). Applied 2026-12-06 to coop, coop_bgempc_test and coop_bgempc.

## Tests

`LoanAdjustmentRulesTest`, `LoanAdjustmentFlowTest` (posts on a real loan of coop and rolls back: split correction, three-person rule, reclassify and its
reversal, write-off of a current loan refused), `LoanAdjustmentsTab.test.tsx`.

**Supporting document required** (2026-12-06): `submit` refuses (409) a draft with no ACTIVE `ecis_document` of kind `LOAN_ADJUSTMENT` whose entity id is the adjustment's reference (a reversal is exempt). The detail view shows `DocumentsPanel` for it; `DocumentRules` knows the kind (retention 10 years). Tested in `LoanAdjustmentFlowTest` and `LoanAdjustmentsTab.test.tsx`.

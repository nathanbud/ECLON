# Business day (Start Day and End Day), part 1

Keep this note current when the feature changes.

## What it is

Core banking practice: each branch has **one open business date**, and teller and front-office postings carry that date instead of the computer's.
The date moves only by End Day and Start Day, never by itself at midnight, so every transaction belongs to the day whose cash was counted.
Nothing can be posted while no day is open.

## The old system

- `semaphor` (one row per branch): `SemTransactionDate` is its business date (24 April 2026 in this copy), `SemStartDay` = 1 while the day is started.
  Point of sale has its own date and flag (`SemPOSTransactionDate`, `SemPOSStartDay`) and a Z-counter.
- The rights are switches on `access`: `AccessStartDay`, `AccessEndDay` (five users had both).
- Transaction type 98 rows in `gltrans` (one-sided, on 30199 net surplus) are written with each posting, not at day end; statements leave them out.
- This application reads `semaphor` only to show the old date; it never writes it.
- The old system's working week includes **Saturday** (about as busy as a weekday in 2025); Sundays are rare. Holidays are in `holidays`.

## Tables (PostgreSQL `V027` applied; MySQL `V064` written, not applied)

- `ecis_business_day` (branch, date, OPEN or CLOSED, who and when opened and closed, the reason and failed checks when End Day overrode).
  PostgreSQL keeps one OPEN day per branch with a partial unique index; MySQL relies on the row lock taken before starting a day.
- `ecis_business_day_log`: every START, END, END_OVERRIDE and REOPEN; insert only (`deny_update` trigger).
- `coop_app` may now update `access.AccessStartDay` and `AccessEndDay` (Settings > Users > Transactions > Business day).

## Rules (`BusinessDayRules`, pure, `BusinessDayRulesTest`)

- Start Day: no day open; the date is not later than today and comes after the last closed day. Warnings to confirm: a Sunday or holiday,
  a past date, working days skipped since the last closed day. Suggested date: today if a working day, else the latest working day after the last closed one.
- End Day checks (`DayEndChecks`, read only). Must pass: every teller drawer with cash lines that day has a count in `ecis_drawer_close` for the day;
  no `ecis_cash_handover` PENDING or DISPUTED; every posted voucher of the day sums to zero (`transdt`). For review: vouchers dated that day still waiting
  (tag 2), supervisor approvals pending, front-office drafts, drawers counted with a difference, how many transactions.
  With a must-pass check failing, End Day needs a reason (at least 10 letters); the reason and the failed checks are kept with the day.
- Reopen: administrators only, the last closed day, while no day is open, with a reason.
- Who: the old rights; administrators always (the way in when nobody with the right is present).

## Where the date is used (`BusinessDay`)

- `postingDate(branch)`: the open date, or 409 "The business day has not been started". Used by the ledger's cash writer (`Ledger.writeCash`: deposits,
  withdrawals, share and loan payments, time deposit placement, voucher pay-outs), bank cash, cash hand-offs and drawer counts, returned cheques,
  penalty waivers, share withdrawals, time deposit closures, loan approval (its release voucher) and loan release.
- `today(branch)`: the open date, else the calendar date, for quotes shown before posting (penalties, time deposit closures and maturities, loan payment
  breakdown, the front office's date) and for the dates a loan application is cancelled or disapproved.
- `requireStarted(branch)`: savings interest, time deposit accrual and dividend runs keep their period-end dates but need an open day.
- Not changed: journals and memos (the accountant's date, under period control), the year-end close, the loan application itself.
- Off where `coop.business-day.required` is false (only the backend tests, `src/test/resources/config/application.yml`) or the tables are missing:
  then everything uses the calendar date as before. `BusinessDayPostingTest` switches it on.

## Screens

- Menu > Teller and cash > **Business Day** (`BusinessDayPage`, view `businessday`): today's state, Start Day, the End Day checks and End Day,
  recent days with who opened and ended them and any override, reopen for administrators.
  Layout (2026-12-03, after `pics/design/d_closing.png`): a status card with the date as a calendar page, washed green (open, today), amber (open, not today)
  or neutral (closed), with the Start Day form inside it while no day is open; End Day checks and the end-of-day jobs side by side (two columns from `md`, stacked below), each a list of full-width cards (`StatusTile`: icon, name and finding, status chip on the right; passed / failed / to review; done / failed / not run yet); the jobs
  with their finish time on the card; End Day as a panel beside the status card (status 3/4, End Day 1/4 of the top row from `md`; green when ready, red with the reason field when a must-pass check fails); then Recent days (3/4) with Rules beside it (1/4). Spacing kept tight (1.5 between sections, 0.75 between cards) so the open day fits with little scrolling.
  Colour is status only; each card's icon square takes the card's status colour.
- The title bar shows the business date (`BusinessDayChip`): green while the open day is today, orange with the date when it is not, "Posting closed" when none is open.
- Front Office shows a banner while no day is open, or the open day is not today.

## Part 2: drawer opening and end-of-day jobs (PostgreSQL `V030` applied; MySQL `V067` written, not applied)

- **Opening a drawer** (`DrawerOpening`, `DrawerOpenController`, `/api/front-office/drawer-open`; screen `DrawerOpen`, Open my drawer on Front Office > Teller and Cash Handover):
  each teller and cashier counts their own drawer once per business day, blind (the ledger's figure is shown after the count), by note and coin.
  A difference needs a reason and is kept in `ecis_drawer_open` (insert only, `deny_update`); the drawer opens either way and the count cannot be changed.
  Cash at the window (`Ledger.writeCash`) is refused with 409 from a drawer not opened on the business day.
  Hand-offs between drawers do not need it (receiving cash is itself counted). The head cashier and administrators see every drawer opened that day (`/day`).
  The rule is the setting `teller.require_drawer_open` (`ecis_setting`) (on by default; `PUT /policy`, administrators, with a reason, audited; switch on the Business Day screen).
- **End-of-day jobs** (`DayEndJobs`, `GET /api/business-day/jobs`, `POST /api/business-day/jobs/run`; panel on the Business Day screen with Run the jobs now): five steps, each kept in
  `ecis_eod_run` / `ecis_eod_step` so a failed one is tried again without redoing the others; one run per branch at a time; nothing is posted.
  1. **balances**: each drawer's cash and the balance of every savings, time deposit, share capital, vouchers-payable and loan type as of the day (`ecis_eod_balance`).
     The first snapshot sums the whole ledger once (about 50 s on the full data); later ones add the days since the last (under a second).
  2. **loan_aging**: every open loan (statuses 11, 12, 14) aged on the day by `LoanAging`, with the rules the payment window quotes by: owed, principal past due and since when,
     interest due, the penalty by the formula where the penalty mode is 4 (empty elsewhere), and the bucket (`ecis_loan_aging`). About 30 s on the full data.
  2b. **loan_status** (after the aging, redone at End Day): moves loans between current and past due by policy (`loans.auto_past_due`, `loans.past_due_days`, `loans.auto_current`, all off to start); see loan-adjustments.md.
  2c. **unearned** (redone at End Day, `UnearnedInterestJob`, pure rules `UnearnedInterestRules`; policy `loans.earn_unearned_interest`, on to start): interest taken in advance at release (loan event 22, Unearned interest, credited by an advance-interest deduction line) moves to Interest earned (event 24) day by day along the loan's schedule up to the cut-off (the day when it is the last of its month, else the month-end before, so a missed month-end is caught up); a loan paid off early (principal zero) earns up to the day it was paid off and the rest goes back to the member's vouchers payable as a rebate (the old system earned it all instead). One voucher per run, transaction type 51 "Unearned Amortization" (module 1), explanation "UID Amortization (Computer Generated): Cut-Off Date: …" like the old batch, cts 99, posted through the `Ledger` under the person running End Day (who must be an enabled user); amounts come from the ledger (taken less moved), so a second run moves nothing. A loan that cannot be done (account not linked, no schedule, no vouchers payable account) is listed with why and the step is FAILED, the rest posted. Tested by `UnearnedInterestRulesTest`, `UnearnedInterestJobTest`.
  3. **maturities**: time deposits matured and still holding money, counted (they are paid out or renewed on TD Maturities).
  4. **accruals**: interest runs whose period ended in the last 31 days and are not encoded yet (time deposit Lock In each month end, Short Term on 31 December,
     savings each quarter end) are encoded to wait for approval, as when run by hand; one that cannot be made yet is noted and tried at the next End Day. Done once per day.
  5. **cheques**: cheques on receipts past their expected clearing day and not marked cleared, counted.
  The balance, aging, maturity and cheque steps read the day, so End Day runs them again even when already done.
- **End Day order**: the checks first (refused at once when one must pass and no reason is given), then the jobs, then the checks again, then the day is closed.
  Tested by `BusinessDayPostingTest` (including that a refused End Day runs no job) and `TellerCompletion.test.tsx`.

## Not done yet

- Point of sale's own day (`SemPOSStartDay`), back-dating as a right with limits.
- The jobs run inside the End Day request (a minute or two the first time); they are not moved to the background.
- The signed-in browser tests (`npm run e2e`) that post need a day started first.
- **End Day asks twice on the same day**: when the open business day is the calendar day, End Day's confirmation is followed by a second one (End today's business day now?, Yes, end today / Keep it open), since ending it shuts posting for the rest of the day; a day left open from an earlier date asks once. Screen only (`EndPanel` in `BusinessDayPage.tsx`), tested by `BusinessDayPage.test.tsx`.
- **Cash shortages and overages must be posted** (2026-11-30): End Day's check `differences` (Cash shortages and overages posted) is now must-pass: every drawer whose latest count of the day has a difference needs its `ecis_cash_difference` row (see `cash-and-teller-phase-9.md`). Where that table is missing it stays the old review-only line.

## As summarised in CLAUDE.md until 2026-12-02

- **Business day (Start Day and End Day, part 1)**: each branch has one open business date (`ecis_business_day`, log `ecis_business_day_log`; PostgreSQL `V027` applied, MySQL `V064` not); teller and front-office postings carry it (`BusinessDay.postingDate`, wired into `Ledger.writeCash` and every direct writer) and are refused while none is open; quotes use `BusinessDay.today`; interest, accrual and dividend runs keep their dates but need an open day. **While no day is open, only looking is possible**: `BusinessDayGuard` (a filter after sign-in; rules in `BusinessDayGuardRules`, tested by `BusinessDayGuardRulesTest` and `BusinessDayGuardTest`) refuses with 409, code `BUSINESS_DAY_NOT_STARTED` and `BusinessDay.NOT_STARTED`, every change in the money and stock areas (`/api/front-office/**` including drafts, journals, memos, penalty waivers, year-end close, POS sales and returns, stock movements, adjustments, counts, goods received, depreciation, disposals), except checks, quotes, previews, PDFs, statements, registers, passbook printing and those areas' settings; the posting points check again themselves (`Ledger.write`, so journals, memos via the ledger and the year-end close keep their own dates but need an open day; memo posting; `StockService.post`; POS sales), and `BusinessDayClosedNotice` (in `App.tsx`, under the title bar, not on the Business Day screen) tells everyone, with a button to Business Day. Start Day and End Day (`BusinessDayController`, `/api/business-day`, screen Business Day, view `businessday`, date in the title bar `BusinessDayChip`, banner in Front Office) use the old rights `AccessStartDay` / `AccessEndDay` (Settings > Users > Transactions; administrators always). End Day checks (`DayEndChecks`): drawers counted, no hand-off waiting, vouchers balance (must pass, else a reason is kept with the day), plus items to review; an administrator may reopen the last closed day. `semaphor` is read only. **Part 2** (PostgreSQL `V030` applied, MySQL `V067` not): each teller and cashier opens their drawer with a blind count once per business day before cash at the window (`DrawerOpening`, `/api/front-office/drawer-open`, Open my drawer; setting `teller.require_drawer_open`, on by default); End Day checks first (refused at once), then runs the end-of-day jobs (`DayEndJobs`: balance snapshot, loan aging, maturities, interest runs due encoded, cheques past clearing; restartable per step, nothing posted; about a minute or two), then closes. **The backend tests run with it off** (`src/test/resources/config/application.yml`; `BusinessDayPostingTest` turns it on). Full detail: `coop-platform/documentation/state/business-day.md`.

**Daily reconciliation (2026-12-06):** End Day's check `reconciled` (must pass, or a reason) compares the day's member-ledger movements (sldtl event 11) with the day's control-account movements (gltrans) per account-type group (`accounting.DailyReconciliation`, the grouping of `SlReconciliation`); only the day's rows are read. Tested in `MemoFlowTest`.

**Suspense account (2026-12-06):** policies `gl.suspense` (account, needs a second administrator) and `accounting.suspense_days` (default 30). End Day's check `suspense` (for review) shows the balance and the part older than the limit, first in first out (`accounting.SuspenseAging`, `SuspenseAgingTest`); amounts are parked and cleared with General Journals.

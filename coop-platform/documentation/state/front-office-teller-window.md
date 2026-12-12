# Front office (teller) window

Moved from CLAUDE.md unchanged (one sentence per line). Keep this note current when the feature changes.

**Front office (teller) window**: posted transactions are read from `transsum` (header), `transdt` (entries; positive amount = debit, negative = credit), `transck` (cheques) and `denomsum`/`denomdtl` (cash), all read-only.
New transactions are drafts in `ecis_fo_draft` (checked for real accounts and debits = credits, never posted). **Cash handover is posted** (the owner asked for posted, not draft, from now on): the head cashier (`AccessIsHeadCashier`, drawer type 52 number 37 in practice) takes cash from the vault (type 31) and gives it to tellers (type 32); tellers give it back; the head cashier returns the rest to the vault.
A hand-off between people sits in `ecis_cash_handover` as PENDING until the receiver counts it; if the count agrees it is posted (INSERT only) to `transsum` (module 4), two `transdt` lines (SLC 11, SLT 1, event 50 vault no. 99 / 52 cashier / 53 teller, `DTCTS_NUM` = drawer number, accounts 10001/10002/10003, receiver as `DTAPPRVBY`), `gltrans` (credit negative, no balance columns) and `denomsum`/`denomdtl` (count by note and coin).
Vault moves post at once.
Control numbers are `MAX+1` per transfer type across years; `TR_DOCNO` is `*` plus 7 digits.
The write grants come from `V006_cash_handover.sql`, which an administrator runs by hand (try it on a copy first). `V007_drawer_controls.sql` adds drawer cash limits (`ecis_drawer_limit`, set by the head cashier), end-of-day blind counts with the difference recorded (`ecis_drawer_close`; returning cash to the vault is blocked until hand-offs are settled and tellers who worked have counted, unless the head cashier gives a reason, which is audited), running drawer balances (`ecis_drawer_snapshot` = last year's closing figure, plus this year's entries; rebuilt in the background at start; the date column has no index so always narrow by `TR_YEAR`), supervisor overrides (`ecis_fo_override`, requester cannot approve their own) and a `request_key` that makes a repeated hand-off post only once.
The window polls `GET /api/front-office/handover/pulse` every 5 s for live alerts (EventSource cannot send the Basic header).
The screen locks after 10 idle minutes. `scripts/run-backend.ps1` rebuilds and restarts the backend.
Cash receipts into share capital and savings, and savings withdrawals, are now posted (see the share capital and savings entries below).
A savings withdrawal is refused when it is more than the cash in the teller's own drawer (`SavingsRules.checkWithdrawal`, drawer cash from `DrawerBalances.of`), the same rule as voucher pay-outs; tested by `SavingsRulesTest` and `SavingsLedgerPostingTest`.
Nothing is posted dated in a closed year or in an accounting period that is not open (`PostingPeriods.requireOpen`, see `year-end-close.md`).
Other transaction types (loan and other receipts, vouchers, cheques) are still drafts: map a real posted example first, as for those, and do not add writes for them without it.
A separate table `coopsystem_cash_transfer` and transaction 2026/4/32/33617 exist that this app did not create; leave them alone.
What a person may do comes from `AccessCanAccessFrontOffice` and `access_trans` (find/new per transaction type).

## As summarised in CLAUDE.md until 2026-12-02

- **Front office (teller) window**: posted transactions are read from `transsum` (header), `transdt` (entries; positive amount = debit, negative = credit), `transck` (cheques) and `denomsum`/`denomdtl` (cash), all read-only. New transactions are drafts in `ecis_fo_draft` (checked for real accounts and debits = credits, never posted). Full detail: `coop-platform/documentation/state/front-office-teller-window.md`.

- **Cash deposits and withdrawals only in the teller window**: the member profile's Savings, Share Capital, Loans and Time Deposits tabs are read only (their action buttons need `teller`); the Front Office **Teller** tab (was Member Accounts) (find a member, then Savings / Share Capital / Loans / Time Deposits) renders the same tabs with `teller` on, so savings deposits and withdrawals, share capital payments and withdrawals, loan payments, and time deposit placement, interest withdrawal, pre-termination, pay-out and renewal are all done there. Loan applications (New application, Profile) stay on the member's Loans tab.

**Opening the teller window (2026-12-04).** With no member open, Front Office > Teller shows only the member search, centred and focused (`MemberAccountsPanel`, heading Who is at the window?): the first time, and when the window is opened again 15 minutes or more after it was left (`tellerResume.ts`, `RESUME_MS`; kept in memory only). Back sooner, the last member is still open. The Member information card has no Change member button: the next member is found with the search at the top. Test: `SavingsTellerPanel.test.tsx`.

**Rights said first (2026-12-04).** The teller window reads the person's New rights from `/api/front-office/setup` and says what they cannot post when it opens (`TellerRightsNotice`, on the centred search and above the member), and `TellerTransaction` holds back Post with the reason for the chosen account and action (`tellerRights.ts`: deposits and payments 10, savings withdrawal 23, share withdrawal and matured time deposits 21, voucher pay-out 24). The server refusals name the type and where to tick New (`FrontOfficeAccess.requireNew`; the dividend, savings interest and time deposit accrual vouchers too).

The setup also carries `drawerProblem` (`HandoverController.drawerProblem`): a person needs a teller or cashier number and the Teller or Cashier assignment (or Head cashier) in Settings > Users > General > Assignment; the window says which is missing when it opens, and the posting refusal says the same.

Section buttons that post (Time Deposits: Place 10; Withdraw interest, Pre-terminate, Pay out, Renew 21; vouchers payable Pay out 24) are `ui/RightButton`: disabled with the reason on hover and focus when New is not ticked for the type or the person has no cash drawer. Savings, share capital and loans post from the Transaction form, which holds back Post the same way.

**Loan payment amount (2026-12-04).** With a loan chosen and Payment selected, the teller form asks the payment check (`/api/front-office/loan-payments/check`, amount 0) what is due: beside Amount it shows Due today (past-due principal, interest to today, the suggested penalty; red while past due) or the next due date and installment; the quick buttons become Due today, Next installment and Pay off (`tellerLoanDue.ts`), and a line under the field shows the parts and warns when the amount leaves arrears or is above the pay-off. Without the right to make receipts the check is not asked: the loan list's figures are used and the line says interest and penalty are worked out when posting. Tests in `TellerTransaction.test.tsx`.

**Disbursements area** (2026-12-12, owner's choice): the Disburse tab (loan releases waiting, waiting cash and check vouchers, vouchers payable
paid out in cash: `LoanReleasePanel`, `WaitingVouchersPanel`, `VoucherPayoutPanel`) is its own area beside Teller (`GROUPS` in `FrontOfficePage.tsx`),
no longer under Cash; it shows only to those whose rights give them the disburse tab. Screens and notes say "Front Office > Disbursements".

# Loans against the CDA circulars (checked 2026-12-12)

Sources, both scans with no text layer (read as page images): `cda_mc/MC2012-05.pdf` (Rules Implementing the Truth in Lending Act, 3 pages)
and `cda_mc/MC-2024-07-NPO.pdf` (Guidelines Governing the Operations of Cooperatives Engaged in Credit Services, 14 pages + Annex A, a model CASA).

## What the circulars ask of a loan system

**MC 2012-05 (Truth in Lending)**
- Sec. 4: interest only on the outstanding balance at the start of each period (diminishing balance); loan documents show the schedule that way.
- Sec. 5: finance charges = interest, fees, service fees, discounts and other charges incidental to the credit.
- Sec. 6: disclose to every borrower (minimum): total amount of the loan, the finance charges, the net proceeds, and the finance charge as a
  percentage of the loan.

**MC 2024-07**
- Art. II sec. 1: the board sets written credit policies: limits per product, maturities, repayment terms, collateral and rates; monthly
  delinquency report to the board; DOSRI loans; **all loans covered by insurance or a Loan Protection Plan**.
- Art. II sec. 2: MC 2012-05 applies; the true, effective cost of borrowing is part of every loan contract.
- Art. II sec. 3-4: five Cs; application states the purpose; **no approval without a prior credit investigation**, its report part of the
  application; credit information file (application, financial record, collateral); approval per the CASA; promissory note; **no release before
  the real estate or chattel mortgage is inscribed**.
- Art. II sec. 6: deposits made after release cannot be held for the loan (except a hold-out existing at application).
- Art. II sec. 7: rate including fees **at most 3% a month on diminishing balance**; 6% a year without a written contract; **no interest
  accrued on past-due loans or instalments in arrears** (income only when paid); prepayment allowed, its fee reasonable and disclosed.
- Art. II sec. 8: real estate loans at most 80% of appraised value; chattel and other personal property 50% of fair market value; vehicles,
  quedans 80%, government securities at face or market (lower); CTD hold-outs; improvements insured for 70%; 1 year to redeem.
- Art. II sec. 9: unsecured loans: proof of income; **signed by the borrower and at least one co-maker, not the spouse, who is a member**.
- Art. III sec. 1: single-borrower limit per the coop's policy, never over **10% of net worth (15% with immediate family)**.
- Art. III sec. 2: **term at most 5 years** unless well secured or long-term funds match.
- Art. IV: DOSRI on terms no better than others; directors' and officers' loans need written approval of the board majority (not the
  director concerned); monthly DOSRI aging to the board; officer delinquency over 60 days means suspension; a director or committee member may
  not vote on a relative's loan nor be a co-maker; a credit committee member's loan goes to the board; DOSRI flag dropped when the person leaves.
- Art. V sec. 1: past due booked from the due date; restructuring **only once**, only after interest due is paid (or the policy's exception),
  by board resolution (basis, capacity, protection); loans in litigation kept apart, litigation expense charged to operations.
- Art. V sec. 2: **counselling before release or restructuring**.
- Art. V sec. 4: APLL from PAR with a 30-day grace, at least CDA's formula (not printed in the circular).
- Art. V sec. 5-6: extension at most half the original period and only after 30% paid; a second at most half the first; none after.
  Renewal after 50% paid (or the policy). Home building loans excepted.
- Art. V sec. 7: write-off per board policy, charged to APLL (expense if short); only if uncollectible (death, insolvency by court decree,
  whereabouts unknown) after remedies; **DOSRI loans may never be written off**; recovery restores the loan and APLL; keep a list of loans
  written off.
- Art. V sec. 8-9: assets acquired in settlement booked at the loan balance, allowance for any excess over appraisal; independent appraiser over
  P5 million; re-appraisal every other year.
- Art. VII: FCPA (RA 11765); CASA; CIC submission (RA 9510, MC 2019-01).

## Where the app stands

In line:
- Interest: loan types can only be diminishing balance or annuity (`LoanSchedule`; any other method is refused at application).
- PAR, APLL from PAR with the 30-day grace, DOSRI aging and DOSRI loans over 60 days late (Portfolio at Risk report).
- Write-off goes against the loan loss allowance (`gl.loan_loss_allowance`), only for past-due or litigation loans, approved by an administrator.
- Maker-checker on applications (encoder, verifier, approver differ, except single-hand grants); purpose on the application; promissory note
  and schedule printed; collateral required where the type says so; co-maker must be a member and not the borrower; CIC submission.

Gaps (nothing in the app checks or produces these yet):
1. ~~No disclosure statement~~: built 2026-12-12 (below).
2. ~~Rate cap~~: built 2026-12-12 (Lending limits, below).
3. ~~Term~~: built 2026-12-12.
4. ~~Co-makers~~: built 2026-12-12.
5. ~~Collateral limits~~: built 2026-12-12 (vehicles, quedans, government securities and hold-outs have no separate limit yet).
6. ~~Single-borrower limit~~: 10% built 2026-12-12; the 15% with immediate family is not (no family links between members are kept).
7. ~~DOSRI~~: board resolution at approval and no write-off built 2026-12-12; the "no better terms than others" rule and a director not voting on a
   relative's loan are not checked.
8. ~~Restructuring~~: built 2026-12-12 (no exception through the policy yet).
9. **Extension and renewal**: renewal after 50% paid built 2026-12-12; extensions (30% paid, half the period) are not, as the app has no extension.
10. **Credit investigation, counselling, lien inscription, insurance/LPP**: built 2026-12-12 (below). The investigation report is typed findings,
    not an attached file; the 70% insurance of improvements on real estate is not checked.
11. ~~Prepayment fee~~: the cooperative charges none (owner, 2026-12-12); the disclosure statement says so as item 8, from policy `loans.prepayment_terms` (text, up to 80 characters, changed by a second administrator). No fee is computed anywhere.
12. **Write-off grounds** (death, insolvency, unknown whereabouts) and a register of written-off loans for collection: not recorded.
13. **Assets acquired in settlement** (dacion, foreclosure): no module.

## Disclosure statement (built 2026-12-12)

`GET /api/loan-applications/{id}/disclosure/pdf` (`LoanDisclosureController`; anyone with a loan application step, `LoanApplicationWorkflowController.workBranch`),
refused (409) while the application waits for its deductions. Built from what the application saved: `loan` (amount, `LoanINT_RATE`, term, payment mode),
`amortsched` (first row = release) and `loandeduc`. Figures in `TruthInLending` (pure), PDF in `DisclosureStatementPdf` (OpenPDF, letter, one page, laid out
after the old system's statement `pics/disclosureagreement.pdf`). Written to `ecis_data_export` and audited `loan.application.disclosure.print`.

- **Finance charge or not** (`TruthInLending.kind`): not a charge when the money stays the member's or pays an old debt: classes 22 savings, 24 time deposit,
  31 share capital, 29 only for the member's own vouchers-payable type (Product roles); pay-offs of loans (12, another loan or this loan's principal),
  13 receivables, 25 investment plan. Everything else is a charge: this loan's own lines (service fee, advance interest), chart accounts (insurance, fees),
  other payables and funds (26, 29 others: mutual assistance, registry fees). The old system's `ISINCLUDEEFFECTIVEINTRATE` flag is not used: it counts share
  capital and savings as charges and leaves some advance interest out (its sample prints 4.12% effective on an 8% loan with 4,323 of fees).
- **Effective rate**: the monthly rate at which the scheduled payments (principal + interest), discounted over days / (365/12) from release, equal what is
  received for the credit (loan less finance charges deducted); shown per month (against the 3% a month ceiling) and per year (x 12). Bisection, -99% to 100%.
- **Not confirmed**: whether funds such as mutual assistance or hospitalization funds should count as finance charges for each cooperative (counted now,
  as charges incidental to the credit); a loan type that takes interest in advance and also schedules interest would count both.
- The amortization printout's "Effective" is now the same rate on interest alone (12% diminishing prints 12.00%, was 6.06%).
- Tests: `TruthInLendingTest`, `LoanDisclosureTest` (database; skipped where no application has deductions and a schedule), `AmortizationSchedulePrintTest`,
  `LoanDisclosureButton.test.tsx`. The PDF's layout has not been looked at on screen or paper.

## Lending limits (built 2026-12-12)

Rules in `LendingRules` (pure, `LendingRulesTest`), read from the database in `LendingChecks` (`LendingChecksTest`, rolled back). The limits are
policies under Loans (Settings > System > Policies, a second administrator for changes), starting at the circular's figures; 0 switches one off:
`loans.max_monthly_rate` 3, `loans.max_term_months` 60, `loans.unsecured_min_comakers` 1, `loans.ltv_real_estate` 80, `loans.ltv_chattel` 50,
`loans.single_borrower_percent` 10, `loans.renewal_min_paid_percent` 50.

- **Saving an application** (Profiling, `LoanApplicationController.create`), refused with the reason:
  - a term over the limit without collateral;
  - fewer co-makers than the loan type's minimum (`SLTypeMINCOMKR`, now enforced), or than the policy for a loan without collateral;
  - a co-maker who is the borrower's spouse (the spouse's name on either member's profile matched to the other's name, ignoring case, spaces and
    punctuation), or who is tagged Directors or Officers (or a tag naming a committee);
  - a loan above the share of the collateral's value for real estate or chattels.
  "Secured" means a collateral type other than None or Salary, with a value. The kind comes from `collateraltype.CollateralTypeOLDID` (R, P real
  estate; C, V, A, E chattel; S, I, X, H, T deposits; N none; L salary; anything else other). Loan Setup > Collateral shows and sets each type's kind
  (required for a new one).
- **Pay-offs** (with the Deduction step, after the pay-off amounts are checked): a Renewal only once the loan it pays off is at least the policy's
  share paid; a Restructured loan only if the loan it replaces was never restructured (`LoanRESTRUCT`) and the pay-off covers its interest due.
- **Before approval** (shown as the application's problems on Verification and Approval, which keep Approve greyed out, and refused again by
  `approve`): the effective rate a month from the disclosure figures (`LoanDisclosures`, shared with the statement) above the ceiling; what the member
  owes on loans (principal of current, past-due and restructured loans, less what this one pays off) plus this loan above the policy's share of net
  worth. Net worth: chart types 3, 4 and 5 summed from `gltrans` to today (type 98 rows and the closing's rows on the period surplus account left
  out, as the Statement of Financial Condition does), kept for the day per branch (about 3 s on coop's history).
- **Directors and officers**: a borrower tagged Directors or Officers (`client.DOSRITag`) is approved only with the board resolution's reference,
  typed on the Approval step and kept in the audit entry `loan.application.approve`.
- **Loan types**: a yearly rate above twelve times the monthly ceiling is refused in Loan Setup.
- **Write-off**: a DOSRI-tagged member's loan (any tag) is refused (`LoanAdjustmentRules`).

Unconfirmed with the cooperative: whether Salary collateral should count as security; whether Staff and Related Interests should also need the
board (only Directors and Officers do now); the co-maker policy for loans fully covered by the member's own deposits.

## Credit investigation and counselling (built 2026-12-12)

`ecis_loan_review` (V076, insert-only; applied to coop_bgempc_test and coop_bgempc, not coop): kind CREDIT_INVESTIGATION or COUNSELLING, done on,
done by (a name: the investigator need not be a user), findings (10 to 2,000 characters), and for an investigation its recommendation (approve,
approve a lower amount with that amount, decline). Every record is kept; the newest of a kind is shown. `LoanReviews`, endpoints
`GET|POST /api/loan-applications/{id}/reviews` on `LoanApplicationWorkflowController`: recorded by someone who may verify or approve, only while the
application is new or verified; audited `loan.application.credit_investigation` / `loan.application.counselling`. The application's detail carries
`reviews` and `reviewsAvailable`.

Approval waits for both while the policies `loans.require_credit_investigation` and `loans.require_counselling` (Loans, on by default) are on: the
missing record is one of the application's problems (Approve greyed out) and `approve` refuses it. Where the table is missing (coop) and a switch is
on, the problem says the database is not set up. A Decline recommendation does not block approval (the approver decides); it is shown on the card.
The two switches are on Settings > Policies (Loans group); the side menu also has Loans > Loan policies (`loanpolicies`, view `policies`, tab `Loans`), which opens Policies on that group (`PoliciesPage initialGroup`). Screen: `LoanReviewsCard` (the Credit investigation and counselling card on the Verification and Approval steps, Record / Record again, a dialog).
Tests: `LoanReviewsTest` (both databases: records on the test copy, the refusals on coop), `LoanReviewsCard.test.tsx`. Database tests about other
things switch both off with `LendingTestPolicies.otherRulesOnly`.

## Lien inscription and insurance before release (built 2026-12-12)

`ecis_loan_security` (V077, insert-only; coop_bgempc_test and coop_bgempc, not coop): kind LIEN (registry, entry number, day inscribed, note) or
INSURANCE (insurer or Loan Protection Plan, policy or certificate number, cover start and end, amount covered). `LoanSecurities`; recorded through
`POST /api/loan-applications/{id}/securities` by someone who may verify or approve, while the application is new, verified or approved and its
voucher not posted; audited `loan.application.lien` / `loan.application.insurance`. The detail carries `securities`, `lienNeeded`,
`securitiesAvailable`.

The release voucher (`LoanReleaseController.load`, Front Office > Disbursements) gets these as problems, which refuse both its approval and its posting,
while policies `loans.require_lien` and `loans.require_insurance` (Loans, on by default) are on:
- the inscription, only when the loan's collateral is real estate or a chattel (kind from `CollateralTypeOLDID`) with a value;
- the newest insurance record in force on the day of release and covering at least the loan amount.
The voucher is matched to its application by `loanapp.TR_CTLNO` (approved, same year); vouchers of other kinds are untouched. Where the table is
missing and a switch is on, the problem says the database is not set up.
Screen: `LoanSecuritiesCard` (Lien and insurance) on the Approval and Loan Release steps. Tests: `LoanSecuritiesTest` (both databases),
`LoanSecuritiesCard.test.tsx`; release tests on coop switch both off with `LendingTestPolicies.otherRulesOnly`.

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
2. **Rate cap**: a loan type accepts any rate up to 100% a year; no check against 3% a month (36% a year) including fees.
3. **Term**: no 5-year limit or warning (up to 600 months accepted if the type allows it).
4. **Co-makers**: the type's minimum (`SLTypeMINCOMKR`) is stored but not enforced; no rule that an unsecured loan has one; the spouse is not
   refused; directors and committee members are not refused as co-makers.
5. **Collateral limits**: no loan-to-value check (80% real estate, 50% chattel).
6. **Single-borrower limit**: no 10% / 15% of net worth check.
7. **DOSRI**: no board-approval step for directors' and officers' loans; a DOSRI loan can be written off.
8. **Restructuring**: not limited to once; not checked that interest due is paid first.
9. **Extension and renewal**: no 50%/30%-paid or half-period rules.
10. **Credit investigation, counselling, lien inscription, insurance/LPP**: no step or checkbox records them before approval or release.
11. **Prepayment fee**: nothing records or discloses one.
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

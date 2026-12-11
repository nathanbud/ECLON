# CIC submission (ECIS.pdf phase 11)

Settings > Compliance and Audit > CIC submission, or Menu > Compliance and records > CIC submission (administrators and accountants). Code: `ph.coop.core.cic`, `CicPage.tsx`, `api/cic.ts`; tables `ecis_cic_batch`, `ecis_cic_log` (V047), `ecis_cic_record`, `ecis_cic_validation`, `ecis_cic_response` (V052, V053).

## Steps of a batch
DRAFT (header) -> GENERATED (`POST /api/cic/batches/{id}/generate?sample=N`: borrowers as ID records, their loans as CI or CN records, from the books as at the cut-off date) -> VALIDATED (each record VALID / WARNING / ERROR, findings in words) -> APPROVED, shown as Final (`POST .../approve`; anyone with CIC access, the maker included, since 2026-12-11; refused while `coop.cic.mapping-confirmed` is false; errors need `excludeErrors`, which leaves those records and the loans of a left-out borrower out of the file) -> SUBMITTED (reference the CIC gave) -> RESULT (accepted / rejected counts) -> RECONCILED (counts must equal what was sent). A correction batch (type 1, `corrects_batch_id`) can follow. Every step is audited (`cic.batch.*`, `cic.file.downloaded`). `GET .../file` gives the file (`PREVIEW_` name before approval), CRLF lines, no trailing newline, delivered as `<provider>_CSDF_<yyyymmddhhmmss>.zip` holding `<same name>.txt` at its root (checked against the 32 zips the cooperative submitted in 2024-2025, which all have that shape and carry the month-end cut-off as the file date in HD, FT and column D).
Encryption, the Excel copy and the transmittal letter still answer 501: their layouts are unknown.

## Format (CSDF)
Pipe-delimited; HD, all ID, all CI, all CN, FT. Mapping `Csdf1` (version CSDF-1) was reverse-engineered from the cooperative's own November 2025 file and checked against the ledger (cut-off 2024-12-31): ID/CI/CN column letters, contract number (`0001` + loan type 2 digits + reference 10 digits), subject key (branch 2 + client 9), civil status and periodicity codes, lump-sum loans (payment mode 9) as CN type 46. Code lists come from the CIC workbook (`resources/cic/csdf-codes.tsv`, made by `scripts/gen-cic-codes.py`).

## Not confirmed (kept empty, listed in `Csdf1.UNVERIFIED`, shown as a warning on every batch)
- Address text (AG, AR) is street, barangay, city, province; the old utility's exact composition was not reproduced.
- CI columns U, Z, AA, AC, AD, AE, AF, AG, Y, J and the overdue bucket AI: the rule could not be reproduced. Income and employment columns are empty.
- Population: the old file had 7,774 of the 10,389 loans that show a balance on 2024-12-31. The other 2,615 were left out by a rule not found (they are not different by status, type or activity; included borrowers almost all have a TIN and a mobile number, excluded ones far less often, so the old utility probably dropped incomplete members). This build reports them with errors or warnings instead.
- Loan type 49: mapped to CIC type 23 here, reported as 29 in the file. 9 of 33 loan types have no CIC type (their loans get an error).
- The file's own header says November 2024 and file date 30112025, but its data is as at 31 December 2024.
To allow making the file final, set `coop.cic.mapping-confirmed=true` only after the CIC accepts a generated file.

## One person, every step (2026-12-11)
At the owner's request the second-person approval was removed: whoever may open CIC submission does every step, including making the file final. Those people are administrators, accountants, and the new grantable role `CIC_OFFICER` (`UserAccountController.GRANTABLE_ROLES`, Settings > Users > Roles "CIC officer"). The server checks this with `@PreAuthorize`, and the screen with `who: 'cic'` in `nav/screens.tsx`. The step is still stored as `APPROVED` (`approved_by` is whoever made it final) and audited as `cic.batch.approved`, so older batches read the same. A step out of order is refused in words ("... while batch CIC-2026-0007 is final. Nothing was changed."). The screen (`CicPage.tsx`) has New batch in a dialog, the batches, findings and records in `DataGrid`s, a stepper with the steps' words, the counts as `Figure`s, and a "next step" box with that step's fields and its one main action. Its tests are in `CicPage.test.tsx`; `CicWorkflowTest` has one person take a batch from draft to reconciled.

## Privacy
The real submission file holds members' personal data: it is git-ignored (`pics/CIC/**/*_CSDF_*`) and must never be committed or pasted into notes. Generating a full batch reads the whole loan ledger and takes about a minute.
Tests: `CsdfTest`, `CicValidatorTest`, `CicControllerTest`, `CicWorkflowTest`, `CicPage.test.tsx`.

## As summarised in CLAUDE.md until 2026-12-02

- **CIC submission (ECIS.pdf phase 11, built with an unconfirmed mapping)**: batches go DRAFT, GENERATED, VALIDATED, APPROVED (a different person; blocked until `coop.cic.mapping-confirmed=true`), SUBMITTED, RESULT, RECONCILED, plus correction batches (`CicController`, `/api/cic`, `ph.coop.core.cic`, V047, V052, V053). The CSDF file layout was reverse-engineered from the cooperative's own November 2025 file; unverified columns stay empty. The real file is personal data and git-ignored. Full detail: `coop-platform/documentation/state/cic-submission-phase-11.md`.

## Checked against the CIC template (2026-12-11)

`pics/CIC/cic_template.xlsx` (the CIC's manual workbook) was compared with `Csdf1` column by column. Record widths (HD 6, ID 123, CI 143, CN 127, FT 4), the record order, dates as ddmmyyyy and the code lists match. One fault was fixed: the principal balance was written in CI column AH (Overdue Payments Amount); it now goes in AF (Outstanding Balance), and a CN record carries it in W (Utilisation / Outstanding Balance), which was empty. The validator checks those columns. Still open (listed in `Csdf1.UNVERIFIED`): the old file's balance seems to include interest; installment counts and amounts, contract status, payment method and overdue bucket are empty; income (ID CH-CJ) is empty; no guarantor or co-maker (linked subject) columns, and no BD, NE or SL records.

## Checked against the CISA rules (RA 9510 IRR, 2026-12-11)

Cooperatives that lend must submit (IRR Rule 4.1(i)). In place: borrower identity and exposure basics, month-end batches (updates within 30 days, Rule 4.2), corrections, audit of every step, access limited to CIC roles (Rule 6.4). Gaps: paid-off loans are not sent as closed, though negative data must be cleared within 15 days of payment (Rule 4.5A); past-due amount, date in arrears, restructuring and write-off are empty (Rule 4.4(e)); income, employment history and collateral are empty; no borrower notice of CIC submission in the loan papers (Rules 4.6(f), 4.7(b)(i), 6.2(c)); no compliance officer setting (Rule 6.4(c)). Fines up to P30,000 a day for late or wrong reports (Rule 8.4).

## Past due and paid-off loans (2026-12-11)

Gaps 1 and 2 of the CISA check are built. `LoanAging.standing(branch, date)` reads each loan's schedule (`amortsched`) against the principal paid, as the payment window and the Portfolio at Risk report do, and gives the instalment count and amount, first and next due date and amount, instalments unpaid and overdue, principal past due and its days. `CicSource.withSchedules` attaches it per branch; `Csdf1.contract` fills CI U, Z, AA, AB (last payment amount), AC, AD, AE, AG, AH (principal past due), AI (bucket 0 to 6) and J (PD when past due, WO for status 13, LT for 14; CN has no PD, its X carries the overdue amount). `CicSource.paidOff` finds loans whose principal reached zero after the last batch sent (SUBMITTED, RESULT or RECONCILED; before the first, after the previous month end); they go once with phase CL, P the pay-off date, balance and overdue figures 0. The validator checks phase AC/CL, a closed contract's date and zero balance, overdue not above balance, and the status against the CIC list. Still unconfirmed (in `Csdf1.UNVERIFIED`): overdue is principal only, payment method Y empty, DS for a settled delinquency. Tests: `LoanStandingTest`, `CsdfTest`, `CicValidatorTest`, `CicWorkflowTest`.

# Policies (Settings > Policies)

Built 2026-12-06 at the owner's request ("fully dynamic, no hard-coded controls, all controlled via settings with proper controls").

## What it is

The ledger accounts, account types, fees, rates, limits and system switches the application used to have written into its code (or in the config
file) are now chosen per database and stored in `ecis_setting`. The list of policies, their kinds, limits and starting values is one registry:
`ph.coop.core.config.Policies` (`Policies.ALL`, record `Def`). The screen is `PoliciesPage.tsx` (`api/policies.ts`), the server `PolicyController`
(`/api/admin/policies`), the checks `PolicyRules`.

- **Kinds**: ACCOUNT (a detail account of the chart, switched on), PAYABLE_TYPE (class 29), SHARE_TYPE (31), TD_TYPES (a list of class 24 types),
  MONEY, PERCENT, NUMBER, DECIMAL, SWITCH, TEXT; each number with its min and max.
- **Value in force**: the chosen value when it is valid, else the starting value (the config property when the policy has one, else the built-in start).
- **Accounts and types have no starting value**: nothing is assumed from another cooperative. What needs one is refused (409) with directions to
  Settings > Policies; everything else keeps working.
- **Who**: administrators; a reason (5+ characters) on every change, audited (`policy.change`). Accounts, types, fees and rates (`approval`) wait in
  `ecis_setting_change` (PENDING, one per policy) until another administrator approves (`policy.change.requested`, `.rejected`, `.withdrawn`);
  they show in the Inbox (`POLICY_CHANGE`). System switches (`superAdmin`) only for super administrators.
- **Static rule classes** read through `Policies.numberNow/decimalNow/onNow/textNow/accountNow`; without Spring (plain unit tests) these give the
  starting values.

## The policies

- Ledger accounts: dividend fund, time deposit interest expense, savings interest expense, time deposit early closing and certificate income, loss on
  asset disposal, year-end surplus (was `coop.year-end.surplus-account`), surplus for the period (else the branch's `ProfitLossAcct_Code`).
- Account types: paid-up share, mutual benefit and hospitalization (dividend deductions; asked only when an amount is typed), Lock In and Short Term
  time deposit types (a type is one or the other; a type in neither is not paid out or renewed at the window, the deposit list sends `kind`).
- Fees and rates: TD preterm rate, Lock In preterm fees (first year, later), certificate, rollover and early closing fees, TD max rate, savings interest
  minimum ADB and the amount above which a computation is checked.
- Limits: cheque age and days ahead, vouchers uncollected days and payout look-back, loan release wait and released-shown days, minimum member age,
  wrong passwords and lock minutes, password minimum length (never below 8), breach notice hours, privacy request days, fingerprint minimum quality
  and match threshold.
- Loans (2026-12-18): loan types that collect insurance with each payment (`LOAN_TYPES`, a list of class 12 types) and its rate a month per 1,000; see loan-setup.md.
- System switches: profile edits (`coop.edit.enabled`), officer direct edit, business day required (`coop.business-day.required` false still forces
  it off, as the backend tests set), nightly audit seal, CIC mapping confirmed, report software name.

## Other fixed values removed at the same time

- Cash accounts of the vault and drawers come from the cash types' links (glcontrol class 11; `frontoffice.CashAccounts`), not 10001/10002/10003 and
  100111/100112/100113. The teller window's cash line is the person's own drawer account; none when they hold no drawer.
- The home branch (`db.HomeBranch.code()`: lowest chart branch, else the lowest user branch) replaces the `BRANCH = 1` constants of reports,
  inventory, purchasing, the store, fixed assets, documents and workflow.
- Statements' first year is the ledger's oldest year (was 2013).
- The department a new member is given is Member defaults' choice (was department 2).
- CIC submission types are served by `GET /api/cic/submission-types`.

## Screen (2026-12-11)

`PoliciesPage.tsx`, laid out as Reports (after `pics/design/policies.png`): a side menu of the groups with icons and the number not chosen (folds to icons with its button or \, `policies.menu.folded`), a header with the area tile and the last change, the warning with Show only these, search (name, help, group, value), and a card per group (tile, count, approval chip) with columns Policy, Value (set by, when), Status (`standing`: Set, Starting value, Needed, Waiting for approval) and Change. Values are still changed only through the reason dialog (no inline Apply: every change needs a reason). The rules live in `policyRules.ts`; the side menu pieces (`MenuRow`, `FoldButton`, `AreaTile`) in `ui/SideMenu.tsx` and `useFoldedMenu` in `ui/foldedMenu.ts`, shared with Reports.

## Database

`V068__policies.sql`: `ecis_setting_change`, the DELETE grant on `ecis_setting` (missing everywhere), and the starting choices recorded only where
the database's own chart or types have them under a matching name. Applied 2026-12-06 to coop_bgempc_test, coop and coop_bgempc.

The test copy (and coop_bgempc) has no time deposit types and no 29/5 or 29/6 types, so those policies stay unchosen there until set up.

## Tests

`PolicyRulesTest`, `PoliciesPage.test.tsx`; the posting tests (`TimeDepositClosureTest`, `TellerCompletionTest`, `VoucherPayoutTest`,
`AppropriationFlowTest`, `DividendRunTest`, `SavingsInterestRunTest`, `TimeDepositAccrualRealDataTest`) pass on coop (most skip on the test copy for lack of data).

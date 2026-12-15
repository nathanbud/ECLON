# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Decisions and current state

- **Database**: built on the old IACCS schema (~368 tables, mixed-case names such as `ClientIDBrCode`, composite keys starting with a branch code). PostgreSQL is the default (below); the old MySQL 5.6.22 copy (`iaccsbsucmpc01`, a backup for testing) runs with `SPRING_PROFILES_ACTIVE=mysql`. [legacy-database.md](coop-platform/documentation/state/legacy-database.md)
- **Old tables** are mapped with `@Immutable` entities, `ddl-auto: none`, names kept as declared. No Flyway (no MySQL 5.6 support); Connector/J pinned to 8.0.33. [legacy-database.md](coop-platform/documentation/state/legacy-database.md)
- **Sign-in**: people from the old `access` table, new bcrypt passwords in `ecis_user_credential`; HTTP Basic, level/roles/flags re-read on every request; the window follows access changes (`AccessWatcher`, `GET /api/me/access`); 401 signs out with a reason, 503 `SIGN_IN_CHECK_FAILED` keeps the person signed in; a switched-off account is told so only with the right password. [sign-in.md](coop-platform/documentation/state/sign-in.md)
- **Users** (Settings > Users): create with a temporary password and optional copied permissions, Enabled switch per row, `UsersMenu`; everything a person may do is in one window (Profile, Roles grouped by work, Teller and cash, Loans with Loans alone, Members, Transaction types); roles include Bookkeeper (encodes journals, memos and waivers, never approves or posts). **Wording: screens say member, not client** (old tables and code keep client; ledger and audit text unchanged). [sign-in.md](coop-platform/documentation/state/sign-in.md)
- **Access requests**: a person asks for a missing right (New on a transaction type, a cash drawer, a department, front office access) with a reason, from the window's notice or the refusal pop-up; an administrator other than them approves (applies exactly that, audited) or rejects with a reason (Settings > Users and Access > Access requests, Inbox). [sign-in.md](coop-platform/documentation/state/sign-in.md)
- **Roles and approval**: `ROLE_ADMIN` from level ADMIN/SUPERADMIN, `PERM_MEMBER_EDIT` from `AccessCanEditClient`, Membership Officer and other roles from `ecis_user_role`. Profile edits are maker-checker (`ecis_member_change`) except a Membership Officer's own edit (`coop.edit.officer-direct`); edits need `COOP_EDIT_ENABLED=true`. Loan process: Profiling, Deduction, Verification, Approval, Release on the Loan Module (`LoanModulePage`, `LoanSteps`), amortization print, audit log screen. [roles-and-approval.md](coop-platform/documentation/state/roles-and-approval.md)
- **Database user**: the app runs as the limited `coop_app` (mostly SELECT; INSERT/UPDATE only where granted, never password columns). [database-user.md](coop-platform/documentation/state/database-user.md)
- **Front office**: posted transactions read from `transsum`/`transdt` (+ debit, - credit)/`transck`/`denomsum`; drafts in `ecis_fo_draft`. [front-office-teller-window.md](coop-platform/documentation/state/front-office-teller-window.md)
- **PostgreSQL is the default** (`spring.profiles.default: postgres`; Docker `eclon-postgres`, port 5440, database `coop`, schema `legacy`, user `coop_app`). **Keep SQL portable**: MySQL-only forms live only in `ph.coop.core.db.Db` (`PortableSqlTest`); optional filter `(CAST(? AS CHAR) IS NULL OR col = ?)`; every ordered read has `ORDER BY`. Posted ledgers are insert-only (`deny_update` trigger). Clean-name read-only views over the old tables live in schema `app` (`app.member`, `app.loan_account` …); new reads may use them, writes stay on the old tables. [postgresql-later.md](coop-platform/documentation/state/postgresql-later.md)
- **Accounting**: journals (DRAFT, FOR_REVIEW, APPROVED, POSTED, reversal), periods, statements (comparative, changes in equity, cash flow, per unit), entries on the Back Office tile (`BackOfficePage`, General Journal, memos, penalty waivers, disbursement vouchers), the books on the Accounting tile; year-end close by two accountants, closed years and non-open periods refuse postings (`ClosedBooks`, `PostingPeriods.requireOpen`). [accounting.md](coop-platform/documentation/state/accounting.md)
- **Share capital**: class 31 (`sc`, `sldtl` event 11, balance = -SUM(AMT)). [share-capital-phase-7-read-only-so-far.md](coop-platform/documentation/state/share-capital-phase-7-read-only-so-far.md)
- **Savings**: class 22 (`sd`, holds in `hold`, `sldtl` event 11, balance = -SUM(AMT)). [savings-phase-8-read-only-so-far.md](coop-platform/documentation/state/savings-phase-8-read-only-so-far.md)
- **Products come only from each cooperative's own setup** (no numbering assumed from `coop`): account opening follows SL Controls; Product roles name the vouchers payable type; cash types keep 11/1, 11/2, 11/3, 11/97 with the cooperative's own accounts (Set up the cash types). [products-and-cash-setup.md](coop-platform/documentation/state/products-and-cash-setup.md)
- **Closing**: monthly review optional (policy `accounting.monthly_close`), year-end close mandatory and refused while its checklist has open items (`CloseChecklist`, `YearEndRules`). [closing.md](coop-platform/documentation/state/closing.md)
- **Opening balances** (Accounting > Opening balances): a new cooperative's starting GL, savings, share capital, running loans and time deposits, posted once through the `Ledger` by three different people; nothing is converted from the old system. [opening-balances.md](coop-platform/documentation/state/opening-balances.md)
- **Net surplus appropriation** (RA 9520 Art. 86): statutory funds set aside from a closed year's surplus before members; three people; caps what dividends may distribute. [net-surplus-appropriation.md](coop-platform/documentation/state/net-surplus-appropriation.md)
- **AUDITOR role** (read-only everywhere in the books), account drill-down, journal attachments, journal listing and fixed-asset reports, annual budgets with budget versus actual. [auditor-budgets-reports.md](coop-platform/documentation/state/auditor-budgets-reports.md)
- **Chart of accounts** (tile Chart of Accounts, `ChartOfAccountsController`): add, rename, move (no entries yet), switch off; never delete or renumber; Upload from Excel for administrators. [chart-of-accounts-setup.md](coop-platform/documentation/state/chart-of-accounts-setup.md)
- **Account types** (Settings > Products, `AccountTypeController`): savings, deposit, share, receivable and payable types and their ledger links; used types are only switched off; savings dormancy; loan type deductions. [account-types.md](coop-platform/documentation/state/account-types.md)
- **Policies** (Settings > System > Policies, `Policies` registry in `ecis_setting`): ledger accounts, account types, fees, limits and system switches are chosen per database, never written into code; accounts and types have no starting value (refused with directions until chosen); money changes need a second administrator. **A new fixed account, type, fee or limit goes in `Policies`, not in a constant.** [policies.md](coop-platform/documentation/state/policies.md)
- **Settings tile**: the home of administrator controls, grouped Organization, Users and Access, Products, Membership, Front Office, Accounting, Compliance and Audit, System, Help; who may open an item comes from `nav/screens.tsx` (`can`). [settings-tile.md](coop-platform/documentation/state/settings-tile.md)
- **Offices removed** (2026-12-05, PostgreSQL V067): the old `restrik` table, `client.RestrikID` and `access.AccessRestrik` are dropped; departments are the one place a member, user or entry belongs to. [offices.md](coop-platform/documentation/state/offices.md)
- **One application, several cooperatives**: each database is its own cooperative; nothing about `coop` is assumed elsewhere; Member defaults and Features (super administrators) per database. [multi-cooperative.md](coop-platform/documentation/state/multi-cooperative.md)
- **Departments** (old `dept`): kinds (main office, branch, satellite, consolidation), statements per unit and side by side; registration checks every link of the new member's row first. [departments.md](coop-platform/documentation/state/departments.md)
- **Starter setup** (Settings > System): the 83 standard lists shipped in `src/main/resources/starter/`, added to a database only where missing, never changed or deleted. [starter-setup.md](coop-platform/documentation/state/starter-setup.md)
- **Navigation**: every screen is listed once in `src/nav/screens.tsx` (and the switch in `App.tsx`); side menu, home tiles and search read it. Moves go through `guarded()`; Esc goes back (`nav/back.ts`), a handler that uses Esc itself must `preventDefault`. Menu entries are `role=link`, tiles are buttons (e2e relies on it). Inbox: `GET /api/inbox` (`InboxRules`). [navigation.md](coop-platform/documentation/state/navigation.md)
- **Loan types** (Loan Setup): set up in three steps (Setup, Ledger accounts, Deductions) with readiness checks; Set up the remaining accounts learns from the cooperative's own types; principal may not sit under another status's heading. [loan-setup.md](coop-platform/documentation/state/loan-setup.md)
- **Amortization**: formulas stay in `LoanSchedule` (checked against real schedules, not editable); reference and calculator under Loan Setup. [loan-setup.md](coop-platform/documentation/state/loan-setup.md)
- **Cash and teller**: front office drafts post as receipts at once or as Cash/Check Vouchers that another person approves and a third posts; vouchers payable paid out in cash. [cash-and-teller-phase-9.md](coop-platform/documentation/state/cash-and-teller-phase-9.md)
- **Teller limits and overrides**: pay-out limits per kind (teller, head cashier, manager) and approval ceilings in Settings > Front Office > Teller Limits; a teller names a supervisor (pops up on their screen) or the supervisor signs at the window; unused approvals lapse at End Day. [cash-and-teller-phase-9.md](coop-platform/documentation/state/cash-and-teller-phase-9.md)
- **Cash shortages and overages**: posted by a head cashier who did not count the drawer, to accounts administrators choose. [cash-and-teller-phase-9.md](coop-platform/documentation/state/cash-and-teller-phase-9.md)
- **Vouchers payable**: report of uncollected amounts (aging, End Day review); a loan's net proceeds can go straight to the member's savings. [vouchers-payable.md](coop-platform/documentation/state/vouchers-payable.md)
- **Business day**: one open business date per branch; teller and money postings carry it and are refused while none is open (`BusinessDayGuard`, 409 `BUSINESS_DAY_NOT_STARTED`); End Day runs its checks and jobs; tellers open their drawer with a blind count (`teller.require_drawer_open`, **off in backend tests**). [business-day.md](coop-platform/documentation/state/business-day.md)
- **Passbook printing**: Front Office > Passbook, a page at a time, moving on only when the teller confirms. [passbook-printing.md](coop-platform/documentation/state/passbook-printing.md)
- **Dividends and patronage refund**: a year is prepared and stored member by member, approved by another person, then encoded into vouchers from exactly those figures (`documentation/dividend-spec.md`). [dividends.md](coop-platform/documentation/state/dividends.md)
- **Cheque receipts**: share, savings and loan payments can be paid by cheque. [cheque-receipts-built-grant-pending.md](coop-platform/documentation/state/cheque-receipts-built-grant-pending.md)
- **Loans**: `loan` rows, class 12 of `sldtl`; event 11 principal (release debit, payments credit, outstanding = plain sum), 23 interest, 31 service fee. [loans-phase-10-read-only-so-far.md](coop-platform/documentation/state/loans-phase-10-read-only-so-far.md)
- **Loan adjustments** (Back Office > Loan Adjustment): the only way to correct a posted loan (payment split, wrong loan, reclassify, write off); typed kinds build their own lines, three people, posted through the `Ledger`; the General Journal takes ledger accounts only. [loan-adjustments.md](coop-platform/documentation/state/loan-adjustments.md)
- **GL/SL adjustments** (Back Office > GL/SL Adjustment): the controlled exception for a correction that must move a control account by itself; authority, reason, supporting document, an administrator approves, a third posts, refused if it widens a control account's difference from its members. [glsl-adjustments.md](coop-platform/documentation/state/glsl-adjustments.md)
- **Procurement**: new `ecis_` tables (suppliers, requests, orders; requester and approver differ). [procurement-ecis-pdf-phase-12-stage-1-built.md](coop-platform/documentation/state/procurement-ecis-pdf-phase-12-stage-1-built.md)
- **Inventory**: new `ecis_` tables, insert-only ledger; balances change only through `StockService.post`. [inventory-ecis-pdf-phase-13-core-built.md](coop-platform/documentation/state/inventory-ecis-pdf-phase-13-core-built.md)
- **Point of sale**: new `ecis_` tables (prices, discounts, promotions, sales, returns). [point-of-sale-ecis-pdf-phase-14-core-built.md](coop-platform/documentation/state/point-of-sale-ecis-pdf-phase-14-core-built.md)
- **Fixed assets**: new `ecis_` tables, straight-line monthly depreciation. [fixed-assets-ecis-pdf-phase-15-core-built.md](coop-platform/documentation/state/fixed-assets-ecis-pdf-phase-15-core-built.md)
- **Reporting**: `Reports` framework and Reports tile (runs audited); Aging of receivables; SL reconciliation (members against control accounts). **Journals may not change a control account's balance** (`ControlAccountRules`) unless an administrator gives a reason. [reporting-ecis-pdf-phase-20-core-built.md](coop-platform/documentation/state/reporting-ecis-pdf-phase-20-core-built.md)
- **Documents**: `ecis_document`, files behind `DocumentStore` (`./data/documents`). [document-management-ecis-pdf-phase-16-core-built.md](coop-platform/documentation/state/document-management-ecis-pdf-phase-16-core-built.md)
- **Workflow engine**: `ph.coop.core.workflow`. [workflow-engine-ecis-pdf-phase-17-core-built.md](coop-platform/documentation/state/workflow-engine-ecis-pdf-phase-17-core-built.md)
- **Membership lifecycle**: register and close are maker-checker (`ecis_member_request`). [membership-lifecycle-full-crud.md](coop-platform/documentation/state/membership-lifecycle-full-crud.md)
- **SL Controls**: which accounts open when a member is registered, per account type and member type. [sl-controls.md](coop-platform/documentation/state/sl-controls.md)
- **New-member drafts**: typed fields only, private to their owner, deleted when sent. [member-profile.md](coop-platform/documentation/state/member-profile.md)
- **Member photo and signature**: need both edit flags (`PERM_MEMBER_EDIT`, `PERM_MEMBER_IMAGES`); a new row is inserted each time, the newest wins. [member-profile.md](coop-platform/documentation/state/member-profile.md)
- **Member profile** (`profile/Profile.tsx`): dark side panel with section menu (keys I, A, O), full-width section cards; several old `client` columns were dropped at the owner's request and some added (address lines, PhilSys, business, spouse email; additional contacts by approval). TIN is 9 or 12 digits. Account tabs (and any new one) are cards from `ui/AccountCard.tsx`, not tables. [member-profile.md](coop-platform/documentation/state/member-profile.md)
- **KYC**: one current record per member, saved at once and audited; review list; withdrawals blocked only while policy `kyc.block_withdrawals` is on. **Backend tests read `data/connections.json`; set `COOP_CONNECTIONS_FILE` to a missing file to run them on `coop`.** [kyc.md](coop-platform/documentation/state/kyc.md)
- **Fingerprints**: simulated scanner, encrypted templates. [fingerprints-new-simulated-scanner.md](coop-platform/documentation/state/fingerprints-new-simulated-scanner.md)
- **Money moves only at the teller window** (Front Office > Teller); the profile's account tabs are read only. Loan applications stay on the member's Loans tab. [front-office-teller-window.md](coop-platform/documentation/state/front-office-teller-window.md)
- **Settings > Documentation** (`DocumentationPage`): shortcuts, rules and where tasks are done. **When a shortcut, screen location or rule changes, update this page too.** Unsaved work: `useLeaveGuard`. [settings-tile.md](coop-platform/documentation/state/settings-tile.md)
- **Loan Setup** opens in its own window (`openLoanSetupWindow`). [loan-setup-window-and-coa-links.md](coop-platform/documentation/state/loan-setup-window-and-coa-links.md)
- **Member import** (administrators): CSV or Excel through `SpreadsheetReader`. [advanced-mode-importing-a-list-of-members.md](coop-platform/documentation/state/advanced-mode-importing-a-list-of-members.md)
- **Service invoice printing**: silent print in the desktop app (`print_silent`), `window.print()` elsewhere; not yet tried on a real printer. [printing.md](coop-platform/documentation/state/printing.md)
- **Explanations go behind an ⓘ** (`ScreenTitle`/`PageTitle`, `InfoTip`, `Hinted`, `AboutNote`), never as paragraphs; errors, statuses, limits and what an action will do stay on screen. [screen-design.md](coop-platform/documentation/state/screen-design.md)
- **Input padding** lives in one place, `INPUT_PAD` in `src/theme.tsx` (applied to every outlined input, select and text area by the theme); do not set padding on an input in a screen, and use `size="small"` (the default). `inputPadding.test.tsx` fails if a field is roomier than the rest.
- **`apps/desktop/DESIGN.md` is the design system**: read it before screen work and change it with `theme.tsx`/`glass.ts` (`DESIGN.test.ts`). Order when they disagree (owner's choice 2026-12-06): Emil Kowalski's `apple-design` (`~/.claude/skills`) wins, then DESIGN.md, then Impeccable (`.claude/skills/impeccable`, never its `live` mode); follow apple-design by changing DESIGN.md with the theme, so DESIGN.md stays the one record. [screen-design.md](coop-platform/documentation/state/screen-design.md)
- **Look of the controls** is set once in `src/theme.tsx`: type scale `TYPE` (`typeScale.test.ts`), control height 32 (owner's choice 2026-12-06), corners `RADIUS` 5 / `SURFACE_RADIUS` 10. Never set a font size, button height or input border on a screen; add to the theme. [screen-design.md](coop-platform/documentation/state/screen-design.md)
- **Colours: a minimal light green** (owner's choice 2026-12-05). Light surfaces live in one place, `LIGHT` in `apps/desktop/src/glass.ts` (faintly green canvas #F2F5F3, off-white paper #FAFBFA, mint and sage washes, a thin dark hairline); accent #2F7A4F (dark theme #6FCF97) by default; each person may pick another colour in the side menu (`src/accents.ts`, kept per user on the computer) and an administrator makes one everyone's default (`AppearanceController`, setting `appearance.default_theme`); secondary text #636366; all pass WCAG AA. Use `LIGHT.*` (or the theme palette) for new light surfaces, not `#fff`. Pure white stays only for print slips and signature boxes.
- **Database connection**: one active database per backend, switched by a SUPERADMIN (Settings > System > Database connection; saved in git-ignored `data/connections.json`). Classes that cache database facts must implement `OnConnectionSwitch`. [database-connection-choose-where-the-server-connects.md](coop-platform/documentation/state/database-connection-choose-where-the-server-connects.md)
- **`coop_bgempc` is the new cooperative's real database; `coop_bgempc_test` is its test copy** (same Windows PostgreSQL, port 5432, same `coop_admin` login; 12 coop members with loans and history). **Every database change (schema and setup data such as cash types and drawers) goes to both, the test copy first** (`migrate-postgres.ps1 -Database coop_bgempc_test`, then `coop_bgempc`); **the Docker `coop` database is no longer changed** (owner's choice 2026-12-12), so code must still work on its older schema. Trial work only on the test copy; it holds real members' details, keep it on this machine. [databases.md](coop-platform/documentation/state/databases.md)
- `coop_bgempc`'s `coop_admin` password is the `bgempc_admin_password:` line in `db.txt`; users sign in against each database's own `access` table. [databases.md](coop-platform/documentation/state/databases.md)
- **A new cooperative's database** starts from `scripts/make-blank-database.ps1` (`-Sample` for a test cooperative); a new chart starts with Upload from Excel. Server guides in `documentation/guides/`. [databases.md](coop-platform/documentation/state/databases.md)
- **Database changes check** (`SchemaCheck`): compares the packaged PostgreSQL migrations with the connected database's `ecis_pg_migration`; super administrators can apply missing ones from the app. A feature the database is not set up for is refused with `DatabaseChanges.notSetUp(...)`. [databases.md](coop-platform/documentation/state/databases.md)
- **Backend log**: `coop-platform/backend/coop-core/logs/backend.log`; look there first when a screen says something went wrong on the server. It can hold member details: keep it on the machine. [databases.md](coop-platform/documentation/state/databases.md)
- Port **8080 is occupied** by another app on this machine; run the backend on another port (e.g. `SERVER_PORT=8090`).

## Detail notes

**Keep this file short: it is read at the start of every session.** A feature gets one or two lines here (what it is, any rule that applies to all work, a link); everything else (endpoints, tables, migration numbers, tests, screen details) goes in its note in `coop-platform/documentation/state/`. When a feature changes, update its note; touch the summary here only if the rule or the link changes. `coop-platform/documentation/module-status.md` lists what is built per module; keep its line current too.

### Backend commands (`coop-platform/backend/coop-core`, Java 21 target, JDK 25 installed)

```
mvn -q -DskipTests package                      # build
mvn test                                        # all tests
mvn test -Dtest=ClassName#methodName            # single test
java -jar target/coop-core-0.1.0-SNAPSHOT.jar   # run
```

Required env vars: `DB_USER`, `DB_PASSWORD`, `DEV_API_USER`, `DEV_API_PASSWORD`. Set `COOP_EDIT_ENABLED=true` to allow profile edits (use `DB_USER=coop_app`). Optional: `DB_HOST`, `DB_PORT`, `DB_NAME`, `SERVER_PORT`. Take the DB password from `db.txt` at runtime and do not write it into any file.

### Conventions and checks (see `coop-platform/documentation/testing.md`)

- **The ledger has one writer**: `ph.coop.core.accounting.ledger.Ledger` (design `documentation/design/posting-engine.md`); never write `transsum`/`transdt`/`gltrans` elsewhere (`LedgerBoundaryTest`). A posting sends one request key (`Idempotency-Key`); a repeat is refused with 409. [conventions.md](coop-platform/documentation/state/conventions.md)

- Audit rows: `AuditLog.write(...)` only. **Adding something new asks no reason; changes, switching off and removals do** (the audit row then says what was added). Controller errors: `ApiErrors`; unexpected failures: `web.ServerErrors` (everyday words plus a reference for the person, the technical cause in Settings > System > Error log). A refusal says who, why, whether anything was saved and how to finish (`web.MessageStyleTest`: weak refusals may only go down). **Migrations: PostgreSQL first**, a new numbered script in `database/postgres/migrations`, applied with `scripts/migrate-postgres.ps1` (coop_bgempc_test, then coop_bgempc; not coop); never edit an applied migration; MySQL scripts only while MySQL is used. [conventions.md](coop-platform/documentation/state/conventions.md)
- Screens: follow the project skill `.claude/skills/new-screen`. Shared pieces: `Alert` from `ui/Alert` (Copy on errors and warnings; never MUI's directly), `errorFrom`/`friendlyError` for failures, `ConfirmButton` for postings, `AccountPicker`, `BranchSelect`, `DataGrid` for report tables and long lists, `saveDownload` (`ui/download.ts`) for every file saved (progress pop-up `DownloadProgress`; Desktop\Coop_System in the desktop app, never a hand-made `<a download>`), `labelOf` for codes, `meta: { done }` for success and `notifyError` for refusals (`ui/notices.tsx`), `LoadingRow`/`BusyArea`, peso icons only (`ui/moneyIcons.tsx`), `LIGHT`/`tint` colours, no hard-coded hex. `npm run check` = type-check + lint + Vitest. [conventions.md](coop-platform/documentation/state/conventions.md)
- **Sign-in screen** (`SignInPage.tsx`): words and logo in `src/brand.ts`, overridden by the SUPERADMIN's branding (Settings > Organization). [sign-in.md](coop-platform/documentation/state/sign-in.md)
- **Version**: Semantic Versioning, one number in `package.json`, `tauri.conf.json`, `Cargo.toml` and `pom.xml` (`-SNAPSHOT` between releases), changed together by `scripts/bump-version.ps1`, then tagged `vX.Y.Z`; currently 0.1.0. Vite injects it with the git commit and build day (`src/version.ts`), shown on the sign-in screen's foot as `Version x.y.z (build abc1234)`, with `Developed By: NSK Tech` under it (`developer` in `src/brand.ts`).
- **Audit**: `ecis_audit_log` is insert-only for the app, stamped to the millisecond with where it came from, sealed in chains (`AuditSeals`). Documents: PDFs with JasperReports, Excel with POI; the loan worksheet matches the old system (penalty columns unconfirmed). [audit-and-compliance.md](coop-platform/documentation/state/audit-and-compliance.md)
- **CIC submission**: one person with CIC access (administrator, accountant, or the CIC officer role) takes a batch through every step, no second approver (owner's choice 2026-12-11); the file sent is the zip encrypted to the CIC's public key (`.zip.gpg`, Bouncy Castle, as Kleopatra did by hand); the CIC's provider code and public key are set by an administrator in Settings > Compliance and Audit > CIC settings (provider code is policy `cic.provider_code`); the file layout mapping is unconfirmed (`coop.cic.mapping-confirmed`). [cic-submission-phase-11.md](coop-platform/documentation/state/cic-submission-phase-11.md)
- **Data privacy** (Settings > Data privacy): requests, incidents, retention; deadlines must be confirmed against the Data Privacy Act before production. [data-privacy-ecis-pdf-phase-19-built.md](coop-platform/documentation/state/data-privacy-ecis-pdf-phase-19-built.md)
- **Backup** (Settings > System > Backup): runs `scripts/backup-app-data.ps1` (`ecis_` tables and the biometric key only); no restore screen on purpose. [databases.md](coop-platform/documentation/state/databases.md)
- Back up the app's own data with `scripts/backup-app-data.ps1` (PostgreSQL by default, `-Engine mysql` for the old database; all `ecis_` tables + the biometric key, into git-ignored `backups/`); see `documentation/release-readiness.md` for what is in place and what is still open before go-live.
- Run the whole backend suite with `scripts/test-all.ps1` (sets a small connection pool; `-SkipRealData` skips the `realdata`-tagged tests). `iaccs_sim` is a tiny sample, not a test copy.

### Desktop commands (`coop-platform/apps/desktop`, Tauri 2 + React + MUI + TanStack Query)

```
npm run dev            # Vite on :5173; proxies /api to the backend on :8090
npm run build          # type-check + production build
npm run e2e            # Playwright browser tests (backend must be running; set E2E_USER / E2E_PASSWORD for the signed-in ones)
npx tauri dev          # run as a desktop window (needs Rust; first build is slow)
npx tauri build        # Windows installers: src-tauri/target/release/bundle/nsis/*-setup.exe and msi/*.msi
```

**Installer**: `npx tauri build` makes both a setup .exe (NSIS, installs for all users, needs administrator rights) and an .msi (for IT to push to many PCs), with the WebView2 installer embedded so it works offline. App ID `ph.coop.platform` (do not change it: it decides where each PC keeps its saved servers and settings, and the MSI upgrade code in `tauri.conf.json` must stay the same so a new version replaces the old). The icon is the four-square logo, made from a 1024 px PNG with `npx tauri icon`. The installers are not code-signed yet, so Windows SmartScreen warns on first run. The installed app talks to `http://localhost:8090` until a server is added in the sign-in screen's Connection window.

**Rust side** (`src-tauri/src/lib.rs`, kept thin on purpose: the business rules stay on the server): the `print_silent` command, `save_to_coop_folder` / `open_saved_file` (`src/files.rs`: files go to `Desktop\Coop_System` in a folder per kind (PDF, Excel, CSV, Text, Images, Data, Zip, Other; CIC submission files in CIC), made when first needed, never overwritten (`name (2).ext`); only that folder's files can be opened from the app), plus single instance (a second launch focuses the running window), window state (the main window only: size, position, maximized), and a log file in `%LOCALAPPDATA%\ph.coop.platform\logs` (warnings and up in the installed app, 2 MB x 5). A Content Security Policy is set in `tauri.conf.json` (scripts only from the app; any http/https server for the API and logos, since the server address is chosen at sign-in; `devCsp` off for Vite). A new outside resource (font, script, frame) must be added to it, or it is blocked in the installed app only.

The Vite proxy sends `/api` to the backend on :8090. `apps/desktop/.env.local` holds the bootstrap sign-in (`VITE_DEV_API_USER`/`PASSWORD`) that `run-backend.ps1` reads.


## Repo contents

Besides `coop-platform/`, this directory contains:
- `ECIS.pdf` — "Enterprise Cooperative Information System: Software/System Engineer Step-by-Step Implementation Guide" (27 pages). It is the blueprint for the planned system. Extract its text with `pypdf` (Python) rather than the Read tool's PDF mode, which needs `pdftoppm` (not installed here).
- `CIC/` — stand-alone CIC submission app (own Spring Boot server, Tauri desktop, Docker PostgreSQL `cic-postgres` on 5450, own users and audit); data comes from an imported file, not the coop databases. Mapping and checks copied from `ph.coop.core.cic`: a fix to one belongs in both. See `CIC/README.md`.
- `db.txt` — local database connection notes (port 3311 plus a password). Treat it as a secret: never copy its contents into code, docs, commits, or this file. Read it only when connection details are needed, and prefer env vars or config that is not committed.


## Planned system (from ECIS.pdf)

A cooperative management platform covering membership, share capital, savings, loans, teller/cash, accounting/GL, treasury, procurement, inventory, POS, fixed assets, CIC (credit information) reporting, documents, workflow, audit, notifications and BI.

**Stack**
- Desktop client: Tauri 2 + React + TypeScript + MUI, TanStack Query, React Hook Form + Zod, Zustand only where client state is needed.
- Backend: Java LTS + Spring Boot, Spring Security, Spring Data JPA/Hibernate, Flyway, MapStruct, Bean Validation, OpenAPI, JUnit + Testcontainers.
- Data and infrastructure: PostgreSQL as the system of record. Keycloak (auth), Redis, Kafka, Camunda (workflow), MinIO (documents), JasperReports. Prometheus, Grafana, Loki and OpenTelemetry for observability. Docker, with GitHub Actions for CI/CD and Trivy/OWASP for scanning.

**Architecture**: a modular monolith that can later split into microservices. The planned module boundaries are: organization, security, membership, share, savings, loan, cash, accounting, treasury, procurement, inventory, sales, fixedasset, document, workflow, cic, notification, audit, reporting. Keep modules decoupled so they can be extracted.

**Planned layout** (`coop-platform/`): `apps/desktop`, `apps/admin-web`, `backend/coop-core`, `infrastructure/{docker,postgres,keycloak,redis,kafka,minio}`, `database/{migrations,seed}`, `documentation`, `scripts`, `.github/workflows`. The dev environment should start with a single `docker compose up -d`. Git flow uses `main`, `develop`, `feature/*`, `release/*` and `hotfix/*`.

## Non-negotiable rules from the guide

These constrain any design or code you write:
- **Single source of truth**: one member master, one GL, one transaction history, one inventory ledger, one loan subledger.
- **Posted financial transactions are immutable.** Fix them with POSTED → REVERSAL → CORRECTED TRANSACTION, never by editing.
- **Double-entry**: every applicable transaction must produce balanced entries (total debits = total credits) before posting.
- **Maker-checker**: CREATE → REVIEW → APPROVE → POST.
- **Segregation of duties**: teller ≠ teller supervisor, loan processor ≠ loan approver, journal creator ≠ journal approver.
- **Audit trail** on every change: user, timestamp, action, entity, previous and new values, reference number, IP and device or session where applicable, approval info, and the reason for any correction or reversal.
- **Permissions** are dotted strings (e.g. `loan.application.approve`, `accounting.period.close`, `cic.submit`) mapped to roles managed in Keycloak.
- Security (authn/z, encryption, logging, backup, privacy) is designed into each module, not added later.

## Build order

The guide defines phases 0–20 and says not to skip ahead of the foundation. In order:
1. Requirements
2. Architecture
3. Project foundation
4. IAM and security
5. Organization
6. Member master
7. Accounting core
8. Share capital
9. Savings
10. Cash/teller
11. Loans
12. CIC integration
13. Procurement
14. Inventory
15. POS
16. Fixed assets
17. Reporting
18. Data warehouse/BI
19. UAT
20. Production, then operations

Accounting core (phase 6) must exist before the money-handling modules that post to it.

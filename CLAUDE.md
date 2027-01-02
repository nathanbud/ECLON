# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**Keep this file short: it is read at the start of every session.** Rules that apply to all work go here; a feature gets one line in the index with a link; everything else (endpoints, tables, migration numbers, tests, screen details) goes in its note in `coop-platform/documentation/state/` (the `*.md` names below). When a feature changes, update its note and `coop-platform/documentation/module-status.md`; touch this file only if a rule or link changes.

## Databases

- **Schema**: the old IACCS tables (~368, mixed-case names, composite keys starting with a branch code), mapped with `@Immutable` entities, `ddl-auto: none`, no Flyway; new tables are `ecis_*`. Read-only clean-name views in schema `app` (`app.member` …) may be used for new reads; writes stay on the old tables. `legacy-database.md`, `postgresql-later.md`
- **PostgreSQL is the default**; the old MySQL copy runs with `SPRING_PROFILES_ACTIVE=mysql`. **Keep SQL portable**: MySQL-only forms only in `ph.coop.core.db.Db` (`PortableSqlTest`); optional filter `(CAST(? AS CHAR) IS NULL OR col = ?)`; every ordered read has `ORDER BY`.
- **`coop_bgempc` is the real database, `coop_bgempc_test` its test copy** (Windows PostgreSQL 5432, login `coop_admin`, password = `bgempc_admin_password:` line in `db.txt`). **Every database change (schema and setup data) goes to both, the test copy first**; trial work only on the test copy (real members' details, keep on this machine). **The Docker `coop` database (5440) is frozen** (2026-12-12): code must still work on its older schema. `databases.md`
- **Migrations: PostgreSQL first**, a new numbered script in `database/postgres/migrations`, applied with `scripts/migrate-postgres.ps1 -Database coop_bgempc_test`, then `coop_bgempc`; never edit an applied one. `SchemaCheck` compares them with `ecis_pg_migration`; a feature the database lacks is refused with `DatabaseChanges.notSetUp(...)`.
- The app runs as limited `coop_app` (INSERT/UPDATE only where granted). One active database per backend, switched by a SUPERADMIN (`data/connections.json`); classes caching database facts implement `OnConnectionSwitch`. Each database is its own cooperative: **nothing about `coop` is assumed elsewhere**, products and accounts come from each one's own setup. `multi-cooperative.md`, `products-and-cash-setup.md`
- **Backend tests read `data/connections.json`**; set `COOP_CONNECTIONS_FILE` to a missing file to run them on `coop`. `teller.require_drawer_open` is off in backend tests.

## Rules for all work

- **The ledger has one writer**: `ph.coop.core.accounting.ledger.Ledger`; never write `transsum`/`transdt`/`gltrans` elsewhere (`LedgerBoundaryTest`). Postings send one `Idempotency-Key` (repeat = 409); posted ledgers are insert-only; closed years and non-open periods refuse postings; money postings need an open business day (`BusinessDayGuard`). `conventions.md`
- **Journals may not change a control account's balance** (`ControlAccountRules`) unless an administrator gives a reason; corrections to posted loans only through Loan Adjustment, to control accounts only through GL/SL Adjustment.
- **Money moves only at the teller window**; the profile's account tabs are read only.
- **A new fixed account, type, fee or limit goes in `Policies`** (`ecis_setting`), never in a constant; no starting values; money changes need a second administrator. `policies.md`
- **Audit**: `AuditLog.write(...)` only (insert-only, sealed chains). Adding asks no reason; changes, switching off and removals do. Controller errors `ApiErrors`, unexpected ones `web.ServerErrors`. A refusal says who, why, whether anything was saved and how to finish (`web.MessageStyleTest`).
- **Wording: screens say member, not client** (old tables and code keep client).
- **Screens**: follow `.claude/skills/new-screen` and **`apps/desktop/DESIGN.md`** (the design system; when they disagree: apple-design skill, then DESIGN.md, then Impeccable, never its `live` mode; change DESIGN.md with `theme.tsx`/`glass.ts`). Font sizes, heights, padding, borders, radii and colours live only in `theme.tsx`/`glass.ts` (`LIGHT.*`, never `#fff` or hard-coded hex). Explanations go behind an ⓘ, never as paragraphs. Shared pieces: `ui/Alert`, `errorFrom`/`friendlyError`, `ConfirmButton`, `AccountPicker`, `BranchSelect`, `DataGrid`, `saveDownload` for every file, `labelOf`, `notifyError`/`meta: { done }`, `LoadingRow`/`BusyArea`, peso icons, `useLeaveGuard`, `ui/AccountCard.tsx` for account tabs. `screen-design.md`, `conventions.md`
- **Navigation**: every screen once in `src/nav/screens.tsx` (+ switch in `App.tsx`); moves through `guarded()`; Esc goes back (a handler using Esc must `preventDefault`); menu entries `role=link`, tiles buttons (e2e). `navigation.md`
- **When a shortcut, screen location or rule changes, update Settings > Documentation** (`DocumentationPage`).
- **Version**: one number in `package.json`, `tauri.conf.json`, `Cargo.toml`, `pom.xml`, changed by `scripts/bump-version.ps1`, tagged `vX.Y.Z`; currently 0.1.0.
- **Private data**: `coop-platform/backend/coop-core/logs/backend.log` (look there first for server errors) and the test copy hold member details: keep them on this machine. Port **8080 is taken**; run the backend on 8090.

## Feature index (notes in `coop-platform/documentation/state/`)

Sign-in, users, access requests, roles: `sign-in.md`, `roles-and-approval.md`, `database-user.md` · Settings tile: `settings-tile.md` · Departments (offices removed): `departments.md`, `offices.md` · Starter setup: `starter-setup.md`
Members: profile, drafts, photo/signature `member-profile.md` · lifecycle `membership-lifecycle-full-crud.md` · SL Controls `sl-controls.md` · KYC `kyc.md` · fingerprints `fingerprints-new-simulated-scanner.md` · import `advanced-mode-importing-a-list-of-members.md`
Accounting: journals, periods, statements `accounting.md` · closing `closing.md` · opening balances `opening-balances.md` · surplus appropriation `net-surplus-appropriation.md` · auditor, budgets `auditor-budgets-reports.md` · chart of accounts `chart-of-accounts-setup.md` · account types `account-types.md` · GL/SL adjustments `glsl-adjustments.md`
Products: share capital (class 31) `share-capital-phase-7-read-only-so-far.md` · savings (class 22) `savings-phase-8-read-only-so-far.md` · loans (class 12) `loans-phase-10-read-only-so-far.md` · loan setup, amortization (`LoanSchedule`, not editable) `loan-setup.md`, `loan-setup-window-and-coa-links.md` · loan adjustments `loan-adjustments.md` · dividends `dividends.md` · canteen and other store credit (class 13) `member-receivables.md`
Front office: teller window `front-office-teller-window.md` · cash, vouchers, teller limits, shortages `cash-and-teller-phase-9.md` · vouchers payable `vouchers-payable.md` · business day `business-day.md` · passbook `passbook-printing.md` · cheques `cheque-receipts-built-grant-pending.md` · printing `printing.md`
Other modules: procurement `procurement-ecis-pdf-phase-12-stage-1-built.md` · inventory (only `StockService.post`) `inventory-ecis-pdf-phase-13-core-built.md` · POS `point-of-sale-ecis-pdf-phase-14-core-built.md` · fixed assets `fixed-assets-ecis-pdf-phase-15-core-built.md` · reports `reporting-ecis-pdf-phase-20-core-built.md` · documents `document-management-ecis-pdf-phase-16-core-built.md` · workflow `workflow-engine-ecis-pdf-phase-17-core-built.md` · audit `audit-and-compliance.md` · CIC (one person, no second approver; mapping unconfirmed) `cic-submission-phase-11.md` · data privacy `data-privacy-ecis-pdf-phase-19-built.md` · backup (`scripts/backup-app-data.ps1`, no restore screen) `databases.md` · desktop installer `desktop-app.md`

### Backend commands (`coop-platform/backend/coop-core`, Java 25)

```
mvn -q -DskipTests package                      # build
mvn test                                        # all tests
mvn test -Dtest=ClassName#methodName            # single test
java -jar target/coop-core-0.1.0-SNAPSHOT.jar   # run
```

Required env vars: `DB_USER`, `DB_PASSWORD`, `DEV_API_USER`, `DEV_API_PASSWORD`. Set `COOP_EDIT_ENABLED=true` to allow profile edits (use `DB_USER=coop_app`). Optional: `DB_HOST`, `DB_PORT`, `DB_NAME`, `SERVER_PORT`. Take the DB password from `db.txt` at runtime and do not write it into any file.

- Whole backend suite: `scripts/test-all.ps1` (`-SkipRealData` skips `realdata` tests). `npm run check` = type-check + lint + Vitest (desktop). See `coop-platform/documentation/testing.md`.

### Desktop commands (`coop-platform/apps/desktop`, Tauri 2 + React + MUI + TanStack Query)

```
npm run dev            # Vite on :5173; proxies /api to the backend on :8090
npm run build          # type-check + production build
npm run e2e            # Playwright browser tests (backend must be running; set E2E_USER / E2E_PASSWORD for the signed-in ones)
npx tauri dev          # run as a desktop window (needs Rust; first build is slow)
npx tauri build        # Windows installers: src-tauri/target/release/bundle/nsis/*-setup.exe and msi/*.msi
```

**Installer and Rust side** (NSIS + MSI, App ID `ph.coop.platform` never changes, `Desktop\Coop_System` files, Content Security Policy: a new outside font, script or frame must be added to it): `desktop-app.md`

The Vite proxy sends `/api` to the backend on :8090. `apps/desktop/.env.local` holds the bootstrap sign-in (`VITE_DEV_API_USER`/`PASSWORD`) that `run-backend.ps1` reads.


## Repo contents

Besides `coop-platform/`, this directory contains:
- `ECIS.pdf` — "Enterprise Cooperative Information System: Software/System Engineer Step-by-Step Implementation Guide" (27 pages). It is the blueprint for the planned system. Extract its text with `pypdf` (Python) rather than the Read tool's PDF mode, which needs `pdftoppm` (not installed here).
- `CIC/` — stand-alone CIC submission app (own Spring Boot server, Tauri desktop, Docker PostgreSQL `cic-postgres` on 5450, own users and audit); data comes from an imported file, not the coop databases. Mapping and checks copied from `ph.coop.core.cic`: a fix to one belongs in both. See `CIC/README.md`.
- `db.txt` — local database connection notes (port 3311 plus a password). Treat it as a secret: never copy its contents into code, docs, commits, or this file. Read it only when connection details are needed, and prefer env vars or config that is not committed.


## Rules from the ECIS guide (`ECIS.pdf`)

The app is a modular monolith: keep modules (membership, loan, accounting, cic, ...) decoupled. These constrain any design or code you write:
- **Single source of truth**: one member master, one GL, one transaction history, one inventory ledger, one loan subledger.
- **Posted financial transactions are immutable.** Fix them with POSTED → REVERSAL → CORRECTED TRANSACTION, never by editing.
- **Double-entry**: every applicable transaction must produce balanced entries (total debits = total credits) before posting.
- **Maker-checker**: CREATE → REVIEW → APPROVE → POST.
- **Segregation of duties**: teller ≠ teller supervisor, loan processor ≠ loan approver, journal creator ≠ journal approver.
- **Audit trail** on every change: user, timestamp, action, entity, previous and new values, reference number, IP and device or session where applicable, approval info, and the reason for any correction or reversal.
- **Permissions** are dotted strings (e.g. `loan.application.approve`, `accounting.period.close`, `cic.submit`).
- Security (authn/z, encryption, logging, backup, privacy) is designed into each module, not added later.

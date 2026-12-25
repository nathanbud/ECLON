# CIC Submission (stand-alone)

A separate app that makes a cooperative's CIC (Credit Information Corporation) submission file. It has its own server, database, users and audit log, and shares nothing with the Coop Platform at run time. The CSDF mapping (`Csdf1`), the record checks (`CicValidator`), the CIC code lists, the OpenPGP encryption (`CicPgp`) and the submission steps were copied from the Coop Platform's CIC module.

**Where the data comes from:** the cooperative exports its borrowers and loans **as at the cut-off date** from its own system into the import template (one Excel workbook with the sheets Borrowers and Loans, or two CSV files). Balances and schedule figures (instalments, next due, past due, days late) come from that file; this app does not compute them.

## Layout

| Folder | What |
|---|---|
| `backend/` | Spring Boot 4.2 server (Java 25), package `ph.coop.cic`, Flyway migrations in `src/main/resources/db/migration` |
| `desktop/` | Tauri 2 + React + MUI desktop app (`npm run dev` on :5175, `npx tauri build` for installers) |
| `docker-compose.yml`, `docker/` | The whole app: PostgreSQL 16 (`cic-postgres`, port 5450 on 127.0.0.1, databases `cic` and `cic_test`), the server (`cic-server`, not published), the screens over HTTPS (`cic-web`, Caddy, port 8443) and a daily backup (`cic-backup`) |
| `samples/` | Fictional sample import (CSV) used by the tests |
| `scripts/` | `run-server.ps1`, `test-server.ps1` |

## Running it (everything in Docker)

1. Copy `.env.example` to `.env` and choose a long `CIC_DB_PASSWORD` **before the first start**: PostgreSQL keeps the one it was first started with (`.env` is git-ignored).
2. `docker compose up -d --build` (the first build downloads a lot), then `docker compose ps`: all four must say *healthy* or *Up*.
3. Open https://localhost:8443. The browser warns until this PC trusts the app's certificate: `docker compose cp web:/data/caddy/pki/authorities/local/root.crt cic-root.crt`, then in an administrator PowerShell `Import-Certificate cic-root.crt -CertStoreLocation Cert:\LocalMachine\Root`. Check that it is your own server's file before trusting it.
4. Make the first administrator with the **setup code** in the server's log: `docker compose logs server`. It works only while there are no users and changes at each start.
5. Settings (administrator): set the provider code and the CIC's public key. Mark the column mapping confirmed only after the CIC has accepted a file.

**Other PCs:** in `.env` set `CIC_HOST` to the server's name or IP address (the only address the app then answers to) and `CIC_BIND=0.0.0.0`, run `docker compose up -d`, allow the port in the firewall for the local network only, and trust the same `cic-root.crt` on each PC. Do not open it to the internet. On Docker Desktop (Windows) the audit log shows Docker's own address for everyone, and the pause after 10 wrong passwords (5 minutes) then applies to the user name from every PC; on a Linux server each PC's address is seen.

**Update:** `docker compose restart backup` (takes a backup now), get the new version, `docker compose up -d --build`. Database changes are applied when the server starts.

**Backups:** at every start and every 24 hours a full dump goes to `backups/`, kept `CIC_BACKUP_DAYS` days (30). `docker compose ps` shows `cic-backup` *unhealthy* when the newest is over 26 hours old. They hold members' data and are **not encrypted**, and they are on the same disk as the database: copy them to a protected place on another machine (an administrator can download them in the app under **Backups**; each download is audited). The Dashboard warns administrators when the newest is late. To put one back (**everything entered since then is lost**):

```
docker compose stop server
docker compose run --rm --no-deps --entrypoint pg_restore backup --clean --if-exists --create --exit-on-error -d postgres /backups/cic-YYYYMMDD-HHMMSS.dump
docker compose up -d
```

`docker compose down` keeps the data; **`docker compose down -v` deletes the database**.

## Development

1. `docker compose up -d db` (only the database), then `powershell -File scripts/run-server.ps1` (builds `backend/target/cic-server.jar` the first time and runs it on http://localhost:8095).
2. `cd desktop && npm install && npm run dev` (browser at http://localhost:5175), or `npx tauri dev` for the desktop window. On this computer the first administrator needs no setup code.

## Steps

The screens say **submission**; the code, tables and audit actions keep the older name, batch (`cic_batch`).

The app's **Documentation** tab gives these steps to its users in the screens' own words; change `DocumentationPage.tsx` when a step, button or rule changes.

The **Dashboard** opens first: a warning for each month that is over without a finished submission as at its last day (from the first month this app has data for; the CIC's deadline is the 10th of the next month, `DUE_DAY` in `months.ts`), the next step to take, what is missing in the settings, and each month's import and submission.

Data imports → New submission (cut-off date) → Generate records (from the newest import of that cut-off; with the loan ledger started, the import is made from the ledger by itself, and again when the ledger changed since, unless one was uploaded for that date; an open loan without a schedule is an error, since it would read as not past due, except a lump sum not yet matured; a ledger-made import that a newer one replaced and no submission uses is deleted, with an audit entry) → Check → Make final (the mapping must be confirmed; records with errors can be left out) → Download for the CIC (`.zip.gpg`) → Generate File (the last step; the file is sent to the CIC outside this app), or start a correction submission. A draft without records can be deleted, with a reason. From Checked on, **Excel (.xlsx)** downloads the submission's data to read and check (Summary, Borrowers, Loans, Findings, and the file's lines a field per cell, named like the file); it is never sent to the CIC. Each step is recorded in the audit log. When a submission reaches Generate File, every loan it carried is kept in the **loan history** (`cic_loan_history`, insert-only: balance, past due, days past due, and whether it went open or closed). The next submission reads it: a paid-off loan the CIC still has open is sent closed even if a month was missed, a loan already sent closed is not sent again, and the check warns about loans the CIC still has open that are missing from the new import (the cooperative adds them to its export, paid off with the date or with the balance). Before the first submission, loans paid off since the cut-off's month began go once, as closed.

**Members** (read only): the borrowers of an import (the newest unless another cut-off is chosen), found by name or member number, or only those with open or past-due loans. A member shows the details the CIC receives (with a note when there is no TIN, SSS, PhilHealth or GSIS number), each loan with its CIC contract number, what the last submission sent about it and its history submission by submission, loans the CIC still has open that the import lacks, and the submissions that carried the member. Nothing is changed there: a wrong detail is corrected in the cooperative's own system and comes back with the next import.

## People

- **Administrator**: users, settings, backups, CIC key, removing an unused import, audit log, and every step of a submission.
- **CIC officer**: imports and every step of a submission.

A new person gets a temporary password and must choose their own at first sign-in. Switching someone off, resetting a password and changing a role each ask for a reason. The last administrator still switched on cannot be switched off or demoted.

## Tests

- Server: `powershell -File scripts/test-server.ps1` (runs against `cic_test`, every test rolls back).
- Desktop: `cd desktop && npm run check`.

## Privacy

Imports and the files made from them hold members' personal data. They stay in this app's database, its backups (`backups/`) and in `Desktop\CIC_System` (the desktop app saves files there; a browser saves to its downloads folder). Do not commit or share them; `*_CSDF_*` and `data/` are git-ignored. The app is reached only over HTTPS and only from this computer unless `CIC_BIND` says otherwise (see Running it).

## Not confirmed yet

The same open points as the Coop Platform's mapping: they are listed under Settings › Column mapping and on every submission's findings.

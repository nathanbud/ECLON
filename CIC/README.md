# CIC Submission (stand-alone)

A separate app that makes a cooperative's CIC (Credit Information Corporation) submission file. It has its own server, database, users and audit log, and shares nothing with the Coop Platform at run time. The CSDF mapping (`Csdf1`), the record checks (`CicValidator`), the CIC code lists, the OpenPGP encryption (`CicPgp`) and the batch steps were copied from the Coop Platform's CIC module.

**Where the data comes from:** the cooperative exports its borrowers and loans **as at the cut-off date** from its own system into the import template (one Excel workbook with the sheets Borrowers and Loans, or two CSV files). Balances and schedule figures (instalments, next due, past due, days late) come from that file; this app does not compute them.

## Layout

| Folder | What |
|---|---|
| `backend/` | Spring Boot 3.5 server (Java 21), package `ph.coop.cic`, Flyway migrations in `src/main/resources/db/migration` |
| `desktop/` | Tauri 2 + React + MUI desktop app (`npm run dev` on :5175, `npx tauri build` for installers) |
| `docker-compose.yml`, `docker/` | PostgreSQL 16 (`cic-postgres`, port 5450 on 127.0.0.1, databases `cic` and `cic_test`), plus the server with `--profile app` |
| `samples/` | Fictional sample import (CSV) used by the tests |
| `scripts/` | `run-server.ps1`, `test-server.ps1` |

## First run

1. Copy `.env.example` to `.env` and choose `CIC_DB_PASSWORD` (`.env` is git-ignored).
2. `docker compose up -d db` (only the database), or `docker compose --profile app up -d` (database and server in Docker).
3. Without Docker for the server: `powershell -File scripts/run-server.ps1` (builds `backend/target/cic-server.jar` the first time and runs it on http://localhost:8095).
4. Desktop: `cd desktop && npm install && npm run dev` (browser at http://localhost:5175), or `npx tauri dev` for the desktop window.
5. On the first sign-in screen, make the first administrator. This works only on the computer the server runs on, and only while there are no users.
6. Settings (administrator): set the provider code and the CIC's public key. Mark the column mapping confirmed only after the CIC has accepted a file.

## Steps

Data imports → New batch (cut-off date) → Generate records (from the newest import of that cut-off) → Check → Make final (the mapping must be confirmed; records with errors can be left out) → Download for the CIC (`.zip.gpg`) → Generate File (the last step; the file is sent to the CIC outside this app), or start a correction batch. From Checked on, **Excel (.xlsx)** downloads the batch's data to read and check (Summary, Borrowers, Loans, Findings, and the file's lines a field per cell, named like the file); it is never sent to the CIC. Each step is recorded in the audit log. When a batch reaches Generate File, every loan it carried is kept in the **loan history** (`cic_loan_history`, insert-only: balance, past due, days past due, and whether it went open or closed). The next batch reads it: a paid-off loan the CIC still has open is sent closed even if a month was missed, a loan already sent closed is not sent again, and the check warns about loans the CIC still has open that are missing from the new import (the cooperative adds them to its export, paid off with the date or with the balance). Before the first submission, loans paid off since the cut-off's month began go once, as closed.

**Members** (read only): the borrowers of an import (the newest unless another cut-off is chosen), found by name or member number, or only those with open or past-due loans. A member shows the details the CIC receives (with a note when there is no TIN, SSS, PhilHealth or GSIS number), each loan with its CIC contract number, what the last batch sent about it and its history batch by batch, loans the CIC still has open that the import lacks, and the batches that carried the member. Nothing is changed there: a wrong detail is corrected in the cooperative's own system and comes back with the next import.

## People

- **Administrator**: users, settings, CIC key, removing an unused import, audit log, and every step of a batch.
- **CIC officer**: imports and every step of a batch.

A new person gets a temporary password and must choose their own at first sign-in. Switching someone off, resetting a password and changing a role each ask for a reason. The last administrator still switched on cannot be switched off or demoted.

## Tests

- Server: `powershell -File scripts/test-server.ps1` (runs against `cic_test`, every test rolls back).
- Desktop: `cd desktop && npm run check`.

## Privacy

Imports and the files made from them hold members' personal data. They stay in this app's database and in `Desktop\CIC_System` (the desktop app saves files there). Do not commit or share them; `*_CSDF_*` and `data/` are git-ignored. The server listens on 127.0.0.1 unless `SERVER_ADDRESS` says otherwise. If other PCs need to reach it, put HTTPS in front first.

## Not confirmed yet

The same open points as the Coop Platform's mapping: they are listed under Settings › Column mapping and on every batch's findings.

-- Where a loan's net proceeds go, chosen on the application before it is approved (Loan Module > an application > Net proceeds go to): the member's
-- vouchers payable, paid out at the window (the old system's only way), or straight into one of the member's active savings accounts, so no cash is handed
-- over. The old loanapp row already names the destination (NPSLC_CODE, NPSLT_CODE, NPREF_NO); the application may now change those three columns.
-- The MySQL copy is V099. Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
GRANT UPDATE (npslc_code, npslt_code, npref_no) ON legacy.loanapp TO coop_app;

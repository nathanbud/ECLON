-- Where a loan's net proceeds go may be changed before approval; see the PostgreSQL copy V062. Run with scripts/migrate.ps1.
GRANT UPDATE (NPSLC_CODE, NPSLT_CODE, NPREF_NO) ON loanapp TO 'coop_app'@'localhost';
GRANT UPDATE (NPSLC_CODE, NPSLT_CODE, NPREF_NO) ON loanapp TO 'coop_app'@'%';

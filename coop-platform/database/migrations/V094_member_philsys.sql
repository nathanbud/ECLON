-- A member's PhilSys Card Number (XXXX-XXXX-XXXX-XXXX); see the PostgreSQL copy V057. Run with scripts/migrate.ps1.
ALTER TABLE client ADD COLUMN PhilSysNum VARCHAR(19) NULL;

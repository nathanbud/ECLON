-- The member's ATM bank and ATM number are no longer kept; see the PostgreSQL copy V055. Drops the columns and what they held.
-- Run with scripts/migrate.ps1.
ALTER TABLE client DROP COLUMN ATMBank, DROP COLUMN ATMNum;

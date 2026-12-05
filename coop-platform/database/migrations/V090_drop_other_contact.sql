-- The member's "other contact" number is no longer kept; see the PostgreSQL copy V053. Drops the column and what it held.
-- Run with scripts/migrate.ps1.
ALTER TABLE client DROP COLUMN OtherContactNum;

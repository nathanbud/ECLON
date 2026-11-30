-- The spouse's email address; see the PostgreSQL copy V061. Run with scripts/migrate.ps1.
ALTER TABLE client ADD COLUMN SpEmailAddress VARCHAR(100) NULL;

-- The spouse's email address (Member info > Spouse, after Mobile). A new column on the old client table; the old system ignores it. Kept in lower case
-- and checked to look like an email address (EditRules.check). Edited through the usual profile approval. The MySQL copy is V098.
-- Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.client ADD COLUMN IF NOT EXISTS spemailaddress varchar(100);

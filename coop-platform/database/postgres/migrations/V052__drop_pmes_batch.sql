-- The PMES batch number is no longer kept for members (the owner's decision, 2026-11-30): the profile no longer shows or edits it and nothing in the
-- application reads it (the PMES date stays, under Member info > Membership). Dropped with what it held (on coop no member of 100,614 had one;
-- coop_bgempc had no members). Cannot be undone except from a backup. The MySQL copy is V089.
-- Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.client DROP COLUMN IF EXISTS pmesbatchnum;

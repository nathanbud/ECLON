-- The member's "other contact" number is no longer kept (the owner's decision, 2026-11-30): the profile no longer shows or edits it and nothing in the
-- application reads it. Dropped with what it held (on coop 1,223 members had one; coop_bgempc had no members). Cannot be undone except from a backup.
-- The MySQL copy is V090.
-- Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.client DROP COLUMN IF EXISTS othercontactnum;

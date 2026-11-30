-- The Community Tax Certificate is no longer kept for members (the owner's decision, 2026-11-30): the profile no longer shows or edits it, and nothing in
-- the application reads it. Its three columns on the old client table are dropped with what they held (on coop 5 members had a CTC number and none a
-- date or place; coop_bgempc had no members). Cannot be undone except from a backup. The MySQL copy is V087.
-- Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.client DROP COLUMN IF EXISTS ctcnumber;
ALTER TABLE legacy.client DROP COLUMN IF EXISTS ctcdateissued;
ALTER TABLE legacy.client DROP COLUMN IF EXISTS ctcplaceissued;

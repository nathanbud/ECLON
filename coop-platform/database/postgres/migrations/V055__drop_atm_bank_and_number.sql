-- The member's ATM bank and ATM number are no longer kept (the owner's decision, 2026-11-30): the profile's Contacts > Bank and training section is gone
-- and nothing in the application reads them. Dropped with what they held (on coop 1 member had an ATM bank and 2 an ATM number; coop_bgempc had no
-- members). Cannot be undone except from a backup. The MySQL copy is V092.
-- Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.client DROP COLUMN IF EXISTS atmbank;
ALTER TABLE legacy.client DROP COLUMN IF EXISTS atmnum;

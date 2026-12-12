-- SMS number and provincial phone are no longer kept for members (the owner's decision, 2026-11-30): the profile no longer shows or edits them and nothing
-- in the application reads them. Dropped with what they held (on coop 32,968 members had an SMS number and 9 a provincial phone; coop_bgempc had no
-- members), together with the users' "Edit SMS number" permission (access.AccessCanEditClientSMSNumber, on for 18 of 64 users on coop), which no
-- longer controls anything. Cannot be undone except from a backup. The MySQL copy is V088.
-- Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.client DROP COLUMN IF EXISTS smsnumber;
ALTER TABLE legacy.client DROP COLUMN IF EXISTS provtelnum;
ALTER TABLE legacy.access DROP COLUMN IF EXISTS accesscaneditclientsmsnumber;

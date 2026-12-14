-- Offices removed at the owner's choice (2026-12-05): departments are the one place a member, user or entry belongs to; offices (the old table restrik)
-- recorded a second "where" that no rule, report or posting read, and a user's offices were a comma list in one column (access.AccessRestrik).
-- Backed up first (each database's office list, members' and users' offices) as CSV into the git-ignored backups/offices-20261205/ folder.
-- Dropping a column also drops its index, its foreign key and the column grants on it.

ALTER TABLE legacy.client DROP CONSTRAINT IF EXISTS fk_client_fk_client_restrikid;
ALTER TABLE legacy.client DROP COLUMN IF EXISTS restrikid;
ALTER TABLE legacy.client_temp DROP COLUMN IF EXISTS restrikid;
ALTER TABLE legacy.access DROP COLUMN IF EXISTS accessrestrik;
DROP TABLE IF EXISTS legacy.restrik;

DELETE FROM legacy.ecis_setting WHERE setting_key IN ('membership.default_office', 'organization.offices_shown');

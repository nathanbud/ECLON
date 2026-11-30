-- The member's social media account is no longer kept; see the PostgreSQL copy V054. Drops the column and what it held.
-- Run with scripts/migrate.ps1.
ALTER TABLE client DROP COLUMN SocialMediaAcct;

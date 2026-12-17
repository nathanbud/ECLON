-- Access requests for a role (kind ROLE, AccessRequestController): a refusal by a role check names the roles that allow it, and the person asks for
-- one of them. roles keeps those role names, comma separated; the administrator who approves chooses which one to give. Empty for the other kinds.
-- Applied with scripts/migrate-postgres.ps1 (coop_bgempc_test first, then coop_bgempc).
ALTER TABLE legacy.ecis_access_request ADD COLUMN roles varchar(300);

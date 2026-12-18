-- Sign-in screen (BrandingController): the cooperative's address and TIN, shown under its name.
-- Applied with scripts/migrate-postgres.ps1 (coop_bgempc_test first, then coop_bgempc).
ALTER TABLE legacy.ecis_branding ADD COLUMN address varchar(200);
ALTER TABLE legacy.ecis_branding ADD COLUMN tin varchar(20);

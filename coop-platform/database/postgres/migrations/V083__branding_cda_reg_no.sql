-- Sign-in screen (BrandingController): the cooperative's CDA Registration No., shown under its address and TIN.
-- Applied with scripts/migrate-postgres.ps1 (coop_bgempc_test first, then coop_bgempc).
ALTER TABLE legacy.ecis_branding ADD COLUMN cda_reg_no varchar(40);

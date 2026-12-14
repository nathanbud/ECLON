-- The member's own business, apart from their employment; see the PostgreSQL copy V058. Run with scripts/migrate.ps1.
ALTER TABLE client
    ADD COLUMN BizName VARCHAR(60) NULL,
    ADD COLUMN BizNature VARCHAR(200) NULL,
    ADD COLUMN BizAddStreet VARCHAR(62) NULL,
    ADD COLUMN BizAddBarangay VARCHAR(60) NULL,
    ADD COLUMN BizAddCity VARCHAR(60) NULL,
    ADD COLUMN BizAddProvince VARCHAR(60) NULL,
    ADD COLUMN BizAddZipCode VARCHAR(4) NULL,
    ADD COLUMN BizTelNum VARCHAR(40) NULL;

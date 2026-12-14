-- More member fields taken off the profile; see the PostgreSQL copy V060. The employer group (EmpCode) is kept. Run with scripts/migrate.ps1.
ALTER TABLE client DROP FOREIGN KEY fk_client_fk_buslevel;
ALTER TABLE client
    DROP COLUMN Profession,
    DROP COLUMN BusNature,
    DROP COLUMN BusLevel,
    DROP COLUMN BusNumEmployees,
    DROP COLUMN SpEducAttained;

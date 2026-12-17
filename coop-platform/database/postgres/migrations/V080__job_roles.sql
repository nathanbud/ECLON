-- Job roles (JobRoleController): a job such as Teller or Loan officer, defined once by an administrator in Settings > Roles, as the person
-- settings it switches on (switches: access column names, comma separated) and the transaction rights it gives (rights: code:column, such
-- as 10:CAN_NEW, comma separated). Ticking a job role in a person's Roles tab sets those, saved with the window's Save; nothing else reads
-- this table, so the server's checks are unchanged.
-- Applied with scripts/migrate-postgres.ps1 (coop_bgempc_test first, then coop_bgempc).
CREATE TABLE legacy.ecis_job_role (
    code varchar(40) PRIMARY KEY,
    name varchar(80) NOT NULL,
    note varchar(300),
    switches varchar(2000),
    rights varchar(4000),
    changed_by varchar(50) NOT NULL,
    changed_at timestamp NOT NULL
);
GRANT SELECT, INSERT, UPDATE, DELETE ON legacy.ecis_job_role TO coop_app;

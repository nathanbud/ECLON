-- Job roles, step 2 (JobRoleController): who holds each role, so a change to a role reaches its holders' settings and transaction rights,
-- and the roles that must not be held by the same person (conflicts: codes, comma separated, checked both ways; holding both needs a reason).
-- Applied with scripts/migrate-postgres.ps1 (coop_bgempc_test first, then coop_bgempc).
CREATE TABLE legacy.ecis_job_role_holder (
    username varchar(50) NOT NULL,
    code varchar(40) NOT NULL REFERENCES legacy.ecis_job_role (code) ON DELETE CASCADE,
    given_by varchar(50) NOT NULL,
    given_at timestamp NOT NULL,
    PRIMARY KEY (username, code)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON legacy.ecis_job_role_holder TO coop_app;

ALTER TABLE legacy.ecis_job_role ADD COLUMN conflicts varchar(400);
-- loan processor is not loan approver (ECIS segregation of duties), for the usual roles already added
UPDATE legacy.ecis_job_role SET conflicts = 'LOAN_APPROVER' WHERE code = 'LOAN_OFFICER' AND conflicts IS NULL
    AND EXISTS (SELECT 1 FROM legacy.ecis_job_role WHERE code = 'LOAN_APPROVER');

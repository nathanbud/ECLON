-- PostgreSQL V065: a supervisor override can be sent to one supervisor by name (asked_of, an AccessID) and records where it was allowed
-- (decided_where: OWN_SCREEN or AT_TELLER). Run with scripts/migrate.ps1.
ALTER TABLE ecis_fo_override ADD COLUMN asked_of INT NULL, ADD COLUMN decided_where VARCHAR(20) NULL;
CREATE INDEX ix_ecis_fo_override_asked_of ON ecis_fo_override (asked_of, status);
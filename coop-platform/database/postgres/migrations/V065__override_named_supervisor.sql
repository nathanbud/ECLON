-- Supervisor overrides sent to one supervisor by name, and where a request was allowed (OverrideController). asked_of is the AccessID of the
-- supervisor the teller named (NULL: any supervisor who may allow the amount); the request pops up on that supervisor's screen and only they may
-- decide it. decided_where is OWN_SCREEN (allowed on the supervisor's own screen) or AT_TELLER (the supervisor signed at the teller's window).
-- New statuses, in the same column: CANCELLED (asked again, the earlier request stops waiting) and LAPSED (not used by End Day).
-- Teller limits themselves live in ecis_setting (keys teller.*), so no table here. The MySQL copy is V102.
-- Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.ecis_fo_override ADD COLUMN IF NOT EXISTS asked_of integer;
ALTER TABLE legacy.ecis_fo_override ADD COLUMN IF NOT EXISTS decided_where varchar(20);
CREATE INDEX IF NOT EXISTS ix_ecis_fo_override_asked_of ON legacy.ecis_fo_override (asked_of, status);
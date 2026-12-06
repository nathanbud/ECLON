-- General journal numbers (2026-12-06, owner's request): a journal made in Back Office gets its control number from the system when it is saved
-- (reference = GJ-<year>-<id>, like the memos' MEMO-<year>-<id>); the number typed on the form is the source document's (a JV form, invoice or OR) and is
-- optional, kept here. Existing journals keep their reference as their control number (system-made ones such as depreciation are looked up by it).
-- No MySQL copy (MySQL is a backup for testing only). Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.ecis_journal ADD COLUMN source_ref varchar(40);

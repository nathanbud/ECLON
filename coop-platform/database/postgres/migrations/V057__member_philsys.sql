-- A member's PhilSys ID (the national ID, Contacts > Government IDs > Add another ID > PhilSys): the 16-digit PhilSys Card Number printed on the PhilID,
-- kept as XXXX-XXXX-XXXX-XXXX (EditRules.philsys). Not the 12-digit PhilSys Number (PSN), which the law keeps confidential. A new column on the old client
-- table; the old system ignores it. Edited through the usual profile approval. The MySQL copy is V094.
-- Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.client ADD COLUMN IF NOT EXISTS philsysnum varchar(19);

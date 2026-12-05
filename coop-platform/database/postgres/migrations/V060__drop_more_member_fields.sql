-- More member fields taken off the profile, dropped at the owner's request (2026-11-30) with what they held: profession (29,795 members on coop),
-- employer type (busnature, about 5,400), level (buslevel, 11; its link to the buslevel list goes with it, the list stays for the spouse's level),
-- employees (1) and the spouse's education (1). coop_bgempc had no members. The employer group (empcode) is kept: the Aging of Receivables report groups
-- by it. Cannot be undone except from a backup. The MySQL copy is V097. Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.client
    DROP COLUMN IF EXISTS profession,
    DROP COLUMN IF EXISTS busnature,
    DROP COLUMN IF EXISTS buslevel,
    DROP COLUMN IF EXISTS busnumemployees,
    DROP COLUMN IF EXISTS speducattained;

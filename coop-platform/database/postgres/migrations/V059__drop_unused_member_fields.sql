-- Member fields taken off the profile on 2026-11-30 that nobody ever filled in (on coop not one of 100,614 members had a value; coop_bgempc had no
-- members): meal allowance, occupation, business profession, other source of income, employee no., and the spouse's degree / course. Nothing in the
-- application reads them. Fields taken off that do hold values (profession, employer type, level, employee code, employees, spouse education) are kept.
-- Cannot be undone except from a backup. The MySQL copy is V096. Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.client
    DROP COLUMN IF EXISTS mealallowance,
    DROP COLUMN IF EXISTS busoccupation,
    DROP COLUMN IF EXISTS busprofession,
    DROP COLUMN IF EXISTS busothersourceofincome,
    DROP COLUMN IF EXISTS empno,
    DROP COLUMN IF EXISTS spdegreecourse;

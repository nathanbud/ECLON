-- Member fields nobody filled in, taken off the profile; see the PostgreSQL copy V059. Run with scripts/migrate.ps1.
ALTER TABLE client
    DROP COLUMN MealAllowance,
    DROP COLUMN BusOccupation,
    DROP COLUMN BusProfession,
    DROP COLUMN BusOtherSourceOfIncome,
    DROP COLUMN EMPNO,
    DROP COLUMN SpDegreeCourse;

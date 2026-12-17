-- Working alone, step by step (SingleHandGrants): instead of one exception for every loan and voucher step, an administrator lifts the
-- different-people rule for the steps chosen. steps: the step codes, comma separated (LOAN_VERIFY, LOAN_APPROVE, RELEASE_APPROVE, RELEASE_POST,
-- VOUCHER_APPROVE, VOUCHER_POST). NULL keeps an older grant's meaning: every step.
-- Applied with scripts/migrate-postgres.ps1 (coop_bgempc_test first, then coop_bgempc).
ALTER TABLE legacy.ecis_single_hand ADD COLUMN steps varchar(200);

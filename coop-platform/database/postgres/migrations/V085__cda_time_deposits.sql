-- CDA chart of accounts (V084): the circular prints Time Deposits as "2112", one digit short, and the list read it into the title of 21110. It is 21120, as in
-- MC 2016-06 and in the circular's order (after 21110 Saving Deposits, before 21130 Other Deposit Liabilities).
-- Applied with scripts/migrate-postgres.ps1 (coop_bgempc_test first, then coop_bgempc).
UPDATE legacy.ecis_cda_account SET title = 'Saving Deposits' WHERE code = '21110';
INSERT INTO legacy.ecis_cda_account (code, title, parent_code, heading, seq)
SELECT '21120', 'Time Deposits', '21100', false, seq FROM legacy.ecis_cda_account WHERE code = '21110'
  AND NOT EXISTS (SELECT 1 FROM legacy.ecis_cda_account WHERE code = '21120');

-- Statistics on which class, type and kind of posting go together in the member ledger. Without them the planner multiplies each column's share as if
-- they were unrelated (type 1 is common in every class), so for one account type it expected 1.6 million rows instead of 79 thousand and read the whole
-- 51-million-row table rather than using ix_sldtl_type_account (V063): 20 seconds instead of half a second for Reports > Front office > Vouchers payable not
-- yet collected and End Day's check. ANALYZE gathers them now; autovacuum keeps them current. The MySQL copy is V101 (nothing to do there).
-- Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
CREATE STATISTICS IF NOT EXISTS legacy.st_sldtl_class_type (mcv) ON slc_code, slt_code, sle_code FROM legacy.sldtl;
ANALYZE legacy.sldtl;

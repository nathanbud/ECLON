-- An index on the member ledger by class and type (sldtl had them only by class, or by member first). Reading one account type across all members (every
-- member's vouchers payable, for Reports > Front office > Vouchers payable not yet collected and End Day's check of long waits) otherwise walks every row
-- of its class: on the first cooperative class 29 also holds the member funds, about 47 million rows. Building it on a ledger that size takes minutes and
-- holds up writes to sldtl meanwhile, so apply this outside working hours; on a new cooperative's ledger it is instant. IF NOT EXISTS: where it was built by
-- hand ahead of time, this only records it. The MySQL copy is V100. Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
CREATE INDEX IF NOT EXISTS ix_sldtl_type_account ON legacy.sldtl (slc_code, slt_code, sle_code, sl_brcode, sl_clientid, ref_no, tr_date);

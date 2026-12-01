-- The member ledger by class and type; see the PostgreSQL copy V063. Takes minutes on a large ledger. Run with scripts/migrate.ps1.
CREATE INDEX ix_sldtl_type_account ON sldtl (SLC_CODE, SLT_CODE, SLE_CODE, SL_BRCODE, SL_CLIENTID, REF_NO, TR_DATE);

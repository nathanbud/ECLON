-- CIC submission, as in the stand-alone CIC app (its V4, V5): the steps after the file (record the CIC's reply, reconcile) and the CIC's reference are removed.
-- The app makes the file; it is sent to the CIC outside the app. SUBMITTED (shown as Generate File) is the last step; a batch past it goes back to it.
-- Applied with scripts/migrate-postgres.ps1 (coop_bgempc_test first, then coop_bgempc).
SET search_path = legacy;
UPDATE ecis_cic_batch SET status = 'SUBMITTED' WHERE status IN ('RESULT', 'RECONCILED');
DROP TABLE IF EXISTS ecis_cic_response;
ALTER TABLE ecis_cic_batch DROP COLUMN IF EXISTS submission_reference;

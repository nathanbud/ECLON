-- The steps after the file was sent (record the CIC's reply, reconcile) are removed: this app makes the file, it does not hear back from the CIC.
-- A batch that reached them is back at the last step that is kept, SUBMITTED (Generate File); the replies recorded go with the table.
UPDATE cic_batch SET status = 'SUBMITTED' WHERE status IN ('RESULT', 'RECONCILED');
DROP TABLE cic_response;

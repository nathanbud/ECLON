-- The CIC's reference or receipt is no longer recorded: the file is sent to the CIC outside this app, and Generate File only marks it done.
ALTER TABLE cic_batch DROP COLUMN submission_reference;

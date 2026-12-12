-- The Community Tax Certificate is no longer kept for members; see the PostgreSQL copy V050. Drops the three columns and what they held. Run with scripts/migrate.ps1.
ALTER TABLE client DROP COLUMN CTCNumber, DROP COLUMN CTCDateIssued, DROP COLUMN CTCPlaceIssued;

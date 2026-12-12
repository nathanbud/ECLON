-- SMS number, provincial phone and the "Edit SMS number" permission are no longer kept; see the PostgreSQL copy V051. Drops the columns and what they held.
-- Run with scripts/migrate.ps1.
ALTER TABLE client DROP COLUMN SMSNumber, DROP COLUMN ProvTelNum;
ALTER TABLE access DROP COLUMN AccessCanEditClientSMSNumber;

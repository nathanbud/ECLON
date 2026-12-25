-- The CIC's outstanding balance and overdue amount include the interest and fees charged and not paid. Principal keeps its own columns.
ALTER TABLE cic_import_loan ADD COLUMN unpaid_charges numeric(16,2) CHECK (unpaid_charges >= 0);
ALTER TABLE cic_loan_history ADD COLUMN unpaid_charges numeric(16,2);

-- A fee or penalty charged on a loan (+), or its reversal (-). A payment's interest column holds what was paid of interest and fees together.
ALTER TABLE cic_loan_entry ADD COLUMN fee numeric(16,2) NOT NULL DEFAULT 0;
ALTER TABLE cic_loan_entry DROP CONSTRAINT cic_loan_entry_kind_check;
ALTER TABLE cic_loan_entry ADD CONSTRAINT cic_loan_entry_kind_check CHECK (kind IN ('RELEASE', 'OPENING', 'PAYMENT', 'FEE', 'REVERSAL'));

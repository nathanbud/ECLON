-- What the CIC was told about each loan, batch by batch: written when a batch is recorded as submitted, from the loans it carried (records left out are not).
-- The latest row of a contract is what the CIC holds now; the next batch closes loans the CIC still has open and does not send a closure twice.
-- Insert-only, like the audit log: a wrong row is never changed; a correction batch adds its own rows.
CREATE TABLE cic_loan_history (
    batch_id            bigint        NOT NULL REFERENCES cic_batch (id),
    contract_no         varchar(16)   NOT NULL,
    cut_off_date        date          NOT NULL,
    branch              integer       NOT NULL,
    member_no           integer       NOT NULL,
    loan_type           integer       NOT NULL,
    loan_type_name      varchar(80),
    reference_no        bigint        NOT NULL,
    amount              numeric(16,2) NOT NULL,
    balance             numeric(16,2) NOT NULL,
    past_due_principal  numeric(16,2),
    days_past_due       integer,
    status              integer,                 -- 13 written off, 14 in litigation, as imported
    paid_off_on         date,
    standing            varchar(6)    NOT NULL CHECK (standing IN ('OPEN', 'CLOSED')),
    recorded_at         timestamp     NOT NULL,
    PRIMARY KEY (batch_id, contract_no)
);
CREATE INDEX ix_cic_loan_history_contract ON cic_loan_history (contract_no, cut_off_date DESC, batch_id DESC);
CREATE INDEX ix_cic_loan_history_member ON cic_loan_history (branch, member_no);
CREATE TRIGGER cic_loan_history_insert_only BEFORE UPDATE OR DELETE ON cic_loan_history FOR EACH ROW EXECUTE FUNCTION cic_deny_change();

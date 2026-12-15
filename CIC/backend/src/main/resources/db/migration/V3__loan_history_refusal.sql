-- The loan history's own refusal: V2 used the audit log's, whose message names the audit log.
CREATE FUNCTION cic_deny_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'The loan history is insert-only: % is not allowed on %', TG_OP, TG_TABLE_NAME;
END $$;
DROP TRIGGER cic_loan_history_insert_only ON cic_loan_history;
CREATE TRIGGER cic_loan_history_insert_only BEFORE UPDATE OR DELETE ON cic_loan_history FOR EACH ROW EXECUTE FUNCTION cic_deny_history_change();

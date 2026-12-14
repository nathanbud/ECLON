-- Cash shortages and overages put right in the books; see the PostgreSQL copy V049. Insert only for the app. Run with scripts/migrate.ps1.
CREATE TABLE ecis_cash_difference (
    id               BIGINT        NOT NULL AUTO_INCREMENT PRIMARY KEY,
    drawer_close_id  BIGINT        NOT NULL,
    branch_code      INT           NOT NULL,
    tr_date          DATE          NOT NULL,
    event            INT           NOT NULL,
    number           INT           NOT NULL,
    amount           DECIMAL(18,2) NOT NULL,
    account_code     VARCHAR(20)   NOT NULL,
    note             VARCHAR(250),
    posted_by        VARCHAR(60)   NOT NULL,
    posted_at        DATETIME(3)   NOT NULL,
    tr_year          INT           NOT NULL,
    tr_module        INT           NOT NULL,
    tr_code          INT           NOT NULL,
    tr_ctlno         BIGINT        NOT NULL,
    doc_no           VARCHAR(20),
    UNIQUE KEY ux_cash_difference_close (drawer_close_id),
    KEY ix_cash_difference_day (branch_code, tr_date)
) ENGINE=InnoDB;
GRANT SELECT, INSERT ON ecis_cash_difference TO 'coop_app'@'localhost';
GRANT SELECT, INSERT ON ecis_cash_difference TO 'coop_app'@'%';

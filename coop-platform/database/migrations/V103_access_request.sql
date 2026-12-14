-- Access requests; see the PostgreSQL copy V066. Insert, and decide, for the app. Run with scripts/migrate.ps1.
CREATE TABLE ecis_access_request (
    id             BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
    branch_code    INT          NOT NULL,
    username       VARCHAR(60)  NOT NULL,
    kind           VARCHAR(20)  NOT NULL,
    tr_code        INT,
    reason         VARCHAR(500) NOT NULL,
    status         VARCHAR(12)  NOT NULL,
    requested_at   DATETIME(3)  NOT NULL,
    decided_by     VARCHAR(60),
    decided_at     DATETIME(3),
    decision_note  VARCHAR(500),
    applied        VARCHAR(300),
    KEY ix_access_request_status (status, requested_at),
    KEY ix_access_request_user (username, status)
) ENGINE=InnoDB;
GRANT SELECT, INSERT ON ecis_access_request TO 'coop_app'@'localhost';
GRANT SELECT, INSERT ON ecis_access_request TO 'coop_app'@'%';
GRANT UPDATE (status, decided_by, decided_at, decision_note, applied) ON ecis_access_request TO 'coop_app'@'localhost';
GRANT UPDATE (status, decided_by, decided_at, decision_note, applied) ON ecis_access_request TO 'coop_app'@'%';

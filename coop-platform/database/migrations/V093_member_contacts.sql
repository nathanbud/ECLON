-- A member's additional contacts; see the PostgreSQL copy V056. Insert, and mark removed, for the app. Run with scripts/migrate.ps1.
CREATE TABLE ecis_member_contact (
    id                  BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
    branch_code         INT          NOT NULL,
    client_id           BIGINT       NOT NULL,
    kind                VARCHAR(10)  NOT NULL,
    value               VARCHAR(100) NOT NULL,
    label               VARCHAR(40),
    added_by            VARCHAR(60)  NOT NULL,
    added_at            DATETIME(3)  NOT NULL,
    request_id          BIGINT,
    removed_by          VARCHAR(60),
    removed_at          DATETIME(3),
    removal_request_id  BIGINT,
    KEY ix_member_contact_member (branch_code, client_id)
) ENGINE=InnoDB;
GRANT SELECT, INSERT ON ecis_member_contact TO 'coop_app'@'localhost';
GRANT SELECT, INSERT ON ecis_member_contact TO 'coop_app'@'%';
GRANT UPDATE (removed_by, removed_at, removal_request_id) ON ecis_member_contact TO 'coop_app'@'localhost';
GRANT UPDATE (removed_by, removed_at, removal_request_id) ON ecis_member_contact TO 'coop_app'@'%';

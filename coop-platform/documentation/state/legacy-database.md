# Legacy database

Moved here from CLAUDE.md on 2026-12-02, word for word; CLAUDE.md keeps a short summary that links here.

- **Database**: the app is built on top of an existing legacy **MySQL 5.6.22** database (`localhost:3311`, schema `iaccsbsucmpc01`, ~368 tables, 100M+ rows), not the PostgreSQL the guide specifies. MySQL is the default; the same code also runs on PostgreSQL (see the PostgreSQL bullet below). A copy, `iaccs_sim`, exists on the same server. **`iaccsbsucmpc01` itself is a backup kept for testing, not the real live database** (the owner said so), so write features are built and tried directly against it; keep writes insert-only and audited anyway, since the real system will follow the same code.

- **Legacy tables are treated as read-only** and mapped with `@Immutable` JPA entities. Table and column names are mixed-case (`ClientIDBrCode`, `COADesc`), and most tables use composite keys starting with a branch code. Hibernate is set to `ddl-auto: none` and the standard naming strategy so names are kept as declared.

- **Flyway is not used yet**: its current MySQL support does not cover 5.6. Connector/J is pinned to 8.0.33 for the same reason.

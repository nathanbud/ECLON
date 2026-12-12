-- Time deposit terms and rates (Settings > Products > Savings and deposit products, a time deposit type, 2026-12-06): the terms a type offers (days), each
-- with its standard rate and the lowest and highest rate a cashier may give without a supervisor. When a type has terms here, placement and renewal offer
-- only those; a type with none still offers what its past certificates used. A term is switched off, never deleted, so what was offered stays on record.
-- Applied with scripts/migrate-postgres.ps1, or from the application.
CREATE TABLE legacy.ecis_td_term (
    branch_code   integer      NOT NULL,
    type_code     integer      NOT NULL,
    term_days     integer      NOT NULL CHECK (term_days BETWEEN 1 AND 3660),
    rate_standard numeric(9,5) NOT NULL CHECK (rate_standard > 0),
    rate_min      numeric(9,5) NOT NULL CHECK (rate_min > 0),
    rate_max      numeric(9,5) NOT NULL,
    disabled      boolean      NOT NULL DEFAULT false,
    updated_by    varchar(60)  NOT NULL,
    updated_at    timestamp    NOT NULL,
    PRIMARY KEY (branch_code, type_code, term_days),
    CHECK (rate_min <= rate_standard AND rate_standard <= rate_max)
);

GRANT SELECT, INSERT ON legacy.ecis_td_term TO coop_app;
GRANT UPDATE (rate_standard, rate_min, rate_max, disabled, updated_by, updated_at) ON legacy.ecis_td_term TO coop_app;

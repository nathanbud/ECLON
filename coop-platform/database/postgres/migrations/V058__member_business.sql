-- The member's own business, apart from their employment (Member info > Business / Employment, the Employment | Business toggle). The old client table
-- has one set of Bus* columns, which the cooperatives filled with the employer (on coop 5,731 of the 5,786 names come with a job title, date hired or
-- employee number, and "nature of business" holds GOVERNMENT or PRIVATE), so those stay the employment; these new columns hold a business the member runs:
-- its name, nature, address and phone. In business since, employees, business profession and other source of income keep their old columns. The old
-- system ignores these. Edited through the usual profile approval. The MySQL copy is V095.
-- Applied with scripts/migrate-postgres.ps1, or from the application (Apply them now).
ALTER TABLE legacy.client
    ADD COLUMN IF NOT EXISTS bizname        varchar(60),
    ADD COLUMN IF NOT EXISTS biznature      varchar(200),
    ADD COLUMN IF NOT EXISTS bizaddstreet   varchar(62),
    ADD COLUMN IF NOT EXISTS bizaddbarangay varchar(60),
    ADD COLUMN IF NOT EXISTS bizaddcity     varchar(60),
    ADD COLUMN IF NOT EXISTS bizaddprovince varchar(60),
    ADD COLUMN IF NOT EXISTS bizaddzipcode  varchar(4),
    ADD COLUMN IF NOT EXISTS biztelnum      varchar(40);

# Offices: removed (2026-12-05)

The cooperative's offices were the old table `restrik` (`RestrikID`, `RestrikDesc`), pointed to by `client.RestrikID`, `client_temp.RestrikID` (foreign key
`fk_client_fk_client_restrikid`) and a user's office list `access.AccessRestrik` (zero-padded codes in one text column, such as `003,002,004,001`).

They recorded where a member is served, but no rule, report or posting read them: the books, a teller's postings and the statements are kept by department
([departments.md](departments.md)), and a department has a kind (main office, branch, satellite, consolidation), so it covers places too. A member could also
be given an office and a department that disagreed. At the owner's choice they were taken out of the application and the database:

- **Application**: the Offices screen (`OfficesPage`, `api/offices.ts`, `ui/offices.ts`), its Settings card, the switch *Show offices to administrators and
  staff* (`OfficeVisibility`, `/api/me` `officesShown`), the server's `OfficeController`/`OfficeRules`, the Office field of the member profile (lookup
  `restrik`), the Offices setting of Settings > Users, and the default office of Member defaults are gone. Registration writes no office.
- **Database**: PostgreSQL `V067__drop_offices.sql` drops the foreign key, `client.restrikid`, `client_temp.restrikid`, `access.accessrestrik`, the `restrik`
  table, and the settings `membership.default_office` and `organization.offices_shown`. Applied to coop_bgempc_test, coop_bgempc and coop.
- **Backup**: before the drop, each database's office list, members' and users' offices and the two settings were saved as CSV in the git-ignored
  `backups/offices-20261205/` (coop had 5 offices: 1 MAIN OFFICE, 2 BAUKO SATELLITE, 3 BAGUIO SATELLITE, 4 BUGUIAS SATELLITE, 5 BRENTWOOD).
- **Old MySQL copy**: unchanged (a test backup only); the application no longer reads or writes its office columns, and `client.RestrikID` there defaults to 1.

A site that needs its own figures is added as a department (Settings > Organization > Departments).

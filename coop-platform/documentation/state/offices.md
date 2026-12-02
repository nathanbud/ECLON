# Offices (Settings > Organization > Offices)

The cooperative's offices are the old table `restrik` (`RestrikID` smallint, `RestrikDesc` up to 200 characters). On `coop` they are 1 MAIN OFFICE, 2 BAUKO SATELLITE, 3 BAGUIO SATELLITE, 4 BUGUIAS SATELLITE, 5 BRENTWOOD. They are not part of Starter setup because each cooperative has its own.

What points to an office:

- `client.RestrikID` and `client_temp.RestrikID` (a member's office; foreign key `fk_client_fk_client_restrikid` on PostgreSQL). The column defaults to 1.
- `access.AccessRestrik`, a user's office list as zero-padded codes (`003,002,004,001`), edited in Settings > Users ("Offices").

## Who sees offices

Offices are where members are served; they are not separate books (those are departments, and a future branch is a department of kind Branch under a consolidation unit). A super administrator always sees offices and alone decides whether administrators and staff do: the switch **Show offices to administrators and staff** at the top of the Offices screen (`OfficeVisibility`, setting `organization.offices_shown` in `ecis_setting`, off by default; `GET /api/admin/offices/visibility` for administrators, `PUT` for super administrators only, with a reason, audited `office.visibility`). `/api/me` carries it as `officesShown`, and `apps/desktop/src/ui/offices.ts` decides from it. While it is off, administrators and staff do not see the Offices card of Settings or the screen in the menus and search (`who: 'offices'`), the Office field of the member profile's Groups section and of a new member, or the Offices setting of Settings > Users; Departments shows the count of offices with a button to the screen only to those who see offices. It only decides what the screens show: a new member is still given office 1, and the server's own rules for offices are unchanged. A change reaches the others when they next sign in or reload the window.

## The screen

`OfficesPage` (view `offices`, administrators; Settings > Organization and the search), `api/offices.ts`, server `ph.coop.core.organization.OfficeController` with the pure rules in `OfficeRules`:

- `GET /api/admin/offices`: the offices with how many members and users belong to each, whether the database allows changes (`editable`: INSERT on `restrik` and UPDATE of `RestrikDesc`), the next free number and the name length.
- `POST /api/admin/offices` `{id, name, reason}`: add. Number 1 to 32767, not in use; name required, unique ignoring case.
- `PUT /api/admin/offices/{id}` `{name, reason}`: rename. The number never changes.
- `DELETE /api/admin/offices/{id}` `{reason}`: only while no member (either table) and no user's list points to it, and never office 1 (the default for a new member).

Each change needs a reason (3 characters or more) and is audited as `office.add`, `office.rename` or `office.delete` (before and after names). After a change the server forgets its cached lookup lists (`LookupController.forget`) and the screen refreshes `['lookups']`, so the profile's Office list shows the change at once.

A database with no offices shows a warning, and the first Add starts as 1, MAIN OFFICE.

## Registration

`MemberLifecycleController.openMember` now sets the office itself: the one the registration names, else office 1 (`DEFAULT_OFFICE`, as the old system does). If that office is missing it refuses with `LifecycleRules.missingOffice` (who, why, nothing saved, add office N in Settings > Organization > Offices or reject and register again). Before this, a database without office 1 (`coop_bgempc`) failed with a general "refers to something that no longer exists" server error (E-261121-33HQ). A registration that names an office is already checked against the list when it is sent; the approval check covers an office removed in between.

## Database

PostgreSQL `V035__offices.sql` (applied to `coop` 2026-11-21; **not yet on `coop_bgempc`**: a super administrator can apply it from the app with Apply them now on the database-changes notice in Settings or Database connection, giving the `coop_admin` login once, or with the script once its password is in `db.txt`), MySQL `V072_offices.sql` (written, not applied): `GRANT INSERT, DELETE` on `restrik` and `UPDATE (RestrikDesc)`.

## Tests

`OfficeRulesTest`, `OfficeControllerTest` (database, rolled back: list counts, add/rename/delete audited, refusals, a registration whose office was deleted before approval), `OfficesPage.test.tsx`. `MessageStyleTest` now counts `organization` among the areas whose messages are all rewritten.

## Not built

Choosing the office on the New Member screen (it can be set on the profile's Groups section through the usual approval); moving members or users from one office to another in bulk.

## As summarised in CLAUDE.md until 2026-12-02

- **Offices** (where members are served; the books are kept by department, which is what a branch will be: add it as a Branch department under a consolidation unit). **Seen by a super administrator always, by administrators and staff only when a super administrator switches it on** (`OfficeVisibility`, setting `organization.offices_shown` in `ecis_setting`, off by default, `GET/PUT /api/admin/offices/visibility`, PUT super administrators only, reason, audited `office.visibility`; `/api/me` `officesShown`; screens `ui/offices.ts` `officesVisible`, switch on the Offices screen; hidden means the Settings card and search, the Offices screen (`who: 'offices'` in `nav/screens.tsx`), the Office field on the profile's Groups and new member, and the Offices setting in Settings > Users; a new member still gets office 1; tested by `OfficeVisibilityTest`, `ui/offices.test.ts`, `OfficesPage.test.tsx`, `profile/Dosri.test.tsx`). (Settings > Organization > Offices, `OfficeController`, `/api/admin/offices`, rules `OfficeRules`, `OfficesPage`, view `offices`, administrators): the old `restrik` table (members' `client.RestrikID`, users' `access.AccessRestrik` lists like `003,002,001`); add, rename, and delete an office no member or user belongs to (never office 1, the default for a new member); number never changes; reason required, audited `office.add|rename|delete`; clears the cached lookups. Registration approval now sets the office (chosen, else 1) and refuses clearly when it is missing (`LifecycleRules.missingOffice`) instead of a foreign-key server error. PostgreSQL `V035` applied to `coop` and `coop_bgempc`; MySQL `V072` not. Tested by `OfficeRulesTest`, `OfficeControllerTest`, `OfficesPage.test.tsx`. Full detail: `coop-platform/documentation/state/offices.md`.

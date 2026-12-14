# GL/SL adjustments (the controlled exception)

Built 2026-12-06. Back Office > Transaction type **GL/SL Adjustment** (`GlSlAdjustmentsTab.tsx`, menu entry `acc-glsl-adjustments`).

**What it is for**: a correction that must move a control account by itself, which every other route refuses (the General Journal without an administrator's reason, the Debit/Credit Memo, the Loan Adjustment, and the posting engine's control-account rule). Typical case: a control account differs from its members' accounts because of an old posting (Reports > SL reconciliation shows it).

**Fields**: category (`SL_GL_DIFFERENCE`, `PRIOR_POSTING`, `OPENING_BALANCE`, `OTHER`), authority (board resolution or approval reference, required), reason (at least 20 characters), and lines:
- `MEMBER`: a member's loan (12), savings (22), time deposit (24) or share capital (31) account; its ledger account is the one glcontrol links the type and the account's status to (event 11).
- `LEDGER`: any postable chart account, control accounts included.

**Rules** (`accounting/GlSlAdjustmentRules`, pure, `GlSlAdjustmentRulesTest`): balanced, at least two lines, and at least one LEDGER line on a control account (otherwise it is not an exception and the message points to the memo, loan adjustment or journal). **Reconciliation check**: for each control account group a LEDGER line touches (groups as SL reconciliation forms them, `ControlAccounts.scopes`), the difference is ledger less members (gltrans DR+CR without type 98, against sldtl event 11 of the group's types), and the difference after is that plus the LEDGER lines on the group (a MEMBER line moves both sides alike). Refused if any group's difference would get wider. Checked when sent for review, approved and posted; the figures at posting are stored in `reconciliation`.

**Steps** (`frontoffice/GlSlAdjustmentController`, `/api/glsl-adjustments`): DRAFT (accountant or administrator) → FOR_REVIEW (needs an active `ecis_document` of kind `GLSL_ADJUSTMENT` under its reference) → APPROVED (an **administrator** other than the maker) → POSTED (a third person) through the `Ledger` as a General Journal (module 1, type 1) with member lines; CANCELLED before posting. No reversal: a posted one is corrected by another adjustment (which must itself narrow the difference). Audited `GLSL_ADJUSTMENT_*` on entity `glsl_adjustment`. Reference `GSA-<year>-<id>`.

**Tables**: `ecis_glsl_adjustment`, `ecis_glsl_adjustment_line` (PostgreSQL V071, applied to coop, coop_bgempc_test and coop_bgempc on 2026-12-06).

**Tests**: `GlSlAdjustmentRulesTest`, `GlSlAdjustmentFlowTest` (makes a difference with a journal, refuses a widening adjustment, posts a clearing one with a member line through three people; rolled back), `GlSlAdjustmentsTab.test.tsx`.

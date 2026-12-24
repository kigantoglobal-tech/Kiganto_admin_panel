# P1-T25 build report: panel only, no Google Sheets (user decision 2026-12-24)

Builder: backend-engineer + frontend-engineer. Worktree `admin_panel-p1-t25`, branch p1-t25 (from p1-foundation 3654263). Not committed. P1-T22 (`p1-t22`) was not touched.

## What was done

Daily work is entered in the panel only. Every screen that offered or promised a per-person Google Sheet now says nothing about one. The sheet columns, tables and enum stay in the database, unused (G-17), so the feature can come back.

**New joiner panel (P1-T21), now seven steps with no gap:** 1 Person, 2 Private, 3 Job, 4 Work setup, 5 Daily work and KPIs, 6 First week, 7 Review.
- Removed step 5, "Who makes their Google Sheet" (`SheetStepView`), and the review row "Google Sheet".
- `sheet_setup_by` is gone from the form (`joinerFormSchema`, `emptyForm`, `rowFromForm`, `formFromRow`, `JoinerRowWrite/Read`). A save no longer writes the column, so a new draft takes the database default, now `none`. The schema is strict, so a stray `sheet_setup_by` is refused. `rowFromForm` clamps the step to 1..7.
- The save action still accepts step 8, which a tab opened before this change could send, and clamps it (comment added).
- Comments mentioning steps ⑥/⑧ were renumbered.
- **Autosave allowlist:** `DRAFT_KEYS` (web) and `setup.draft_keys()` (DB) never listed a sheet key. They are unchanged and still match each other.

**Approval card (P1-T21 r2):** removed the "Google Sheet" line (`JoinerApprovalCard.tsx`) and `sheetSetupBy` from the review parse (`JoinerApproval.actions.ts`). `public.joiner_sheet_review` still returns the `sheet_setup_by` key. Nothing reads it, and I did not rewrite that large function for an unread key.

**Progress view:**
- Removed the "Google Sheet" section and the `work_sheets_public` query from `loadJoinerProgress`.
- **Joiners tab:** removed the "Google Sheet" column, the `work_sheets_public` query and the `sheet`/`sheetSetupBy` fields.

**Create and approval do not depend on the sheet choice.** `create_joiner`, `decide_joiner_setup` and `setup.make_person` never read `sheet_setup_by`. The new pgTAP file proves it end to end for every role (below).

**Notification text.** `sheet_ready` ("Your Google Sheet is ready, or HR added a column to it") was a kind that no code ever sent. It still showed as the "Google Sheet ready" row on the notification settings page.
- It is removed from spec NOTIFS. `spec/notification_kinds.{json,sql}` and the generated `schema/01_notification_kinds.test.sql` were regenerated.
- The migration copies `spec/notification_kinds.sql` verbatim, as 10c did, so both `threads.notification_kinds()` and `delivery.kind_channels()` drop it.
- `web/src/components/notifications/kinds.ts` drops the entry; `kinds.test.ts` enforces that it matches the spec.
- No notification or preference row is deleted.
- The Updates empty text "Approvals, new joiners, Google Sheet updates and alerts…" now reads "Approvals, new joiners and alerts for you show here."

**Defaults (spec.py, then a new migration `20261224630000_25_panel_only.sql`):**
- `joiner_setups.sheet_setup_by` default `'hr'` -> `'none'`. `sheet_templates.default_setup_by` default `'hr'` -> `'none'`. The column comments and the enum description say the columns are unused since P1-T25.
- Open joiner sheets (`draft`, `submitted`) are set to `none`, and their saved step follows the renumbering: 6->5, 7->6, 8->7, while 5 stays 5 (now Daily work). Created and cancelled sheets are history and are not touched.
  - The update runs as the migration owner, so `private.guard_joiner_setups` lets it through. `before_joiner_setup_write` recomputes a draft's checks, as it does on every save.
  - Probed on kdb with a pre-change draft (`joiner`, step 8) and one at step 5 (`hr`). Both became `none`, at steps 7 and 5; blocking counts were unchanged (0 and 4).
- Seeded `sheet_templates` are set to `none`. On a fresh database the seed runs after the migrations and takes the new default; the update covers a database seeded before.
- **Get-started and role-default steps:** none mentions a Google Sheet. `COMMON_STEPS`, `ROLE_STEPS`, `COMMON_JOINER` and `ROLE_JOINER` have no sheet step, and P1-T20/T21 add none. So no setup-step row had to be cancelled. pgTAP now pins that no role profile's get-started step or joiner item mentions a sheet.

**docs/09 §8:**
- Removed the "Step ⑤ Google Sheet" section, its row in the steps table, its step in "What Create does", the progress-view line and the Joiners-tab column.
- The diagram and table are renumbered ("The seven steps", 5/7).
- Added a "Panel only (user decision 2026-12-24, P1-T25)" note.

## Decisions and notes for the coordinator

1. **Alert rules `work_sheet_not_made`, `work_sheet_sync_failed` and `work_sheet_rows_invalid` were left as they are** (names such as "Google Sheet not made yet").
   - They have no evaluator, so they never fire, and no screen lists alert rules yet.
   - Removing them from spec ALERTS would change pins owned by P1-T07 and P1-T13: `private.integration_alert_rules()`, `24_security_r2` D-6, `07_rule_values` and `qa_p1t13_probes` use `work_sheet_sync_failed` as their integration-rule example.
   - **Coordinator decision:** leave them as they are; noted for **P5-T02 cleanup**.
2. **Settings `sheet_sync_minutes` and `people_sheets_folder`** (descriptions mention Google Sheets) stay in `settings`. No screen shows them. **Coordinator decision:** leave them; noted for **P5-T02 cleanup**.
3. **Docs outside the write path:** the coordinator approved editing `docs/02`, `docs/08` and `docs/01`; see "Docs" below.
4. **Types:** no table or column changed (only defaults and comments), so `web/src/types/database.ts` does not need regenerating. The Supabase stack was not used.
5. **Paths outside the row's Writes column** (confirmed by the coordinator):
   - `web/src/components/notifications/kinds.ts`, `kinds.test.ts` and `UpdatesList.tsx`;
   - `web/e2e/n-inbox.spec.ts`: its grouped-updates fixture inserted `sheet_ready` notifications titled "Your Google Sheet has a new column". It now uses `task_assigned` ("New tasks for this week"). The grouping assertion is the same `(2), 2 updates`.

## Tests changed (only the sheet expectations removed; nothing else weakened)

- **P1-T07 generic pins:** `rls/01_grants`, `rls/02_policy_shape` and `rls/03_policy_shape_t04` are unchanged.
- **Intended pin changes:**
  - `threads/01_shape.test.sql` (P1-T09's copy of the kinds): 29 -> 28, `sheet_ready` removed.
  - `schema/01_notification_kinds.test.sql`: generated by spec.py.
- **New `supabase/tests/triggers/panel_only.test.sql` (17 assertions):**
  - the two defaults are `none`;
  - the 19 seeded templates are `none`;
  - nothing is dropped;
  - no `sheet_ready` in either kind function;
  - no role default mentions a sheet;
  - **every role HR may add (12; HR never adds the Founder or the Business Head):**
    - HR saves a sheet with no sheet choice, and it is `none`;
    - no check blocks it;
    - Create makes employee, sales executive and talent at once and sends the other 9;
    - each approver approves;
    - all 12 people exist with the planned role, the sheet `created` and `none`;
    - no work sheet, no sheet step and no Google Sheet checklist item exist for any of them;
    - each still gets the role's get-started steps.
- `JoinerSetupPanel.test.tsx`:
  - fixture step 8 -> 7, and Review `/^8/` -> `/^7/`;
  - the `formFromRow` sheet assertion is replaced by "the form has no `sheet_setup_by`";
  - the step 6 names are now step 5;
  - new: seven steps with no sheet key, a strict schema that refuses `sheet_setup_by`, and `rowFromForm` writing no sheet column and clamping to 7;
  - the rendered panel has 7 step buttons and no "Google Sheet" text.
- `JoinersTable.test.tsx`: removed the sheet fields and the "Waiting for joiner" expectation, and added "no Google Sheet text".
- `JoinerApprovalCard.test.tsx`: removed `sheetSetupBy` from the fixture.
- `kinds.test.ts`: the label exemption is now `WhatsApp` only (stricter), plus "no kind label or text mentions a Google Sheet".
- `web/e2e/f27-joiner-panel.spec.ts`:
  - removed step 5 (radio and reload check);
  - steps renumbered 5 Daily work, 6 First week, 7 Review;
  - new checks: the nav has 7 buttons and none named Google Sheet; the review and the approval window show no "Google Sheet"; the sent sheet's `sheet_setup_by` is `none` in the DB.
- `web/e2e/f27-new-person.spec.ts` (P1-T20) has no sheet expectation and is unchanged.
- e2e was typechecked, linted and formatted, not run locally (speed rule 1). CI runs it.

## Mutants (4)

| # | Mutant | Killed by |
|---|---|---|
| M1 | `joiner_setups.sheet_setup_by` default back to `'hr'` | panel_only #1, #9, #13 (3 failed) |
| M2 | `threads.notification_kinds()` returns `sheet_ready` | panel_only #5, #11, #12, #13, #17 (5 failed) |
| M3 | a "Create my Google Sheet" get-started step added to the employee role profile | panel_only #7, #15 (2 failed) |
| M4 | web: step 5 relabelled "Google Sheet" | `JoinerSetupPanel.test.tsx` "sends a Team Lead for approval" (1 failed) |

M1 to M3 ran on kdb inside a rolled-back transaction; M4 is a vitest run with the file restored afterwards. Gap: the migration's step shift is a no-op on a fresh database, so no test file pins it; the kdb probe above showed it.

## Gate output (real)

```
$ python spec/spec.py
ok: 113 tables, 1587 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2507 schema tests
(re-run: no further diff)

$ pnpm typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully

$ pnpm lint
$ eslint
(no findings)

$ pnpm format:check
Checking formatting...
All matched files use Prettier code style!

$ pnpm test
 Test Files  87 passed (87)
      Tests  1209 passed (1209)

$ pnpm build
build_exit=0

$ kdb.sh test t25 ... triggers/panel_only.test.sql
ok triggers/panel_only.test.sql plan=17 ok=17 not_ok=0 errors=0
kdb summary: files=1 tests=17 failed_files=0

$ kdb.sh up t25 (fresh) ; kdb.sh all t25
kdb kdb-t25 ready: 67 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t25
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=104 tests=11461 failed_files=1
(the only failure is the known stand-in gap auth/session_check #10; every other file passes,
 including rls/01_grants, rls/02_policy_shape, rls/03_policy_shape_t04, schema/00_spec_columns,
 schema/01_notification_kinds, threads/01_shape, triggers/joiner_setup, triggers/panel_only)
```

All pgTAP results are from kdb (private database `kdb-t25`), not the shared stack.

## git status --short

```
 M docs/01-review-and-benchmark.md
 M docs/02-system-design-flows.md
 M docs/03a-alert-rules.generated.md
 M docs/05-data-model.generated.md
 M docs/08-integrations.md
 M docs/09-ui-ux-spec.md
 M spec/notification_kinds.json
 M spec/notification_kinds.sql
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/schema/01_notification_kinds.test.sql
 M supabase/tests/threads/01_shape.test.sql
 M web/e2e/f27-joiner-panel.spec.ts
 M web/e2e/n-inbox.spec.ts
 M web/src/app/(app)/people/_components/JoinerApproval.actions.ts
 M web/src/app/(app)/people/_components/JoinerApprovalCard.test.tsx
 M web/src/app/(app)/people/_components/JoinerApprovalCard.tsx
 M web/src/app/(app)/people/_components/JoinerSetupPanel.Progress.tsx
 M web/src/app/(app)/people/_components/JoinerSetupPanel.actions.ts
 M web/src/app/(app)/people/_components/JoinerSetupPanel.data.ts
 M web/src/app/(app)/people/_components/JoinerSetupPanel.schema.ts
 M web/src/app/(app)/people/_components/JoinerSetupPanel.test.tsx
 M web/src/app/(app)/people/_components/JoinerSetupPanel.tsx
 M web/src/app/(app)/people/_components/JoinersTable.data.ts
 M web/src/app/(app)/people/_components/JoinersTable.test.tsx
 M web/src/app/(app)/people/_components/JoinersTable.tsx
 M web/src/components/notifications/UpdatesList.tsx
 M web/src/components/notifications/kinds.test.ts
 M web/src/components/notifications/kinds.ts
?? orchestration/reports/P1-T25-build.md
?? supabase/migrations/20261224630000_25_panel_only.sql
?? supabase/tests/triggers/panel_only.test.sql
```

## Docs

Added after the coordinator's decision 3. Each edit is minimal, and each carries the note "Panel only (user decision 2026-12-24): daily work is entered in the panel; no per-person Google Sheets; the P1-T22 design is parked on branch p1-t22."

- `docs/02-system-design-flows.md`:
  - The F28 row in the flow table is marked parked (phase "—").
  - F27's trigger no longer lists a "Google Sheet" step.
  - F27 step 3 drops "Plus one Google Sheet for their daily work…" and takes the note instead.
  - F28 is renamed "(parked)" and gets a "Parked" box above the design, which is kept for reference and not deleted.
  - The `sync-sheets` job row is marked parked, not built.
- `docs/08-integrations.md`: the "Google Sheets and Drive (people sheets)" row is marked parked, and the "one sheet per person (F28)" section is renamed "(F28, parked)" with the same box. The design text is kept.
- `docs/01-review-and-benchmark.md` P12: "8 steps" becomes "7 steps", "a Google Sheet with columns for their role" is dropped, and the note is added.

```
$ python spec/spec.py
ok: 113 tables, 1587 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2507 schema tests
(no further diff: git status gains only the three docs files)
```

# P1-T25 review (combined QA and security): panel only, no Google Sheets

Reviewer: combined QA + security (low-risk removal task). Worktree `admin_panel-p1-t25`, branch p1-t25. I reviewed the diff `3654263..5b811ef` (PR #27).

While I was reviewing, the head moved to `c4c8f97`. It brought in:
- the merge of `origin/p1-foundation`: CI runs Playwright with 1 worker;
- `supabase/functions/_shared/kinds.test.ts`, which now pins 28 kinds.

I read both changes. Neither touches SQL, the web source or the unit tests. On `c4c8f97` I re-ran typecheck, lint, format and spec.py. The pgTAP, vitest and build results below come from the tree at `5b811ef`, and those files are identical at `c4c8f97`.

I did not commit anything, did nothing remote and read no `.env*` file. I did not use the shared stack: every pgTAP result is from my private `kdb-t25r`, which has been torn down.

## Gates (real output)

```
$ python spec/spec.py                      (on c4c8f97; git status clean afterwards)
ok: 113 tables, 1587 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2507 schema tests

$ kdb.sh up t25r <worktree> ; kdb.sh all t25r <worktree>     (fresh up)
kdb kdb-t25r ready: 67 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t25
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
ok schema/00_spec_columns.test.sql plan=2507 ok=2507
ok schema/01_notification_kinds.test.sql plan=3 ok=3
ok threads/01_shape.test.sql plan=27 ok=27
ok triggers/joiner_setup.test.sql plan=187 ok=187
ok triggers/panel_only.test.sql plan=17 ok=17
ok rls/01_grants.test.sql plan=35 ok=35
ok rls/02_policy_shape.test.sql plan=16 ok=16
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42
kdb summary: files=104 tests=11461 failed_files=1
```
The only failure is the known stand-in gap, `auth/session_check` #10.

```
$ pnpm typecheck        tc=0 (also re-run on c4c8f97)
$ pnpm lint             lint=0, no findings (also on c4c8f97)
$ pnpm format:check     All matched files use Prettier code style!
$ pnpm test             Test Files 87 passed (87) / Tests 1209 passed (1209)
$ pnpm build            build_exit=0
```

I did not run e2e locally (speed rule 1). `f27-joiner-panel.spec.ts` and `n-inbox.spec.ts` pass typecheck, lint and format. CI runs them.

I could not run the Deno edge test `_shared/kinds.test.ts` here, because Deno is not installed. It checks that the newest migration defining both kind functions holds `spec/notification_kinds.sql` verbatim. I checked that by hand (below), and at `c4c8f97` its count says 28.

## QA

### No user-facing mention of a person's Google Sheet

I grepped `web/src` for `google ?sheet|sheet_ready|sheet_setup|work_sheets`, leaving out `types/database.ts`. The only hits are in tests that assert there is no such text. One more hit: `web/src/lib/enums.ts` `provider.google_sheets: "Google Sheets"`. That is the generic integration-provider label, not a per-person sheet, so it is acceptable.

What is gone:
- the step `SheetStepView` and the "Google Sheet" review row;
- the "Google Sheet" line on the approval card;
- the progress-view section and the Joiners-tab column, with their `work_sheets_public` queries;
- the `sheet_ready` entry in `kinds.ts`, and the Google Sheet words in the Updates empty text.

`/admin/imports` uses the word "sheet" for CSV import templates. That is unrelated and correct.

What is left, on purpose:
- **Seeds:** `supabase/seed/reference.sql` still has the settings `sheet_sync_minutes` and `people_sheets_folder` and the alert rules `work_sheet_*`. No screen shows them. The coordinator decided to leave them for P5-T02, so this is not a finding.
- **Role profiles:** no role profile's get-started step or joiner item mentions a sheet (panel_only #7 and #8).
- **docs/09 §8:** the step ⑤ section, its table row, Create step 4, the progress line and the Joiners column are all removed. The diagram and table say seven steps (5/7), and the "Panel only" note is added. A grep of docs/09 for Google Sheet finds only that note.

### New joiner panel, 7 steps

- `JOINER_STEPS` is numbered 1..7: person, private, job, work, daily, week, review. Unit tests pin this, and it renders 7 nav buttons.
- `rowFromForm` clamps the step to `1..JOINER_STEPS.length`.
- `saveSchema` still accepts step 8 from an old tab, and that step is clamped.

**Saved-step shift.** I probed it on kdb in a rolled-back transaction. I made drafts at old steps 1 to 8 with `hr` (step 8 was `submitted`) and ran the migration's update verbatim:

```
shift: 1->1:none:draft, 2->2:none:draft, 3->3:none:draft, 4->4:none:draft, 5->5:none:draft, 6->5:none:draft, 7->6:none:draft, 8->7:none:submitted
```

This is correct: 6→5, 7→6 and 8→7, while 5 stays 5 (now Daily work). Created and cancelled sheets are excluded by the `where` clause.

The update is not idempotent; a second run shifts again. That does not matter, because a migration runs once. As the builder says, no test pins the shift, since it is a no-op on a fresh database. The probe covers it.

### Create and approval for all 12 roles

`triggers/panel_only.test.sql` passed 17 of 17:
- HR saves a sheet for each of the 12 roles it may add, and `sheet_setup_by` is `none` for all of them;
- no check blocks any of them;
- Create makes employee, sales_exec and talent at once and sends the other 9;
- each of the 9 approvers approves;
- all 12 people exist with the planned role, the sheet `created` and `none`;
- none of them has a work sheet, a sheet step or a Google Sheet checklist item;
- each still gets its get-started steps.

### Migration `20261224630000_25_panel_only.sql`

- **What it does:** it changes two column defaults and two column comments, runs two guarded `update`s and does two `create or replace function`s. A grep for `drop|delete from|truncate|grant|revoke|policy` finds nothing, so G-17 is respected.
- **Kind functions:** I extracted the text between `BEGIN` and `END` and ran `diff` against `spec/notification_kinds.sql`. They are identical (COPY_MATCH).
- **Removing `sheet_ready`:** `notifications.kind` and `notification_preferences.kind` are plain `text`. There is no FK, enum or check against the kind list, so no existing row breaks.
  - I probed it: inserting an old-style `sheet_ready` notification and preference still works, and `delivery.plan` returns `unknown_kind`, so the row is skipped and nothing is sent.
  - On the web, `kindSpec()` returns `null` for an unknown kind and `channelsFor` is null-safe, so old rows still render.
  - The settings page lists only `NOTIFICATION_KINDS`, so an old `sheet_ready` preference row is simply not shown.

### Tests: only the sheet expectations were removed

I read every test diff.
- Pins that changed on purpose:
  - `schema/01_notification_kinds` (generated): 29 → 28;
  - `threads/01_shape`: 29 → 28, with `sheet_ready` removed;
  - the edge `kinds.test.ts`: 28.
- Web tests:
  - The `formFromRow` sheet assertion became "has no `sheet_setup_by`".
  - The step numbers were renumbered.
  - `kinds.test.ts` is stricter: the `Google Sheet` label exemption is gone, and a no-Google-Sheet assertion was added.
- New checks were added for seven steps, the strict schema and the clamp.
- The e2e specs:
  - `f27` dropped only the step-5 radio and its reload check, renumbered the steps, and added a 7-button check, a no-Google-Sheet check and a DB `sheet_setup_by = none` check.
  - `n-inbox` swapped the `sheet_ready` fixture for `task_assigned`, using the same grouping assertion `(2), 2 updates`. That does not collide with the bell's `, 5 updates` group.
- Nothing unrelated was weakened.

### Mutants (4, each one line)

| # | Mutant | Result |
|---|---|---|
| R1 | web: `rowFromForm` clamps to `8` instead of `JOINER_STEPS.length` | killed: `JoinerSetupPanel.test.tsx` "has seven steps…" (1 failed of 23); file restored, tree clean |
| R2 | migration step shift: what happens to old steps 5 to 8 | no test pins it (fresh-DB no-op); the probe above shows the shift is correct |
| R3 | one seeded `sheet_templates` row set back to `hr` | killed: panel_only #3 "the 19 seeded sheet templates default to none" |
| R4 | `delivery.kind_channels()` adds `sheet_ready` back | killed: `schema/01_notification_kinds` #2 |

## Security

- **RLS and grants:** the migration has no `grant`, `revoke` or `policy`, and the diff has no other SQL. P1-T07's generic pins (`rls/01_grants`, `rls/02_policy_shape`, `rls/03_policy_shape_t04`) are not in the diff and pass.
- **`sheet_setup_by` from the client:**
  - The strict `joinerFormSchema` refuses the key; a unit test covers this. The server action no longer writes the column.
  - A stale tab that still sends the key gets its save refused until it reloads. That fails closed, which is fine.
  - HR can still set the column through PostgREST. Probed: `update joiner_setups set sheet_setup_by='hr'` as HR succeeds. Only HR can write the table at all (`joiner_setups_update`), and the value is limited to the enum.
  - **It does not matter.** Nothing reads the column: `create_joiner`, `decide_joiner_setup` and `setup.make_person` ignore it. Probed: Create on a sheet set to `hr` succeeded and made 0 work sheets. `joiner_sheet_review` still returns the key, and the web `reviewSchema` (non-strict `z.object`) drops it.
  - This is not a privilege or data-exposure issue. Info only.
- **Private draft:** `DRAFT_KEYS` and `setup.draft_keys()` are unchanged, and the private-key tests still pass.
- **Secrets and data:** none in the diff. The fixtures are fictional and use `@kigantoglobal.test`.

## Findings

| Sev | Finding |
|---|---|
| Low | `JoinerSetupPanel.tsx:222` sets the first step from `sheet?.step ?? 1` with no clamp. A row with step 8 could only come from a direct API write by HR, because the migration shifted every open draft and `rowFromForm` clamps. That row would show the step counter at 8 with the Person body, and Next or Prev would clamp back to 1..7. It is cosmetic only, with no data risk. Optional fix: `Math.min(Math.max(sheet?.step ?? 1, 1), JOINER_STEPS.length)`. |
| Info | HR can still write `sheet_setup_by` through the API. Nothing reads it, so it is harmless (see Security). |
| Info | The migration's step shift has no pinning test; the probe in this report covers it. |
| Info | The `work_sheet_*` alert rules and the sheet settings stay, as the coordinator decided (P5-T02). |

No High or Medium findings. This verdict rests on CI on PR #27 (full pgTAP, the Deno edge tests and e2e, including `f27-joiner-panel` and `n-inbox`) being green on the final head.

PASS

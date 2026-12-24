# P1-T22 build report: each person's Google Sheet (docs/02 F28, docs/08, docs/09 §8 step 5)

Builder: db-engineer, integrations-engineer and frontend-engineer. Worktree `admin_panel-p1-t22`, branch p1-t22. It started on p1-t21 head 3aad4ae; P1-T21 round 2 (eb1f9fa) was then merged in as the coordinator asked, as a fast-forward. My uncommitted work was set aside with a tagged stash, applied on top and the stash dropped. Conflicts in the joiner panel, the Progress imports and the generated files were resolved; generated files were rebuilt with `python spec/spec.py`. Not committed. No real Google access: everything runs against fixtures, with no network calls in tests and no key anywhere.

## Changed files

New (inside the row's write paths):
- `supabase/migrations/20261224500000_07_sheets.sql` (reserved range 20261224500000-509999). It contains:
  - 4 new @sys columns;
  - the owner-only `sheets` schema (cell checks, step 5 checks, sheet start, daily update fill);
  - triggers on joiner_setups (`sheets_joiner_step`, `sheets_joiner_created`), work_sheets (`work_sheets_10_guard`) and work_sheet_columns (`work_sheet_columns_10_guard`);
  - panel RPCs `make_work_sheet` and `start_work_sheet` (signed-in users; each checks the caller again);
  - 7 service_role-only RPCs for the edge functions: `sheets_credentials`, `sheets_make_queue`, `sheets_make_done`, `sheets_sync_queue`, `sheets_ingest`, `sheets_sync_failed`, `sheets_archived`;
  - the edge-call allowlist with `sheets-make` and `sync-sheets` added;
  - the cron job `kiganto-sync-sheets`;
  - `alerts.registry_sheets()` with 3 rules.
- `supabase/tests/sheets/01_sheets.test.sql`: 71 assertions.
- `supabase/functions/sheets-make/`:
  - `google.ts`: the service-account JWT (RS256, WebCrypto) and the Sheets and Drive calls. It refuses any DELETE and any `delete*` or `cutPaste` batch request.
  - `plan.ts`: the layout, validation and read plan. Pure functions.
  - `handler.ts`, `index.ts`, `handler.test.ts` (8 tests), `deno.json`.
- `supabase/functions/sync-sheets/`: `handler.ts`, `index.ts`, `handler.test.ts` (6 tests), `deno.json`.
- `supabase/functions/_shared/fixtures/sheets/`:
  - 9 scrubbed JSON answers: token, Drive create, spreadsheet get, values read with "4,2k", linked header, a 404 error, permissions, a make job, a sync job;
  - `fake_google.ts`: a recording fetch, plus an RSA key the test generates at run time. No key is stored.
- `web/src/app/(app)/people/_components/`:
  - `SheetStep.tsx`, `SheetStep.actions.ts`, `SheetStep.schema.ts`, `SheetStep.test.tsx`;
  - `SheetProgress.tsx`, `SheetProgress.actions.ts`, `SheetProgress.test.tsx`.
- `web/src/app/(app)/home/_components/`: `MySheetCard.tsx`, `MySheetCard.Create.tsx`, `MySheetCard.actions.ts`, `MySheetCard.test.tsx`.
- `web/e2e/f28-people-sheets.spec.ts`: typechecked, linted and formatted only. Not run locally (speed rule 1); CI runs it.

Outside the listed write paths (needed; please confirm):
- `spec/spec.py`, plus its generated files (`docs/05`, `docs/06`, `spec/schema.*`, `spec/alert_rules.json`, `supabase/tests/schema/00_spec_columns.test.sql`). G-03 needs this for the 4 new columns:
  - `work_sheets.make_requested_at`, `sync_failures` and `row_id_col`;
  - `work_sheet_columns.sheet_col`.
  docs/06 also gains a generated section, "Google Sheet columns by role (F28)", that lists every template with its columns.
- `web/src/app/(app)/people/_components/JoinerSetupPanel.tsx`: the old `SheetStepView` (radio only) is replaced by `<SheetStep .../>`. That is 7 lines in, about 32 out, plus the import. Round 2's "HR makes it" wording is kept in `SheetStep` ("HR makes it: the sheet is made when the person is created"), since Create may now go through approval.
- `web/src/app/(app)/people/_components/JoinerSetupPanel.Progress.tsx`: the Google Sheet section's text becomes `<SheetProgress .../>` (5 lines, plus the import).
- `web/src/app/(app)/page.tsx`: `<MySheetCard />` under Get started (2 lines, plus the import).
- `supabase/config.jsonc`: `verify_jwt: false` for `sheets-make` and `sync-sheets`. They are cron-signed, like dispatch and digest.
- `.github/workflows/ci.yml`: two deno check and test steps, one per function.
- `web/src/types/database.ts`: regenerated in one short lock period before the merge (+34 / -7 lines; the new columns and RPCs). After the merge, the regeneration under the lock failed: the shared db's `supabase db reset` hit `HealthCheckTimeoutError`, the lock was released and nothing was written. So I put the same generated lines back on P1-T21 round 2's file by hand: `git apply` for the column hunks, and the 9 RPC entries placed in the generator's alphabetical order. **Please regenerate it once under the lock to confirm** (the expected diff is the same 41 lines).
- pgTAP files with pinned counts this task changes:
  - `alerts/01_engine_shape`, `alerts/07_rule_values`, `alerts/qa_p1t13_probes`: 15 running rules become 18;
  - `delivery/01_cron`: 9 jobs become 10 (the new `kiganto-sync-sheets` row).
  - `delivery/qa_p1t12_probes` #68: production, 9 jobs become 10.
- `web/src/app/(app)/page.test.tsx`: a mock for `MySheetCard`, next to the existing `GetStarted` mock.

## What was done

**Step 5 (docs/09 §8).** `SheetStep` holds these choices:
- who makes the sheet (HR now, the joiner at first sign-in, or none);
- a new sheet in the shared drive or a link to an existing Google Sheet;
- the role and department template's columns, where required ones are locked on and optional ones can be turned off;
- HR's own columns (name, type, required, list choices);
- a header-row preview (A, B, C ...);
- the sharing and lock note.

The choice is saved on `joiner_setups.sheet_link` and `sheet_columns` by its own server action, as HR. The BEFORE trigger `sheets_joiner_step` checks it again for every writer:
- the link must be a Google Sheets link;
- required columns stay on;
- names are unique (any case), at most 20 of HR's own, at most 60 characters, and not `_row_id`;
- a list column has 1 to 50 choices.

**Create.** The AFTER trigger `sheets_joiner_created` fires when `person_id` is set. That holds whatever path P1-T21's Create takes: HR's direct Create, or round 2's approval by the Business Head or Founder. `made_by` is the HR person who filled the sheet (`created_by`), also when an approver's click creates the person. The sheet choices are table columns (`sheet_link`, `sheet_columns`, `sheet_template_id`), not draft keys, so round 2's draft allowlist does not strip them. Its guard leaves these columns alone. The trigger inserts:
- a `work_sheets` row (pending; linked if a link was given);
- its `work_sheet_columns` (the kept template columns, then HR's own, keyed `c_<n>`).

What happens next depends on who makes the sheet:
- HR now: `make_requested_at` and `made_by` are stamped, and `call_edge_function('sheets-make')` is called. That call is how the make is recorded.
- The joiner: a get-started step "Create my Google Sheet", linked to Home and due in 1 working day.
- None: no row.
- No template for the role: no row, and the panel says so.

**sheets-make.**
- A new sheet: Drive `files.create` (spreadsheet type, `parents=[folder]`, `supportsAllDrives`). One batchUpdate then:
  - renames the tab "Daily work";
  - adds columns if needed (appendDimension);
  - freezes and protects the header (editors: the service account only);
  - hides the `_row_id` column (L for an 11-column sheet);
  - sets validation per column: dates, numbers, money ≥ 0, yes/no, list choices, and the person's own brands and projects. It is `strict:false`, so the database is the judge.
- The header values are written, then sharing: the person writes, the manager and HR read, and Drive's own email is off.
- A linked sheet keeps its own columns where they are (matched by header text, any case). Ours that it lacks, and the row id, go at the right end.
- The answer goes to `sheets_make_done`. That sets created or linked, the file id, the link, `row_id_col` and each column's `sheet_col`. It ticks the get-started step, writes a `sync_runs` ok row, and sends `sheet_ready` to the person.
- An error stores only a short code, such as `not_found notFound (404)`. Never a body, a token or a cell.

**sync-sheets** runs every 15 minutes (cron `3,18,33,48 * * * *`, signed). It first runs the make queue (retries). Then, for each sheet:
- it reads the tab;
- puts back a header cell changed by hand;
- writes columns HR added since the last run at the right end (header and validation);
- gives every non-empty row without a good id a new uuid in the hidden column (a pasted, repeated id also gets a new one);
- writes to Google first, then calls `sheets_ingest`. A failed write therefore never leaves rows in the database that the sheet does not carry.

`sheets_ingest` does the checking:
- It checks every cell (`sheets.check_cell`) with fixed plain messages. For "4,2k" the message is "Not an amount in rupees: write digits, for example 4200 or 4,200". Money goes to bigint paise (₹1,25,000.50 → 12500050), with Indian or Western grouping. Dates can be YYYY-MM-DD or DD/MM/YYYY, not in the future and not before 2020. A brand must be one of the person's.
- It upserts `work_sheet_rows` on (sheet, row id) only when something changed.
- It fills the daily update for each changed day (`sheets.fill_day`).
- It stamps the counts, writes a `sync_runs` row, and sends `sheet_ready` "HR added a column to your Google Sheet" when columns were written.

For a person who left, their access becomes read only (the permission is patched, never removed), then `sheets_archived` runs.

**The daily update (Q-42 default: a good row counts as that day's update).**
- `fill_day` sums numeric `dept_fields` columns over the good rows of the day.
- `completed` is "brand: work" lines; the blocker goes to `blocker`.
- Hours go per brand into `daily_update_items`. Items are updated and never deleted; a brand that leaves the day gets null hours.
- It skips days after today and days the person does not owe.
- It never overwrites an update typed in the panel (one that no sheet row points to).
- **P1-T15 security L-2:** on insert, `submitted_at = p_now` (the run's own time) and `is_late = work.daily_update_is_late(person, day, p_now)`. A later run keeps the first `submitted_at` and `is_late`. No cell is ever read into either; the pgTAP row even carries a `submitted_at` cell, which is ignored.

**The sheet view (progress panel).** `SheetProgress` loads as the signed-in person and shows:
- the status and the link;
- the column list with letters, where new ones read "Written by the next read";
- the rows read, red rows first. Each red cell is tinted and shows its reason, and money is shown with `formatRupees`.

HR can also:
- click "Make it now" or "Ask again" (`make_work_sheet`);
- add a column (insert; the guard fills key, order, source and added_by and refuses maps_to);
- turn an optional column off or on (archived, never deleted).

**MySheetCard (Home).** The person's own sheet:
- the status;
- "Open my Google Sheet", drawn only for a Google Sheets link;
- the last read;
- the red cells to fix ("Row 3 (date), Spend: …");
- "Create my Google Sheet" when the sheet is theirs to make.

Nothing shows for someone without a sheet.

**Alerts (P1-T13 engine pattern, `alerts.registry_sheets()`).** The alert param defaults were already in `alerts.param_spec`.
- `work_sheet_not_made` (daily): owner the person. It fires when the joiner signed in and 1 working day passed with no request.
- `work_sheet_sync_failed` (15m): fires at 3 failed reads in a row. The owner is the Portal Admin, else HR. The detail holds counts and the error code only. The rule is in `private.integration_alert_rules()`, so the Portal Admin may read it.
- `work_sheet_rows_invalid` (15m): owner the person, escalating to the manager.

**Notification.** `sheet_ready` goes through `setup.tell` (P1-T20's writer: reason owner, works before the first sign-in). So the pinned list of functions that insert notifications (`qa_p1t12_r3_probes`) is unchanged. `threads.notify` would refuse a person who has not signed in yet (`person_sees`).

**Guards.** `work_sheets_10_guard` (callers that are signed in) keeps every @sys column the database's:
- status, file id, url, counts, `make_requested_at`, `sync_failures` and `row_id_col`;
- template_id is kept once the sheet is made.

HR's direct writes still "succeed" with no effect, which is what `rls/21_people` pins. `work_sheet_columns_10_guard`:
- keeps key, type, maps_to, source, order and `sheet_col`;
- required template columns stay on (22023);
- new columns go at the end (at most 60), with `maps_to` null and `source` custom;
- names are unique among active columns.

**RLS.** No new policy was needed. `work_sheet_rows` select is the existing `can_see_work_sheet` and `can_see_person`, and inserts and updates are refused for everyone (only the definer RPC writes). The Portal Admin exclusion stands (`work_sheets_hidden`, `can_read_record_content('work_sheet')`). No delete policy, no delete anywhere: pgTAP checks that no sheet function's source contains `delete from`, `truncate` or `drop table`. On the Google side, the client refuses any DELETE and any `delete*` or `cutPaste` request (edge tests).

## Decisions

1. All logic is in SQL, so pgTAP can test it. The edge functions are thin Google adapters that plan the writes and hand rows over as text.
2. Layout: made sheets put the columns at A to N in order, then the hidden `_row_id`. Columns HR adds later go at the right end, after the row id; nothing is moved.
3. A new file is made with Drive `files.create`, not by copying a template file, so no template file id is needed.
4. Validation is warnings only (`strict:false`). A blocked cell would stop the person; a red cell tells them why.
5. The folder: `settings.people_sheets_folder` is used only when it looks like a Drive id. The seeded value is a name ("Shared drive / People sheets"), so until the Portal Admin sets the id, a make reports `folder_not_set` and stays queued. TODO(Q-42).
6. The cron runs at a fixed :03, :18, :33 and :48 (15 minutes). It does not read `settings.sheet_sync_minutes`; changing that setting needs a new schedule.
7. `sheet_ready` goes through `setup.tell` (see Notification above).
8. Rows removed from the sheet stay in the database. Empty rows are not read and get no id.
9. The step "Create my Google Sheet" is optional (`required false`). It is ticked by `sheets_make_done`; the person could also tick it by hand (see Left for later).

## Commands run and real output

```
$ python spec/spec.py
ok: 113 tables, 1590 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2511 schema tests   # after the merge
# before the merge: 1586 columns, 2507 schema tests; run twice: the second run left no further diff ("spec regen: no further diff")
```

pgTAP on my private kdb after the merge (`kdb.sh up t22`: `kdb kdb-t22 ready: 65 migrations`; files run with `kdb.sh test t22`):
```
ok sheets/01_sheets.test.sql plan=71 ok=71 not_ok=0 errors=0
ok rls/21_people.test.sql plan=83 ok=83 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=35 ok=35 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2511 ok=2511 not_ok=0 errors=0
ok alerts/01_engine_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok alerts/07_rule_values.test.sql plan=44 ok=44 not_ok=0 errors=0
ok alerts/qa_p1t13_probes.test.sql plan=199 ok=199 not_ok=0 errors=0
ok delivery/01_cron.test.sql plan=36 ok=36 not_ok=0 errors=0
ok delivery/qa_p1t12_r3_probes.test.sql plan=68 ok=68 not_ok=0 errors=0
ok triggers/joiner_setup.test.sql plan=164 ok=164 not_ok=0 errors=0
ok triggers/person_setup.test.sql plan=139 ok=139 not_ok=0 errors=0
kdb summary: files=11 tests=3377 failed_files=0
```
Before the merge (63 migrations), `rls/02_policy_shape` (16/16) and `rls/03_policy_shape_t04` (42/42) also passed.
Before the pin updates, that same run failed only on the pinned counts, as expected:
- `alerts/01_engine_shape` 1-2: have 18 rules, want 15;
- `07_rule_values` 41 and `qa_p1t13_probes` 149: "45 0 18", "45 45 18";
- `delivery/01_cron` 7, 8 and 10: have 10 jobs, and the new row `(kiganto-sync-sheets,"3,18,33,48 * * * *","select private.call_edge_function('sync-sheets')",t)`.

Full run on the merged tree (kdb up just before, 65 migrations; `timeout 2700 kdb.sh all t22`):
```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
FAIL delivery/qa_p1t12_probes.test.sql plan=71 ok=70 not_ok=1 errors=0
not ok 68 - production: 9 jobs (P1-T13 added the three alert runs, P1-T15 the daily update reminder, P1-T20 the welcome)
#         have: 10
#         want: 9
kdb summary: files=103 tests=11474 failed_files=2
```
- `auth/session_check` #10 is the known kdb-only failure (it needs the real auth stack).
- `qa_p1t12_probes` #68 is one more pin of the job count, which the sheet sync changes. It is updated to 10. Rerun: `ok delivery/qa_p1t12_probes.test.sql plan=71 ok=71 not_ok=0 errors=0`.

Mutants (4, on kdb before the merge; the functions they change are not touched by round 2, each applied with `create or replace`, then `sheets/01_sheets.test.sql`, then restored):
```
--- M1_l2_backdate   (fill_day: submitted_at = p_now - 3 days)
FAIL sheets/01_sheets.test.sql plan=71 ok=69 not_ok=2 errors=0
not ok 44 - the good row fills the day's daily update; submitted_at is the sync's time; is_late follows from it
not ok 66 - the update keeps its first submitted_at
--- M2_money_accepts (check_cell money: an unreadable amount becomes 0)
FAIL sheets/01_sheets.test.sql plan=71 ok=61 not_ok=10 errors=0
not ok 38 - a read with one row "4,2k" in Spend: 1 invalid row
--- M3_required_off  (check_choice: the required-column test removed)
FAIL sheets/01_sheets.test.sql plan=71 ok=70 not_ok=1 errors=0
not ok 12 - step ⑤: a required column cannot be turned off
--- M4_guard_status  (guard_work_sheets: status no longer kept)
FAIL sheets/01_sheets.test.sql plan=71 ok=60 not_ok=11 errors=0
not ok 57 - but the status, link and counts stay the database's
--- restored
ok sheets/01_sheets.test.sql plan=71 ok=71 not_ok=0 errors=0
```

Edge functions. Deno is not installed, so the tests ran under the Node shim (a copy of P1-T18's with `assertRejects` added), and the type check used tsc with the P1-T18 Deno declarations. CI runs real `deno check` and `deno test` (the steps are added to ci.yml).
```
$ node t22shim/run.mjs sheets-make handler.test.ts
ok   handler.test.ts: refuses a call without a fresh cron signature, and any method but POST
ok   handler.test.ts: no service account in Vault (or LIVE_CALLS off): nothing is called, the requests stay queued
ok   handler.test.ts: HR, now: a new sheet with 11 columns, the header protected, the row id hidden in L, shared
ok   handler.test.ts: a linked sheet: its own columns stay; ours that it lacks and the row id go at the right end
ok   handler.test.ts: a Google error: a short code is recorded (no body, no cell, no token), and the run goes on
ok   handler.test.ts: no folder set yet (Q-42): not made, a plain code
ok   handler.test.ts: never: the client refuses any request that deletes
ok   handler.test.ts: layout: A to K and the row id in L; letters past Z
8 passed, 0 failed (8 tests)
$ node t22shim/run.mjs sync-sheets handler.test.ts
ok   handler.test.ts: refuses a call without a fresh cron signature
ok   handler.test.ts: the read: "4,2k" in Spend goes to the database as text; the empty row is skipped; a row gets its id
ok   handler.test.ts: HR added a column: the next run writes it at the right end (M) with its header and reads it
ok   handler.test.ts: a repeated or malformed row id gets a new one (never two rows on one id)
ok   handler.test.ts: a failed read: sheets_sync_failed with a short code, nothing ingested, the others still read
ok   handler.test.ts: someone who left: their access becomes read only (never removed), then the sheet is archived
6 passed, 0 failed (6 tests)
$ tsc -p t22tsc/tsconfig.json        # both functions, their tests and the fixture helper
tsc_rc=0
```

Types: one lock period (`dblock take`, `supabase db reset` from this worktree, `supabase gen types typescript --local`, release).
- The first try's reset failed with the shared db's `HealthCheckTimeoutError`. The lock was released and nothing was written.
- The retry gave: `took lock 04:04:12Z`, `Applying migration 20261224500000_07_sheets.sql...`, `Finished supabase db reset on branch p1-t22.`, `gen rc=0 lines=5792`, `released 04:06:27Z`.

Web gates (`pnpm -C web …`) on the merged tree:
```
=== typecheck rc=0
=== lint rc=0
=== format:check rc=0
=== test
 Test Files  88 passed (88)
      Tests  1196 passed (1196)
=== test rc=0
=== build rc=1
The export setSheetColumnOff was not found in module [project]/src/app/(app)/people/_components/SheetProgress.actions.ts [app-ssr] (ecmascript).
```
Cause: a "use server" file may export only async functions, and `SheetProgress.actions.ts` exported a constant (`ROWS_SHOWN`). It is module-private now. Re-run after the fix:
```
=== typecheck rc=0
=== lint rc=0
=== build
✓ Compiled successfully in 8.9s
=== build rc=0
=== vitest (SheetProgress.test.tsx)
      Tests  6 passed (6)
```
Before the merge, the same gates had found one failing file, `src/app/(app)/page.test.tsx` (9 tests). It renders the home page and now needed a mock for `MySheetCard`, like its existing `GetStarted` mock. The mock was added (11/11 pass).

Where the tests ran:
- pgTAP: all of it on my private kdb (`kdb-t22`), never on the shared stack.
- The shared stack (under the lock) was used only for `supabase db reset` and `supabase gen types`.
- e2e: not run locally; CI runs it.

## Acceptance criteria (BUILD_PLAN P1-T22)

- [x] **HR creates an Ads employee with "HR, now"; a sheet record with 11 columns exists and the make call is recorded.**
  - pgTAP 21-22: `hr pending true true true` (Ads template, `make_requested_at = now()`, `made_by` HR) and 11 columns.
  - The make call is `call_edge_function('sheets-make')`. It is allowlisted, and without the Vault secrets nothing is sent (pgTAP 8).
  - pgTAP 32-37: the make queue, then `sheets_make_done` leads to created, A-K placed, the row id in L, `sheet_ready`, and a `sync_runs` ok row.
  - Edge test 3: the Drive create, protection, hidden L, validation and sharing requests.
  - e2e test 1 (CI) covers the same flow through the panel.
- [x] **A fixture read with one row "4,2k" in Spend leaves 1 good row and 1 red cell visible to the person and HR.**
  - pgTAP 38-43: 1 invalid, `ok:- invalid:[{"col_key": "spend", "message": "Not an amount in rupees: …"}]`, and spend 420000 paise on the good row. The person sees `2 1` and HR sees `2 1`.
  - Edge test (sync): "4,2k" reaches the database as text.
  - UI tests: one `[data-cell-error]` with the reason (SheetProgress) and "Row 3 …, Spend: Not an amount in rupees" (MySheetCard).
- [x] **The good row fills that day's daily update.** pgTAP 44-46:
  - `Demo Foods: Launched the winter campaign | 420000 35 | true true`;
  - item hours 6.00 on the brand;
  - the row points to the update.
- [x] **HR adds a column and the next run writes it.**
  - pgTAP 51-61: Leads gets key `c_12`, order 12 and no `sheet_col`; the next ingest stamps 13 (M), stores the value and sends `sheet_ready` "HR added a column…".
  - Edge test: M1 header and validation at index 12.
  - e2e test 3 (CI).
- [x] **The person cannot read another person's rows (RLS).** pgTAP 47-49: J1 sees 0 of employee 10's rows; employee 10 sees 0 of J1's; signed-in inserts are refused (42501).
- [x] **Nothing is ever deleted in the sheet.**
  - pgTAP 5: no sheet function contains delete, truncate or drop. pgTAP 65: a row no longer read stays.
  - Edge tests: no DELETE request and no `delete*` or `cutPaste` request in any run; `assertNoDelete` refuses six kinds; exit patches the permission to reader and never removes it.
  - Turning a column off archives it.
- [x] **P1-T15 security L-2: the sync stamps submitted_at with its own time, never a time read from a cell.**
  - pgTAP 44: `submitted_at = now()`, and `is_late` follows from it, although the row carried a `submitted_at` cell of 2020.
  - pgTAP 66: a later run keeps the first `submitted_at`.
  - Mutant M1 (backdating) is caught by 44 and 66.

## Live Google: what the user must do later

1. In Google Cloud, create a project with the **Google Sheets API** and the **Google Drive API** on, and a **service account** in it (no domain-wide delegation needed). Make a JSON key for it.
2. Add the service account's email as **Content manager** of the shared drive "People sheets" (Q-42 default).
3. Store the JSON key in **Supabase Vault** as the secret **`kiganto_google_sheets_sa`**. It is read only by `public.sheets_credentials()` (service_role). Never put it in a function secret, code, `.env` or chat.
4. Set **`settings.people_sheets_folder`** to the Drive id of the folder in that shared drive (Portal Admin, Settings). Until then, makes stay queued with `folder_not_set`.
5. These already exist from P1-T07 and P1-T12:
   - Vault **`kiganto_functions_url`** and **`kiganto_cron_secret`**;
   - the function secret **`CRON_SECRET`** (the same value).
6. Set the function secret **`LIVE_CALLS=1`** on staging and production only. Without it, nothing leaves the functions.
7. Deploy `sheets-make` and `sync-sheets`. Their `verify_jwt` is false in config.jsonc. The cron job is scheduled by `private.schedule_kiganto_jobs()` on staging and production.
8. Scopes used: `https://www.googleapis.com/auth/spreadsheets` and `https://www.googleapis.com/auth/drive.file`. `drive.file` covers files the account makes. A **linked** sheet must be shared with the service account (editor) by its owner, or the read fails with `forbidden` and `work_sheet_sync_failed` fires after 3 tries.

## git status --short

```
 M .github/workflows/ci.yml
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M spec/alert_rules.json
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/config.jsonc
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/07_rule_values.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/delivery/01_cron.test.sql
 M supabase/tests/delivery/qa_p1t12_probes.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/src/app/(app)/page.test.tsx
 M web/src/app/(app)/page.tsx
 M web/src/app/(app)/people/_components/JoinerSetupPanel.Progress.tsx
 M web/src/app/(app)/people/_components/JoinerSetupPanel.tsx
 M web/src/types/database.ts
?? orchestration/reports/P1-T22-build.md
?? supabase/functions/_shared/fixtures/
?? supabase/functions/sheets-make/
?? supabase/functions/sync-sheets/
?? supabase/migrations/20261224500000_07_sheets.sql
?? supabase/tests/sheets/
?? web/e2e/f28-people-sheets.spec.ts
?? web/src/app/(app)/home/
?? web/src/app/(app)/people/_components/SheetProgress.actions.ts
?? web/src/app/(app)/people/_components/SheetProgress.test.tsx
?? web/src/app/(app)/people/_components/SheetProgress.tsx
?? web/src/app/(app)/people/_components/SheetStep.actions.ts
?? web/src/app/(app)/people/_components/SheetStep.schema.ts
?? web/src/app/(app)/people/_components/SheetStep.test.tsx
?? web/src/app/(app)/people/_components/SheetStep.tsx
```

## TODO(Q-xx) defaults used

- **Q-42** (people sheets):
  - shared drive "People sheets";
  - a good row counts as that day's update;
  - roles and columns as seeded;
  - HR makes the sheet at Create.
  The folder id is not known yet, so `sheets.folder_id()` returns null until the setting holds an id. The code is marked `TODO(Q-42)` in the migration and in `sheets-make/handler.ts`.

## Left for review or later

- **Hidden ids under sorting.** If the person sorts only the visible columns (not the whole sheet), rows and their hidden ids can come apart. Google's "Sort sheet" keeps rows whole. A misaligned id gets a new id when it repeats; a row that moves under another's id would overwrite that id's row. Protecting the id column, or adding a row checksum, is a possible later hardening.
- **The person could tick the get-started step by hand.** The step `google_sheet` is not in `SELF_TICKING_STEPS` (`web/src/components/home/GetStarted.tsx`, P1-T20's file). Adding it there and to `setup.fact_steps` would make the database tick it alone.
- **Validation lists are not refreshed.** The brand validation list is set when the sheet is made and when a column is added. A new brand later is not added to the dropdown, but the database still accepts it. A refresh on each run would cost one batchUpdate per sheet.
- **No thread badge for sheets.** `work_sheet` is not a thread record type (`threads.record_types()`). The sheet view sits inside the person's progress panel, which has the person's badge, and the sheet alerts open in their own window.
- **The cron interval is fixed.** `settings.sheet_sync_minutes` is not read (decision 6).

## Round 2

Fixes for `P1-T22-security.md` (H-1, M-1 to M-3, L-1, L-3 to L-5) and `P1-T22-qa.md` (QA-1 to QA-5). The worktree was on 0e3136b; nothing is committed.

**Merge.** As the coordinator asked, I ran `git merge --no-commit --no-ff origin/p1-foundation` (1a86cbe: P1-T21 round 3, P1-T23):
- `ci.yml` merged on its own: T23's `workflow_call` and both sheet deno steps are kept.
- Two generated files conflicted (`docs/06-…generated.md`, `00_spec_columns.test.sql`). I took one side and ran `python spec/spec.py`, which rebuilt them.
- `database.ts` merged on its own; my lines are added on top.

The merge is staged and not committed (MERGE_HEAD is set). My round 2 changes are unstaged on top of it.

### What changed

**Must fix**

1. **H-1: one Google file belongs to one person.**
   - New unique partial index `work_sheets_google_file_id_key` on `(google_file_id) where google_file_id is not null`. It covers archived sheets too.
   - `sheets.file_in_use(file, except)` is used in three places:
     - `check_choice`, which runs for step ⑤ and for `sheets.start`, refuses with 22023: "This Google Sheet is already someone's sheet in Kiganto OS: link another one";
     - `sheets_make_done` returns `refused` and records `make: file_in_use`; the sheet stays pending;
     - `sheets_make_started` returns `refused`.
   - pgTAP:
     - `start_work_sheet` with J1's file gets 22023, and nothing is started;
     - step ⑤ with J1's link gets 22023;
     - `sheets_make_done` with another sheet's file gets `refused`, and the sheet stays pending;
     - an insert with a duplicate file gets 23505.
2. **M-1 / QA-4: rows that leave the sheet.**
   - `sheets_ingest` now gets the full read. Rows that are not in it are set to `status = 'removed'` with an update, never a delete, and their days are filled again. A row that comes back is `ok` again.
   - `fill_day`:
     - counts only `ok` rows;
     - when no good row is left on a day it owns, it puts that update back to not submitted (content cleared, `submitted_at` null) and clears the brand hours, so missing shows as missing (G-10);
     - ownership is decided from the pointers as they were before the read (`p_owned`), so a moved row leaves nothing stale on its old day whichever day is filled first;
     - an empty draft may be taken; the person's own panel update is still never touched.
   - After the loop, a good row that points to another day's update has that pointer cleared.
   - The `_row_id` column gets a warning-only protected range (`ROW_ID_PROTECTION`).
   - Probe pinned in pgTAP:
     - delete and retype under a new id: the old row becomes `removed`, and Spend stays 8,400, not 12,600;
     - a row moved to an earlier day: each day has 4,200;
     - removing the last row of a day: the update goes back to not submitted, with no hours;
     - undoing the removal: the row counts again.
3. **M-2: no duplicate spreadsheets.**
   - New column `make_claimed_at`, a 10-minute lease. `sheets_make_queue` is now volatile: it takes rows `for update of ws skip locked`, stamps the claim and hands the job out. `sheets_make_done` lets the claim go.
   - New RPC `sheets_make_started(id, file_id)` keeps the new file id as soon as `files.create` returns. The queue hands it back as `file_id`, and `makeOne` carries on with that file without creating another.
   - A retry does not add the same protected ranges twice: `sheets()` now reads `protectedRanges.description`.
   - Tests:
     - Shim test: three runs with a refused share make one `files.create`, and the protections are sent as `[2, 0, 0]`.
     - pgTAP:
       - a second queue call at once gets nothing;
       - the file is kept;
       - a second file is refused;
       - a failed later step keeps the file;
       - the retry gets the same `file_id` and finishes with `made`.
4. **M-3: reader access follows people.** This is a full reconcile, built and tested against fixtures.
   - New column `access_changed_at`.
   - Trigger `sheets_people_access`, after an update of `manager_id`, `work_email`, `employment_status`, `exit_on` or `role` on `people`, marks:
     - the person's own sheet;
     - every sheet, when the person is or was HR;
     - their reports' sheets, when they are a manager.
   - `sheets_sync_queue` also marks sheets where someone's `exit_on` passed since the last read, because no row changes at that moment. It sends `access: {changed_at, writer, readers}`.
   - sync-sheets `reconcileAccess`, built on the pure `planAccess`:
     - lists the permissions;
     - changes a wrong role;
     - adds the missing people;
     - removes any other direct user permission: a former manager, an HR person who left, an old work address;
     - then calls the new `sheets_access_done(id, changed_at)`, which clears the mark only when nothing newer came in.
   - Never touched: the service account, owners and organizers, permissions inherited from the shared drive, and non-user permissions.
   - On exit, the same reconcile runs with no writer and the person as a reader. It replaces `makeReader`.
   - `google.ts` now sends DELETE to one URL shape only, `drive/v3/files/<id>/permissions/<id>?supportsAllDrives=true` (`PERMISSION_URL`). No row, column, sheet or file is ever deleted, and `assertNoDelete` is unchanged.
5. **QA-1: the e2e labels.**
   - The radio is now `/^HR makes it/`.
   - The panel fields are anchored like `f27-joiner-panel.spec.ts`: `/^Work email/`, `/^Full name/`, `/^Role/`, `/^Department/`, `/^Manager/`, and Joining date exact (coordinator's e0c0abd).
   - I checked every other label against the current panel. Step ② for a direct role (employee) still shows the private fields; the f28 joiner is an employee.
   - Typecheck, lint and format pass. Not run locally (speed rule).
6. **QA-2: the bad value is shown.**
   - `errors[]` now carries `raw`, the text as typed, at most 60 characters, and only when not empty. This is a spec comment change on `work_sheet_rows.errors`, not a new column.
   - `SheetProgress` shows `raw` in the red cell instead of "empty". `MySheetCard` adds `(you typed "4,2k")`.
   - The unit fixtures now use the real shape: the failing value is not in `cells`, it is in `errors[].raw`. The e2e checks the typed value on Home and in the panel.
   - The panel's latest-rows query reads `status = 'ok'` only, so removed rows are not shown.
7. **QA-3: role or department changed after step ⑤.**
   - The step ⑤ trigger also fires on `role` and `department_id`. When those (or the template) change and the columns do not, it calls the new `sheets.clean_choice`:
     - off keys the new template lacks, or has as required, are dropped;
     - a column of HR's own whose name clashes becomes "<name> (own)", or is dropped if that name is taken too.
   - `sheets.start` always cleans first, so stale keys never raise.
   - pgTAP:
     - J4 (Ads, cpr off, custom "Reels") is moved to Social media: the choice becomes `{"off": [], "custom": [{"label": "Reels (own)", …}]}`, Create works, and the sheet has 12 columns;
     - J5 is changed to a Social media Team Lead (the approval path): Create sends it, the approver gets `created`, and the sheet has 13 columns.
8. **QA-5: the submitted_at test can fail now.** Before the later read, the test sets the update's `submitted_at` to `now() - 3 hours`, then checks that it is unchanged.

**Should fix**

- **L-1:** new helpers `sheets.readers_of` and `sheets.writer_of`. They keep only addresses that pass `setup.domain_allowed` (P1-T21's check), that have access, and they lower-case them. If there is no writer, `makeOne` stops with `writer_email_not_allowed` before creating anything. pgTAP checks that with the domain changed, there is no writer and no reader. A shim test checks that nothing is sent.
- **L-3:** sheets-make and sync-sheets take `live` (LIVE_CALLS). When it is off, neither the queue nor `sheets_credentials` is called. Shim tests count the calls (0 and 0).
- **L-4:** pgTAP checks that the Portal Admin, and the person themselves, get 42501 from `start_work_sheet`. It also checks that an HR person whose `exit_on` passed is not a reader, and that every sheet's access is then marked.
- **L-5:** a column HR adds always gets the database's key, `c_<order>`, whatever key is asked for. pgTAP asks for `hours` and gets `c_12`.

### Open items (routed, not fixed)

For P5-T02 or the go-live notes:
- **QA-6:** a panel edit of an update the sheet filled is overwritten by the next changed read. Options: make it read-only in the form ("From your Google Sheet"), or stop `fill_day` when the update was edited after its last fill.
- **QA-7:** fixed by M-2. A sheet that keeps failing is still retried every 15 minutes, now always on the same file. A cap on tries can come later.
- **QA-9:** step ⑤ is saved by its own button, apart from the autosave. The "No sheet" text promises "HR can still make a sheet later", but no button calls `start_work_sheet` yet. Either add the button or change the words.
- **Sec L-2:** the shared drive "People sheets" should have the service account as its only member, plus at most the Founder and HR as managers by decision. Otherwise every drive member reads every sheet. Pinning the folder's `driveId` is a later hardening.
- **Sec L-1, second half:** linked sheets keep whatever sharing they had (possibly "anyone with the link"). The reconcile removes direct user permissions nobody is entitled to, but it does not touch `anyone` or `domain` permissions. Refusing to link such a sheet needs a permissions read at link time.

For the human checklist:
- **QA-8:** the Sheets read quota per user per project (60 a minute by default). One run reads each sheet twice, so past about 30 sheets a run may get `rate_limited (429)`. Check Google's current quota page and raise it or pace the reads before go-live.

To check on staging:
- **drive.file and linked sheets:** with the `drive.file` scope, Drive may refuse permission changes on a linked file the app did not create. The linked sheet would then fail at the share step every run, without creating files (M-2). The reconcile would fail the same way. Check this on staging before relying on linking. The fallback is the broader `drive` scope, or linking only sheets that the owner shares with the service account as editor.

### Types (for the coordinator's regeneration)

- New columns in `work_sheets`: `make_claimed_at timestamptz null` and `access_changed_at timestamptz null`. They are in Row, Insert and Update. They are not in `work_sheets_public`.
- New RPCs, service_role only:
  - `sheets_make_started(p_work_sheet_id uuid, p_file_id text) returns text`;
  - `sheets_access_done(p_work_sheet_id uuid, p_changed_at timestamptz) returns boolean`.
- Changed: `sheets_make_queue` is now volatile, with the same signature.

I added these by hand to `web/src/types/database.ts`, on top of p1-foundation's merged file. Please regenerate under the lock.

### Commands run and real output (round 2)

```
$ python spec/spec.py
ok: 113 tables, 1593 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2514 schema tests
```

Edge functions under the Node shim (CI runs real deno), and tsc with the Deno declarations:
```
$ node t22shim/run.mjs sheets-make handler.test.ts
12 passed, 0 failed (12 tests)
$ node t22shim/run.mjs sync-sheets handler.test.ts
9 passed, 0 failed (9 tests)
$ tsc -p t22tsc/tsconfig.json
tsc_rc=0
```

Web gates (`web/`, merged tree):
```
typecheck_rc=0
$ eslint            lint_rc=0
$ prettier --check .   All matched files use Prettier code style!
pnpm test           Test Files  90 passed (90)   Tests  1226 passed (1226)   test_rc=0
pnpm build          ✓ Compiled successfully in 11.9s   build_rc=0
```

**pgTAP, while building.** This run was on kdb-t22, brought up from the merged tree. The one later fix (the jsonb brackets in `sheets_ingest`) was applied by re-running that function's definition. The full run on a fresh up is below.
```
$ kdb.sh test t22 … sheets/01_sheets.test.sql
kdb summary: files=1 tests=114 failed_files=0
```

**Mutants.** There were 4, each a one-line `create or replace` on kdb-t22 against `sheets/01`, then restored from the migration:

| Mutant | Result |
|---|---|
| M1 `sheets.file_in_use` always false (H-1) | caught: not ok 81, 83, 84 (and 3 more) |
| M2 `sheets_ingest` never marks rows removed (M-1/QA-4) | caught: not ok 67, 68, 69 (9 in all) |
| M3 `fill_day` leaves an update when no good row is left | caught: not ok 74, 76 |
| M4 `sheets.clean_choice` does nothing (QA-3) | caught: not ok 96, 97, 99 (8 in all) |

**pgTAP, full run** on a fresh kdb of the merged tree:
- `kdb.sh reset t22`: `kdb kdb-t22 ready: 67 migrations`.
- Then `timeout 2700 kdb.sh all t22`. These tests all came from kdb:
```
ok delivery/01_cron.test.sql plan=36 ok=36 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=35 ok=35 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2514 ok=2514 not_ok=0 errors=0
ok sheets/01_sheets.test.sql plan=114 ok=114 not_ok=0 errors=0
ok triggers/joiner_setup.test.sql plan=187 ok=187 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=104 tests=11565 failed_files=1
```
The only failure is the known kdb stand-in gap (`auth/session_check` #10).

After the full run I added one comment block (round 2 contents) to the migration's header. It is outside every function and changes nothing that runs.

`kdb.sh down t22`: `removed kdb-t22`.

### git status --short (round 2, unstaged on top of the staged merge)

The p1-foundation merge is staged and not committed. Paths it changed alone are not listed. `MM` means the merge changed the path and so did I.

```
MM docs/05-data-model.generated.md
MM docs/06-role-data-sheets-and-kpis.generated.md
 M orchestration/reports/P1-T22-build.md
MM spec/schema.json
MM spec/schema.sql
MM spec/spec.py
 M supabase/functions/_shared/fixtures/sheets/google_permissions.json
 M supabase/functions/_shared/fixtures/sheets/make_job.json
 M supabase/functions/_shared/fixtures/sheets/sync_job.json
 M supabase/functions/sheets-make/google.ts
 M supabase/functions/sheets-make/handler.test.ts
 M supabase/functions/sheets-make/handler.ts
 M supabase/functions/sheets-make/index.ts
 M supabase/functions/sheets-make/plan.ts
 M supabase/functions/sync-sheets/handler.test.ts
 M supabase/functions/sync-sheets/handler.ts
 M supabase/functions/sync-sheets/index.ts
 M supabase/migrations/20261224500000_07_sheets.sql
MM supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/sheets/01_sheets.test.sql
 M web/e2e/f28-people-sheets.spec.ts
 M web/src/app/(app)/home/_components/MySheetCard.test.tsx
 M web/src/app/(app)/home/_components/MySheetCard.tsx
 M web/src/app/(app)/people/_components/SheetProgress.actions.ts
 M web/src/app/(app)/people/_components/SheetProgress.test.tsx
 M web/src/app/(app)/people/_components/SheetProgress.tsx
 M web/src/app/(app)/people/_components/SheetStep.schema.ts
 M web/src/app/(app)/people/_components/SheetStep.test.tsx
MM web/src/types/database.ts
```

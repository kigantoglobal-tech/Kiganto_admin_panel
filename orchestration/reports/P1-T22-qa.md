# P1-T22 QA review (first review): each person's Google Sheet (fixtures only)

Reviewer: QA. Worktree `admin_panel-p1-t22`, branch p1-t22, head 6819885. I judged only the P1-T22 changes: commit bc5bb5b on top of eb1f9fa, plus the merge 6819885, which brings in only P1-T21's e2e fix and its security report.

What I did not do:
- I ran nothing remote and made no live calls.
- I read no `.env*` file.
- I did not touch the shared Supabase stack.
- I did not run `supabase gen types` or local e2e.
- I made no commits.

## Verdict in one line

The database logic, the edge functions and the web gates are sound and green. But the new e2e `f28-people-sheets.spec.ts` will fail in CI, and three Medium defects need a fix round. **FAIL.**

## Commands run and real output

All pgTAP ran on my private kdb (`kdb.sh up t22q`, 65 migrations, then `timeout 2700 kdb.sh all t22q`). It was removed at the end (`removed kdb-t22q`).
```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=103 tests=11474 failed_files=1
```
Only the known kdb stand-in gap failed (`auth/session_check` #10). Every other file passed, including `sheets/01_sheets` (71/71) and the pinned-count files.

Spec check:
```
$ python spec/spec.py
ok: 113 tables, 1590 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2511 schema tests
$ git status --short        # (empty: the generated files are in sync)
```

Edge functions, under the Node shim (my copy of the builder's shim) and tsc with the Deno declarations:
```
sheets-make: 8 passed, 0 failed (8 tests)
sync-sheets: 6 passed, 0 failed (6 tests)
tsc_rc=0
```

Web gates (`pnpm` in `web/`, on head 6819885, after the `SheetProgress.actions.ts` fix):
```
=== typecheck rc=0
=== lint rc=0
=== format:check rc=0
=== test rc=0      Test Files 88 passed (88), Tests 1196 passed (1196)
=== build rc=0     ✓ Compiled successfully in 11.7s
```

**Mutants (4, mine, on kdb).** Each was applied with `create or replace` from `pg_get_functiondef`, run against `sheets/01_sheets.test.sql`, then restored. After the restore: 71/71.

| Mutant | Change | Result |
|---|---|---|
| M1 `fill_day` | `submitted_at = coalesce(du.submitted_at, p_now)` becomes `submitted_at = p_now` (a later run stamps the time again) | **survived** (QA-5) |
| M2 `guard_work_sheet_columns` | a required template column may be turned off | caught (#54, #58, #62) |
| M3 `make_work_sheet` | `or my_role() = 'hr'` becomes `or true` | caught (#28, #29) |
| M4 `sheets_make_queue` | readers `manager or hr` becomes everyone | caught (#33) |

**The builder's 4 mutants** (backdating, money accepts "4,2k", required column off at step 5, the status guard) are well chosen and their output is plausible. M1 is the strongest L-2 check. I did not re-run them: speed rule 3 allows 4 mutants per review, and I spent mine on other rules.

Probes (kdb, one rolled-back transaction, built on the test's own setup): see the findings and the sync-sheets section.

## Acceptance criteria (BUILD_PLAN P1-T22)

| Criterion | Result | Evidence |
|---|---|---|
| HR creates an Ads employee with "HR, now"; a sheet record with 11 columns exists and the make call is recorded | Met in the database and the edge function. **The e2e for it fails** (QA-1) | pgTAP 21-23 and 32-37; edge test 3 |
| A fixture read with one row "4,2k" in Spend leaves 1 good row and 1 red cell, visible to the person and HR | Met in the database (pgTAP 38-43) and on Home. In the progress panel the red cell reads **"empty"**, not what was typed (QA-2) | probe P4; e2e test 3 expects "4,2k" |
| The good row fills that day's daily update | Met | pgTAP 44-46 |
| HR adds a column and the next run writes it | Met | pgTAP 51-61; edge test (column M) |
| The person cannot read another person's rows (RLS) | Met | pgTAP 47-49 |
| Nothing is ever deleted in the sheet | Met | pgTAP 5 and 65; `assertNoDelete`; exit patches the permission to reader |
| P1-T15 security L-2: submitted_at is the sync's own time | Met. A cell's time is never used (pgTAP 44; builder's M1) | the "keeps its first submitted_at" half is not really tested (QA-5) |

**Left for live Google:**
- the real Drive and Sheets answers;
- the service account and the folder id (Q-42);
- quotas (QA-8);
- whether a linked sheet is shared with the service account.

## Findings

### QA-1 High (the CI e2e fails): the radio label in `f28-people-sheets.spec.ts` does not exist
- The spec, line 256, does `panel.getByRole("radio", { name: /HR, now/ }).check()`.
- After the merge with P1-T21 round 2, the radio reads "HR makes it: the sheet is made when the person is created" (`SheetStep.tsx`). No control in `web/src` is named "HR, now" (grep).
- Test 1 times out. Tests 2 and 3 then skip, because `sheetId === ""`.
- Since the e2e is the merge gate, CI goes red.
- **Fix:** use `/HR makes it/` and typecheck it. Then fix QA-2 too, or test 3 fails next.

### QA-2 Medium: a red cell's typed value is never stored, so the progress panel shows "empty"
- `sheets_ingest` keeps a value only for cells that pass the checks. For a failing cell, `cells` has no key. Probe P4: the "4,2k" row's `cells` has no `spend`.
- `SheetRows` therefore shows the red Spend cell as "empty" plus the reason. But the cell is not empty in the sheet, which goes against G-10's intent (show what is there, and missing as missing).
- The unit test hides this. `SheetProgress.test.tsx` feeds `spend: "4,2k"` into `cells`, a shape the database never produces.
- e2e test 3 expects `toContainText("4,2k")`, so it would fail once QA-1 is fixed.
- **Fix, either of:**
  - store the raw text of failing cells, for example as `errors[].raw`, cut to about 60 characters, and show it. The person and HR can already see it in the sheet.
  - or show "not readable" instead of "empty", and align the unit fixture and the e2e with the real contract.

### QA-3 Medium: changing the role or department after step 5 is saved makes Create fail
- The trigger `sheets_joiner_step` checks the choice again only when `sheet_link`, `sheet_columns` or `sheet_template_id` change. It does not run when `role` or `department_id` change.
- At Create, `sheets.start` runs `check_choice` against the new template. An `off` key that template lacks (or a custom name it already has) raises 22023, and the whole Create rolls back.
- Probe P5:
  - J4 is saved as Performance ads with `{"off": ["cpr"]}`;
  - HR moves it to `social_media` (`dept_changed 1`);
  - `create_joiner` then returns **22023**, with the message "Required columns cannot be turned off".
- The same happens when the Business Head or Founder approves, under P1-T21 round 2's approval-first flow.
- The UI drops the stale keys only from its own state on load. They stay in the database until HR clicks "Save the sheet columns" again.
- **Fix, either of:**
  - add `role` and `department_id` to the trigger's change test, and drop unknown `off` keys there;
  - or have `sheets.start` ignore `off` keys the template lacks, and suffix clashing custom names, instead of raising.

### QA-4 Medium: a row removed or cleared in the sheet keeps counting in that day's update
- Rows not read any more stay `ok` with their `daily_update_id`. `fill_day` runs only for days whose rows changed in this read.
- Probe P2: a read without row 2 returns `changed 0`, and row 2 stays `ok` and still fills the update. The update still says "Launched the winter campaign", with spend 420000 paise.
- Real case: a person deletes a duplicate row. Spend, hours and results stay doubled, and they feed the KPIs.
- A related case (read from the code at line 740, not probed): a row whose date moves to another day.
  - The old day is passed to `fill_day` again.
  - If no `ok` row is left on that day, `fill_day` returns early.
  - The old update then keeps the moved row's text and numbers.
- Nothing has to be deleted to fix this. Mark rows that are absent from a full read with a status such as `removed` (spec `work_sheet_rows.status` is text "ok or invalid", so update the spec comment, G-03). Then fill their days again. When no good row is left, clear the fields the sheet wrote (it owns that update).
- **Severity to confirm:** the build report lists this as decision 8, so the architect may accept it. The KPI double count is why I rate it Medium.

### QA-5 Low (test gap): "the update keeps its first submitted_at" cannot fail
- Test 66 compares `submitted_at = now()`. The whole file is one transaction, so a later run that stamps the time again gives the same `now()`. Mutant M1 survived.
- **Fix:** before the later ingest, set the update's `submitted_at` to a fixed earlier time (as the owner), then check it is unchanged.

### QA-6 Low: a panel edit of an update the sheet filled is overwritten without notice
- Probe P3:
  - the person edits the sheet-filled update in the panel ("Typed in the panel by the person", 1 row);
  - the next read with a changed row for that day sets `completed` back to the sheet text.
- The rule "a panel update is never overwritten" holds only for updates no sheet row points to.
- **Suggest either:**
  - the daily update form shows a sheet-filled update as read only, with "From your Google Sheet: edit the sheet";
  - or `fill_day` stops when the update was edited after its last fill.

### QA-7 Low (live only): a make that fails part way creates a new spreadsheet on every retry
- The order in `makeOne` is: `createSpreadsheet` first, then `batchUpdate`, `valuesWrite` and `share`.
- If any later step fails, `sheets_make_done` records only the error, and the file id is lost. Examples: a 429, or a share to an address Google refuses.
- The next 15-minute run then makes another file.
- The system never deletes, so a lasting failure leaves 96 orphan files a day in the shared drive. The alert fires after 3 tries, but the retries go on.
- **Cheap guard:** pass the new file id on failure and keep it on the pending sheet, so the retry carries on with that file. Optionally stop retrying after N tries.

### QA-8 Low (live only): the read quota per user
- One run makes 2 reads per sheet, one after another, through one service account.
- Google Sheets has a per-user-per-project read quota (60 per minute by default, as I know it) besides the 300 per minute per project. docs/08 cites only the project figure.
- Past about 30 sheets, a run would get `rate_limited (429)`, which counts towards `work_sheet_sync_failed`.
- Check this against Google's current quota page before go-live. Possible fixes:
  - pace the reads;
  - or skip `spreadsheets.get` when `row_id_col` and the tab title are known.

### QA-9 Low (UI): step 5 is saved apart from the panel's autosave
- The column choices and the link are saved only by "Save the sheet columns". There is no "not saved" marker, and P1-T21's "close saves pending changes" does not cover them.
- If HR pastes a link but does not click Save, Create makes a new sheet instead.
- Also: the "No sheet" text says "HR can still make a sheet later from their progress". But no UI calls `start_work_sheet`: the progress view shows only "No sheet: they use the panel forms."
- **Fix:** either add the button, or drop the promise.

## The questions in the brief

### Sheet columns per role
They match docs/06 and spec.py.
- The generated docs/06 section lists all 19 templates.
- pgTAP checks the seeded count (19) and the Ads template's 11 labels in order.
- `sheet_template_rows()` is the same source as the seed.

The three G rules:
- **G-08:** rupees in the sheet. `check_cell` money turns ₹, Rs, INR, Indian and Western grouping into `(n*100)::bigint` with numeric maths. Negatives, "4,2k" and 1e5 are refused. More than 2 decimals is refused. Money is shown with `formatRupees` (paise).
- **G-09:** "today" for cell checks and `fill_day` is `work.local_date(now())` (IST). Dates are read with `FORMATTED_STRING` and the column format `yyyy-mm-dd`; DD/MM/YYYY is also accepted. Times are shown with `formatDateTime`.
- **G-10:** "Not read yet", "No rows read yet", "Status not known", and a red reason for each cell. The exception is QA-2's "empty" for a red cell.

### sync-sheets
- **Edits:** upsert on (sheet, row id), only when a field changed. The old and new days are both filled again.
- **New rows:** get a uuid in the hidden column. A repeated or malformed id gets a new one (edge test).
- **Deleted rows:** QA-4.
- **Bad values:** fixed plain messages, never the cell's value.
- **Idempotency (probe P1):** a second identical read returns `{"rows": 2, "changed": 0, "invalid": 1, "days_filled": 0}`, adds 0 `audit_log` rows, and makes no Google write (`batchUpdate` and `valuesWrite` skip empty lists). Only `last_synced_at` changes, and one more `sync_runs` row is written. **Idempotent.**
  - Note: one `sync_runs` row per sheet per run is about 19,000 rows a day for 200 people; a retention rule may be needed later.
- **Conflict with app-side edits:** a panel update is left alone when no sheet row points to it (pgTAP 66). A panel edit of a sheet-filled update is overwritten (QA-6).

**The two known limits:**
- **Sorting.** Low.
  - When only the visible range is sorted, row ids are permuted.
  - But the set of rows read is the same, and both the old and the new days are filled again. The daily totals stay right; only row identity and history are lost.
  - No cheap guard exists: protecting the id column does not stop a range sort. A row checksum is the real fix, later.
- **Brand dropdown not refreshed.** Low.
  - Validation is `strict:false`, and the database accepts any of the person's current brands. A new brand is accepted but shows Google's warning triangle.
  - Sending the rule again on every run costs one write per sheet per run, and that adds to the quota concern in QA-8.
  - The cheap version: send it again only when the choices change. That needs a stored hash (a new column, G-03). It can wait.

### The pinned counts
None of these is weakened:
- rules 15 to 18 (`01_engine_shape`, `07_rule_values`, `qa_p1t13_probes`);
- jobs 9 to 10 (`01_cron`, where the new row is pinned exactly: name, schedule, command and active; also `qa_p1t12_probes` #68).

Each one moves by exactly what this task adds, and the full lists are still compared. `page.test.tsx` gains only a mock beside the GetStarted mock.

### spec.py
- The 4 new @sys columns are spec first and match the migration: `make_requested_at` timestamptz null, `sync_failures` int not null default 0, `row_id_col` int null, `sheet_col` int null.
- `alert_rules.json` adds the `sync_failures` input.
- `00_spec_columns` goes from 2506 to 2511 (5 more checks).
- Regeneration leaves no diff.

### database.ts (read by hand against the migration)
**No mismatch.**
- Row, Insert and Update for `work_sheets` and `work_sheet_columns`:
  - `make_requested_at: string | null`, optional on insert;
  - `sync_failures: number`, required in Row and optional on insert (it has a default);
  - `row_id_col: number | null`;
  - `sheet_col: number | null`.
- The `work_sheets_public` view gains the same three columns, in the file's view style.
- The 9 RPCs: their argument names, which are optional (have defaults), their return types (timestamptz and uuid as string, int as number, jsonb as Json, text as string) and the no-argument form `Record<PropertyKey, never>` all match the SQL.
- `sheets.*` is not exposed, so it is rightly absent.
- A regeneration under the lock is still worth one short period to confirm the bytes.

### UI
- **SheetStep:**
  - native radios, checkboxes and select;
  - every input has a label;
  - the remove buttons are named "Remove the column X";
  - required columns are disabled and say ", required";
  - a preview table with a caption;
  - status in `aria-live`, errors in `role="alert"`;
  - empty, loading, error and no-template states.
- **SheetProgress:**
  - loading, error and no-sheet states;
  - tables with captions and `scope`;
  - turn on and off buttons named by column;
  - the Add a column form is named.
- **MySheetCard:**
  - nothing for someone without a sheet, which is also the no-access case (RLS);
  - NotLoaded on error;
  - the external link says "(opens in a new tab)".
- **Sentence case:** throughout, no emoji, lucide icons.
- **The fix:** the one-line `SheetProgress.actions.ts` change (`ROWS_SHOWN` is now module-private) is in the commit, and the build passes.

### e2e f28
It covers the main path (HR, now, then a red cell on Home, then HR adds a column, which goes to M), with axe checks on step 5 and Home. It passes typecheck, lint and format. But it will fail: QA-1, then QA-2.

### ci.yml
The two deno steps are right:
- they cover all files of both functions and the fixture helper;
- `--allow-read` is limited to `../_shared/fixtures/sheets` (the only file read; the RSA key is made in memory);
- there is no network and no env;
- they use the same setup-deno v2.x as the others.

`supabase/config.jsonc` sets `verify_jwt: false` for both functions, as for dispatch and digest. Both handlers refuse any call without a fresh signature (edge test 1).

## Outside the write paths (builder flagged; acceptable)
- `spec/spec.py` and the generated files (G-03).
- The joiner panel, Progress and home page edits are small.
- `config.jsonc` and `ci.yml`.
- `database.ts`.
- The pinned-count tests and `page.test.tsx`.

## Asked of the fix round
- **Must:**
  - QA-1 (the e2e label);
  - QA-2 (red cell value, or wording, plus the unit fixture and the e2e);
  - QA-3 (Create blocked after a role or department change).
- **Should:**
  - QA-4, or an architect decision to accept it;
  - QA-5 (one test).
- **Can be routed:** QA-6 to QA-9.

FAIL

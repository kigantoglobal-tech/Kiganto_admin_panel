# P5-SHEETS build: Google Sheets connected live (Q-49, F28)

Branch p5-sheets, 28 December 2026, with p5-design (b132d9e9) merged in.

## Design

1. A connected file has any number of tabs; a tab holds one of 43 kinds: the 41 import templates, daily updates and blockers. The kinds stand in `spec/spec.py` (`sheet_kinds`); no kind has code of its own beyond the people's roles, daily updates and the keys below.
2. The checks are the import's own functions (`import_columns`, `import_cell`, `import_ref`, `import_row_problems`), so a sheet and a file follow the same rules.
3. Speed: Google's notice (`files.watch`, a new one each day) has the file read at once; every file is also read every minute, and every 12 seconds while somebody writes. The panel relies on the reading, the notice makes it quicker. An Apps Script was not taken: somebody would have to paste and allow one in every sheet.
4. A row gets its hidden id before it is saved. Only cells that changed since both sides last agreed are written.
5. The same cell changed on both sides: the panel's value stays and the row says so. The panel's changes go back; our own writing is not read as a change.
6. Every record is written as the person the tab acts for (role and claims of their session), under row security, guards, history and messages of the panel. Only that person can press Take over.
7. A row deleted in the sheet is marked; the record stays (G-02). A row that names something not there yet waits and is tried again.
8. A tab stops with a reason: heading gone or twice, a column for secrets, person left or other role, shared too widely, more than 5,000 rows.
9. The first take-over is quiet (requests that wait for a decision, and alerts, still go). Rows that waited in it stay part of it while unchanged.
10. States: `panel_state` in the sheet, the page `/admin/google-sheets`, `sync_runs`, two alert rules.

## Files

- `supabase/migrations/20261229000000_52_sheets.sql`, `20261229022000_52_sheets_live.sql` (sorts after p5-live)
- `supabase/functions/sync-sheets/`, `supabase/functions/sheets-webhook/`
- `web/src/app/(app)/admin/google-sheets/`, `web/e2e/f28-google-sheets.spec.ts`
- `supabase/tests/sheets/01_live.test.sql`, `02_all_kinds.test.sql`
- `templates/sheets/` and `spec/sheet_kinds.*` (generated), docs 02, 04, 08, 11, 12, `docs/training/google-sheets.md`

Shared functions changed in place (each stops the migration when its line is not found): `private.import_nk`, `import_ref`, `import_ref_missing` (a task by key, a website by domain, a social account by handle; for files too), `private.work_client_issue_assigned` (a file load no longer tells issue owners one by one), `threads.notify` (silent while `kiganto.quiet` is on), `audit.log_row_change`, `excluded_tables`, `ignored_columns`, `secret_columns`, `alerts.rule_tables`, `alerts.knows_already`. The CSV import leaves out `panel_state` and `panel_id`.

## Decisions taken, for the user to confirm

- **Daily updates in the name of somebody else.** A sheet that acts for a person hands in the updates of the people below them, each in the name of the person in the row. The panel lets only the author do that. Whoever can edit the sheet can therefore write a colleague's update; the audit log shows the sheet.
- **Roles** are not given or changed through a live sheet of people.
- **Whoever wrote an issue into a sheet:** the person the tab acts for is told too, because somebody else typed it.

## Optional columns added to the templates (the plain CSV headings keep working)

See `templates/sheets/README.md`: `client_issues` status, responded_at, resolved_at; `tasks` status, deliverable_url, blocked_reason, blocked_needed_from, cancelled_reason (and `key`, filled by the panel); `calls` status, held_at, decisions, next_action, next_follow_up_at; `opportunities` stage, next_action, next_action_due_on, follow_up_on, lost_reason; and `proposals`, `projects`, `milestones`, `seo_keywords`, `studio_items`, `requisitions`, `content_items`.

## Results

All on the final tree, with p5-design (b132d9e9) in it.

```
kdb summary: files=222 tests=19945 failed_files=3          (every file, fresh database)
  auth/session_check #10            known gap of the stand-in
  alerts/15_live #2                 not from this branch, see below
  delivery/08_job_time_limit #2     not from this branch, see below
sheets/01_live 117/117, sheets/02_all_kinds 56/56
functions (Node shim; Deno runs in CI): sync-sheets 17/17, sheets-webhook 3/3, import handler and templates 41/41; strict tsc clean
web: typecheck and format clean, lint 0 errors (6 warnings, none in files of this branch)
pnpm test: 4581 of 4585 passed. Three of the four failures were mine and are fixed; the files they are in and those of the
  page were run again (86/86), not the whole suite. The fourth is lib/enums.test.ts: database.ts has to be made again.
```

**Mutants (4 of 4 caught):** the sheet overwrites the panel's newer value; writing without the person's role; anybody's daily update; anybody presses Take over.

**The function against the real test database, with a made-up Google:**
- paste the link, look, choose, check, take over, somebody types an issue of low severity: alert `client_issue_raised` open; the owner, the Business Head and the Founder told; the audit log says `Google Sheet "Client work", tab client_issues`;
- sorting, a copied row, a change in the panel going back, nothing to do afterwards;
- a fictional company (the go-live files): 238 rows in 14 tabs, the tabs in the wrong order, all saved in one run; the next runs changed nothing. The first four people were entered before, as docs/12 part 9 says;
- 200 client issues: 2.0 seconds in the database.

That company load found a fault that is fixed: rows that had to wait during the take-over were saved later like live changes (messages sent, leading roles refused).

**Two failures between branches on p5-design (not changed here):**
- `alerts/15_live` #2: `client_report_not_sent` and `integration_stale` read `client_report_deliveries` and `notifications` since p5-brevo; `alerts.rule_tables` or `rule_tables_by_time` of p5-live needs lines for them;
- `delivery/08_job_time_limit` #2: the jobs `kiganto-live` and `kiganto-job-history` of p5-live lack the time limit that p5-glue asks of every job.

**Not run:** the browser test (`f28-google-sheets.spec.ts` is written, typed and linted; GitHub runs it), Deno, any call to Google.

## Left

1. `web/src/types/database.ts` made again (coordinator); until then the page reads its tables through `untyped()`.
2. The two failures above.
3. The user's Google set-up (docs/12 part 11) and a trial with a real sheet on staging.
4. A sheet of 5,000 rows was tried with the function alone, not with the database. At 200 rows in 2 seconds the first take-over needs about a minute, over two runs.
5. An independent review: this work writes records in the name of a person (`sheet_rows_take`), which the role pins of P1-T07 now allow for exactly two functions.

## Cannot be proven without the user's Google account

Google was played by `sync-sheets/fixtures.ts`, written after the public reference; nothing was recorded. Open: how soon a notice comes for a cell edit; whether Google accepts a `supabase.co` address for notices (if not, reading every minute stays); whether an Editor sees who a file is shared with, on which `people_private` and `people_costs` depend; the real limits; the look of the state column.

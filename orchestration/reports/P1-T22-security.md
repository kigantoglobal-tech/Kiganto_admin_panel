# P1-T22 security review (first review): each person's Google Sheet (fixtures only)

Reviewer: security. Worktree `admin_panel-p1-t22`, branch p1-t22, head 6819885. Scope: the P1-T22 commit bc5bb5b (`git diff eb1f9fa..HEAD` without the p1-t21 merge). Nothing was committed and nothing remote was called. No `.env*` was read and the shared Supabase stack was not touched. All database work ran on my own kdb (`kdb-t22s`), which is now removed.

## Verdict

One High: a linked sheet can point at a file that another person's sheet already uses. Once LIVE_CALLS is on, that shares a colleague's sheet with the new person as a writer, and its rows land on the wrong person's record. There are also three Mediums and five Lows. Verdict: FAIL.

## Findings

### H-1 (High): one Google file can belong to two people, so person B gets write access to A's sheet and A's rows land on B's record

- **Where:**
  - `sheets.start` and `sheets.check_choice` (link check);
  - `sheets_joiner_step` (step ⑤ link);
  - `public.start_work_sheet`.
- **What is missing:** the only check on a link is its form (`sheets.file_id_of`). There is no unique index on `work_sheets.google_file_id` (core schema: only `(person_id) where status <> 'archived'`), and no function checks whether the file id is already in use.
- **Probe** (kdb, rolled back):
  1. HR makes employee 10's sheet, and `sheets_make_done` records file `fileOfPersonA…`.
  2. HR then runs `start_work_sheet(<sales exec 06>, 'hr', null, 'https://docs.google.com/spreadsheets/d/fileOfPersonA…/edit')`.
  3. Result:
     ```
     b_ws  e17d7c64-…            (accepted)
     sheets_make_queue: linked_file = fileOfPersonA0000000000001 | writer = farhan.test@… | readers = [esha.test@…, kavya.test@…]
     work_sheets with that file:  …0010 created | …0006 pending
     ```
- **What happens once LIVE_CALLS=1:**
  - `sheets-make` shares employee 10's sheet with the sales exec as writer, and with the sales exec's manager as reader. Neither may see employee 10's daily work (docs/04 §7, "the same people get the same access in Google").
  - Every read then ingests the same rows into both people's `work_sheet_rows` and fills both people's daily updates and `dept_fields`, which feed the KPIs.
  - The sales exec can now edit what counts as employee 10's daily update.
  - The same happens when HR links the sheet of someone who left (archived).
- **How likely:** HR sees every person's sheet link in the progress panel, so one wrong paste in step ⑤ or "Add a sheet" is enough. There is no confirmation and no database guard (G-04).
- **Fix:**
  - Add a unique partial index on `work_sheets (google_file_id) where google_file_id is not null`. Cover archived sheets too, or check them in `sheets.start`.
  - In `check_choice` / `sheets.start`, refuse a link whose file id is already on any `work_sheets` row, with a plain 22023 message.
  - Make `sheets_make_done` refuse a `p_file_id` that another sheet already has.
  - Add a pgTAP assertion for each.

### M-1 (Medium): rows that leave the sheet keep counting, so moving or re-typing a row double counts the daily update and KPIs

- **What happens:** `sheets.fill_day` sums every `status = 'ok'` row of the day, including rows that are no longer in the sheet. Rows are never marked as gone (decision 8). As a result:
  - a row the person deletes still counts;
  - a row the person moves (delete and re-type, or cut and paste visible cells only) is counted twice;
  - the person has no way to remove a wrong row.
- **Probe** (kdb): read 1 has one row X for day D. Read 2 has the row removed. Read 3 has the same content under a new id Y.
  ```
  read 1:  completed "Demo Foods: Posted reel"  dept_fields {"created": 1, "published": 2, "scheduled": 1}
  read 3:  completed "Demo Foods: Posted reel\nDemo Foods: Posted reel"  dept_fields {"created": 2, "published": 4, "scheduled": 2}
  rows_in_db 2, ok_rows 2
  ```
  Brand hours in `daily_update_items` are doubled the same way.
- **Sorting the visible columns only (the builder's known limit):**
  - The hidden ids stay in place while the content moves between them. That stays inside the person's own sheet: the conflict key is `(work_sheet_id, row_key)`, and the sheet id comes from the database queue, never from the sheet. So it cannot reach another person's record.
  - If the sorted range contains blank rows, a blank row ends up holding an old id. That id is no longer read, so its old content stays in the database. Meanwhile the content gets a new id elsewhere. The result is the same double count as above.
- **Fix:** stamp `read_at` (or a `last_seen_run`) on every row in the read. Then do one of these:
  - leave rows that are not in the latest read out of `fill_day`;
  - or set them to a status such as `gone`, using an update and never a delete.

  Then refill the days those rows belonged to. Protecting the `_row_id` column in the sheet (a protected range, editors the service account only) would also stop hand edits of the ids.

### M-2 (Medium): a failure after `files.create` makes a new spreadsheet on every retry, and concurrent runs make duplicates

- **What happens:** `makeOne` creates the file first, then the batchUpdate, the header and the shares. If any later step fails, `sheets_make_done` records the error, and the file id is not kept. Every run (each `request_make`, and `sync-sheets` every 15 minutes) then creates another file.
- **Likely triggers:**
  - a reader or writer address that is not a Google account (Drive refuses with `sendNotificationEmail=false`);
  - an exited HR mailbox;
  - a rate limit.
- **Probe** (Node shim, scratch test `t22s_probe/orphan.test.ts`, with the permissions call answered with `400 invalidSharingRequest`):
  ```
  runs=3 drive_creates=3 errors=["bad_request invalidSharingRequest (400)", … x3]
  ```
- **What it costs:** about 96 orphan files per day per failing person in the shared drive. Each orphan carries the person's brand list (the validation lists) and may already be shared with the person as writer.
- **The concurrency side:**
  - `sheets_make_queue` does not claim jobs.
  - `request_make` fires one `sheets-make` call per request, and `sync-sheets` runs the same queue.
  - So two HR Creates a few seconds apart, or a Create near :03/:18/:33/:48, make the same pending sheet twice. The second `sheets_make_done` returns `skipped`, and its file is left shared.
- **Fix:**
  - Record the file id as soon as `files.create` returns (a `sheets_make_started(id, file_id)` RPC), and retry on that file.
  - Claim jobs in the queue (`for update skip locked` plus a claimed-at stamp).

### M-3 (Medium): reader access in Google is never moved, so former managers and HR who left keep reading

- **What happens:** sharing is done once, at make. docs/04 §7 says: "When a manager changes, sheets-make moves the reader permission at the next run." Nothing does this:
  - a manager who moves on keeps reader access;
  - an HR person who left keeps reader access;
  - a new manager never gets access;
  - when the person's `work_email` changes, the old address stays a writer. On exit, `makeReader` downgrades only the current address.
- **Fix:** on each sync, compare the file's permissions with the expected set (person writer, manager and current HR readers). Downgrade a writer, or remove the reader role of someone who is no longer entitled. A permission downgrade is not a data delete, but keep "never remove" if the architect prefers it, and record the choice. Add the missing readers. At least track this as a TODO before LIVE_CALLS=1.

### L-1 (Low): Google recipients are not limited to the company domain, and a linked sheet's own sharing is not checked

- **Recipients:**
  - `sheets_make_queue` takes `people.work_email` as it is. The allowed-domain check exists only on the joiner draft (`setup.domain_allowed`); `people.work_email` has no domain check of its own.
  - Suggestion: filter the writer and readers with `setup.domain_allowed`, and refuse anything but `type: "user"` in `share`. `share` already uses only `type: "user"`, and no `anyone` or `domain` permission or link sharing is created anywhere.
- **Linked sheets:**
  - A linked sheet keeps whatever sharing it had, possibly "anyone with the link".
  - The make then writes the person's brand and project names into its validation lists.
  - Suggestion: read its permissions and refuse to link when `anyone` or `domain` sharing is on.

### L-2 (Low): the shared drive's membership and the folder setting (TODO Q-42)

- **Shared drive:** files made in the shared drive inherit its members. The build report's "Live Google" steps should say that the shared drive "People sheets" has the service account as its only member, plus at most the Founder and HR as managers by decision. Otherwise every drive member reads every person's sheet.
- **Folder:** `sheets.folder_id()` accepts any id-shaped `settings.people_sheets_folder`, which the Portal Admin sets. It is used only as `parents=[…]` with `supportsAllDrives`. That is acceptable as the safe Q-42 default: nothing is made until the setting is set. Pinning the drive id (checking that the folder's `driveId` is the expected shared drive) would be a later hardening.

### L-3 (Low): the service account key is fetched even when LIVE_CALLS is off

- **What happens:** `runMake` and `runSync` call `sheets_credentials()` whenever the queue is not empty. Only after that do they ask `google(creds)`, which returns null without LIVE_CALLS. So the private key travels from Vault to the function on every run, even on local and preview setups.
- **Handling is otherwise sound:**
  - the key is never logged or returned;
  - errors are reduced to `<name>_failed`, sanitized Google codes, or `error`;
  - `sheets_credentials` is service_role only (probe: authenticated gets `42501 permission denied`).
- **Suggestion:** check `live` before fetching the credentials.

### L-4 (Low): two access rules have no test (2 of 4 mutants survived)

| Mutant (one line, on kdb) | `sheets/01_sheets` + `rls/21_people` |
|---|---|
| M1 `make_work_sheet`: drop `v_person = me and` (anyone may make any joiner sheet) | caught (#28) |
| M2 `sheets_make_queue`: drop `auth_hooks.person_has_access(x.id)` (people who left get shared) | **survived** |
| M3 `guard_work_sheet_columns`: drop `new.maps_to := null` (HR points a custom column at the daily update) | caught (#52) |
| M4 `start_work_sheet`: drop the `my_role() = 'hr'` check (anyone starts a sheet for anyone) | **survived** |

The code is right today: my probe got `42501 Only HR adds a Google Sheet for someone` for the Portal Admin. Add assertions for start_work_sheet called by a non-HR caller, and for the readers list leaving out people without access.

### L-5 (Low): HR can give a custom column a key that `fill_day` reads by name

- **What happens:** `guard_work_sheet_columns` keeps an HR-given `col_key` when it fits `^[a-z][a-z0-9_]{0,39}$` and is free. `fill_day` reads the keys `hours`, `work`, `brand` and `blockers` by name, not by `maps_to`.
- **Effect:** on a template without one of these keys, HR could add a custom `hours` column. It would feed `daily_update_items.hours` without the 24-hour check, which depends on `maps_to`. This is HR-only, so Low.
- **Fix:** always assign `c_<n>` to custom columns, or key `fill_day` on `maps_to`.

### Checked and sound

- **Migration RLS:**
  - No new table was added, and no delete policy exists.
  - The existing policies hold: `work_sheets` insert and update are HR only; `work_sheet_columns` insert and update are HR only; `work_sheet_rows` insert and update are `false`; rows are selected only when both the sheet and the person are visible.
  - The new columns get a column-level select grant, and the Portal Admin never sees the link (`work_sheets_hidden`).
  - The `sheets` schema is owner only (`revoke all … from public`), and every `sheets.*` function is revoked from authenticated and service_role.
  - Every definer function sets `search_path = public, pg_temp`, and `call_edge_function` uses `pg_catalog, pg_temp`.
  - The 7 edge RPCs are service_role only (pinned by pgTAP; probe: `sheets_ingest` as a person gets 42501).
  - `call_edge_function` and `schedule_kiganto_jobs` differ from P1-T07's and P1-T20's bodies only by the two allowlist names and the one cron line (checked by diffing the function bodies).
- **Sheet write-back:**
  - The sheet is chosen from the database queue by its stored file id, and the conflict key is `(work_sheet_id, row_key)`. So a person cannot write rows for another person by editing hidden ids; a crafted id only creates or overwrites their own row.
  - Brand ids resolve only within the person's own `sheets.choices`.
  - A `submitted_at` cell is ignored: `submitted_at` is the run's `now()`, kept on later runs, and `is_late` is derived from it (pgTAP 44 and 66; builder mutant M1).
  - Dates are checked to be no later than today and no earlier than 2020. Daily updates have no closed period in this schema, and the panel allows the same past days, so this matches the panel.
  - Updates typed in the panel are not overwritten.
  - Money is bigint paise, and no float is used.
  - Every Google write uses `valueInputOption: RAW`, so no formula is injected into the sheet.
- **Edge auth:**
  - `verify_jwt: false` is replaced by P1-T07's `refuseUnlessCron`: POST only, an HMAC-SHA256 of `t.<function name>` (so a signature for `sync-sheets` is refused by `sheets-make`), at most 60 s old with 30 s of skew, and a secret of at least 32 characters, else everything is refused.
  - The comparison is constant-time: both values are hashed with SHA-256, then XOR-ed.
  - An unsigned call gets 401 and a wrong method gets 405 (edge tests).
- **LIVE_CALLS:** `google()` returns null unless `LIVE_CALLS === "1"`, and nothing is sent (edge test 2). The client refuses DELETE and any `delete*` or `cutPaste` batch request.
- **Errors:**
  - Google failures are stored as `name reason (status)`, with the reason reduced to letters and underscores.
  - `sheets_sync_failed` sanitizes again.
  - No body, token or cell is logged or stored.
  - Alert text has counts, names and codes only.
- **Web (G-05):**
  - `SheetStep.actions.ts`, `SheetProgress.actions.ts` and `MySheetCard.actions.ts` use `createClient()` from `@/lib/supabase/server` (the signed-in user), and none of them holds a service key.
  - Inputs are checked with zod `strictObject`, and `col_key`, order and source come from the database guard.
  - Posting the actions directly gains nothing: RLS and the definer RPCs check the caller again (probes: a team lead's `make_work_sheet` for another person and the Portal Admin's `start_work_sheet` both got 42501).
  - Links are drawn only for `https://docs.google.com/spreadsheets/d/…`, with `rel="noopener noreferrer"`.
- **Ticking "Create my Google Sheet" by hand:**
  - It is not harmful. Probe: after the person ticked it, the sheet stayed `pending` with no make asked for, `make_work_sheet()` still worked, and `work_sheet_not_made` keys off `make_requested_at`, not the step.
  - The only effect is a get-started item shown as done too early, which is a UX matter (the builder's note on `SELF_TICKING_STEPS`).
- **`made_by`:**
  - It is the HR person who filled the joiner sheet (`created_by`), also when a Business Head or Founder approval sets `person_id`, and it falls back to the caller.
  - It is attribution only: no policy or function grants anything on `made_by`.
  - `request_make` keeps a `made_by` that is already set (`coalesce`), so the joiner's own click records the joiner.

### Information for QA and integrations

With the `drive.file` scope, Drive `permissions.create` on a **linked** file that the app did not create is expected to be refused. Linked sheets may then fail at the share step on every run (with M-2's retry loop, though without creating new files). Worth checking on staging before relying on linking.

## Commands and results

pgTAP, full suite on a fresh kdb of head 6819885 (`kdb.sh up t22s` printed `kdb kdb-t22s ready: 65 migrations`, then `timeout 2700 kdb.sh all t22s`):
```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=103 tests=11474 failed_files=1
```
The only failure is the known kdb stand-in gap (`auth/session_check` #10). The other 102 files pass.

Edge functions under the Node shim (`t22shim/run.mjs`, as in the build report):
```
sheets-make handler.test.ts   8 passed, 0 failed (8 tests)
sync-sheets handler.test.ts   6 passed, 0 failed (6 tests)
probe orphan.test.ts          runs=3 drive_creates=3 (M-2)
```

Probes (kdb, each rolled back; files under `scratchpad/t22s_probe/probe1.sql` and `probe3.sql`): H-1, M-1, the hand-ticked step, the custom column guard, and the non-HR and person calls. The outputs are quoted above.

Mutants: 4, applied with `create or replace` and restored afterwards; see L-4. After the restore: `ok sheets/01_sheets.test.sql plan=71 ok=71`, `ok rls/21_people.test.sql plan=83 ok=83`.

`kdb.sh down t22s`: `removed kdb-t22s`.

FAIL

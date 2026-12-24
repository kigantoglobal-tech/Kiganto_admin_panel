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

## Round 2 re-check (combined)

Reviewer: one combined QA and security re-check (speed rule 2). Worktree `admin_panel-p1-t22`, branch p1-t22, head 57a8a8c (PR #25).

Scope:
- I judged the round 2 commit, `git diff ea8d9a1..57a8a8c`.
- The merge ea8d9a1 changes nothing beyond the T22 side. `git diff --name-only 1a86cbe ea8d9a1` lists exactly the files that the T22 side changed since the merge base.
- Round 2 edited the unmerged migration `20261224500000_07_sheets.sql` in place. That is allowed, because the migration is not on p1-foundation.

What I did not do:
- I committed nothing and called nothing remote.
- I read no `.env*` file.
- I did not touch the shared stack and ran no local e2e.

All database work ran on my own kdb (`kdb-t22r`), which is now removed.

### Verdict

Every finding of the first reviews is fixed on the path it was reported on, H-1 included, and no High is left.

One new Medium (N-1) applies only once LIVE_CALLS=1. sync-sheets reads whichever tab is first. Since the M-1 fix, a tab that the person moves to the front makes a single read mark every row removed and reset every daily update the sheet filled.

The rest are Lows. **PASS**, with N-1 to be fixed before LIVE_CALLS=1.

### Security

| Finding | Status | Evidence (kdb-t22r probes, each in a rolled-back transaction unless noted) |
|---|---|---|
| H-1 one file, two people | **Fixed** | Person 10's sheet is made on file F (`make_started` kept, then `make_done` made). Then every path tries F for someone else:<br>- `start_work_sheet` (HR): 22023 "already someone's sheet";<br>- `sheets.start` called directly as owner: 22023;<br>- step ⑤ insert and update of `joiner_setups.sheet_link`: 22023;<br>- `sheets_make_started` and `sheets_make_done` on another pending sheet: `refused`, and the sheet stays `pending none make: file_in_use`;<br>- a linked sheet's `make_done` with a different file: `refused`;<br>- HR's direct `update work_sheets set google_file_id/url/linked_existing`: the guard keeps `none false`;<br>- HR's direct insert with F: stored as `null pending linked=false`;<br>- the sheet of someone who left (archived), linked to person 09: 22023.<br>Variants:<br>- surrounding spaces, `#gid=0`, `?usp=sharing` and `/copy`: 22023 in use;<br>- a tab or newline around the link, `DOCS.`, `/u/0/d/` and `%2F`: 22023 not a Sheets link;<br>- the upper-case variant is accepted as a different file. That is correct, because Drive file ids are case-sensitive, so the upper-case id names another (or no) file.<br>The unique index is the backstop (pgTAP 23505). |
| M-1 removed rows keep counting | **Fixed** | Day D1, Spend 4,200, `submitted_at` set 30 h back. Then:<br>- **delete and retype** (X gone, Y with the same content): `removed 1`, D1 stays `420000 sub=00:09`, no double, first `submitted_at` kept;<br>- **moved to D2:** D1 becomes `nospend sub=null hrs=null compl=null` and D2 becomes `420000`;<br>- **last row removed** (empty read): D2 goes back to not submitted;<br>- **the row comes back:** counted again;<br>- the person's own panel update on D3 is never taken (`days_filled 0`).<br>**Partial read:** see N-1 and N-2. |
| M-2 duplicate spreadsheets | **Fixed** | Rows were committed in my kdb, with two real sessions:<br>- A held its claim open for 6 s, and B got `0 job(s) in 395 ms` without blocking;<br>- after A committed, B got 0 (the lease);<br>- **lease expired mid-make:** A kept F1 and the lease expired. B was handed `file_id` F1. A's `make_done` gave `made` and B's gave `skipped`. One file.<br>- **Three failing runs:** shim test "a share Google refuses, three runs": `files.create` once, protections `[2, 0, 0]`. |
| M-3 reader access never moved | **Fixed** | Probes:<br>- **manager change** 09 to 03: the sheet is marked, and access is `writer jai, readers [chitra, kavya]` (old manager out);<br>- `sheets_access_done` with an older stamp: null (kept); with its own stamp: true;<br>- **old work email:** the writer becomes the new address. The shim test removes the old address;<br>- **HR leaving** by status: kavya is no longer a reader;<br>- **HR exit_on passing** since the last read (set with triggers off, as a day passing would): the queue marks it, and kavya is out;<br>- **the person's own exit_on passing:** `writer null`, and the person is kept as a reader;<br>- a person **promoted to HR** by update: marked.<br>**DELETE** goes only to `drive/v3/files/<id>/permissions/<id>?supportsAllDrives=true` (anchored `PERMISSION_URL`). The only caller is `removePermission`. A path-escaping id is refused (shim test). Nothing PATCHes or trashes a file.<br>**Nobody outside the allowed set is added:** `planAccess` adds only the set the database gives. That set is filtered by `setup.domain_allowed` and access. Probe: with gmail addresses, `writer null` and no gmail reader. Owners, organizers, the service account, drive members and non-user permissions are never touched (shim test, and my mutant M4). |
| L-1 | Fixed | `readers_of` and `writer_of` filter by domain and access. A null writer means nothing is made (`writer_email_not_allowed`, shim: 0 calls). The second half (linked sheets with `anyone` sharing) is routed in the build report. |
| L-3 | Fixed | With LIVE_CALLS off, the queue and `sheets_credentials` are not called (shim asserts `[0, 0, 0, 0]` and `[0, 0, 0]`). `live` is `LIVE_CALLS === "1"` in both `index.ts`. |
| L-4 | Fixed | pgTAP: start_work_sheet by the Portal Admin and by the person gets 42501, and an HR person who left is not a reader. |
| L-5 | Fixed | HR asks for the keys `hours`, `work`, `brand`, `blockers` and `date` with `maps_to = daily_update_items.hours`, and gets `c_11` to `c_15` with `maps_to=null`. An update cannot change the key or target. |

**New findings**

- **N-1 (Medium, live only): sync-sheets reads and writes the first tab, whatever it is.**
  - **What happens:** `syncOne` takes `(await api.sheets(id))[0]`. If the person moves another tab (say "Notes") to the front, the next run treats it as the daily sheet.
  - **Shim probe** (`planSync` on such a grid):
    ```
    header cells overwritten in the Notes tab: 12 ('Notes'!A1 … 'Notes'!K1 'Notes'!L1)
    row ids written over column L of the Notes tab: 'Notes'!L2 'Notes'!L3
    rows handed to sheets_ingest: 2
    ```
    The overwriting of the other tab's header and column L dates from round 1; nobody caught it then. It goes against docs/08 "nothing is ever deleted in a sheet".
  - **Database probe:** since round 2, the same read marks every real row removed and resets every daily update the sheet filled:
    ```
    R7 wrong tab read: {"rows": 2, "changed": 2, "invalid": 2, "removed": 2, "days_filled": 2}
    D1 after R7 | nospend sub=null late=false hrs=null compl=null
    D2 after R7 | nospend sub=null late=false hrs=null compl=null
    ```
    When the tab goes back, the days are filled again with `submitted_at` = that run and `is_late` derived again (`sub=06:09 late=true`). The original times are lost.
  - **Fix:**
    - keep the Daily work tab's `sheetId` from the make (spec first, G-03) and read only that tab. If it has gone, use `sheets_sync_failed('tab_missing')`;
    - or at least refuse the read when `_row_id` is not at `row_id_col`;
    - and as a safety valve, do not mark rows removed when a read finds none of the known row ids.
  - Add this to the LIVE_CALLS=1 checklist if it is not fixed in this PR.
- **N-2 (Low): the 5,000-row guard cannot fire.**
  - The read range is `A1:ZZ5001`, so a grid has at most 5,000 data rows, and `grid.length - 1 > MAX_ROWS` never holds (shim: a full read gives "5000 rows, no too_many_rows").
  - Rows below sheet row 5,001 are silently not read. Since round 2, rows pushed down there (new rows inserted at the top, or a long-lived sheet) are marked removed.
  - **Fix:** read `A1:ZZ5002` so the guard can fire.
- **N-3 (Low, live only): a reconcile that keeps failing is never alerted.**
  - `reconcileAccess` runs after `sheets_ingest`, which resets `sync_failures` to 0, so the catch's `sheets_sync_failed` sets it back to 1 each run. The sheet flaps between created and sync_error, and `work_sheet_sync_failed` (at 3) never fires.
  - The build report's own staging note expects Drive to refuse permission changes on linked files under `drive.file`. A former manager would then keep access with no alert.
  - **Fix:** count access failures on their own (or reconcile before ingest), and alert.
- **N-4 (Low, fails closed): a new HR person who is inserted is not marked.**
  - The trigger is `after update` only. A new HR person inserted by Create is not marked on existing sheets (probe: "not marked"). New sheets do list them (`readers_of` includes them).
  - They get reader access only when something later changes on that sheet or on them, for example onboarding to active.
  - This is less access, not more. Mark every sheet on insert of an HR person.
- **N-5 (Low, test gap): the newer-change guard is untested.** Mutant M3 (drop `access_changed_at <= p_changed_at` in `sheets_access_done`) survived. The code is right (probe: an older stamp returns null). Add one assertion: a change after the stamp stays marked.
- **Info:** a run whose lease expired before it kept its file gets `refused`, and its error `make_done` clears `make_claimed_at` while the newer run is still making (probe: "claimed=f", then a third claim gets `file_id` F2). That run carries on with the same file, so no extra spreadsheet is made beyond the first run's one orphan. It needs a make longer than 10 minutes, past the edge wall-clock limit, so it is not reachable today.

### QA

| Finding | Status | Evidence |
|---|---|---|
| QA-1 e2e labels | **Fixed** | I checked every locator in `f28-people-sheets.spec.ts` against the merged panel:<br>- the labels "Work email", "Full name", "Role", "Department", "Manager" and "Joining date" (exact; the `*` is aria-hidden);<br>- the steps `1`–`8` from `JOINER_STEPS`;<br>- the radio "HR makes it: the sheet is made when the person is created" (the only radio whose name starts with "HR makes it": the Review line is text, not a radio);<br>- "Header row preview", `[data-progress]`, "Rows read", `[data-cell-error]`, "Add a column", "Written by the next read", "My Google Sheet" and `you typed`.<br>The spec is in `tsc` (`**/*.ts`) and passes eslint and prettier. Not run locally (speed rule); CI is the gate. |
| QA-2 red cell shown empty | **Fixed** | `errors[].raw` (60 characters, only when not empty); pgTAP shows `"raw": "4,2k"`. SheetProgress shows `raw` in the red cell, and MySheetCard adds `(you typed "4,2k")`. The unit fixtures use the real shape. |
| QA-3 role or department change after step ⑤ | **Fixed** for the reported case | Probe, Ads with `cpr` off plus "Reels", moved to Social media: `{"off": [], "custom": [{"label": "Reels (own)", …}]}`. pgTAP covers Create and the approval. Residual: Q-1 below. |
| QA-4 | **Fixed** | See M-1. |
| QA-5 | **Fixed** | The test now sets `submitted_at` to 3 hours earlier before the read. My probe confirms that a delete and retype keeps the first stamp. |
| QA-6 to QA-9 | Routed (build report) | Unchanged. QA-7 is now bounded by M-2. |

**New findings**

- **Q-1 (Low, residual of QA-3): a role or department with no sheet template refuses the change.**
  - Probe:
    - HR saves an Ads employee with `cpr` off;
    - moving the department to `sales`, or the role to `finance` (no template), gives **22023 "Required columns cannot be turned off"**;
    - choosing "No sheet" first does not help.
  - **Cause:** `clean_choice` returns the choice unchanged when the template is null, and `check_choice` then judges the off keys against no template.
  - Step ⑤ then shows "no template" and has no Save button, so HR must switch the role back, turn the column on and save first.
  - Roles without a template: the heads, finance, the founder, the Portal Admin, and employees outside the 7 departments.
  - **Fix (one line):** with no template, drop `off`, either in `clean_choice` or by skipping the off-key check in `check_choice`.
- **Q-2 (Low, wording): the Review step still says the sheet is not made.**
  - The Review step reads "HR makes it (noted on the sheet; making it from Kiganto OS is not available yet)" (`JoinerSetupPanel.tsx:1638`, also the joiner line at 1640). Create now makes the record and asks for the make.
  - **Fix:** say what Create does.
- **Info:** a row removed and then restored is filled again with that run's `submitted_at`, so its `is_late` is derived again. This follows the G-10 rule (a day with no row is not submitted).

### Mutants (4, on kdb-t22r or a scratch copy of the functions, each restored)

| Mutant | Result |
|---|---|
| M1 `sheets_make_queue`: the lease condition becomes `true` | caught: not ok 34 |
| M2 `sheets.after_people_access`: the HR branch becomes `if false` | caught: not ok 113 |
| M3 `sheets_access_done`: drop `and access_changed_at <= p_changed_at` | **survived** (N-5) |
| M4 `planAccess`: drop `\|\| !MANAGED_ROLES.has(p.role)` (owners and organizers managed) | caught: "planAccess: the service account, drive members and other kinds of permission are never touched" |

### Commands and output

pgTAP, full suite on a fresh kdb of 57a8a8c:
- `kdb.sh up t22r <worktree>` printed `kdb kdb-t22r ready: 67 migrations`.
- Then `timeout 2700 kdb.sh all t22r <worktree>`, before any probe or mutant:
```
ok delivery/01_cron.test.sql plan=36 ok=36 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=35 ok=35 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2514 ok=2514 not_ok=0 errors=0
ok sheets/01_sheets.test.sql plan=114 ok=114 not_ok=0 errors=0
ok triggers/joiner_setup.test.sql plan=187 ok=187 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=104 tests=11565 failed_files=1
```
The only failure is the known kdb stand-in gap (`auth/session_check` #10).

Edge functions, under the Node shim (copy of `t22shim`) and tsc with the Deno declarations:
```
sheets-make handler.test.ts   12 passed, 0 failed (12 tests)
sync-sheets handler.test.ts    9 passed, 0 failed (9 tests)
tsc_rc=0
```

Web (`web/`, 57a8a8c):
```
=== typecheck rc=0
=== lint rc=0
=== format:check rc=0     All matched files use Prettier code style!
=== test rc=0             Test Files 90 passed (90)   Tests 1226 passed (1226)
eslint e2e/f28-people-sheets.spec.ts rc=0; prettier --check: All matched files use Prettier code style!
```

Spec:
```
$ python spec/spec.py
ok: 113 tables, 1593 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2514 schema tests
$ git status --short        # (empty)
```

Probe files are in the scratchpad's `t22r/` folder:
- `probe1.sql` (H-1);
- `probe2.sql` and `probe2b.sql` (M-1, M-3);
- `probe3.sql` (QA-3, L-5);
- `m2.sh` (M-2, two sessions);
- `mut.sh`;
- `tabprobe/tab.test.ts` (N-1, N-2).

`kdb.sh down t22r`: `removed kdb-t22r`.

PASS

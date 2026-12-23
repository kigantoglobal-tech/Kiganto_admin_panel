# P1-T15 build report, round 1

Task: daily updates and weekly summaries (docs/02 F10): `/updates` (my update, the team view,
HR's status-only view), `/updates/weekly`, remarks on each update and summary, and an optional reason
when a remark is reopened. Worktree `admin_panel-p1-t15`, branch p1-t15 (from p1-t14 79f98a6).

## Merge state (staged, not committed)

`git merge --no-commit p1-foundation` (MERGE_HEAD e10886a) merged cleanly. It brought P1-T10's
`web/src/components/threads/**`, the nav changes and others. Nothing is committed. `web/src/types/database.ts`
was regenerated after a reset (not hand-merged).

## Changed files

Inside the write paths:
- `web/src/app/(app)/updates/page.tsx` (new): `/updates`, with three views. `?view=mine` is my
  update; `?date=` picks an earlier day (60 days back at most, never a future day). `?view=team`
  is the team board; `?from=` and `?dept=` filter it. `?view=status` is HR's board. `?update=<id>`
  shows one update.
- `web/src/app/(app)/updates/weekly/page.tsx` (new): `/updates/weekly`. It has the Team Lead's form
  (`?dept=`, `?week=` for a late summary), the 6-week board and `?summary=<id>`.
- `web/src/app/(app)/updates/actions.ts` (new): `saveDailyUpdate` and `saveWeeklySummary`. Each acts
  as the signed-in person and calls `requireMe()`.
- `web/src/app/(app)/updates/_components/{DailyUpdateForm,TeamBoard,UpdateView,WeeklySummaryForm}.tsx`
  (new).
- `web/src/app/(app)/updates/_lib/{access,board,data,dates,errors,schema}.ts` and `updates-lib.test.ts`
  (new; 16 unit tests).
- `web/e2e/f10-updates.spec.ts` (new).

Database (a new migration and its test; no merged migration was edited, no spec change):
- `supabase/migrations/20261223175000_07_updates.sql` (new).
- `supabase/tests/triggers/work_updates.test.sql` (new, 68 tests).

Outside the write paths. These were needed, and are listed here per G-01:
- `web/src/components/threads/model.ts`: nouns, the "place" line and the Go to link for the
  `daily_update` and `department_summary` record types. Without them a remark on an update would go
  to "/".
- `web/src/components/threads/Composer.tsx` and `Conversation.tsx`: the optional reopen reason (see
  Decisions).
- `web/src/lib/nav.ts` and `nav.test.ts`: `/updates` is shown to HR again, for HR's own update and
  the status-only view. `threads.pages()` still keeps the page remarks of 'updates' from HR. This
  reverses the P1-T10 round 2 choice, so the coordinator should confirm it.
- `web/src/types/database.ts`: regenerated (+10 lines: the two board functions).

## What was done

### Database (07_updates)
- **A. Due times.** `work.daily_update_due(day)` reads `settings.daily_update_cutoff` and falls back
  to 19:00 (TODO Q-11). `work.weekly_summary_due(week_start)` reads `settings.weekly_summary_due`
  and falls back to Monday 11:00. Both use `work.time_zone()` (G-09). They are definer and stable,
  and only authenticated and service_role may execute them.
- **B. `work_daily_updates_flow` on daily_updates** (BEFORE INSERT OR UPDATE; it sorts after
  `_stamp_actor` and after 05c's `guard_daily_updates`). For signed-in callers:
  - D1: a future `work_date` (IST) is refused with 22023. This closes P1-T04b security L-4 for this
    table.
  - D2: `person_id` never changes, and `work_date` never changes once submitted (42501). The content
    stays editable.
  - `submitted_at` is the database's time of the first submission. This is the same rule as 05c.

  For authenticated callers and service_role:
  - D3: `is_late = submitted_at > work.daily_update_due(work_date)`. It is null while unsubmitted and
    frozen once submitted.

  Owner code (seeds and tests) keeps the values it writes.
- **C. `work_department_summaries_flow` on department_summaries.** 05c has no guard for this table.
  For signed-in callers:
  - W1: `week_start` is a Monday, and not after this week's Monday (22023).
  - W2: the department never changes, and the week never changes once submitted (42501).
  - W3: `submitted_at` is set to `now()` on the first submission and `submitted_by` to
    `current_person_id()`. Both are frozen after that.

  For authenticated callers and service_role:
  - W4: `is_late` is derived against `weekly_summary_due`.
- **D. Remarks (G-15).** `threads.record_types()` gains `daily_update` and `department_summary`.
  `threads.record_facts` gains their branches:
  - daily update: label "Name · daily update DD Mon", the owner is the author, `/updates`;
  - weekly summary: label "Department · weekly summary DD Mon", the owner is the submitter or else
    the lead, `/updates/weekly`.

  Both functions are replaced with the same signature, attributes and grants. Who reads the remarks
  was already decided by `private.can_read_record_content`: the author, their line and the top
  roles, never HR.
- **E. `public.daily_update_board(from, to, department)`** is security invoker. It returns one row
  per person per day, for people with `daily_update_required` whom the caller may see
  (`can_see_person_work`, or HR). The status is one of:
  - submitted or late;
  - `not_due` (before joining or creation, or after exit);
  - `off` (not `work.is_working_day`; the note carries the holiday name);
  - `leave` (approved leave, or on_leave);
  - `due` (today, before the cut-off);
  - `missing`.

  The range is at most 31 days and the end is clamped to today. A signed-out caller gets no rows.
- **F. `public.weekly_summary_board(weeks)`** is security invoker. It covers departments led by a
  Team Lead that pass `can_see_department_summary`. The status is submitted, late, due or missing,
  with `can_write = can_lead_department`.
- HR's status-only reach already existed (03_rls_work: column grants, `daily_updates_public` and
  `daily_update_status`), so nothing was added for it.

### How it composes with P1-T04b (05c, not merged)
The two triggers write the same `submitted_at` and `is_late` from the same setting, so they agree.
07 adds D1–D3 and the whole department_summaries flow.

The composition was tested on a scratch tree: this worktree, plus p1-t04b's 05c and 05d, plus the
seed three-way merged with p1-t04b's (no conflicts). Results are under "Commands run".
- `work_updates.test.sql` passes 68/68 with 05c present.
- **Two tests in p1-t04b's `rls/28_column_guards.test.sql` (#5 and #6) will fail after both
  merge.** They insert an update for `current_date + 1` (a future day). That is the exact case L-4
  asked to close, and 07 now refuses it (22023). When 04b and 15 meet, those two cases should move
  to an earlier day. I did not edit 04b's test (another branch).
- `rls/27_column_guards.test.sql` #94 (the alert owner's acknowledge returns 42501) also fails on
  that scratch tree. 07 touches no alerts object; the only mention is the copied read-only
  `record_facts` branch. So I believe it is a 05c × foundation interaction (P1-T13 alerts round 2),
  not P1-T15. I did not prove this with a run without 07.

### Frontend

**/updates, my update** (everyone but the Portal Admin)
- The form has five fields from F10: completed, in progress, pending, blocker or "No blocker", and
  tomorrow. It also shows the department's own fields from `departments.daily_update_fields`, which
  are saved to `dept_fields`; malformed definitions are left out.
- Buttons are "Submit update" and "Keep as draft", then "Save changes" once submitted.
- Submitting requires completed, tomorrow, and either a blocker or "No blocker".
- A status line shows "Submitted / Submitted late <time>", "Not submitted yet. It is due today", or
  "Update not submitted".
- The update has its own ThreadBadge.
- A "Your last 7 days" list links to each day, so a late update can be filed for a past working day.
- What was typed is kept after an error. The database's messages are mapped to plain words
  (`errors.ts`).

**/updates, team view**
- Shown to the Founder, the BH, the DMH, the OH, the Head of Sales, Team Leads, and anyone with
  direct reports. The Founder and the BH, who are exempt, open on it.
- It shows people × days, with earlier and later weeks and a department filter.
- Each cell carries a lucide icon and words: "Submitted 6:00 pm", "Submitted late <date, time>",
  **"Update not submitted"**, "Due today", "On leave", the holiday name or "Not a working day", or
  "Not due". Each cell has an accessible name: "Person, day: status".
- A submitted cell links to `?update=<id>`, which shows the content and the update's own
  ThreadBadge. Each submitted cell also has its own ThreadBadge (`data-remark-anchor` set).
- A summary line reads "n submitted, n late, n updates not submitted".

**/updates, HR's status view** ("Submitted or missing")
- The same board, with no links, no badges and no content.
- `?update=<id>` gives HR "This update is not available". The content check is
  `can_see_daily_update` in the database.

**Steering note (P1-T09 security R2-I1)**
- Under the page remarks bar: "Page remarks are read by everyone who opens Updates. To talk about one
  person's update, use the remark button on that update."
- The update view repeats who reads an update's remarks.

**/updates/weekly** (Team Lead and above; others get a NoAccess panel)
- The form has six fields: milestones, deliverables, client issues, blockers, next priorities and
  decisions needed. It is shown for each department the person leads (`can_write`), with a week
  picker for late filing.
- The 6-week board covers departments × weeks.
- `?summary=<id>` shows the detail and its ThreadBadge.

All pages call `requireMe()` (the require-me scan test passes). They have empty, error and no-access
states, sentence case, no emoji, and accessible names.

## Decisions
1. **Optional reopen reason.** Reopen now asks "Reason for reopening (optional)". After `moveThread(...,
   'reopened')` succeeds, a non-empty reason is posted as an ordinary message in the remark: "Reason
   for reopening: …". There is no schema change, and the reason is visible to everyone who reads the
   remark. Leaving it empty reopens as before.
2. **HR on /updates.** HR gets the menu entry and the status-only view, and writes its own update (HR
   is not exempt in the seed). HR still has no page remarks on /updates (`threads.pages()`
   unchanged). This needs the coordinator's confirmation.
3. **The team view excludes the viewer's own row.** My own days are on the "mine" view.
4. **`created_at` counts as the start of due days**, along with `joined_on`. Days before a person
   existed are not due, so a new hire does not show a column of "missing".

## Open points (for the coordinator)
- **Cut-off source mismatch.** `is_late` uses `settings.daily_update_cutoff` and
  `settings.weekly_summary_due` (spec and 05c). The alert rules `daily_update_missing` and
  `weekly_summary_missing` read `alert_rules.params`. Both default to 19:00 and Monday 11:00, but
  changing one without the other makes "late" and "missing" disagree.
- **The `daily_update_reminder` notification** (TODO(P1-T15) in the alert rule) is not built. It needs
  a cron job (P1-T12's area).
- **`daily_update_items`** (per-task, per-brand and hours lines) are not in this round's UI.
- **The spec comment** on `threads.record_type` does not list the two new record types. Changing it
  means a spec and schema-test change, so I left it alone.
- **28_column_guards #5 and #6** need a non-future day once 04b and 15 both merge (above).
- **27_column_guards #94** fails on the 05c-plus-foundation scratch tree; it looks unrelated to 15
  (above).
- **TODO(Q-11)**: the 19:00 cut-off fallback. **TODO(Q-12)**: who is exempt and the working days come
  from the existing helpers, which I did not change.

## Commands run and real output

### pgTAP on kdb (`kdb-p1t15`, built from this worktree; all migrations and seeds)
```
$ bash $K test p1t15 $W triggers/work_updates.test.sql
ok triggers/work_updates.test.sql plan=68 ok=68 not_ok=0 errors=0
kdb summary: files=1 tests=68 failed_files=0

$ bash $K test p1t15 $W rls/01_grants rls/02_policy_shape rls/03_policy_shape_t04 threads/02_visibility alerts/* schema/00_spec_columns
ok rls/01_grants.test.sql plan=30 ok=30 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok threads/02_visibility.test.sql plan=26 ok=26 not_ok=0 errors=0
ok alerts/01_engine_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok alerts/02_task_rules.test.sql plan=35 ok=35 not_ok=0 errors=0
ok alerts/03_audit_ignore.test.sql plan=13 ok=13 not_ok=0 errors=0
ok alerts/04_update_rules.test.sql plan=31 ok=31 not_ok=0 errors=0
ok alerts/05_other_rules.test.sql plan=47 ok=47 not_ok=0 errors=0
ok alerts/06_lifecycle.test.sql plan=51 ok=51 not_ok=0 errors=0
ok alerts/07_rule_values.test.sql plan=44 ok=44 not_ok=0 errors=0
ok alerts/90_no_hidden_text.test.sql plan=9 ok=9 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2477 ok=2477 not_ok=0 errors=0
kdb summary: files=13 tests=2848 failed_files=0

$ bash $K test p1t15 $W threads/01_shape rls/15_work rls/24_security_r2 helpers/00_search_path imports/imports threads/03_policies threads/07_badges
ok threads/01_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok rls/15_work.test.sql plan=78 ok=78 not_ok=0 errors=0
ok rls/24_security_r2.test.sql plan=115 ok=115 not_ok=0 errors=0
ok helpers/00_search_path.test.sql plan=9 ok=9 not_ok=0 errors=0
ok imports/imports.test.sql plan=89 ok=89 not_ok=0 errors=0
ok threads/03_policies.test.sql plan=32 ok=32 not_ok=0 errors=0
ok threads/07_badges.test.sql plan=14 ok=14 not_ok=0 errors=0
kdb summary: files=5 tests=259 failed_files=0      (the last 5; the first 2 printed in an earlier, time-limited call)
```

### Full suite on kdb (`kdb.sh all`, fresh `up` of the final tree)
The `all` run was started on a fresh `up` of this worktree (`kdb kdb-p1t15 ready: 36 migrations`).
My outer `timeout 1500` stopped it after 47 of the 58 files, before it printed its summary line, because
rls/90_perf takes about 8 minutes on this busy machine. I ran the other 11 files right after, on the same
database, with `kdb.sh test`. So the evidence is two summary blocks, not one `all` line:
```
$ bash $K all p1t15 $W          (47 of 58 files before my timeout)
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it        <- the known stand-in gap
every other file: ok   (46 files; 4597 ok, 1 not ok in all 47)

$ bash $K test p1t15 $W threads/06..11 triggers/audit triggers/audit_hardening triggers/qa_p1t05_probes triggers/work_tasks triggers/work_updates
ok threads/06_attachments_realtime.test.sql plan=20 ok=20 not_ok=0 errors=0
ok threads/07_badges.test.sql plan=14 ok=14 not_ok=0 errors=0
ok threads/08_claims.test.sql plan=15 ok=15 not_ok=0 errors=0
ok threads/09_sessions.test.sql plan=9 ok=9 not_ok=0 errors=0
ok threads/10_security_r2.test.sql plan=31 ok=31 not_ok=0 errors=0
ok threads/11_qa_r2.test.sql plan=15 ok=15 not_ok=0 errors=0
ok triggers/audit.test.sql plan=90 ok=90 not_ok=0 errors=0
ok triggers/audit_hardening.test.sql plan=55 ok=55 not_ok=0 errors=0
ok triggers/qa_p1t05_probes.test.sql plan=32 ok=32 not_ok=0 errors=0
ok triggers/work_tasks.test.sql plan=77 ok=77 not_ok=0 errors=0
ok triggers/work_updates.test.sql plan=68 ok=68 not_ok=0 errors=0
kdb summary: files=11 tests=426 failed_files=0
```
Total: 58 of 58 files, 5023 tests passed. The only failure is the known stand-in gap
`auth/session_check.test.sql` #10. No SQL changed after this run. The later edits were web-only: two
cell markups, a form key and the spec's fixture SQL. The kdb container has been removed
(`removed kdb-p1t15`).

### Composition with P1-T04b (kdb, scratch tree = this worktree + p1-t04b 05c and 05d + merged seed)
```
kdb kdb-p1t15 ready: 38 migrations from .../scratchpad/t15_compose
ok triggers/work_updates.test.sql plan=68 ok=68 not_ok=0 errors=0
FAIL rls/28_column_guards.test.sql plan=31 ok=29 not_ok=2 errors=0
not ok 5 - an unsubmitted draft is not late (is_late is not the author's to set)
#         have: NULL
#         want: 1 null null
not ok 6 - submitting tomorrow's update today: submitted now, on time
#         have: NULL
#         want: 1 true false
FAIL rls/27_column_guards.test.sql plan=103 ok=102 not_ok=1 errors=0
not ok 94 - L-5: the alert's owner never re-points its record or owner; it acknowledges it
#         have: 42501 42501 42501
#         want: 42501 42501 1
kdb summary: files=3 tests=202 failed_files=2
```
The first seed attempt with foundation's seed failed under 05c's `guard_account_manager`
("brands.account_manager_id: names only an Account Manager"). That is why the seed was merged with
p1-t04b's.

### Types (shared stack, lock period 15:20:38Z to 15:23:49Z, after a reset from this worktree)
```
Applying migration 20261223175000_07_updates.sql...
Finished supabase db reset on branch p1-t15.
reset rc=0
gen rc=0 lines=5506
released 15:23:49Z
$ git diff --stat web/src/types/database.ts
 web/src/types/database.ts | 10 ++++++++++
```

### e2e (shared stack, CI-like: `CI=1`, so build then `pnpm start`)
Period 1, 16:03:57Z to about 16:16Z:
```
== reset 16:03:58Z
reset exit=0
auth health: 200
env lengths: url=22 pub=46 db=54 pw=35; url is http://127.0.0.1:54321
== e2e 16:10:35Z
e2e exit=1
  ✓  1 [chromium] › e2e\f08-tasks.spec.ts:247:3 › F8 tasks › assign, acknowledge, submit, changes requested, approve; first_pass; the assignee cannot move due_at (1.4m)
  ✘  2 [chromium] › e2e\f10-updates.spec.ts:264:3 › F10 daily updates › submit today and late; ... (3.7s)
  1 failed
  1 passed (4.8m)
== cleanup check 16:15:40Z
e2e15 daily updates: 0 / auth users: 0 / identities: 0 / linked people: 0 / fixture people left: 0
```
The f10 failure was in the spec's own fixture SQL: `generate_series(date, date, integer) does not
exist`. It is fixed with an interval step, checked on kdb ("2026-12-22 2026-12-21"). I also made one
page fix in the same round: the form's key no longer changes on submit, so the "Update submitted."
status stays visible after the page refreshes.

Periods 2 and 3 (f10 only, after the fixes):
Run 2 (period 16:57:31Z to 17:08:22Z, f10 only). Steps 1–2 and the future-day refusal passed. Then axe on the team
view failed with `label-content-name-mismatch` (serious): the cell links' `aria-label`
("Open the update: …, Submitted, 6:00 pm") did not contain their visible text. Fix: no `aria-label`.
The visible text is kept, with a screen-reader-only prefix ("Open the update: Name, Tue 22 Dec: ").
The same change went into the weekly board. The cleanup in that run also failed:
`people_manager_id_fkey`. The worker fixture stays as an audit actor and still pointed at the lead,
so `unlink` now clears `manager_id` on the e2e15 fixtures first.

Run 3, period 17:18:55Z to 17:27:43Z, after a reset from this worktree:
```
== reset 17:18:56Z
reset exit=0
auth health: 200
env lengths: url=22 pub=46 db=54 pw=35; url is http://127.0.0.1:54321
== e2e 17:24:20Z
$ CI=1 pnpm e2e e2e/f10-updates.spec.ts --retries=0 --workers=1
e2e exit=0
  ✓  1 [chromium] › e2e10-updates.spec.ts:266:3 › F10 daily updates › submit today and late; the team view shows submitted, late and missing; HR sees status only (57.5s)
  1 passed (3.2m)
== cleanup check 17:27:39Z
e2e15 daily updates: 0
e2e15 auth users: 0
e2e15 identities: 0
e2e15 linked people: 0
e2e15 fixture people left (audit actors): 1
== done 17:27:43Z
released 17:27:43Z
```
One fixture person, the worker, stays unlinked because the append-only `audit_log` names them, as
in f08 and f-imports. f08-tasks passed in period 1 on this tree, and nothing it touches changed
after that. The test password is random per run and never printed.

After run 3: `pnpm exec prettier --check .` gives "All matched files use Prettier code style!",
`pnpm lint` exits 0, `pnpm typecheck` exits 0, and vitest on `src/app/(app)/updates` plus
`require-me.test.ts` passes 23/23. The CI-mode e2e rebuilt the app, so `pnpm build` passed again.

### Web gates
```
$ pnpm typecheck      -> next typegen && tsc --noEmit; ✓ Types generated successfully; exit=0
$ pnpm lint           -> eslint; exit=0
$ pnpm exec prettier --check .   -> first run: 2 files warned (f10 spec, updates-lib.test.ts); fixed with --write;
                                    re-check of e2e/f10-updates.spec.ts and src/app/(app)/updates: "All matched files use Prettier code style!"
$ pnpm test           -> Test Files 52 passed (52); Tests 789 passed (789); exit=0
$ pnpm build          -> ├ ◐ /updates  └ ◐ /updates/weekly ...; exit=0
```
After those gates the edits were: a `key` string in each of the two pages, the cell markup in the TeamBoard and the weekly board (for axe), and the spec's SQL and cleanup. The gates re-run after them are listed under e2e run 3.
`.next` was removed after the build and after the e2e.

### Spec check
```
$ python spec/spec.py
ok: 113 tables, 1561 columns, 73 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2477 schema tests
```

### git status --short
```
51 staged entries from the merge of p1-foundation (A/M/D, not listed), plus:
AM web/src/components/threads/Composer.tsx
AM web/src/components/threads/Conversation.tsx
AM web/src/components/threads/model.ts
MM web/src/lib/nav.test.ts
MM web/src/lib/nav.ts
 M web/src/types/database.ts
?? orchestration/reports/P1-T15-build.md
?? supabase/migrations/20261223175000_07_updates.sql
?? supabase/tests/triggers/work_updates.test.sql
?? web/e2e/f10-updates.spec.ts
?? web/src/app/(app)/updates/
```

## Acceptance criteria, each with its evidence
- [x] An author submits today's update, or a late one for a past working day, and the database
  marks it late. Evidence: the D behaviour tests in work_updates on kdb; e2e run 3, steps 1–2.
- [x] The team view shows submitted, late or "Update not submitted" per person per working day, with
  holidays and per-person working days from the helpers. Evidence: work_updates board tests (late,
  missing, leave, a holiday named, rows only on working days); e2e run 3, step 3.
- [x] HR sees the status, never the content. In the database: work_updates (42501 on the content,
  `daily_updates_public` content null, `daily_update_status` readable, the HR board). In the UI: e2e run 3,
  step 4 (no links or badges on HR's board, the content is absent, `?update=` gives "not
  available").
- [x] Weekly summaries work the same way (W1–W4, the weekly board). Evidence: work_updates weekly
  tests.
- [x] Remarks about one person's update go on that update's own remark (record_type daily_update),
  and the page shows a steering note. Evidence: work_updates remark tests (label, owner, readers
  include 01, 02, 03, 09 and 10, not 11, 12 or 13; HR's `start_thread` gets 42501); the e2e checks
  the badge on the update.
- [x] Optional reason when reopening (Composer and Conversation).
- [x] Sentence case, lucide icons, accessible names; empty, error and no-access states; axe on the
  mine, team and status views in the e2e.

The kdb container is removed at the end (`kdb.sh down p1t15`).

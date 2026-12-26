# P1-T14 QA report, round 1

Tasks and projects: `20261223170000_06_triggers_work.sql`, `/tasks`, `/tasks/new`, `/tasks/[key]`, `/projects`,
`/projects/[code]`, `f08-tasks.spec.ts`. Worktree `admin_panel-p1-t14`, branch p1-t14, head 79f98a6 (draft PR #12).
Tester: qa-tester. Nothing is committed.

## Result in short

The flow works, and the builder's report holds up. F1 to F5 behave as described. task_move, reviews, alerts
through the triggers, the recurring job, and both e2e specs work. My own 74 pgTAP tests (64 pass, 10 TODO
tests pin defects) kill 19 of 20 one-line mutants. Web gates are green.

Three defects are in the areas this task owns, so the verdict is FAIL:

- **D1.** A key that a caller sends is kept, and keys can be renamed. One 15-digit key makes every later
  insert fail, including the recurring job.
- **D2.** The step times typed on insert are kept.
- **D3.** Hand-written note events can carry any kind, values and time. History can be forged on the task
  page, and the assignee can hide its own `task_blocked` alert.

D4 to D7 are low. D8 (a hidden brand shown as "Internal") is low to medium.

## Where the results came from

- **kdb** = my private database `kdb-qa14` (`kdb.sh up qa14` from this worktree, rebuilt once before the final
  run, removed with `kdb.sh down qa14` at the end).
- **shared stack** = two lock periods, each starting with `supabase db reset` from this worktree.
- The full `supabase test db` and the full e2e suite run in CI at merge. Locally only the files listed below ran.

## Scope check

Files that differ from all three merge parents (3da273e, 729c5b1, c0bb4e2) of 79f98a6:

```
orchestration/reports/P1-T14-build.md
supabase/migrations/20261223170000_06_triggers_work.sql
supabase/tests/rls/15_work.test.sql
supabase/tests/rls/25_workflow_integrity.test.sql
supabase/tests/triggers/work_tasks.test.sql
web/e2e/f08-tasks.spec.ts
web/src/app/(app)/projects/{[code]/page.tsx,_lib/data.ts,page.tsx}
web/src/app/(app)/tasks/{[key]/page.tsx,_components/*,_lib/*,_shared/*,actions.ts,new/page.tsx,page.test.tsx,page.tsx}
web/src/types/database.ts
```

These match the Writes column, plus tests and the regenerated types, as the build report says. The four
expectation changes in 15_work (#44, #45) and 25_workflow_integrity (#93, #122) are intended: task reviews now
come only from the status move, and a change request needs a note.

## Commands and real output

### pgTAP on kdb (fresh rebuild, after my last test edit except the two M10 assertions; see mutation)

```
$ kdb.sh test qa14 <wt> triggers/qa_p1t14_probes triggers/work_tasks rls/15_work rls/25_workflow_integrity alerts/02_task_rules alerts/06_lifecycle rls/02_policy_shape rls/03_policy_shape_t04 rls/01_grants schema/00_spec_columns
FAIL triggers/qa_p1t14_probes.test.sql plan=72 ok=62 not_ok=10 errors=0     <- the 10 are all TODO (below)
ok triggers/work_tasks.test.sql plan=77 ok=77 not_ok=0 errors=0
ok rls/15_work.test.sql plan=78 ok=78 not_ok=0 errors=0
ok rls/25_workflow_integrity.test.sql plan=159 ok=159 not_ok=0 errors=0
ok alerts/02_task_rules.test.sql plan=35 ok=35 not_ok=0 errors=0
ok alerts/06_lifecycle.test.sql plan=51 ok=51 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=30 ok=30 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2477 ok=2477 not_ok=0 errors=0
kdb summary: files=10 tests=3037 failed_files=1

$ psql < qa_p1t14_probes.test.sql | grep '^not ok'
not ok 10 # TODO D6: the reasons are checked only on the move
not ok 23 # TODO D2: times typed on insert are kept (spec: System)
not ok 39 # TODO D3: note events may carry any kind, values and time
not ok 40 # TODO D3: note events may carry any kind, values and time
not ok 54 # TODO D4: whitespace other than spaces passes as a reason
not ok 64 # TODO D3: a note event with to_value 'blocked' and a future time hides task_blocked
not ok 69 # TODO D5: the once-only check keys on the title
not ok 70 # TODO D1: a key sent by a caller is kept, and can stop key generation
not ok 71 # TODO D1: ...
not ok 72 # TODO D1: ...
```

`kdb.sh test` counts TODO failures as failures. pg_prove in CI (`supabase test db`) counts them as passing. Each
one reports "unexpectedly succeeded" once its defect is fixed, and then its `todo_start` should be removed. After
I added two assertions for mutant M10 (plan 74), the mutation driver's final run of the file showed
`plan=74 ran=74 fails=0 errors=0` (non-TODO).

### Full pgTAP suite on kdb (`kdb.sh all`, coordinator rule of 2026-12-23): partial

I ran a fresh `kdb.sh up qa14` on head 79f98a6 (it waited about an hour on `BUSY: 7 kdb containers`), then
`kdb.sh all qa14 <wt>` under `timeout 1500`. The machine was heavily loaded and the timeout stopped it after 37
of 58 files (`all exit=124`). The container was then removed (`kdb.sh down qa14`).

```
ran 37 files: 36 ok, 1 FAIL
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
  not ok 10 - sign-out: the session's refresh tokens went with it      <- the known kdb stand-in gap
the last ok files: rls/24_security_r2 (115/115), rls/25_workflow_integrity (159/159), rls/26_security_r3 (38/38)
not reached (21): rls/90_perf rls/qa_p1t04p_probes schema/00_spec_columns search/search_rpc seed/seed_shape
  threads/01..11 (11 files) triggers/audit triggers/audit_hardening triggers/qa_p1t05_probes
  triggers/qa_p1t14_probes triggers/work_tasks
```

Of the 21 files not reached, I ran four earlier on a fresh kdb of the same tree, all passing:
`schema/00_spec_columns`, `triggers/work_tasks`, `triggers/qa_p1t14_probes` (TODO failures only) and
`rls/01_grants`. The builder reports the others passing on its kdb. The complete `all` run is still owed: rerun
it once the machine is less loaded, or let CI's `supabase test db` on PR #12 settle it.

### e2e on the shared stack

Period 1 (15:12:39Z to 15:20:08Z): reset, `CI=1 pnpm e2e e2e/f08-tasks.spec.ts e2e/qa-p1t14-pages.spec.ts --retries=0 --workers=1`:

```
reset exit=0
auth health: 200
env lengths: url=22 pub=46 db=54 pw=35; url is http://127.0.0.1:54321
  ✓  1 [chromium] › e2e\f08-tasks.spec.ts:247:3 › F8 tasks › assign, acknowledge, submit, changes requested, approve; first_pass; the assignee cannot move due_at (1.1m)
  ✘  2 [chromium] › e2e\qa-p1t14-pages.spec.ts:200:3 › QA P1-T14 pages › Portal Admin: no access to tasks and projects (0ms)
  1 failed
  1 passed (3.2m)
cleanup: e2e14 tasks 0, auth users 0, linked people 0; qa14 tasks 0, projects 0, auth users 0, linked people 0, people left 0
```

The failure was my own mistake: my fixture ids `e2eq1400-...` were not valid uuids. I fixed them to `e2ea1400-...`.
Period 2 runs only my spec: see "Period 2" below.

Period 2 (15:49:28Z to 15:53:44Z): reset, then `CI=1 pnpm e2e e2e/qa-p1t14-pages.spec.ts --retries=0 --workers=1`:

```
reset exit=0
auth health: 200
  ✓  1 [chromium] › e2e\qa-p1t14-pages.spec.ts:200:3 › QA P1-T14 pages › Portal Admin: no access to tasks and projects (7.2s)
  ✘  2 [chromium] › e2e\qa-p1t14-pages.spec.ts:233:3 › QA P1-T14 pages › Team Lead: views, board, review queue, not found, projects; keyboard; axe (11.1s)
  1 failed
  1 passed (1.5m)
cleanup: e2e14 and qa14 tasks, projects, auth users, linked people, people left: all 0
```

- The Portal Admin test passed. All five routes (/tasks, /tasks/new, /tasks/QAK-1, /projects, /projects/QAP14-001)
  show the no-access panel and none of the fixture data, and axe passes on /tasks.
- The Team Lead test passed these steps before it stopped:
  - the empty state "No open tasks for you", with axe passing;
  - Tab reaching "Team tasks", then Enter;
  - the team table showing the three fixture tasks and the thread badge name, with axe passing;
  - "Show as board".
- It then failed on my own selector `region "Blocked, 1"`: the seed already has a blocked Social media task, and
  the page snapshot shows `region "Blocked, 2"`. Not an app defect. I loosened the selector to `/^Blocked, /`.
- **Not run:** a third period with the fixed selector. It could not get the lock in 75 minutes
  (`lock never free: HELD: frontend P1-T16 e2e+types ... since 17:08:28Z`). So the board, review queue, blocked
  task page, not found, new task and projects steps of my spec have not run in a browser yet.
- Screenshots taken: `P1-T14/admin-tasks-no-access.png`, `P1-T14/admin-project-no-access.png`,
  `P1-T14/lead-my-tasks-empty.png`, `P1-T14/lead-team-table.png`. I looked at them; lead-team-table.png shows D8.
- The spec is ready to rerun as is: `CI=1 pnpm e2e e2e/qa-p1t14-pages.spec.ts` after a reset.

### Web gates (no database)

```
$ pnpm typecheck     -> Types generated successfully; typecheck exit=0
$ pnpm lint          -> lint exit=0
$ pnpm format:check  -> All matched files use Prettier code style!  format exit=0
$ pnpm test          -> Test Files 44 passed (44); Tests 725 passed (725); test exit=0
$ eslint, prettier, tsc --noEmit on my e2e spec -> exit 0
```

## Test areas from the brief

| Area | Result | Evidence |
|---|---|---|
| Every move per role, with the required reasons | pass, with D4 and D6 | Role matrix on an Employee's brand task, roles 1 to 14 (qa tests 1-5). Acknowledge is allowed for the BH, DMH, AM, TL and the assignee. Approve, cancel and request changes are allowed for the BH, DMH, AM and TL, never the assignee. The Founder (R in docs/04 §3), the OH and Sales (out of scope), HR, Talent, Finance and the Portal Admin get 42501. A blocked move without the unblocker, a direct update without it, a blank change note, a blank cancel reason, and a task filed straight into blocked or cancelled without its reason all give 23514. |
| Times the database sets | **D2** | On update, nobody can type acknowledged_at, started_at, submitted_at, reviewed_at or closed_at (42501, including a retyped acknowledged_at while the task stays acknowledged). A typed value sent with the move is replaced. **On insert, typed values are kept.** |
| approved_at and first_pass | pass (see O1, O4) | Round 1 approval sets first_pass true. Approval after one or two change rounds sets false (rounds 1:cr, 2:cr, 3:approved with notes). approved_at, reviewed_at and closed_at are the database's. An approver's typed approved_at or first_pass on approval is replaced. |
| Reviewer rule (F4) | pass, decision noted (O3) | Refused: the TL acknowledged its task (only that), was then reassigned, and tries to approve or request changes. The TL worked it, was reassigned and is now the named reviewer (task_move and a direct update: 42501). The AM filed and started its own brand task. Allowed: the TL held the task unstarted. An approver moved the steps on the assignee's behalf. The BH or another TL who never held it. |
| task_events and task reviews only from moves | **D3** | Refused by hand: kind status, assignee, reviewer; events in someone else's name; any task review; editing a trigger-written review, or moving it to another record type. One status event per move (7 on a 7-move task). **Allowed by hand:** kind `Status` (look-alike), any from_value/to_value, any `at` (backdated or future). |
| KG- keys | unique and concurrent-safe; **D1** | Concurrency: 6 parallel sessions (committed, private kdb) got KG-1041..KG-1046, all distinct. The advisory lock serialises them. A duplicate sent key gets 23505. **A sent key is kept and can be renamed by the TL and the assignee. `KG-999999999999999` breaks key generation.** |
| task_move() | pass | Same status 42501. Score 0/6 gives 22023. Note of 2001 characters gives 22023, of 2000 is OK. Hidden and missing tasks both give 42501. Anon cannot execute it. Settings are cleared after a successful call. A change request can carry a score. Invoker (RLS and guards apply). |
| tasks.create_recurring() | pass, with **D5** | Run twice on one day: 6 then 0. Run the next day: only the day that entered the window (builder's test). BYMONTHDAY=-1 on 28 Feb 2027 (a Sunday) moves to Mon 1 Mar 18:30 IST. BYDAY=SA,SU: Saturday kept (the TL works Saturdays), Sunday moved to Monday and deduplicated. A lower-case `rrule:` prefix is accepted. DAILY with BYDAY, COUNT and INTERVAL=2 are skipped with a notice. Bad items (blank title, non-object) are skipped, an unknown effort becomes `s`, a negative offset is ignored. Not callable by `authenticated` (no usage on schema tasks). **Renaming a filed task makes the next run file it again (2 duplicates).** |
| P1-T13 alerts through these triggers | pass, with **D3** | `alerts.run('15m', now()+4 days)` after real moves. The blocked task gets task_blocked and task_overdue open. The submitted task gets task_overdue and task_review_waiting open. After resume and approve, task_blocked and both alerts of the approved task auto-resolve, and the resumed task stays overdue. After cancelling, task_overdue auto-resolves. A resubmission after changes raises task_review_waiting again. **An assignee's note event with to_value 'blocked', dated ahead, hides task_blocked.** |
| Pages | pass, with **D7** | Period 1: f08 passed (assign to approve, first_pass, due_at refusal, axe). Period 2: see below. Unit tests cover the error states (page.test.tsx). Code read: every control is a link, a button or a labelled field. The new-task form uses aria-invalid and aria-describedby. Errors go to an aria-live region with role=alert. Missing values are in words. |

## Defects

**D1. Medium (availability; security may grade it higher). A caller's key is kept and keys are renamable; one
long key stops all task creation.**
- Spec: `tasks.key` is "System (computed or set automatically)".
- Steps:
  1. An Employee files a self-task through the Data API with `key = 'KG-999999999999999'` (allowed).
  2. The next task without a key gets `KG-1000000000000000` (16 digits). It no longer matches
     `'^KG-[0-9]{1,15}$'` in `private.next_task_key()` (migration line 99).
  3. Every later insert computes the same key and fails with `23505 duplicate key value violates unique
     constraint "tasks_key_key"`.
- This covers `/tasks/new` (it always sends `key: ""`) and `tasks.create_recurring()`, which aborts on its first
  insert (qa tests 70-72; probe output `K4..K6`, and `ERROR: duplicate key ... (key)=(KG-1000000000000000)` inside
  `tasks.create_recurring(date) line 88`).
- Also: the TL and the assignee can `update tasks set key = 'KG-1'` (ok:1). That breaks the `/tasks/<key>` links
  that alerts and notifications store.
- Expected: signed-in callers never choose or change a key; generation cannot be poisoned.
- Fix ideas: always generate for `authenticated` (ignore a sent key), freeze `key` on update (or mark it system
  in P1-T04b's column table), and make the parse match what the generator can produce (or use a sequence).

**D2. Medium. Step times typed on insert are kept.**
- Steps: a TL files a task for the Employee with
  `status = 'submitted', acknowledged_at = '2020-01-01', started_at = '2020-01-02', submitted_at = '2020-01-03'`.
- Actual: `ok:1`, stored as sent (qa test 23).
- Expected (spec "System"; F2 "the database's"): on insert these are derived from the status or left empty.
- Why it matters: submitted_at feeds task_review_waiting and review-turnaround KPIs.
- `work_tasks_flow` handles only the key and the reasons on INSERT (lines 149-164).
- On this branch approved_at and first_pass typed on insert are also kept (T2 probe). P1-T04b's 05c (N-2) covers
  those two, not the step times.

**D3. Medium. Hand-written task events can forge history and hide an alert.**
- The altered `task_events_insert` (line 308) excludes only the five exact kind strings. It does not limit
  `from_value`, `to_value` or `at`.
- Steps (as the assignee, who can edit its task):
  - insert `kind 'Status', from 'submitted', to 'approved'` (ok:1);
  - insert a note with `at = '2020-01-01'` (ok:1);
  - insert `kind 'comment_link', to_value 'blocked', at = now() + 30 days` on its blocked task (ok:1).
- Actual:
  - `/tasks/[key]` renders any kind other than note or comment_link as a move line,
    "<kind> <from> to <to> by <actor>" (`[key]/page.tsx` history list). A look-alike status line shows in the
    history, and backdated events sort into the past.
  - P1-T13's `alerts.rule_task_blocked` takes `max(at)` of events with `to_value = 'blocked'` without a kind
    filter, so the alert no longer fires: 1 hit before the forged event, 0 after (qa test 64, probe K2/K5).
    `rule_capacity_overload` reads the cancelled time the same way.
- Expected: "history cannot be forged" (the migration's own header).
- Fix ideas: hand-written kinds limited to `comment_link` and `note`; `from_value` null; `at` the database's
  (a BEFORE INSERT trigger, or a check against now()). In P1-T13, filter `kind = 'status'` in both rules.

**D4. Low. Reasons made only of tabs or newlines pass.**
- `task_move(t, 'cancelled', E'\n\t')` returns ok and stores `[\n\t]`.
- `btrim()` strips spaces only (lines 145, 155, 159, 173, 177, 338).
- Fix: `btrim(x, E' \t\r\n')` or `x ~ '\S'` (qa test 54).

**D5. Low. The recurring job's once-only check is on the title.**
- If the lead renames a filed task, the next run files the same occurrence again: 2 duplicates (qa test 69).
- Check at lines 479-482. The source_ref and template_id are kept, so dedupe on the template, the item and the
  occurrence day instead. That may need a decision, as there is no column for the item.

**D6. Low. Reasons are checked only on the move into the status.**
- The assignee can clear `blocked_reason` while the task stays blocked (ok:1). The page then shows
  "Blocked: —".
- The same applies to `blocked_needed_from` and `cancelled_reason` (qa test 10).
- Fix: check them while the status is blocked or cancelled, not only on the move.

**D7. Low (a11y, G-14). `aria-keyshortcuts="N"` on the New task link (`tasks/page.tsx` line 110) names a
shortcut that does not exist.**
- AppShell handles only Control/Meta+K.
- Screen readers announce a key that does nothing (docs/09 §3 lists `N` as a planned shortcut).
- Fix: implement `N` or drop the attribute.

**D8. Low to medium (G-10). A brand the viewer cannot read is shown as "Internal".**
- Seen in the screenshot `P1-T14/lead-team-table.png`: a Team Lead in Social media who is not a member of the
  brands sees every seeded brand task as "Internal". Examples: "Draft the January content calendar for Demo
  Foods" (brand_id set in the seed), and "Approve the Mock Motors reel scripts".
- Cause: `LIST_COLUMNS` (`tasks/_lib/data.ts`) embeds `brand:brands(name)` but not `brand_id`. RLS hides the
  brand row, so the embed is null and the UI prints `row.brand ?? "Internal"`. This happens in `TaskList.tsx`,
  in `[key]/page.tsx` "Brand", and in the same pattern on `/projects`.
- Expected: "Internal" only when `brand_id` is null. When it is set but hidden, show a missing value in words
  (G-10), for example "A brand you cannot see".

## Observations and decisions needed

- **O1. Approving an unsubmitted task (decision).** guard_tasks (03c) lets approvers make any move from an open
  status. So the TL can approve a task straight from `assigned`. first_pass is then true and the review has no
  submitted_at (probe A8). That can lift first-pass KPIs. Should approval need a submission first?
- **O2. Self-tasks for HR, Talent, Finance and the Founder (decision).** RLS (P1-T04's can_write_task) lets the
  Founder, Sales, Sales Ops, HR, Talent and Finance file self-tasks in their home department (probe: all ok:1).
  `/tasks` opens for all but the Portal Admin. docs/04 §3 gives HR, Talent and Finance "—" and the Founder "R".
  The builder's reading follows docs/02 F8 ("everyone plans their own work"). Please confirm, or ask P1-T04 for
  a change.
- **O3. Reviewer rule narrowing (decision).** I judge the narrowing consistent with docs/02 F8. docs/02 is silent
  on past assignees; can_review's rule is "never the subject of the work". Without the narrowing, a TL could
  never review a recurring task filed to it (the TODO(Q-xx) default).
  - The wording differs from the P1-T04b row ("anyone who was the task's assignee in task_events"), so please
    record it.
  - Residual: "worked" is read only from status events. On this branch, a TL holding a task can set
    deliverable_url (no status move), reassign itself away and approve (probe F4c, ok). Once P1-T04b lands, the
    assignee cannot reassign itself, but the BH, DMH or OH can. Count deliverable_url and note events while
    assignee as work, or accept the residual.
- **O4. Open until P1-T04b merges.** On this branch an approver can hand-edit first_pass and approved_at on an
  approved task (probe U1 ok:1). The assignee can file a self-task as `submitted` (T3) and rename its key. 05c
  N-1, N-2 and its progress-only column list close these. The builder's report says so. They must be rechecked
  when 04b and P1-T14 meet.
- **O5. Evidence link is not atomic with the move.** `moveTask` writes `deliverable_url`, then calls `task_move`
  as a second request. If the move is refused, the link stays.
- **O6. Header comment mismatch.** The header (line 53) says work_tasks_log is AFTER INSERT OR UPDATE. The trigger
  is AFTER UPDATE, which matches "Inserts write no event".
- **O7. Silent list cap.** Lists cap at 200 rows (`LIST_LIMIT`) without saying so.
- **O8. Unblocker can be the assignee.** blocked_needed_from may be the assignee itself (probe M12).
- **O9. javascript: links are stored.** deliverable_url accepts `javascript:` URLs. React 19.3.1 blocks them in
  `href` on render. A scheme check would add defence in depth.
- **Accepted as briefed:** ThreadBadge and AlertBadge stubs; recurring tasks to the department lead
  (TODO(Q-xx)); P1-T04b's 27_column_guards #94.

## Mutation testing (kdb)

20 one-line mutants, each applied as `create or replace` / `alter policy` on its block of the migration. Both
`work_tasks.test.sql` and `qa_p1t14_probes.test.sql` ran against each one, then the original block was restored
(driver script outside the repo).

| # | Block | Mutation | Result |
|---|---|---|---|
| M01 | worked_on_task | drop `acknowledged` from work steps | killed (qa) |
| M02 | worked_on_task | `a.at <= s.at` to `>=` | killed (builder) |
| M03 | flow F1 | blocked: drop the unblocker check | killed (both) |
| M04 | flow F1 | changes_requested: note check off | killed (both) |
| M05 | flow F4 | F4 for approved only | killed (both) |
| M06 | flow F2 | submitted_at typable whenever status is submitted | killed (qa) |
| M07 | flow F3 | first_pass := true | killed (both) |
| M08 | flow F3 | signed-in typed approved_at kept | killed (builder) |
| M09 | log L2 | round = count (no +1) | killed (both) |
| M10 | log L1 | blocked event note = task_move note only | survived at first. My test gap (a direct update to blocked); 2 assertions added, then **killed** (qa) |
| M11 | task_events_insert | exclude only `status` | killed (qa) |
| M12 | reviews_insert | allow task reviews | killed (both) |
| M13 | task_move | no same-status refusal | killed (qa) |
| M14 | create_recurring | no once-only check | killed (both) |
| M15 | next_task_key | `+ 1` removed | killed (both) |
| M16 | flow F2 | acknowledged_at not written | killed (both) |
| M17 | task_move | note setting not cleared | survived at first (my test checked after a failed call); fixture added, then **killed** (qa) |
| M18 | log L2 | score not stored | killed (both) |
| M19 | flow F2 | acknowledged_at typable while acknowledged | survived at first (test gap); assertion added, then **killed** (qa) |
| M20 | create_recurring | DAILY ignores working days | **survived**: near-equivalent. A non-working-day occurrence moves to the next working day and is deduplicated against that day's own task. |

Score: 19 of 20 killed (16 on the first pass; the builder's file alone kills 12).

## Files I wrote

- `supabase/tests/triggers/qa_p1t14_probes.test.sql` (74 tests; 10 TODO tests pin D1 to D6).
- `web/e2e/qa-p1t14-pages.spec.ts` (Portal Admin no-access on the five routes; the Team Lead's empty state, table,
  board, review queue, blocked task, not found, new task, projects list and detail; keyboard Tab and Enter; axe;
  screenshots to `orchestration/reports/P1-T14/`).
- This report.

Scratch (outside the repo): probes `probe1.sql`..`probe6.sql`, `mutate.py`, and the lock scripts under
`scratchpad/qa14/`.

FAIL

## Round 2 re-check

Combined QA and security re-check (speed rules). Tester: qa-tester. The database verdict is on **f49b059**. The
branch has since moved to **f3ea844**: c983328 (edge kinds test expects 29) and f3ea844 (the Cancel move uses the
outline Button; contrast guard widened). Neither touches migrations, seeds or pgTAP files, so every database
result below also holds for f3ea844. I read the f3ea844 diff. CI has not re-run on it yet. Nothing is committed.

### Where the results came from

- **kdb** = my own database `kdb-t14rc` (`kdb.sh up t14rc` from this worktree: 41 migrations and the seed).
  - Probes ran as the 14 seed people (`set local role authenticated`, with the claims sub set), one rolled-back
    transaction per probe file.
  - Mutants were committed one at a time, tested, then restored.
  - The final `all` ran on a fresh `up`.
- **CI** = GitHub run 51411421818 on f49b059.
- No local e2e (speed rules).

### CI on f49b059 (run 51411421818)

```
Web (lint, format, typecheck, unit tests, build)      success
Spec check and key guard                              success
Database tests and e2e :: supabase test db            success
Database tests and e2e :: End-to-end tests            failure   1 failed, 1 skipped, 77 passed
  qa-p1t14-pages.spec.ts:233 Team Lead ... axe on /tasks/QAK-2: color-contrast 4.04 (#d32535 on #f1e0e4), target .bg-destructive/10
Edge functions (deno check and test)                  failure   kinds.test.ts: Actual 29 / Expected 28
```

- **Edge failure.** Not this task. The spec has 29 notification kinds (alert_auto_resolved, P1-T13), but P1-T12's
  test still expected 28. Fixed by c983328 (p1-t13 f9c8bd0).
- **e2e failure.** A real WCAG 2.2 AA defect on a P1-T14 page (G-14), and my spec caught it: the Cancel move
  used the destructive variant, red on a red tint. f3ea844 switches it to the outline variant. Its
  theme-contrast guard now flags any `"destructive"` string outside `components/ui/button.tsx`. I read the
  diff; it is correct.
- **Owed:** a green CI run on f3ea844.

### Round 1 findings: state

| Finding | State | Evidence (kdb unless noted) |
|---|---|---|
| D1 keys | **closed** | Sent keys are replaced: `KG-1` gives KG-1442, `KG-999999999999999` gives KG-1443, and an existing key gives KG-1444 (no 23505, no oracle). Renaming a key gives 42501 for the TL, the BH and the assignee ("key, source and source_ref ... never change"). Recurring keys all match `^KG-[0-9]+$`. |
| D2 step times on insert | **closed** | TL insert with acknowledged/started/submitted/approved_at and first_pass gives `ok:1`, all stored null, status assigned. Insert as submitted or in_progress gives 42501. A typed acknowledged_at with the move gives 42501, and so does a typed started_at with the move. The real move stamps now(). A retyped acknowledged_at gives 42501 for the assignee and the TL. |
| D3 note events | **closed** | Refused (42501): kind `status`, `Status` and `note ` (trailing space); a note with to_value `blocked`, with to_value `''`, or with from_value `x`; a note dated -1 day, +1 year or null; a note in someone else's name; a note from HR. Allowed: plain `note` and `comment_link`. Editing an event: 0 rows. 06b is live (`pg_get_functiondef` holds `e.kind = 'status'` in both rules). Mutants M1 and M4 are killed (below). |
| D4 whitespace reasons | **closed** | qa_p1t14_probes #54 (TODO removed) passes in `all`. `private.clean_reason` trims `[[:space:]]`. |
| D5 recurring once-only | **closed** | Run twice: 16 then 0. After renaming every filed task and moving its due date by 20 days: 0. qa #69 passes. A new low issue in the same job is D11 below. |
| D6 reasons cleared while blocked | **closed** | qa #10 passes (cleared on the blocked task gives 23514). |
| D7 `aria-keyshortcuts="N"` | **closed** | `NewTaskShortcut.tsx` handles N. It skips modifier keys, repeat, IME composition, inputs, textareas, selects, contenteditable, textbox, combobox and dialog. It is rendered only for people who file tasks. Code read only. |
| D8 hidden brand shown as "Internal" | **closed** | `brandText(brandId, name)`: "Brand hidden" when the id is set and the name is hidden. Code read; unit tests in CI are green. |
| O1 approval without submission | **closed, with a residual** | From in_progress, a TL or BH approval or change request gives 42501 ("only after it is submitted"), by task_move or a direct update. Residual D12 below. |
| O2 self-tasks for the Founder, HR, Talent, Finance | **closed for filing**, see D9 | Inserts by 01, 11, 12 and 13 give 42501 ("do not file tasks (docs/04 §3)"). |
| O3 reviewer rule | accepted (coordinator), widened | worked_on_task also counts earlier assignees on tasks with no history, and deliverable_url authors (audit_log). |
| O4 open until 04b merged | **closed** | 05c is on the tree. Inserts other than draft or assigned give 42501. Key, source and source_ref are frozen. |
| O5 evidence link not atomic with the move | open (Low, unchanged) | `actions.ts` line 114 still writes deliverable_url before task_move. |
| O6 header comment | closed | The header now says AFTER UPDATE. |
| O7, O8 | unchanged observations | |
| O9 javascript: links (= L-4) | **closed** | See the deliverable_url row of the bypass table below. |
| Self-tasks, docs/04 §3 | decided for the Founder, HR, Talent and Finance; open for Sales (open call 2 below) | |
| projects.value in Postgres | **closed** | See the matrix below. |

### Bypass attempts (kdb)

| Attempt | Result |
|---|---|
| Forge step times (insert, with the move, retype) | refused or nulled (see D2) |
| Forge key, source, source_ref | key replaced; `source = 'recurring'` and any source_ref on insert give 42501 (05c) |
| Forge template_id on insert | **allowed** (`ok:1`; spec @sys). Nothing reads it for dedupe now (Info) |
| Forge task_events kinds and values | refused (see D3) |
| Approve without submission | refused from in_progress. **The approver can submit it on the assignee's behalf, then approve** (D12) |
| Recurring: run twice, rename, move the due date | 16, 0, then 0 after the rename and move |
| Recurring cap | 70 items: 384 filed over the 8-day window (50 per occurrence, minus the 16 already filed at positions 1 and 2). Run again: 0 |
| Recurring: squat a future occurrence's id | **works** (D11): Jai inserted a self-task with `id = md5('tasks.create_recurring:<template>:<today+3>:1')`, and the job then filed 15, not 16 (item A 7, B 8) |
| deliverable_url | 23514 for `javascript:`, `JavaScript:`, `data:text/html,...`, `//evil.test/x`, `' https://...'`, `java\nscript:`, `https:evil.test`, and a TL insert with `javascript:`. Allowed: `https://ok.test/a` and `HTTPS://ok.test/a`. The page links only `^https?://` (`[key]/page.tsx` lines 259-270), and zod uses `protocol: /^https?$/` |
| The Founder moving a task | task_move 42501; direct update of title or priority 0 rows; insert (self or for Jai) 42501; note event 42501. Reads 445 tasks |
| HR, Talent, Finance reaching tasks | **They can still read, change and be assigned tasks** (D9) |

projects.value. Three fixture projects: QAV-1 (Social media, internal), QAV-2 (the AM's brand, Social media) and
QAV-3 (Tech). Columns: role, rows seen, values through projects_public, then the table-path probes.

```
role                    rows view values                                table value|select *|where value|order by value|whole row|update where value|update returning value|projects_hidden() direct QAV-1/QAV-3|audit rows|sub-select|view where value>1000
founder                 3 QAV-1=1234600,QAV-2=9900000,QAV-3=777        42501 x10                                                                                          1234600/777   4  42501 2
business_head           3 QAV-1=1234600,QAV-2=9900000,QAV-3=777        42501 ...                                                                                          1234600/777   0  42501 2
digital_marketing_head  2 QAV-1=1234600,QAV-2=9900000                  42501 ...                                                                                          1234600/none  0  42501 2
operations_head         1 QAV-3=777                                    42501 ...                                                                                          none/777      0  42501 0
sales_head              0 -                                            42501 ...                                                                                          none/none     0  42501 0
sales_exec, sales_ops   0 -                                            42501 ...                                                                                          none/none     0  42501 0
account_manager         1 QAV-2=null                                   42501 ...                                                                                          none/none     0  42501 0
team_lead               2 QAV-1=1234600,QAV-2=9900000                  42501 ...                                                                                          1234600/none  0  42501 2
employee                1 QAV-2=null                                   42501 ...                                                                                          none/none     0  42501 0
hr, talent, finance, portal_admin  0 -                                 42501 ...                                                                                          none/none     0  42501 0
TL upsert ... do update ... where projects.value > 1000   42501
TL update set value = value + 1                           42501
TL insert ... returning *                                 42501      (returning id: ok:1)
privs: authenticated table select f, value column f; anon value f, anon projects_public f, anon projects_hidden f
granted columns = every column of projects but value; projects, tasks and task_events are not in a realtime publication
```

- Search (`search_records`) has no projects. `threads.record_facts` for a project returns the name, brand,
  department, owner and link, never the value.
- No alert rule, notification body or view reads `projects.value`: I grepped every migration.
- Only the Founder reads project audit rows (05d: Founder, or Portal Admin on configuration tables). The Founder
  may read value.
- `private.projects_hidden` is not reachable through the Data API: the exposed schemas are `public` and
  `graphql_public` (`supabase/config.jsonc`). Only the security_invoker view calls it.
- No ORDER BY or WHERE oracle: the table refuses both, and the view's value is null for other roles.

### Composition with P1-T04b (05c, 05d) and P1-T13 (alerts)

- **05c guard_tasks.** It fires before work_tasks_flow. On insert it refuses non-draft/assigned, source and
  source_ref, and nulls the system times. On update it freezes key, source, source_ref and assigned_by, refuses
  typed step times, and stamps them on the move. work_tasks_flow then adds the reasons, F4, F6 and F7. The probes
  above ran with both triggers, and the messages show which one refused each step.
- **05d.** It is unchanged by this task, and project audit rows stay Founder-only.
- **P1-T13.** 06b's two functions differ from 09's text only by `e.kind = 'status'`. I checked this with a
  per-function diff: one changed line in each function, with the same headers, language, volatility, security
  and search_path. No migration after 09 redefines them (grep). Grants hold: authenticated and service_role
  cannot execute either rule. A blocked seed task assigned to HR (KG-1031) raises task_blocked with owner HR and
  link `/tasks/KG-1031` (see D9).

### New defects

**D9. Medium (blocks; needs a coordinator decision). HR, Talent and Finance hold tasks the database lets them
read and change, but the app shows them "no access".**

- **Database.**
  - HR reads 4 tasks: KG-1031 (blocked) and KG-1032 (closed), both assigned to it, and KG-1033/1034, which it
    filed for Talent. Talent reads 2 and Finance reads 2 (KG-1035 in_progress, KG-1036 under_review).
  - `search_records('KG-10')` returns these tasks to each of them.
  - HR updates its own task's title (`ok:1`).
  - A TL assigns a task to HR (`ok:1`), and the BH assigns one to Finance (`ok:1`).
  - task_blocked for KG-1031 goes to HR with link `/tasks/KG-1031`.
- **App.** `tasksAccess('hr' | 'talent' | 'finance')` is `"none"`: /tasks, /tasks/new and /tasks/[key] show the
  no-access panel. Those people cannot open their own tasks, nor the alerts and search hits that point to them.
- **Why it matters.** The round 2 claim "no task access for HR, Talent, Finance" holds only in the UI (G-04).
  docs/04 §3 ("—") is not what Postgres does.
- **Fix: choose one.**
  - (a) Recommended: give these roles "own" access in the UI: My tasks only, assignee-side moves, no New task and
    no N. That matches the database, the seed and docs/02 F8 "everyone".
  - (b) Enforce "—" in Postgres. That means no reading tasks and never being an assignee or reviewer, and it moves
    the seed's KG-1031 to KG-1036 (a seed change, outside this task's paths).
- **Portal Admin.** The same holds for it, with KG-1040, accepted in round 1. Decide it the same way.

**D10. Fixed at f3ea844, CI re-run owed (Medium, G-14).** The axe color-contrast failure on /tasks/QAK-2 (CI
above).

**D11. Low. An employee can stop a recurring occurrence from being filed.**

- **How.** The job's once-only id is `md5('tasks.create_recurring:'||template||':'||date||':'||n)::uuid`, and a
  signed-in caller may choose `tasks.id`. Jai reads his department's templates (`count = 1`). He filed a self-task
  with that id for today+3, item 1, and the job then skipped it (15 filed, not 16).
- **Fix.** Ignore a sent `id` on signed-in inserts (`new.id := gen_random_uuid()` in work_tasks_flow's INSERT
  branch). Or make the job's check `exists (... where id = v_id and source = 'recurring')` and file under another
  id when a non-recurring row holds it.

**D12. Low (residual of L-3 / O1). An approver can create the submission they then approve.**

- **How.** On t1, Jai acknowledged it and Isha (TL) started it. Isha then ran `task_move(t1, 'submitted')` (`ok:1`)
  and `task_move(t1, 'approved', ..., 5)` (`ok:1`). The task ends approved with `first_pass = t`, and the history
  reads "acknowledged by Jai T., submitted by Isha T., approved by Isha T.".
- **Why F4 lets it through.** It looks only at who was assignee at each work step, not who made the move.
- **Mitigation.** It is visible in history.
- **Fix.** Either worked_on_task also counts the actor of an acknowledged, in_progress, blocked or submitted event,
  or the move to submitted belongs to the assignee side only.

**O10. Info. Items are deduped by position.** If a template's items are edited while occurrences are still in the
7-day window, a new item at a position already filed is not filed for those periods. run4: "QA big 1" and "QA big
2" were not filed where A and B already were. Acceptable, but worth a line in the template editor's help.

### Builder's open calls (recommendations)

1. **projects.value readers.**
   - The Head of Sales: **yes.** docs/04 §6 lists the Head of Sales for fees, and the spec gives value to
     `@tl/sales_head`. But `can_see_project` gives the Head of Sales no project rows today (0 of 3 above), and so
     no values either. The same holds for Finance. Their place in the list only matters once project reach is
     decided for them.
   - The AM: **yes, but only the brand's AM** (`brands.account_manager_id = me` on the project's brand), as §6
     says "the brand's AM". It should not be role-wide. The AM can already overwrite value without reading it
     (security N-4).
   - Record in QUESTIONS.md that §6 says "Delivery teams see service names only" for fees. The coordinator's "TL
     and above" gives delivery leads (TL, DMH, OH) project values, which goes beyond §6 if a project value counts
     as a fee.
2. **Sales, Sales Ops and Head of Sales self-tasks.** Today all three insert self-tasks (`ok:1`).
   - Recommendation: **refuse them, for consistency with decision 2.** docs/04 §3 gives Sales head S, Sales O and
     Sales ops O, with no W. Add the three roles to F6, and keep their assignee-side moves on tasks someone files
     for them (O).
   - If the user prefers docs/02 F8 ("everyone"), record that instead. Then decision 2 is the outlier.
   - docs/02 F8 also lists the Founder among those who assign, which conflicts with docs/04 §3 "R". Note that in
     QUESTIONS.md too.

### Mutants (4, kdb; files: triggers/work_tasks, triggers/qa_p1t14_probes, alerts/02_task_rules, rls/15_work)

| # | Mutation | Result |
|---|---|---|
| M1 | 06b `rule_task_blocked` without `e.kind = 'status'` | killed: work_tasks #105, qa #67 |
| M2 | `private.projects_hidden` without `can_see_project(p.id)` | **survived** at first: no test called the accessor for an unseen project. I added qa assertion #76 (TL on a Tech project: no row; BH: one row). Then **killed** (`have: 1 1, want: 0 1`). Not reachable through the API (above), so this was a test gap only. |
| M3 | F7 also allows approval from `in_progress` | killed: work_tasks #90, #91 |
| M4 | task_events_insert without the `at` window | killed: work_tasks #102, qa #42 |

Every mutant was restored. After restore: `ok triggers/qa_p1t14_probes.test.sql plan=76 ok=76`.

### Full suite (`kdb.sh all`, fresh up, f49b059 database = f3ea844 database plus my one assertion)

```
$ kdb.sh up t14rc <wt>      (tree f3ea844 + my qa assertion)
kdb kdb-t14rc ready: 41 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t14
$ kdb.sh all t14rc <wt>     (timeout 2700)
74 files ok
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it      <- the known kdb stand-in gap
kdb summary: files=75 tests=6026 failed_files=1
```

The total is 6026: CI's 6025 on f49b059, plus my one new assertion. Every file passes except the allowed
stand-in gap. CI's `supabase test db` on f49b059 was green.

### Files I changed

- `supabase/tests/triggers/qa_p1t14_probes.test.sql`: plan 75 to 76, with one assertion (projects_hidden row
  check, kills M2).
- This section, and the security section in `P1-T14-security.md`.
- Scratch (outside the repo): `scratchpad/t14rc/p1.sql`, `p2.sql`, `p3.sql`, `mut/`. kdb-t14rc removed at the end.

FAIL


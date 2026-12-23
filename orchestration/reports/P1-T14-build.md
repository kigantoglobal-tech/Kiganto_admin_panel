# P1-T14 build report, round 1

Tasks and projects: status triggers, `task_events`, `reviews`, the status RPC, task keys, the
recurring-templates job, and the pages `/tasks`, `/tasks/new`, `/tasks/[key]`, `/projects`,
`/projects/[code]`. Worktree `admin_panel-p1-t14`, branch p1-t14 (from 3da273e). Nothing is committed.

## Merge state (staged, not committed)

`git merge --no-commit --no-ff p1-foundation p1-t13` (octopus, no conflicts). p1-foundation was at
729c5b1 when merged (it contains 0a5843c and p1-t09r2), p1-t13 at c0bb4e2 (P1-T13 round 2,
`20261223140200_10_alerts_round2.sql`). An earlier merge of p1-foundation alone was aborted and redone
as this one, as the coordinator asked. `web/src/types/database.ts` was regenerated after a reset
(not hand-merged); see the gates.

## Changed files

New (inside the Writes column):
- `supabase/migrations/20261223170000_06_triggers_work.sql`: triggers, policies, `public.task_move`,
  `tasks.create_recurring` (sorts after P1-T04b's 05c 20261223120000 and 05d 20261223160000).
- `web/src/app/(app)/tasks/**`: `page.tsx` (my tasks, team tasks, review queue; table or board),
  `new/page.tsx`, `[key]/page.tsx`, `actions.ts` (Server Actions `createTask`, `moveTask`),
  `_components/{TaskList,TaskActions,NewTaskForm}.tsx`, `_lib/{data,moves,schema,errors,access}.ts`,
  `_shared/{ThreadBadge,AlertBadge}.tsx` and `_shared/alert-badges.ts` (stubs, see below), unit tests
  `_lib/tasks-lib.test.ts` and `page.test.tsx`.
- `web/src/app/(app)/projects/**`: `page.tsx`, `[code]/page.tsx`, `_lib/data.ts`.
- `web/e2e/f08-tasks.spec.ts`.

Tests (allowed: "plus tests"):
- new `supabase/tests/triggers/work_tasks.test.sql` (77 tests).
- `supabase/tests/rls/15_work.test.sql` (P1-T04's file), two expectations changed: a task review is
  written by the status move, never inserted by hand (#44, now 42501 for everyone) and never edited
  (#45, now 0 for everyone, the reviewer included).
- `supabase/tests/rls/25_workflow_integrity.test.sql` (P1-T04m's file): #93 now wants 42501 (M-1
  control: the review is written by the approval itself), #122 moves to changes_requested through
  `task_move` with the note P1-T14 requires.

Generated: `web/src/types/database.ts`, regenerated with `supabase gen types typescript --local` after
a reset from this worktree (adds `task_move`). No spec change, so `python spec/spec.py` leaves no diff.

Nothing else outside the Writes column was touched. No new dependency.

## What was done (short)

### Database (06_triggers_work)

Trigger order on `public.tasks` (BEFORE ROW fires in name order):
`_stamp_actor` -> `guard_tasks` (03c, or P1-T04b's 05c) -> `work_tasks_flow` (new); AFTER ROW: audit
and `work_tasks_log` (new). pgTAP checks this order.

- F1 required reasons (docs/02 F8), signed-in callers: blocked needs `blocked_reason` (not blank) and
  `blocked_needed_from`; cancelled needs `cancelled_reason`; changes_requested needs a note (passed by
  `task_move`). 23514 with plain words.
- F2 `acknowledged_at`, `started_at`, `submitted_at` are the database's (spec "sys"): written on the
  move (first acknowledgement, first start, every submission). A value sent with that same move is
  replaced; any other hand change is refused (42501).
- F3 on the move to approved: `approved_at = now()`, `first_pass = (no earlier review decision)`
  ("round 1 approved means first pass"); `reviewed_at` at the first decision.
- F4 the person deciding (approved or changes_requested) must not have worked on the task as its
  assignee (a status event to acknowledged, in_progress, blocked or submitted while they were the
  assignee). This is the P1-T04b row's "the task status transition RPC refuses approval by anyone who
  was the task's assignee in task_events", narrowed so that someone who only held the task before work
  started (for example a recurring task filed to the Team Lead and handed on) can still review it.
- F5 `tasks.key`: `KG-<highest numeric KG key + 1>` under an advisory lock, when the insert sends no
  key (null or blank). A key that is sent is kept.
- L1 `task_events`: one row per changed field (status, assignee, due_at, priority, reviewer) with
  from/to, actor = caller, note = the blocked or cancelled reason or the move's note.
- L2 `reviews`: each approved or changes_requested move writes one task review (round = previous + 1,
  reviewer, decision, optional score 1 to 5, note, submitted_at).
- Policies altered in place: `task_events_insert` lets a person who can edit the task add only note
  kinds in their own name (the five system kinds come only from the trigger, so history and F4 cannot
  be forged); `reviews_insert` and `reviews_update` exclude `record_type = 'task'`.
- `public.task_move(task, status, note, needed_from, score)`: security invoker, so RLS, guard_tasks and
  these triggers all apply; a task that is missing, hidden or not movable gives the same 42501.
- `tasks.create_recurring(today)`: the daily job (docs/02 "Scheduled jobs"). RRULE subset
  FREQ=DAILY, WEEKLY;BYDAY, MONTHLY;BYMONTHDAY (incl. -1), INTERVAL=1; anything else is skipped with a
  notice. Window today..today+7; one task per template item per occurrence; due day with
  `work.add_working_days` and `work.working_day_end` (G-09, SQL helpers only); assignee and assigner =
  the department lead; deduplicated on (template, title, IST due date); not callable by
  anon/authenticated. The pg_cron line is P1-T12's and is in the function comment:
  `select cron.schedule('tasks-recurring', '45 18 * * *', $$select tasks.create_recurring()$$);`

### How it composes with P1-T04b's column guards

Nothing in 06 repeats a 04b refusal (assigned_by frozen, the assignee never reassigns, the assignee
side inserts only draft/assigned, due_at frozen once approved/closed, the progress-only column list,
approved_at/first_pass not by hand). 06 only adds what a move needs (reasons, F4) and writes what the
database owns. F3 writes the same first_pass value 04b's guard writes (N-2), from the same input, so the
two agree; 06 also covers callers that are not signed in.

Checked in my private scratch container: my tree plus 04b's working-tree `05c_column_guards.sql` and
`05d_audit_policy.sql` and 04b's seed:
- `triggers/work_tasks.test.sql` 77/77.
- 04b's `rls/27_column_guards.test.sql`: first run 101/103. #12 failed because of me (the assignee
  sends `submitted_at = now()` with the move to submitted; F2 refused it). F2 was changed as above
  (replace on the move, refuse otherwise); rerun 102/103.
- The remaining failure, #94 "L-5: the alert's owner ... acknowledges it" (want `42501 42501 1`, have
  `42501 42501 42501`), fails the same way **without** my migration (my tree minus 06, plus 05c/05d):
  it is 04b's 05c meeting P1-T13 round 2 (`10_alerts_round2`), not this task. Whoever merges 04b needs
  to look at it.
- With 04b's seed, my edited `15_work` shows 5 seed-count differences (AM brands); 04b's own 15_work
  passes 78/78 on that seed. When 04b and P1-T14 meet, my two 15_work expectation changes (#44, #45)
  must be carried into 04b's version of the file.

### Frontend

- `/tasks`: views My tasks, Team tasks, Review queue (in the URL), table or board, closed/cancelled
  hidden unless asked; overdue shown in words; nearest due first. `/tasks/new`: the docs/02 F8 fields,
  zod schema shared with the Server Action, IST datetime input; the database gives the key.
  `/tasks/[key]`: status, reasons, the moves this person has (TaskActions: prompts for blocked reason
  and unblocker, cancel reason, change note, approve score, evidence link), details, step times (IST),
  reviews by round, history. `/projects` and `/projects/[code]`: value from paise with Indian grouping
  (G-08), milestones, tasks with their badges, members.
- Every task and project record shows a ThreadBadge and an alert badge. P1-T10's ThreadBadge and
  P1-T13's frontend badge are not merged, so `_shared/ThreadBadge.tsx` (same props as P1-T10's
  `ThreadBadgeProps`, `TODO(P1-T10)`) and `_shared/AlertBadge.tsx` (`TODO(P1-T13 frontend)`) are stubs
  to swap. `alert-badges.ts` reads `alert_badges_for` and returns an empty map on error.
- States: no access (Portal Admin on tasks; roles outside docs/04 §3 on projects), empty with what will
  appear, error, "not found" that does not tell missing from hidden. Missing data in words (G-10: "not
  reviewed", "Not yet", "No value recorded"). All controls are links, buttons and labelled fields
  (keyboard reachable); axe checks in the e2e.
- `requireMe()` is awaited in every page and in the "use server" module (require-me.test.ts passes).

## Decisions

- Self-tasks for people with no home department (BUILD_PLAN done-when): docs/02 F8 lets anyone plan
  their own work. The DMH (no home department) can already file self-tasks: `can_write_task` accepts
  departments in `private.work_department_ids()` (the DMH's agency unit), shown by pgTAP
  ("self: the DMH (no home department) files a task for itself ...", 1). The Portal Admin has no task access in docs/04 §3 ("—") and sees no
  business records (docs/04 §1), so the Portal Admin gets 42501 in pgTAP and the no-access panel on
  `/tasks`. No seed change.
- Recurring tasks are filed to the department's lead (templates have no assignee column, docs/02 F8
  names none), reviewer empty: `TODO(Q-xx)`. Safe default: the lead assigns them on.
- A key sent by the client is kept (only blank or null asks for one). 04b's column table could mark
  `key` as system to close this; it is not a security issue (unique, and RLS still decides the row).
- Task reviews and task history are written only by the triggers (policies changed in place).
- Reasons and F2/F4 apply to signed-in callers, as guard_tasks does; owner and definer code (seeds,
  jobs, tests) keep explicit values.

## Commands run and real output

Where each result came from: **kdb** = my per-agent database (`kdb.sh up p1t14` from this worktree,
then `kdb.sh test`, then `down`); **shared stack** = the shared Supabase stack inside a lock period
that started with `supabase db reset` from this worktree; **scratch** = my private scratch container
(postgres:17.12.0.009, removed). The full `supabase test db` and the full e2e suite run in CI at merge;
locally only the files listed below ran.

### pgTAP on kdb (after the last change to 06 and work_tasks)

```
$ bash kdb.sh test p1t14 <worktree> triggers/work_tasks rls/15_work rls/25_workflow_integrity rls/24_security_r2 rls/26_security_r3 alerts/*.test.sql triggers/audit triggers/audit_hardening triggers/qa_p1t05_probes threads/02_visibility threads/03_policies search/search_rpc seed/seed_shape rls/90_perf rls/qa_p1t04p_probes rls/02_policy_shape rls/03_policy_shape_t04 rls/01_grants schema/00_spec_columns
ok triggers/work_tasks.test.sql plan=77 ok=77 not_ok=0 errors=0
ok rls/15_work.test.sql plan=78 ok=78 not_ok=0 errors=0
ok rls/25_workflow_integrity.test.sql plan=159 ok=159 not_ok=0 errors=0
ok rls/24_security_r2.test.sql plan=115 ok=115 not_ok=0 errors=0
ok rls/26_security_r3.test.sql plan=38 ok=38 not_ok=0 errors=0
ok alerts/01_engine_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok alerts/02_task_rules.test.sql plan=35 ok=35 not_ok=0 errors=0
ok alerts/03_audit_ignore.test.sql plan=13 ok=13 not_ok=0 errors=0
ok alerts/04_update_rules.test.sql plan=31 ok=31 not_ok=0 errors=0
ok alerts/05_other_rules.test.sql plan=47 ok=47 not_ok=0 errors=0
ok alerts/06_lifecycle.test.sql plan=51 ok=51 not_ok=0 errors=0
ok alerts/07_rule_values.test.sql plan=44 ok=44 not_ok=0 errors=0
ok alerts/90_no_hidden_text.test.sql plan=9 ok=9 not_ok=0 errors=0
ok triggers/audit.test.sql plan=90 ok=90 not_ok=0 errors=0
ok triggers/audit_hardening.test.sql plan=55 ok=55 not_ok=0 errors=0
ok triggers/qa_p1t05_probes.test.sql plan=32 ok=32 not_ok=0 errors=0
ok threads/02_visibility.test.sql plan=26 ok=26 not_ok=0 errors=0
ok threads/03_policies.test.sql plan=32 ok=32 not_ok=0 errors=0
ok search/search_rpc.test.sql plan=103 ok=103 not_ok=0 errors=0
ok seed/seed_shape.test.sql plan=24 ok=24 not_ok=0 errors=0
ok rls/90_perf.test.sql plan=19 ok=19 not_ok=0 errors=0
ok rls/qa_p1t04p_probes.test.sql plan=14 ok=14 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=30 ok=30 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2477 ok=2477 not_ok=0 errors=0
kdb summary: files=26 tests=3684 failed_files=0
```

### pgTAP on the shared stack (lock period 14:17:10Z to 14:24:30Z)

This period was queued before the coordinator moved pgTAP to kdb; it ran before I could cancel it,
with the same tree as the kdb run.

```
== reset 14:17:10Z
reset exit=0
auth health: 200
== types 14:21:10Z
gen types exit=0 lines=5496
== pgTAP 14:21:13Z
$ supabase test db supabase/tests/triggers/work_tasks.test.sql supabase/tests/rls/15_work.test.sql supabase/tests/rls/25_workflow_integrity.test.sql supabase/tests/rls/24_security_r2.test.sql supabase/tests/rls/26_security_r3.test.sql supabase/tests/alerts supabase/tests/triggers/audit.test.sql supabase/tests/triggers/qa_p1t05_probes.test.sql supabase/tests/rls/02_policy_shape.test.sql supabase/tests/rls/03_policy_shape_t04.test.sql supabase/tests/rls/01_grants.test.sql supabase/tests/schema/00_spec_columns.test.sql
.../triggers/work_tasks.test.sql ........ ok
.../rls/15_work.test.sql ................ ok
.../rls/25_workflow_integrity.test.sql .. ok
.../rls/24_security_r2.test.sql ......... ok
.../rls/26_security_r3.test.sql ......... ok
.../alerts/01_engine_shape.test.sql ..... ok
.../alerts/02_task_rules.test.sql ....... ok
.../alerts/03_audit_ignore.test.sql ..... ok
.../alerts/04_update_rules.test.sql ..... ok
.../alerts/05_other_rules.test.sql ...... ok
.../alerts/06_lifecycle.test.sql ........ ok
.../alerts/07_rule_values.test.sql ...... ok
.../alerts/90_no_hidden_text.test.sql ... ok
.../triggers/audit.test.sql ............. ok
.../triggers/qa_p1t05_probes.test.sql ... ok
.../rls/02_policy_shape.test.sql ........ ok
.../rls/03_policy_shape_t04.test.sql .... ok
.../rls/01_grants.test.sql .............. ok
.../schema/00_spec_columns.test.sql ..... ok
Files=19, Tests=3411, 182 wallclock secs
Result: PASS
test exit=0 14:24:29Z
```
(The three NOTICE lines in that log are `tasks.create_recurring: 1 template(s) skipped (unsupported
RRULE or no Team Lead)`, from the work_tasks cases that check skipping.)

### Composition with P1-T04b (scratch, see "How it composes" above)

```
my tree + 04b 05c/05d + 04b seed:     work_tasks 77/77; 04b 27_column_guards 101/103 (#12 mine, #94)
after the F2 fix:                     work_tasks 77/77; 04b 27_column_guards 102/103 (#94 only)
my tree minus 06 + 04b 05c/05d/seed:  04b 27_column_guards 102/103 (#94 only); 04b 15_work 78/78
```

### Types (shared stack, lock period 14:25:18Z to 14:29:37Z, after a reset from this worktree)

```
$ supabase gen types typescript --local > (scratch)/database.gen.ts
gen types exit=0 lines=5496
$ diff web/src/types/database.ts (scratch)/database.gen.ts
(no output: identical)
```

### e2e (same lock period, CI-like: `CI=1`, so build then `pnpm start`; only this spec)

```
== reset 14:25:18Z
reset exit=0
auth health: 200
env lengths: url=22 pub=46 db=54 pw=35; url is http://127.0.0.1:54321
== e2e 14:27:41Z
$ CI=1 pnpm e2e e2e/f08-tasks.spec.ts --retries=0 --workers=1
  ✓  1 [chromium] › e2e\f08-tasks.spec.ts:247:3 › F8 tasks › assign, acknowledge, submit, changes requested, approve; first_pass; the assignee cannot move due_at (43.8s)
  1 passed (1.8m)
e2e exit=0
== cleanup check 14:29:35Z
e2e14 tasks: 0
e2e14 identities: 0
e2e14 auth users: 0
e2e14 linked people: 0
e2e14 fixture people left (audit actors): 2
== done 14:29:37Z
```
The two fixture people stay, unlinked, because the append-only audit_log names them as actors (the
same as f-imports.spec.ts). The test password is random per run and never printed.

### Web gates (after the final merge; no web change since)

```
$ pnpm typecheck      -> next typegen && tsc --noEmit ... typecheck exit=0
$ pnpm lint           -> eslint ... lint exit=0
$ pnpm format:check   -> All matched files use Prettier code style! format:check exit=0
$ pnpm test           -> Test Files  44 passed (44)   Tests  725 passed (725)   test exit=0
$ pnpm exec vitest run "src/app/(app)/tasks"  -> Test Files  2 passed (2)   Tests  21 passed (21)
$ pnpm build
✓ Compiled successfully in 33.7s
Route (app)
...
├ ◐ /projects
│ └ ◐ /projects/[code]
├ ◐ /tasks
│ └ ◐ /tasks/[key]
└ ◐ /tasks/new
exit 0
```
`.next` was removed after the build and after the e2e.

### Spec check

```
$ python spec/spec.py
ok: 113 tables, 1561 columns, 73 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2477 schema tests
$ git status --short | grep -v '^[MAD]  '     (no unstaged change to any tracked file)
```

### git status --short

208 staged entries from the two merges plus my staged test edits and the regenerated types
(`M  supabase/tests/rls/15_work.test.sql`, `A  supabase/tests/rls/25_workflow_integrity.test.sql`,
`M  web/src/types/database.ts`), and untracked:
```
?? orchestration/reports/P1-T14-build.md
?? supabase/migrations/20261223170000_06_triggers_work.sql
?? supabase/tests/triggers/work_tasks.test.sql
?? web/e2e/f08-tasks.spec.ts
?? web/src/app/(app)/projects/
?? web/src/app/(app)/tasks/
```

## Acceptance criteria: each one with evidence

- **F8 e2e: assign, acknowledge, submit, changes requested, approve.** `f08-tasks.spec.ts` passed on
  the shared stack (above): a Team Lead fixture assigns through `/tasks/new` (key from the database);
  the employee fixture acknowledges, starts and submits with an evidence link on `/tasks/[key]`; the
  lead requests changes (an empty note is refused, then a note is given); the employee starts the
  changes and submits again; the lead approves with score 4. The database shows reviews
  `1:changes_requested:-,2:approved:4` and status events
  `acknowledged,in_progress,submitted,changes_requested,in_progress,submitted,approved`. axe checks on
  `/tasks/new`, `/tasks` and `/tasks/[key]` (submitted, approved).
- **first_pass is set correctly.** e2e: after changes were requested, `first_pass` is false, and the
  page says "No, changes were requested"; a second task approved at its first review gets `t`.
  pgTAP work_tasks: forged `first_pass`/`approved_at` are replaced on approval; a direct approval sets
  `approved_at = now()`.
- **An assignee cannot move due_at.** e2e: the assignee's update of `due_at` (as role authenticated
  with its JWT subject) is refused with guard_tasks' message, and `due_at` is unchanged. pgTAP
  work_tasks: "due_at: the assignee cannot move the due date" (42501), the Team Lead can, and the
  change is logged in task_events.
- **Self-tasks for people with no home department (DMH, Portal Admin).** Decided from docs/02 F8 and
  docs/04 §1/§3 (see Decisions): the DMH is allowed (pgTAP 1), the Portal Admin is not (42501, and the
  no-access panel on `/tasks`, unit test). No seed change.
- **Required reasons, assignee column limits, task_events, reviews, recurring job.** pgTAP
  `work_tasks.test.sql` 77/77 (kdb and shared stack); 04b composition above.
- **UI states.** Unit tests: no access (Portal Admin on `/tasks`, HR on `/projects`), empty (review
  queue, projects), error, board regions, thread badge names, rupees with Indian grouping.

## TODO(Q-xx) defaults used

- `TODO(Q-xx)` in `tasks.create_recurring`: recurring tasks go to the department lead; reviewer empty.
- `TODO(P1-T10)` ThreadBadge stub; `TODO(P1-T13 frontend)` AlertBadge stub.

## Anything outside the write paths that is needed

- Test files outside the Writes column, edited because the behaviour they pinned changed on purpose:
  `supabase/tests/rls/15_work.test.sql`, `supabase/tests/rls/25_workflow_integrity.test.sql`; new
  `supabase/tests/triggers/work_tasks.test.sql`.
- `web/src/types/database.ts` regenerated.
- P1-T12: the pg_cron entry for `tasks.create_recurring()`.
- P1-T04b merge: carry the 15_work #44/#45 expectations; look at 27_column_guards #94 (not this task).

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

## Round 2

Fixes for QA (FAIL: D1 to D8, decisions 1 to 4) and security (FAIL: H-1, M-1 to M-3, L-1 to L-4), on
top of P1-T04b round 3 and P1-T13 round 3. Nothing is committed. Database results below come from my
private kdb database (`kdb.sh`, container kdb-p1t14), except `supabase gen types`, which used the
shared stack in one lock period (17:55:28Z to 18:02:15Z: `supabase db reset`, gen types, release).
Under the user's speed rules (AGENT_RULES.md, 17:40Z) no e2e ran locally: CI runs f08-tasks and
`qa-p1t14-pages.spec.ts` on the PR; both are typechecked and linted here.

### Merges (staged, not committed)

1. `git merge --no-commit --no-ff p1-t04b` (41ff0d2, column guards round 3). One conflict:
   `web/src/types/database.ts` (regenerated at the end, not hand-merged). 15_work and
   25_workflow_integrity merged by themselves (P1-T04b's AM b5/b6 changes plus my #44/#45).
2. p1-t13 (fbf177a) right after it. Git cannot start a second merge while one is open, so I:
   wrote the tree of step 1 as a commit outside every branch (`git commit-tree`, 5076283),
   ran `git merge-tree --write-tree 5076283 p1-t13` (clean), read that tree into the index and work
   tree (`git read-tree -m -u`), and added the p1-t13 commit to MERGE_HEAD, which now holds
   41ff0d23 and fbf177ad. `git status` says "All conflicts fixed but you are still merging"; the
   commit will have three parents (p1-t14, p1-t04b, p1-t13), as P1-T04b merges before P1-T13.
3. Two pins changed only by the merge (P1-T04b's tests meeting P1-T13's guard), outside my task:
   - `rls/22_collab` #32: P1-T13 round 3's hand-over check (`alerts.check_handover`) refuses
     handing AL1 to Talent, who cannot read task 1 (22023). I applied the same edit P1-T13 has
     pending, uncommitted, in its own worktree: R2 now hands AL1 to the AM, and a new #33 pins
     `22023 22023 42501 0 ...` for Talent (plan 52 to 53). P1-T13 should keep its version when it
     commits.
   - `rls/qa_p1t04b_probes` #27: the alert owner's `ack_note + severity` statement (8th) is refused
     again on the merged tree, now by P1-T13's alerts guard (severity belongs to the engine), so the
     whole statement is refused, as QA first wanted. Expected 8th value 1 to 42501.

### Fixes, one per decision

| # | Finding | What changed |
|---|---|---|
| 1 | H-1, M-1, D2 | `work_tasks_flow` and `task_move` no longer send or keep step times: guard_tasks (05c) stamps `acknowledged_at`, `started_at`, `submitted_at` on the move and refuses a hand-typed one even with the move; my trigger only checks reasons and decisions. A signed-in insert is draft or assigned only (05c). N-3 kept: nobody names themselves assignee on an update. |
| 2 | M-3, D1 keys | `private.task_key_seq` (bigint, starts at 1001, no cycle, no grants) and `private.next_task_key()`: `'KG-'||nextval`, skipping a key that exists, with no lock. A signed-in caller's key is always replaced on insert; key changes are refused by guard_tasks. The `{1,15}` pattern is gone. QA's `KG-999999999999999` is tested: the sent key is replaced, a long key an owner inserts does not stop generation, three inserts get three keys. |
| 3 | M-2, D3 events | `task_events_insert` allows only `kind in ('note','comment_link')` (exact text, so look-alikes such as `status ` or `Status` are refused), with null from_value and to_value, `at` within 5 minutes of now(), and `can_edit_task`. New migration `20261223170100_06b_task_alert_rules.sql` (mine, sorts after P1-T13's 10) redefines `alerts.rule_task_blocked` and `alerts.rule_capacity_overload` from their text at p1-t13 fbf177a, adding only `e.kind = 'status'` before the `to_value` test. `task_review_waiting` reads no events and is unchanged. P1-T13 owns these rules; this file redefines them, so a later P1-T13 edit to either rule must start from 06b. |
| 4 | L-3, QA decision 1 | Approved and changes_requested only from submitted or under_review (42501, "a task is approved or sent back for changes only after it is submitted"). |
| 5 | L-1, D5 recurring | `tasks.create_recurring`: at most 50 items per template (a notice names the cut), each template in its own `begin ... exception` block (one bad template does not stop the rest; a notice names it), keys from the sequence, no key lock. Dedupe is by template and period: the task id is `md5('tasks.create_recurring:'||template||':'||date||':'||item)::uuid`, so a renamed task or a moved due date does not file a second one. |
| 6 | L-2, QA decision 3 | Accepted as decided: someone who only held the task before work started may review it. `worked_on_task` also counts as worked: an earlier assignee of a task with no work-step events, and a person whose own audit row changed `deliverable_url`. |
| 7 | L-4 | `tasks_deliverable_url_http` check (`~* '^https?://'`); spec description "Evidence link (http or https address only)"; `z.url({ protocol: /^https?$/ })`; the detail page links only an http(s) address and shows anything else as text. |
| 8 | D4, D6 | Reasons are stored through `private.clean_reason` (trims spaces, tabs and newlines; empty is null), so a blank reason is refused. blocked_reason and needed_from cannot be cleared while blocked (cancelled_reason the same while cancelled). |
| 9 | D7 | N opens /tasks/new (`NewTaskShortcut`: no modifier, not repeat or composing, never inside an input, textarea, select, contenteditable, textbox, combobox or dialog). Rendered only for people who file tasks; `aria-keyshortcuts="N"` stays on the link. |
| 10 | D8 | `brandText`: a brand the viewer cannot read is "Brand hidden", only no brand is "Internal" (tasks list, board, detail, projects list and detail). |
| 11 | QA decision 2 | docs/04 §3 holds. RLS let HR, Talent, Finance and the Founder file self-tasks (15_work #18 showed it), so `work_tasks_flow` refuses a signed-in insert by those roles (42501). UI: HR, Talent, Finance and the Portal Admin get the no-access panel on /tasks, /tasks/new and /tasks/[key]; the Founder reads with no New task link, no N, and no moves. |
| 12 | projects.value | Column grant: table SELECT on projects revoked from authenticated, granted on every column but value; `private.projects_hidden(id)` (definer) returns value when the caller can see the project and is Founder, BH, DMH, OH, Head of Sales, Team Lead or Finance; `public.projects_public` (security_invoker) adds it (docs/04 §6 pattern). UI reads value from projects_public only for those roles and hides the column and fact for others. |
| 13 | Badges | The stub is deleted; tasks and projects use P1-T10's `@/components/threads/ThreadBadge` (the AppShell provides its PopoverProvider). No P1-T13 frontend AlertBadge exists on the merged tree, so `tasks/_shared/AlertBadge.tsx` stays a stub with its TODO. |

Notes for the reviewers:

- projects.value roles: "TL and above" read as Founder, BH, DMH, OH, Head of Sales and Team Lead, plus
  Finance. The AM is excluded. docs/04 §6 lists the AM and the Head of Sales as fee readers on
  contracts; if the AM should read project values too, it is one name in `projects_hidden`.
- Open observation, not closed: docs/04 §3 gives Sales head S, Sales O and Sales ops O for tasks
  (no W), but the RLS lets them file self-tasks; the coordinator's decision named only HR, Talent,
  Finance and the Founder, so I left Sales as is.
- QA's job expectation in qa_p1t14_probes was `'1'` with a TODO; the real count is 4 (the window
  3 to 10 March adds Wednesday 10th, Saturday 6th and Sunday 7th from the weekend template, and
  Tuesday 9th from the bad-items template). I set 4 and said why in the file.

### Test files changed and why

Mine:
- `triggers/work_tasks.test.sql` (plan 77 to 118). Changed where the decided behaviour changed: the
  key tests (a sent key is replaced), #25 (a typed submitted_at with the move is 42501; submit with a
  link and no time is 1), the comment_link note (no to_value). New round 2 block for every fix
  above, including the projects.value matrix (rows `1 1 1 0 0 0 0 1 1 1 0 0 0 0`, value
  `1 1 1 0 0 0 0 0 1 0 0 0 0 0`, null `0 0 0 0 0 0 0 1 0 1 0 0 0 0`, from kdb probe output).
- `triggers/qa_p1t14_probes.test.sql` (QA's, plan 74 to 75): todo markers removed; #15 and #16 now
  expect 42501 (H-1); the 'QA typed' fixture is filed assigned (it was submitted); #35 expects the AM's
  reassign to be 42501 (N-3 kept) and the BH to hand it on; a sent duplicate key is replaced (no
  23505), now two assertions; the forged alerts note is refused for the assignee and an
  owner-inserted row still leaves the rule at 1; the job count is 4.

Other files, because the decided behaviour changed:
- `rls/01_grants` (P1-T03, plan 30 to 31): projects in the hidden-column lists, `{value}`, 16 views,
  16 accessors.
- `rls/03_policy_shape_t04` (P1-T04): projects.value in the 35 hidden columns and the Founder audit
  allowlist (only the Founder reads project audit rows), 16 `*_public` views, and projects excluded
  from the H-2 "checked by its row alone" test (its content check reads id, owner, brand, department
  and unit; value decides nothing).
- `rls/15_work` #18: self-task insert is 42501 for the Founder, HR, Talent and Finance.
- `rls/24_security_r2` #58: task 1 is submitted first, since approval needs submission (L-3).
- `rls/25_workflow_integrity` #132, `rls/27_column_guards` #31, `rls/29_column_guards` #3: the row is
  found by title, since a sent key is replaced.
- Merge-only: `rls/22_collab` #32/#33 and `rls/qa_p1t04b_probes` #27 (above).

### Mutants (4, on the riskiest new rules; each applied on kdb, then restored)

| Mutant | Killed by |
|---|---|
| M1 `task_events_insert` without `to_value is null` | work_tasks #101 "D3: a note carries no from_value or to_value" |
| M2 `work_tasks_flow` keeps a signed-in caller's key | work_tasks #9 and #83 (and 49 errors from the duplicate keys that follow) |
| M3 decision allowed before submission (`and false`) | work_tasks #90, #91 |
| M4 `projects_hidden` returns value to every reader | work_tasks #112, #114 |

After restore: `ok triggers/work_tasks.test.sql plan=118 ok=118 not_ok=0 errors=0`.

### Gates (real output)

```
$ kdb.sh up p1t14 <wt>   (fresh, final tree)
kdb kdb-p1t14 ready: 38 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t14
$ kdb.sh all p1t14 <wt>  (timeout 2700)
ok alerts/01_engine_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok alerts/02_task_rules.test.sql plan=35 ok=35 not_ok=0 errors=0
ok alerts/03_audit_ignore.test.sql plan=13 ok=13 not_ok=0 errors=0
ok alerts/04_update_rules.test.sql plan=31 ok=31 not_ok=0 errors=0
ok alerts/05_other_rules.test.sql plan=47 ok=47 not_ok=0 errors=0
ok alerts/06_lifecycle.test.sql plan=52 ok=52 not_ok=0 errors=0
ok alerts/07_rule_values.test.sql plan=44 ok=44 not_ok=0 errors=0
ok alerts/08_round3.test.sql plan=65 ok=65 not_ok=0 errors=0
ok alerts/90_no_hidden_text.test.sql plan=9 ok=9 not_ok=0 errors=0
ok alerts/qa_p1t13_probes.test.sql plan=199 ok=199 not_ok=0 errors=0
ok auth/auth_hook.test.sql plan=172 ok=172 not_ok=0 errors=0
ok auth/ban_check.test.sql plan=29 ok=29 not_ok=0 errors=0
ok auth/google_identity_shape.test.sql plan=24 ok=24 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
ok helpers/00_search_path.test.sql plan=9 ok=9 not_ok=0 errors=0
ok helpers/01_identity.test.sql plan=45 ok=45 not_ok=0 errors=0
ok helpers/02_working_time.test.sql plan=39 ok=39 not_ok=0 errors=0
ok helpers/qa_p1t02_probes.test.sql plan=46 ok=46 not_ok=0 errors=0
ok imports/imports.test.sql plan=89 ok=89 not_ok=0 errors=0
ok rls/00_rls_guard.test.sql plan=2 ok=2 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=31 ok=31 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok rls/10_org.test.sql plan=98 ok=98 not_ok=0 errors=0
ok rls/11_clients.test.sql plan=31 ok=31 not_ok=0 errors=0
ok rls/12_catalogue.test.sql plan=54 ok=54 not_ok=0 errors=0
ok rls/13_sales.test.sql plan=60 ok=60 not_ok=0 errors=0
ok rls/14_billing.test.sql plan=15 ok=15 not_ok=0 errors=0
ok rls/15_work.test.sql plan=78 ok=78 not_ok=0 errors=0
ok rls/16_agency.test.sql plan=78 ok=78 not_ok=0 errors=0
ok rls/17_studio.test.sql plan=13 ok=13 not_ok=0 errors=0
ok rls/18_tech.test.sql plan=22 ok=22 not_ok=0 errors=0
ok rls/19_insight.test.sql plan=22 ok=22 not_ok=0 errors=0
ok rls/20_management.test.sql plan=30 ok=30 not_ok=0 errors=0
ok rls/21_people.test.sql plan=83 ok=83 not_ok=0 errors=0
ok rls/22_collab.test.sql plan=53 ok=53 not_ok=0 errors=0
ok rls/23_platform.test.sql plan=50 ok=50 not_ok=0 errors=0
ok rls/24_security_r2.test.sql plan=115 ok=115 not_ok=0 errors=0
ok rls/25_workflow_integrity.test.sql plan=159 ok=159 not_ok=0 errors=0
ok rls/26_security_r3.test.sql plan=38 ok=38 not_ok=0 errors=0
ok rls/27_column_guards.test.sql plan=103 ok=103 not_ok=0 errors=0
ok rls/28_column_guards.test.sql plan=31 ok=31 not_ok=0 errors=0
ok rls/29_column_guards.test.sql plan=59 ok=59 not_ok=0 errors=0
ok rls/90_perf.test.sql plan=19 ok=19 not_ok=0 errors=0
ok rls/qa_p1t04b_probes.test.sql plan=36 ok=36 not_ok=0 errors=0
ok rls/qa_p1t04p_probes.test.sql plan=14 ok=14 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2480 ok=2480 not_ok=0 errors=0
ok search/search_rpc.test.sql plan=103 ok=103 not_ok=0 errors=0
ok seed/seed_shape.test.sql plan=24 ok=24 not_ok=0 errors=0
ok threads/01_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok threads/02_visibility.test.sql plan=26 ok=26 not_ok=0 errors=0
ok threads/03_policies.test.sql plan=32 ok=32 not_ok=0 errors=0
ok threads/04_notify.test.sql plan=32 ok=32 not_ok=0 errors=0
ok threads/05_status.test.sql plan=29 ok=29 not_ok=0 errors=0
ok threads/06_attachments_realtime.test.sql plan=20 ok=20 not_ok=0 errors=0
ok threads/07_badges.test.sql plan=14 ok=14 not_ok=0 errors=0
ok threads/08_claims.test.sql plan=15 ok=15 not_ok=0 errors=0
ok threads/09_sessions.test.sql plan=9 ok=9 not_ok=0 errors=0
ok threads/10_security_r2.test.sql plan=31 ok=31 not_ok=0 errors=0
ok threads/11_qa_r2.test.sql plan=15 ok=15 not_ok=0 errors=0
ok triggers/audit.test.sql plan=90 ok=90 not_ok=0 errors=0
ok triggers/audit_hardening.test.sql plan=55 ok=55 not_ok=0 errors=0
ok triggers/qa_p1t05_probes.test.sql plan=32 ok=32 not_ok=0 errors=0
ok triggers/qa_p1t14_probes.test.sql plan=75 ok=75 not_ok=0 errors=0
ok triggers/work_tasks.test.sql plan=118 ok=118 not_ok=0 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=65 tests=5595 failed_files=1
```

Only auth/session_check #10 fails, as allowed.

```
$ supabase db reset; supabase gen types typescript --local > web/src/types/database.ts  (shared stack, lock 17:55:28Z-18:02:15Z)
reset exit=0
Applying migration 20261223170000_06_triggers_work.sql...
Applying migration 20261223170100_06b_task_alert_rules.sql...
Finished supabase db reset on branch p1-t14.
gen exit=0 lines=5638
released
released 18:02:15Z

$ pnpm typecheck; pnpm lint; pnpm format:check
✓ Types generated successfully
typecheck exit=0
lint exit=0
All matched files use Prettier code style!
format exit=0

$ pnpm test
 Test Files  51 passed (51)
      Tests  790 passed (790)
test exit=0

$ pnpm build   (.next removed afterwards)
✓ Compiled successfully in 31.4s
build exit=0

$ python spec/spec.py
ok: 113 tables, 1563 columns, 73 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2480 schema tests
$ git diff --stat -- docs/05-data-model.generated.md spec/schema.json spec/schema.sql   (vs the index: only the deliverable_url description, which comes from my spec.py edit; a rerun changes nothing)
 3 files changed, 3 insertions(+), 3 deletions(-)
```

e2e: not run locally (speed rules). f08-tasks and qa-p1t14-pages are typechecked and linted above; I read both against the changes (sequence keys still match /KG-\d+/, the team lead still sees the value, the real badge has the same "Remarks on ..." name when there are no remarks, the Portal Admin no-access case is unchanged).

### git status --short (round 2 working-tree changes over the staged merge)

```
MM docs/05-data-model.generated.md
 M orchestration/reports/P1-T14-build.md
MM spec/schema.json
MM spec/schema.sql
MM spec/spec.py
 M supabase/migrations/20261223170000_06_triggers_work.sql
MM supabase/tests/rls/01_grants.test.sql
MM supabase/tests/rls/03_policy_shape_t04.test.sql
MM supabase/tests/rls/15_work.test.sql
MM supabase/tests/rls/22_collab.test.sql
MM supabase/tests/rls/24_security_r2.test.sql
MM supabase/tests/rls/25_workflow_integrity.test.sql
AM supabase/tests/rls/27_column_guards.test.sql
AM supabase/tests/rls/29_column_guards.test.sql
AM supabase/tests/rls/qa_p1t04b_probes.test.sql
 M supabase/tests/triggers/qa_p1t14_probes.test.sql
 M supabase/tests/triggers/work_tasks.test.sql
 M web/src/app/(app)/projects/[code]/page.tsx
 M web/src/app/(app)/projects/_lib/data.ts
 M web/src/app/(app)/projects/page.tsx
 M web/src/app/(app)/tasks/[key]/page.tsx
 M web/src/app/(app)/tasks/_components/TaskList.tsx
 M web/src/app/(app)/tasks/_lib/access.ts
 M web/src/app/(app)/tasks/_lib/data.ts
 M web/src/app/(app)/tasks/_lib/errors.ts
 M web/src/app/(app)/tasks/_lib/schema.ts
 M web/src/app/(app)/tasks/_lib/tasks-lib.test.ts
 M web/src/app/(app)/tasks/new/page.tsx
 M web/src/app/(app)/tasks/page.test.tsx
 M web/src/app/(app)/tasks/page.tsx
MM web/src/types/database.ts
?? supabase/migrations/20261223170100_06b_task_alert_rules.sql
?? web/src/app/(app)/tasks/_components/NewTaskShortcut.tsx
```

Staged by the merges (not listed): the P1-T04b and P1-T13 files, and the removal of `tasks/_shared/ThreadBadge.tsx`. kdb was taken down at the end (`kdb.sh down p1t14`).

## Round 2b

Fixes for the round 2 re-check (QA FAIL on D9; security PASS with N-1 to N-6), on HEAD 2999984 (with the
coordinator's f3ea844 Cancel-button fix). Nothing is committed; the unmerged migration
`20261223170000_06_triggers_work.sql` is edited in place. Database results come from my kdb
(`kdb-p1t14`). No e2e ran locally (speed rules); CI runs f08-tasks and qa-p1t14-pages.

### Decisions applied

| # | Decision | What changed |
|---|---|---|
| 1 | D9 option (a) | **Database.** F6: only the roles docs/04 §3 gives W file tasks, self-tasks included (BH, DMH, Operations Head, Account Managers, Team Leads, employees). The Founder, Head of Sales, Sales exec, Sales Ops, HR, Talent, Finance and the Portal Admin get 42501 ("this role does not file tasks; ..."). New F8: those seven non-Founder roles change a task only while they are its assignee (42501 "this role changes only the tasks assigned to it"), so HR can no longer edit or cancel the seed tasks it filed for Talent as their reviewer (KG-1033/1034 class). The Founder stays read-only (RLS gives it no update). **UI.** `tasksAccess` is now `work` / `own` / `read` (no `none`). `own` roles get /tasks with My tasks only (no Team tasks, no Review queue, no New task, no N), the detail page of any task they can see, and the assignee's moves only on their own tasks; /tasks/new shows the no-access panel with "Your role does not file tasks...". An alert link such as /tasks/KG-1031 now opens for HR. |
| 2 | N-1 | A signed-in insert gets `new.id := gen_random_uuid()` and `new.template_id := null` (both are already `@sys` in the spec: `id` is generated with `by=["sys"]`, `template_id` is tagged), so no recurring occurrence can be squatted. |
| 3 | N-2 | F4 also refuses an approval by the person who made the move to submitted (`task_events` status event, actor = caller): 42501 "the person who submitted the task does not approve it". Approval only, as decided; changes requested is not affected. |
| 4 | N-4, value readers | `private.can_hold_project_value(brand)`: the Founder, BH, Finance, Head of Sales, or the AM of the project's brand (`brands.account_manager_id = me`). `projects_hidden` returns a row for every project the caller can see (as the other `*_hidden` accessors do, which rls/24's parity test needs) with the value only for holders. New trigger `work_projects_value` (BEFORE INSERT OR UPDATE, signed-in callers): nobody writes a value they cannot hold (42501; on update the caller must hold it for the old and the new brand). Spec: `projects.value @sales_head/am/bh/founder/finance` (was `@tl/sales_head`); column comment in the migration matches the generated text. UI: the value column is shown to the four roles and to AMs; an AM sees the value of its brands' projects and "Not shown" elsewhere; TL, DMH and OH see no value column. |

Side effects to note:
- **Imports.** `templates/import/README.md` (generated) now lists projects.csv fillers as AM, BH, Finance,
  Founder, Head of Sales and Team Lead, because the template's other columns still come from `@tl`. A TL
  importing a row with `value_inr` set would be refused by `work_projects_value` if the import runs as the
  signed-in person; the import engine is P1-T08's, so check it there.
- **Upserts.** Because the sent id is replaced before the conflict check, an upsert on tasks by a signed-in
  caller never meets an existing row: it files a new task instead (rls/25 #3, below).
- **Types.** No public table, view column or function changed (the new functions are private, and comments are
  not in the generated types), so `database.ts` is unchanged and I did not take the shared lock.

### Test files changed and why

- `triggers/work_tasks.test.sql` (plan 118 to 134). New helper `pg_temp.rekey`: fixtures filed by a person
  are moved to their fixed ids as the owner after the insert (N-1). The self-task test covers all eight
  non-filing roles, with the new message. The projects.value block expects Founder and BH only on the internal
  project (was Founder, BH, DMH, TL). The new round 2b block covers D9/F8 (HR and the Sales exec make their own
  assignee moves, HR reads its task, and HR cannot change a task it reviews but is not assigned to), N-1,
  N-2 (TL submits on behalf: approval 42501, BH approves), and N-4 (brand AM reads and writes, an AM of
  another brand does not, TL cannot write or insert a value, BH can, TL still edits other columns).
- `triggers/qa_p1t14_probes.test.sql` (QA's; plan stays 76): #37 now expects `1142501`, because the TL who
  submitted on the assignee's behalf no longer approves (N-2; it was `111`); the AM's own brand task is moved
  to t(8) after insert (N-1, `pg_temp.rekey`); QA's #76 uses Finance instead of the TL, which is no longer
  a value role, so the assertion still kills QA's mutant M2.
- `rls/15_work.test.sql` #18: Head of Sales, Sales exec and Sales Ops self-tasks are now 42501.
- `rls/25_workflow_integrity.test.sql` #3: the upsert route is `1` (it files a new self-task and never
  reaches T1, whose id it cannot send), was 42501.
- UI: `tasks/page.test.tsx` (own roles see My tasks only and no New task; values for the BH; the TL sees no
  value column; the AM sees its brand's value and "Not shown"), `tasks/_lib/tasks-lib.test.ts` (access map,
  value roles, new error texts).
- e2e (not run, typechecked and linted): `qa-p1t14-pages.spec.ts`. The Portal Admin case is now "own tasks
  only, files none, no projects": /tasks shows My tasks with no New task, /tasks/QAK-1 shows "Task not found",
  and /tasks/new and the projects pages show no access. The Team Lead's projects list no longer shows a value
  column or ₹1,25,000. f08-tasks needed no change: the Team Lead files and the Employee works.

### Mutants (4, on kdb; each applied, tested, restored)

| Mutant | Killed by |
|---|---|
| M1 F6 without the three Sales roles | work_tasks #88 (self-task matrix) |
| M2 N-1 off (sent id kept) | work_tasks #124 |
| M3 N-2 off | work_tasks #126, #127 |
| M4 any AM holds every brand's value | work_tasks #130 |

After restore: `ok triggers/work_tasks.test.sql plan=134 ok=134 not_ok=0 errors=0`.

### Gates (real output)

- Spec: `python spec/spec.py` printed `ok: 113 tables, 1577 columns, 74 enums, 117 KPIs, 45 alert rules,
  29 notification kinds, 41 import templates, 2497 schema tests`; a second run gave no change (the
  generated docs, schema.json, schema.sql and the import README are in the diff from the first run).
- kdb, fresh `down` then `up`: `kdb kdb-p1t14 ready: 41 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t14`.
- kdb all (timeout 2700 s):
  ```
  FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
  not ok 10 - sign-out: the session's refresh tokens went with it
  kdb summary: files=75 tests=6042 failed_files=1
  ```
  session_check #10 is the known local GoTrue failure, unrelated to this task; every other file passes.
- Web: `typecheck exit=0`, `lint exit=0`, `All matched files use Prettier code style!` (`format exit=0`),
  `Test Files  51 passed (51)` / `Tests  795 passed (795)` (`test exit=0`),
  `✓ Compiled successfully in 16.0s` (`build exit=0`). `web/.next` removed.
- Types: no public table, view column or function signature changed (the new functions are in `private`,
  the trigger is on an existing table), so `database.ts` is unchanged and the lock was not taken.
- e2e: not run (speed rules); the changed spec is typechecked and linted.
- Not committed. `git status --short`: 23 modified files (docs/05, docs/06, this report, spec/schema.json,
  spec/schema.sql, spec/spec.py, the 06 work triggers migration, rls/15, rls/25, triggers/qa_p1t14_probes,
  triggers/work_tasks, templates/import/README.md, web/e2e/qa-p1t14-pages.spec.ts and 10 files under
  web/src/app/(app)/tasks and projects).

## Round 2c

Re-check 2 (`orchestration/reports/P1-T14-recheck2.md`, on 53f6e5f): QA FAIL on D13, security PASS. Worked on the
head after 53f6e5f (2f531b0, with the reviewer's qa_p1t14_probes #77 and the tighter rls/25 #3). The unmerged
migration `20261223170000_06_triggers_work.sql` is edited in place, as before.

### Decisions applied

| Item | Decision | Change |
|---|---|---|
| D13 | The Founder is strictly read-only on tasks (docs/04 §3 "R") | F8 refuses every signed-in update by the Founder, 42501 `tasks: the Founder reads tasks only (docs/04 §3)`, with no assignee, assigner or reviewer exemption. The Founder already filed nothing (F6). |
| D13 | Nobody assigns a task to the Founder | On a signed-in insert, and on a signed-in update that changes `assignee_id`, an assignee whose role is founder gets 22023 `tasks: the Founder reads tasks only, so no task is assigned to the Founder (docs/04 §3)`. `tasks.create_recurring` now skips a template whose department lead is the Founder (the seed's `management` department), counted with the skipped templates, so trusted code does not file one either. |
| D13 | Seed | KG-1039 is assigned to the Business Head (was the Founder). KG-1038 keeps the Founder as `assigned_by` and reviewer; F8 refuses the Founder there. The seed's task comments say why. |
| D15 | Notes follow changes | `task_events_insert` (hand-written `note` and `comment_link` rows only) also requires that the caller is not the Founder, and that a caller in the seven F8 roles is the task's assignee. Status events (written by `work_tasks_log` as the owner) and thread remarks (P1-T10) are untouched. |
| D14 | A reader's empty hint | `/tasks` shows the Founder (`read`) "No tasks here." on every empty view; `own` keeps "Tasks assigned to you show here, nearest due first."; `work` keeps each view's hint. |
| P1-T16 | `handoffsAccess()` in `tasks/_lib/access.ts` | access.ts is not touched this round. |

Not changed and worth knowing: KG-1038's reviewer is still the Founder, who can no longer decide a review, so if
it is ever submitted someone else with review rights has to decide it. It is a draft in the seed, so nothing is
stuck today; whether a Founder may be named reviewer at all is open for the coordinator.
`can_edit_task` gives update rights to an assignee or a reviewer (and the managers), not to `assigned_by` alone,
so on KG-1039 the Founder's update is 0 rows (RLS) and on KG-1038 it is 42501 (F8).

### Tests changed

- `triggers/work_tasks.test.sql`: plan 134 to 144, a round 2c block. No seed task is assigned to the Founder and
  KG-1039 is the BH's; the Founder edits neither KG-1038 (42501) nor KG-1039 (0 rows); on a task assigned to it
  the Founder neither moves, edits nor notes it (`42501 42501 42501`); on a task it filed and reviews it neither
  cancels nor reschedules it; the BH files no task for the Founder (22023, and the message) and does not
  reassign one to it (control: to the TL, 1); the job skips a Founder-led template; HR adds no note to the
  task it filed for Talent, while Talent and the BH do (`42501 1 1`).
- `tasks/page.test.tsx`: the Founder's empty Mine, Team and Review views show "No tasks here." and no
  "Use New task" or "assigned to you" text.
- No other pgTAP file assigned a task to the Founder or relied on KG-1039's assignee (grep and the full run
  below). e2e: none of the specs signs in as the Founder or reads KG-1038/KG-1039, so no spec changed.
- Mutants: none run this round (not asked; each new rule has a direct assertion above).

### Gates (real output)

- Spec: no spec change this round. `python spec/spec.py`: `ok: 113 tables, 1577 columns, 74 enums, 117 KPIs,
  45 alert rules, 29 notification kinds, 41 import templates, 2497 schema tests`, and no generated file in the diff.
- Targeted run on a fresh up (before the full run): `ok triggers/qa_p1t14_probes.test.sql plan=77`,
  `ok rls/15_work.test.sql plan=78`, `ok rls/25_workflow_integrity.test.sql plan=159`,
  `ok rls/27_column_guards.test.sql plan=103`, `ok rls/24_security_r2.test.sql plan=115`,
  `ok rls/03_policy_shape_t04.test.sql plan=42`. work_tasks first gave `not ok 136` and `not ok 138`
  (`have: 42501 0`): the Founder's update on a task it only filed is 0 rows under RLS, so the fixture now makes
  the Founder t(50)'s reviewer and #136 expects `42501 0`; then `ok triggers/work_tasks.test.sql plan=144 ok=144`.
- kdb, fresh `down` then `up`: `kdb kdb-p1t14 ready: 42 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t14`.
- kdb all (timeout 2700 s):
  ```
  FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
  not ok 10 - sign-out: the session's refresh tokens went with it
  kdb summary: files=76 tests=6119 failed_files=1
  ```
  6119 = re-check 2's 6108 + qa #77 + the 10 new work_tasks assertions. session_check #10 is the known kdb gap.
- Web: `typecheck exit=0`, `lint exit=0`, `All matched files use Prettier code style!` (`format exit=0`),
  `Test Files  51 passed (51)` / `Tests  798 passed (798)` (`test exit=0`), `✓ Compiled successfully in 33.4s`
  (`build exit=0`). `web/.next` removed.
- Types: no public table, column or function signature changed (a policy, trigger logic and the job), so
  `database.ts` is unchanged and the lock was not taken.
- e2e: not run (speed rules); no spec changed.
- Not committed. `git status --short`: the migration, `supabase/seed.sql`, `triggers/work_tasks.test.sql`,
  `tasks/page.tsx`, `tasks/page.test.tsx` and this report.

### Round 2c follow-up: the Founder is never a task's reviewer (coordinator)

- `06_triggers_work` F8 block: naming the Founder as reviewer is refused with 22023 `tasks: the Founder reads
  tasks only, so no task is reviewed by the Founder (docs/04 §3)`, on a signed-in insert and on a signed-in
  change of `reviewer_id` (header updated). `tasks.create_recurring` sets no reviewer, so it needs no rule;
  its Founder-lead skip (above) stays.
- Seed: KG-1038's reviewer is now the Business Head; `assigned_by` stays the Founder. KG-1038's assignee is
  also the BH, so F4 will keep the BH from deciding its review once the BH works it, and another reviewer
  would have to be named. It is a draft, so nothing is stuck today; flagged for the coordinator.
- Web: `tasks/_lib/errors.ts` words the three Founder refusals ("The Founder reads tasks only, so a task cannot
  be assigned to the Founder.", "... so the Founder cannot be a task's reviewer.", "The Founder reads tasks
  only."); `tasks-lib.test.ts` pins them. The pickers still list the Founder (the same list feeds "who can
  unblock it"); the database refuses and the form shows the sentence.
- Tests:
  - `triggers/work_tasks.test.sql` plan 144 to 147: the seed check now also covers reviewers and KG-1038
    (`0 true true`); the Founder's edit of KG-1038 is now `0` rows (it is no longer its reviewer), so the
    assertion reads `0 0`; new: the BH files no task with the Founder as reviewer (22023), the message on a
    reviewer change, and the change to the Founder `22023` with the control (the BH names itself, `1`).
  - `rls/25_workflow_integrity.test.sql` (P1-T04b's) #14, #17, #18: the Founder's column of the reviewer
    matrices is now `22023` (the trigger refuses before RLS's 42501), with a comment.
- Gates:
  - Affected files on a fresh up: `ok triggers/work_tasks.test.sql plan=147 ok=147`, `ok
    triggers/qa_p1t14_probes.test.sql plan=77`, `ok rls/15_work.test.sql plan=78`, `ok rls/27_column_guards.test.sql
    plan=103`; rls/25 first gave `not ok 14, 17, 18` (`have: founder 22023`, `want: founder 42501`), then after
    the pin change `ok rls/25_workflow_integrity.test.sql plan=159 ok=159`.
  - kdb all on a fresh `down` + `up` (`kdb kdb-p1t14 ready: 42 migrations ...`):
    ```
    FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
    not ok 10 - sign-out: the session's refresh tokens went with it
    kdb summary: files=76 tests=6122 failed_files=1
    ```
  - Web: `typecheck exit=0`, `lint exit=0`, `All matched files use Prettier code style!`, `Test Files  51 passed
    (51)` / `Tests  799 passed (799)`, `✓ Compiled successfully in 20.3s` (`build exit=0`); `web/.next` removed.
  - `python spec/spec.py`: ok, no diff. Types unchanged (no lock). e2e not run, no spec changed. Not committed.

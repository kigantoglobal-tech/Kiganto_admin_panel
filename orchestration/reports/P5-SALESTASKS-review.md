# P5-SALESTASKS: review (security and QA)

Reviewed: `7d2d463e..7fb17dae`, 31 Dec 2026, by somebody who did not build it. Probes: `tools/review_probes/stasks1` (`prelude.sql` goes before each). No product code was changed.

Roles below: "the head" is the Head of Sales.

## Security

### What opened, before and after

Two databases with the same people and data, 212 migrations and 212 + this one. 25 people: the 14 roles, a second Head of Sales, a second Business Head, a cover for the head and for HR, two exited people (one a former head), a Team Lead of SEO and of Studio, employees. `world.sql`, 19,375 answers on each side:

| Asked | Answers | Differences |
|---|---|---|
| Rows read of every table and view of `public` (tasks, events, reviews, blockers, handoffs, deliverables, SOW lines, remarks, notifications, alerts, KPIs, scores, projects, brands) | 2,900 | 0 |
| 25 acts on 19 tasks | 11,875 | 152, all the two Heads of Sales |
| `can_see_task`, `can_edit_task`, `can_check_task`, `task_edit_rights`, `task_assignee_lacks_client` | 2,375 | 20, all the two Heads of Sales |
| A new task for every person | 725 | 50, all the two Heads of Sales |
| Functions without arguments (home, live pages, scores and others) | 1,475 | 16, in `lead_posts`, `latest_changes` and `home_work`. Printed for four people (Business Head, Operations Head, the head, an SEO employee), without times, ids and sequence numbers: 0 |
| Recurring lists, projects, brands, SOW lines, handoffs, decisions, blockers | 25 | 1: the head changes 13 blockers instead of 6 (finding 4) |

Nobody lost anything. No cover, no exited person and no former head gained anything. Reading is unchanged.

### Refused, as it should be

Naming themself reviewer in another team; taking a task over; approving their own, that of the other Head of Sales, one they handed in themself, or one of another team, also while covering for that team's lead; a task of the Business Head moved out of Sales; another `assigned_by`, `source` or milestone; a batch with one wrong row (nothing is filed); a former head; an exited assignee. A sent id, key, creator and the review times are replaced by the database. A client on the task opens neither the client nor its projects or SOW lines to whoever gets it.

### Findings

**1. Medium. Work that was handed in or approved can still be moved to another person or day, and that changes a score.**

docs/04 note 26 and the trigger say that the person and the due time stay once the work is handed in, "because they count in that person's score". The check in `private.work_tasks_flow` looks only at the status and the assignee of that moment, so there are two ways round it.

a) *Cancel, change, re-open*, with the ordinary buttons of the task page: an SEO employee hands in on time. The head cancels (allowed), re-opens (allowed) and then edits the day or the person (allowed, it is "assigned" again). `score2.sql`: due in three days and handed in, afterwards due in 4 seconds: `emp_01` (closed in time) 0 of 2.

b) *Through a sales person*, by a direct call: the head files for a sales executive, approves and closes it, then changes the assignee to a Studio employee. The old assignee is one they check, so nothing refuses it. `score.sql`: the Studio employee did nothing and has `emp_01` 2 of 2 and `emp_02` 1 of 1, 100 percent. This is also an approval by the head that ends up on another team's person. In the same way the head can do the steps and the evidence while the task is with a sales person, hand it in, and give it to the SEO employee as submitted work (`around.sql`, C).

*Fix:* for the head, once `submitted_at` or `reviewed_at` is set, refuse another person or due time unless both the old and the new assignee are people they check; and let that hold in `cancelled` and after a re-opening too. A cancelled task that was handed in then stays cancelled, or comes back with the same person and day. Add a and b to `12_sales_head_tasks`.

**2. Medium. After changing only the person, the task stays in the old team: its lead approves, and the person's own lead cannot.**

The user was told that the person's own Team Lead or head checks the work; docs/04 says that the task stands in the department of whoever gets it. That is enforced for a new task, not for a change of person. "Edit the task" has no department and sends only the person (`tasks/actions.ts`, `editTask`), and `can_write_task` accepts `p_department_id = old.department_id`. A live sheet does the same.

`around.sql`, B: given to an SEO employee, then to a Studio employee. The Studio lead: "no task you can move to that status". The SEO lead: approved. From a sales person to a Studio employee, without a reviewer: only the Business Head can approve. `private.renew_checkers` does not mend it (0 changed). It works if the head names the right reviewer, or moves the department in the same call.

The Business Head's edit has the same gap from before (`parity.sql`). For the head it is new and against their own rule.

*Fix:* in the trigger and in `can_write_task`, ask `private.task_fits` for the head whenever the person or the department changes, and let the edit form send the department with the person, as New task does. Better for everybody who edits.

**3. Low. A task can be filed, or moved, with a due time in the past.** The head files one for a Studio employee that was due nine days ago: `emp_01` 0 of 2 and `emp_02` 0 of 1 at once (`score2.sql`). Others who give tasks can do this already in their own scope; now one more person can do it to the whole company. *Fix:* refuse a due time before now for people the head does not check. Whether that should hold for everybody is for the user.

**4. Low. The head can change and resolve the blockers of a task they gave to another team.** They can also give a blocker to another owner (`around2.sql`, J). It follows from `can_edit_task`, is written nowhere, and does not fit "the work is not theirs". *Fix:* leave the head out in `can_edit_blocker_for` for people they do not check, or write it down as wanted.

**5. Low. The head can close a sales person's task that was never handed in or approved,** also one they handed in themself and so may not approve. A Team Lead can do the same today, so this is parity and not a new kind of hole. *Fix:* only `approved` to `closed`, for the head at least.

### Migration

Applies in one transaction to an installed state of 212 migrations with people and data. Seven functions patched, four new, one policy changed; no other function, right or policy differs. In the patched functions the only lines that went are the ones it replaces, so no earlier change is lost. The three helpers in `private` can be run by nobody.

## QA

### The time limit in `notifications/04_message_fixes`, test 23

The same file in turn on two copies of one database, with processor time beside the clock (`test23_cpu.sql`):

| | runs | failed | "handed in", median processor time |
|---|---|---|---|
| without the migration | 14 | 1 | 3,000 ms |
| with it | 15 | 2 | 3,160 ms |

It also fails **without** the migration (round 2). In all three failures the step waited: 3,040 ms of work in 6,341 ms, 3,740 in 6,985, 3,470 in 6,365. Slow runs came on both sides (without it up to 14,490 ms). An earlier uncontrolled series had 2 slow runs of 6 with it and 0 of 5 without; one of them ran beside my own unit tests. So the migration is not the cause. The difference of the medians, about 5 percent, is within the spread. Changing 1,000 tasks as a signed-in Business Head, Team Lead or employee takes about the same processor time on both sides. The test compares two clock times and will fail now and then on a busy machine. *Suggestion, not a finding:* compare processor time, or try the step again once.

### Entry points

New task, a remark, an alert, a decision, a direct call, a batch and a live sheet all give the same rule and plain words. The CSV file of tasks stays closed to the head. In a sheet: wrong department, steps, evidence, approval and a new day after handing in are refused with the reason.

### Web

Read, and the unit tests run. New task, N and the list are shown to the head; Recurring work is not. The buttons on a task match what the database allows. The list of people has a label, a field to find somebody, a spoken count, and keeps whoever is chosen.

**6. Low. Somebody without a department.** For the DMH (a unit, no department) the form leaves "Sales", and the refusal says "Choose the department of the person who gets the task", which does not exist. The head has to guess one of the Agency. *Fix:* choose the first department of that person's unit, or name the unit in the message.

### Tests run

```
DB, 212 + 1 migrations, fresh: access, delivery, kpis, sheets, threads, rls (the task and Head of Sales files), triggers/work_*,
  imports/golive, notifications/04       kdb summary: files=89 tests=4919 failed_files=20
  (the 20 are names of data files that my list held by mistake, "missing ..."; every test file in it is ok)
DB, alerts/06 and 1*, calendar, schema, imports/golive, search, handover
                                         kdb summary: files=24 tests=4044 failed_files=0
vitest, tasks, decisions, layout, threads, home, lib, roles     Test Files 86 passed (86), Tests 1479 passed (1479)
pnpm typecheck                           no errors
```

### Not checked

A browser, 375 px by eye, and the e2e specs (GitHub runs them); `kdb.sh all`; lint, format and build (the builder's word); the real Supabase project; two sessions at once; mutants. The home and live-page functions were compared by a digest for all 25 people, and printed for four.

FAIL

# P5-TASKS build report

Branch p5-tasks, from 921d9e98. Nothing committed. One migration, `20261227100000_44_tasks_handoffs_decisions.sql`. No new table or column, no new dependency. **Not run:** the build and the browser tests (GitHub runs them).

## Findings, each checked before building

| Finding | True? | Now |
|---|---|---|
| S-3 no edit of a task | Yes. The database allowed it, but not for the lead who got a recurring task: an assignee never reassigns | "Edit the task" on the task page; "Hand the task to somebody else" for that lead |
| S-2 stale saves | Yes, all three | Refused; the typed text stays; "Load the new values" |
| M-4 = S-5 handoff without a task | Yes | Accept asks for person and due time and makes the task in one step; "Make the task" later |
| M-5 = A-4 sources | Yes | "Create follow-up task" on a decided decision; tick "Process improvement" on New task |
| S-21 Defer | Yes. Also: a deferred decision was never looked at again | Defer asks for a day after today; the alert speaks when that day is over |
| L-3 project on New task | Yes | Projects of the chosen client and internal ones |
| L-4 = S-8 menu | Yes | Handoffs and Blockers under Work, and links on `/tasks` |
| S-9 remarks bar | Yes | On Sales, Tasks, People and Calendar |

## How it works

- **Editing.** `public.task_edit_rights` says which form the page shows: all, details (a reviewer from outside the department and the client), hand_on, none. The policies and `guard_tasks` decide every save, as before. Only changed fields are written, over the row read a moment before (`updated_at`), and only while they hold what the form was filled with. So two people who change different things both succeed.
- **In review** the person and the due time stay. **Approved, closed, cancelled:** no form. This is a rule of the form and its action; by a direct API call an approver could still do it, as before.
- **Assignee who left:** stays as "(now)" in the list, the page says so, and the database refuses to give a task to somebody who left (new tasks too). **Assignee who cannot open the client:** a hint, not a refusal, because Studio works for clients its people are not on.
- **Handing on:** recurring tasks only, own department, before the work starts, person and reviewer only. Not the due date.
- **Handoffs:** `public.accept_handoff` locks the handoff and uses the one rule that exists for who may accept (`can_write_handoff`), so a change of p5-cover there counts here too. The task gets the client also when the receiving lead does not have it. Nobody can change `handoffs.task_id` by hand any more. The words come from the first remark on the handoff and can be edited before saving.
- **Role profiles** have no version, and HR and IT edit different parts. `public.save_role_profile` compares the parts that are saved with what the person saw. It runs as the caller.

## Decisions I took

1. The remark badge of a handoff stays on the client (or the Tasks page) once there is a task. It would have moved to the task, and the brief would have vanished from the handoff.
2. `decision_overdue` also covers a deferred decision after its new day (spec text changed). The tile "Decisions past their date" on Home still counts open ones only; Home is not mine.
3. A lead who had already accepted a recurring task can hand it on, but then somebody else approves it (existing rule). The page says so.
4. Whoever raised a decision can also file its follow-up tasks, not only the Founder and the Business Head.
5. The icons are ones the menu already has (Handoffs as Handover, Blockers as Alert rules), because the icon map belongs to p5-shell.

## Edits outside my own files

`lib/nav.ts` (two entries), one line and an import in `sales/page.tsx`, `people/page.tsx`, `calendar/page.tsx`, `admin/role-profiles/*`, `decisions/_lib/registers.ts` (messages). Patched in place in the database: `can_write_task_columns`, `guard_tasks`, `guard_handoffs`, `alerts.rule_decision_overdue`. Spec: the condition text of `decision_overdue`.
Tests changed because the page or the form changed: calendar, people, reviews, sales, handoff page, registers, refused-saves, role-profiles actions, nav.
Docs: 02 (F8, F9, F22), 03a (generated), 04 §4, 09 §4, training/team_lead.

## Merging into p5-round2 (it moved on while I built: p5-offline, p5-ophead)

`git merge-tree` against 75ad11b2 finds three conflicts, all small:

| File | Resolution |
|---|---|
| `admin/role-profiles/_components/RoleProfileEditor.tsx` | `await answerOr(saveRoleProfile(edit, filled.start), asMessage, "harmless")`, then my `setStale(...)` line |
| `decisions/_components/DecisionForms.tsx`, `tasks/_components/BlockerForms.tsx` | my side; the shared `useFilledAction` already has the wrapper |

One more line, without a conflict: in `tasks/_components/HandoffForms.tsx` the new `HandoffTaskForm` needs `keepTyped(makeHandoffTask, "harmless")` (a second press makes no second task). This branch does not have `lib/keep-typed.ts`, so I could not write it here. `src/keep-typed.test.ts` fails until it is there. I made this merge in a scratch copy; results below.

`database.ts` lacks the five new functions; they are called with `as never` until it is regenerated. This branch sends no message.

## Results

Database, every file once on a fresh `up`, in three parts at the same time against one database:

```
kdb kdb-tsk ready: 161 migrations
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0          (#10, the known gap)
kdb summary: files=63 tests=5498 failed_files=1
FAIL alerts/qa_r3_recheck.test.sql   ERROR: deadlock detected
FAIL kpis/06_home.test.sql           ERROR: deadlock detected
kdb summary: files=64 tests=7453 failed_files=2
FAIL triggers/qa_p1t05_probes.test.sql   ERROR: deadlock detected
kdb summary: files=63 tests=5310 failed_files=1
```

The three deadlocks come from the parts running side by side. The same files alone:

```
ok alerts/qa_r3_recheck.test.sql plan=66 ok=66 not_ok=0 errors=0
ok kpis/06_home.test.sql plan=59 ok=59 not_ok=0 errors=0
ok triggers/qa_p1t05_probes.test.sql plan=32 ok=32 not_ok=0 errors=0
ok triggers/tasks_handoffs_p5.test.sql plan=44 ok=44 not_ok=0 errors=0
```

Two people accept the same handoff at the same moment (two sessions, one waits for the other):

```
 person 02 | t (created) | KG-1518
 person 09 | f           | KG-1518
 tasks made: 1
```

Mutants, each put back afterwards; all four are caught by `triggers/tasks_handoffs_p5.test.sql`:

| Taken out | Tests that fail |
|---|---|
| a handoff that has a task gives it back | 35, 36 |
| only the receiving side accepts | 30, 31, 32 and three more |
| the decision must be decided | 22 |
| role profile: compare with what was seen | 40, 41 |

Web:

```
typecheck 0   lint 0   format:check 0
pnpm test --maxWorkers=2:  Test Files  233 passed (233)   Tests  3662 passed (3662)
```

An earlier full run, at the same time as the database suite, had one failure (focus in `HandoverBoard.test.tsx`, a file I did not touch); it passed in this one.

The scratch merge with p5-round2: typecheck 0; the tests of tasks, decisions, handoffs, role profiles, people, forms and lib, with `keep-typed.test.ts`: 58 files, 1059 tests passed. The database suite was not run on the merge.

Browser steps written, not run: `f08-tasks` (edit a task, hand on a recurring one), `f09-f22-registers` (accept a handoff with its task, follow-up task of a decision). No browser step for the two-person refusals; unit and database tests cover them.

`git status --short`:

```
 M docs/02-system-design-flows.md
 M docs/03a-alert-rules.generated.md
 M docs/04-roles-permissions.md
 M docs/09-ui-ux-spec.md
 M docs/training/team_lead.md
 M spec/alert_rules.json
 M spec/spec.py
 M web/e2e/f08-tasks.spec.ts
 M web/e2e/f09-f22-registers.spec.ts
 M web/src/app/(app)/admin/role-profiles/_components/RoleProfileEditor.tsx
 M web/src/app/(app)/admin/role-profiles/_lib/profile.ts
 M web/src/app/(app)/admin/role-profiles/actions.test.ts
 M web/src/app/(app)/admin/role-profiles/actions.ts
 M web/src/app/(app)/admin/role-profiles/page.tsx
 M web/src/app/(app)/blockers/[id]/page.tsx
 M web/src/app/(app)/blockers/actions.ts
 M web/src/app/(app)/calendar/page.test.tsx
 M web/src/app/(app)/calendar/page.tsx
 M web/src/app/(app)/decisions/[id]/page.tsx
 M web/src/app/(app)/decisions/_components/DecisionForms.tsx
 M web/src/app/(app)/decisions/_components/DecisionTable.tsx
 M web/src/app/(app)/decisions/_lib/data.ts
 M web/src/app/(app)/decisions/_lib/registers.test.ts
 M web/src/app/(app)/decisions/_lib/registers.ts
 M web/src/app/(app)/decisions/_lib/schema.ts
 M web/src/app/(app)/decisions/actions.ts
 M web/src/app/(app)/handoffs/[id]/page.test.tsx
 M web/src/app/(app)/handoffs/[id]/page.tsx
 M web/src/app/(app)/handoffs/actions.ts
 M web/src/app/(app)/people/page.tsx
 M web/src/app/(app)/people/people-pages.test.tsx
 M web/src/app/(app)/people/reviews-pages.test.tsx
 M web/src/app/(app)/sales/page.test.tsx
 M web/src/app/(app)/sales/page.tsx
 M web/src/app/(app)/tasks/[key]/page.tsx
 M web/src/app/(app)/tasks/_components/BlockerData.ts
 M web/src/app/(app)/tasks/_components/BlockerForms.tsx
 M web/src/app/(app)/tasks/_components/BlockerHandoffNav.tsx
 M web/src/app/(app)/tasks/_components/HandoffData.ts
 M web/src/app/(app)/tasks/_components/HandoffForms.tsx
 M web/src/app/(app)/tasks/_components/HandoffList.tsx
 M web/src/app/(app)/tasks/_components/NewTaskForm.tsx
 M web/src/app/(app)/tasks/_lib/data.ts
 M web/src/app/(app)/tasks/_lib/errors.ts
 M web/src/app/(app)/tasks/_lib/schema.ts
 M web/src/app/(app)/tasks/actions.ts
 M web/src/app/(app)/tasks/new/page.tsx
 M web/src/app/(app)/tasks/page.test.tsx
 M web/src/app/(app)/tasks/page.tsx
 M web/src/components/forms/refused-saves.test.tsx
 M web/src/lib/nav.test.ts
 M web/src/lib/nav.ts
?? orchestration/reports/P5-TASKS-build.md
?? supabase/migrations/20261227100000_44_tasks_handoffs_decisions.sql
?? supabase/tests/triggers/tasks_handoffs_p5.test.sql
?? web/src/app/(app)/decisions/_components/DecideForm.test.tsx
?? web/src/app/(app)/handoffs/actions.test.ts
?? web/src/app/(app)/tasks/_components/TaskEditForm.test.tsx
?? web/src/app/(app)/tasks/_components/TaskEditForm.tsx
?? web/src/app/(app)/tasks/edit-task.test.ts
```

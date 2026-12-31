# P5-SALESTASKS: the Head of Sales gives tasks (Q-50)

Branch `p5-salestasks` from 7d2d463e. Migration `20261231010000_06_sales_head_tasks.sql`. e2e label e2e81. Builder report, 31 Dec 2026.

The brief said "Sales and Sales Operations only". While it was being built the coordinator passed on the user's later answer: **to anybody**. What is here follows that later answer; the first version was never committed.

## The rule as built

| | Tasks the Head of Sales gave | Given by somebody else to Sales / Sales Operations, and standing there | Given by somebody else, elsewhere |
|---|---|---|---|
| Read | as before (who files a task reads it) | as before | as before: a sales person's task only |
| Words, client, project, reviewer, priority, effort, cancel with a reason, notes | yes | yes, as a Team Lead | no |
| Person and due time | yes; in another team until it is handed in | yes, within the two departments | no |
| Steps and evidence | in another team no | yes, as a Team Lead | no |
| Approve, ask for changes | only the people they check (Q-48, unchanged) | yes, unchanged | a sales person's: unchanged |

Never their own task: not approved, handed on, cancelled or moved.

- **Giving:** the same people as the Business Head (tested as equal sets), with a client or project they see. The task stands in the department of whoever gets it (`private.task_fits`).
- **One list:** which departments are "sales" comes from `private.task_check_rule` only.
- **Entry points:** New task, N, the palette, an alert, a remark, a decision and a live sheet that acts for them all pass the same trigger and policy.
- **Page:** the assignee list shows everybody under their department, with a field that finds a name or a department. For the Head of Sales the department follows the person. The same list and field are there for everyone who files or edits tasks; their rights are the same as before.

## Decisions taken (the narrower way each time)

1. In another team they do not touch steps, evidence or the decision, and once the work is handed in the person and due time are fixed by the database. These count in that person's score.
2. A task the Business Head gave to a sales person cannot be moved to another team by them. They give a new one.
3. A task of a sales person that stands in another department stays "check only": a Team Lead cannot change another department's tasks either.
4. Recurring work: the page and the menu entry stay closed to them, although they now "file tasks". A recurring task that comes to them as lead of Sales is not handed on by them.
5. Handoffs unchanged: they still cannot ask for or accept one.
6. CSV `tasks`: still loaded by the Founder, the Business Head and the Portal Admin only. No Team Lead may load it either.
7. A cover of their approvals checks, and gives and changes nothing.
8. `/tasks` now opens on Team tasks for them, as for everybody else who files tasks.

## Proof that nobody else changed

The same 6,916 questions (14 roles; 16 actions on 25 tasks, new tasks for 18 people and oneself, the edit form) on a database without the migration and on one with it:

```
  6916 before.txt
  6916 after.txt
changed answers by role:
     77 hos|yes
lost:
0
```

## A fault found on the way

A task from a remark was refused when its owner was in another team: linking it to the remark (`source`, `source_ref`) counted as a change to its progress. Fixed in the migration, and tested.

## Older tests changed because the rule changed

`access/03_full_rights_matrix`, `alerts/13_alert_tasks`, `delivery/10_who_checks`, `delivery/11_checker_stays_right`, `imports/golive` (list of roles in the message), `rls/15_work`, `rls/34_role_sales_head`, `triggers/work_tasks`, and `web/e2e/f19-homes.spec.ts`. In `rls/34` the tasks they may update went from 2 to 14: twelve they gave (five to the Account Manager) and their own two.

## Mutants (4 of 4 caught by `delivery/12_sales_head_tasks`)

```
1 their own task too                            FAIL ok=47 not_ok=2
2 any department                                FAIL ok=44 not_ok=5
3 decides on what they gave to another team     FAIL ok=47 not_ok=2
4 hands what others gave to another team        FAIL ok=48 not_ok=1
```

## Gates

```
python spec/spec.py            ok: 126 tables, ... 2960 schema tests; no diff
kdb.sh all, fresh up           kdb summary: files=232 tests=20516 failed_files=3
pnpm typecheck                 clean
pnpm lint                      0 errors, 6 warnings (none in a file of this task)
prettier --check .             All matched files use Prettier code style!
pnpm test                      Test Files 305 passed (305), Tests 4712 passed (4712)
pnpm build                     exit 0
```

The three files that failed in `all`:

1. `access/03_full_rights_matrix` (2 tests): pinned who gives and changes tasks. Updated to the new rule afterwards and run again on a fresh database: `ok plan=469 ok=469`. The whole suite was not run a second time; only this test file changed.
2. `auth/session_check` #10: the known gap of the stand-in database.
3. `notifications/04_message_fixes` #23, a **time limit** (2,000 tasks handed in at once: 5,971 ms, limit 3,930). It then passed on its own (`ok plan=47 ok=47`), but was slow once more in between (18,675 ms in one step). So both databases were timed in turn:

   ```
   without the migration   handed in 2,016 to 2,678 ms, never slow (3 single runs and the rounds in turn)
   with it                 handed in 2,121 to 2,814 ms; one round 7,956 ms
   ```

   The usual times are about the same. In the slow round the step without any message was slow too (5,219 ms against about 1,400), while the database of another helper went to full load. That points to the PC and not to the migration, but the slow runs all fell on the side with it (3 of about 15), so it is not proven. **Look at this test in the CI run.**

## Not done here

- The browser test `f08-sales-head-tasks.spec.ts` and the changed line in `f19-homes.spec.ts` were typechecked and linted, not run. They run in GitHub.
- `web/src/types/database.ts`: to be regenerated. New: `public.can_head_task(uuid)`. The web calls it with the same cast as `can_check_task`, so it typechecks without.
- LOG.md and BUILD_PLAN.md are not edited (tools/AGENT_RULES.md).

---

# Part 2: the Head of Sales answers handoffs (31 Dec 2026)

Both open questions of part 1 were answered with yes. **1.** Tasks from the Head of Sales count in the score like every other: papers only (Q-50, docs/04 note 26). **2.** The Head of Sales answers handoffs to Sales and Sales Operations. Migration `20261231011000_08_sales_head_handoffs.sql`; part 1's migration is unchanged. This replaces decision 5 of part 1 for answering; asking for a handoff stays closed to them.

## As built

- **What:** read, accept (with the task, or make it later), decline with a reason, mark done with the notes. Tested as equal, act by act, to what a Team Lead does with a handoff to their department.
- **Which departments:** `private.sales_departments()`, so `private.task_check_rule`. No second list.
- **Both sides of one handoff:** the Team Lead's rule is: whoever asked never answers, nor whoever covers the approvals of the one who asked. A handoff between two departments of the same lead that somebody else asked for, they do answer. The Head of Sales has exactly this.
- **The task:** the existing `accept_handoff`, for somebody of the two departments. The Business Head and the Founder still choose anybody.
- **Home:** the handoff stands under Waiting for my decision. For all 14 roles the home lists exactly what they can accept.
- **Alert `handoff_not_accepted`:** lead of the department, else (Sales, Sales Operations) the Head of Sales, else as before: head of the unit, Operations Head, Business Head. One alert for each handoff. Before, one to Sales Operations, which has no lead, went to the Operations Head, who cannot accept it.
- **There is no message at the moment a handoff is asked for**, for a Team Lead either. The home shows it at once, the alert comes after a working day.
- **Stand-in:** as for a Team Lead. Whoever covers the approvals reads these handoffs; only a Team Lead, the Digital Marketing Head or the Operations Head among them also answers. A sales executive or an Account Manager who covers cannot, just as for a Team Lead.
- **Page:** "Incoming" shows both departments, the list of people has only theirs, and "Next to act" says Head of Sales where no lead is named.

## Proof that nobody else changed

4,200 questions (14 roles, 22 handoffs, 12 acts and the home, and asking) on the database of part 1 and with the new migration: 31 answers changed, all for the Head of Sales, all to yes.

Changed tests: `rls/90_perf` (its list of reach functions has one more). The rest passes unchanged.

## Gates of part 2

Mutants, 4 of 4 caught by `delivery/13_sales_head_handoffs`: every cover answers; every department; the task for anybody; the alert passes by. 13 affected database files: `tests=964 failed_files=0`. The whole suite was stopped after 152 files (only the known `auth/session_check` #10 had failed) when part 3 came; the run planned for the end of part 3 did not happen, see there.

Regenerate `web/src/types/database.ts`: `public.can_head_task(uuid)`, `public.sales_handoff_departments()`. The browser test (second case in `f08-sales-head-tasks.spec.ts`) was typechecked and linted, not run.

---

# Part 3: repairs after the independent check (31 Dec 2026)

The check of part 1 is `P5-SALESTASKS-review.md` in this folder (FAIL: 2 Medium, 4 Low). Its probes were no longer in the reviewer's folder, so the cases were built again from its text. Migration `20261231010000` was changed, as it is installed nowhere real.

| # | Repair | Test (`delivery/12_sales_head_tasks`) |
|---|---|---|
| 1 | For the Head of Sales, person and due time stay for good once the work was handed in, in every team and every way. `private.was_handed_in` reads the history, not the status. | among them 37, 38, 40; sheet 79 |
| 2 | Head of Sales, Business Head, Founder: a task that stands in the department of its person moves with the person (department, branch), and a reviewer who may not check the new one is replaced. A department chosen in the same change stays. Team Leads: unchanged. | among them 45, 46, 47; and in a sheet |
| 3 | The Head of Sales sets no due time that is over. | 54, sheet 79 |
| 4 | Blockers of tasks they gave: kept, written in docs/04 note 26. | yes |
| 5 | Closing a sales person's task that was never handed in: kept as a Team Lead, written down. | yes |
| 6 | Somebody without a department: the form empties the department and names those that fit; the refusal names the branch. | 59, and the form's unit test |

Without the repair these tests fail: five mutants (1, 2 department, 2 checker, 3, 6), all caught.

**Added on the way**
- A task from a remark that is late already would have been refused by repair 3, and that page asks for no day. For the Head of Sales it now gets the usual two working days.
- For the Head of Sales the department also follows when the old one does not fit the new person at all, not only when it was the old person's.
- "Edit the task" takes over the checker the database named, so the form does not call it somebody else's change.

**Consequences to know**
- When a sales person leaves with a task that was handed in once and is not closed, the Head of Sales cannot hand it over. The Business Head or the Founder can.
- To somebody without a department the task stays in the department it is in.

## All roles, before and after parts 2 and 3 together

11,116 questions on the database of part 1 (7fb17dae) and on the final one:

```
tasks     8 hos|no    person and day of the four handed-in tasks of the sales people
handoffs 31 hos|yes
```

No other role changed. This counts what is allowed. What a change of person by the Business Head and the Founder does to the department is new and wanted (repair 2).

## Gates, final tree

The PC was switched off on 31 Dec 2026, so the last run was stopped.

**Proven on the final code** (2fd7a55b)
```
delivery/12_sales_head_tasks      80 of 80
triggers/work_tasks, triggers/tasks_handoffs_p5, delivery/10, delivery/11, delivery/13, access/03, access/04
                                  kdb summary: files=7 tests=1008 failed_files=0
spec check                        no diff (run in part 2; part 3 changes no spec)
pnpm typecheck                    clean (before one last small change to NewTaskForm.tsx; the build after it passed)
pnpm lint                         0 errors, 6 warnings, none in a file of this task
prettier --check .                clean
pnpm build                        exit 0
pnpm test                         4715 passed, 1 failed, of 4716
```

**Not proven**
- **`kdb.sh all` was not run on the final code.** It had not started when it was stopped. The last whole run is the one of part 1. After the repairs of part 3 these were not run again: `sheets/*`, `handover/*`, `kpis/*`, `notifications/*`, `rls/*`, `imports/*`. Repair 2 also changes what the Business Head's and the Founder's change of person does, so `handover/*` and `sheets/*` are the ones to look at first in GitHub.
- **One unit test failed in the full run:** `admin/integrations/page.test.tsx`, "the first save keeps its message after the page is read again". No file of that page or of `keep-typed.ts` is changed on this branch, and all 305 files passed in part 1. In the full run of part 2 one test failed too; its name was not kept, and every file passed when run in groups. It looks like load on the PC, but it was not run alone again, so this is not proven.
- The browser tests: written, typechecked and linted, never run.

New for `database.ts` besides the two of part 2: `public.task_stays_with_person(uuid)`.

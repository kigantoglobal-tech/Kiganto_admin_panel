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

# P5 recurring details build report

On 66f9fc60 (branch p5-recurring). Nothing committed, nothing remote, no browser test run, no `.env*`, the shared stack not started.

**Types must be regenerated:** four columns of `task_templates` and the function `public.recurring_stops`. `H/tools/gentypes.sh` needs the shared stack, so `web/src/types/database.ts` is untouched. The web typechecks without it.

User decision, 27 Dec 2026: repeating tasks also hold a client, instructions, a due time and a first day.

## What changed

| Where | What |
|---|---|
| `spec/spec.py` and its generated files | `task_templates.brand_id`, `instructions`, `due_time`, `starts_on` |
| `20261227060000_06_recurring_details.sql` | the columns and an index; trigger `guard_task_templates`; `private.recurring_client`; `public.recurring_stops()`; table `private.recurring_stops`; `tasks.create_recurring` from its last (only) definition, 20261223170000 |
| `/tasks?tab=templates` | four optional fields in the form (add and change); client, instructions, first day, due time and the reason for a stop in the list |
| docs/02 F8, runbook "Known limits", Team Lead guide | the new behaviour; the line "without a brand, a brief" is gone |
| Tests | the two lists of guard triggers in `rls/02` and `rls/27`; `delivery/08_recurring_details.test.sql` (37), unit tests, one longer e2e test in `f08-tasks.spec.ts`, the accessibility record filled |

Policies and grants of `task_templates` are unchanged. Its grants are for the whole table, so they cover the new columns.

## Decisions

1. **Saving:** the client must be one the writer may file tasks for (the rule of `can_write_task`; the Business Head and the Founder: any) and must not have left. A hidden client and one that does not exist get the same answer. Only a changed value is checked, so a client the writer cannot open stays when they change the name.
2. **Running:** the question is about the lead of the department, who gets the tasks, and not about the writer. When the writer leaves or loses the client, the work goes on.
3. **No task** is made when the client has left, is paused, has only ended contracts, or is not one the lead has; nor for a day after the client's last day (on notice, or an end that is decided). A client without any contract can be used.
4. **Who sees it:** the page gives the reason to everybody who reads the list. Whoever may not open the client reads only "the client is not active now". The lead gets one notification per stop, on the first night a task is really left out, and so does the Business Head or the Founder if they changed the template last. It uses the existing kind `decision_needed`, so no kind is added.
5. **It goes on by itself** when the client does. Days that are over are not made up for.
6. **Due time:** within the office hours when saved, now 9:30 am to 6:30 pm, refused otherwise. On a day off the task moves to the next working day at the same time, as before. If the office hours change later, a time outside them moves to their start or end.
7. **First day:** one in the past changes nothing, because the job never looks back. Moved earlier, only the days between are added; moved later, tasks already made stay. Task ids are made as before, so nothing is made twice.
8. **Stale forms:** the four values are part of the version the form sends. An old form, also one from before this change, is refused and overwrites nothing.
9. The form says "Brand", as the New task form does.

## Results

```
kdb.sh all, fresh up (159 migrations):
kdb summary: files=188 tests=18323 failed_files=3
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1     #10, the known gap of kdb
FAIL rls/02_policy_shape.test.sql plan=16 ok=15 not_ok=1    #14
FAIL rls/27_column_guards.test.sql plan=99 ok=98 not_ok=1   #2

#14 and #2 list every guard trigger. The new one, task_templates.guard_task_templates, was added to both lists
and these files run again on the same database (the whole suite was not run a second time):
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/27_column_guards.test.sql plan=99 ok=99 not_ok=0 errors=0
ok delivery/08_recurring_details.test.sql plan=37 ok=37 not_ok=0 errors=0
ok triggers/work_tasks.test.sql plan=147 ok=147 not_ok=0 errors=0
kdb summary: files=4 tests=299 failed_files=0

pnpm test        3643 passed (3643)
typecheck, lint, format:check   clean
node --test scripts/*.test.mjs  103 tests, 102 pass, 0 fail, 1 skipped
clientserver 0   clientconst 0   linkscan 17, none in the files changed here
spec check       a second run of spec/spec.py changes nothing
```

After the full web run only the expected hash of the job in `recurrence.test.ts` changed; the `tasks/` tests (139), typecheck and format were run again and pass.

Four mutants on the database, all caught: no check of the client when saving (9 tests fail), no check of the lead's client (8), first day ignored (2), told every night (2).

Found by the tests on the way: the job's table first stood in the schema `tasks`, which the backup does not copy. It is in `private` now.

`triggers/work_tasks` #135 failed once when it was run right after `up` with only one file before it, and passed on the next run. It counts task keys KG-1000 to KG-1099, so it probably depends on how many keys earlier files used. It passed in the full run.

## Left

- Regenerate the types.
- The browser test has only been typechecked and linted. GitHub must run it.
- The import sheet `task_templates.csv` has no columns for the four values. They are filled in on the page.
- A department whose lead changes during a stop: the new lead is told too. A Team Lead who wrote the template and no longer leads the department is not.

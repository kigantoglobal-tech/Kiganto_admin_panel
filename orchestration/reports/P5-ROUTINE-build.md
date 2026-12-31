# P5 ROUTINE build report: everybody gets their regular work as tasks

On 0622ecb3 (branch p5-routine). Nothing committed, nothing remote, no browser test run, no `.env*`, the shared stack not started.

**Types must be regenerated:** three columns of `task_templates`, the enum `recurring_receiver` and the function `public.recurring_people`. `web/src/types/database.ts` is untouched; the web typechecks without it (one call says `as never`).

User decision, 28 Dec 2026 (Q-48): "give everyone their work as tasks".

## What was missing

A template belonged to a department and its tasks went to the department's lead. Nobody else could get one, a task had no reviewer, and the import knew neither. Tasks themselves already worked for every role: all 14 open **Tasks**, see what is given to them and hand it in.

## What changed

| Where | What |
|---|---|
| `spec/spec.py` and its generated files | enum `recurring_receiver`; `task_templates.gives_to`, `person_id`, `for_role`; the import also takes `brand_id`, `instructions`, `due_time`, `starts_on` |
| `20261229030000_06_recurring_for_everybody.sql` | the columns and two constraints; `guard_task_templates` extended in place; `private.recurring_receivers` (who gets it), `private.task_checker` (who checks), `private.at_work_on` (leave, first and last day); `tasks.create_recurring` with a loop over the people; `recurring_stops` for one person too; `public.recurring_people` for the page |
| `/tasks?tab=templates` | the form asks **Who gets the tasks**; the list says who gets it and who checks it, or why nobody does; the Business Head and the Founder download the starter list there |
| `templates/starter/` | `task_templates.csv` (50 rows) and a README with the source of each; the same file in `web/public/starter/` for the download |
| `web/e2e/helpers/look.sql` | ten finished tasks with first reviews for each person of Finance, HR, Talent, Sales, the Account Managers and the two heads, and four templates |
| Docs | docs/02 F8, F19 and the jobs; docs/04 note 26; docs/12; runbook; training (everyone, Team Lead, Business Head); FILE_STRUCTURE |
| Tests | the made-up row of `task_templates` in `rls/92`; `/starter` as a file and no page in `internal-links.test.ts`; `delivery/09_recurring_for_everybody.test.sql` (47), unit tests, `scripts/starter-list.test.mjs`, a step in `f08-tasks.spec.ts` |

No policy and no grant of a table changed. No notification kind and no alert rule was added.

## Decisions

1. **Who may write what.** The policies stay. A Team Lead's template reaches only people of a department they lead, as a person or by role. The whole company and "every Account Manager" are for the Business Head and the Founder. Today the database lets a Team Lead give a task to anybody inside their department's list; recurring work is held narrower than that. It is asked again every night.
2. **Who checks.** The nearest manager who may approve a task by docs/04, else the Business Head, else the Founder. The Head of Sales, HR, Talent and Finance approve no task (P1-T14, D9), so they are passed over. The Business Head is checked by the Founder; the Founder has no reviewer and approves it themself (docs/04 note 15).
3. **The lead as before.** A lead who can hand a task on (Team Lead, the two heads) gets it without a named reviewer: otherwise work they hand on would be checked by their own manager and not by them. What they keep goes to their manager by `reviews_go_to`. A lead who cannot hand on (HR, Finance, Sales) has their manager named.
4. **Leave.** Whoever is on approved leave on the due day, has not started or is gone by then gets none. The lead still does, as now: it is the department's work.
5. **Active client** means client brand, active or on notice, with a contract that is not over or paused. Onboarding has its own checklist (F5).
6. **Department of a task:** the template's, else the person's own. The Digital Marketing Head has none, so theirs stands under Management.
7. **One client** goes with the lead or one person, not with a role. With "every Account Manager" each task has its own.
8. **Nothing twice:** the task id has the person (role) or the brand (Account Managers) in it. A template that is changed from one way to another gives nobody the same task again, and a new Account Manager does not get again what the former one has.
9. **"Use the starter list"** is a download and a link to Imports, not a button: the import checks a file in two steps and keeps its history, and the Business Head should take out what does not fit first.
10. **The job** is written out whole, because a loop goes around its middle. The migration stops if the job is not the one it was written from.

## The starter list

Loaded through the normal import (`public.import_rows`) as the Business Head on kdb: 50 of 50 rows. The same file a second time is refused.

| Role | Task | How often | Who checks | Source |
|---|---|---|---|---|
| Finance | Send the monthly invoices | Day 3 of the month | Business Head | docs/02 F20 "Monthly"; AM-09 |
| Finance | Follow up unpaid invoices | Every Tuesday | Business Head | docs/02 F20 "Overdue" |
| Finance | Check the payments of the month | Day 27 of the month | Business Head | docs/02 F20 "Source of truth"; docs/06 sheet payments |
| HR | Check the papers and checklists of new joiners | Every Monday | Business Head | docs/02 F21 "Joiner"; HR-02 |
| HR | Check the staff records | Day 10 of the month | Business Head | HR-01 (monthly) |
| HR | Remind people of policies not yet acknowledged | Day 20 of the month | Business Head | docs/02 F21 "Policies"; HR-06 (monthly) |
| Talent | Bring the open positions up to date | Every Wednesday | Business Head | docs/02 F21 "Hiring"; TAL-01, TAL-04 (weekly) |
| Talent | Go through offers and joinings | Day 12 of the month | Business Head | docs/02 F21 "Hiring" 4; TAL-05, TAL-06 (monthly) |
| Talent | Go through the shortlists with the hiring managers | Day 26 of the month | Business Head | TAL-03 (monthly) |
| Sales executive | Bring your deals up to date | Every Friday | Business Head | SAL-07, SAL-08 (weekly) |
| Sales executive | Complete the notes of your calls | Day 8 of the month | Business Head | docs/02 F3 "c1", "c2"; SAL-03 (monthly) |
| Sales executive | Follow up proposals without an answer | Day 22 of the month | Business Head | docs/02 F3 (proposal_followup_due, "Lost"); SAL-05 (monthly) |
| Sales Operations | Clean up the open leads and follow-ups | Every Monday | Business Head | docs/02 F2; SOP-02, SOP-04 (weekly) |
| Sales Operations | Mark duplicate leads | Day 6 of the month | Business Head | docs/02 F2 step 1; SOP-03 (monthly) |
| Sales Operations | Check how leads were given out | Day 21 of the month | Business Head | docs/02 F2 step 2; SOP-01 |
| Account Manager, for each client | Weekly client check-in | Every Tuesday | Business Head | docs/02 F7 "Health" (weekly), F14; docs/06 sheet brands |
| Account Manager, for each client | Write and send the monthly report | Day 2 of the month | Business Head | docs/02 F15 "Monthly report"; DMH-04 |
| Account Manager | Mark the invoices of your clients as sent | Day 4 of the month | Business Head | docs/04 note 6; AM-09 (monthly) |
| Account Manager | Plan the account reviews that are due | Day 18 of the month | Business Head | docs/02 F7 "Account reviews"; AM-08 (monthly) |
| Head of Sales | Go through the pipeline | Every Monday | Business Head | docs/02 F2, F3; SAL-01, SAL-02, SAL-07 (weekly) |
| Head of Sales | Look at how deals moved on last month | Day 7 of the month | Business Head | docs/02 F3 "How far the deals came"; SAL-03 to SAL-05 (monthly) |
| Head of Sales | Go through contracts that renew or end | Day 24 of the month | Business Head | docs/02 F20 "Renewal", "Ending" |
| Digital Marketing Head | Go through the health of the Agency's clients | Every Monday | Business Head | DMH-01, DMH-02, DMH-03, DMH-06 (weekly) |
| Digital Marketing Head | Check that the client reports went out | Day 6 of the month | Business Head | docs/02 F15; DMH-04, DMH-07 (monthly) |
| Digital Marketing Head | Go through the budget plans for next month | Day 23 of the month | Business Head | docs/02 F23 "Budget plans"; docs/06 sheet budget_plans (monthly) |
| Operations Head | Go through projects and late work | Every Monday | Business Head | OPS-01, OPS-04 (weekly) |
| Operations Head | Go through handoffs and blockers | Every Thursday | Business Head | OPS-02 (weekly), OPS-03 |
| Team Lead | Write the weekly summary | Every Monday, by 11:00 | Digital Marketing Head or Operations Head | docs/02 F10 "Weekly summary"; docs/06 sheet department_summaries |
| Team Lead | Check the deliverables of the month | Day 17 of the month | Digital Marketing Head or Operations Head | docs/02 F6 (deliverables_behind from the 16th; correction by the Team Lead) |
| Team Lead | Go through client feedback and issues | Day 26 of the month | Digital Marketing Head or Operations Head | docs/02 F14; TL-07 (monthly) |
| Employee, Social media | Plan next week's posts | Every Thursday | Their Team Lead | docs/06 sheet content_items (planning weekly); SOC-01, SOC-02 (weekly) |
| Employee, Social media | Check last month's posts | Day 5 of the month | Their Team Lead | docs/02 F11 "After publishing"; SOC-06 (monthly) |
| Employee, Social media | Compare planned with published posts | Day 19 of the month | Their Team Lead | docs/02 F11 "This month, planned against published" |
| Employee, Performance ads | Weekly tracking check | Every Monday | Their Team Lead | docs/02 F12 "Tracking QA", F8; ADS-06 (weekly) |
| Employee, Performance ads | Complete the change log of your ad accounts | Every Thursday | Their Team Lead | docs/02 F12 "Change log"; ADS-07 (weekly) |
| Employee, SEO | Go through the SEO content that is due | Every Wednesday | Their Team Lead | SEO-05 (weekly) |
| Employee, SEO | Technical audit of your websites | Day 5 of the month | Their Team Lead | docs/02 F13 "SEO"; docs/06 sheet seo_issues (audit monthly); SEO-01 |
| Employee, SEO | Prepare the monthly SEO report | Day 25 of the month | Their Team Lead | docs/02 F8 "Recurring work" (the monthly SEO report on the 25th); SEO-06 (monthly) |
| Employee, Influencers | Follow up creators who have not answered | Every Tuesday | Their Team Lead | docs/02 F13 "Influencer" (outreach log); INF-02 (weekly) |
| Employee, Influencers | Check usage rights and disclosure | Day 9 of the month | Their Team Lead | docs/02 F13 "Influencer"; INF-04, INF-06 |
| Employee, Influencers | Bring the creator database up to date | Day 23 of the month | Their Team Lead | docs/02 F13 "Influencer"; docs/06 sheet creators |
| Employee, Studio | Get this week's shoots ready | Every Monday | Their Team Lead | docs/02 F13 "Studio" (brief before the shoot); STU-01 (weekly), STU-02 |
| Employee, Studio | Compare the packages with what is delivered | Day 14 of the month | Their Team Lead | docs/02 F13 "Studio" (packages by brand); STU-07 |
| Employee, Studio | Check the files of delivered items | Day 28 of the month | Their Team Lead | docs/02 F13 "Studio" (handover); STU-06 |
| Employee, Kiganto AI | Bring the open defects up to date | Every Friday | Their Team Lead | docs/02 F26 "Tracking"; AI-04 (weekly) |
| Employee, Kiganto AI | Record the evaluation results | Day 11 of the month | Their Team Lead | docs/02 F26 "Tracking"; AI-03 (monthly) |
| Employee, Kiganto AI | Bring the project documentation up to date | Day 24 of the month | Their Team Lead | docs/02 F26 (docs_complete); AI-06 |
| Employee, Kiganto Tech | Bring the open defects up to date | Every Friday | Their Team Lead | docs/02 F26 "Tracking"; TEC-02 (weekly) |
| Employee, Kiganto Tech | Complete the releases and incidents | Day 11 of the month | Their Team Lead | docs/02 F26 "Tracking"; TEC-03, TEC-04 (monthly) |
| Employee, Kiganto Tech | Bring the project documentation up to date | Day 24 of the month | Their Team Lead | docs/02 F26 (docs_complete); TEC-06 |

Nothing for the Founder, the Business Head (your decision) and the Portal Admin (no work that is measured, no score).

### Tasks a month

| Who | In 30 days |
|---|---|
| Finance, HR, Talent, Sales executive, Sales Operations, Head of Sales, Digital Marketing Head, Team Lead | 6 to 7 |
| Operations Head | 8 to 9 |
| Employee: Social media, SEO, Influencers, Studio, Kiganto AI, Kiganto Tech | 6 to 7 |
| Employee: Performance ads | 8 to 9 |
| Account Manager | 2, and 5 to 6 for each client: with 6 clients about 34 |

`scripts/starter-list.test.mjs` counts every window of 30 days of 2027: never under 5 (an Account Manager from one client on).

## For p5-sheets

`task_templates` in `public.sheet_kinds()` (their `20261229000000_52_sheets.sql`, block `spec/sheet_kinds.sql`) needs this line in place of theirs. `python spec/spec.py` writes it by itself once both branches are together; the block in the migration is then copied from it:

```
    ('task_templates', 29, '{name,department_code,service_code,items,recurrence,gives_to,person_work_email,for_role,brand_slug,instructions,due_time,starts_on}', '{}', '{}', '{}'),
```

`templates/sheets/task_templates.csv` gets the same header: `name,department_code,service_code,items,recurrence,gives_to,person_work_email,for_role,brand_slug,instructions,due_time,starts_on`.

## Results

```
kdb.sh all on a fresh up (200 migrations):
kdb summary: files=221 tests=19725 failed_files=6
FAIL alerts/15_live #2                    not from here: client_report_deliveries and notifications have no line in alerts.rule_tables (p5-live)
FAIL auth/session_check #10               the known gap of kdb
FAIL delivery/08_job_time_limit #2        not from here: kiganto-live and kiganto-job-history set no time limit (p5-live)
FAIL imports/golive #19                   mine: two new constraints had no words for the import. Words added (private.import_rule)
FAIL rls/92_operations_head_units #2      mine: its made-up row names a person and no way. Test corrected
FAIL triggers/hiring #143                 order of rows of the same moment; passed when run again alone

After that, on the same database:
ok triggers/hiring.test.sql plan=183 ok=183
ok rls/92_operations_head_units.test.sql plan=29 ok=29

The final migration on another fresh up:
ok delivery/09_recurring_for_everybody.test.sql plan=47 ok=47
ok delivery/08_recurring_details.test.sql plan=37 ok=37
ok delivery/07_recurring_job.test.sql plan=9 ok=9
ok imports/golive.test.sql plan=108 ok=108
ok imports/imports.test.sql plan=97 ok=97
ok schema/00_spec_columns.test.sql plan=2851 ok=2851
ok rls/02_policy_shape.test.sql plan=16 ok=16
ok rls/27_column_guards.test.sql plan=99 ok=99
ok rls/01_grants.test.sql plan=35 ok=35
kdb summary: files=9 tests=3299 failed_files=0

Whole web run (vitest --maxWorkers=1):  Test Files 3 failed | 290 passed    Tests 3 failed | 4570 passed
  client-values.test.ts     mine, a real fault: the page took a function from a client file. Moved to recurrence.ts
  internal-links.test.ts    mine: the download is a file, not a page. Added to its list
  lib/enums.test.ts         stays red until the types are regenerated (enum recurring_receiver)
After the corrections: tasks/, client-values, client-server, internal-links and keep-typed: 228 passed. The whole run was not repeated.
typecheck, lint, format:check   clean
node --test scripts/*.test.mjs  109 tests, 107 pass, 1 skipped, 1 fail: the two jobs of p5-live without a time limit, as above
spec check                      a second run of spec/spec.py changes nothing
```

Two timing or order tests also failed once in an early partial run (`notifications/04` #23, `triggers/work_tasks` #135) and passed in the full run.

Four mutants on the database, all caught by `delivery/09`: a Team Lead may name anybody (3 tests fail), leave is not asked (4), a reviewer who may not approve (5), the same task again after a template is given in another way (3).

`look.sql` was run whole on kdb and rolled back: with it every person of the made-up company has a score but the Founder, the Business Head and the Portal Admin.

## Left

- **The user should decide:** the Business Head checks everything of Sales, HR, Talent, Finance, the Account Managers and the heads. In the made-up company that is about 125 tasks a month, 5 a working day, more than half of them the check-ins and reports of 13 clients. Lighter: let the Head of Sales and HR approve the tasks of their own people (a new right in docs/04; `TODO(user question, 2026-12-28)` in note 26), or check in with small clients every second week.
- **Closed in time means approved in time** (EMP-01, 30% of the score). Work handed in at the last hour and approved the next morning counts as in time but not as closed. The training note and the starter README say to hand in the day before.
- Regenerate the types.
- The browser step has only been typechecked and linted. GitHub must run it.
- A template that names one person who leaves makes nothing more, and the page says so; nobody gets a message, and Handover does not list it.
- Leave approved after a task was made (up to 7 days ahead) leaves the task there. It does not count for the score.

## Files

```
 M FILE_STRUCTURE.md
 M docs/02-system-design-flows.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/12-production-setup.md
 M docs/runbook.md
 M docs/training/business_head.md
 M docs/training/everyone.md
 M docs/training/team_lead.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/functions/import/templates.ts
 M supabase/tests/rls/92_operations_head_units.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M templates/import/README.md
 M templates/import/task_templates.csv
 M web/e2e/f08-tasks.spec.ts
 M web/e2e/helpers/look.sql
 M web/src/app/(app)/tasks/_components/RecurringWork.test.tsx
 M web/src/app/(app)/tasks/_components/RecurringWork.tsx
 M web/src/app/(app)/tasks/_components/TemplateForm.tsx
 M web/src/app/(app)/tasks/_lib/recurrence.test.ts
 M web/src/app/(app)/tasks/_lib/recurrence.ts
 M web/src/app/(app)/tasks/_lib/template-schema.test.ts
 M web/src/app/(app)/tasks/_lib/template-schema.ts
 M web/src/app/(app)/tasks/_lib/templates.ts
 M web/src/app/(app)/tasks/template-actions.test.ts
 M web/src/app/(app)/tasks/template-actions.ts
 M web/src/internal-links.test.ts
?? orchestration/reports/P5-ROUTINE-build.md
?? scripts/starter-list.test.mjs
?? supabase/migrations/20261229030000_06_recurring_for_everybody.sql
?? supabase/tests/delivery/09_recurring_for_everybody.test.sql
?? templates/starter/
?? web/public/starter/
```

---

# Second part: who checks (28 Dec 2026)

User decision (Q-48): the Head of Sales checks Sales and Sales Operations, HR checks Talent, the Business Head the rest that has no Team Lead or unit head. With it: the points N2, 8 and 9 of `P5-DESIGN-review-2.md`, and two leftovers of part one. On 1fd986d7, nothing committed. **This replaces what part one says about who checks** (decision 2, the "Business Head" of Sales and Talent in the table, and the first point under Left).

**Types must be regenerated** once more: `public.can_check_task` (called with `as never` until then).

## What changed

| Where | What |
|---|---|
| `20261229031000_06_who_checks.sql` | The rule stands in one list, role and department code: `private.task_check_rule`. `private.reach_checked_people` (whose tasks I read and check, covers of approvals included) and `private.check_holders` (the same the other way round, for messages) are asked by `tasks_select`, `can_see_task_row`, `can_edit_task`, `can_write_task`, `work_tasks_flow`, `can_be_task_reviewer`, `can_approve_task`, `home_task_reviews`, `readers_of`, `readable_record_ids` |
| Same file, D | `private.task_checker`: the nearest Team Lead or unit head above; else the Team Lead of the department; else the rule; else the Business Head; else the Founder. A Business Head has the Founder only (review 9) |
| Same file, D | Somebody with `working_days = '{}'` gets no recurring task and no longer stops the list for the others (review 8) |
| Same file, E | Handover: new kind "recurring work that names them". If nobody changed it, whoever may is told once, with the existing kind `decision_needed` |
| Same file, F | A list without a department is read by who gets it, who reads the tasks of one of those, the Business Head and the Founder; the same in `recurring_people` and `recurring_stops` (review N2) |
| Web | The Head of Sales and HR have **Team tasks**, **Waiting for my review** on Overview, and the Head of Sales the queue on Reviews and decisions; only the buttons of the decision; under each task that waits, "Counts as closed in time only if it is approved by ...", or "Too late to count as closed in time."; the hint of the instructions; "change what is loaded already here, not in the file" |
| Docs | docs/02 F8 and F24; docs/04 §2, a new row "Checking tasks" and note 26 (the TODO is gone); the Roles page; runbook; training of the Head of Sales, HR and the Business Head; the starter README |

## Decisions

1. **What the check gives:** reading these tasks from the start, as a named reviewer does; once handed in: start the review, approve, ask for changes, close what is approved. Title, day, person, reviewer, cancelling and notes are refused.
2. **Never** one's own, nor of somebody with the same role: both go to the Business Head.
3. **By the department of the person**, not of the task, and for all their tasks, not only recurring ones.
4. **A cover of approvals** does the same, but not for the tasks of the person who is away. A cover without another list of tasks finds them under Waiting for my decision.
5. **HR reads the tasks of Talent and no others**, but for their own and of whoever reports to them, as before.
6. **A project the checker cannot open** still stops the approval, as for every named reviewer. Tasks of Sales and Talent have none as a rule.
7. **A list for the lead that names no department** makes nothing and is still read by all, as before. One for a person with a department is read by the department, and the form says so.
8. The two lines about time are for the row of the table, not for the board.

## Results

```
kdb.sh all on a fresh up (205 migrations):
kdb summary: files=225 tests=20057 failed_files=3
FAIL auth/session_check #10          the known gap of kdb
FAIL rls/34_role_sales_head #6       expected: a plain update of a task of Sales is refused by the guard now, before it hit no row
FAIL triggers/work_tasks #122        expected: HR is refused on a task of Talent in the new words
Both pins corrected and the files run again on the same database, with delivery/10:
ok triggers/work_tasks.test.sql plan=147 ok=147 not_ok=0 errors=0
ok rls/34_role_sales_head.test.sql plan=317 ok=317 not_ok=0 errors=0
ok delivery/10_who_checks.test.sql plan=34 ok=34 not_ok=0 errors=0
kdb summary: files=3 tests=498 failed_files=0
removed kdb-rtn

Whole web run (vitest --maxWorkers=1):  1 failed | 4656 passed
  lib/enums.test.ts     database.ts on this branch does not have recurring_receiver yet
typecheck, lint, format:check   clean
node --test scripts/*.test.mjs  109 tests, 108 pass, 1 skipped
spec check                      no change
```

`delivery/10_who_checks.test.sql` (34): each of the 14 roles tries 13 things on a task of somebody of each of the 14 departments and of four people more (3276 tries), in this database and in the same one with an empty rule. The difference is exactly the Head of Sales with Sales and Sales Operations and HR with Talent, for reading and deciding, and nothing else. Also: own tasks, covers, who is told against who reads, the lists, Handover, and who reads a list without a department as all 14 roles.

Other tests changed because the rule changed: `delivery/09`, `handover/02` (one kind more), `rls/90_perf` (pins of the reach functions and their copies), `rls/34`, `triggers/work_tasks`.

Three mutants, all caught by `delivery/10`: whoever checks may change the rest too, any cover counts as a cover of approvals, everybody reads the list for one person.

## Left

- Regenerate the types. The browser step ("HR checks a task of Talent") is only typechecked and linted; GitHub must run it.
- Tasks the job made before this migration keep the reviewer they have. The new checkers may decide on them, but they wait on the other one's list.
- The sheets part (N1 of the review) is done by p5-sheets.

---

# Third part: the checker stays right (28 Dec 2026)

For major 1 and minors 3 and 4 of `P5-DESIGN-review-3.md`. On 88053c76. **Types must be regenerated:** `handoffs.not_needed`.

| Where | What |
|---|---|
| `20261229032000_06_checker_stays_right.sql`, A and B | `private.may_check_task`: may somebody who is not signed in decide on this task as its named checker. `private.task_checkers`: the order of `task_checker` as a list. `private.renew_checkers`: open tasks whose checker may not decide get the first one who may; history, and the usual message for what waits. Run by a trigger after a change of role, department, manager or employment (for the tasks these people have and those they check), every night at the start of `tasks.create_recurring`, and once by the migration, without messages |
| C | `home_task_reviews` (so the home and Waiting for my decision), the alert `task_review_waiting` and the message at handing in take a checker who may not decide for none |
| D | `task_events_insert`: who only checks a task, a cover included, writes no note on it |
| E | `handoffs.not_needed`: written only by `end_ad_request`, only for the side that asked or a head. The words of a reason decide nothing any more |

## Decisions

1. **A checker who still may decide stays**, also a Team Lead who is no longer above the person: they are named, so they may.
2. **Somebody who worked on the task, or cannot open its project, is passed over** for the next one. This closes the project gap named under "Decisions" 6 of part two as far as the nightly job and a change of people go.
3. **A cover that passes changes no name.** While a checker covers for the person who has the task, the task is on the others' lists too.
4. **A change of people is never stopped by this.** An error is a warning in the log; the second line shows the task, and the night tries again.
5. **An ad request closed by Studio** is a decline. If Studio had accepted it, it counts by the day it was accepted, so an answer in time is not lost and a late one is not hidden. "The side that asked" includes the lead of the asking department and a cover.
6. HR moving somebody into Talent stays possible, as decided; docs/04 says so.

## Results

The full suite ran in two parts, because Ubuntu was restarted during the first: 146 files, then a new database with the other 83 and the corrected ones. Together all 229 files.

```
part 1 (up to rls/90_perf):
FAIL alerts/15_live #2             the rule reads more tables now; a change of people writes the task itself, so those two functions are not followed
FAIL alerts/qa_p1t13_probes #31    its reviewer was somebody of Finance, who may not decide: the Business Head instead
FAIL kpis/06_home #46, kpis/06_home_blocks #39 #44 #45
                                   a task that names a Head of Sales for social media stands on the others' lists now: intended
FAIL auth/session_check #10        the known gap of kdb
part 2:
ok alerts/15_live 55   ok alerts/qa_p1t13_probes 199   ok kpis/06_home 61   ok kpis/06_home_blocks 45
ok delivery/11_checker_stays_right 21   ok look/04_second_look 24
kdb summary: files=83 tests=8384 failed_files=1
FAIL threads/01_shape #24          not from here: public.sheet_lists calls threads.person_sees and is not in the list of that test (sheets)
```

`delivery/11_checker_stays_right.test.sql` (21): the probes of the review (Sales to SEO by HR, Sales to Talent, the checker gets another role, both Heads of Sales have left), and then every role for 7 people, every department for 5, no manager for 6, gone for 3. After each change that can be made (at least 150) every task that waits is on the list of somebody who may approve it.

Two mutants, both caught: the lists do not look at the checker (2 tests fail), only the person who has the task counts and not the checker (3).

Web: nothing changed there; `tasks/`, home, roles and enums: 419 passed. `scripts/*.test.mjs`: 108 pass, 0 fail.

## Left

- Regenerate the types.
- `threads/01_shape` #24 is for the sheets part.
- Requests for an ad that were closed before this migration have no mark, so they count as declines. None exist outside test databases.

---

# Fourth part: speed of who checks (29 Dec 2026)

For the major of `P5-DESIGN-review-4.md`. On e04af8cc. The three migrations `20261229030000`, `031000` and `032000` were changed **in place**, as told: none is on the main branch. A database that has them already keeps the old functions; it has to be built again.

| What | Now |
|---|---|
| `private.task_checker` | Two steps: `private.checker_candidates` (cheap questions: managers above, the top, the roles of the rule for this department, the lead of the department), then `can_be_task_reviewer` about one after the other until somebody may |
| `public.recurring_people` | Who checks a person, and whether the caller opens a client, is asked once and not for every list |
| `tasks.create_recurring` | Asks who checks only for a task it makes, and once in a night for each person, department and client |
| `private.tasks_without_checker` (new) | The question "may the named checker still decide" for many tasks at once: once for each pair of people, then only the rest for each task. Used by the home, the alert and the step below |
| `private.renew_checkers` | Asks for the new checker once for each person who has such tasks. After a change of people at most 200 tasks, those that wait first; the night does the rest, and until then they stand on the lists of whoever may decide |
| `end_ad_request` | `not_needed` only for the side that asked (who asked, their cover, the lead or a head of the asking department), the Business Head and the Founder. A head of the receiving side alone closes it as a decline |

## Times

`supabase/perf/95_who_checks.sql`, on kdb: 214 people, 60 clients more, the 50 lists of the starter file, 250 open tasks with one checker.

```
              what               |  ms   | bound | verdict
 page, the Business Head         | 339.4 |  1000 | ok
 page, a Team Lead               | 339.4 |  1000 | ok
 page, an employee               | 281.5 |  1000 | ok
 the night, first time           | 702.7 | 10000 | ok
 the night, nothing to make      | 158.5 | 10000 | ok
 158 people get another manager  |  86.1 |  2000 | ok
 who checks 250 tasks leaves     | 158.8 |  2000 | ok
 home, 50 left without a checker |  49.7 |  1000 | ok
```

Before (review 4, a busier PC): page 5 to 41 s, the leaver 17.8 s, the night 62 s.

**The same answers.** The file compares with the plain rule and ends with an error on a difference: every person with their own department, a client of theirs, and a foreign department and client; every open task and its checker; as it is, after 158 people got another manager, after the checker left, and with odd people (no manager, no department, a Head of Sales who is one no more, random checkers): 0 differences. Run once more against the old functions word for word: 0 differences. `delivery/11` does the same for every person and every department of the seed.

## Results

```
A fresh up of the final migrations, the affected files:
ok delivery/11_checker_stays_right.test.sql plan=24 ok=24
FAIL look/04_second_look.test.sql plan=25 ok=24
ok delivery/10_who_checks.test.sql plan=34 ok=34
ok delivery/09_recurring_for_everybody.test.sql plan=47 ok=47
ok delivery/08_recurring_details.test.sql plan=37 ok=37
ok delivery/07_recurring_job.test.sql plan=9 ok=9
ok alerts/15_live.test.sql plan=55 ok=55
ok alerts/02_task_rules.test.sql plan=35 ok=35
ok alerts/08_round3.test.sql plan=82 ok=82
ok alerts/qa_p1t13_probes.test.sql plan=199 ok=199
ok kpis/06_home.test.sql plan=61 ok=61
ok kpis/06_home_blocks.test.sql plan=45 ok=45
ok kpis/40_performance.test.sql plan=50 ok=50
ok triggers/work_tasks.test.sql plan=147 ok=147
ok triggers/qa_p1t14_probes.test.sql plan=77 ok=77
ok triggers/people.test.sql plan=109 ok=109
ok triggers/handoffs_blockers_decisions.test.sql plan=53 ok=53
ok notifications/02_task_messages.test.sql plan=54 ok=54
ok notifications/04_message_fixes.test.sql plan=47 ok=47
ok handover/02_handover.test.sql plan=81 ok=81
ok handover/04_leads.test.sql plan=40 ok=40
ok sheets/02_all_kinds.test.sql plan=53 ok=53
ok rls/01_grants.test.sql plan=35 ok=35
ok rls/02_policy_shape.test.sql plan=16 ok=16
ok rls/27_column_guards.test.sql plan=99 ok=99
ok rls/34_role_sales_head.test.sql plan=317 ok=317
ok schema/00_spec_columns.test.sql plan=2957 ok=2957
ok access/04_full_rights.test.sql plan=256 ok=256
kdb summary: files=28 tests=5044 failed_files=1

The FAIL was my new test, which looked at the rows within the same statement; corrected and run again:
ok look/04_second_look.test.sql plan=25 ok=25 not_ok=0 errors=0
kdb summary: files=1 tests=25 failed_files=0

Web: tasks/_lib and the tiles of the home: 128 passed (one pinned hash of the job changed). scripts: 115 pass, 0 fail.
```

One mutant: without the lead of the department among the candidates; caught by the comparison in `delivery/11`.

Not run: the full database suite and the full web run.

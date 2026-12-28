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

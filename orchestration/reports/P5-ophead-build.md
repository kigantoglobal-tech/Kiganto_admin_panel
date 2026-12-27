# P5 Operations Head build report: all four units by role (Q-35)

User decision, 27 Dec 2026: the Operations Head oversees all four units (Agency, Studio, AI Studio, Tech). Built on `66f9fc60`, branch `p5-ophead`. Nothing committed, nothing remote, no `.env*`, no browser tests.

## What was done

**Database**, `supabase/migrations/20261227050000_44_operations_head_all_units.sql`. Functions are patched in place; the migration stops when a text is not found exactly once.

| Changed | How |
|---|---|
| `private.operations_unit_ids()`, `private.works_for_clients(code)` (new) | The units the role gives: every active one but `management` and `shared` |
| `private.unit_ids(boolean)` | An Operations Head has them. Every read set (`reach_*`), function per row and write rule asks this function, once per statement as before |
| `private.unit_holders(uuid, app_role[])` | The other direction (who reaches a record): mentions, reviewers, alerts |
| `kpi.overseers(date, date)` | The role's own KPIs count these units, as they were at the end of the period |
| `public.grant_remit(..)` | Refuses what the role gives already. Management, Shared functions and their departments can still be given |
| `role_profiles` | No joiner item "Grant the units and departments to oversee"; the step reads "See which units you oversee". Open items of that name are ticked, open steps renamed |

No policy, table, column or function signature changed: types need no new run. `private.reach_*` and the functions per row are untouched, so they agree as before.

**Web:** People and roles says what the role gives and offers only the rest; My access lists "Units you oversee, by role"; the New joiner panel asks nothing for this role; one empty text on the Operations Head home; role card.

**Texts:** spec.py (with what it generates), docs/02, docs/04 (note 23), docs/09, docs/12 (step 6: nothing to do), training page, QUESTIONS.md Q-35. The `TODO(Q-35)` comments stand in merged migrations, outside the functions, and stay.

## Who reads what: before and now

`supabase/tests/rls/92_operations_head_units.test.sql` fills every table with made-up rows (people, departments and units are the seed's) and compares three states with the same rows: **before** (the role gives nothing, no grants), **granted** (before, plus four unit grants) and **now**. It compares every row of every table and view of `public` with every column the person may select. `access_grants` itself is left out: it differs by design.

Rows read, all tables and views together:

| Role | Tables and views with rows, before | Rows before | Rows now | Tables that differ |
|---|---|---|---|---|
| account_manager | 105 | 1541 | 1541 | 0 |
| business_head | 132 | 3026 | 3026 | 0 |
| digital_marketing_head | 100 | 1198 | 1198 | 0 |
| employee | 47 | 789 | 789 | 0 |
| finance | 76 | 1339 | 1339 | 0 |
| founder | 135 | 3059 | 3059 | 0 |
| hr | 63 | 1154 | 1154 | 0 |
| **operations_head** | 73 | 819 | **1416** | **58** |
| portal_admin | 45 | 979 | 979 | 0 |
| sales_exec | 55 | 814 | 814 | 0 |
| sales_head | 117 | 1726 | 1726 | 0 |
| sales_ops | 78 | 1183 | 1183 | 0 |
| talent | 49 | 822 | 822 | 0 |
| team_lead | 78 | 923 | 923 | 0 |

Counts move a little between databases (seeded units get random ids, and rows are dealt out by id); the test compares rows, not these numbers.

- **Now = four grants**, row for row, for reads, for an update of every row of every table, and for 14 new rows in every table.
- **More than before** (58): ad_accounts 2 -> 14; ad_campaigns 3 -> 14; ad_change_log 3 -> 14; ad_creatives 3 -> 14; ad_metrics_daily 3 -> 14; ad_spend_intraday 1 -> 14; alerts 0 -> 1; blockers 3 -> 9; brand_contacts and brand_contacts_public 3 -> 9; brand_links 2 -> 10; brands 1 -> 5; budget_plans 0 -> 12; calls 4 -> 10; campaign_creators 0 -> 14; client_issues 3 -> 11; client_report_deliveries 2 -> 10; client_reports 3 -> 11; competitor_snapshots 0 -> 7; competitors 0 -> 12; content_items 4 -> 14; contract_services and contract_services_public 1 -> 5 (fee hidden); creator_outreach 0 -> 14; creators and creators_public 0 -> 14; defects 0 -> 13; department_summaries 0 -> 7; evaluations 1 -> 14; incidents 2 -> 10; influencer_campaigns 0 -> 14; kpi_measurements 0 -> 10; kpi_targets 0 -> 7; message_reactions 3 -> 11; milestones 0 -> 12; monthly_deliverables 1 -> 12; onboarding_items 2 -> 11; project_members 2 -> 11; projects and projects_public 1 -> 19; recommendations 0 -> 12; releases 2 -> 9; seo_issues, seo_keywords 3 -> 14; seo_metrics_daily 1 -> 14; seo_sites 2 -> 14; social_accounts 4 -> 14; social_metrics_daily 5 -> 14; sow_items 4 -> 14; sows 3 -> 14; studio_items 1 -> 14; task_events 1 -> 11; task_templates 1 -> 7; tasks 6 -> 38; thread_messages 5 -> 11; thread_participants 2 -> 12; threads 2 -> 10; tracking_checks 0 -> 14.
- **Nothing more, held by name in the test:** contracts, invoices, payments, opportunities, proposals, people_private, people_costs, hr_requests, leave, performance reviews, setup requests, joiner sheets, onboarding checklists, hiring, audit log, settings, other people's daily updates.
- Unit by unit without a grant: brand, service, project, task, weekly summary and scorecard of each of the four; nothing of Shared functions. Projects are changed and added in the four units, refused in the other two.

Mutants, each caught: Shared functions included (8 tests fail); a Team Lead given the units (test 3); `unit_holders` without the role (test 14); `kpi.overseers` without it (test 20).

## Commands and real output

```
$ kdb.sh up oph; kdb.sh all oph          (fresh database, final SQL and tests)
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it      <- the known gap of the stand-in
kdb summary: files=188 tests=18306 failed_files=1
ok rls/92_operations_head_units.test.sql plan=22 ok=22 not_ok=0 errors=0

$ python spec/spec.py                    (again, nothing further changes)
ok: 122 tables, 1804 columns, 74 enums, 117 KPIs, 46 alert rules, 30 notification kinds, 41 import templates, 2809 schema tests

$ pnpm typecheck / lint / format:check   (web)
typecheck exit 0
lint exit 0
All matched files use Prettier code style!

$ pnpm exec vitest run <people-roles, people, settings, role-profiles, home, lib, client-values, client-server>
 Test Files  56 passed (56)
      Tests  1068 passed (1068)
```

An earlier run of the same unit tests, beside typecheck and lint, had 3 failures of 5 to 7 seconds each (`reviews-pages`, `client-server`, `client-values`); alone they pass. I take them for time limits on a busy PC. The first full pgTAP run after the migration had 42 failing files: those listed below and `auth/session_check`.

The update of rows that exist already (joiner item, step, role profile) was tried on made-up rows in a rolled-back transaction: item ticked, step renamed, an item typed by hand kept.

## Speed

`supabase/perf/93_volume.sql` and `94_page_statements.sql` (30,000 tasks, 7,000 remarks, 12,000 alerts), 74 statements for the Operations Head, with the role's units and without them (then Studio and Tech by the seed's grants). Milliseconds, this PC:

| Statement | Without | Now | Digital Marketing Head, for comparison |
|---|---|---|---|
| home tile dept-alerts | 53 | **452** (461 to 535 when repeated) | 51 to 79 |
| alerts my_alerts | 622 | 706 | 579 to 714 |
| home tile approvals | 489 | 403 | |
| home tile weekly-summaries | 453 | 375 | |
| home tiles dept-overdue, dept-review | 37, 33 | 70, 68 | 36, 35 |

Everything else is within noise and none is over 1 second. **dept-alerts is over the 300 ms goal**, and that is real. The policy of `alerts` works out all readable remarks once, as soon as one alert is about a remark and its owner is not below the reader. The Alerts tab pays the same already. An Operations Head with four grants pays it too (461 to 506 ms), so it is not the new code but the wider reach. Not changed: it means a rewrite of the alerts policy.

## Tests that pinned the old behaviour

In each, only the Operations Head's place in the row of 14 answers changed (checked by a script that compared all 14), unless said.

- `access/03`, `alerts/05`, `alerts/09_client_issue_rule`, `alerts/11`, `alerts/qa_p1t13_probes`, `kpis/02`, `kpis/03`, `kpis/06`, `kpis/31`, `rls/15`, `16`, `20`, `22`, `23`, `24`, `25`, `27`, `29`, `32`, `33`, `37`, `38`, `threads/02`, `03`, `05`, `06`, `08`, `10`, `11`, `12`, `triggers/ads`, `deliverables`, `influencers`, `qa_p1t14_probes`, `seo`, `work_tasks`.
- `alerts/13_alert_tasks`: the brand has a live Agency line now, and one new test holds the refusal without one (see below).
- `rls/15_work`: the three tests of a cover use Talent instead of the Operations Head, who has the department anyway now.
- `kpis/04_later_changes`: switches the role's units off in its transaction, because it is about grants that start and end.
- `handover/01`: gives Shared functions instead of Tech; new test for the refusal. `imports/brand_uploads` D3, D4, D6: sees all brands, still assigns only in units they head.
- `triggers/person_setup`: the joiner item is gone. `rls/90_perf`: fingerprints of the two changed functions, and of the two new ones.
- `supabase/seed.sql`: the two old grants stay (such rows go on working); comment only.
- e2e `f01-homes`: its grant of the Agency is gone; the home has to show the Agency's overdue task by role. Not run here (CI).

## Decisions taken

1. **"All four units" = every active unit but Management and Shared functions**, not a fixed list of four. There are six units in the database; the other two hold HR, Finance, Sales, Talent and Account management. A fifth client unit would be overseen from its first day.
2. **Past KPI periods:** the scorecard of an Operations Head counts all these units also for weeks before today when they are computed again. Nothing real has been computed yet.
3. **Old setup requests** "Oversee ..." from the New joiner panel can still be approved; the panel no longer offers them.
4. **Covers do not change:** whoever stands in for an Operations Head gets the units that person heads, not the role's.

## Reaches further than one might expect

All of it is what a unit grant for the Agency has given all along; it is new only because everybody with this role has it now.

1. **Money of the work, not of the contract:** ad spend, monthly ad budgets, ad KPIs in rupees, creators' fees. Contract fees, invoices and deals stay closed.
2. **Contact details of creators**, and client calls and contact people of the brands (hidden columns stay hidden).
3. **Approving and accepting:** they approve, cancel and hand on tasks of every department, change projects and accept milestones, and stand on both sides of a handoff between two units, so they can accept one for the receiving team.
4. **Alerts and remarks** on the work of every department are readable before they escalate to them. With no Digital Marketing Head who can open the brand, the Operations Head is told about an Agency brand instead of the Business Head.
5. **A task from an alert or a remark about a brand without a live contract line** is refused for a department of the four units: "People who cannot read this alert would read the task." The Operations Head reads the task but not that brand. The alert window still offers it. This was so for granted units; now it is so for all. It matters for brands entered before their contract. File the task by hand, or add the contract first.
6. **Not included:** assigning people to brands needs the unit to be headed by them (docs/04 note 4), as before. If the user wants that for all four units too, it is a separate decision.

## Files

```
 M QUESTIONS.md
 M docs/02-system-design-flows.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/09-ui-ux-spec.md
 M docs/12-production-setup.md
 M docs/training/operations_head.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/seed.sql
 M supabase/seed/reference.sql
 M supabase/tests/access/03_full_rights_matrix.test.sql
 M supabase/tests/alerts/05_other_rules.test.sql
 M supabase/tests/alerts/09_client_issue_rule.test.sql
 M supabase/tests/alerts/11_social_rules.test.sql
 M supabase/tests/alerts/13_alert_tasks.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/handover/01_people_changes.test.sql
 M supabase/tests/imports/brand_uploads.test.sql
 M supabase/tests/kpis/02_management_kpis.test.sql
 M supabase/tests/kpis/03_access.test.sql
 M supabase/tests/kpis/04_later_changes.test.sql
 M supabase/tests/kpis/06_home.test.sql
 M supabase/tests/kpis/31_delivery_access.test.sql
 M supabase/tests/rls/15_work.test.sql
 M supabase/tests/rls/16_agency.test.sql
 M supabase/tests/rls/17_studio.test.sql
 M supabase/tests/rls/18_tech.test.sql
 M supabase/tests/rls/19_insight.test.sql
 M supabase/tests/rls/20_management.test.sql
 M supabase/tests/rls/21_people.test.sql
 M supabase/tests/rls/22_collab.test.sql
 M supabase/tests/rls/23_platform.test.sql
 M supabase/tests/rls/24_security_r2.test.sql
 M supabase/tests/rls/25_workflow_integrity.test.sql
 M supabase/tests/rls/27_column_guards.test.sql
 M supabase/tests/rls/29_column_guards.test.sql
 M supabase/tests/rls/32_role_digital_marketing_head.test.sql
 M supabase/tests/rls/33_role_operations_head.test.sql
 M supabase/tests/rls/37_role_account_manager.test.sql
 M supabase/tests/rls/38_role_team_lead.test.sql
 M supabase/tests/rls/90_perf.test.sql
 M supabase/tests/threads/02_visibility.test.sql
 M supabase/tests/threads/03_policies.test.sql
 M supabase/tests/threads/05_status.test.sql
 M supabase/tests/threads/06_attachments_realtime.test.sql
 M supabase/tests/threads/08_claims.test.sql
 M supabase/tests/threads/10_security_r2.test.sql
 M supabase/tests/threads/11_qa_r2.test.sql
 M supabase/tests/threads/12_attachment_check.test.sql
 M supabase/tests/triggers/ads.test.sql
 M supabase/tests/triggers/deliverables.test.sql
 M supabase/tests/triggers/influencers.test.sql
 M supabase/tests/triggers/person_setup.test.sql
 M supabase/tests/triggers/qa_p1t14_probes.test.sql
 M supabase/tests/triggers/seo.test.sql
 M supabase/tests/triggers/work_tasks.test.sql
 M web/e2e/f01-homes.spec.ts
 M web/src/app/(app)/admin/people-roles/_components/PeopleRolesForms.test.tsx
 M web/src/app/(app)/admin/people-roles/_components/PeopleRolesForms.tsx
 M web/src/app/(app)/admin/people-roles/_lib/data.ts
 M web/src/app/(app)/admin/people-roles/_lib/model.ts
 M web/src/app/(app)/admin/people-roles/page.test.tsx
 M web/src/app/(app)/admin/people-roles/page.tsx
 M web/src/app/(app)/people/_components/JoinerSetupPanel.schema.ts
 M web/src/app/(app)/people/_components/JoinerSetupPanel.test.tsx
 M web/src/app/(app)/people/_components/JoinerSetupPanel.tsx
 M web/src/app/(app)/settings/access/page.tsx
 M web/src/app/(app)/settings/my-pages.test.tsx
 M web/src/components/home/Departments.tsx
?? orchestration/reports/P5-ophead-build.md
?? supabase/migrations/20261227050000_44_operations_head_all_units.sql
?? supabase/tests/rls/92_operations_head_units.test.sql
?? web/src/lib/units.ts
```

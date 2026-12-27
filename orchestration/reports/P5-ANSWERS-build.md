# P5-ANSWERS build report (the user's answers of 27 December 2026)

Branch p5-answers, from 921d9e98. Nothing committed. One migration: `20261227070000_44_user_answers.sql`. **Not run:** the browser tests (written, type-checked, linted), the web build, anything on the real Supabase stack or on a hosted database.

## What changed

| Answer | Now | Moves with it |
|---|---|---|
| Office hours | 09:30 to 19:30, Monday to Saturday | A day is 10 hours. HR and leave requests 18 to 20; client issues medium 9 to 10, low 18 to 20; defects 9/18/45/90 to 10/20/50/100. The choice "9 working hours" for a remark's reply-by is 10. The monthly report is due on the 5th at 19:30. In the web: the due time offered for a new task, and a reply-by day that somebody picks, end at 19:30 |
| Daily update | One a day, reminder 12:30, latest 18:30 | The job already runs every quarter of an hour, all day. The alert text reads the setting. The check "15 minutes between the two" is unchanged |
| Client's daily report | 10:30, about yesterday | The job runs every 5 minutes, so it goes out at 10:33. The numbers it needs are read in the night, so they have three more hours to arrive. The alert for an unsent one follows the due time: 10:45, and the Digital Marketing Head two hours later |
| From when an update is owed | From the first working day after HR added the person, not before the joining date, signed in or not. Weekly summary: from the first full week | Alert, boards, home, KPIs. Also the work lines of a brand, which 43_first_days had missed |

The values that count while a setting is missing or malformed are the new ones too.

**An existing database:** each setting changes only where the old default still stands. Two extra conditions: the hour counts move only where the office hours are now 09:30 to 19:30, and the cut-off stays at 19:00 when somebody set the reminder later than 18:15 (it would no longer be before the cut-off).

## The mark of the opening

`work.panel_opened_on()`: **the day on which the first Employee signed in** (`people.first_sign_in_at`, role `employee`).

- Before go-live, docs/12 parts 9 and 10 make the Founder, the Business Head, HR, IT, Finance, Account Managers, Sales and Team Leads sign in to load data. Employees load nothing.
- Not usable: the background jobs. That they were switched on is written nowhere, and they also run between the first deploy and part 10. First alert or first update: a Team Lead who loads data can cause both.
- **Its limit:** an Employee who signs in before go-live day opens the panel by that. docs/12 part 12 now says so, and the trial look by an Employee is marked "today, not earlier". If the first Employee is later given another role, the mark moves to the next Employee's first sign-in.
- An account without a first sign-in (from before those were kept) counts from the start, as in 43_first_days.

## Decisions taken

1. **Whoever never signed in gets the reminder by email.** There is no bell or push for them, and the kind has no email otherwise. Only this kind, only without an account, sent at once (`delivery.plan`). Everybody else gets it as before. This reads "the reminder should also reach whoever can get it".
2. **The day somebody is added is not owed**, also when they join that day. That is the brief's "from their first working day after they were added". Until now it counted.
3. `work.in_panel_on` keeps its name and gets a third, optional argument, the opening day, so that it is looked up once for a statement. Without it the board took 2.4 s instead of 0.7 s (below).
4. The seed's people are created one day earlier, so that they owe today's update as before.

## QUESTIONS.md

Answered: Q-05, Q-10, Q-11, Q-12, Q-13, Q-33, Q-39, and point 4 of Q-41. Still open inside them: who adds the DNS record (Q-05), the holiday list for 2027 (Q-12), points 1, 2, 3 and 5 of Q-41. Q-14, Q-19 and Q-35 are untouched. The rule for the first monthly report is marked as confirmed in docs/02. `TODO(Q-41): confirm the employee code format` is gone from the seed. The remaining TODO marks of answered questions stand in merged migrations; one in `joiner_setup.test.sql` is about the Google check, which is open.

docs/11 had nothing to correct. Changed: docs/00, 02, 03, 12, the runbook, five training pages, BUILD_PLAN (one example), FILE_STRUCTURE (one line), and the generated files from `spec/spec.py`.

## Tests

- New: `helpers/03_user_answers.test.sql` (13). `imports/golive.test.sql` part 4 is rewritten (75 to 91 tests). `triggers/client_reports.test.sql` has six more for 10:30.
- Tests about a rule set their own times at the start. Tests about a default have the new default. Two expectations changed because the rule did: `alerts/04_update_rules` (not on the day of adding) and `triggers/person_setup` (SEC-I1: who never signed in is reminded).
- Browser tests: `f19-homes` has a second person who was added and never signed in and counts as missing; `f-brand-work` opens the panel in its setup; `f28`, `f15` have the new time.

### Real output

Every database test file, on a fresh private database, in three parts at the same time:

```
kdb summary: files=64 tests=5165 failed_files=2
kdb summary: files=63 tests=7582 failed_files=0
kdb summary: files=63 tests=5407 failed_files=3
```

Four of the five failed with "deadlock detected", because the parts lock the same rows. Again, one after the other:

```
ok alerts/qa_r3_recheck.test.sql plan=66 ok=66 not_ok=0 errors=0
ok kpis/05_pages.test.sql plan=74 ok=74 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0      (#10, the known gap of the stand-in)
ok kpis/20_commercial_kpis.test.sql plan=196 ok=196 not_ok=0 errors=0
ok triggers/qa_p1t05_probes.test.sql plan=32 ok=32 not_ok=0 errors=0
```

The rehearsal of the first load (`golive/rehearsal.mjs`, 35 people loaded, jobs of the first weeks) against the same private database: 49 of 49. No missing update before the opening day; on the first working day after it also for the two who never signed in, and both were reminded.

Web: typecheck, lint and format check exit 0. `pnpm test`: 3641 of 3643 passed; `client-server.test.ts` and `client-values.test.ts` ran into the 5-second limit while the PC was busy, and passed when run again with three other test files (60 of 60).

**The new tests fail without the change:** with the old text of `work.in_panel_on`, 15 of the 91 tests of `golive.test.sql` fail. Three mutants, all caught: owed on the day of adding (4 fail), anybody's sign-in opens the panel (14), no email to who never signed in (1).

**The settings of an existing database** (probe, rolled back): all old values become the new ones; own office hours of 10:00 to 19:00 keep 18 and 9; own answer times and an own report time stay; a reminder at 18:30 keeps the cut-off at 19:00; a cut-off of 20:00 stays.

**Speed**, 214 people, 31 days: the board 693 ms before this branch, 644 to 771 ms now (2.1 to 2.4 s with the opening day looked up each time). The rule daily_update_missing 500 ms before, 599 ms now.

## Files outside my own area

`Composer.tsx`, `threads/model.ts` (comment), `tasks/new/page.tsx`, `reports/_lib/data.ts` (comment), `updates/weekly/page.tsx` (comment). Shared functions patched in place: `delivery.plan`, `private.schedule_kiganto_jobs` (a comment), `private.setting_rule`, `private.home_facts`, `public.brand_work_lines`, `public.daily_update_board`, `public.weekly_summary_board`.

## Left or uncertain

- The limits of the settings (for example 45 working hours for leads) were not changed; they are limits, not days.
- Due times that are set already do not move.
- The email to whoever never signed in goes to the company address. When the Google account does not exist yet, it bounces every working day until HR sorts that out.
- Not changed: somebody who hands in an update on the day they were added, after 18:30, gets the mark "late" as before.

## git status --short

```
 M BUILD_PLAN.md
 M FILE_STRUCTURE.md
 M QUESTIONS.md
 M docs/00-company-profile.md
 M docs/02-system-design-flows.md
 M docs/03-remarks-alerts-notifications.md
 M docs/03a-alert-rules.generated.md
 M docs/05-data-model.generated.md
 M docs/12-production-setup.md
 M docs/runbook.md
 M docs/training/employee.md
 M docs/training/everyone.md
 M docs/training/hr.md
 M docs/training/portal_admin.md
 M docs/training/start-here.md
 M spec/alert_rules.json
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/seed.sql
 M supabase/seed/reference.sql
 M supabase/tests/access/06_security_fixes.test.sql
 M supabase/tests/alerts/04_update_rules.test.sql
 M supabase/tests/alerts/09_client_issue_rule.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/delivery/02_dispatch.test.sql
 M supabase/tests/delivery/08_recurring_details.test.sql
 M supabase/tests/delivery/qa_p1t12_probes.test.sql
 M supabase/tests/helpers/02_working_time.test.sql
 M supabase/tests/helpers/qa_p1t02_probes.test.sql
 M supabase/tests/imports/golive.test.sql
 M supabase/tests/imports/golive/rehearsal.mjs
 M supabase/tests/kpis/01_engine.test.sql
 M supabase/tests/kpis/02_management_kpis.test.sql
 M supabase/tests/kpis/20_commercial_kpis.test.sql
 M supabase/tests/kpis/21_people_kpis.test.sql
 M supabase/tests/rls/45_admin_pages.test.sql
 M supabase/tests/triggers/audit.test.sql
 M supabase/tests/triggers/client_issues.test.sql
 M supabase/tests/triggers/client_reports.test.sql
 M supabase/tests/triggers/daily_update_roles.test.sql
 M supabase/tests/triggers/lead_intake.test.sql
 M supabase/tests/triggers/people.test.sql
 M supabase/tests/triggers/person_setup.test.sql
 M supabase/tests/triggers/qa_p1t14_probes.test.sql
 M supabase/tests/triggers/tech.test.sql
 M supabase/tests/triggers/work_updates.test.sql
 M web/e2e/f-brand-work.spec.ts
 M web/e2e/f15-client-reports.spec.ts
 M web/e2e/f19-homes.spec.ts
 M web/e2e/f28-admin-pages.spec.ts
 M web/src/app/(app)/admin/settings/_lib/settings.ts
 M web/src/app/(app)/kpis/_lib/kpi-inputs.generated.json
 M web/src/app/(app)/reports/_lib/data.ts
 M web/src/app/(app)/tasks/new/page.tsx
 M web/src/app/(app)/updates/weekly/page.tsx
 M web/src/components/threads/Composer.tsx
 M web/src/components/threads/composer-dates.test.ts
 M web/src/components/threads/model.ts
?? orchestration/reports/P5-ANSWERS-build.md
?? supabase/migrations/20261227070000_44_user_answers.sql
?? supabase/tests/helpers/03_user_answers.test.sql
```

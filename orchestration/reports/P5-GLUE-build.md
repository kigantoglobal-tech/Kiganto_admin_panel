# P5-GLUE build report: what fell between the packages

Branch p5-glue, 2026-12-28, moved forward to p5-design 63688d18, with p5-b7 (fast-forward, no commit of mine). Not committed. No dependency added, nothing remote.

## 1. Nightly jobs and the 2 minutes of hosted Supabase

`20261228081000_52_job_time_limit`. The 20 jobs that work in the database now have this command:

`set client_min_messages = error; set statement_timeout = '15min'; select …`

The 12 that only call an edge function are unchanged. Names, times and rights too.

**Proved on the image of this version** (`supabase/postgres:17.12.0.009`, pg_cron 1.6.4), with a limit for everybody as on hosted:

| Job, limit for everybody 5 s | Result |
|---|---|
| `select pg_sleep(9)` | failed after 5.0 s, "canceling statement due to statement timeout" |
| `set statement_timeout = '15min'; select pg_sleep(9)` | succeeded, 9.0 s |
| the limit written at the function (`function … set statement_timeout`) | failed after 5.0 s: does not help |
| the real `kiganto-kpi-compute`, limit 30 s, 200 people | succeeded, **158 s** (PC under load), 126 KPIs, no failure |
| the old command `select kpi.compute_all()` beside it | failed after 30 s, each time |

**A trap found on the way.** With two statements in a command, pg_cron starts **no other job** once the command says something (a warning) and until it ends. A KPI that fails raises a warning, so push and email would have stood still. Measured with a job of 20 s that warns: a job due every 2 s ran 3 times in 30 s, and 11 times with `client_min_messages = error`. During the real KPI run the job beside it never waited longer than its 10 s. The warnings are still in the database log.

**Not known:** the proof holds while `cron.use_background_workers` is off, as in the image. On staging: `show cron.use_background_workers;`.

**Faster** (`20261228080000_52_faster_kpi_run`): `kpi.row_at` was worked out up to nine times a record, because Postgres pulled the step into the query around it.

| | before | after |
|---|---|---|
| OPS-04, both months | 29.2 s | 4.6 s |
| days people worked (`people_days`) | 2.3 and 3.0 s | 1.4 and 1.7 s |
| daily update facts | 3.5 and 4.3 s | 2.3 and 1.8 s |

All 3,780 measurements and the sums of people are the same to the last sign (md5 before and after). I have no fair number for the whole run: before 124 s, after 171 s, the second one with three other databases working on this PC. What takes longest now are the rates of people; they read the same tasks twice. I left that: it would write the formula of EMP-01 and EMP-02 down a second time.

One KPI that fails still does not stop the others (that code is not touched). A run that is cut off keeps nothing, as before.

**Lists:** `scheduled-jobs.mjs` now follows an edit of a function where it stands. It had been giving an old time for the daily update reminder. A new rule in `scheduled-jobs.test.mjs` and `delivery/08_job_time_limit` fails for a job in the database without its limit. `rehearse-install.sh` runs the commands without the silencing, so that it still sees warnings.

**Runbook**, Background jobs: "A job that was cut off" (query, what each message means) and "Running a long job by hand" (the SQL Editor stops after 60 s, so the database starts it). Both queries were run.

## 2. Page remarks

`20261228082000_52_page_keys`.

| Key | Leads to | Read and written by |
|---|---|---|
| `decisions` (new) | `/decisions` | whoever opens it: Founder, Business Head, both heads, Head of Sales, Account Manager, Team Lead |
| `depts` (new) | `/departments` | whoever opens it: Founder, Business Head, Digital Marketing Head, Operations Head, Team Lead |
| `projects` (new, added by the coordinator) | `/projects` | whoever opens it: Founder, Business Head and the eight roles with Tasks and projects |
| `reviews` (as it was, now called Overview) | `/` | Founder and Business Head |

- **Different from the brief:** `reviews` does not point to `/decisions`; `/decisions` has a key of its own. So nothing written before is read by anybody more, without a rule about dates. L4 already uses `reviews` for the Overview of those two, and the branch cards do too.
- **Remarks on a decision without a brand stay under `reviews`.** Five more roles read `decisions`, and each of them sees only some decisions.
- **`home` is left out.** The home is another page for each role with the person's own work, but a page has one conversation: the whole company would read it.
- **To know:** Team Leads see only their own department on `/departments`, but all of them read its page remarks, as on every shared page.
- Owners in the settings: the Founder for `decisions`, the Business Head for `depts`, the Operations Head for `projects`. My choice; editable.
- `/departments` and `/projects` have their page bar now.

## 3. Portal Admin

Performance is in the menu for every role. `nav.test.ts` still compares all 14 with what they had.

## 4. The setting for a tired ad, and the form (added by the coordinator)

- The setting was editable already, with clear words (L5). New: a test that the Founder and the Business Head change it, 1 to 60, and a Team Lead and the Portal Admin do not. Its description no longer says placeholder.
- `20261228083000_52_ad_replacement_day`: `ad_replacement_due()` gives the day, counted from today in India as the KPI STU-08 counts it (the next working day is day 1; days off and holidays left out). For the seven roles that file handoffs; null for the others. The answer goes by role, not by ad: it is a date and no record.
- "Ask Studio to replace" fills it in; another day can be chosen, and stays after a refusal. If the day cannot be read, the field is empty as before.

## For the coordinator

- **Regenerate `database.ts`**, then drop `as never` in `loadReplacementDue` (agency/ads/_lib/data.ts).
- A later migration that changes a `schedule_…` function keeps the two `set`. The tests say so.

## Checks

Database, each time on a fresh `kdb.sh up`:

```
before the last two additions: all of kpis, delivery, threads, helpers, notifications, schema, seed;
access/03, 04, 07; rls/01, 02, 03, 23, 45, 90, 91, 94; integrations/01
                              kdb summary: files=70 tests=6770 failed_files=0
at 7ebf60a4, with the day of the ad: look/01, look/02, rls/23, kpis/41 and 7 more
                              kdb summary: files=11 tests=3201 failed_files=0
final tree (195 migrations): delivery, threads/01 to 03, look/02, rls/01, 02, 03, 45, 90, 94, schema/00,
kpis/01, 30, 40, notifications/02, three of triggers, seed
                              kdb summary: files=34 tests=4728 failed_files=0
```

Not run: the rest of rls, access, triggers, alerts, imports, calendar, handover, integrations, search, auth.

Final tree, scripts and web:

```
node --test scripts/*.test.mjs   tests 106, pass 105, fail 0 (1 skipped on Windows)
typecheck      Types generated successfully, no error
lint           6 problems (0 errors, 6 warnings), none in a file of this package
format:check   All matched files use Prettier code style!
pnpm test --maxWorkers=2
               Test Files  1 failed | 280 passed (281)
               Tests  1 failed | 4471 passed (4472)
```

**The one failure is not of this package:** `src/lib/enums.test.ts`. p5-brevo added the provider `brevo` to the spec; `database.ts` does not have it yet. It passes once the types are regenerated.

Mutants, 4 of 4 found: the KPI job without its limit; a job that talks to pg_cron again; `decisions` opened to employees; the old key `reviews` opened to Team Leads.

e2e, written, not run here: `f09-f22-registers` (the Account Manager opens the remarks of `/decisions`), `f12-ads` (the day filled in). Nobody has looked at the pages in a browser.

## Files outside one area

`threads/model.ts`, `lib/nav.ts`, `departments/page.tsx` (L4), `projects/page.tsx` (B7), `agency/ads` (B4), `admin/settings/_lib/settings.ts` (names of the pages), docs 02 and 03, runbook, training of the Portal Admin; pins of job commands in nine pgTAP files.

```
 M docs/02-system-design-flows.md
 M docs/03-remarks-alerts-notifications.md
 M docs/runbook.md
 M docs/training/portal_admin.md
 M scripts/rehearse-install.sh
 M scripts/scheduled-jobs.mjs
 M scripts/scheduled-jobs.test.mjs
 M spec/spec.py
 M supabase/seed/reference.sql
 M supabase/tests/delivery/01_cron.test.sql
 M supabase/tests/delivery/06_retention.test.sql
 M supabase/tests/delivery/07_recurring_job.test.sql
 M supabase/tests/kpis/01_engine.test.sql
 M supabase/tests/kpis/30_delivery_kpis.test.sql
 M supabase/tests/notifications/02_task_messages.test.sql
 M supabase/tests/rls/45_admin_pages.test.sql
 M supabase/tests/threads/02_visibility.test.sql
 M supabase/tests/triggers/competitors_budget.test.sql
 M supabase/tests/triggers/contract_life.test.sql
 M supabase/tests/triggers/deliverables.test.sql
 M web/e2e/f09-f22-registers.spec.ts
 M web/e2e/f12-ads.spec.ts
 M web/src/app/(app)/admin/settings/_lib/settings.ts
 M web/src/app/(app)/agency/ads/[id]/page.tsx
 M web/src/app/(app)/agency/ads/_components/forms.tsx
 M web/src/app/(app)/agency/ads/_lib/data.ts
 M web/src/app/(app)/agency/ads/ads.test.tsx
 M web/src/app/(app)/decisions/_lib/data.ts
 M web/src/app/(app)/decisions/page.test.tsx
 M web/src/app/(app)/decisions/page.tsx
 M web/src/app/(app)/departments/page.test.tsx
 M web/src/app/(app)/departments/page.tsx
 M web/src/app/(app)/projects/page.test.tsx
 M web/src/app/(app)/projects/page.tsx
 M web/src/components/layout/Sidebar.test.tsx
 M web/src/components/layout/menu-counts.ts
 M web/src/components/threads/model.test.ts
 M web/src/components/threads/model.ts
 M web/src/lib/nav.test.ts
 M web/src/lib/nav.ts
?? orchestration/reports/P5-GLUE-build.md
?? supabase/migrations/20261228080000_52_faster_kpi_run.sql
?? supabase/migrations/20261228081000_52_job_time_limit.sql
?? supabase/migrations/20261228082000_52_page_keys.sql
?? supabase/migrations/20261228083000_52_ad_replacement_day.sql
?? supabase/tests/delivery/08_job_time_limit.test.sql
?? supabase/tests/look/02_ad_replacement_day.test.sql
```

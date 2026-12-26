# P4-T03 build report, round 1

The 56 KPI functions of Team Leads (7), employees (6) and the seven departments (43). Database only. Worktree `wt/p4-t03`, branch `p4-t03`, base 231c5c7. Nothing committed.

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261226140000_10_kpi_delivery.sql` | `kpi.registry_delivery()`, the 56 functions, their helpers (`kpi.delivery_...`), one extra nightly job |
| `supabase/tests/kpis/30_delivery_kpis.test.sql` | 300 tests: value, missing input, nothing due, edits after the period |
| `supabase/tests/kpis/31_delivery_access.test.sql` | 11 tests, 14 roles |
| `docs/11-staging-setup.md` | Shared file, one sentence: the extra job in the "no cron jobs" case |

No engine function, table, policy or web file is changed. **Types: no regeneration needed** (schemas `kpi` and `private` are not in the API).

## The KPIs

Period: week Monday to Sunday, month, cycle = calendar quarter, days in India.

**Who sees it**

- **TL-01 to TL-07:** a row for every department, and one for each Team Lead over what they led at the end of the period.
- **Department KPIs:** a row for the department, and one for the Team Lead who led it then.
- **EMP:** a row for each employee.
- **Readers** (P4-T01's rule, unchanged): the person and their managers up the line; for a department, its Team Lead and the head over it; the Founder, the Business Head and HR.
- **ADS-02 to ADS-05 are money: not HR**, neither the number, the breakdown nor the records.

**Tests:** every KPI has its value, a missing input and at least one later edit in `30_delivery_kpis`, under its code.

| KPI | What it counts | Period |
|---|---|---|
| TL-01 | Milestones of the department's projects accepted by the due day / due | week |
| TL-02 | Effort points of tasks approved or closed in time / due | week |
| TL-03 | First reviews that approved / first reviews, our own only | month |
| TL-04 | Daily updates by the cut-off / due (working days, holidays, leave of that day) | week |
| TL-05 | Open blockers with owner, impact, next action and review day / open | day |
| TL-06 | Submissions reviewed within 1 working day / due; one that waits is a miss | week |
| TL-07 | Feedback remarks and client issues that came in; open and closed apart | month |
| EMP-01, EMP-02 | Own effort points done in time; own tasks handed in in time | week, month |
| EMP-03 | Own first reviews approved; the scores beside it (points, reviews) | month |
| EMP-04 | Own daily updates by the cut-off / due | week |
| EMP-05 | Own accepted handoffs with complete notes and closed tasks with a link / all | month |
| EMP-06 | Remarks answered or done by the reply-by time / due | week |
| SOC-01 | Approved posts published on their planned day / planned | week |
| SOC-02 | Posts approved a day before the planned time / due | week |
| SOC-03 | First reviews of posts approved / first reviews | month |
| SOC-04 | Each platform's reach, engagement rate, saves, shares, clicks against its 90 days before. **Split only** | month |
| SOC-05 | Social client reports sent in time / due | month |
| SOC-06 | Posts published without a mistake / published | month |
| ADS-01 | Campaigns that ran by the planned day / planned | week |
| ADS-02 | Month's spend to the last whole day / budget for those days; accounts too slow, on pace, too fast | week |
| ADS-03, ADS-04 | Spend per lead; per purchase or result. Each platform and kind apart | week |
| ADS-05 | Attributed revenue / spend of sales accounts. Each platform apart | month |
| ADS-06 | Running priority campaigns whose last check of the week is all right / checked | week |
| ADS-07 | Change-log entries with reason and result, per account that ran ads | week |
| SEO-01 | Priority issues agreed for the month and fixed / agreed | month |
| SEO-02 | Clicks, and sessions, against last year, else the 3 months before. **Split only** when both exist | month |
| SEO-03 | Organic key events | month |
| SEO-04 | Tracked keywords at or above target / tracked | month |
| SEO-05, SEO-06 | SEO tasks closed in time; SEO reports sent in time with a summary | week, month |
| INF-01 | Creators accepted / sent to the client | cycle |
| INF-02 | Creators who answered / contacted | week |
| INF-03 | Content received by its due day / due | cycle |
| INF-04 | Live posts with disclosure and approval / reviewed | cycle |
| INF-05 | Reach, engagements, clicks, leads by platform and objective. **Split only** | cycle |
| INF-06 | Content with a rights end day and signed agreement / received | cycle |
| STU-01, STU-02 | Shoots past the shoot stage that evening; with a brief before the day / planned | week, cycle |
| STU-03 | Median days from shoot to delivery (denominator: how many items) | cycle |
| STU-04 | First internal reviews approved / first reviews | month |
| STU-05, STU-06 | Rework; complete handover / delivered | month, cycle |
| AI-01 | AI milestones accepted by the end of the week / due in it | week |
| AI-02 | AI tasks approved at the first review / first reviewed | cycle |
| AI-03 | Latest evaluation of each metric against its target. **Split only** for several metrics | month |
| AI-04 | Open critical and high defects, by age and severity | week |
| AI-05, AI-06 | Clean releases / releases; documented projects / projects with a milestone due | month, cycle |
| TEC-01 | Milestones and tasks accepted by the end / due in the cycle | cycle |
| TEC-02 | Critical and high defects fixed by the due day / due | week |
| TEC-03, TEC-05 | Releases with no rollback or critical incident; releases that failed / releases | month |
| TEC-04 | Incidents by severity, still down, median minutes to restore of each severity | month |
| TEC-06 | Documented projects / projects in UAT, live or finished in the cycle | cycle |

## Choices the user should know

1. **No number where kinds differ.** If a department runs leads on Meta and on Google, ADS-03 has no single CPL, only one for each; the same for ADS-04, ADS-05, SOC-04, SEO-02, INF-05 and AI-03. A target on such a KPI is compared with nothing. With one kind only, the row has its number.
2. **What is found after the work counts for 7 days after the period**, then the period is closed: a wrong post, a change's result, a handover check, rework, a rollback or incident, a creator's answer, leave. Results and rights of a creator's post: 30 days. A mistake found later is not in any month.
3. **SOC-01 wants the planned day exactly**: a day early is a miss, as the formula says.
4. **SOC-02 counts a same-day post as missed**, because it was not approved a day before.
5. **EMP-05 counts a handoff only when the receiver confirms the notes**, as the panel has it. Without that tick it is "not complete".
6. **SEO-05 counts every SEO task**, and INF-06 all content received: no column says which tasks are content, or which posts need rights.
7. **SEO-03 adds key events of all clients.** Each client defines its own events in Google Analytics, so the total is a trend, not a comparison.
8. **AI-03 takes a higher number as better.** A metric like response time would read the wrong way; only eight known metric names are compared, others are counted.
9. **An ad account that is waiting for access makes ADS-02 to ADS-05 and ADS-07 incomplete.** The number of the other accounts is still shown.

## Numbers from outside

| Source | What is worked out again, and until when |
|---|---|
| Meta, Google Ads | Every night until the end of the next period; ADS-02 to ADS-05 also after that, until 32 days after their end, by the new job `kiganto-kpi-late-ads` (01:15 IST, `kpi.delivery_late_ads()`). Google books conversions up to 31 days late |
| Social, Search Console, Google Analytics | Every night until the end of the next month |

- While only the last days are missing, SOC-04, SEO-02 and SEO-03 show the number for the days that are there, marked incomplete. A day missing in the middle leaves that site or account out.
- Empty leads, purchases or revenue mean "not counted there": the account is left out and the row is incomplete, never 0.
- The breakdown names the reason: `left_out` with not_inr, not_synced, no_total, no_money, no_budget, no_objective, no_results, no_revenue, part_qualified, no_baseline, days_missing, last_days, no_numbers, no_target.
- **ADS-02 counts like the ads pages (P3-T04)**: whole days to yesterday, the approved budget plan when an account has no budget, archived accounts left out, the account's own time zone, the limits of the alert `budget_pacing_off`. With P3-T04's migration on my database, one Google account gave 77% on both.

## What to test again after which merge

I put these branches' migrations as they are now on top of mine on the private database (all applied, except the milestone file of P4-T01's next round, which replaces one that was already there). My 311 tests passed on that too. The live syncs were not run.

| Merge | KPIs | Look at |
|---|---|---|
| P3-T02 Meta, P3-T03 Google Ads | ADS-01 to ADS-07 | A real sync; `history_read_at` is used as soon as it exists |
| P3-T04 ads pages | ADS-02, ADS-06 | Budget from the plan, archived accounts |
| P3-T05 social and QC | SOC-01 to SOC-06, TL-03, TL-06, EMP-03 | A passed QC writes the review SOC-03 counts. YouTube channels we do not own have no daily figures, so SOC-04 stays incomplete |
| P3-T06 SEO | SEO-02 to SEO-04 | Read times and `active` are used as soon as they exist |
| P2-T04 deliverables | none | |
| P4-T01 next round | TL-01, AI-01, TEC-01 | Milestone acceptance |
| A reports task | SOC-05, SEO-06 | Nothing writes `client_reports` yet |
| A client CRM link | ADS-03 | Nothing writes `qualified_leads` yet: platform leads until then |

## Not complete on real data until something exists

- **SOC-05, SEO-06:** no reports are written yet, so they say incomplete.
- **SOC-04, ADS-01 to ADS-05, ADS-07, SEO-02 to SEO-04:** no numbers until the syncs are merged and connected.
- **ADS-02:** the formula asks to show the reason outside 80 to 110%. No column holds it.
- **SEO-04:** the list of records shows the sites, not the keywords: a keyword is not a record the panel can open.
- **TL-06:** a task that was sent back to work without a review and handed in again loses its first submission.

## For P4-T04

- A row with `{"by": "status", "key": "split_only"}` has numerator and value null, denominator 0, and is complete. Today's tile would say "nothing due"; it must show the breakdown.
- STU-03 has a value and a denominator, and no numerator.
- EMP-03's average score is `score_points` over `score_reviews`.

## For P4-T01 (engine, not changed)

`kpi.due_records` reads every change of the table in the period to find moved dates. That is most of the running time when many dates move, see below.

## Commands run and real output

Private kdb `t403` only, removed.

**`kpis/`, `alerts/`, `rls/`, `schema/`** (before the coordinator's message about ads):

```
kdb summary: files=72 tests=10058 failed_files=0
```

**After the last change**, on a fresh `up`:

```
ok kpis/01_engine.test.sql plan=66 ok=66 not_ok=0 errors=0
ok kpis/02_management_kpis.test.sql plan=141 ok=141 not_ok=0 errors=0
ok kpis/03_access.test.sql plan=37 ok=37 not_ok=0 errors=0
ok kpis/04_later_changes.test.sql plan=69 ok=69 not_ok=0 errors=0
ok kpis/20_delivery_kpis.test.sql plan=300 ok=300 not_ok=0 errors=0
ok kpis/21_delivery_access.test.sql plan=11 ok=11 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=35 ok=35 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok rls/20_management.test.sql plan=30 ok=30 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2587 ok=2587 not_ok=0 errors=0
ok delivery/01_cron.test.sql plan=36 ok=36 not_ok=0 errors=0
kdb summary: files=12 tests=3370 failed_files=0
```

My two files were then renamed from 20 and 21 to 30 and 31, because P4-T02 uses 20 to 22, and passed again under those names.

`alerts/` and the rest of `rls/` were not run again after that change; it touches only ads KPIs and adds one job. `kdb.sh all` was not run, as told.

**Mutants** (4, in scratch copies; all caught by `30_delivery_kpis`, then the real file green again):

| Change | Tests that failed |
|---|---|
| Campaign rows counted on top of the account's total | 15 |
| Dated records judged by today's row | 29 |
| Meta and Google revenue under one key | 2 |
| Late ads worked out for 7 days instead of 32 | 3 |

**Running time of `compute_all`** (82 KPIs, 1,178 rows, no failures, about eight other databases busy on this PC):

| Data | Time |
|---|---|
| 30,000 tasks over a year, 150,000 changes, 30,000 reviews, 120,450 ads rows (30 accounts, a year), 6,000 posts, 60 employees | **72.6 s** |
| The same amount with 120,000 of the changes moving a due date, all in the last 100 days, and everything written in one open transaction (not a real case) | 155 and 159 s |

Measured before the last change to the ads functions.

**Spec check**: `python spec/spec.py`, no diff:

```
ok: 114 tables, 1655 columns, 74 enums, 117 KPIs, 45 alert rules, 30 notification kinds, 41 import templates, 2587 schema tests
```

Web lint, typecheck and unit tests were not run: no web file changed.

## Acceptance criteria

| Criterion | Evidence |
|---|---|
| Known seed gives a known value | `30_delivery_kpis`, 56 KPIs, worked out in the comments |
| Missing input gives `data_complete = false` | The same file. For TL-03, TL-07, EMP-06, SOC-02, SOC-03, SOC-05, SEO-06, INF-01, INF-02, INF-06 and STU-04 a stored record always has its input; the missing case tested is "nothing recorded yet" |
| Later edits do not change a finished period | 101 edits in the same file, each also shown to matter when it had always been so |
| Ratios sum over sum, unlike metrics apart | ADS-02, ADS-05, TL-01 (lead of several departments), SOC-04, SEO-02, INF-05, AI-03 |

## TODO(Q-xx) defaults used

- **Q-14:** client reports and client issues of client brands only; other work on internal brands counts.
- **Q-18:** measured whether active or not; nothing is scored.

## Not done

- No real stack, CI, staging or live sync; the new job was only scheduled inside a rolled-back test.
- BUILD_PLAN.md and LOG.md are not touched.

`git status --short`:

```
 M docs/11-staging-setup.md
?? orchestration/reports/P4-T03-build.md
?? supabase/migrations/20261226140000_10_kpi_delivery.sql
?? supabase/tests/kpis/30_delivery_kpis.test.sql
?? supabase/tests/kpis/31_delivery_access.test.sql
```

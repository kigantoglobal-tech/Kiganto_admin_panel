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

---

# Round 2 (2026-12-26)

After the combined review (FAIL: R-1, L-1 to L-11), from f1e2ffe with SEO, ads pages, hiring and Google Ads merged in. The migration was changed in place. Where this section and round 1 differ, this section is right.

## Point by point

"Fails without it": run against the round 1 migration, these tests of `30_delivery_kpis` fail. For L-9 the code was right, so a mutant shows it. Tests 302 to 305 (the same rule asked of `kpi.delivery_dated`) and 312 to 314 (`still_open`) call what did not exist before.

| Point | What was done | Fails without it |
|---|---|---|
| **R-1** | New `kpi.delivery_day`: the period of a record is worked out from its history alone, whichever period asks. Used by every KPI on `kpi.delivery_dated` | 290 to 301, 306 to 308, 310 |
| **L-1** | The review time and the office hours as they were when the work was handed in | 194, 195 |
| **L-2** | The pacing limits as they were at the end of the week | 280 |
| **L-3** | Brand and archived state of an account and its sister accounts as they were at the end of the period | 74, 75 |
| **L-4** | The "measures" text of 35 KPIs says until when something counts; a row that can still change says so (below) | 315 |
| **L-5** | AI-03 compares a value with a target only for a metric that one project measured; else only "reached target 1 of 2" | 151, 152, 155 |
| **L-6** | SEO-03: no site of a live brand gives no value, not 0 | 114 |
| **L-7** | SOC-05, SEO-06: contracts and their lines as they were when the report was due | 220 |
| **L-8** | INF-05: the creator's platform as it was when the results were taken | 281 |
| **L-9** | Test for exactly on time and one microsecond late | mutant 1 |
| **L-10** | TEC-01 and AI-01: what is left out of the total is in no part of the breakdown | 164 |
| **L-11** | **Not changed**, see below | |
| **SOC-02** | A post planned only on the day it went out, filed or moved to that day on the day itself, is left out | 48, 318 |
| **SOC-06** | Breakdown `checked`: `by_somebody`, `by_nobody` | 59 |
| **SEO-04** | An empty position with a day it was last found is a lost keyword: not at its target | 117 |

### R-1: the rule

- A period closes 7 days after its last day (30 for INF-06; at its end for SEO-01, whose agreement ends with the month).
- Until then a corrected date moves the record. Once the period has closed with it, it stays.
- A correction **into** a closed period is not followed: the date before it stays.
- A date first entered, or a record filed, after its period had closed counts nowhere, because that period is final. This is new for late filings, and the same rule as in P4-T02. The user should know: a post, incident or delivery written down more than 7 days after its month is in no month.

Tested for SOC-06, STU-03, STU-05, STU-06, INF-06, AI-03, AI-05, TEC-03, TEC-04, TEC-05, TL-07 and SEO-01, and on the records for the reviews (TL-03, EMP-03, SOC-03, STU-04), ADS-06, ADS-07 and INF-02: moved on and moved back, in time and too late, always in exactly one period. For SOC-06, TEC-05 and STU-05 March and April together stay the same in all of these cases.

### L-4: what a row says

While it can still change:

```
{"by": "status", "key": "still_open", "num": 1}
{"by": "open_until", "key": "yyyymmdd", "num": 20261207}
```

`still_open` is the same as P4-T02's. The day is a second entry, because a breakdown holds numbers only. **P4-T02 has no last day yet**; its builder can add the same second entry. The mark goes away in the night after that day.

| Until | KPIs |
|---|---|
| the end of the period | the 21 whose times the database sets |
| 7 days after it | TL-04, TL-07, EMP-04, EMP-05, SOC-06, ADS-06, ADS-07, INF-01, INF-02, INF-04, STU-03, STU-05, STU-06, AI-03, AI-05, TEC-03 to TEC-05 |
| 30 days after it | INF-05, INF-06 |
| 31 days after it | ADS-02 to ADS-05 |
| the end of the next period | SOC-01, SOC-04, SOC-05, ADS-01, SEO-01 to SEO-03, SEO-06, INF-03, AI-04, TEC-02 (dates typed late, late syncs) |

### L-11: two lines, so not made

It is not one line in `kpi.due_that_counts`. I tried it on the task of the review (due 30 December, moved on the 26th to 9 December):

| | Week of 9 December | Week of 30 December |
|---|---|---|
| now | 1 | 0 |
| the one line only | 0 | 0, so worse: lost from both |
| with a second line in `kpi.due_records` | 0 | **1** |

The two lines, for whoever may change the engine:

```
-- kpi.due_that_counts, instead of: and a.at >= kpi.due_over(a.before ->> p_column)
and (a.at >= kpi.due_over(a.before ->> p_column) or a.at >= kpi.due_over(a.after ->> p_column))
-- kpi.due_records, instead of: and a.at >= $3
and a.at >= $3 - interval '92 days'
```

With both, `01_engine`, `02_management_kpis`, `04_later_changes` and `30_delivery_kpis` pass (619 tests). P4-T02's tests were not run with it. The second line reads three more months of the log for each KPI with a due date.

## SOC-06: what "by nobody" means

The tick starts as "right", and saving it unchanged leaves nothing that can be told apart. So `by_nobody` counts posts whose tick was never changed: a Team Lead who looked and agreed is in it too. To know it, a column such as "checked on" is needed (spec first).

## ADS-02 against the merged ads pages

`private.ads_state` and `kpi.ads_02` with nine accounts (own budget, plan, dollars, never read, archived, London time, no budget), at 09:00 on six days, in paise:

| Day | Page: spend / expected; slow, ok, fast | ADS-02 |
|---|---|---|
| 1 December | the new month, no whole day yet | November: 68700000 / 74400000; 1, 3, 1 |
| 2 December | 2240000 / 2400000; none before the 5th | equal |
| 7 December | 13690000 / 14400000; 1, 3, 1 | equal |
| 14 December | 29770000 / 31200000; 1, 3, 1 | equal |
| 21 December | 45800000 / 48000000; 1, 3, 1 | equal |
| 26 December | 57250000 / 60000000; 1, 3, 1 | equal |

The accounts of the review are not in its report, so these nine are my own, and I took the days from 1 December on.

## Commands run and real output

Private kdb `t403`, removed afterwards. On a fresh `up` of the final tree (115 migrations): `kpis/`, `schema/`, `rls/`, the SEO and ads tests and the cron test:

```
ok kpis/01_engine.test.sql plan=66 ok=66 not_ok=0 errors=0
ok kpis/02_management_kpis.test.sql plan=142 ok=142 not_ok=0 errors=0
ok kpis/03_access.test.sql plan=37 ok=37 not_ok=0 errors=0
ok kpis/04_later_changes.test.sql plan=71 ok=71 not_ok=0 errors=0
ok kpis/30_delivery_kpis.test.sql plan=340 ok=340 not_ok=0 errors=0
ok kpis/31_delivery_access.test.sql plan=12 ok=12 not_ok=0 errors=0
ok triggers/seo.test.sql plan=77 ok=77 not_ok=0 errors=0
ok triggers/ads.test.sql plan=82 ok=82 not_ok=0 errors=0
ok integrations/03_ads_sync.test.sql plan=51 ok=51 not_ok=0 errors=0
ok integrations/04_google_ads.test.sql plan=26 ok=26 not_ok=0 errors=0
ok integrations/06_seo_sync.test.sql plan=38 ok=38 not_ok=0 errors=0
ok alerts/09_ads_rules.test.sql plan=64 ok=64 not_ok=0 errors=0
kdb summary: files=60 tests=9744 failed_files=0
(the other files are ok too)
```

- `kpis/30_delivery_kpis` has 340 tests (300 before), `31_delivery_access` 12 (11 before). There is no content test file on this branch yet (P3-T05).
- `alerts/` apart from the ads rules was not run; `kdb.sh all` neither, as told.

**Mutants** (2, both caught): exactly on time counts as late in TL-06 (1 test); a closed period does not hold its records (17 tests).

**Running time of `compute_all`**, the realistic volume of round 1: **62.2 s** (72.6 s in round 1, PC busy both times).

**Spec check**, no diff:

```
ok: 119 tables, 1734 columns, 74 enums, 117 KPIs, 46 alert rules, 30 notification kinds, 41 import templates, 2707 schema tests
```

**Types must be regenerated: no.** No engine function was changed.

## Not done

- L-11, see above.
- For P4-T04: show `still_open` with its day, `split_only`, and SOC-06's `by_nobody`.
- No live sync, no run on the real stack. P3-T05 is not on this branch; the SOC KPIs were run with an earlier state of it in round 1.

`git status --short`:

```
 M orchestration/reports/P4-T03-build.md
 M supabase/migrations/20261226140000_10_kpi_delivery.sql
 M supabase/tests/kpis/30_delivery_kpis.test.sql
 M supabase/tests/kpis/31_delivery_access.test.sql
```

---

# L-11 (2026-12-26)

From a2759d7. Two new files; nothing else changed:

- `supabase/migrations/20261226141000_10_kpi_due_moved_back.sql`
- `supabase/tests/kpis/32_due_moved_back.test.sql`, 15 tests

## What was done

A due date moved back to a day that had already passed was never in force, so the date before it counts. The migration changes one line in `kpi.due_that_counts` and one in `kpi.due_records`, in place, and raises when a line is not found exactly once. Run a second time it stops:

```
ERROR:  P4-T03: the line to change in kpi.due_that_counts(text,uuid,text,jsonb) was not found once
```

The engine's own file is untouched, so its text no longer shows these two lines as they run. The comment on `kpi.due_that_counts` says so.

## Tests

Each case is a task (TL-02) and a milestone (TL-01), over three weeks:

| Direction | When it is changed | Counts in |
|---|---|---|
| Back, 18 to 12 March | before both, between them, after both | the 12th; the 18th; the 18th |
| Back into a week that is over | on the 14th | the 18th |
| On, 12 to 18 March | before both, between them, after both | the 18th; the 12th; the 12th |

- The two neighbouring weeks added up give one task and one milestone in all six cases of 12 and 18 March.
- One case is made with the triggers on, today.
- Without the migration, tests 2, 3 and 11 to 14 fail. The cases in the other direction were right before and still are.

**A limit.** A slip into the past that is then put right to a **new** day (on 7 March from the 18th to the 5th, minutes later to the 12th) counts for the 18th, not the 12th. Before, it counted as a miss in the week of the 5th. Put right to the old day, it is correct. It is always in one week.

## Commands run and real output

Private kdb `t403`, removed afterwards. Fresh `up` of this branch (116 migrations): `kpis/`, `rls/01`, `rls/02`, `schema/`:

```
kdb summary: files=10 tests=3441 failed_files=0
```

`compute_all` with the realistic volume of round 1: 51.5 s (62.2 s in round 2; the PC's load differs, so the change is at least not noticeable).

**Types must be regenerated: no.**

## Trial with P4-T02

A scratch copy, removed afterwards: the committed tree of `wt/p4-t02` at 565ef88 (db3ccd5 with the main branch merged in, P3-T05 too), plus my two migrations and three test files. 122 migrations, all of `kpis/`:

```
ok kpis/01_engine.test.sql plan=66 ok=66 not_ok=0 errors=0
ok kpis/02_management_kpis.test.sql plan=142 ok=142 not_ok=0 errors=0
ok kpis/03_access.test.sql plan=37 ok=37 not_ok=0 errors=0
ok kpis/04_later_changes.test.sql plan=71 ok=71 not_ok=0 errors=0
ok kpis/20_commercial_kpis.test.sql plan=193 ok=193 not_ok=0 errors=0
ok kpis/21_people_kpis.test.sql plan=91 ok=91 not_ok=0 errors=0
ok kpis/22_commercial_people_access.test.sql plan=20 ok=20 not_ok=0 errors=0
ok kpis/23_hiring_flow.test.sql plan=17 ok=17 not_ok=0 errors=0
ok kpis/30_delivery_kpis.test.sql plan=340 ok=340 not_ok=0 errors=0
ok kpis/31_delivery_access.test.sql plan=12 ok=12 not_ok=0 errors=0
ok kpis/32_due_moved_back.test.sql plan=15 ok=15 not_ok=0 errors=0
kdb summary: files=11 tests=1004 failed_files=0
```

`compute_all` there: all 117 KPIs, no failure, none missing. So L-11's change holds with P4-T02's KPIs on due dates, and the SOC KPIs with P3-T05 as it is merged now.

### still_open

- **The same entry and the same days.** For the same last day, both put the mark on and take it off on the same day: 122 rows over 61 days compared, no difference. Neither marks a row without numbers.
- **One difference.** While a period is still running, all 56 of mine are marked. P4-T02 marks only the KPIs whose records can still come in after it, so SAL-01 of this week has no mark. A page should therefore treat a period that has not ended as open by its dates, mark or not.

### The one line for P4-T02

In `kpi.commercial_tidy` (20261226150000, line 235), instead of the present assignment:

```
p_row.breakdown := coalesce(p_row.breakdown, '[]') || jsonb_build_array('{"by": "status", "key": "still_open", "num": 1}'::jsonb, jsonb_build_object('by', 'open_until', 'key', 'yyyymmdd', 'num', to_char(p_open_until, 'YYYYMMDD')::int));
```

Tried in the trial: the breakdowns of both are then identical for the 122 rows. One test of P4-T02 must follow, because it spells out the breakdown: `20_commercial_kpis`, number 182 ("R-4: still_open up to and with the last day"), its two expected values. `21`, `22` and `01_engine` pass with it; the others were not run again with the line.

## Not done

- P4-T02's worktree was only read; the line above is not made there.
- `alerts/`, the rest of `rls/`, `all`, the real stack: not run for this change.

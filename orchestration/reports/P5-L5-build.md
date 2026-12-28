# P5-L5 build report: KPIs and Performance

Branch p5-l5, from p5-design (f4b065ba, with L1), 2026-12-28. Package L5 of look-home-kpis.md (§1c, 4, 5a) with the user's decisions of 28 Dec 2026 (Q-46, Q-47, Q-48). Not committed. No dependency added, nothing remote.

## What changed

**Catalogue** (`spec.py`, `20261228040000_50_kpi_catalogue.sql`)
- The prototype's names, order, evidence source and words for how often, in four new columns of `kpi_definitions`: `evidence`, `cadence_text`, `sort`, `retired`. 127 KPIs on the scorecards, 2 off them.
- The 9 that were missing: STU-07, STU-08, AI-07, TEC-07, ADM-01 to ADM-05.
- For employees: EMP-07 late work, EMP-08 open issues and blockers (by kind), EMP-09 health of my projects (green, amber, red). No KPI of the department, by function or by table.
- SOP-05 is off every scorecard, weight list, target form and review. Its old numbers stay (nothing is deleted).
- CPL / CPR is one KPI (ADS-03): each platform and kind of result apart. ADS-04 became half of it and is off the scorecards.
- Budget pacing also has the last whole day against the daily caps.

**Performance** (`20261228041000_50_performance.sql`, `/kpis`)
- One table of everybody in my scope; a row opens in place with that person's scorecard. Order and department are in the address.
- Whoever has nobody in scope sees their own scorecard. The other scorecards and Targets and weights are tabs. Old links work.

**Tile and window**: as in the prototype. The tile has name, how often, number, bar, what it is made of, Live or Final. The window has the target, how it is measured, the evidence and where the number comes from. A dashed tile says how many targets are agreed.

## The score

`30% task closure + 30% on time + 20% daily updates + 20% first-pass quality`, 0 to 100, whole number. Each part is a sum over a sum of the same 30 finished days:

| Part | Counted | As KPI |
|---|---|---|
| Closure | effort points of own tasks approved or closed by their due time / due | EMP-01 |
| On time | own tasks handed in by their due time / due | EMP-02 |
| Updates | daily updates sent by the cut-off / days that owed one | EMP-04 |
| Quality | first reviews of own work that approved / first reviews | EMP-03 |

- **No score, never 0**, below 5 tasks due, 5 updates due or 3 first reviews; the page says which is short. So a role without tasks has none.
- **Whoever owes no daily updates** (the Business Head) is scored on the other three in the same proportion (30, 30 and 20 of 80). The prototype put an invented 90 there.
- **Not counted at all:** tasks and updates that fell due on leave, a day off, a holiday, before the joining day, on the day somebody was added, or before the panel opened.
- **A task that moved** belongs to whoever had it when it was due.
- **Trend:** against the 30 days before; none when there was too little then.

## Who sees it, and how that is closed

| Reader | Whose score |
|---|---|
| Founder | everybody's. The Founder has none, the Portal Admin neither |
| Business Head | the same without a Business Head's |
| HR | the same without a Business Head's and any HR person's |
| Everybody else, and everybody about themself | none |

- **It is stored nowhere.** `performance_scores()` works it out on the spot and answers null to everybody but the three. There is no column to read, export, audit or alert on.
- **The sums behind it** (`kpi.people_work`) are in the schema outside the API, with no grant and policies that say no.
- **The rule reads `people.role`**: a cover, a grant for every unit, being the manager change nothing.
- **It is no KPI**: no code, so no target, tile, remark or measurement.
- **The table for others** (`performance_people()`) has no score column and comes by name. The page has no score column, average, "Below 75", trend or note then, and `?sort=score` is ignored.

Shown in `kpis/40_performance.test.sql` (45 tests):
- all 14 roles asked: only three get an answer, and exactly the people of the table above;
- covers for the Founder, the Business Head and HR, a grant for every unit, the manager, a former HR person, an account without a person, nobody signed in: nothing;
- no other function in the database names the formula or its table; no column anywhere holds it;
- everybody's score was changed, and all 14 were asked again for the KPI values, targets, alerts, audit log, notifications and the table: only the three saw a difference beside the closure rate itself;
- a target or a remark on a made-up KPI "SCORE" is refused, the Founder's too.

**What cannot be closed:** the four rates stay readable, as decided. Somebody who reads them and knows the formula can work the number out.

## KPIs only the panel has, and why they stay (below the prototype's)

| KPI | Why |
|---|---|
| SAL-08 Own pipeline movement | the prototype has no Sales executive, who would have no scorecard |
| AM-09, AM-10 Invoices, SOW on time | the Account Manager's own duties |
| STU-01 Shoot schedule adherence | shows a slip before the delivery does |
| STU-04 First-pass asset approval | first review of Studio work alone |
| AI-02 Feature acceptance rate | AI work that needs no second round |
| TEC-04 Production incidents | nothing else counts them |
| EMP-06 Remark response | remarks that wait for this person |
| EMP-07, 08, 09 | the user's decision about employees |

## Decisions to look at

- **ADM-04 Access review completion has no number.** Nothing in the panel records such a review; the tile says "Not measured yet".
- **ADM-02** counts requests for access in the panel. Sign-ins of unknown accounts are not kept (the default until the user answers).
- **ADM-05** counts exits that were on record by the end of the last day, because access then ends by itself.
- **STU-08 needs agreed days**: a new setting, 5 working days, a placeholder. The user should say the number.
- **Budget pacing says "Daily / weekly"**, the prototype "Hourly / weekly": the panel counts whole days.
- **Daily updates in the table** are those of the 30 days ("18 of 20"), the prototype shows 7 days. One window for all, so the score can be checked from the row.
- **EMP-01 and EMP-02 changed**: they leave out tasks that fell due on a day the person did not work, so tile and table agree. TL-02 did not change.
- **No remark button for the person in the opened row**: remarks on a person are HR's. Every KPI tile in it has its own.
- **"Score" in a performance review** (1 to 5, given by the reviewer, read by the person) is another thing and stays. The same word may confuse; "Rating" would be clearer.

## For the other packages

- **L2:** `nav.ts` still says "KPIs" and hides the entry from the Portal Admin. Label "Performance", and all roles: without it the Portal Admin reaches the five KPIs only by address. The square remark button of a tile (`ThreadBadge variant="kpi"`) is L2's too.
- **L4:** `<ScorecardTiles scorecard pageKey headingLevel groups />` puts role and department under headings of their own.
- **Coordinator:** regenerate `database.ts`. Typecheck is clean without it.
- **Small edits outside my files:** `SortHead` (`num`), settings words, `n-threads`, `q-threads-review`, `routes.ts` (e2e), `perf/94`, training pages, docs 02, 04, 09, README.

## Numbers

**Speed**, 200 people, 58,000 tasks, 233,000 audit entries, 65,000 daily updates, 26,000 reviews (one Postgres container, 600 MB, no network; quicker of two runs, `perf/94`):

| Statement | Slowest role |
|---|---|
| `performance_people()`, 198 rows | 67 ms |
| `performance_scores()` | 39 ms |
| one person's scorecard (the opened row) | 30 ms, 71 ms the first time |

**The nightly run is long at that size:** 107 s, of which 33 s are the rates of people (48 s in all for 60 people, before the rates were in it). If the hosted database stops a job after 2 minutes, this one needs to be split before the company is that large. I did not check that limit.

**Database tests**, on one fresh `kdb.sh up` of the final migrations:

```
kpis/40, 41, 01, 05, schema/00, rls/45, 01, 90     files=8  tests=3235 failed_files=0
kpis (the other 11), rls/02, 03, 20 to 27, 30 to 43, 92, 94, access/*, threads/01, 02, 07, 13,
triggers (5 files), seed, schema/19, helpers/03, notifications/03
                                                   files=58 tests=8038 failed_files=1
   rls/23_platform: a pin of mine, 28 settings are 29 now; corrected and run again: 50 of 50
```

The full suite was not run (as asked). Not run: alerts, imports, delivery, calendar, handover, integrations, search, auth, rls/91 and the rest of rls, threads and triggers.

**Mutants, 4 of 4 found** in `kpis/40`: HR reads another HR person's score; a Team Lead is let into `performance_scores()`; leave is ignored; a score with too few reviews.

**Web**

```
pnpm test --maxWorkers=2 (all)       Test Files  1 failed | 259 passed (260)   Tests  1 failed | 4111 passed (4112)
   the failure: admin/settings pins 28 keys, now 29; corrected
after the last changes: kpis, admin/settings, components/data and home, people
                                     Test Files  42 passed (42)   Tests  632 passed (632)
typecheck                            Types generated successfully, no error
lint                                 6 problems (0 errors, 6 warnings), none in a file of this package
format:check                         All matched files use Prettier code style!
```

**Changed pins:** kpis/05, 20, 22, 30, 31, rls/20, rls/23. In kpis/30 two fixture tasks moved from a holiday and a Sunday to working days, because EMP-01 leaves such tasks out now.

## Not checked

- **Nobody has seen this in a browser**, nor at 375 px. Pictures should come from GitHub (`look/**`).
- **e2e** is written and linted, not run: `f19-kpis` (a new test with the Business Head, the Team Lead and the person), `n-threads` N19, `q-threads-review` Q6, routes for a11y.

## Files

```
 M README.md
 M docs/02-system-design-flows.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/09-ui-ux-spec.md
 M docs/training/business_head.md
 M docs/training/employee.md
 M docs/training/everyone.md
 M docs/training/founder.md
 M docs/training/hr.md
 M docs/training/portal_admin.md
 M docs/training/sales_ops.md
 M docs/training/team_lead.md
 M spec/kpis.json
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/perf/94_page_statements.sql
 M supabase/seed/reference.sql
 M supabase/tests/kpis/05_pages.test.sql
 M supabase/tests/kpis/20_commercial_kpis.test.sql
 M supabase/tests/kpis/22_commercial_people_access.test.sql
 M supabase/tests/kpis/30_delivery_kpis.test.sql
 M supabase/tests/kpis/31_delivery_access.test.sql
 M supabase/tests/rls/20_management.test.sql
 M supabase/tests/rls/23_platform.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/e2e/f19-kpis.spec.ts
 M web/e2e/helpers/routes.ts
 M web/e2e/n-threads.spec.ts
 M web/e2e/q-threads-review.spec.ts
 M web/src/app/(app)/admin/settings/_lib/settings.ts
 M web/src/app/(app)/admin/settings/page.test.tsx
 M web/src/app/(app)/kpis/[code]/[[...scorecard]]/page.tsx
 M web/src/app/(app)/kpis/_components/ScorecardTiles.test.tsx
 M web/src/app/(app)/kpis/_components/ScorecardTiles.tsx
 M web/src/app/(app)/kpis/_components/scorecard-data.ts
 M web/src/app/(app)/kpis/_components/targets-data.ts
 M web/src/app/(app)/kpis/_lib/kpi-inputs.generated.json
 M web/src/app/(app)/kpis/_lib/model.test.ts
 M web/src/app/(app)/kpis/_lib/model.ts
 M web/src/app/(app)/kpis/_lib/testing.ts
 M web/src/app/(app)/kpis/page.tsx
 M web/src/app/(app)/kpis/pages.test.tsx
 M web/src/components/data/KpiTile.tsx
 M web/src/components/data/SortHead.tsx
?? orchestration/reports/P5-L5-build.md
?? supabase/migrations/20261228040000_50_kpi_catalogue.sql
?? supabase/migrations/20261228041000_50_performance.sql
?? supabase/tests/kpis/40_performance.test.sql
?? supabase/tests/kpis/41_prototype_kpis.test.sql
?? web/src/app/(app)/kpis/_components/Performance.tsx
?? web/src/app/(app)/kpis/_components/performance-data.ts
?? web/src/app/(app)/kpis/_lib/performance.test.ts
?? web/src/app/(app)/kpis/_lib/performance.ts
?? web/src/components/data/KpiWindow.tsx
```

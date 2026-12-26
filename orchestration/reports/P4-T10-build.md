# P4-T10 build report, round 1: Home v2

Worktree `wt/p4-t10`, branch `p4-t10`, fast-forwarded to `p4-t04` at 070cfda (KPI pages round 2, hiring, SEO, ads, deliverables, Google Ads, handover, social content). Nothing committed, nothing remote. Database results are from the private database `t410`, not the real stack. **The browser tests are written, typechecked and linted, but never run**, and nobody has looked at the pages in a browser. The records the browser test makes, and its clean-up, were tried once on the private database.

## At the merge

1. **Types must be regenerated: yes.** Four new API functions: `home_section`, `home_records`, `home_kpis`, `brands_delivery`. The code compiles before that: `homeRpc` in `components/home/data.ts` and one line in `brands/_lib/brand-data.ts` cast, each with a TODO.
2. **The migration sorts before merged ones** (20261226100000, the range given). On a database that already has the later ones it needs `--include-all`. Anything it names from a later migration is in plpgsql, so a fresh build works too (done here, 123 migrations).
3. **To switch on after which merge:**

| Merge | What to do | Without it |
|---|---|---|
| P3-T09 client reports | Take `"/reports"` out of `PAGES_TO_COME` in `components/home/tiles.ts` | "Client reports due" appears by itself with the first report row, but its rows have no link |
| P4-T03 formulas | Take the comment signs off three lines of `UNIT_KPIS` in `components/home/UnitGrid.tsx` (STU-01, AI-04, TEC-04) | Studio, AI Studio and Tech show two KPIs, Agency three |
| P4-T05 performance reviews | Nothing: "Appraisals" on HR's home appears with the first review. Rows open the person's page; if P4-T05 has a page per review, one line in `private.home_card` | |
| P4-T12 alert window | Alert rows open the record of the alert today. Optional | |
| P4-T02 formulas | Nothing: the KPIs show as soon as they are measured | |

## What was built

- **Founder and Business Head:** the same card for Agency, Studio, AI Studio and Tech: KPIs, client brands by health, overdue tasks, open alerts by severity, pipeline, monthly fees. What belongs to none of the four is listed under the grid. Then: what waits for my decision (12 kinds, only those that wait, oldest first, each opening where it is decided), what changed in the last 7 days, work across the company, decisions past their date, weekly summaries.
- **Digital Marketing Head and Operations Head:** their departments side by side, then the rest of docs/04 §2.
- **Every other home** filled as docs/04 §2 says (table below).
- **`/home/<number>`**: a new page with exactly the records behind a number, 25 at a time.
- **`/brands`**: "This month: 3 of 5 done, 1 behind", or "No deliverables this month". Not for Sales Ops, who do not see the SOW.

**How a number stays equal to its list.** One database function, `private.home_facts`, gives the records of a number; the count and the list are both made from it. It runs as the signed-in person, so access rules decide every row. `private.home_tiles()` says which role has which number; anyone else gets nothing, not even a 0, by the page's address too.

**Missing is said:** a deal without a value, a contract line without a fee, an ad account not read for 3 hours, a line not counted yet and a KPI not measured are named beside the number, never added as 0. A section that cannot be read says so.

## Numbers of each home

Test: every row is one check in `supabase/tests/kpis/06_home.test.sql`: the number equals a count written another way and asked of the tables as that person, for every role that has it, and the list behind it (and behind each part) holds exactly that many records. A click leads to `/home/<name>`, for a part with `?key=<part>`; each row there opens the record.

| Role | Number (`/home/...`) | What it counts |
|---|---|---|
| Founder, Business Head | `unit-overdue` | Tasks not finished and past due, by unit |
| | `unit-alerts` | Open alerts by unit and severity |
| | `unit-brands` | Active client brands by unit and health, as the KPIs FND-03 and DMH-01 |
| | `unit-pipeline` | Deals not won or lost, by the services asked for, with their monthly value |
| | `unit-revenue` | Monthly fees of the contract lines that run today |
| | `changes` | Last 7 days: brands turned amber or red, deals won and lost, contracts signed and ended, milestones missed, serious incidents, decisions made, people who joined and left |
| | `decisions-decider-overdue`, `decisions-others-overdue` | Open decisions past their needed-by date, mine and others' |
| everyone but the Portal Admin | `approvals` | What the person decides now: decisions, SOWs, project proposals, budget plans, hiring requests, joiners, set-up and access requests, leave, milestones, work to review, handoffs |
| Founder, Business Head, both heads, Team Lead | `team-overdue`, `team-review` | Other people's tasks past due, and waiting for review |
| | `weekly-summaries` | This week's summary by department: submitted, late, due, missing |
| Both heads | `dept-overdue`, `dept-review`, `dept-handoffs`, `dept-alerts` | The same four numbers for each department they oversee |
| Founder, Business Head, both heads (also open to the other work roles) | `blockers-age` | Open blockers: up to 2, 3 to 7, 8 days or more |
| All work roles | `handoffs-requested`, `handoffs-overdue` | Handoffs not answered, and past the agreed date |
| Digital Marketing Head, Account Manager | `brands-health` | Client brands by health |
| | `reports-due` | Client reports late or due in 7 days (hidden until there is one) |
| Digital Marketing Head | `ad-spend` | Ad accounts today: cap reached, near, within, no cap, not read, not connected; by `ads_accounts()`, as the Ads pages |
| Both heads, Account Manager, Team Lead | `deliverables` | This month's SOW lines: behind, in progress, done, not counted |
| | `client-issues` | Client issues: past the time to answer, waiting, answered |
| Operations Head, Team Lead | `qc-waiting` | Studio items in internal review, posts that have not passed QC |
| Team Lead | `capacity` | People by open effort points against their week, with the limit of the alert |
| Head of Sales | `pipeline` | Deals by stage, value and longest wait |
| | `leads-unrouted`, `calls-unowned` | Leads and planned calls without an owner |
| Head of Sales, Account Manager, Sales executive | `proposals-waiting` | Proposals sent, follow-up late or not |
| Head of Sales, Account Manager | `sows-unsigned`, `renewals` | SOWs not signed or not written; contracts that renew soon |
| | `invoices-to-send` (also Finance) | Contracts whose invoice of the month is not sent, as `/billing` |
| Sales executive | `my-leads` | Own deals, contacted or not |
| Sales executive, Sales Ops | `follow-ups` | Follow-ups late or due today; Sales Ops all of them |
| Sales executive, Sales Ops, Account Manager | `my-calls` | Own planned calls |
| HR | `people-changes`, `joiners`, `joiner-items` | On notice, leaving, end of probation, on leave; joiner sheets and people being onboarded; checklist items |
| | `leave-waiting`, `hr-requests` | Requests nobody answered, late or not |
| | `appraisals` | Reviews of the current cycle (hidden until there is one) |
| Talent | `requisitions`, `candidates`, `interviews` | Hiring requests, candidates by stage, interviews to book and of the next 7 days |
| Finance | `invoices-unpaid`, `payments-month` | Still to be paid after payments and TDS; payments received this month |
| Portal Admin | `people-setup` | Never signed in, or no department |
| everyone | `my-open`, `my-overdue`, `my-due-today`, `my-due-week`, `my-waiting-approval`, `my-alerts`, `my-remarks`, `my-meetings` | Their own |
| heads and leads, HR | `board`, `board-missing-7d` | Updates today, and not submitted in 7 days |
| Heads, Team Lead, Account Manager | `decisions-owner-overdue` | Decisions they raised, past the date |

The three KPIs of a unit card come from `kpi_scorecard` and open the KPI's own page.

## Speed

Database time of the Founder's home with 30,040 tasks, 60 people, 38 active brands, a year of measurements (26,952 rows) and 600 open alerts, best of 3, other helpers' databases running beside it: **249 ms** in all, 12 calls. The slowest: nine unit KPIs 82 ms, the Founder's own scorecard 36 ms, the update board 31 ms, the five unit numbers 30 ms. Each section loads on its own.

Three of these were 500 ms and more at first; the cost was an access function asked for every row. Not solved, because it is the access rule itself: **an Operations Head with 600 open alerts waits 0.55 s for the department cards, and blockers cost about 9 ms each for anyone below the Business Head**, as on `/blockers` today. I did not copy the rule to make it faster: an outdated copy could show too much.

A hint for P4-T04: `kpi_scorecard` compares `subject_id is not distinct from`, which cannot use the index; `= p_scope_id` for persons, departments and units would.

## Database

`20261226100000_33_home.sql`: functions only. No table, column, index or policy. Seven helpers run with the owner's rights and ask first what the caller may see; the test pins the list and compares brands and blockers with what each of the 14 roles can read. `tools/dupfn.py`: none of these names twice.

## Decisions the user should know

Defaults of docs/04 note ¹⁷, all **TODO(user question, 2026-12-26)**:

1. **Which KPIs tell the Founder most.** Chosen: on-time milestones, first-round approvals, and one of the unit's own.
2. **"Revenue booked" is the monthly fees of running contract lines.** One-time fees are not added.
3. **A deal for two units is in both cards with its whole value**, because nobody split it. The page says so.
4. **A leave request is shown to the direct manager only**, not to everyone above. HR sees all.
5. **A budget plan in draft shows to both** the Account Manager and the Digital Marketing Head: either may approve.
6. **"Users without a role" cannot exist**, so the Portal Admin sees people who never signed in or have no department.
7. **The Founder's home no longer lists single blockers and handoffs.** They are numbers in "Work across the company"; the list is one click away.
8. Pipeline by unit leaves out won deals (as the KPI FND-04); the Head of Sales' pipeline goes to onboarding (as `/sales`). The two totals differ on purpose.

## Files outside `components/home/`

`web/src/app/(app)/home/[tile]/page.tsx` (new), `brands/_lib/brand.ts`, `brand-data.ts`, `brands/_components/BrandList.tsx` with their tests, `web/e2e/f01-homes.spec.ts` (new, label e2e69), `web/e2e/f19-homes.spec.ts` (the Founder's part moved to the new file), the migration and its test, `docs/04` (§2, note ¹⁷), `docs/09` (§4, §5), `FILE_STRUCTURE.md` (two lines).

## Commands and real output

**Database**, on a fresh build of the final tree (123 migrations; the migration was then reloaded once for a one-line change to `qc-waiting`): `kpis/*`, `rls/*`, `schema/*`, `triggers/deliverables` and `triggers/people*`:

```
ok kpis/06_home.test.sql plan=40 ok=40 not_ok=0 errors=0
FAIL rls/qa_p1t04b_probes.test.sql plan=36 ok=35 not_ok=1 errors=0
not ok 8 - QA column matrix candidates: ...
kdb summary: files=55 tests=9367 failed_files=1
```

**The one failure is the clock, not this task.** The probe writes `current_date + 1` (UTC) as a day in the future; the run was between 00:00 and 05:30 in India, where that day is today (`utc_day 2026-12-26, india_day 2026-12-27`). It passes by day. The file is P1-T04b's and P4-T07's; I left it. `access/*`, `search/*` and `seed/*` passed too, before the last fast-forward.

`06_home` itself holds on any day and hour: it once failed a minute before midnight, and was fixed; the run above was on a Sunday after midnight.

**Web** (full run, once):

```
typecheck exit 0
lint exit 0
format exit 0
 Test Files  195 passed (195)
      Tests  2844 passed (2844)
```

`tools/clientserver.py`: found 0. `tools/linkscan.py`: nothing in the files of this task. `python spec/spec.py`: no diff. The time above was measured before the last fast-forward (handover, social content); none of it touches these functions.

**Mutants** (4, on a scratch copy, all caught):

| Change | Caught by |
|---|---|
| A list is answered to any role | `06_home` #15, #18 |
| An employee counts as someone who reads every brand | `06_home` #21, #24 |
| A line without a fee is no longer said | `06_home` #26 |
| TDS is not taken off what is unpaid | `06_home` #29 |

## Not done

- `kdb.sh all`, `pnpm build` and the browser tests: left to GitHub, as agreed.
- The pages were not looked at in a browser; layout at 375 px and contrast rest on the browser test.
- The older sections (my tasks, my alerts, handoffs, decisions I raised) still make two or three small calls each, for their badges.
- No alert badge on the rows of the new lists, only remark badges.
- BUILD_PLAN.md and LOG.md are the coordinator's.

## git status --short

```
 M FILE_STRUCTURE.md
 M docs/04-roles-permissions.md
 M docs/09-ui-ux-spec.md
 M web/e2e/f19-homes.spec.ts
 M web/src/app/(app)/brands/_components/BrandList.tsx
 M web/src/app/(app)/brands/_components/BrandPages.test.tsx
 M web/src/app/(app)/brands/_lib/brand-data.test.ts
 M web/src/app/(app)/brands/_lib/brand-data.ts
 M web/src/app/(app)/brands/_lib/brand.test.ts
 M web/src/app/(app)/brands/_lib/brand.ts
 M web/src/components/home/AdminHome.tsx
 M web/src/components/home/LeadershipHome.tsx
 M web/src/components/home/ManagerHome.tsx
 M web/src/components/home/PersonalHome.tsx
 M web/src/components/home/UnitGrid.tsx
 M web/src/components/home/data.ts
 M web/src/components/home/home.test.tsx
 M web/src/components/home/homes.test.tsx
 M web/src/components/home/model.test.ts
 M web/src/components/home/model.ts
 M web/src/components/home/parts.tsx
 M web/src/components/home/sections.tsx
?? orchestration/reports/P4-T10-build.md
?? supabase/migrations/20261226100000_33_home.sql
?? supabase/tests/kpis/06_home.test.sql
?? web/e2e/f01-homes.spec.ts
?? web/src/app/(app)/home/
?? web/src/components/home/Departments.tsx
?? web/src/components/home/Slot.tsx
?? web/src/components/home/TileSection.test.tsx
?? web/src/components/home/TileSection.tsx
?? web/src/components/home/tiles.test.ts
?? web/src/components/home/tiles.ts
```

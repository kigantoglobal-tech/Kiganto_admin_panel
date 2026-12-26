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

# Round 2 (2026-12-27)

On head 6baad45, after the combined review (3 Medium, 10 Low) and GitHub's first run. Nothing committed. **Types need not be regenerated**: no function the pages call changed its shape.

## What changed

| Finding | Now |
|---|---|
| **Q-1** the fee on the contract | A running contract counts with the higher of its own fee and its running lines (docs/02 F4). Each line stays with its unit. What the contract costs above its lines is a row of its own: with the unit when all its lines are of that unit, else outside the units, "not split by service". A line without a fee in a contract that has one says "No monthly fee of its own"; "No fee recorded" only when neither has one. The same price is used for contracts signed and ended in the last 7 days |
| **Q-2** what waits for my decision | A new helper, `private.home_waiting`, asks the function or policy that decides each kind: joiners and set-up requests for stand-ins, milestones for the heads and the Business Head, leave, access requests, projects, budget plans, tasks and handoffs alike |
| **Q-3** three KPIs on a card | The test now expects three on each of the four cards. **That line was never reached in GitHub's run**, see below |
| Q-4 | Handoffs by `can_write_handoff`: not one's own request, not an employee who covers a Team Lead |
| Q-5 | "Health changed to amber or red", no longer in the critical colour |
| Q-6 | A lost deal of an internal brand no longer counts |
| Q-7 | A SOW without a deal has no link |
| Q-8 | "Overloaded" and ad accounts: the highest first |
| Q-9 | A number too far down says "There are no records this far down" |
| Q-10 | A made-up key is only ever shown as itself |
| Q-11 | The update numbers come from the database's count, however many people there are. "Today's update" asks for one's own row only: it had the same limit of 1,000 |
| Q-12 | Fixtures on both edges; both mutants are caught |
| Q-13 | The functions are called directly |

**What the test of Q-2 does.** As each of the 14 roles, with three stand-ins active and one that is over, it tries the real decision on every waiting record of every kind, rolls it back, and compares with the home. It found one thing the review had not: approving a task is decided by `can_write_task`, not by `can_review`, and sales, HR, Talent, Finance and the Founder are refused even when a task names them as its reviewer. They are not shown such a task.

**One exception, on purpose:** a task that names another reviewer is not in "Waiting for my decision", though a Team Lead or head could decide it. It is counted under "Reviews waiting". A head could decide nearly every submitted task of their people, so the list would bury what is really asked of them; and asking the access rule for 600 submitted tasks takes 0.4 to 2 seconds. The test checks that nothing else is left out.

## The page that scrolled sideways at 375 px

**Cause:** a grid without a column of its own on a phone is as wide as its longest line, even one that is cut short. It was not the department cards but "Team work", with a long task title. Rendered from the real components: Team work 254 px too wide, "My tasks" inside the home's grid 271 px, the department cards 12 px. So **any** manager's or personal home with a long task title was affected; the Digital Marketing Head was only the first with such titles.

**Fix:** a shrinking column for every grid of the home, long names may break. A unit test refuses a grid without one.

**GitHub's run hid more than it showed.** The file ran in "serial" mode, where the first failure skips everything after it: only the Founder and the Business Head had passed; the eleven roles after the Digital Marketing Head and the last two tests never ran. Both home specs now run every role whatever happens before. The test's own tasks have long titles, and the Operations Head oversees a unit there, so their cards have numbers.

Because those pages had never been in a browser, I rendered the whole home of all 14 roles and three list pages from the real components with the real CSS, long names and three-digit numbers, and opened them in Edge on this PC (no stack, no browser test run; the temporary test is removed):

```
375 px and 1280 px, 14 homes and 3 lists, two of them also in the night theme:
0 px too wide on every page, every section loaded, axe (WCAG 2.2 AA): no violation
```

The data were stand-ins. Blockers, handoffs, raised decisions and the KPI tiles were empty there, and the remark badges were a stand-in.

## Output

**Database**, on a fresh build of the final tree (131 migrations): `kpis/*`, `access/*`, `rls/00` to `03` and `90`, `schema/*`, `triggers/deliverables`:

```
ok kpis/06_home.test.sql plan=51 ok=51 not_ok=0 errors=0
kdb summary: files=18 tests=3700 failed_files=0
```

The fixtures of `f01-homes` and their clean-up ran once there too, in a rolled-back transaction.

**Web:** home, brands, the home page, the list page, sign-in checks and the two source scans:

```
typecheck exit 0
lint exit 0
All matched files use Prettier code style!
 Test Files  39 passed (39)
      Tests  523 passed (523)
```

**Speed** on the data of round 1: the calls of the Founder's home measured together are 178 ms. Two things of the present page are not in that sum: the three KPIs switched on since (63 ms more when all twelve were measured in round 1) and today's update board (21 ms). Added up about 260 ms, so still under 300, but that total is a sum and was not measured in one go. "Waiting for my decision" is 9 ms for the Founder, up to 15 ms for others.

| Mutant | Caught by `06_home` |
|---|---|
| A won deal still in stage payment is in the unit pipeline (survived the review) | #2, #30 |
| Lost deals over 8 days (survived the review) | #2 |
| The whole fee of a contract counts beside its lines | #27, #28, #29 |
| A joiner only for the named approver | #44, #45, #48 |

## Decisions that changed

- Leave requests: no longer the direct manager only, but whoever the database lets decide (everyone above in the line, HR). This replaces point 4 of round 1.
- Draft budget plans of past months are listed too: they can still be approved.
- Still open, **TODO(user question, 2026-12-26)**: is "revenue booked" the monthly fees only, or also one-time fees?

## Not done

- `kdb.sh all`, `pnpm build` and the browser tests, as agreed. **The two home specs have still not run on this version**, and most of `f01-homes` has never run at all.
- Someone with very many reviews of their own waits for that section: about 3 ms for each.

# P4-T01 review: security and QA, round 1

Head 9a10770 (build 2ee8632 plus the regenerated types). Private database `kdb-t401r`, removed. Nothing changed except this file.

**Verdict: FAIL.** Every formula is right on a finished, untouched period. Four of the 26 KPIs do not stay right: the nightly run works the previous week out again from today's due dates and today's Team Leads, so numbers that were correct are overwritten and still marked complete (M-1, M-2).

Migrations are named below as *engine* = `supabase/migrations/20261226010000_10_kpi_engine.sql` and *management* = `supabase/migrations/20261226011000_10_kpi_management.sql`.

## QA

### The 26 KPIs

My own data: week 26 Feb to 3 Mar 2024 and February 2024 (leap day, a holiday on 1 March, times one minute either side of midnight IST, a person working Monday to Friday, internal, paused and cancelled rows). I worked out 47 results by hand (numerator, denominator, value, records counted, complete) before running the engine. **All 47 matched.** The last column is what happened when I then changed the data the way people do.

| KPI | By hand = engine | Formula | After later changes |
|---|---|---|---|
| FND-01 | 4/6 | right | right |
| FND-02 | 3/6, 50, incomplete | right | right; see M-3, L-1 |
| FND-03 | 4 of 6, incomplete | right | right |
| FND-04 | 3,67,000.50 rupees (36700050 paise), 3 deals, incomplete | right | right |
| FND-05 | 6/9, 66.67; Agency 5/6, Studio 1/2, Tech 0/1 | right | right; see L-5 |
| FND-06 | 1/4, 25, incomplete | right | right |
| FND-07 | 2/5, 40 | right | **wrong, M-2** |
| BH-01 | 3/6; Agency 2/4, Studio 1/1, Tech 0/1 | right | right; see M-3, L-1 |
| BH-02 | 2/5, 40 | right | **wrong, M-2** |
| BH-03 | 3/6, 50 | right | right |
| BH-04 | 2/5, 40, incomplete | right | right; see L-3 |
| BH-05 | 4 of 6, incomplete | right | right |
| BH-06 | 2/4, 50 | right | right; see L-1 |
| DMH-01 | 3 of 4, incomplete | right | right |
| DMH-02 | 2/4, 50, incomplete | right | right; see M-3, L-1 |
| DMH-03 | 2/3, 66.67 | right | right |
| DMH-04 | 5/7, 71.43 | right | right |
| DMH-05 | 2/3; Social 1/1, Performance 0/1, Influencer 0/0 | right | right |
| DMH-06 | 2/4, 50, incomplete | right | right |
| DMH-07 | 4/6, 66.67, incomplete | right | right; see L-6 |
| OPS-01 | 3/6; Operations Head 0/2 | right | right |
| OPS-02 | 3/6; Operations Head 1/3 | right | right |
| OPS-03 | 3; Operations Head 2 | right | right |
| OPS-04 | 6, incomplete; Social 3, Studio 1, Tech 2, Operations Head 3 | right | **wrong, M-1** |
| OPS-05 | 1/4, 25; Operations Head 0/2 | right | **wrong, M-2** |
| OPS-06 | 1/3; Operations Head 1/2 | right | right; see L-1 |

Checked and fine: ratios are sums over sums; missing input is never 0; no unlike numbers are added; the internal brand is out of client counts and money; week, month, leap day and day edges are Indian ones, also with the session set to New York; holidays and personal working days (one escalation moved to the next week because its owner does not work Saturdays); cancelled rows are out; money stays in whole paise.

### Findings

**M-1 (Medium, wrong number). OPS-04 loses last week's overdue tasks when their dates are moved.** *management:474-493*
- Steps, through the panel's own writes: three Social media tasks due 16 Dec are still open. The run gives 3 for the week of 14 Dec. The Team Lead then moves the three dates to 31 Dec. The next run writes **0, complete** for the same week.
- Why it matters: OPS-04 is "vs previous period". Moving dates is what a Team Lead does with overdue work, so the previous week falls towards 0 and the trend always looks bad or flat.
- Fix: use the due time as it was at the end of the period. The panel has it: the first `task_events` row with `kind = 'due_at'` and `at >= kpi.day_end(p_to)` holds it in `from_value`; without one, `tasks.due_at`. I ran that lookup on the case above: 3, right. Add a test.

**M-2 (Medium, wrong number). FND-07, BH-02 and OPS-05 judge past weeks by today's Team Lead.** *management:89-105, 496-504*

| Change | Before | After the next run | Right |
|---|---|---|---|
| The Founder names a Team Lead for SEO on 26 Dec | week of 14 Dec: 1/1, 100 | **1/2, 50**, complete; OPS-05 **0/1** | 1/1: SEO had no lead then |
| Same change, week of 21 Dec | 0/1 | **0/2** | 0/1: the lead came after Monday 11:00 |
| A lead who sent nothing leaves the next week | 2/5, 40; OPS-05 1/4 | **2/4, 50**; OPS-05 **1/3** | 2/5; 1/4 |
| A lead takes over a second department on Wednesday; its summary was sent in time on Monday by the old lead | OPS-05 1/4, 25 | **0/3, 0** | 1/4 |
| The lead who was in time is promoted, no successor | 2/5, 40 | **1/4, 25** | 2/5 |

- Most departments in the seed have no Team Lead yet, so the first row will happen for each one named after go-live.
- `coalesce(l.id, s.submitted_by)` (*management:92*) credits today's lead for what somebody else sent. The catalogue names `department_summaries.submitted_by` as the input.
- Fix: take the lead **as of the due time**. `audit_log` has every change of `departments.lead_person_id`: the first change after the due time gives the old lead in `before`; without one, today's. I ran this lookup: "none" for SEO, right. For OPS-05 a submitted summary counts for `submitted_by`. Judge "was a Team Lead then" the same way (`people.role`), and leaving by `exit_on`, not by today's status. Add tests for the rows above.

**M-3 (Medium, not caused by this branch, but it now feeds three KPIs). Anyone working on a project can write `milestones.accepted_at` and `accepted_by`.**
- Steps: an employee who is a project member updates a late milestone with `status = 'accepted'`, `accepted_at = 20 Dec`, `accepted_by = <the Founder>`. It is stored, and FND-02 reads 1/1, 100, complete.
- The build report says only that nothing fills the column. It is also open to anybody on the project. The fix is the same trigger, see "accepted_at" below.

**M-4 (Medium, web, outside this task's paths). The present `/kpis` page will show wrong amounts as soon as the nightly job runs.** `web/src/app/(app)/kpis/_components/ScorecardTiles.tsx`, `formatValue` and the value span (found by reading, not run)
- `unit = 'inr'` is not handled: the Founder's FND-04 tile prints paise as a plain number, 100 times too large (seed: 5,50,00,000 for ₹5,50,000).
- `complete` is loaded but never shown: an incomplete value looks like a complete one (G-10).
- The "of" KPIs show "4", not "4 of 6". P4-T04 replaces the page; it must not reach staging after this task without at least the first two.

**L-1. Moving a date removes a miss from the rates too.** A milestone missed on 1 March (Tech 0/1) and then dated 29 March gives 0/0 for that week. The same holds for BH-06 and OPS-06 tasks. Handoff dates were frozen for this reason (P1-T04b). Needs a decision: keep "the date agreed now", or count the date in force when it fell due. Tasks have the history already.

**L-2. Someone who leaves keeps a half-finished week marked complete.** *engine:114* `employment_status <> 'exited'` drops them from the next run even when `exit_on` falls inside the period. Their last row is never finished or marked. For this task it hardly matters (the numbers are company-wide). For the personal KPIs of P4-T02 and T03 it loses the last day and every late entry. Judge by `exit_on`.

**L-3. One person without working days stops BH-04 for the company.** `people.working_days = '{}'` makes `work.add_working_hours` raise, and the whole KPI fails until HR corrects it. Count that escalation as missing instead.

**L-4. A KPI that fails on the first night of a period leaves no row at all**, so the page shows last week's number and nothing says why. Nobody is told (`kpi.runs` only). Write an incomplete row, or raise an alert.

**L-5. FND-05 puts content and Studio reviews in the owner's unit of today.** A person who moves unit takes last month's reviews along for one more month (Agency 5/6 became 4/5).

**L-6. DMH-07 ignores contract dates.** A contract whose `end_on` has passed but is still "active" keeps its lines here, while DMH-01 drops the brand. Use the same rule as `kpi.agency_brands`. A paused contract also counts here and not in DMH-01.

**L-7. `kpi.compute()` can deadlock with the nightly run.** I ran two `compute_all` and one manual statement with three `compute` calls together: both full runs were right, the manual one was stopped with "deadlock detected". Take the same advisory lock in `kpi.compute`.

**L-8. Record lists get slow.** `kpi_measurement_records` took 7.9 s for 8,640 reviews (six record types tried per id) and 7.1 s for 20,012 tasks. Normal volumes are far smaller, but P4-T04 should page.

**L-9. Test gaps.** 3 of my 4 one-line mutants passed all 210 KPI tests: BH-04 without the owner's own working days, milestones of a cancelled project counted, and people counted from before they took the role. The fourth (record list without the scorecard check) was caught by 5 tests.

### The builder's readings

| Reading | Judgement |
|---|---|
| Review cycle = calendar quarter | Accept. The spec's example is `2027-Q1`. No KPI of this task uses it; HR-04, AM-06, TAL-02 and INF-05 do. Confirm with HR |
| Declined handoff = due and not accepted | Accept. The formula says accepted out of due |
| Escalation resolved within 4 working hours | Accept as the default. It is a reply time used as a resolve time, so BH-04 will read low. Ask the user for a separate number |
| Health older than 8 days not counted | Accept. Same limit as the brand page (`HEALTH_STALE_DAYS`). Show how many are not reviewed, or "3 of 4" hides them |
| Current-state KPIs not recalculated for the past | Right. It also means the amber and red split of a week is lost for good until it is stored, see "breakdown" |
| DMH-06 | It follows the catalogue, but P2-T07 makes `due_at` the time to answer, not to resolve. Ask the user before it is scored |

### Running

| Check | Result |
|---|---|
| Two full runs at once | 26 KPIs, 150 rows each, no failure, 150 distinct rows |
| One failing KPI | The others are written, the error is in `kpi.runs`; see L-4 |
| Late correction | Taken up for this and the previous period |
| 100,000 tasks and reviews, 20,000 handoffs, 20,000 escalations, 300 brands, 36,000 reports | 14.8 s, no failure (limit 10 minutes); DMH-04 takes most of it |
| `kpi.rollup` with 100 people | 2,000 facts 0.5 s; 20,000 facts 6.1 s. Enough for P4-T02 and T03 |

### Test files run

`kpis/*`, `rls/*`, `schema/*`, `triggers/audit*`: `kdb summary: files=52 tests=8891 failed_files=0`. Not `kdb.sh all`.

### Your questions

**`kpi.runs` outside the spec: accept.** It is the first table outside `public` in the migrations, holds no business data, is not reachable through the API and refuses every role. Record the exception in LOG.md and one line in docs/07 §5. Putting it in the spec means a public table: a spec entry, a new migration, three policies, an audit exception, regenerated docs, tests and types, and a decision on who reads error texts. Worth it only when the Portal Admin gets a page for failed runs.

**"How to add a KPI" for two builders: yes, with two rules.** The registry by name works, and nothing shared has to be edited. But everything is `create or replace`, so two helpers with the same name and arguments overwrite each other without an error. Rule 1: helpers start with the area name (`kpi.commercial_...`, `kpi.delivery_...`). Rule 2: use `create function`, so a clash fails. P4-T03 also needs a subject helper for "each Team Lead over the departments they lead" and one for a single department; neither exists.

**The `breakdown` column: right shape, and add it now, before P4-T02 and T03 start.** It changes `kpi.result`, and every function that builds such a row by hand would have to be changed later. Splits of current-state KPIs cannot be filled in afterwards. A column is better than a child table: it is written with the row, so a second run stays safe. Rules: a flat list, `[{"by":"health","key":"red","num":2,"den":6}]`; fixed keys only, no names and no free text; money in paise with `"unit":"inr"`.

| KPI | Splits needed |
|---|---|
| FND-01 | projects by health: green, amber, red, not set |
| FND-03 | client brands by health: green, amber, red, not reviewed; open escalations on brands; client issues past due |
| BH-05 | client brands by the same health, each with its overdue tasks |
| DMH-01 | Agency brands by health; overdue commitments |
| FND-04 | open deals by stage, count and paise; proposals sent, proposals pending; wins; losses by stage |
| OPS-03 | open blockers by age (0-2, 3-7, 8 days or more) and severity |
| OPS-04 | overdue tasks by department (rows exist) and by reason. `blocked_reason` is free text: use the status (blocked, waiting for review, changes requested, not started, in progress) |

TL-07, INF-05 and AI-03 (P4-T03) need the same column.

**`milestones.accepted_at`: one trigger, in a new migration of this task.** Before insert or update, for signed-in callers: on a change to `accepted`, set `accepted_at = now()` and `accepted_by` to the caller; on leaving `accepted`, clear both; otherwise keep the old values and refuse a change to them; refuse a new `due_on` once accepted. `guard_handoffs` already works like this. Fill existing accepted rows from `audit_log` (when the status changed) and leave the rest empty. No page changes a milestone's status yet, so the three KPIs also need that action.

## Security

### What each of the 14 roles gets, after a real nightly run (150 rows)

| Role | Measurements read |
|---|---|
| Founder, Business Head, HR | all 150 |
| Digital Marketing Head | 44: own, the Agency unit and its departments |
| Operations Head | 23: own, Studio and Tech |
| Team Lead | 4: own department |
| Head of Sales | 2: own department (OPS-04) |
| Sales executive, Sales Ops, Account Manager, Employee, Talent, Finance, Portal Admin | 0 |

All 14 are refused (42501) on: `kpi.runs`, `kpi.compute_all()`, a KPI function called directly, `private.schedule_kpi_job()`, `source_record_ids`, and the whole row as JSON. Anonymous callers are refused on the table and on the function.

`kpi_measurement_records`: an unknown id, null, and a measurement the caller may not read all return nothing, so the answers do not tell an id apart. I called it for every measurement of all 26 KPIs as each role and compared each id with the table's own policies: **0 ids more than the role may open**. HR reads FND-04 and gets no deals from it.

Definer functions set `search_path` with `pg_temp` last, names in dynamic SQL are quoted with `%I`, and the job is one fixed command run as the owner. Nothing found there.

### Findings

**M-5 (Medium, known, the coordinator narrows it). HR reads the value of all open deals**: FND-04, two rows, 55000000 paise on the seed, while HR sees 0 deals. **HR also reads the FND-04 target in `kpi_targets`** (tested), so closing only the measurements is not enough.

Money or sales data in the other KPIs, for a role without that access:

| KPI | What | Who gets it |
|---|---|---|
| FND-04, SAL-06 | company money | HR |
| ADS-03, ADS-04 | client ad cost; HR has no access to ads | HR |
| ADS-02, ADS-05 | ratios, but numerator and denominator are paise | HR |
| SAL-01 to SAL-05, SAL-07, SAL-08, SOP-01 to SOP-04, AM-03 to AM-05, AM-09, AM-10 | counts and rates of deals, invoices and SOWs, no money | HR; also a line manager without sales access, such as a Digital Marketing Head above an Account Manager |

In this task only FND-04 carries money.

Smallest rule: a function `public.can_see_kpi(code, scope_type, scope_id)` = `can_see_kpi_scope(...)` and not (the reader is HR and the KPI is money), where money is `kpi_definitions.unit = 'inr'` (exactly FND-04, SAL-06, ADS-03, ADS-04) or the code is ADS-02 or ADS-05. No new column. Use it in three places: the select policies of `kpi_measurements` and `kpi_targets`, and `kpi_measurement_records`. Leave the rates to HR, who need them for appraisals. Two warnings for later: SAL-06 must not get a department or unit row, or an Operations Head with that grant reads it; and `performance_reviews.kpi_snapshot`, which HR reads, must leave these codes out.

**L-10.** `compute` and `compute_all` are security definer without need: only the owner can call them. Harmless.

No High.

## Not checked

- The real Supabase stack, CI, the scheduled job on staging, and the web page in a browser.
- The full suite (`kdb.sh all`).
- The formulas after P2-T02, P2-T07 and P3-T08 are merged.
- Reading while a person's stand-in turn is active, or in "view as".

FAIL

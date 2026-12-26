# P4-T04 review: security and QA, round 1

Task commit 6126969, on the merged head 61d2be6. Private database `kdb-t404r` (110 migrations), removed. Nothing changed except this file.

**Verdict: FAIL**, on two Medium findings where the pages show a number or a target that does not belong to what was clicked. Both are small. Access is right for all 14 roles; no High.

- **M-1**: the last finished period has no detail page. Its tile leads to the running week's number and records.
- **M-2**: right after a target is saved, the number box and the chart and table on the same page name different targets, until the next night.

*pages* is `supabase/migrations/20261226040000_32_kpi_pages.sql`; web paths are below `web/src/app/(app)/kpis/`.

## Security

No High or Medium.

### Who reads what

After a real run plus money rows for every subject, each of the 14 roles asked for all 35 scorecards (people, departments, units, company):

| Role | Listed | May set targets | Rows with a number | Hidden money KPIs |
|---|---|---|---|---|
| Founder, Business Head | 33 | 33 | 229 | 0 |
| HR | 33 | 0 | 101 | 128 |
| Digital Marketing Head | 8 | 0 | 59 | 0 |
| Operations Head | 5 | 0 | 40 | 0 |
| Head of Sales | 5 | 0 | 9 | 0 |
| Team Lead | 3 | 2 | 9 | 0 |
| the other seven | 1 (own) | 0 | 0 | 0 |

- What `kpi_scorecard` returns is the same number, numerator, denominator and completeness as `kpi_measurements`: 0 differences for every role. A hidden KPI carries no figure, target, weight, period or breakdown: 0 leaks.
- **Money and HR.** Closed on tile, detail, chart, table, records (not even how many), history (`kpi_changes`), remarks, a remark's rights, `can_see_record`, badge of the KPI, badge of the whole scorecard, assigning a remark to HR, notifications, digest and held-back mail (by reading), audit log. `search_records` does not touch KPIs or remarks. The refusal names no KPI. HR still reads and starts remarks on FND-01.
- **A stand-in** for a Team Lead reads the department's scorecard, as before this task, not the people's, and sets nothing. **A former manager** reads and sets nothing. **Someone who left** gets nothing, their own included. `anon` runs none of the functions.
- **Records.** `kpi_measurement_record_page` gives names only for what `can_see_record` allows and agrees with `kpi_measurement_records`. For the others the reader learns how many. The same count is in the numerator and denominator they already see, and docs/04 says so. I see no leak in it.

### Who changes what

- Inserting, updating or deleting a measurement, deleting a target, running the engine, reading `source_record_ids`, `kpi.runs` or `kpi.record_card`: 42501 for all 14.
- Targets: Founder and Business Head everywhere; the Team Lead only for the Employee and Social media, tried on all 14 departments. Nobody else, and the Team Lead not for themself, by function or by hand.
- Weights and what counts: Founder and Business Head only; the formula nobody. NaN, infinity, negative numbers, half paise, an unknown scope, a day in a finished period: refused.

### Functions of earlier tasks changed in place

I compared the text of each before and after. Only the listed lines changed, nothing was lost, and no later migration re-creates one of them. The reach can only get smaller, because `can_see_kpi` contains `can_see_kpi_scope`. The three policies on `threads` say the same as the functions. A remark's anchor must name a known KPI and never changes, so the rule cannot be walked around.

**S-1 (Low).** A Founder or Business Head can move the only target of a counting KPI a year ahead through the API (*pages:56-65*). The KPI then counts without a target, against "a KPI counts only with a target". The page says "No target set", so nobody is misled. The panel offers no such edit.

## QA

**M-1 (Medium, wrong number after a click). The finished period cannot be opened.** `[code]/[[...scorecard]]/page.tsx:87`, `_lib/model.ts:133`, `web/src/components/data/KpiTile.tsx:164`
- Steps: `/kpis`, "Last finished period". TAL-01 shows 75%, 14 to 20 Dec. Open the tile, click "What it was counted from, and how it changed". The page shows 50%, 21 to 27 Dec, "Still running", with this week's records, target and weight.
- The KPI page never asks for the finished period (`loadScorecard(scope, { code })`), and the link does not carry it. So from Tuesday on, the records, split, reason and target of the week somebody is judged by cannot be seen anywhere. For a month KPI that is the whole month.
- The dates on the page are right, but the link promises the other number.
- Fix: carry `?period=finished` in the tile's link, pass `finished` to `loadScorecard`, keep it in the "More records" links and the way back, and offer both periods on the page. The database function can do it already. Add a test.

**M-2 (Medium, wrong target). Tile and chart disagree about the running period's target.** *pages:315* against *pages:329*, `_components/KpiTrend.tsx:111-113, 192`
- Steps: TAL-01 has a running week. The Business Head saves target 80. Result of `kpi_scorecard`: `target` 80, the last entry of `past` null.
- The page then says "Target at least 80%, from 26 Dec" and "On/Below target so far". Below that the table says target "None", the chart "No target was set in these periods.". When 70 was stored the night before, the caption says "the target, **now** 70%". It lasts until 1:00 am.
- Fix: in `past`, use the target in force for the shown row when it is still running (the same expression as line 315). Add a test that both are equal.

**L-1 (Low). After a change of role the old results vanish.** *pages:243*. An Employee with EMP-01 75% last week becomes Talent. "Last finished period" lists TAL-01 to TAL-06 as "Not measured yet" and EMP-01 not at all; only a typed address finds it. The engine keeps those rows on purpose (P4-T01, L-2). Suggested: on the finished period also list what was measured for the person in it. Otherwise tell the user.

**L-2 (Low). "Against the period before" can be a much older one.** `_lib/model.ts:298`. It takes the row before, not the period before. With rows of 12 Oct and 14 Dec only, it says "Up from 25%". The line is drawn through the gap too. Say nothing, or give the date, when the periods do not touch.

**L-3 (Low). "4,5" is saved as 45.** `actions.ts:40` drops every comma. Refuse a comma that does not group thousands, as `parseRupees` does.

**L-4 (Low). The Targets tab reads a role's target from the scorecard's latest period.** `_components/targets-data.ts:182`. For a KPI per day (OPS-03) that period is always yesterday: after the role's target is set, the person's list says "No target yet." until the night. The same on a Monday for week KPIs. "Counts" and the weight there have the same lag.

**L-5 (Low). The picker names the wrong scorecard.** `_components/ScorecardPicker.tsx:44`. Somebody who left, or a closed department, opened by link is not among the choices, so the browser shows the first one, "Company", above their scorecard.

**L-6 (Low). "In paise" beside rupees.** The page prints the engine's note: "What the number is: Expected monthly value of open deals, in paise" (`20261226011000_10_kpi_management.sql:27`, shown at `page.tsx:224`) next to ₹5,50,000.

**L-7 (Low). The number in the chart can be cut off.** `_components/KpiTrend.tsx:165-167`. Its text ends at the dot. If only the first of several periods has a number, the dot is at the left edge and the text is outside the picture. The table has it.

**L-8 (Low). Ratios have four decimals, the page shows two.** `_lib/model.ts:194`. 0.996 against a target of 1 reads "1" and "Below target". No ratio KPI is built yet.

**L-9 (Low). A link without a page.** *pages:398*: `/agency/ads` does not exist yet. No KPI counts ad accounts yet, so it is for the KPIs of P4-T03 or the ads page, whichever comes last.

### The F19 browser test

**Line 408: the page is right, the test is wrong.** EMP-01 reads `tasks.assignee_id`, `due_at`, `closed_at`, `approved_at` and `effort`. By the spec and docs/06 these are filled by the Team Lead, Account Manager, Founder, Business Head and the system. The Employee fills none of them. The test should expect "Team Lead".

**Line 416 will probably fail next.** The tile was opened on `/kpis` with the same sentence "Some records were left out", and Next keeps that page hidden (`cacheComponents: true`), so `getByText` finds two. Add `.filter({ visible: true })`.

I read the remaining steps against pages, seeds and database and found no other mismatch: who may add the milestone and who not, the remark's link, "90" without baseline, no own scorecard in the Team Lead's list, HR and FND-04.

### Right as built

- **Values**: "4 of 6", percent, rupees with paise and Indian grouping, 0, nothing due, incomplete, failed, not measured, not shown. No built KPI can be negative.
- **Periods**: day, week, month and quarter agree with `kpi.period_of`. A snapshot's last night writes the final row with the right target.
- **Finished periods** keep target, weight and state: after target 80, weight 33.33 and "counts", last week still says no target, no weight, tracking only.
- **Lower is better**: "at most", "Above target", and the sentence on the page.
- **Weights**: 33.33 + 33.33 + 33.34 is accepted, three decimals and 90 refused, the second editor's old form refused, a counting KPI keeps its weight, one weight changed by hand refused.
- **Formula and "who fills it"** come from the spec and match docs/06.
- **Add a milestone**: tried on projects of Social media, Studio, Sales, Tech and AI with 14 roles. The form shows exactly where the database accepts it. The project's owner does not get it. A new one starts as planned; adding it as submitted or accepted is refused.
- **Forms** (reading and tests): refused saves keep what was typed, an open form keeps the version it was filled from, buttons are off while saving, "Start counting" says which way it goes.
- `requireMe()` first in every page, loader and action; tables scroll in a `relative` frame; every state in words, not only colour; older links open.
- **Pins** changed: `threads/01`, `rls/03`, `rls/90` follow the change; `rls/20` checks the same people with rows the new rules allow. None is weaker.

### Speed

100 people, two years, 101,466 measurements: list of scorecards 44 ms (Founder) and 140 ms (Team Lead), the company's 26 KPIs 90 ms, a person's scorecard 38 ms, one KPI 18 ms, a page of records 6 ms.

### Tests run

- pgTAP, all of `kpis`, `threads`, `delivery`, `notifications`, `search`, `schema`, plus `rls/01, 02, 03, 20, 90` and the milestone and audit triggers: `kdb summary: files=40 tests=4235 failed_files=0`.
- Vitest, `kpis`, `projects`, `components/home`, `components/threads`: 28 files, 231 tests passed.
- `clientconst.py` 0, `linkscan.py` 0, `clientserver.py` 0.
- Four mutants, all caught: the finished period shows today's target (`05_pages` #12); records without `can_see_kpi` (#54, #55, #58); the finished weight is today's (#53); a notification asked without the KPI (`13_kpi_remarks` #15). Restored, both files green again. None catches M-1 or M-2.

## Not checked

- The pages in a browser. The 375 px layout, axe and the look of the chart rest on the browser test, which has not passed yet.
- `kdb.sh all`, `pnpm build`, lint and typecheck, the real Supabase stack.
- `imports/brand_uploads` #43, which the builder reported as failing: not run.
- Two sessions saving weights in the same instant: judged from the lock and the triggers, not run.
- M-1, L-5 and L-7 are from the code (the page's own test expects the call without the period); M-2, L-1, L-2 and L-4 from real function results.
- Notifications HR already had about a money remark before this migration stay in their list.

FAIL

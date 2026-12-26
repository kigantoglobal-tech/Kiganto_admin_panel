# P4-T02 build report, round 1

The 35 KPI functions of Sales, Sales Operations, Account Managers, HR and Talent. Database only. Worktree `wt/p4-t02`, branch `p4-t02`, base 231c5c7. Nothing committed.

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261226150000_10_kpi_commercial_people.sql` | 35 KPI functions, their helpers (`kpi.commercial_...`) and `kpi.registry_commercial_people()` |
| `supabase/tests/kpis/20_commercial_kpis.test.sql` | 159 tests: the 23 KPIs of SAL, SOP and AM |
| `supabase/tests/kpis/21_people_kpis.test.sql` | 78 tests: the 12 KPIs of HR and TAL |
| `supabase/tests/kpis/22_commercial_people_access.test.sql` | 20 tests: registry, 14 roles, records |

No shared file was touched: not the engine, the spec, the docs or `web/`. **Types need no regeneration**: schema `kpi` is not in the API.

## The KPIs

**Period:** week is Monday to Sunday, month the calendar month, quarter the calendar quarter ("cycle" in the spec). **Next month** means the records of the month are followed to the end of the month after; then the number is final.

**Who sees it:** "Up" is the Founder and the Business Head. HR reads every row except SAL-06. Every KPI also has a row for the whole company, read by Up and HR.

**Test:** the file it is in. Every KPI has a known value, a missing or empty input, and the later edits; 22 is access.

| KPI | What it counts | Period | Who sees it | Test |
|---|---|---|---|---|
| SAL-01 | Deals that became qualified in the week and still were at its end | week | Head of Sales, Up, HR | 20 |
| SAL-02 | Leads contacted within 4 working hours, of leads whose time was up | week | Head of Sales, Up, HR | 20 |
| SAL-03 | Deals with a C2 held, of deals whose first C1 was in the month | month, next month | Head of Sales, Up, HR | 20 |
| SAL-04 | Deals with a proposal sent, of deals whose first C2 was in the month | month, next month | Head of Sales, Up, HR | 20 |
| SAL-05 | Deals that reached payment, of deals whose first proposal went out in the month | month, next month | Head of Sales, Up, HR | 20 |
| SAL-06 | Contracts signed: monthly fee x months + one-time fee, in paise, before GST | month | Head of Sales, Up. **Not HR** | 20, 22 |
| SAL-07 | Open deals with owner, next action, value and follow-up date, at the end of the week | week | Head of Sales, Up, HR | 20 |
| SAL-08 | Own deals that changed stage, of own deals that were open in the week | week | the executive, Head of Sales, Up, HR | 20, 22 |
| SOP-01 | Leads with an owner within 2 working hours, of leads whose time was up | week | Sales Ops, Head of Sales, Up, HR | 20 |
| SOP-02 | Open deals with email or phone, source, owner, stage and next action | week | Sales Ops, Head of Sales, Up, HR | 20, 22 |
| SOP-03 | New leads marked as a duplicate | month, next month | Sales Ops, Head of Sales, Up, HR | 20 |
| SOP-04 | Follow-ups with an owner and a date, of follow-ups due | week | Sales Ops, Head of Sales, Up, HR | 20 |
| SOP-05 | Weekly summary of Sales Operations in time | week | Sales Ops, Head of Sales, Up, HR | 20 |
| AM-01 | Calls written up on the day of the call | week | the AM, Head of Sales, Up, HR | 20 |
| AM-02 | C1 calls with a complete form at the end of the week | week | the AM, Head of Sales, Up, HR | 20 |
| AM-03 | Own deals with a C2 planned or held, of those with a first C1 in the month | month, next month | the AM, Head of Sales, Up, HR | 20 |
| AM-04 | Proposal briefs sent within 2 working days of the first C2 | week | the AM, Head of Sales, Up, HR | 20 |
| AM-05 | Sent proposals with a logged follow-up and a next date still to come | week | the AM, Head of Sales, Up, HR | 20, 22 |
| AM-06 | Onboarding items done, or not applicable with a reason, of items open in the quarter | quarter | the AM, Head of Sales, Up, HR | 20 |
| AM-07 | First answers in time, of answers due; every round of a reopened issue | month | the AM, Head of Sales, Up, HR | 20 |
| AM-08 | Account reviews held by their date, of reviews due | month | the AM, Head of Sales, Up, HR | 20 |
| AM-09 | Monthly invoices sent by the 5th, of contracts to invoice | month | the AM, Head of Sales, Up, HR | 20 |
| AM-10 | SOWs signed by the third day after payment | month | the AM, Head of Sales, Up, HR | 20 |
| HR-01 | People with manager, department, designation and joining date, at the end of the month | month | HR, Up | 21, 22 |
| HR-02 | Joiner checklist items done by their due day | month | HR, Up | 21 |
| HR-03 | Leave requests decided in time | month | HR, Up | 21 |
| HR-04 | Performance reviews submitted by their due day | quarter | HR, Up | 21 |
| HR-05 | HR requests resolved in time | month | HR, Up | 21 |
| HR-06 | Policies acknowledged, of those assigned in the month | month, next month | HR, Up | 21 |
| TAL-01 | Open requisitions with role, skills, urgency, requester and approval | week | Talent, HR, Up | 21, 22 |
| TAL-02 | Median days from approval to the first shortlist | quarter | Talent, HR, Up | 21 |
| TAL-03 | Candidates accepted for an interview, of those submitted in the month | month, next month | Talent, HR, Up | 21 |
| TAL-04 | Interviews planned by the agreed date: **not measured yet** | week | Talent, HR, Up | 21 |
| TAL-05 | Offers accepted, of offers issued in the month | month, next month | Talent, HR, Up | 21 |
| TAL-06 | Candidates who joined, of accepted offers whose joining day came | month | Talent, HR, Up | 21 |

"Head of Sales" and "HR" in the AM, SOP and TAL rows follow from the seeded reporting line (`people.manager_id`). Someone with another manager is seen by that manager.

## KPIs with no number yet

They are built and tested on fixtures. On real data they say "incomplete", and the breakdown says why (`not_counted`).

| KPI | What is missing | What would fix it |
|---|---|---|
| HR-03 | No document says how fast leave must be decided, and no setting holds it | Set `leave_request_sla_working_hours` in settings; no code change |
| TAL-04 | The agreed date of an interview is not in the panel | P4-T07 adds `interviews.wanted_by`; then the function needs its real body, see below |
| AM-08 | Nothing fills `brands.next_review_on` (the spec says the system does, and signed-in people may not) | A small trigger: last account review + `review_cadence_months`. No task owns it |
| AM-04 | No form writes `proposals.brief_sent_at` | A "brief sent" button on the deal page. From the first one on, a brief that is not there counts as missed |
| SOP-05 | Only a Team Lead can write a weekly summary (docs/04), and Sales operations has none | Name a Team Lead for that department, or let its lead write one |

## Choices the user should know

1. **"Same cohort" follows a deal for one more month.** A C1 on 30 March with its C2 on 4 April counts for March. So SAL-03 to 05, SOP-03, AM-03, HR-06, TAL-03 and TAL-05 of March still grow during April and are final on 30 April. A deal won later than that is not counted as won for March.
2. **SOP-01, "not reassigned for wrong owner".** Nothing records why an owner changes. A lead given to someone else before the first contact is left out and makes the row incomplete; the breakdown shows how many. Counting them all as wrong, or recording a reason, is a decision.
3. **SAL-02: a lead that turned out to be spam is a miss** if nobody contacted it in time. The formula says "new leads". Leads marked as a duplicate in time are left out.
4. **AM-05:** a proposal sent less than 3 days ago has no follow-up to log yet, so it is not counted.
5. **SOP-04:** an open deal past the first stage without any follow-up date counts as not accurate. Otherwise "with a date" could never fail.
6. **SAL-06:** a performance-only contract has no fixed fee, so its month is incomplete. Cancelled contracts and our own brands do not count.
7. **HR-01:** the Digital Marketing Head and the Portal Admin have no department in the seed, so they count as incomplete. Only the Founder may have no manager.
8. **TAL-01:** the table has no owner; the person who asked for the requisition is taken as the owner. A requisition waiting for approval is open, one on hold is not.
9. **AM-01 and AM-02** count calls held by Account Managers, not by sales executives.
10. **HR-01:** the Founder reads the number but cannot open the people behind it, because person records open for HR only (docs/04).

At go-live, deals loaded by import are "new leads" of that day, so SAL-02 and SOP-01 of that week will look bad.

## Test again after a merge

| Merge | KPIs | Why |
|---|---|---|
| P2-T09 lead intake | SAL-01, SAL-02, SOP-01, SOP-03 | Who may be owner, duplicates, disqualified leads close as lost |
| P2-T05 onboarding | AM-06, AM-10 | Items belong to a deal (`opportunity_id`); a brand lost in onboarding becomes churned, and its items are then left out |
| P4-T06 people | HR-01 to HR-06 | It fills `hr_requests.due_at`, stamps the decision, tick and acknowledgement times |
| P4-T07 hiring | TAL-01 to TAL-06 | Stages move through functions. **TAL-04 must be written**: `kpi.due_records('interviews', 'wanted_by', ...)`, kept when the meeting is not cancelled and starts by that day, left out when `cancelled_at` is set |
| P2-T04 deliverables, P3-T09 client reports | none | No KPI of this task reads them |

**Tried already:** I put the migrations of P2-T05, P2-T09, P4-T06 and P4-T07, as they were in their worktrees today (partly not committed), on top of this branch. All seven applied, and my three files passed unchanged (159, 78 and 20). The fixtures are written directly into the tables, so what remains to test after the merge is the real flow through those tasks' pages and functions.

## How a finished period stays as it was

Deals, calls, proposals, contracts, brands, invoices, issues, people and candidates are read as they stood when the thing was due or when the period ended, through the audit log. None of the 35 is a snapshot, so a past period can be worked out again at any time.

- **The test:** 47 edits in `20` and 29 in `21` are made today (owner, Account Manager, department, stage, amount, due date, status, role, leaving), and after each one every row of all 23 or 12 KPIs must be the same. In each file one more goes through the panel's real audit triggers, and one changes a response time in the settings.
- **What does move a past period, as in P4-T01:** something that happened then and was recorded late, a last working day recorded late, a holiday added late, and a brand put right to internal.

## Commands run and real output

Private kdb `t402` only, removed at the end. `kdb.sh all` was not run (as instructed; GitHub runs it).

**`kpis/`, `alerts/`, `rls/` and `schema/`**, every file, on a fresh `up` of the final tree (after it, one comment in the migration was wrapped and the migration loaded again without error):

```
kdb kdb-t402 ready: 97 migrations from C:/Users/vasum/Downloads/Kigant0_admin_panel/Kiganto_OS_handover/Kiganto_OS_handover/wt/p4-t02
ok kpis/01_engine.test.sql plan=66 ok=66 not_ok=0 errors=0
ok kpis/02_management_kpis.test.sql plan=141 ok=141 not_ok=0 errors=0
ok kpis/03_access.test.sql plan=37 ok=37 not_ok=0 errors=0
ok kpis/04_later_changes.test.sql plan=69 ok=69 not_ok=0 errors=0
ok kpis/20_commercial_kpis.test.sql plan=159 ok=159 not_ok=0 errors=0
ok kpis/21_people_kpis.test.sql plan=78 ok=78 not_ok=0 errors=0
ok kpis/22_commercial_people_access.test.sql plan=20 ok=20 not_ok=0 errors=0
kdb summary: files=73 tests=10021 failed_files=0
```

**Running time of `compute_all`**, 61 KPIs, 30,000 tasks and a year of sales (6,000 deals, 12,000 calls, 6,000 proposals, 900 contracts, 10,800 invoices, 3,000 issues, 90,000 audit rows), on this busy PC:

```
 {"day": "2026-12-25", "kpis": 61, "rows": 290, "failures": [], "not_built": 56}
Time: 41753.226 ms (00:41.753)
```

The first version took more than 3 minutes, because it looked the history up one record at a time. It now reads it once per moment. My 35 KPIs take about 13 s for one period. The slowest single one is OPS-04 of P4-T01 (32 s in one run), which still looks up every open task by itself.

**Mutants** (4, one line each, on a copy outside the worktree; all caught by `20_commercial_kpis`):

| Change | Failing tests |
|---|---|
| Today's Account Manager instead of the one then | 3 |
| Only the latest time a proposal was sent | 3 |
| Our own brands count in revenue | 6 |
| Records as they are today instead of as they stood | 8 |

**Spec check**: `python spec/spec.py` leaves no diff.

`git status --short`:

```
?? orchestration/reports/P4-T02-build.md
?? supabase/migrations/20261226150000_10_kpi_commercial_people.sql
?? supabase/tests/kpis/20_commercial_kpis.test.sql
?? supabase/tests/kpis/21_people_kpis.test.sql
?? supabase/tests/kpis/22_commercial_people_access.test.sql
```

Web checks were not run: no web file changed.

## Acceptance criteria

| Criterion | Evidence |
|---|---|
| Each KPI: known seed gives a known value | `20` and `21`, worked out by hand in the comments. HR-03 with the setting in place. TAL-04 has no value to know |
| Missing input gives `data_complete = false` | The same files, one section each |

## TODO(Q-xx) defaults used

- **Q-14**: our own brands are left out of every KPI except SOP-03, HR and TAL.
- **Q-09**: leave has no response time (HR-03).
- **Q-18**: every KPI is measured, active or not; nothing is scored.

## Outside the write paths

- A trigger for `brands.next_review_on` (AM-08) and a place to record the brief (AM-04). Neither has a task.
- The engine needed no change.

## Not done

- TAL-04, see above.
- Nothing ran on the real stack, in CI or on staging. BUILD_PLAN.md and LOG.md are not touched.

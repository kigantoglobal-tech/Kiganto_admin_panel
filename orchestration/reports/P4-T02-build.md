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
| TAL-04 | Interviews planned by the agreed date (round 2) | week | Talent, HR, Up | 21 |
| TAL-05 | Offers accepted, of offers issued in the month | month, next month | Talent, HR, Up | 21 |
| TAL-06 | Candidates who joined, of accepted offers whose joining day came | month, next month | Talent, HR, Up | 21 |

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

---

# Round 2 (2026-12-26)

After the combined review (FAIL: R-1 to R-4, L-1 to L-9), on head 9999bbf, with hiring, onboarding, lead intake and people merged in. The migration was changed in place and a second one was added. Where this section and round 1 differ, this section is right.

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261226150000_10_kpi_commercial_people.sql` | All review points, TAL-04, HR-03 |
| `supabase/migrations/20261226151000_06_triggers_client_reviews.sql` | New: fills `brands.next_review_on` (AM-08) |
| `supabase/tests/kpis/20`, `21` | 193 and 91 tests (were 159 and 78) |
| `supabase/tests/kpis/23_hiring_flow.test.sql` | New, 17 tests: TAL-01 to TAL-06 through hiring's own functions |
| `supabase/tests/triggers/client_reviews.test.sql` | New, 19 tests |
| `web/src/app/(app)/sales`: `Proposals.tsx`, `access.ts`, `schema.ts`, `data.ts`, `actions.ts` and two test files | The field "Brief sent to the Team Leads (IST)" |
| `spec/spec.py`, `supabase/seed/reference.sql` (generated) | Setting `leave_request_sla_working_hours`, 18 |
| `docs/02` | One line in F7 (when a review is due), one in F21 (leave) |

**Types must be regenerated: no.** No table, column or API function changed.

## The review, point by point

Every point has tests that fail on the round 1 code: I ran the new files against it (39 failures: 25 in `20`, 14 in `21`). For L-1 and L-9 a mutant shows it. A few numbers in the ranges are controls that pass on both.

| Point | What was done | Tests |
|---|---|---|
| **R-1** | `kpi.commercial_decided`: a record belongs to the first week or month in which its date lay **when that period closed**, at the end of the next one. That does not depend on the month asked for. Used by SAL-03, SAL-04, SAL-06, AM-03, HR-06, TAL-02, TAL-05. **AM-01, AM-02 and AM-04 had the same fault by week**, which the review did not list; fixed too | `20`: 160 to 171. `21`: 85 to 87 |
| **R-2** | AM-06 reads the deal of an item as it stood at the end of the quarter, and leaves it out when that deal was lost or in nurture | `20`: 172 to 175 |
| **R-3** | SAL-02 and AM-04 take the time that was on record at the end of the week; only when there was none, the first one entered after it. HR-02 and AM-10 the same | `20`: 176 to 181. `21`: 91 |
| **R-4** | Breakdown entry `{"by": "status", "key": "still_open", "num": 1}`, see below | `20`: 182 to 184. `21`: 88 |
| **L-1** | Response times are worked out in the office hours of that time | `20`: 185 |
| **L-2** | Every KPI that can miss input says why, in `not_counted`. A reason that counts nothing is not shown | `20`: 186. `21`: 89 |
| **L-3** | A lead disqualified within the limit was dealt with in time, for SOP-01 (2 hours) and SAL-02 (4 hours): the coordinator's decision until the user says otherwise | `20`: 187 |
| **L-4** | HR-04 leaves out reviews of someone who had left before they were due | `21`: 90 |
| **L-5** | An Account Manager gets a miss only if the deal was theirs before the thing was due (AM-03: before the month closed) | `20`: 188 |
| **L-6** | AM-05 judges the latest version the client got; a newer draft does not hide it. The alert `proposal_followup_due` still stops at a newer draft | `20`: 189 |
| **L-7** | Our own brands' calls are left out of AM-01 and AM-02, by the brand or by the deal | `20`: 190 |
| **L-8** | A call counts by the deal, kind and owner it had then, also after a repair of the database | `20`: 191, 192 |
| **L-9** | Test added; the code was right | `20`: 193 |

### Until when `still_open` is set

On rows that have a number or a 0 of 0. The run of the night after the last day takes it away.

| KPIs | Until the end of |
|---|---|
| SAL-03, SAL-04, SAL-05, SAL-06, SOP-03, AM-03, HR-06, TAL-03, TAL-05, TAL-06 | the month after the row's month |
| SOP-01 | the week after the row's week (a lead can still change hands before the first contact) |

The reasons in `not_counted`: `no_contact_time`, `no_call_time`, `no_sent_time`, `no_contract_value`, `no_team_lead`, `no_late_mark`, `form_not_checked`, `no_brief_recorded`, `no_due_time`, `no_answer_time`, `no_review_date`, `no_sent_day`, `no_signing_day`, `no_decision_time`, `no_completion_time`, `no_resolve_time`, `no_approval_day`, `no_agreed_date`, `no_offer_day`, `no_joining_day`. SOP-01 keeps its own: `assigned:in_time, late, reassigned, not_known`. The tile needs words for these.

## The four KPIs that had no number

| KPI | Now |
|---|---|
| **TAL-04** | From `interviews.wanted_by`: booked to begin by the end of the agreed day. An interview that was called off waits again for the same day and counts once. Left out: a dropped request, a candidate who was out by then, an interview booked without a wished day. A request without a day is missing input |
| **HR-03** | The setting, 18 working hours by default. Something that is not a number counts as 18, as for HR requests |
| **AM-08** | `brands.next_review_on` = the last account review held + `review_cadence_months` (3 when empty); before the first review, "client since" + the cadence. Brands that are here already are filled by the migration. No review and no "client since": still missing input |
| **AM-04** | One field on the proposal form, for the Account Manager only, in IST and not in the future; a new version starts with it empty |

SOP-05 still has no number: Sales operations has no Team Lead, and only a Team Lead writes a weekly summary.

## Worth knowing

- **SAL-06 of a month is final at the end of the next month.** Until then a corrected date or fee, or a cancelled contract, goes through. After that nothing moves: a contract put right too late stays where it was. So round 1's "at the fee it was entered with" is now "at the fee when the month closed".
- **A contract entered after its month closed is in no month**, for example old contracts loaded at go-live. That is right for a KPI of new revenue, but the user should know.
- **AM-08 counts a missed review once**, in the month it was due. A client without a review for a year is one miss, not four. The definition says so.
- **The brief can be recorded only while a proposal is not sent yet**, because a sent version is not edited in the panel.
- **A held review also touches the brand's row** (the new date), so its `updated_at` changes.

## Commands run and real output

Private kdb `t402`, removed at the end. `kdb.sh all` was not run (as instructed). `kpis/`, `rls/`, `schema/`, `seed/` and 13 files of `triggers/` (client reviews, sales, onboarding, hiring, people, lead intake, billing, brand edit, brands, client issues, audit, audit hardening, deliverables), on a fresh `up` of the final tree:

```
kdb kdb-t402 ready: 111 migrations from C:/Users/vasum/Downloads/Kigant0_admin_panel/Kiganto_OS_handover/Kiganto_OS_handover/wt/p4-t02
ok kpis/01_engine.test.sql plan=66 ok=66 not_ok=0 errors=0
ok kpis/02_management_kpis.test.sql plan=142 ok=142 not_ok=0 errors=0
ok kpis/03_access.test.sql plan=37 ok=37 not_ok=0 errors=0
ok kpis/04_later_changes.test.sql plan=71 ok=71 not_ok=0 errors=0
ok kpis/20_commercial_kpis.test.sql plan=193 ok=193 not_ok=0 errors=0
ok kpis/21_people_kpis.test.sql plan=91 ok=91 not_ok=0 errors=0
ok kpis/22_commercial_people_access.test.sql plan=20 ok=20 not_ok=0 errors=0
ok kpis/23_hiring_flow.test.sql plan=17 ok=17 not_ok=0 errors=0
FAIL rls/23_platform.test.sql plan=50 ok=47 not_ok=3 errors=0
ok triggers/client_reviews.test.sql plan=19 ok=19 not_ok=0 errors=0
FAIL triggers/sales.test.sql plan=163 ok=162 not_ok=1 errors=0
kdb summary: files=69 tests=10826 failed_files=2
```

The two files that failed, and what followed:

- `rls/23_platform` pins the number of settings: 25 is now 26. A real effect of the new setting. I changed the three pins.
- `triggers/sales` #113 failed once and **passed in the 6 runs after it**, with and without my new triggers (a deal that should be stopped at the SOW gate was stopped at the stage order instead). It looks like an intermittent test of P2-T02 and not an effect of this task, but I did not find the cause. CI may show it again.

```
ok rls/23_platform.test.sql plan=50 ok=50 not_ok=0 errors=0
ok triggers/sales.test.sql plan=163 ok=163 not_ok=0 errors=0
ok kpis/23_hiring_flow.test.sql plan=17 ok=17 not_ok=0 errors=0
ok triggers/client_reviews.test.sql plan=19 ok=19 not_ok=0 errors=0
kdb summary: files=4 tests=249 failed_files=0
```

**Running time of `compute_all`** (61 KPIs, same data as round 1: 30,000 tasks, a year of sales, 90,000 audit rows): **29.2 s** (41.8 s in round 1; the limit is 2 minutes).

**Mutants** (2, both caught by `20`, on a copy outside the worktree):

| Change | Failing test |
|---|---|
| Today's office hours instead of the ones then (L-1) | 185 |
| The reviewer's AM-09 one, which passed in round 1: an invoice sent by the 5th read at the end of the month (L-9) | 193 |

**Web**: typecheck, lint and `format:check` clean. Tests of `sales`, `client-values` and `client-server`:

```
 Test Files  13 passed (13)
      Tests  199 passed (199)
```

**Spec check**: `python spec/spec.py`, run again, no further diff:

```
ok: 119 tables, 1724 columns, 74 enums, 117 KPIs, 45 alert rules, 30 notification kinds, 41 import templates, 2696 schema tests
```

`git status --short`:

```
 M docs/02-system-design-flows.md
 M orchestration/reports/P4-T02-build.md
 M spec/spec.py
 M supabase/migrations/20261226150000_10_kpi_commercial_people.sql
 M supabase/seed/reference.sql
 M supabase/tests/kpis/20_commercial_kpis.test.sql
 M supabase/tests/kpis/21_people_kpis.test.sql
 M supabase/tests/rls/23_platform.test.sql
 M web/src/app/(app)/sales/[code]/_components/Proposals.tsx
 M web/src/app/(app)/sales/_lib/access.ts
 M web/src/app/(app)/sales/_lib/data.ts
 M web/src/app/(app)/sales/_lib/schema.ts
 M web/src/app/(app)/sales/actions.test.ts
 M web/src/app/(app)/sales/actions.ts
 M web/src/app/(app)/sales/page.test.tsx
?? supabase/migrations/20261226151000_06_triggers_client_reviews.sql
?? supabase/tests/kpis/23_hiring_flow.test.sql
?? supabase/tests/triggers/client_reviews.test.sql
```

## Shared files touched

`spec/spec.py`, `supabase/seed/reference.sql`, `docs/02`, `supabase/tests/rls/23_platform.test.sql` (the number of settings, 25 to 26) and the sales pages.

## Not done

- No browser test for the new field; the page was not opened in a browser, and no e2e spec was changed.
- A second deal of an active client was tested on rows written directly, not from the first page to the last.
- "Data incomplete" rows still do not list the records that miss something: the engine keeps only the records it counted. The reason is there (L-2), the record is not. That needs a change in `kpi.rollup` (P4-T01).
- Nothing ran on the real stack, in CI or on staging. BUILD_PLAN.md and LOG.md are not touched.

# P4-T02 review: security and QA together

Commit 967e6e3, on the merged head 34b60e7 (with P2-T04, P2-T05, P2-T09 and P4-T06). Private database `kdb-t402r`, removed. Nothing changed except this file.

**Verdict: FAIL**, on four Medium findings. Three give a wrong number; one shows an unfinished number as finished. Nothing High. Access is right for all 14 roles.

- **R-1 (money)**: SAL-06 counts one contract twice, or in no month, when its signing date is put right or it is cancelled and written again.
- **R-2**: AM-06 holds the open checklist items of a lost deal against the Account Manager for good, and nobody can close them.
- **R-3**: a late first contact can be typed again after the week is over, and SAL-02 of that week goes from 75 to 100 (AM-04 has the same fault).
- **R-4**: nothing on a "same cohort" row says that it is still open.

The definitions are otherwise followed well: I worked out 38 values over 33 KPIs by hand, and all agreed (SAL-05 only after I gave my won deal the audit row the panel writes). HR-01 agreed with a second query.

*mig* is `supabase/migrations/20261226150000_10_kpi_commercial_people.sql`.

## All 35 KPIs

My own seed: week 12 to 18 October 2026 with a holiday on Wednesday the 14th, October 2026 followed to 30 November, and July to September. "Hand" means my value, worked out before the run, was the same.

| KPI | Checked | Result |
|---|---|---|
| SAL-01 | hand: 2; real flow 7 to 8 | right. A deal qualified, disqualified and qualified again counts in both weeks |
| SAL-02 | hand: 3/4 = 75, over a holiday and to the minute | right, but **R-3**, L-1, L-3 |
| SAL-03 | hand: 1/3, C1 on 1 October 00:30 and 30 September 23:30, C2 on 30 November 23:00 | right, **R-4** |
| SAL-04 | hand: 2/4 | right, **R-4** |
| SAL-05 | hand: 1/4. Needs the audit row of the win: a deal loaded with a later `won_at` and no history counts as won | right, **R-4** |
| SAL-06 | hand: 9,15,683.50 rupees (45,000.50 x 11 + 12,345; 3,33,333 once; 25,000 x 3 from the dates); real flow 6,00,000 | sum right, **R-1**, L-2 |
| SAL-07 | hand: 7/12 | right |
| SAL-08 | hand: 3/13; 2/5 and 1/7 per person | right. The owner is the one at the end of the week, so a move before a handover counts for the new owner |
| SOP-01 | hand: 2/3, one reassigned and not counted | right, L-1, L-3 |
| SOP-02 | hand: 9/12 | right. "Leads" are read as all open deals |
| SOP-03 | hand: 1/6 | right, **R-4** |
| SOP-04 | hand: 3/4 | right |
| SOP-05 | code and builder's test; my run: no Team Lead, incomplete with the reason | right |
| AM-01 | hand: 1/3, one call without a time not counted | right, L-7 |
| AM-02 | hand: 0/1 | right, L-7 |
| AM-03 | hand: 2/3; 2/2 and 0/1 per person | right, **R-4** |
| AM-04 | hand: 1/2, two working days over the holiday | right, but **R-3**, L-5 |
| AM-05 | hand: 1/2 | right, L-6 |
| AM-06 | hand: 2/4; real flow 5 of 10 items of a new onboarding | **R-2** |
| AM-07 | hand: 1/3; real flow 1/1; reopening by the builder's test | right |
| AM-08 | hand: 1/2, and one brand without a date | right. No real number until something fills `next_review_on` |
| AM-09 | hand: 1/3 and 1/1 | right; same contracts as `invoices_to_send` |
| AM-10 | hand: 1/2; real flow | right |
| HR-01 | second query: 5/5 | right |
| HR-02 | hand: 1/2, one leaver left out | right |
| HR-03 | hand: none without the setting, 1/2 with it | right |
| HR-04 | hand: 1/2, one without a time | right, L-4 |
| HR-05 | hand: 1/2; real flow 1/1 | right |
| HR-06 | hand: 1/2; real flow 1/1 | right, **R-4** |
| TAL-01 | hand: 2/4 | right |
| TAL-02 | hand: median 8.5 of 4, 7, 10 and 20 days | right |
| TAL-03 | hand: 3/4 | right, **R-4** |
| TAL-04 | no number, incomplete | as stated: the function is still to be written |
| TAL-05 | hand: 2/3 | right, **R-4** |
| TAL-06 | hand: 2/3 | right, **R-4**; the build report calls it "month", but it follows to the end of the next month too |

## Findings

### Medium

**R-1 (wrong number, money). SAL-06 books one contract twice, or not at all.** *mig:312-322*, `kpi.commercial_settled` *mig:112*. Each month looks at the signing date as it stood at that month's own end, so two months can both take the contract, or neither.

| Steps | October | November | Right |
|---|---|---|---|
| A contract of 5,07,350.50 rupees, signed 31 October. On 3 November the date is put right to 2 November | counted | **counted again** | once |
| A contract of 1,00,000 rupees, entered on 3 November with 1 November. On 4 November the date is put right to 31 October | **not counted** | **not counted** | October |
| The first contract is cancelled in November and written again with the same date (I ran it in December and worked October out by hand) | **counted twice**: 14,23,034.00 instead of 9,15,683.50 | | once |

- All rows say "complete". Every nightly run gives the same wrong values.
- Who: Head of Sales, Business Head or Finance. I ran the date change and the cancelling as the Head of Sales. No page offers either after signing; they go through the API or a repair of the data. That repair is the only way to correct a mistyped date, and it leaves the wrong sum.
- The same method is used for the first C1 and C2 (SAL-03, SAL-04, AM-03), the offer date (TAL-05), the day a policy was assigned (HR-06) and the first shortlist (TAL-02). A corrected date puts the record in both months: I saw it for SAL-03, TAL-05 and HR-06.
- Fix: decide the month of a record once. Take its date as it stood at one moment that does not depend on the month asked for, for example the end of the month after it was first entered. Exactly one month then has it, inside the time in which that month is still worked out again. A contract cancelled by that moment leaves the sum.

**R-2 (wrong number). AM-06 counts the checklist of a lost or parked deal.** *mig:548*. The builder leaves out only brands that are "churned". Since P2-T05 (merged now) a checklist belongs to a deal.
- Steps: a deal goes through SOW, approval and onboarding by the real functions; 5 of 10 items are closed. The brand is already an active client (I set that by hand; `private.onboarding_lost` and `start_onboarding` leave such a brand active). The deal is lost.
- Result: the Account Manager's AM-06 is 6/13 this quarter, then **0/7 next quarter, and 0/7 again in the one after**; 5 of the 7 belong to the lost deal. Closing the items is refused: "The deal is not in onboarding now, so its checklist is kept as it is."
- The same in nurture: 0/7 next quarter for a deal that is parked.
- The build report says these items are left out after the merge. That holds only for a brand that has no other business.
- Fix: read the deal of the item as it stood at the end of the quarter (`onboarding_items.opportunity_id`) and leave the item out when that deal was lost or in nurture then. Add a test with a second deal of an active client.

**R-3 (wrong number). A late first contact can be typed again after the week.** *mig:263-264*.
- Steps: the lead was due at 12:30 and contacted at 12:31. SAL-02 of the week is 3/4 = 75. After the week its sales executive opens the deal and types 12:00 as first contact. I ran this as the executive.
- Result: **4/4 = 100, complete**. Emptying the field instead gives **3/3 = 100**, incomplete: the miss is gone.
- This is not "recorded late": a time was already there when the week ended. The file's own rule (*mig:14*, "as it was entered") is not used here. The week is worked out again for seven more nights, so the change lands on the scorecard.
- **AM-04** does the same with `proposals.brief_sent_at` (*mig:510*): 1/2 to 2/2 after the Account Manager changed a brief of the 13th to the 12th. No page writes that field yet; the API takes it.
- Fix: when a time was recorded by the end of the period, that one counts. Take today's value only when it was still empty then. The missing-input test on *mig:260* needs the same value.

**R-4 (unfinished number shown as finished). Cohort rows do not say that they are open.** *mig:80* and SAL-03 to 05, SOP-03, AM-03, HR-06, TAL-03, 05, 06.
- True: they stay open to the end of the next month, and nothing changes after it. A run for 30 November worked October out; a run for 1 December touched 0 of the 65 October rows.
- Not stated on the row: November is open today and says `data_complete = true` with no mark. On the first days of a month the win rate of the month before is close to 0 and looks final. The words "by the end of the next month" are only in `kpi.registry()`, which nobody signed in can read.
- Fix: a fixed breakdown key while the following month is not over, for example `status:still_open`, as the engine does with `not_calculated`, and the wording on the tile. Or `data_complete = false` until then.

### Low

- **L-1. Office hours changed later move a finished week.** *mig:224, 739*. The response time is read as it was then, the office hours (`settings.working_hours`) are not. From 09:30-18:30 to 09:00-17:00 today: SAL-02 of October 3/4 to 4/4, SOP-01 2/3 to 3/3. P4-T01's helper has the same limit. It touches one week and is rare, but the report does not list it.
- **L-2. "Incomplete" without a reason.** Only SOP-01, SOP-05, AM-04, AM-08, HR-03 and TAL-04 say what is missing. SAL-06 with a performance contract says "data incomplete" with an empty breakdown, and the contract is not in the records either, so nobody can find it. The same for SAL-02, AM-01, HR-04 and the others. Add a `not_counted:` key to each.
- **L-3. Spam closed at once is a miss for Sales Operations.** A lead disqualified after 20 minutes with no owner is "late" in SOP-01, and a miss in SAL-02. The report says it for SAL-02 only. Sales Operations can avoid it only by giving spam an owner. A decision for the user.
- **L-4. HR-04 counts a review of someone who had left before it was due** (0/1). HR-02 and HR-06 leave such people out, and a review cannot be cancelled. The definition does not say.
- **L-5. An Account Manager named later gets the earlier miss.** AM-04: a deal given to m1 on 10 November puts a brief that was due on 12 October on m1's row (*mig:152-159*). Real only within the days a period is still worked out.
- **L-6. A new draft version hides an unanswered proposal** from AM-05 (0/1 to 0/0). The alert `proposal_followup_due` reads it the same way.
- **L-7. Our own brands' calls count in AM-01 and AM-02** (1/3 to 1/4), while *mig:20* and the build report say they are left out everywhere. Q-14 allows both; code and text must agree.
- **L-8. Calls, only by a repair of the database or without a time.** A held call moved to another deal or given another type changes SAL-03, SAL-04, AM-02, AM-03 and AM-04 (*mig:176* filters by today's deal and type); signed-in people cannot do that. A completed call without a time follows today's owner in AM-01: it is not counted, but the "incomplete" moves to the new owner.
- **L-9. Test gap.** One of my four mutants passed: AM-09 with an invoice sent on the 5th and voided later in the same month. The code is right (I tried it), the test is missing.

### Where the definition is unclear, and the reading taken

| KPI | Reading | Comment |
|---|---|---|
| SAL-03, 04, 05, AM-03 | followed to the end of the next month | reasonable; a deal won later never counts |
| SOP-01 | "wrong owner" cannot be known: reassigned leads are not counted and the row is incomplete | an executive who adds a lead that Sales Operations then gives to a colleague makes the week incomplete |
| SOP-04 | an open deal without any date is a miss | reasonable |
| AM-06 | every open item counts at the end of the quarter, also one due in the next | a deal that enters onboarding in the last week lowers the quarter |
| SAL-06 | a contract entered after the end of the next month is in no month; a fee put right on the first day after the month is not corrected | follows from the rule for finished periods. For money the user should know |
| TAL-01 | the owner is whoever asked | reasonable |

## Finished periods

72 edits, one at a time, with the real triggers and audit log, as the database owner (so nothing was refused that a role could do); then all rows of all 35 KPIs compared. The panel has no delete on any of these tables, and a delete is refused for every role.

- **Nothing changed (56 edits):** owner and Account Manager swapped or emptied, all deals lost, lost and reopened, won deals moved back, duplicates marked and unmarked, disqualified, fields emptied; calls cancelled, moved to today, emptied; proposals revised, unsent, new version; brands to another manager or churned; invoices void or re-dated; contracts cancelled, re-dated, re-priced, ended; issues reopened, cancelled, answered; SOW replaced; checklist, reviews, HR requests, policies, leave, requisitions and candidates undone or re-dated; roles changed, today's exits, someone hired again; department moved; response times changed.
- **Changed, and that is right or known:** a last working day or joining date recorded late, a holiday added or taken away, an earlier time recorded late in HR-02 and HR-05 (signed-in people cannot type these), a brand put right to internal, the leave response time set for the first time.
- **Changed, and that is wrong:** R-3 (three edits, AM-04 included), L-1, L-8. R-1 does not show as a change, because each month alone stays the same.

## Real flows

As the roles themselves, through the tables and functions the pages use: five leads added, routed, one marked as a duplicate, one disqualified; first contact, C1 and C2 with their forms, growth plan, proposal, follow-up, payment, SOW, approval, signing, onboarding, contract, client issue, leave, HR request, policy. All 35 were read before and after: 18 moved, each by what was done (SOP-03 0/8 to 1/13, AM-10 0/2 to 1/3, SAL-06 0 to 6,00,000 rupees). Hiring is not merged, so TAL was tried on rows written directly.

## Access

325 rows of the 35 KPIs, read as each role:

| Role | Rows | What | SAL-06 | Records |
|---|---|---|---|---|
| Founder, Business Head | 325 | all | yes | 579 |
| HR | 319 | all but SAL-06 | **0**, and 0 records when asked by id | 106 |
| Head of Sales | 173 | SAL, SOP, AM of their people | yes | 286 |
| Sales Operations | 19 | own SOP | no | 63 |
| Account Manager | 33 | own AM | no | 36 |
| Sales executive | 4 | own SAL-08 | no | 22 |
| Talent | 19 | own TAL | no | 31 |
| the other six | 0 | none | no | 0 |

- Every record handed out by `kpi_measurement_records` can be opened by that role in its own table: 0 exceptions.
- Refused for all 14 (42501): `source_record_ids`, insert, update, delete, `kpi.compute_all()`, a KPI function, the registry, the run log. No one else can execute anything in `kpi`, and nothing there is security definer.
- Breakdowns hold fixed keys and counts only.

## Time

Seed as the builder's (30,000 tasks, 6,000 deals, 12,000 calls, 6,000 proposals, 900 contracts, 10,800 invoices, 3,000 issues, 95,000 audit rows, 191 MB), on a busy PC: `compute_all` **54.6 s**, no failures (limit 10 minutes). The 35 KPIs take 24 s for two periods. Slowest: OPS-04 of P4-T01 (86 s when timed alone), then AM-03 3.9 s, AM-05 3.0 s, AM-04 2.7 s, SAL-06 1.8 s, AM-09 1.6 s.

## Test files and mutants

On a fresh database of the merged head: `kpis/01`, `02`, `03`, `04`, `20`, `21`, `22`, `rls/01`, `02`, `03`, `schema/00`: `kdb summary: files=11 tests=3282 failed_files=0`.

Mutants (4, on the private database, put back after each):

| Change | Caught by |
|---|---|
| SOP-01: a new owner after the first contact also counts as reassigned | `20`, 1 test |
| SAL-06: a contract cancelled later leaves the month | `20`, 1 test |
| AM-09: an invoice sent by the 5th is read as it stood at the end of the month, not on the 5th | **not caught**, L-9 |
| TAL-06: joined as of today, not at the end of the next month | `21`, 2 tests |

## Not checked

- `kdb.sh all`, CI, the real Supabase stack, pages in a browser.
- P4-T07 (hiring) on top of this branch.
- A second deal of an active client from the first page to the last (R-2): the brand was set to active by hand.
- What the import writes into deals and contracts at go-live.
- Reading KPIs while standing in for somebody.

FAIL

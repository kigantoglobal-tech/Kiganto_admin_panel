# P4-T03 review: security and QA together

Task commit 43202da, tested as merged in 87dfd66. Private database `kdb-t403r`, removed. Nothing changed except this file.

**Verdict: FAIL**, on one Medium finding that gives wrong numbers. The formulas are right, access is right for all 14 roles, and there is no High.

- **R-1**: when somebody corrects the day of a post, delivery, release, incident or evaluation later, the record is counted in two months or in none. An employee can make a wrong post disappear from SOC-06 that way. It is the same fault as R-1 of the P4-T02 review.

*mig* is `supabase/migrations/20261226140000_10_kpi_delivery.sql`.

## Findings

### Medium

**R-1 (wrong number). One record in two periods, or in none.** `kpi.delivery_dated`, *mig:122*. Each period reads the record's own date as it stood at the end of that period's window. Two periods read it at two moments, so both can take it, or neither.

| Steps (all done on 26 December) | Period before | Period after | Right |
|---|---|---|---|
| The **employee** who owns a post with a mistake moves its publishing time from 7 December to 30 November | SOC-06 November 2/3, unchanged | December **3/4 to 3/3** | the mistake counts once; now **no month has it** |
| The Tech Team Lead corrects a rolled-back release from November to 1 December | TEC-05 November 3/4, unchanged | December 0/0 to **1/1** | once, not twice |
| The same Team Lead moves an incident from December to 30 November | TEC-04 November 4, unchanged | December 1 to **0** | once, not in none |
| The Studio Team Lead corrects the delivery day of an item with rework from November to 1 December | STU-05 November 1/4, unchanged | December 0/0 to **1/1** | once |
| A client issue logged with 30 November is put right on 1 December (audit row set by hand) | TL-07 November **counts it** | December **counts it too** | once |

- The first four I ran as the signed-in person named, with their own rights. The day of a release, incident or evaluation is a field on the Tech pages (`web/src/app/(app)/tech/_lib/model.ts:258`).
- **Also seen with direct writes:** STU-03, STU-06, INF-06, AI-03, TEC-03. AI-05 uses the same function.
- **When:** a correction after the window: from day 8 after the month, from day 31 for INF-06, at once for TL-07 (no window). A correction inside the window is counted once, in the right month.
- Nothing on the row shows it, and it stays.
- **Not affected:** everything on `kpi.due_records`, review and closing times (set by the database), and INF-01, INF-04, INF-05 (first status change in the audit log).
- **Fix:** decide the period of a record once, from a moment that does not depend on the period asked for. For example: the first date that was still in force when the window of its own period closed, as `kpi.due_that_counts` does for due dates. If the new date lies in a period that is already closed, the old date stays. Add a test that adds up two neighbouring periods after a correction, forwards and backwards.

### Low

- **L-1. A changed review time moves last week's TL-06.** *mig:466-471, 525*. `settings.review_sla_working_days` from 1 to 3 today: finished week 3/5 to **3/3**. It is read as it is now. The office hours are read in the same way. It can touch one finished week, and BH-04 and the P4-T02 KPIs have the same limit, so I rate it Low. The setting is in the audit log, so it can be read as it was. Fix it in the same round or list it as a limit.
- **L-2. The pacing limits move finished weeks of ADS-02.** *mig:834*. Changing the alert rule's 80 and 110% changes "too slow, on pace, too fast" of the weeks still worked out again, up to 32 days back. The value itself stays.
- **L-3. ADS-02 loses a budget when accounts change later.** *mig:788-791*. An account without its own budget gets it from the brand's plan, and the brand and the sister accounts are read as they are today.
  - Google account moved to another brand: finished week 0.9455 and complete becomes 1.0 and incomplete ("no_budget").
  - The same when a sister account that was archived in that week is brought back later (tried with P3-T04's column `archived_at`). This starts to matter when P3-T04 is merged.
  - Fix: take `brand_id` and `archived_at` with `kpi.was` at the end of the period.
- **L-4. The windows are not stated where somebody reads the number.** The 7, 30 and 32 days are in SQL comments and the build report only. Neither the row nor the "measures" text says that a number can still change. On 2 December SOC-06 says "complete" for November. Add it to the measures texts, and let P4-T04 show it.
- **L-5. AI-03 adds the values of several projects.** *mig:1249-1258*. Accuracy 0.5 against 0.9 on one project and 95 against 90 on another gives **1.0506, complete**: the project that missed its target disappears in the number. "Reached target 1/2" beside it is right. No field says whether a value is a fraction or a percentage. Better: no single number when there are several projects.
- **L-6. SEO-03 says 0 and "complete" when no site of a live brand exists.** *mig:998*. It should have no value. With sites but no figures it is right: empty, incomplete, "no_numbers".
- **L-7. Contracts are read as they are today in SOC-05 and SEO-06.** *mig:384-405*. A contract line ended today with an end day in August takes a November "all" report out: 2/3 to 1/2. Often that is right, but the report does not list it.
- **L-8. INF-05 names the creator's platform as it is today.** *mig:1111*. Correcting a creator's platform moves an old post in the breakdown.
- **L-9. Test gap.** Changing "reviewed exactly on time" to "late" in TL-06 passed all 300 tests. The code is right (I checked both sides of the microsecond).
- **L-10. The parts of TEC-01 need not add up** (read, not run). *mig:294*. A task accepted without a time is left out of the total but still counted under "due".
- **L-11, engine (P4-T01), not this task.** A task due on 30 December whose due day is moved to 9 December on the 26th leaves the later week, and the week of 9 December is closed by then. The missed task counts nowhere. A Team Lead can do it, the assignee cannot. Same family as R-1.

## Definitions that are unclear, and the reading taken

| KPI | Reading | My view |
|---|---|---|
| **SOC-01** | Published on the planned day exactly. A day early is a miss | Follows the words "on the planned date". Keep |
| **SOC-02** | Approved one full day (24 hours) before. A post planned and published on the same day is a miss | Follows the words, but it punishes quick posts on a trend: such a post can never pass. **Ask the user** whether a post added after its own deadline should be left out |
| SOC-05, SEO-06 | The month in which the report is due, not the month it is about | Good; say it on the page |
| SOC-06 | A post nobody checked counts as correct, because the column starts as "yes" (spec) | 100% can mean "not checked". The user should know |
| TL-06 | A submission that still waits after its time is a miss | Good |
| EMP-05 | Handoffs count for who asked; the notes must be ticked | Not ticked and not looked at yet are the same thing here |
| ADS-02 | One number over Meta and Google | Right: both are rupees against rupees. One slow and one fast account can cancel out, so the page must show the breakdown |
| ADS-02 | The month of the last day of the week | When a month ends on a weekday, no weekly row holds its last days |
| ADS-06 | A running priority campaign without a check makes the row incomplete | Good; stricter than "checked" |
| AI-01, TEC-01 | Accepted by the end of the period, not by the due day | Good, TL-01 has "on time" |
| INF-06, SEO-05 | All content received; all tasks of the department | No column says otherwise |

## The 56 KPIs

"Hand" means that I worked out the value of my own seed before running it (62 rows, periods 7 to 13 December, November and July to September 2026). **All 62 agreed**, with number, denominator, value and complete or not. The breakdowns of ADS-02 to 05, SOC-04, SEO-02, INF-05, AI-03, AI-04, TEC-01, TEC-04 and TL-07 agreed too, and the records behind each KPI are exactly those counted.

Every KPI is right for data that is not corrected later. The last column says what later edits do.

| KPI | Checked | Seed value | After later edits |
|---|---|---|---|
| TL-01 | hand | 2/3, incomplete (accepted without a time); AI 0/3; Tech 1/1 | stable |
| TL-02 | hand | 8/17; SEO 4/6 (effort points) | stable; L-11 |
| TL-03 | hand | 3/5 | stable |
| TL-04 | hand | 7/11 (holiday, leave, joiner, working days) | stable; a late holiday counts, as in P4-T01 |
| TL-05 | hand | 2/4 | stable |
| TL-06 | hand | 3/5 | L-1 |
| TL-07 | hand | 4: open 1 and 1, closed 1 and 1 | **R-1** |
| EMP-01 | hand | 5/13 and 3/4 | stable; L-11 |
| EMP-02 | hand | 3/5 | stable |
| EMP-03 | hand | 3/4; 11 points in 3 reviews | stable |
| EMP-04 | hand | 2/4, 4/4, 1/3 | stable |
| EMP-05 | hand | 2/4 | stable |
| EMP-06 | hand | 2/5 | stable |
| SOC-01 | hand | 3/5, incomplete | stable |
| SOC-02 | hand | 5/8 | stable |
| SOC-03 | hand | 2/3 | stable |
| SOC-04 | hand | split: Instagram reach 7,500/9,000, engagement 960/600, saves, shares, clicks; LinkedIn reach 1,500/1,500 | stable |
| SOC-05 | hand | 2/3 | L-7 |
| SOC-06 | hand | 2/3, incomplete | **R-1** |
| ADS-01 | hand | 1/3, incomplete | stable |
| ADS-02 | hand | 67,600/71,500 rupees = 0.9455; slow 2, on pace 2, fast 1 | L-2, L-3 |
| ADS-03 | hand | split: Meta 250.00, Google 133.33 rupees | stable |
| ADS-04 | hand | split: Meta purchase 1,000, Google traffic result 20 rupees | stable |
| ADS-05 | hand | 2.5, incomplete (one account without revenue) | stable |
| ADS-06 | hand | 1/2, incomplete | stable; a check filed late for that week counts |
| ADS-07 | hand | 3/4 = 0.75 | stable |
| SEO-01 | hand | 1/4 | stable |
| SEO-02 | hand | split: clicks 3,600/3,000 on last year, sessions 1,800/1,500 on 3 months | not edited later |
| SEO-03 | hand | 45 | not edited later; L-6 |
| SEO-04 | hand | 1/3, incomplete | stable |
| SEO-05 | hand | 1/3 | stable |
| SEO-06 | hand | 2/3 | L-7 |
| INF-01 | hand | 2/4 | stable |
| INF-02 | hand | 2/3 | stable |
| INF-03 | hand | 1/2, incomplete | stable |
| INF-04 | hand | 1/2, incomplete | stable |
| INF-05 | hand | split, incomplete | L-8 |
| INF-06 | hand | 2/3 | **R-1** |
| STU-01 | hand | 1/3 | stable |
| STU-02 | hand | 1/3 | stable |
| STU-03 | hand | median 5.5 days of 4 | **R-1** |
| STU-04 | hand | 1/2 | stable |
| STU-05 | hand | 1/4 | **R-1** |
| STU-06 | hand | 2/4, incomplete | **R-1** |
| AI-01 | hand | 1/3 | stable |
| AI-02 | hand | 2/3 | stable |
| AI-03 | hand | split: accuracy 1.62/1.7, 1 of 2 reached; incomplete | **R-1**, L-5 |
| AI-04 | hand | 3 (one in each age group; critical 1, high 2) | stable |
| AI-05 | hand | 2/4 | **R-1** (same function, not run) |
| AI-06 | hand | 1/2 | stable |
| TEC-01 | hand | 3/5 | stable; L-10 |
| TEC-02 | hand | 1/3 | stable |
| TEC-03 | hand | 2/4 | **R-1** |
| TEC-04 | hand | 4; median critical 90, high 30 minutes; 1 still down | **R-1** |
| TEC-05 | hand | 3/4 | **R-1** |
| TEC-06 | hand | 2/3 | stable |

**Unlike numbers** are never combined, except projects in AI-03 (L-5). A split KPI has no value, so there is nothing to compare with a target.

**ADS-02 against the ads pages.** I put P3-T04's migration on top and compared six days with `private.ads_state`, with nine accounts, some of them incomplete (own budget, plan, dollars, never read, archived). Spend, expected spend and the counts of slow, on pace and fast were **equal on five**. On 1 December the page shows the new month and the KPI the finished one, as intended.

## Finished periods

95 edits, one at a time and undone, after which all 56 KPIs were worked out again. 93 were applied and 2 refused (the type of a remark; a budget plan without reasons).

- **80 changed nothing:** tasks reassigned, reopened, cancelled, moved to another department or date, effort changed; milestones taken back; projects moved or cancelled; review decisions changed; posts, shoots, remarks, reports and handoffs moved or cancelled; people moved, promoted, gone or with other working days; leads changed; brands paused; budgets and objectives changed; results, rights, rework, rollbacks and answers written after their window.
- **13 changed something:** L-1, L-2, L-3, L-7 (two edits), L-8, L-11; a late holiday (accepted in P4-T01); a tracking check filed late; a missing date filled in; a new incident filed with an old day (TEC-04); an update marked "in time" by hand as the database owner, which nobody can do in the panel. Closing a department (the 13th) writes no new row, and the old one stays.
- Five more edits as the signed-in Team Lead: a closed task cannot be reopened; moving, reassigning or cancelling a missed task, changing a review or the "published correctly" tick after the window changes nothing.

**Windows.** One minute before the end counts, midnight does not: 7 days for SOC-06, STU-05, STU-06, TEC-05, AI-05, ADS-07, INF-02, INF-04 and TL-04; 30 days for INF-06. A critical incident filed on 6 December for a November release counts in TEC-03 and TEC-05.

**The new job.** `kpi.delivery_late_ads()` worked out the week of 23 November (ended 26 days before) and left the week of 16 November alone (33 days). Changed conversions reached ADS-04. Two of it at once with `compute_all`: all finished, no failure, no double row. A second run changes nothing.

## Missing input

Incomplete rows have a reason in the breakdown for the ads, social and SEO-02/03 KPIs, INF-05 and AI-03. The others say only "incomplete" (for example an accepted milestone without a time); P4-T04 needs a sentence for each. Nothing recorded gives no number and never 0, except L-6.

## Access

Real rows and money KPIs, as each role:

| Role | Rows of the 56 | ADS-02 to ADS-05: rows, breakdowns, records |
|---|---|---|
| Founder, Business Head | all | all |
| HR | all others, ADS-01, 06 and 07 included | **0, 0, 0** |
| Digital Marketing Head | Agency departments and people below | the department's |
| Operations Head | Studio and Tech | none |
| Team Lead (Social media) | own department, self, own people | none |
| Team Lead (AI and Tech) | both departments and self | none |
| Employee | own EMP rows | none |
| Head of Sales, Sales executive, Sales Ops, Account Manager, Talent, Finance, Portal Admin | none | none |

- Records behind a number: only those the person may open. The only ones outside `can_see_record` are departments, which everyone may see.
- For all: reading the id list, changing or adding a measurement, running the job, scheduling it, reading `kpi.runs` and calling a KPI function are refused (42501). `anon`, `authenticated` and `service_role` may run no function in `kpi`. None of them runs with raised rights; all have a fixed search path.

## Time

`compute_all` with the builder's volume (30,027 tasks, 150,004 changes, 30,000 reviews, 120,450 ads rows, 6,014 posts, 60 more employees): **17.1 s**, 1,401 rows, no failure. The builder had 72.6 s with a busier PC. The target is 10 minutes. The current period of all 82 KPIs takes 8.2 s. Slowest: EMP-02 703 ms, EMP-03 600, TL-06 596, AI-02 588, TL-03 588, TEC-01 587, FND-05 529.

## Tests and mutants

`kpis/30`, `31`, `01`, `03` and `delivery/01_cron` on the merged tree: `kdb summary: files=5 tests=450 failed_files=0`.

| Mutant | Result |
|---|---|
| Owner's department as it is today | caught, 1 test |
| TL-06: exactly on time is late | **not caught** (L-9) |
| ADS-07 without its 7 days | caught, 1 test |
| An account counts before its first full read | caught, 1 test |

## Not checked

- CI, the real stack, staging, the scheduled job itself, live syncs. The coordinator reports CI green on 87dfd66; I did not look at it.
- Pages in a browser. The studio, creator and post pages were not opened to see which dates they offer; there I used the person's rights in the database.
- R-1 on INF-06 as a signed-in person: my test rows were not complete enough for the page's rules. With a direct write it is confirmed.
- SOC-04, SEO-02 and SEO-03 while the last days are missing, and with P3-T05 and P3-T06 merged.
- ADS-03 with qualified leads from a client CRM.
- This branch together with P4-T02.

FAIL

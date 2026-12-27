# P4-T01 re-check: security and QA, round 2

Head 8228948 (round 2 e9659e2, merge d9d8a8a, regenerated types). Private database `kdb-t401c`, removed. Nothing changed except this file.

**Verdict: FAIL**, on two Medium findings in the numbers, both small to fix. The findings of round 1 are fixed as described, access is right for all 14 roles, and nothing High was found.

- **R-1**: DMH-04 loses a missed report when its due time is moved afterwards. That is against the user's decision on due dates.
- **R-2**: OPS-03 and BH-04 still read three things as they are today, so a finished day or week changes after an ordinary edit.

*engine*, *management* and *acceptance* are `supabase/migrations/20261226010000_10_kpi_engine.sql`, `20261226011000_10_kpi_management.sql` and `20261226012000_06c_milestone_acceptance.sql`.

## Security

### Who reads a KPI

After a real run plus test rows for the money KPIs (170 rows), as each of the 14 roles:

| Role | Rows | Money KPIs, their targets, breakdown and records |
|---|---|---|
| Founder, Business Head | 170 | all |
| HR | 162 | none of FND-04, SAL-06, ADS-02 to ADS-05; keeps ADS-06, SAL-01, FND-03 |
| Digital Marketing Head | 44 | none |
| Operations Head | 23 | none |
| Team Lead | 4 | none |
| the other eight | 0 | none |

- `source_record_ids`, `kpi.runs` and updating a measurement are refused (42501) for all 14.
- `kpi_measurement_records` called for every measurement gives HR 0 records of the money KPIs.
- **Other ways to the number.** No view, realtime table, search function or alert reads the KPI tables. `person_scorecard` gives names only. Changes of targets in the audit log are read by the Founder only. The home tiles use the same query as `/kpis`. Nothing writes `performance_reviews.kpi_snapshot` yet; whoever does must leave the six codes out.
- **Breakdowns** hold fixed keys and counts, no ids or names. Every split I added up equals its number.

**S-1 (Low, known). HR reads the remarks on the FND-04 tile.** `supabase/migrations/20261223140200_10_alerts_round2.sql:573`. The database puts no number in a remark or its label, so HR sees one only if somebody types it. That is likely on this tile. It can wait for P4-T04, but should be closed there: the KPI code is in `threads.anchor` (`kpi:FND-04`), so the rule can ask `can_see_kpi`.

### Who accepts a milestone

Tried on an Agency project owned by an employee:

| Who | Result |
|---|---|
| Business Head, Digital Marketing Head, its Team Lead, the brand's Account Manager | accepted; time and person written by the database, whatever was sent |
| The owner, another member | refused, also for taking it back, cancelling an accepted one, or adding one already accepted |
| The other roles, the Team Lead of another department | no row changed |
| Typing `accepted_at` or `accepted_by`, moving it to another project, moving the due day once accepted | refused |

The back-fill takes the last move to accepted, keeps a person already filled in, leaves the rest empty, and a second run changes nothing.

**S-2 (Low, known). An owner can give the project away and then accept.** I ran it: the Team Lead is refused as owner, changes the owner, and accepts. The same holds for whoever handed it in. See "Joining with P4-T08".

**S-3 (Low). The back-fill treats a milestone that was added as accepted as accepted at that moment.** *acceptance:86* has no `a.action = 'update'`. An old milestone loaded later would look late, where "Time not recorded" is true.

## QA

### A finished period after later edits

My data: week 14 to 20 December 2026, November 2026 and 24 December, 73 rows; every number I checked by hand was right. The fixtures have no audit rows, so they also stand for records older than the audit log. I made about 60 edits one at a time, as the person who may make them (role changes, grants, settings and a few remark steps as the database owner), ran `compute_all` again and compared all 73 rows.

**Stays the same (right):** due dates of milestones, open handoffs, decisions and tasks moved; milestones, projects, tasks and escalations cancelled; an escalation re-opened; an acceptance taken back; acceptance, decision, handoff or resolution recorded today; owner, brand, unit or department of a project, and department or assignee of a task (except R-2); Team Leads named, swapped, promoted or gone; the Digital Marketing Head leaving and a successor; an Operations Head changing role; grants ended or added; a new unit head; issues re-assigned, re-dated or re-opened; blockers resolved or re-opened; a content owner moved; a department closed; a brand paused or given to another Account Manager; the settings for escalation hours and summary time.

**Changes, and that is right:**

| Edit | Effect |
|---|---|
| A lead's last day recorded late, before the week | FND-07, BH-02, OPS-05: 2/4 to 2/3 |
| A holiday added late on Saturday the 19th | BH-04: 1/3 to 1/2, the escalation is then due on Monday |
| A reviewer changes their own review of a post | FND-05: 4/5 to 3/5 |
| A client brand is put right to internal | DMH-04 and DMH-06 drop it |
| An issue's due time is emptied | DMH-06 becomes incomplete |

**Changes, and that is wrong:** R-1, R-2 and L-1.

### Findings

**R-1 (Medium, wrong number). DMH-04: moving the due time of a missed client report removes the miss.** *management:415-418*
- Steps: three reports due 5 November, one sent in time, one late, one never sent. The brand's Account Manager sets `due_at` of the third to 31 January through the API. DMH-04 for November goes from 1/3 (33.33) to **1/2 (50), complete**.
- `client_reports` is the one table with a due time that does not go through `kpi.due_records`. Nothing in the panel writes it yet, so no live number is wrong today.
- Fix: read it with `kpi.due_records('client_reports', 'due_at', ...)` like the others and compare `sent_at` with `over_at`. Add it to `04_later_changes`.

**R-2 (Medium, wrong number). OPS-03 and BH-04 still read today's values.** Each wrong value is written over the right one, still marked complete, and stays.

| Where | Steps | Before | After | Right |
|---|---|---|---|---|
| OPS-03, *management:556-563* | A task with an open blocker moves from Social media to Studio on the 26th | Operations Head, 24 December: 1 | **2** | 1 |
| the same | A project with an open blocker moves from Studio to Agency | 1 | **0** | 1 |
| BH-04, *management:359* | HR changes a person from six to five working days on the 26th. An escalation raised to them on Friday the 18th at 16:30 was due on Saturday | 1/3 | **1/2** | 1/3 |

- The company row of OPS-03 is right. BH-04 is rarer: it needs a changed working week and an escalation that crosses the changed day.
- Fix, OPS-03: take the task's department, the project's unit and department, and the raiser's department with `kpi.was(..., kpi.day_end(p_to), ...)`.
- Fix, BH-04: `work.add_working_hours` looks the person's days up itself, so it needs a variant that takes the days, given `kpi.was('people', id, 'working_days', t.created_at, ...)`.

**L-1 (Low). A department that moves to another unit takes its past along.** *management:83, 275; engine:273, 282*. Social media moved to Studio: DMH-03 1/2 to 0/1, DMH-05 1/2 to 0/0, FND-05 Agency 2/3 to 1/1, Operations Head OPS-02 1/2 to 2/3 and OPS-04 1 to 4. A reorganisation is rare. Fix it, or write it down as a known limit.

**L-2 (Low). An issue whose due time is emptied counts twice in DMH-06**: once as a miss, once as missing input (*management:453*). The row says incomplete, so nobody is misled.

**L-3 (Low). OPS-03 and OPS-04 look at the history only when `updated_at` is recent** (*management:544, 578*). Everything a signed-in person does sets it. A repair by hand as the owner does not: two task dates moved that way gave OPS-04 3 instead of 5. Drop the shortcut, or say so in "How to add a KPI".

**L-4 (Low). Test gap.** One of my three mutants passed `01_engine`, `02_management_kpis` and `04_later_changes`: an Operations Head's grant given after the week counted for the week (*engine:263*). The code is right, the test is missing. The other two were caught: the targets rule without the money part, and anyone taking an acceptance back.

### Correcting a wrong entry

| Case | Does it get through? |
|---|---|
| Filed late with a due day already past | counts as missed, 2/5 to 2/6 |
| The same, day put right | yes, back to 2/5 |
| Accepted by mistake and taken back before it was due | yes |
| Wrong due day typed weeks ago, noticed after that day | **no**, the miss stays |
| A duplicate cancelled after it was due | **no**, the miss stays |
| Accepted by mistake and taken back after it was due | **no**, it stays a success |
| The real acceptance day written by the owner | yes, 2/5 to 3/5 |

The three "no" follow from the decision, but there is no way in the panel to correct a real typing mistake. **The user should know this.**

How long a past period is worked out again: a week until the end of the following week, a month until the end of the following month, a day (OPS-03) one more night, snapshots never. After that only by hand with `kpi.compute(code, day)`.

Imports of records run as the signed-in person, so they leave normal audit rows. Event rows (`export`, `sign_in`) are not read as changes.

### Running

| Check | Result |
|---|---|
| Two `compute_all` and one transaction with three `compute` calls together | all three finish, no deadlock (L-7 of round 1 fixed) |
| Two failing KPIs | the others are unchanged; the failed rows keep the old number, are incomplete and marked "not_calculated"; on a first night the row is created with the mark; the next good run clears it |
| Nobody reads the error text | only in `kpi.runs`, closed to all |
| A person with empty working days | no failure, BH-04 0/1 and incomplete |
| 390,572 audit rows (577 MB), 6,000 tasks | `compute_all` 3.5 s, no failure |

The plan uses the existing index `(table_name, at, id)` and reads only changes since the start of the period, so time follows two weeks of edits and not the size of the log. Lookups per record use the new index.

### /kpis and the Accept button

- Rupees with Indian grouping, "data incomplete", "nothing due" and "could not be calculated" are right in code and tests. `kpis`, `projects`, `home` and `lib/auth`: 12 files, 165 tests passed.
- **L-5 (Low, for P4-T04).** The tile shows "Week" but no dates (`ScorecardTiles.tsx:105`). A running week, or an old value if the nightly job stopped, looks like a finished one. HR sees "data incomplete" on FND-04, where "not shown to you" is true. "Of" KPIs still show "4", not "4 of 6".
- **L-6 (Low).** The Accept action checks only that the milestone is not accepted or cancelled (`projects/actions.ts:27`). On an old page it accepts one that was sent back, or whose criteria changed, in the meantime. Send the status that was seen and add it to the filter.
- `requireMe` is called first, a refusal is explained, and "nothing was changed" is not reported as saved.

### Joining with P4-T08 (ba72d28)

I put its migration on top of this branch: it runs, the trigger order is as described, and my week gives the same 73 rows. To join:

1. **`private.accepts_milestones`**: keep P4-T08's text. It has the same rule and puts the Founder's later right in one place (`approves_own`). If P4-T08 reaches a database first, this branch must not run after it, or it puts the older text back.
2. **Barred people on every project.** P4-T08 fills and checks `accept_barred_ids` only on AI and Tech projects. After both, on an Agency project, whoever handed it in or owned it before could still accept (I ran both). In a new later migration, `work_milestones_accept` fills the list on "submitted" and refuses those in it, the Business Head excepted.
3. **The refusal text** here and in `projects/actions.ts` must then name them too.
4. **The button** works the right out again in `projects/_lib/data.ts:252`. Use `tech_project_rights(...).can_accept` and the milestone's barred list.
5. **Decide for the other projects**: may a planned milestone be accepted at once (yes here, no on AI and Tech), who may ask for changes, and may a member still set name and due day (yes here).
6. **Text conflicts**: docs/04 and docs/06, `alerts/01`, `07` and `qa_p1t13_probes`, `rls/02`, `03`, `27`, `30`, `31`, `34` to `37`, `42`, `schema/00`, `tasks/_shared/alert-badges.ts`, `threads/model.ts`. Most come from the P2 branches inside P4-T08. The two project page files merge cleanly.
7. **KPIs**, with the P2 branches: DMH-06 and AM-07 count earlier rounds, DMH-07 leaves out archived SOW lines.

FND-05 does not filter `reviews.kind`, although Studio is merged now. No effect today: a client's answer continues the item's round count after the internal review. Add `kind = 'internal'` when the file is open.

### "How to add a KPI"

Yes, two builders can follow it in parallel. I wrote a KPI for employees, leads and one department by the recipe and it worked without touching a shared file; no test pins a total that would break. Three additions:

- A code registered by both areas is not refused by the engine; only `01_engine` catches it.
- For a due **time**, pass `over_at + interval '1 microsecond'` to `kpi.kept`, as this task does. Otherwise "exactly on time" counts as late.
- Name R-2 as the example: unit, department and working days reached through a join are today's values too.

The migration ranges of P4-T03 and P3-T10 in AGENT_RULES are the same (20261226030000 to 039999). Give one of them another.

### Test files run

On a fresh database: `kpis/01` to `04`, `triggers/milestone_acceptance`, `triggers/audit`, `triggers/audit_hardening`, `rls/01`, `02`, `03`, `15`, `20`, `schema/00`: `kdb summary: files=13 tests=3218 failed_files=0`.

## Not checked

- `kdb.sh all`, CI, the real Supabase stack, the scheduled job on staging.
- The pages in a browser; the Accept button only in code and unit tests.
- P4-T08's own test files on top of this branch, and a real merge of the two.
- An escalation handed to somebody else: my edit was refused, so only the builder's test covers it.
- Reading KPIs or accepting while standing in for somebody.
- Later edits to contracts and SOW lines for DMH-07: past months of it are never worked out again.

FAIL

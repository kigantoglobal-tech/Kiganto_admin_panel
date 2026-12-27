# P5 round 2: independent review of the access changes (security and QA)

Head reviewed: `62ff08ec` (p5-ophead, p5-recurring, p5-digest, p5-notify, p5-updates, p5-answers, p5-cover joined). Private database `kdb-rva`, 166 migrations, all fictional data. No code changed. Probes ran as signed-in people (role `authenticated`, own claims), each in a transaction that was rolled back.

Seeded people named below: 02 Business Head, 03 Digital Marketing Head, 06 Sales Executive, 09 Team Lead, 10 Employee, 11 HR, 12 Talent.

## Findings

### M-1 (Medium): the opening day moves when somebody's role changes, so updates are owed for days before the opening

`work.panel_opened_on()` (20261227070000, line 90) is the earliest first sign-in of the people who are **Employees now**. It is worked out again on every read.

Repeat, before go-live: Sales Executive 06 signed in 40 days ago to load data, no Employee has signed in. HR changes 06 to Employee (HR may do this alone: `update people set role = 'employee'`).

| | Board of 30 days, as the Business Head | Rows of `alerts.rule_daily_update_missing` |
|---|---|---|
| Before | 360 not due | 0 |
| After | **312 missing**, 48 off | **72** |

The same after go-live (opened 5 days ago): missing goes from 55 to 286, opening day from 22 December to 17 November. The other way: when the only Employee who has signed in becomes a Team Lead, the opening day is null and **nobody owes an update** (330 of 330 not due). The KPIs, home page and weekly summaries ask the same function.

Should: decision 4, no day before the opening counts, and an opening that has happened stays. The build report names only the second direction. An Employee account that is linked but has no first sign-in also makes the opening day `-infinity`; I saw that in the volume data only.

Smallest fix: write the day down once. A trigger on `people.first_sign_in_at` stores it (a settings row or a one-row private table) at the first sign-in of somebody who is an Employee at that moment, if none is stored; `panel_opened_on()` reads it. No later role change touches it. A test for both directions.

### M-2 (Medium): HR can decide access requests while the Team Lead is at work, by making the place empty

Employee 10 asked for a client; Team Lead 09 is here. HR 11 reads 0 requests and is refused. Then, each alone and in one statement:

| What HR does | Then `decide_access_request(…, true)` as HR |
|---|---|
| sets 09 to "on leave", decides, sets 09 back to active | approved, 10 opens the client for 30 days |
| takes the department off 10 and names a head as manager | approved |
| 09 is away and chose a stand-in: HR ends that cover | refused before, approved after |

HR can also file and approve one day of leave for the Team Lead (both steps worked; today was a Sunday, so that leave started tomorrow and the decision was refused today).

In the first case nobody is told: 09's message about the request is closed as done, 02 gets nothing, only 10 hears the result. The audit log and `granted_by` keep it. HR itself sees no client (0 brands before and after), so somebody has to ask first.

Should: decision 2, HR decides when the Team Lead **is** away. Elsewhere the panel keeps this from HR on purpose: only the person away or the top hands over approvals (`guard_delegation_write`), only the top names a department's lead. The build report mentions the leave path (decision 6), not the other ways or the silence.

Smallest fix: when HR decides in place of a Team Lead, tell the Team Lead and every Business Head (who asked, approved or declined, by whom), and leave the Team Lead's own message open. To close it as well: `private.hr_covers_access_of` is false for the HR person who made the place empty today (status, department, manager or end of cover, from the audit log); the Business Head or another HR person then decides. If the user accepts that HR is trusted with this, the message alone is enough.

### L-1 (Low): a direct manager who is also the Team Lead's manager still decides

10 has 03 as manager and 09 as the lead of the department; 03 is also 09's manager. 09 is away: asked are 02, 03 and 11, and 03 approves. The user said that the Team Lead's own manager no longer does it. The builder decided this and wrote it in docs/04 §7. Fix: a question to the user, or leave out a direct manager who is above the absent lead.

### L-2 (Low): without a Business Head, HR's stand-in decides access to clients

02 has left, 09 is away, 11 chose Talent 12 to cover approvals: 12 approves 10's request for a client. `access.approver_of` falls back to the first HR person, and `private.leads_access_of` lets whoever covers for the approver decide. Fix: in `leads_access_of`, no cover when the approver is HR.

### L-3 (Low): reading access requests is 1.3 to 1.9 times slower a row

`select count(*) from access_requests`, 390 requests, new policy against the old one in the same transaction: Employee 1,380 against 710 ms, Team Lead 1,499 against 881, HR 1,284 against 752, Digital Marketing Head 1,111 against 645. With 1,950 requests of which all wait: HR 9.0 s, `access_requests_overview()` as HR 9.6 s (the hosted limit is 8 s). It was per row before too, and `93_volume` holds no access request, so `94` does not show it. Fix: ask once per person, not per request (a set like `private.reach_line_people()`), and add some hundred requests to `93_volume`.

### L-4 (Low): the morning digest can name a task the reader can no longer open

02 gives 12 a task, the message fails on every channel, 02 takes the task back. 12 sees 0 rows of it, and `delivery.held_back` still lists "Bharat T. gave you a task: KG-1057 · Confidential T" with a dead link. They could open it when it was written. Only messages about a remark are checked again (`thread_id`). Fix: in `delivery.held_back`, the same `threads.person_sees` check for rows with a `record_type` and no `thread_id`.

## Tried, and held

- **HR and the new right:** Team Lead here: HR reads nothing. HR's own request: refused. A colleague in HR: not read, not decided; their leave not approved, not cancelled while it waits, dates not changed. Somebody who chose HR as cover: refused. HR sees the client's name on the request only, never the client. The client of a request cannot be changed; a decided one is not reopened.
- **Two decisions:** one after the other by HR, the Business Head and a second HR person: the first counts, the others read "This request was already decided". True simultaneous sessions I did not run; I read the row lock, the guard and the builder's output for it.
- **Lines of an update:** the 13 others cannot add to or change 10's update. A client one does not work for, directly or through a task without a client: refused. A task one cannot read: refused. Moving a line to another update or client, putting a removed one back, 25 hours a day, NaN: refused. `created_at` does not move. Read by the person, 09, 03, 02 and 01 only. The Account Manager gets only the lines of their client; the title goes when the task moves to another client; another Account Manager's client: refused.
- **Operations Head:** no complaint or HR request, no opportunity, no audit log, no email domains. `rls/92` compares with a real grant for all 14 roles, reading and writing, and passes: nothing more than a grant gave. Management and Shared functions are not included.
- **Repeating tasks:** only 01 and 02 can name a client they do not deliver for; an unknown client gives the same answer. The job made 0 tasks for a client the lead does not have, and told the lead and 02 without naming it.
- **Messages:** `threads.notify` asks who may open the record. A decision can only go to the Founder or the Business Head.
- **Who owes:** a person cannot change their own joining date, working days or status (`guard_people_self`), nor can a Team Lead for their people (read in the code, not run).
- **Functions:** none is open to `anon`. New definer functions open to signed-in people: `operations_unit_ids`, `reads_access_request`, `was_asked_and_decided`, `decides_leave_of`, `leave_deciders`, `panel_opened_on`, `in_panel_on`; all in schemas the API does not show, and they give a yes or no, a date, unit ids, or names to who may see the person. Nothing in `access`, `alerts`, `delivery`, `tasks`, `threads` is open.
- **Joined:** each part's own tests pass on the joined state. `tasks.create_recurring`, the one long function written out whole, lost nothing: the only old lines missing are the four that were changed on purpose.
- **Web:** the pages ask the same functions; no access rule lives only in the browser.

## Tests and speed

`kdb.sh test rva` on the joined head: 32 files, 6,072 tests, 0 failed (11 files with 1,441 tests, 21 files with 4,631):
access/03, 06, 07; rls/01, 02, 03, 15, 33, 37, 38, 40, 44, 90, 91, 92; delivery/02, 08_digest_failed, 08_recurring_details; helpers/03; notifications/02, 03; triggers/daily_update_lines, daily_update_roles, work_updates, work_tasks, people, person_setup; alerts/04; kpis/06, 21; handover/01; schema/00. The full suite was not run (CI does that).

`supabase/perf/93_volume.sql` and `94_page_statements.sql`, all 14 roles: no statement over 1 second. Slowest: approvals tile 595 ms (Team Lead), my alerts 573 and department alerts 446 (Operations Head), inbox search 338, ad accounts 325. P5-speed-review had 216 and 247 ms for the first two on its run; the Operations Head builder measured 489 and 622 without the new units, so I read the difference as the load of this PC, not proven. On the same volume: `my_daily_update` 36 to 42 ms, board of 31 days 40 ms, due-soon job 73 ms.

FAIL

---

# Second look (28 December 2026)

Head `25f51a49`, worktree `wt/p5-look-a`, a new `kdb-rva` with 176 migrations. Same method as above; no code changed. Added people: 15 a second HR person, 16 the Team Lead of SEO. "Long ago" means that I set `private.place_acts.at` back 200 days; nothing reads that column.

## The first findings

| | Now |
|---|---|
| M-1 | **Fixed.** Sales Executive to Employee before go-live: still closed, 0 missing, 0 alerts. An Employee signs in: that day is stored. That Employee promoted, another person made Employee: the day stays. Only 01 and 02 can change the setting (tried as 16 people). A wrong date, a number, the year 9999, a renamed key and a delete are refused. HR and the person cannot write a first sign-in |
| M-2 | **The cases I reported are refused**, and the Business Head is told. Not closed: N-1 |
| L-1 | Stays, by decision |
| L-2 | **Fixed** (test access/08) |
| L-3 | **Fixed.** 1,976 requests, 660 of them waiting: the table 2 to 14 ms, the page 16 to 651 ms (before: 9 s). The new sets give the same rows as the function per row for all 16 people, with everybody here, with two leads away, and without a Business Head |
| L-4 | **Fixed** for tasks: listed while it can be opened, gone after it was taken back. A side effect: N-2 |

## New findings

### N-1 (Medium): `private.place_acts` keeps the wrong "before", so HR is held back for ever by routine work, and can still get round it

A row holds one value: what the field was before that person's **first** change in a row. It never ends, and the check asks "would somebody be there if the act had not happened", not "did the act empty the place".

**a. Held back for ever, without having caused anything.** Long ago HR 11 moved Employee 10 from SEO (lead 16, still here) to Social media (lead 9). Today 9 is on leave that 9 asked for and the Business Head approved. 11 is refused: "You made the change that leaves Jai T. without a Team Lead today". That is not true. The same after only a change of manager from 16 to 9. It lasts until somebody else sets the same field. With one HR person, HR can then never stand in for anybody they once moved between two teams, although the user's answer is "the Business Head or HR". The request still reaches the Business Head.

**b. The way round.** The first value stays when the same person changes the field again, however much later:

| Before | What 11 does while Team Lead 9 is at work | Result |
|---|---|---|
| 15 had set 9 on leave; 11 set 9 back to active when they returned | sets 9 on leave again | 11 **approves** |
| 10 was without a department; 11 put 10 into 9's team | takes the department off again and names a head | 11 **approves** |

Both are ordinary histories: HR ends a leave status, HR places a new person. In the second case the Business Head is told, but 9 is not: 10 is no longer in 9's team, so 9 can no longer read the request and `threads.notify` leaves them out. 9 keeps "Jai T. asked for access to a brand" open, about a request they cannot open.

Should: only an act that emptied the place counts, and it always counts.

Smallest fix: decide it when the act happens. After a change by somebody in HR, compare `access.places` for the people concerned with the value just before this change and with the new one. Where it went from "somebody" to "empty", keep (person, HR person); drop the row when the place is filled again. Two steps then count without keeping a first value, and an old move counts for nothing. Add the four histories above as tests. For the message: tell the lead as in `private.send_update_reminders`, without asking whether they can still read the record, and close what they were asked if they cannot.

### N-2 (Low): "Approve a new joiner" is no longer in the digest of the Business Head and the Founder

`delivery.open_records` asks `public.can_see_record`, which answers "HR only" for `joiner_setup`. The Business Head and the Founder do read the sheet (`joiner_setups`: 1 row each) and are the ones who approve it. A "setup_request" message to 02 that failed on every channel: not listed. Before 20261227166000 there was no such check. For the same reason the alert `joiner_setup_stale` would stand there with its rule name only (read, not run). The bell and Home still have it. Fix: in `open_records`, ask `public.can_see_joiner_setup_row` for this type. I compared the other record types of alerts by name: all are known to `can_see_record`.

## Tried, and held

- HR ends a cover, changes what it covers, files a cover for the Team Lead, writes a cover from the Employee to the stand-in, makes a new department and moves the Employee there: refused.
- Leave the Team Lead asked for and HR approved: HR decides, and 9 and 02 are told once each.
- Another HR person decides after the first one's act. That is as designed; the Business Head is told.
- `place_acts`: nobody signed in reads it. A system change writes it without a person and holds nobody back. A hand-over by HR writes one row per moved person: harmless while the old lead has left, but N-1 a applies if the old lead stays. The import function only updates its own bookkeeping (read, not run).
- `access.ask_waiting()`: nobody asked twice (1,664, then 0). It took 12 s for 660 waiting requests and 4 s when there was nothing to do; the job runs hourly, so this is fine.
- Joining, tests: 24 files, 4,407 tests, 0 failed (access/01, 02, 06, 07, 08; helpers/03; delivery/03, 08_digest_failed, 09; rls/01, 02, 03, 27, 40, 90, 91; triggers/people, person_setup, daily_update_roles; alerts/04; kpis/06; handover/01; imports/golive; schema/00). The full suite and `perf/93`, `94` were not run again.

FAIL

---

# Third look (28 December 2026)

Head `f22bdfbf`, worktree `wt/p5-look-e`, a new `kdb-rva` with 179 migrations. Only N-1 and N-2. No code changed.

**N-1 is fixed. N-2 is fixed. One new Low is left (L-5).**

## The four histories

| | Now |
|---|---|
| 11 once moved 10 from team 16 to team 9; today 9 is on leave of their own | 11 may decide, nothing is kept |
| The same with only the manager changed | 11 may decide, nothing is kept |
| 15 set 9 on leave, 11 set them back, 11 sets them on leave again | 11 refused, 15 may |
| 11 placed 10 into the team, later takes the department off and names a head | 11 refused, 15 may |

In the last one Team Lead 9 now reads "Hr Two in HR decided an access request you were asked about", without the person or the client, and what they were asked is closed.

## Trying to break it

- **HR alone, at random.** 30 people, 6 Team Leads, everybody led at the start. 840 acts by 11 in random order: status, last day, manager, department, lead of a department, covers written and ended, leave filed, approved and cancelled, dates in the past and the future. 271 of the states after an act left somebody without a lead. **11 was held back in every one.** No trigger failed.
- **Everybody at random.** 252 acts by 11, 15, the Business Head, the Team Leads and the system, with odd rows (leave and last days without end, covers without a list, no lead). After each: the list (`access.hr_people`) and the rule per person (`private.hr_covers_access_of`) gave the same people for 11 and 15; a Team Lead who is here was never passed over; nothing was kept for a day on which it was back; no trigger failed.
- **Steps and time.** Moving 10 to another team and back: held again. Moving 10 to a lead whose own leave starts tomorrow: held from tomorrow until that leave ends. A last day in two days: held from the day after. A cover ended before the leave is approved: held; free again when 9 writes a new one.
- **After the place is filled.** 11 sets 9 on leave and back, then 9 takes leave of their own: 11 may decide.
- **Leave the Team Lead "asks for".** HR moves its start to today: the added days count against HR. If 9 then changes the end day themself, the new dates count as asked by 9. 9 has seen the form with the new start then, so I leave that.
- **Other paths.** `change_person_place`, `set_person_exit` and `end_delegation` as 11 are kept like a direct change. `hand_over` as 11 moved the manager; nothing was kept, rightly, because the department's lead was still there. Imports I did not run.
- **The table:** nobody of 16 signed-in people reads it.
- **N-2:** a joiner sheet opens for 01, 02 and both in HR; the failed "Approve a new joiner" is in the digest of 02.

## Speed

300 people under one Team Lead with 20 leaves ahead, one statement each:

| Change | Time |
|---|---|
| HR moves all 300 away | 1,621 ms |
| The Business Head moves them back | 1,094 ms |
| HR sets the Team Lead on leave, and back | 160 and 112 ms |
| HR approves their leave | 121 ms |
| 300 names changed | 200 ms |
| Leave filed, a cover written, another lead for the department | 3 to 7 ms |

Far below the limit of 8 seconds. The question to the audit log uses an index on table and record.

## L-5 (Low): an act that changes nothing on the day it is made is not kept

Where two reasons overlap, the second is not noted. When the first one goes, HR's own act alone keeps the place empty, and HR decides.

| Steps | Result |
|---|---|
| 9 has approved leave of their own, today to day 5. 11 also sets the status to "on leave". 11 cancels the leave: 9 is back | 11 **approves** on those days; held only from day 6 |
| 11 sets 9 on leave, then adds a new Employee under 9 | 11 may decide for the new person, not for the others |
| 11 sets 9 on leave, then the Business Head moves 10 into that team | 11 may decide for 10 |
| 9 and 16 are on leave by status; 11 moves 10 from 9 to 16; 9 comes back | 11 may decide for 10 |

Why Low: for people already in a team, HR cannot start this alone: the Team Lead must have asked for leave, or somebody else must take a step. Only the case of the new person needs nobody but HR, and it reaches only people added while the lead is set on leave. And it is no longer silent: in the first case, which I ran to the end, 9 was told that the leave was cancelled, and 9 and the Business Head were told who approved the request.

Smallest fix, if wanted: when the only thing that keeps a Team Lead away is the status or a last day, ask the audit log who set it, and keep that HR person for everybody the Team Lead leads; ask the same when a person is added or moved in. It can wait.

## The two cases the builder calls stricter than needed

They do not matter: in both, HR did take the lead away, and the Business Head or another HR person decides. One everyday case is worth a sentence in the HR guide: a Team Lead phones in sick, and HR sets them on leave or files the leave for them. That HR person then does not decide for the team; with only one person in HR, the Business Head does ("The Business Head" is what the Employee reads). If the Team Lead files the leave themself, HR may decide.

## Tests

21 files, 4,331 tests, 0 failed: access/01, 02, 06, 07, 08; delivery/03, 08_digest_failed, 09; rls/01, 02, 40, 90, 91; triggers/people, person_setup, daily_update_roles; handover/01, 02; kpis/06; imports/golive; schema/00. The full suite and `perf/93`, `94` were not run.

PASS

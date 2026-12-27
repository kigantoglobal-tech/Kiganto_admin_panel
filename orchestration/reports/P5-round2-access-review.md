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

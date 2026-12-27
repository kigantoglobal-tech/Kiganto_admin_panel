# P5 cover build report (Q-19)

User decision, 27 December 2026: while a Team Lead is away and chose no stand-in, the Business Head or HR approves the team's leave and access requests. Branch p5-cover, from 921d9e98. Nothing committed.

## The rule now

"Away" is approved leave that covers today, "on leave" on the person's record, or no access any more. An Employee whose department has nobody who leads it is in the same place.

| | Access request | Leave |
|---|---|---|
| Team Lead here | as before | as before |
| Away, with a stand-in for approvals | as before: the stand-in decides | the Business Head or HR (a stand-in never could decide or read leave) |
| Away, no stand-in | the Business Head or HR; both are told; the first decision counts | the same |
| Direct manager who is no Team Lead (department without a Team Lead) | they still decide and are told too | the same |

- The Team Lead's manager is out in that time: not approve, not decline, not cancel what waits. They go on reading it and may end access already given, as before.
- HR gets no brand or project by it. HR reads the request while it waits (who, the name of the brand or project without a link, why), and later those HR decided themself, which they may also end. Nothing else.
- Somebody in HR who asks: their own line, never another HR person. Nobody decides their own, or for somebody who chose them as cover.
- Limits (30 days, at most 90, brand or project only) are the same guard for HR; tested.
- The person who asked reads "The Business Head or HR decides" on the no-access panel, on Access requests and on Leave.
- The alert `access_request_pending` has one owner, the Business Head; HR is told with them. Home ("Waiting for my decision") and the lists follow, because they ask the same functions.
- New hourly job `kiganto-ask-approvers` (`access.ask_waiting()`): asks whoever decides now about a request that was already waiting when the Team Lead went away, came back or left. Once per person and request.

## Files

- `supabase/migrations/20261227080000_44_lead_cover.sql`; `supabase/tests/access/07_lead_cover.test.sql` (75 tests).
- Changed pin: `triggers/people` #34 (manager has left: the Business Head and HR are asked, before it was HR alone) and the md5 pin in `rls/90_perf` #52.
- Web: People, Leave tab (who decides), Access requests (one empty text), Delegation (two sentences), the Home tile "Leave waiting for an answer", the alert rules page (owner text); unit tests; `e2e/f17-access.spec.ts` has a third test (HR decides, does not see the brand). Not run here.
- Docs 02 (F17, F21, jobs), 03, 03a (generated), 04 (§4, §7), five training pages, `spec/spec.py` (first to be told, text only), QUESTIONS Q-19.

Shared functions, patched in place unless said: `alerts.run` (two lines), `private.guard_leave_requests`, `private.can_read_record_content`, `access_requests_overview`, `access_target`, `decide_access_request`, `revoke_access_grant`, `access.after_request_insert`, `access.after_request_update`. Written anew: `access.approver_of`, `can_decide_access_request`, `private.ask_for_leave_decision`, and `leave_facts` (dropped and made again, because it has one more column, `decides`). Policies: `access_requests_select`, `leave_requests_update` (the check only).

## Before and after, every role

The same script ran on the database before and after the migration: 17 people (all 14 roles, a second HR person, a second Team Lead, an Employee without a Team Lead), requests of 7 of them, 4 situations; each read and each decision was really tried and undone. 1 Founder, 2 Business Head, 3 Digital Marketing Head (the Team Lead's manager), 4 Operations Head, 9 Team Lead, 11 and 15 HR. Every difference:

| Who asks | Situation | Decides before | Decides after |
|---|---|---|---|
| Employee of the Team Lead, access | away, nobody chosen | 1 2 3 9 | 1 2 9 11 15 (3 reads only) |
| the same | the Team Lead has left | 1 2 3 | 1 2 11 15 (3 reads only) |
| Employee of the Team Lead, leave | away, with or without a stand-in | 1 2 3 9 11 15 | 1 2 9 11 15 |
| the same | has left | 1 2 3 11 15 | 1 2 11 15 |
| Employee without a Team Lead, access | always | 1 2 4 | 1 2 4 11 15 |
| HR person 11, leave | always | 1 2 15 | 1 2 (15 reads only) |

No other line differs: Team Lead here, access with a stand-in, and requests of the Team Lead, sales executive, talent, Business Head. Row counts of every table and view in `public` for each of the 17 people while the Team Lead is away: only `access_requests` moved, for the two HR people (2 to 4, and 0 to 2).

## Gate output

Database: a fresh `kdb.sh up cov`, then all 190 files in 3 parts at the same time (kdb, not the real stack):

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0      (known gap, #10)
kdb summary: files=64 tests=5448 failed_files=1
FAIL alerts/qa_r3_recheck.test.sql plan=66 ok=0 not_ok=0 errors=118    ERROR:  deadlock detected
FAIL kpis/06_home.test.sql plan=59 ok=0 not_ok=0 errors=147            ERROR:  deadlock detected
kdb summary: files=63 tests=7160 failed_files=2
FAIL helpers/qa_p1t02_probes.test.sql plan=46 ok=35 not_ok=0 errors=24 ERROR:  deadlock detected
FAIL rls/90_perf.test.sql plan=59 ok=58 not_ok=1 errors=0
kdb summary: files=63 tests=5702 failed_files=2
```

The deadlocks come from the parts running side by side. Alone:

```
ok alerts/qa_r3_recheck.test.sql plan=66 ok=66 not_ok=0 errors=0
ok helpers/qa_p1t02_probes.test.sql plan=46 ok=46 not_ok=0 errors=0
ok kpis/06_home.test.sql plan=59 ok=59 not_ok=0 errors=0
```

`rls/90_perf` #52 was a real one: it pins the text of `private.can_read_record_content`. No set-form copy has access requests, so only the pin changed; then:

```
ok rls/90_perf.test.sql plan=59 ok=59 not_ok=0 errors=0
ok access/07_lead_cover.test.sql plan=75 ok=75 not_ok=0 errors=0
```

Web: typecheck, lint and format:check exit 0. `pnpm test`: 3642 passed, 2 failed, both "Test timed out in 5000ms" while the databases were running (`client-server`, `client-values`); alone `Tests 4 passed (4)`. `node --test scripts/`: 102 passed, 1 skipped, 0 failed. `python spec/spec.py` leaves no further diff. The browser test was written and linted, not run.

## Mutants

Each is one line changed inside the transaction of the new test file (75 tests):

```
HR decides access also while the Team Lead is here:   ok 65, not ok 10
whoever is above the Team Lead still decides access:  ok 57, not ok 18
HR decides leave of HR:                               ok 72, not ok 3
a stand-in counts for nothing:                        ok 72, not ok 3
```

## Two at once

Two real sessions; the second starts while the first holds the row.

```
--- access: the Business Head declines and holds the row 6 s; HR approves meanwhile
BH: declined
ERROR:  This request was already decided
--- leave: HR approves and holds the row 6 s; the Business Head declines meanwhile (as the page sends it, then without its filter)
BH: rows changed 0
HR: approved
ERROR:  leave_requests: a decided request is not re-opened or changed to declined (docs/02 F17, F21)
access: declined by 02, grants 0
leave: approved by 11
told 10: Your leave was approved
told 10: Your request for the brand mock-motors was declined
```

One decision, one message to the person who asked, no grant from the late approval.

## Not changed, and how it works now

- **Performance reviews of the team:** the reviewer named on the review writes it, often the Team Lead. A stand-in cannot. While they are away it waits; HR, the Business Head or the Founder can name another reviewer above the person, and the Business Head or the Founder can write and share it themself.
- **Remarks given to the absent Team Lead:** stay theirs. Someone who covers their remarks gets a copy of each message (a plain line when they may not open the record). Without cover nobody else hears of it until it is overdue; 24 hours after that the alert `remark_overdue` goes to the Team Lead's manager.

## Decisions taken, and questions left

1. HR could decide every leave before (P1-T04, docs/04) and still can. The brief says "only while the Team Lead is away"; I read that as the new right, access requests. To limit leave as well is a user decision.
2. "Never another HR person" also holds for leave, which narrows a right HR had. Another HR person can still cancel approved leave of a colleague.
3. While the Team Lead is here, everybody above in the line may still decide, as before; the answer was about "away". So the Digital Marketing Head can decide on a normal day, but not while the Team Lead is away. The user may want it the same on both.
4. A stand-in cannot decide leave. That would open the kind and reason of leave to whoever is chosen, so I did not add it. Question for the user.
5. "On leave" on the record counts as away, as it does for daily updates.
6. HR can approve a Team Lead's leave, so HR can bring about the time in which HR decides. The audit log keeps both.

For the merge: `web/src/types/database.ts` needs regenerating (`leave_facts.decides`). `alerts.tell` is left alone on purpose: p5-notify patches it. If another branch also changes `private.can_read_record_content`, the md5 in `rls/90_perf` has to be set again.

## git status --short

```
 M QUESTIONS.md
 M docs/02-system-design-flows.md
 M docs/03-remarks-alerts-notifications.md
 M docs/03a-alert-rules.generated.md
 M docs/04-roles-permissions.md
 M docs/training/business_head.md
 M docs/training/everyone.md
 M docs/training/hr.md
 M docs/training/operations_head.md
 M docs/training/team_lead.md
 M spec/alert_rules.json
 M spec/spec.py
 M supabase/tests/rls/90_perf.test.sql
 M supabase/tests/triggers/people.test.sql
 M web/e2e/f17-access.spec.ts
 M web/src/app/(app)/admin/alert-rules/_lib/rules.ts
 M web/src/app/(app)/people/_components/PeopleParts.tsx
 M web/src/app/(app)/people/_components/PeopleTabs.tsx
 M web/src/app/(app)/people/_lib/data.ts
 M web/src/app/(app)/people/_lib/model.ts
 M web/src/app/(app)/people/people-pages.test.tsx
 M web/src/app/(app)/settings/delegation/page.tsx
 M web/src/components/access/AccessRequestList.tsx
 M web/src/components/access/access.test.tsx
 M web/src/components/home/tiles.ts
?? orchestration/reports/P5-COVER-build.md
?? supabase/migrations/20261227080000_44_lead_cover.sql
?? supabase/tests/access/07_lead_cover.test.sql
```

## Fix round (28 December 2026)

After `P5-round2-access-review.md`, on 9030101e. New migration `20261227081000_45_lead_cover_acts.sql`; no later file changes what it touches. 20261227080000 is unchanged. Not committed.

**M-2 a, who is told.** When HR decides in a Team Lead's place, the Team Lead and every Business Head get "Kavya T. in HR approved the request of Jai T. for a brand", with the end date and the note, without the client's name. What the Team Lead was asked stays open and unread.

**M-2 b, not by one's own act.** Built anew in fix round 2, see there.

**L-2.** Whoever covers for somebody in HR decides and reads no access request.

**L-3.** The select policy asks two sets once per statement; the page picks its 200 rows first and asks once per person. 2,000 waiting requests of 200 people, on a small database:

| | Review | Now |
|---|---|---|
| Table as HR | 9.0 s | 18 ms |
| Page as HR | 9.6 s | 301 ms |
| Page, slowest role (Operations Head) | not measured | 370 ms |

The review's 1,950 requests were on its own data, so the two columns are not the same rows. `93_volume` holds 3,000 access requests now (2,000 waiting), and `94_page_statements` times both. On that volume, all 14 roles: the table at most 10 ms, the page 44 to 525 ms (200 rows). As HR with every Team Lead away (1,235 rows to read): 10 ms and 400 ms.

**L-1** is left, as decided.

**The browser test on GitHub** (`f17-access.spec.ts`, "BH, HR" against "HR"). Cause: `threads.notify` tells nobody without a login, and the seeded Business Head has one only while another file links them. I did not link them here: other files link and unlink the same person at the same time. The test now checks that the Business Head is among the people asked, and the message itself for HR; pgTAP checks the message to the Business Head. It also checks that the Team Lead is told. Written and linted, not run.

In real life a Business Head without a login was not lost for good: the hourly job asks again whoever has no message yet, so they get it in the hour after their first sign-in, if the request still waits. Now tested. Two things were wrong and are fixed: if neither HR nor a Business Head had a login, nobody who could act was told (now the Founder is asked too, and the text says so); and the job counted people it had not told. What stays: the message that HR decided is not sent later to a Business Head who had no login then. They find the decision in the list.

### Output

Every file once on a fresh database, in 2 parts:

```
kdb summary: files=99 tests=11387 failed_files=1
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0      (known gap, #10)
kdb summary: files=98 tests=7349 failed_files=1
FAIL imports/golive.test.sql plan=91 ok=89 not_ok=2 errors=0
        "client_issues: failed 0: 2 - The client cannot have raised it in the future"
```

`imports/golive` #63 and #65 fail alone too, and not because of this branch: the sheet says today 09:00, and I ran it at 00:40 India time. They fail every night until 09:00, on GitHub too. I left the test alone; it is another part's.

After that run I changed only `access_requests_overview` (each client asked about once) and one test line. Then a fresh database again and the 21 files that touch access, leave, roles or read speed:

```
kdb summary: files=21 tests=5206 failed_files=0
```

Mutants, each one line, in `access/08_lead_cover_acts` (50 tests then):

```
== no act counts (the state the review found): ok 33, not ok 17, errors 0
not ok 4 - way 1: the other HR person decides, not 11
not ok 5 - way 1: refused, with the reason
not ok 6 - way 1: the page says why, without the client or the reason given
not ok 7 - way 1: and 11 does not read the request itself
== nobody is told that HR stood in: ok 46, not ok 4, errors 0
not ok 32 - what the Team Lead was asked stays open for them
not ok 33 - and unread
not ok 34 - the Business Head, the Team Lead and the Employee are told
not ok 35 - who decided what, without the client's name
== whoever covers for HR decides: ok 49, not ok 1, errors 0
not ok 45 - also asked directly, and its remarks
== leave is an act also when the Team Lead asked for it: ok 49, not ok 1, errors 0
not ok 23 - leave the Team Lead asked for: whoever in HR approved it still decides
```

Two real sessions at the same moment, again on this state:

```
--- access: the Business Head declines and holds the row 6 s; HR approves meanwhile
BH: declined
ERROR:  This request was already decided
--- leave: HR approves and holds the row 6 s; the Business Head declines meanwhile (as the page sends it, then without its filter)
HR: approved
BH: rows changed 0
ERROR:  leave_requests: a decided request is not re-opened or changed to declined (docs/02 F17, F21)
access: declined by 02, grants 0
leave: approved by 11
told 10: Your request for the brand mock-motors was declined
told 10: Your leave was approved
```

The role matrix of the first round is the same line for line. Web: typecheck, lint and format:check pass; `src/components/access` 17 tests pass; the full `pnpm test` was not run again. `node --test scripts/`: 102 passed, 0 failed.

Pins changed: `rls/90_perf` (access_requests now reads by sets, 16 reach sets, no longer in the list of tables with a function per row); `access/07` #37 (the Team Lead's message stays open).

For the merge: regenerate the types (`access_requests_overview` has one more column, `why_not`).

## Fix round 2 (28 December 2026)

After the "Second look" (N-1, N-2), on c18ab655. `20261227081000` is rewritten and `20261227166000` corrected in place; neither is on the main branch. `private.place_acts` and its triggers are gone. Not committed.

**N-1, whose act it was.** It is decided when the change is made. After each statement on people, departments, covers and leave, `access.places_on` answers for the people concerned as it was before those rows changed and as it is now. Where something that made a person led was there before and is not now, `private.place_emptied` keeps the person, the HR person and the days: a Team Lead who is here, a stand-in, any Team Lead at all, or the place as a whole. When it is back, those days go, whoever brought it back.

- **An old routine move counts for nothing**, because the person was led after it. The four histories of the review are tests: 1 and 2 (an old move, an old change of manager) let HR 11 decide; 3 and 4 (the ways round) do not.
- **Later days.** Each day on which leave, a cover or a last day begins or ends is asked about, so the act is kept for the day it reaches: leave filed for tomorrow, an exit date.
- **Leave.** Whose idea it was comes from the request and the audit log: nobody's in HR for days the Team Lead asked for themself, or when the Business Head or the Founder approved it; else whoever in HR filed, moved and approved it. If HR moves a leave forward, only the added days count.
- **A cover ended before the leave is approved** counts too, although the place was not empty at that moment.
- **Several in HR, one after the other:** each is held back for what they took away. If 15 sets the Team Lead on leave and 11 then takes the team off the Employee, neither decides.
- **Many at once:** one question for the whole statement. HR moves 300 people with a Team Lead who has 20 leaves ahead: 1,440 and 633 ms in two runs (665 and 646 ms without the trigger). A change of 300 names: 125 ms.
- **Existing rows:** the table starts empty, so nothing done before holds anybody back.

**The former Team Lead is told.** Somebody who was asked and can no longer open the request reads "Hema C. in HR decided an access request you were asked about", without the person or the client, and what they were asked is closed. A Team Lead who can still open it is told as before, and their message stays open.

**N-2, the digest.** `delivery.open_records` asked `can_see_record`, which answers who reads remarks and files. I compared every record type that a message or an alert carries. Four had the fault: joiner sheets; setup requests, for whoever covers for the approver; candidates, for the hiring Team Lead ("A candidate is ready for you"); and remarks (`thread`), where the alert "Remark not answered" lost its text and link. Each now asks its own rule. 7 new tests.

**Where it is stricter than needed.** HR stays held back until the thing they took away is back, also if another reason comes on top: 11 sets the Team Lead on leave, then the Team Lead gets leave they asked for. And in the case of two in HR above, 15 stays held back after taking the leave status back, until the Employee has a Team Lead again. Another HR person or the Business Head decides in both. Tried on a clean database, both as described.

### Output

A fresh database, the affected files:

```
kdb summary: files=36 tests=6327 failed_files=0
```

In the run before, `triggers/people` #101 and #102 failed: for leave, my new question had forgotten that a department has a lead when the person has no manager. Fixed; the run above is after it.

Mutants, one line each, in `access/08_lead_cover_acts` (75 tests):

```
== no act is kept (the state of the first review): ok 53, not ok 22, errors 0
not ok 4 - way 1: the other HR person decides, not 11
not ok 5 - way 1: refused, with the reason
not ok 6 - way 1: the page says why, without the client or the reason given
not ok 7 - way 1: and 11 does not read the request itself
== an act counts also when it takes nothing away (N-1 a): ok 67, not ok 8, errors 0
not ok 17 - the Business Head gives them a team again and takes it away: that is not the act of 11
not ok 24 - history 1: today the new one is on leave they asked for: 11 decides
not ok 26 - history 2: 11 decides
not ok 28 - history 3: then 11 sets them on leave again: not 11
== only today counts, not the later days: ok 72, not ok 3, errors 0
not ok 36 - both count, on the days of that leave
not ok 38 - it counts from the day after
not ok 41 - the days they had asked for are nobody's act in HR
== a former Team Lead is not told: ok 73, not ok 2, errors 0
not ok 33 - history 4: the Team Lead cannot open it any more, so what they were asked is closed
not ok 34 - history 4: and they are told, without the person or the client
```

Two real sessions at the same moment:

```
--- access: the Business Head declines and holds the row 6 s; HR approves meanwhile
BH: declined
ERROR:  This request was already decided
--- leave: HR approves and holds the row 6 s; the Business Head declines meanwhile (as the page sends it, then without its filter)
BH: rows changed 0
HR: approved
ERROR:  leave_requests: a decided request is not re-opened or changed to declined (docs/02 F17, F21)
access: declined by 02, grants 0
leave: approved by 11
told 10: Your request for the brand mock-motors was declined
told 10: Your leave was approved
```

The role matrix is the same line for line. Read speed with 2,000 waiting requests of 200 people:

```
1 table 0 ms (2001), page 73 ms (200)
2 table 0 ms (2001), page 73 ms (200)
3 table 1 ms (1), page 10 ms (1)
4 table 1 ms (2000), page 149 ms (200)
9 table 2 ms (1001), page 115 ms (200)
10 table 1 ms (1), page 5 ms (1)
11 table 4 ms (2000), page 86 ms (200)
13 table 1 ms (0), page 3 ms (0)
```

`node --test scripts/`: 102 passed, 0 failed. No web file changed in this round. The full suite was not run.

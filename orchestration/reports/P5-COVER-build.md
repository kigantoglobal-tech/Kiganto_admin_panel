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

**M-2 b, not by one's own act.** `private.place_acts`, a small table written by triggers, keeps who last changed a field that decides the place, and what it held before that person's first change in a row. I took a table and not the audit log because two steps by the same person must count as one, and one row per field is read at once. `access.places(people, what, without)` answers who leads somebody today, and the same as if one person's acts had not happened. HR is held back when the place is empty now but would not be without their acts.

- Counted: the Team Lead's status or last day; leave of theirs that HR filed and approved, or moved to today; the person's department, manager or role; a stand-in's cover ended or their access ended; a cover written from the person to the stand-in; the department's lead.
- Not counted: leave the Team Lead asked for, whoever in HR approved it. Leave HR filed and the Business Head approved.
- If one HR person files the leave and another approves it, neither decides.
- The act stops counting when it is taken back, or when somebody else sets the same field.
- Another HR person or the Business Head decides. The page shows the held-back person that somebody's request waits and the reason they do not decide it, not the client nor the reason given. A direct call gets the same sentence.
- Changes made before this migration have no row, so they hold nobody back.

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

Mutants, each one line, in `access/08_lead_cover_acts` (50 tests):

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

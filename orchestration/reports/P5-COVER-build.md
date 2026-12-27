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

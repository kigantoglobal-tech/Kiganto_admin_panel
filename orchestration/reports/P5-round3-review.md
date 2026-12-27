# P5 round 3: review of three small changes

Head `b44c5006`, worktree `wt/p5-look-f`, private database `kdb-rva` with 182 migrations, 28 December 2026. No code changed. People: 02 Business Head, 09 and 16 Team Leads, 10 Employee, 11 and 15 HR.

**No High, Medium or Low finding.** Two remarks at the end.

## 1. L-5: an HR act without effect on its own day (20261228000000)

| Case | Now |
|---|---|
| 1. 09 has leave of their own, 11 also sets "on leave", 11 cancels the leave | During the leave 11 may decide; after the cancel **11 is refused**, 15 may |
| 2. 11 sets 09 on leave, then adds an Employee | **11 refused** for the new person; free as soon as 02 sets 09 active |
| 3. 11 sets 09 on leave, 02 moves 10 into that team | **11 refused** |
| 4. 09 and 16 on leave, 11 moves 10 from one to the other, 09 comes back | **11 refused** if 11 had set 16 on leave. If 02 had set both, 11 may decide |

The open half of case 4 is the builder's choice, with a test. I agree: 16 is really away, for a reason that is not HR's, and holding 11 would bring back N-1 (old routine moves).

**Random acts.** I wrote the rule down a second time, from my own record of who set each status and who filed and approved each leave, without the new function, and compared after every act, for today and for the day after tomorrow.

| Who acts | Acts | Kept too much | Kept too little | Trigger failed | List and row rule differ |
|---|---|---|---|---|---|
| HR 11 alone | 476 | 0 | 0 | 0 | 0 |
| 11, 15, 02 and the system | 756 | 0 | 0 | 0 | 0 |

With 11 alone, nobody who was led at the start was ever without a lead while 11 could decide. The acts were status, last day, manager, department, department lead, covers, leave (asked for, filed, approved, cancelled) and new people. Changed leave dates were not among them.

**Not held back more than Q-19 asks.** 11 may decide when 11 only approved leave that 09 asked for; when 02 set the status and 11 adds a person; for a new person in a department without a lead; when 11 had set and taken back the status and 02 set it later; and, for a new person, on the days on which 09 has leave of their own on top. With another Team Lead who is here, nobody in HR decides, and 11 is held only from the day that one is away too. That is right: without 11's act 09 would be there.

**The delete and the insert.** They cannot collide: the delete and the question are one statement, the insert is the next one in the trigger, with "on conflict". Tried with 4,805 kept rows deleted and written again (4,805 keys), and with two real sessions, one changing the Team Lead while the other changed 40 people of the team: no error, no doubled key.

**Speed**, 300 people (1,200 for the two status rows) under one Team Lead who is on leave and has 20 leaves ahead:

| Change | Time |
|---|---|
| 300 new people in one statement | 275 ms (153 ms without the trigger) |
| 300 new people one by one | 2,242 ms together, 7 ms each |
| 300 moved away, and back | 1,718 and 1,346 ms |
| Team Lead back, and on leave again, 1,200 people | 612 and 832 ms |
| 300 names | 197 ms |

I inserted the people directly as HR, not with a file through the import function; `imports/golive` passes.

## 2. The organiser who comes back (20261228001000)

| Step | Sent | Mark |
|---|---|---|
| Organiser has left | nothing | on all |
| Back, no login yet | nothing | stays |
| Signed in | the meeting to come, the one running now, and the cancellation of the cancelled one | taken off these three |
| Run again before Google answered | the same three | off |
| Leaves again | nothing | back |

A meeting that is over keeps its mark, cancelled or not. An error from Google itself stays. An address outside the allowed domains, or a calendar that is not connected: nothing is sent, the mark stays. Only `service_role` can call `calendar_work`. Not tried against real Google.

## 3. The helper for the home tile (20261228002000)

- **Reach:** the API shows `public` and `graphql_public` only, and the helper is in `private`. Only `authenticated` may run it, not `anon` nor `service_role`. One function uses it, `private.home_facts`, which runs as the caller, so the policy of `alerts` still decides.
- **What it gives:** ids only, and only of open alerts of departments the caller oversees. With 9 open alerts in each of the 14 departments: 36 ids for the Digital Marketing Head, 63 for the Operations Head, 0 for the other 12 roles.
- **The tile:** the same number as the policy gives for the same question, 24 of those 36 and 42 of those 63. What a person may not read is not counted.
- It takes no input, so nobody can ask it about another department or person.

I did not measure the tile again.

## Remarks, nothing to do

- When two people change the same team at the same moment, a kept row can hold both ranges of days until the next change (in my two sessions: without an end, instead of until the last day). It matters only if the place is empty then, and the Business Head can always decide.
- If 15 sets a Team Lead on leave and 11 then files and approves leave for the same days, neither is the only reason, so 11 may decide. That takes two HR people together, and another HR person may decide by the rule anyway.

## Tests

17 files, 1,251 tests, 0 failed: access/01, 02, 07, 08; calendar/01, 02, 04; kpis/06; rls/01, 02, 90, 91; triggers/people, person_setup; handover/01, 02; imports/golive. The full suite and `perf/93`, `94` were not run.

PASS

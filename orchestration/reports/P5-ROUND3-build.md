# P5 round 3 build report: three leftovers

Branch p5-round3 on 72fab10d, 28 December 2026. Not committed. Database only: no page, type, column or policy changed.

| | Migration | Result |
|---|---|---|
| L-5 | `20261228000000_48_kept_away.sql` | An HR person whose act alone keeps a Team Lead away is held back, also when the act changed nothing on its own day |
| S-3 | `20261228001000_48_organiser_back.sql` | The mark goes and the present state is sent when the organiser is back |
| Tile | `20261228002000_48_home_department_alerts.sql` | "Open alerts by department", Operations Head: about 180 to 103 ms, same rows |

## 1. L-5

The fix named in the review holds, with two changes.

- `access.kept_away(leads, days)`: who in HR is behind **every** reason a Team Lead is away on a day. A reason is the status "on leave" (who set it: the audit log) or approved leave (`access.leave_ideas`).
- `private.note_empty_places` asks it at each change and keeps the answer as `what = 'kept_away'` in `private.place_emptied`. It also runs when a person is added (`people_77_places`).
- **Wider than the review's text:** leave that HR filed and approved counts like the status. Otherwise case 2 stays open with leave instead of the status.
- **Narrower:** a last day does not count for people who come to the team later. HR records leavers as routine, and a department without a Team Lead is the ordinary case of Q-19. The people in the team at the time are kept as before.
- One reason of somebody else, such as leave the Team Lead asked for, is enough to hold nobody back on that day. The new rows are worked out again at each change, so they end when another reason comes.

The four cases:

| Case | Now |
|---|---|
| 1. Own leave, HR also sets "on leave", HR cancels the leave | Held back |
| 2. HR sets "on leave", then adds an Employee | Held back for them too |
| 3. HR sets "on leave", the Business Head moves somebody in | Held back |
| 4. Two Team Leads on leave, HR moves somebody from one to the other, the first returns | Held back **if that HR person set the second one on leave** |

**Left open in case 4:** if somebody else set both on leave, the HR person who moved the Employee may still decide. The move took nothing away when it was made; holding it would also catch routine moves (N-1 a). A test pins this.

**Not held back too often:** 480 random states, old and new function on the same acts. No old hold was lost. All 3,318 added (person, HR person, day) entries are cases where `access.kept_away` names that HR person as the only cause; none is anything else. No trigger failed. This check uses the new function itself, so the meaning of "only cause" rests on the named tests in `access/08`.

Speed, 300 people under one Team Lead with 20 leaves ahead:

| Change | Before | Now |
|---|---|---|
| HR moves all 300 away | 1,386 ms | 1,448 ms |
| The Business Head moves them back | 771 ms | 929 ms |
| HR sets the Team Lead on leave, and back | 146, 132 ms | 193, 166 ms |
| HR approves leave | 116 ms | 161 ms |
| One person added / 300 at once | 1 / 155 ms | 10 / 279 ms |

## 2. S-3

`public.calendar_work` clears `organiser_left` on meetings still to come as soon as the organiser's calendar can be written again, and hands them out in the same run (at most 15 minutes later): time, people, or the cancellation.

- Somebody with access but no login yet keeps the mark until they sign in. Otherwise the meeting would be left out without a word.
- A meeting that is over keeps the mark. Errors from Google itself stay.
- Not tried against real Google.

## 3. The tile

**Cause:** under row level security Postgres does not use its statistics on `alerts.state`, so it expected 7,438 open alerts where there are 539. It therefore worked out all 30,000 tasks and 7,000 remarks the reader may read, instead of looking up the few it needs.

**Change:** `private.home_department_alerts()` names the open alerts of the caller's departments by id, and the policy is then asked about those only. The policy of `alerts` is untouched.

| Milliseconds, `perf/93`, `94`, three runs | Before | Now |
|---|---|---|
| Operations Head | 175, 183, 182 | 101, 103, 104 |
| Digital Marketing Head | 23, 22, 24 | 31, 30, 29 |

- The PC was quiet: the earlier report had 452 to 535 ms for what is 180 here. In the same proportion that would be about 260 to 310 ms, so on a PC as busy as then it may still touch 300. Not measured under load.
- The Digital Marketing Head's tile is about 7 ms slower.
- **Rows, 14 roles, before and after:** the tile, its list page by page, the three other department tiles and every alert each role reads: 0 differences. The check confirmed which version ran in each phase.
- The new function runs with the owner's rights and returns ids only, also of alerts the caller may not read (61 of 600 here for the Operations Head). It is in `private`, not reachable through the API, and gives nothing to the other 12 roles.

Seen, not changed: the tile "approvals" took 517 ms for the Digital Marketing Head and 376 ms for the Operations Head in the run before this change.

## Tests

`access/08` 75 to 101, `calendar/04` 41 to 47, `kpis/06` 59 to 61. Fresh database, 106 affected files, one after the other:

```
kdb kdb-rd3 ready: 182 migrations
kdb summary: files=106 tests=12944 failed_files=0
```

Not run: the full suite (GitHub), web checks and browser tests. Nothing under `web/` changed, so there is no new e2e step.

Mutants, all caught:

| Mutant | Tests that fail |
|---|---|
| Nobody is ever the only reason (as before) | 16 in access/08 |
| One of several reasons is enough | 5 in access/08 |
| The mark stays (as before) | 3 in calendar/04 |
| Only alerts in state "open" | 2 in kpis/06 |

## Files

```
 M docs/02-system-design-flows.md
 M docs/04-roles-permissions.md
 M docs/training/hr.md
 M supabase/tests/access/08_lead_cover_acts.test.sql
 M supabase/tests/calendar/04_call_meeting_fixes.test.sql
 M supabase/tests/kpis/06_home.test.sql
?? orchestration/reports/P5-ROUND3-build.md
?? supabase/migrations/20261228000000_48_kept_away.sql
?? supabase/migrations/20261228001000_48_organiser_back.sql
?? supabase/migrations/20261228002000_48_home_department_alerts.sql
```

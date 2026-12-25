# P2-T08 re-check, round 2 (Calendar): security and QA together

Reviewed: `git diff 5cb1cef...88bf22e` without what the p1-foundation merge brought in. Then `f93fa5a` (regenerated `database.ts`) and `a9ca621` (two lines in `calendar/02_sync.test.sql`), committed while I was testing. The database checks ran on 88bf22e in a private kdb (stand-in auth, removed). No e2e, no browser, no call to Google.

**Result: M-1, M-2, the first-review Lows and F-1 to F-10 are closed. No High or Medium is open; 5 new Low.** This assumes CI is green, including the F16 browser test.

## 1. New findings, all Low

- **N-1 (test gap; one line, best added before the merge).** The rule that a cancelled meeting keeps its links (`20261225080000_27_calendar.sql:153`) is all that stops an organiser from moving a meeting to another brand while cancelling it. The tests cover only "cancel and clear the brand" (`calendar/01_meetings.test.sql`, "cancelling changes no link"). A mutant that let the brand change to another one passed all 116 calendar tests; with it in place, 9 of the 14 people could make that change. The code itself is right. Add an assertion that cancels with a different `brand_id`.
- **N-2.** A meeting that starts more than 90 days ahead is saved without a word about clashes the booker may not see (probe: saved over an HR interview 100 days out). docs/08 says so, but `MeetingForm.tsx:179` says that required people are checked. The alert still reports the clash afterwards. Add the limit to the hint.
- **N-3.** `calendar_report` marks a push it could not store as `report_failed` without comparing the version (`27_calendar.sql`, exception branch). A change saved during that run is marked too, and does not reach Google until the next change (probe). A passing database fault, such as a deadlock, would have the same effect. The page then says Google "did not accept this meeting", which is not what happened.
- **N-4.** After losing the brand, an organiser can still change the title, agenda and kind of a meeting while cancelling it, and afterwards. The old policy refused that. It gives no access and moves nothing. If "cancel only" is meant strictly, refuse other changes in the trigger.
- **N-5.** If two full runs overlap and the older one reports last, its older answer replaces the newer one. The next full run puts it right (probe).

## 2. Earlier findings

| Finding | State |
|---|---|
| M-1 mapping a day | Closed as recommended, see section 4 |
| M-2 one bad item | Closed: 1 good item stored between 2 bad ones; each result is reported at once |
| L-1 to L-7 | Closed. The alert key is a hash; mailboxes need a sign-in and a company domain; events are private; address case, title and guest limits are in the triggers; one run request per 5 seconds; docs/08 covers the key |
| F-1 unseen clash | Closed, see section 4 |
| F-2 Required box | Closed; the test uses the real `useActionState` |
| F-3 Google answers | Closed in the code and with a fake Google; not tried against the real one |
| F-4 surviving mutants | Assertions are there and pass; I did not repeat those four mutants |
| F-5 375 px | Closed by reading: the time has its own line and the title at least 192 px. The browser check is in the e2e |
| F-6 to F-10 | Closed |

## 3. The replaced `meetings_update` policy

21 kinds of direct write by each of the 14 seeded people, under the new and the old policy. Eight of them could not see the brand of their own meeting (3, 4, 6, 9, 10, 11, 12, 14).

| Write on their own meeting | New | Old |
|---|---|---|
| Cancel, alone or with a new title and agenda | all 14 | not the 8 |
| Title or kind of a cancelled meeting | all 14 | not the 8 |
| Title, time or "done" on a live one | not the 8 | same |
| Clear the brand on a live one | all 14 | same |
| Cancel and change or clear the brand, opportunity or project | nobody | same |
| Cancelled: back to scheduled or done, new time, brand, Meet link | nobody | same |
| Give the meeting to someone else | nobody | same |
| Someone else's meeting | nobody (0 rows) | same |

After cancelling, person 12 saw the same number of brands, projects, opportunities, meetings, tasks, brand members and contracts as before. `save_meeting` refuses the cancelled meeting. Clearing the brand by an ordinary save was possible before this task; the page now warns about it.

## 4. Checking and saving

- **`p_seen`:** an empty, null, too short, other-person or wrong-meeting list is refused and the present clashes come back. Without a reason nothing is saved. A malformed list gives an error and saves nothing. A forged "always busy" list is accepted with a reason: the person only skips their own warning, and learns nothing.
- **Two real sessions at once:** both were saved, as neither could see the other. The next alert run told the person and both organisers. A third booking, after both were saved, was shown the clash. This is the known limit, now confirmed.
- **What a caller learns about hidden meetings:** the joined busy times, without title, id or source. One question covers 24 hours and 50 people, so about 90 questions still give everyone's busy blocks for 90 days, and asking again shows new bookings. Narrow windows do not separate two meetings that touch. Past times and windows over 90 days give nothing. This is what the first review accepted; it stays part of Q-20.

## 5. The sync

- **Callers:** `calendar_work`, `calendar_report` and `calendar_finish` are for `service_role` only. `calendar_answers`, `calendar_apply`, `calendar_person` and `ask_calendar_sync` cannot be called by `anon`, `authenticated` or `service_role`.
- **Whose answer wins:** the side that changed since the last sync; if both did, the later one. The function and the database use the same rule. Reporting the same answer twice changes nothing.
- **Odd input** (unknown operation, a number, a text, an empty or missing list) is ignored without an error.
- **Private times:** a private Google event id was in no alert and no `audit_log` row, `calendar_busy` is not audited, and Google titles are never read. The titles of hidden meetings were in no alert, nor in a notification to anyone outside them. An alert does give the overlap with the meeting it is about, to the person and the organisers; that is its purpose. Alerts are audited, so that overlap is in the log as well. Function logs carry counts and short codes only.

## 6. Merge and pages

- 17 rules are registered and run, `brand_health_red` and `meeting_conflict` among them. The counts, the list and `alert-badges.ts` are right, and the merge changed no calendar code.
- `spec.py`, run on a copy of the tree, reproduces every generated file. `database.ts` matches the new functions and column.
- `a9ca621` is right: the test rounded the clock up in half of all cases while the function rounds down.
- **Forms, by reading:** a new time or person makes the old reason count for nothing. When the clashes changed, the form says so and keeps the reason. Another refusal in between, such as a bad guest address, drops the shown list, so it is shown again; that is the safe way round.

## 7. Gates

```
kdb.sh all, fresh up of 88bf22e:
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1   (#10, the known stand-in gap)
kdb summary: files=111 tests=11801 failed_files=1

function tests (Node shim): 26 passed, 0 failed (26 tests)
typecheck: exit 0 on 88bf22e; run again on a9ca621, no errors
vitest (calendar, tasks, forms, auth, layout) on 88bf22e: 20 files, 246 passed
```

| Mutant | Result |
|---|---|
| Cancelling may change the brand to another one | **survived** (N-1) |
| An answer given here during a push is overwritten | caught, calendar/02 #34 |
| A push that cannot be stored is not marked | caught, calendar/02 #25 |

The restored functions pass both calendar files again.

## 8. Not checked

- The pages in a browser, 375 px and axe included: left to the F16 e2e in CI.
- Anything against real Google, and real Deno.
- `calendar/02` after its two-line change, lint, format, build and the other unit tests: left to CI.

PASS

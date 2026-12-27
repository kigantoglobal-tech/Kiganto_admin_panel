# P2-T08 QA report: Calendar (first review)

Head f05dbb8, `git diff e33f5a5...HEAD`. No code changed, nothing committed, no Google call, no local e2e.

## 1. Result

FAIL. The base is sound, but a clash can be saved without ever being shown (F-1), and the form can show "Required" for a person who is sent as optional (F-2). The other fixes are small.

## 2. Acceptance criteria

| Criterion | Result | Evidence |
|---|---|---|
| F16 e2e with fixtures | Met | `web/e2e/f16-calendar.spec.ts`; green in CI run 51747863822 according to the coordinator, not rerun here. The fixture label is wrong (F-6) |
| A conflict is shown before save | Partly | Holds for a new meeting and for a changed time (probes 2 and 6). Fails when a new clash appears while the form is open (F-1) |

## 3. Findings

### Must fix

**F-1 (Medium). A clash nobody was shown is saved with the old reason.** `conflictKey()` (`_lib/schema.ts`) holds only the times and the required people, not the clashes. Path: the form shows clash X; someone books clash Y for the same person and time; the user presses "Save anyway"; `seen === key`, so the reason is sent, and `save_meeting` accepts any reason for any clash. Y is never shown. Database half confirmed by probe 9 (saved with a reason, clash not returned); the web half is from reading the code.
Fix: put the returned clashes (person, from, to) in what was seen, and have `save_meeting` compare them and return the list again when there is a new one. Checking in the database also covers the gap between check and save, except for two saves at the same instant, which the alert catches.

**F-2 (Medium). The Required box lies after a refused save.** Reproduced with the real form and React 19.3.1 in a temporary test (removed): add a person, untick Required, submit, save refused. Sent: `"required":false`. Box afterwards: ticked. React's form reset puts the controlled checkbox back to its first state. The organiser believes the person is checked for clashes, and they are not.
Fix: remount the box after each answer, or avoid the reset; add a test with the real `useActionState` (the current component test mocks it, so it cannot see this).

**F-3 (Medium). An answer given in Google can be wiped.** A push sends the whole `attendees` list with the panel's answers. Google's reference says a patch overwrites arrays. A changed meeting is pushed and not pulled (probe 17: push 1, pull 0), and a save asks for a push at once. So a guest who declines in Google minutes before the organiser edits the agenda is set back to "needs action", and the decline is lost in both places. From code, probe and reference; not tried against Google.
Fix: read the event and merge newer answers before the patch, or send `attendees` only when the people changed.

**F-4 (Medium, tests). All 4 mutants survived** (section 5). The behaviour is right today, but nothing pins it. Add four assertions.

**F-5 (Low). A cancelled meeting is unreadable at 375 px.** In `WeekAgenda`, the time (176 px), the "Cancelled" chip and the badge leave about 22 px for the title. Measured on a static copy of the row's layout in headless Chrome, not on the real page. A scheduled row gets about 151 px, which is fine. Fix: give the title a minimum width or its own line on small screens.

**F-6 (Low). Fixture label.** The e2e file uses `e2ec8`; `e2e38` is assigned.

### Should fix, or accept and record

- **F-7 (Low).** Someone who declined is not told when the meeting moves, and stays "declined" for the new time (probe 18). They may have declined only because of the old time.
- **F-8 (Low).** Google busy times cover the next 14 days only. A meeting booked further ahead is not checked against Google at save, and neither the page nor docs/08 says so.
- **F-9 (Low).** The Meet request always uses the same `requestId`. Google ignores a repeated id, so if the first request fails, that meeting may never get a link. The page would keep saying "has not made a Meet link yet".
- **F-10 (Low).** A 404 on reading an event is retried every full run and leaves the run "partial" until the meeting is over.

## 4. Checks

| Check | Result |
|---|---|
| Touching times | No clash, both sides (probes 3, 4) |
| Across midnight | Caught (probe 2) |
| All-day items | Busy from midnight to midnight IST; the next day is free (probes 7, 8) |
| Cancelled, declined, optional, removed | Not a clash (code; pgTAP for all but cancelled) |
| Leave and holidays | Not checked. F16 defines a conflict as two overlapping meetings, so this is not a defect. An out-of-office event in Google counts as busy |
| Clashing with itself | No (probe 5; own Google event excluded, probe 16) |
| Time changed onto a clash | Shown, nothing written (probe 6) |
| IST | 39 calendar unit tests pass with the machine in America/New_York (offset 300 confirmed) |
| `meeting_conflict` | 3 alerts and 3 notifications after two runs; all resolve on a move and on a cancel; a new clash opens a new episode (probes 10 to 13) |
| Alert timing | F16 says people are alerted before the save. Here the booker sees the clash before the save, and the alerts come with the next 15-minute run. Coordinator to accept |
| Empty ladder in `alerts/01` | Justified: the spec limits escalation to client calls, and a ladder step cannot. The rule raises the Head of Sales alert itself, and 09 tests it. "After 1 working day" is the builder's choice; the spec gives no time |
| Sync twice | Identical busy and pull results change 0 rows (probe 15) |
| Paging, partial failure, changed or deleted event | Covered by the function tests and `calendar/02`. Not rerun here |
| Expired sync token | Does not apply: each run reads the whole window and stores no token |
| Without Google | No invitation or Meet link is suggested, in the notice, the guest hint or the meeting page |
| Typed values after a refused save | All fields survive 3 refused saves in a row, including Kind, Brand and Opportunity (the P2-T01 select trap). Only the Required box fails (F-2) |
| Empty, error and no-access states, names, sentence case, ThreadBadge | Present, by reading. Controls are native inputs, links and buttons. axe runs in the e2e on the week, the clash and the meeting |

**Fixtures against Google's reference.** Field names and values used are correct: id characters and length, `status`, `transparency`, `eventType`, `attendees`, `hangoutLink`, `createRequest`, `sendUpdates`, paging, 409 for a duplicate id, and the `calendar.events` scope. Three points to check when Google is connected:
- Cancelling by patching `status` to `cancelled` is not described in the reference; `delete` is the documented method.
- Google may reset answers sent on an insert to `needsAction`.
- The 409 and cancel fixtures have empty bodies; a real error carries `error.errors[].reason`.

**e2e.** One test covers booking, the clash, answering, cancelling and axe. Answer and cancel need no test of their own; their rules belong in pgTAP, where they are. **Change does need a browser step**: move a meeting onto a clash, save anyway, and check that the form on the same address no longer shows the old clash. I could not verify that last part without a browser. Add one 375 px check with a cancelled meeting. F-1 and F-2 belong in unit tests and pgTAP.

**The ten changed pgTAP files.** Justified. Eight are counts or lists. `alerts/01` exempts one named rule only. In `rls/qa_p1t04b`, `ends_at` and `status` went from `+` to `C` because the new rules refuse the probe's values. Nothing is weakened.

## 5. Commands and output

Private database `kdb-t08qa`, removed at the end. The full suite was not run here (CI and the security review have it).

```
2 clash after midnight|{"saved": false, "conflicts": [{"title": null, ...}]}
3 touching end|true
4 touching start|true
5 self only edit|true
6 edit time onto the other|{"saved": false, "conflicts": [{"title": null, ...}]}
7 all day busy|false|8 day after 00:00|true
9 reason covers a clash never shown|true
10 alerts after two runs|3|open,open,open
10b notifications|3
11 after move|auto_resolved,auto_resolved,auto_resolved
12 clash again|auto_resolved,auto_resolved,open,auto_resolved,open,open
13 cancelled|auto_resolved (all six)
15 rows changed by an identical second run|0
16 own event busy?|0
17 changed meeting is pushed and NOT pulled|1|0|needs_action,accepted
18 moved after decline|true|declined|0

temporary form test: SENT [... {"id":"...012","required":false}] BOX true   -> 1 failed, 40 passed
calendar unit tests, TZ=America/New_York: Test Files 3 passed (3), Tests 39 passed (39)

mutants, against calendar/01, calendar/02, alerts/09 (94 tests):
m1 meeting_conflicts: starts_at < end  ->  <=              SURVIVED (failed_files=0)
m2 alert rule: overlap also counts touching times          SURVIVED (failed_files=0)
m3 alert rule: cancelled meetings still count              SURVIVED (failed_files=0)
m4 calendar_report: an older Google answer overrides the panel's  SURVIVED (failed_files=0)
restored; the 10 changed files, the 3 task files and schema/00:
kdb summary: files=14 tests=3256 failed_files=0
```

The mutants were made in the private database only, never in the worktree. Each was confirmed to be in place by reading the function back, and the restored functions have the same hash as before.

FAIL

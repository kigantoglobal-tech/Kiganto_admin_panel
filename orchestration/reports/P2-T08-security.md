# P2-T08 security review: Calendar (first review)

Reviewed `git diff e33f5a5...6b329f0` on branch p2-t08. The later commit f05dbb8 only regenerates `database.ts`. Database work ran on a private `kdb-t08sec`, removed at the end. No shared stack, no Google or other outside call, no `.env*` read, no commit. The builder's report was read after the code; its first part was open while the code review was still in progress.

**Result: no High. 2 Medium, 7 Low.** Fix both Mediums before Google Calendar is connected (`LIVE_CALLS=1` with the calendar secrets).

## 1. Findings

### M-1 (Medium) The conflict check can map anyone's day, private appointments included
`meeting_conflicts` hides the title and the meeting id correctly. The times are not limited enough:
- Any signed-in person may ask about 50 people over 7 days, as often as they like. The answer is the exact start and end of every single appointment.
- Probe: a sales executive read the Founder's 13 Google busy times for the next 14 days with two calls (7 and 6 rows).
- A window that starts 6 days ago and ends one minute from now returned a meeting that ended 3 days ago. The guard only refuses a window that is completely over, so past days can be read too.
- `save_meeting` without a reason gives the same answer and writes nothing, so nothing shows that somebody looked.

**Recommendation: yes, "busy" for any signed-in person is acceptable.** Anyone may book anyone, and the spec note on `calendar_busy` already says others learn only that a person is busy. What should shrink is the answer, inside `meeting_conflicts`, so that `save_meeting` gets it too:
1. For a time the caller may not see, clip it to the window asked about and merge touching times, so single appointments cannot be counted.
2. Start the window at `now()` at the earliest, and refuse a start more than about 90 days ahead.
3. Limit the window to 24 hours for the check. Longer bookings (up to 7 days, for shoots) can get one "busy during this time" row per person.
4. A rate limit is optional. Steps 1 to 3 make mapping a day slow, not impossible. If the user wants more, record who asked about whom.

The user should confirm this with Q-20, because staff's private Google appointments are included. Staff should be told.

### M-2 (Medium) One bad item loses the report of the whole run, after Google has already been changed
The function sends the pushes, then reads answers and everyone's busy times, and reports everything in one `calendar_report` transaction at the end.
- Probe: one busy block with a time Postgres cannot read (`+010000-01-01...`, which `toISOString()` produces for a year above 9999) made the whole report fail. The good push in the same report was not recorded. I did not establish whether Google can return such a date; a timeout or a stopped function has the same effect.
- Effect: Meet links, answers and cancellations stop for the whole company while it lasts. Every run sends the same events again with `sendUpdates=all`, so clients and candidates may get repeated emails.

**Fix:** report the pushes before reading anything, and report busy times per person or in small groups. Inside `calendar_report`, skip an item that fails instead of failing the run.

### Low
- **L-1 `dedupe_key` carries the other meeting's id.** Everyone on a meeting reads its alerts through `alerts_select`. Probe: an employee on one meeting read the id of the HR interview it clashed with. The check hides that id on purpose. The id opens nothing (RLS), and the text is clean. A key ending in `:calendar` also shows that the clash is a private Google appointment. Hash the pair in the key.
- **L-2 Mailboxes are read before the person has signed in.** `calendar_work` hands out everyone with access, including a person with no `auth_user_id` (probe: yes). A mistyped or reused `work_email` would have its calendar read. Require `auth_user_id is not null` and a domain in `allowed_email_domains`, for organisers too.
- **L-3 Interview titles may be readable in Google.** The event is sent without `visibility`, so the calendar's own default applies. If the Workspace shares event details inside the company, colleagues can read "Interview: name" there although the panel hides it. Send `visibility: "private"`, at least for interviews. Also send `guestsCanInviteOthers: false`, and `guestsCanSeeOtherGuests: false` when an outside guest is invited.
- **L-4 The colleague-as-guest check depends on capitals.** Guests are lowered, but `work_email::text` is not. Probe: with a stored `MixedCase@...`, the colleague was accepted as a guest, so their time was not checked. Compare with `lower()`.
- **L-5 Rules that live only in `save_meeting`.** A direct table insert by the organiser skips the conflict step, the guest email check, the 50-person limit and the title length (100,000 characters accepted). Rights are not affected and the alert still catches the clash. Put the title and email limits in the triggers.
- **L-6 Each new meeting asks for a run at once.** When connected, a script that inserts many meetings starts as many runs, and runs that overlap can send an event twice. Skip the request if one was made in the last few seconds.
- **L-7 The key reaches every mailbox.** With domain-wide delegation and `calendar.events`, whoever holds the key can read and change every calendar in the company, titles included, also for people not in the panel. The code asks for times only, but Google does not enforce that. If the user keeps option A: one service account used for nothing else, a yearly key change, and the Admin console log watched. Option B (each person connects their own) has the smallest reach. This belongs in the Q-20 question.

### Notes for QA
- A push sends the panel's answers for every attendee, so it can overwrite an answer given in Google since the last read.
- An organiser who has lost access to the brand is refused by the update policy, so probably cannot cancel the meeting (read from the policy, not run).
- When an organiser leaves, their meetings are no longer synced.
- A reader who may see a meeting but not its brand is told "No brand".

## 2. What was checked and holds

| Area | Result |
|---|---|
| Title and id in the check | Only for those who pass `can_see_meeting`. Naming someone else's meeting as the one to leave out changes nothing |
| `calendar_busy` | Each person reads only their own rows; no insert, update or delete for `authenticated`, no select for `anon` |
| Alerts and notifications | Alert text has the person and the overlap only. Invitations go to people on the meeting, through `threads.notify`, which drops anyone who cannot see it |
| History | `audit_log` rows of meetings and participants: Founder only (0 rows for the other 13, Portal Admin included). A guest address is masked (0 matches) |
| Page source | The pages read as the signed-in person; RLS picks the rows. A guest's address is not sent to a manager, only a count. No service key and no raw HTML in the changed web files |
| Forged values | Another organiser, `meet_url`, `gcal_event_id`, `gcal_synced_at`: 42501. A forged `created_by` is overwritten. The same keys inside `p_details` are ignored |
| Who changes a meeting | Organiser only. Others: cancel changes 0 rows, adding themselves or a guest gives 42501. The organiser cannot answer for a participant (42501); taking someone off and back on resets the answer to "needs action" |
| Linking a brand one cannot see | 42501 |
| A person taken off | Loses the meeting, its people and its record access at once |
| Exited person | 42501 from the check |
| `sync-calendar` caller | POST with a fresh signature for this function name; a missing or short secret closes the route. `verify_jwt = false` is right for this pattern |
| `LIVE_CALLS` | No client without `LIVE_CALLS=1` and both secrets; the page then says "not connected" |
| Which mailbox | `sub` is always `people.work_email`, of the organiser or the person being read, chosen by the database. The request body is not used. `work_email` is changed only on a person not yet linked, with a base role |
| Logs and errors | Counts and short codes only; Google's error text is accepted only as `[a-z_]{1,40}` |
| Google's answers | The Meet link must match `https://meet.google.com/...` from start to end in SQL, and the page checks again. `https://meet.google.com.evil.test/x` was dropped. Event ids are URL-encoded |
| Interviews | Seen by the people on it, their managers, the Founder and the Business Head. Candidate address: the organiser, people on the meeting, the Founder, the Business Head. The agenda is not sent to Google when an outside guest is on the meeting |
| Redefined functions | Compared by script with the version each replaces. `call_edge_function`: one name added. `schedule_kiganto_jobs`: one job added. `audit.excluded_tables`: one table added. Nothing lost; grants are still owner only |
| Definer functions | All have a fixed `search_path`. `calendar_work` and `calendar_report`: service_role only (42501 for all 14 users). The four public ones refuse `anon` and check the caller |

**Leaving `calendar_busy` out of the audit log is right.** It is a copy only the sync writes, and auditing it would keep private appointment times for years. Rows are kept after the day is over, though; decide how long when Q-20 is answered (G-02 forbids deleting, so the times could be blanked).

**The two changed existing tests are justified.** `alerts/01` allows an empty ladder for `meeting_conflict` only; every other rule is still checked. In `rls/qa_p1t04b`, `ends_at` and `status` went from "changed" to "refused by a constraint", which is stricter, and the new sync columns show the guard. No other cell changed.

**Rules:** G-02 holds (three policies, no delete, kept with `removed_at` and `cleared_at`). G-05 and G-07 hold. G-09 holds (UTC stored, India time shown, all-day events read as India days). G-12 holds: tests use a fake fetch. The Google answers are written from the API reference, not recorded, as the builder says.

## 3. Gates

`kdb.sh all` on a fresh `up` of 6b329f0:
```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
ok alerts/09_meeting_conflict.test.sql plan=17 ok=17 not_ok=0 errors=0
ok calendar/01_meetings.test.sql plan=47 ok=47 not_ok=0 errors=0
ok calendar/02_sync.test.sql plan=30 ok=30 not_ok=0 errors=0
kdb summary: files=109 tests=11669 failed_files=1
```
The one failure is the known gap of the kdb stand-in; CI runs that file on the real stack.

Function tests (`_shared/gcal.test.ts`, `sync-calendar/handler.test.ts`, Node shim): `19 passed, 0 failed (19 tests)`.

Mutants, 4 of 4 caught by the calendar tests:

| Mutant | Caught by |
|---|---|
| Any meeting id may be left out of the check | calendar/01 #5 |
| A person taken off still sees the meeting | calendar/01 #32 |
| `calendar_busy` readable by everyone | calendar/01 #13 |
| Any link from Google is kept | calendar/02 #14 |

The probes ran as the 14 seeded people inside transactions that were rolled back.

## 4. Not checked
- Anything against real Google: scopes, repeated emails, sharing defaults (L-3).
- e2e and real Deno run in CI. The function tests here ran under the Node shim.
- Web build, lint and vitest were not re-run; those results are the builder's.

PASS

# P5 round 2: review of the sales functions and the message fixes (QA and security)

Tree: `wt/p5-review-c`, 08bcc062. Read first: migrations 45, 45b, 46, their pages, docs/02 F3, F4, F7, F16. The builders' reports only afterwards.
Database: kdb `rvc` (removed). Probes ran as signed-in people of all 14 roles and were rolled back, except one small fixture for the tests with two connections, which was removed again.

**Not run:** web unit tests, build, browser tests (no `node_modules` in this worktree, little memory), the real Supabase stack, Google itself (its answers were fed to `calendar_report` as service_role). The web part is judged from the code only. No mutants.

## Findings

### F-1 Medium. A no-show call that gets another person: the new person is not on the meeting
- **Repeat:** Sales Ops plans a C1 taken by the Sales executive. Save "No show". Open the call form, change only "Taken by" to the Account Manager, save. Then save it again as "Rescheduled" with a new time.
- **Happens:** the call belongs to the Account Manager, its new meeting still has Sales Ops and the Sales executive (`rescheduled 12.0 | scheduled 12.0-13.0 06,07`, owner 08). The Account Manager gets no message and no calendar entry; the person who gave the call away keeps it.
- **Should:** docs/02 F16: handing over the call does the same to the meeting.
- **Cause:** `private.call_moves_meeting` returns at once for `no_show`, before the people are changed. At the next save old and new owner are the same, so nothing is put right.
- **Smallest fix:** return early only when there is no meeting; for `no_show` skip the change of time but still swap the people. Tried in a rolled-back transaction: `no_show 4.0 | scheduled 4.0-5.0 07,08`, then `rescheduled 12.0 | ... 07,08`. Add this case to `03_call_meetings`.

### F-2 Medium. Somebody who lost the deal can still cancel its call, and nobody on the deal is told
- **Repeat:** a Sales executive plans a C1 they take themselves. The deal goes to another owner. The first one runs `update calls set status = 'cancelled'`: 0 rows, as the policy says. Then they cancel the meeting in the calendar.
- **Happens:** the meeting and the call are both cancelled (`cancelled 40.0 | cancelled`). Messages written: none, because only people on the meeting are told. Moving the meeting in the panel is refused (42501), but moving or cancelling it in Google Calendar is taken over for the call too.
- **Should:** migration 45 says "Nobody may write a call or a meeting they could not write before". The builder's report names this as a decision; it does not say that the new owner hears nothing.
- **Smallest fix:** in `private.meeting_moves_call`, on a cancellation by somebody for whom `private.edits_call_of(new.id)` is false (and for a change from Google whose organiser may not edit the call), tell the deal's owner and Account Manager, or the brand's Account Manager. Stricter: leave the call planned and take `meeting_id` off, so that the next save books a new meeting. The coordinator should choose.

### F-3 Low. A no-show call does not follow its meeting
- **Repeat:** save a call as "No show", then the organiser moves its meeting to a new time in the calendar.
- **Happens:** `no_show 30.0 | scheduled 33.0-34.0`. The meeting goes ahead, the call says no show at the old time and is not in "My calls". The meeting's page says "If you move or cancel it, the call moves or is cancelled too."
- **Fix:** in `meeting_moves_call`, a `no_show` call whose meeting moves to a time still to come becomes `rescheduled` with that time.

### F-4 Low. 2,000 waiting tasks in one statement are slow when no lead can be told
- **Measured** (shared, busy PC), 2,000 tasks in one statement as the Business Head:

| Case | Time |
|---|---|
| Handed in, the department's lead has a login | 1.9 s |
| Handed in, department without a lead (8 of 14 in the seed), giver cannot approve | 32.9 s |
| The same with the message trigger off | 3.0 s |
| Reviewer set, reviewer taken off (same department) | 38.0 s, 38.2 s |
| Only the due time changed | 1.6 to 2.8 s |

- One `could_approve_task` that says yes took about 10 ms, and it is asked for each task. 500 tasks took 12.7 s. The API's limit is 8 s (`07_hardening`); a cancelled statement is not caught by `when others`, so the change itself would be lost, against "Never stops the change". I did not test that limit.
- **Reach:** no page changes tasks in bulk, and imports and handovers write no messages. Only a direct API call gets there. Hence Low.
- **Fix:** work out `review_goes_to` once for each different reviewer, department, assignee, giver, brand and project in the statement, not for each task. Add a case without a lead to `02_task_messages`, which measures only the quick way.

### F-5 Low. A percentage the import accepts can lock the contract form
- **Repeat:** import `{"rate": 10.125, "basis": "ad_spend_pct"}` (accepted). Then correct only the number of that contract on the form.
- **Happens (from the code):** the form sends 10.125 back and `percent` in `performance.ts` takes two decimals at most, so every save is refused until the percentage is changed, which clears a SOW approval. docs/02 F4 says two decimals, and that form and import are checked alike.
- **Fix:** refuse more than two decimals in `private.performance_terms_problem`.

### F-6 Low. A meeting whose organiser has left is never sent to Google again
- **Repeat:** a Sales executive plans a call, it is in Google, then they leave. The new owner moves the call.
- **Happens:** the panel has the new time, but `calendar_work` does not hand the meeting out (`private.calendar_person` needs access), and no error is noted. Google keeps the old time for everybody on it.
- The rule is older than this work, but now every planned call depends on it.
- **Fix:** when a call moves and its organiser has no access, cancel that meeting and book a new one as the caller; at least show it on the call.

### F-7 Low. A SOW line draft can still meet an approval
- `draftSowLine` asks the status and then saves in a second request, with the version of the line only. An approval between the two does not change the line, so the draft saves and the database clears the approval. The window is one request long. The draft of the SOW itself is safe: the approval changes its version. Found in the code, not repeated.
- **Fix:** a small database function that saves the line only while its SOW is a draft without approval, in one statement.

### F-8 Low. A call moved to another deal leaves its meeting on the old one
- Only by a direct API call (`save_call` ignores the deal): the Head of Sales changes `calls.opportunity_id`; the meeting keeps the old deal, title and people.
- **Fix:** refuse a change of deal, brand or kind in `guard_calls` while the call has a meeting.

### Notes, no change asked
- The cap `50000000.0` from a file is right in the database, but the approvers' message says "cap paise 50000000.0".
- Somebody who may approve a task can ask `thread_mention_check('task_approval', ...)` which of up to 50 people may approve it too. Everybody else gets nothing. Not a secret, and the same as for the other internal types.
- Moving a call and its meeting at the same instant gives a deadlock: one of the two is refused, nothing is half saved, and the page says "Try again in a moment". The builder's report says so.

## What held

| Checked | Result |
|---|---|
| `save_call` on a deal, 14 roles | Saved: Founder, Business Head, Head of Sales, own Sales executive, Sales Ops, assigned Account Manager. The other 8: 42501. The same with a deal that has a brand |
| A meeting of another call, by hand or with a new call | Refused (`03_call_meetings`) |
| Cancelled, held early, put back, past to past, past to future | Call and meeting agree; a cancelled meeting is final and a new one is made. A plain update from cancelled to planned makes none until the form is saved |
| The two triggers | No loop in either direction |
| Google: moved, cancelled | The call follows |
| Clash about a meeting the caller may not see | Person and busy time inside the window only; no title, no id |
| Two people save the same call | One saved, the other `{"saved": false}`; one meeting |
| The same new id twice at once | One call, one meeting; the second is refused by the primary key |
| Odd input (minutes "abc" or 99999, no time, infinity) | Refused, or cut to 8 hours |
| Account review | Future or without a day: refused as held. Alert and `next_review_on` follow; a taken-back one counts no more. Six roles that may not edit the brand are refused (`03_call_meetings`, `client_reviews`). AM-08 itself: read, not run |
| Terms: who reads them | Founder, Business Head, Head of Sales, the Account Manager, Finance. The other 9 see no row; the table's column is closed |
| Terms: a change after the approval | Clears it on a SOW of a deal and on one without a deal, as signed-in person and as postgres. The same values, or 10 and 10.0, clear nothing |
| `could_approve_task` | Only the owner may run it, as `review_goes_to` and `person_sees`. The people come from the task trigger. The caller's claims were the same after 2,000 tasks and after an error thrown while they were switched; the task was still saved |

## Test files run

`calendar/01, 02, 03`, `triggers/performance_terms, sales, client_reviews, contract_life`, `notifications/02, 04`, `threads/01, 08`, `rls/01, 02, 27`.

```
kdb summary: files=14 tests=713 failed_files=1
```

The one was `triggers/sales` (8 of 163), while my own fixture was in the database. After it was removed:

```
ok triggers/sales.test.sql plan=163 ok=163 not_ok=0 errors=0
```

F-1 and F-2 have to be settled.

FAIL

---

# Second look (28 Dec 2026)

Tree: `wt/p5-look-c`, f7651393 (joined). Migration `20261227180000_47_sales_fixes.sql` and its pages; the builder's "Fix round" was read only after my own cases. Database: kdb `rvc`, 177 migrations (removed). Same limits as before: the web part from the code only; no build, web tests, browser tests or real Google.

## F-1 to F-8, repeated

| Finding | Now |
|---|---|
| F-1 | Fixed. No show, then only "Taken by": the new person is on the meeting, also after the new time |
| F-2 | Fixed. The one who lost the deal cancels: the call stays planned without a meeting; the deal's new owner and the Account Manager are told, with a link they can open |
| F-3 | Fixed, from the panel and from Google. Moved to a time that is over: stays no show |
| F-4 | Fixed. 2,000 tasks without a lead: handed in 2.7 s, reviewer taken off 2.9 s (were 33 and 38). Setting a reviewer on 2,000 waiting tasks took 8.3 s; no page does that |
| F-5 | Fixed. 10.125 and 0.001 refused; 10.12 and 10.120 accepted |
| F-6 | Fixed on the form. New meeting, same people, the mover is the organiser; the old one is cancelled and marked `organiser_left` |
| F-7 | Fixed. With two connections, the approval first: the draft waited, saved nothing, the SOW stayed approved |
| F-8 | Fixed. Another deal or brand on a call with a meeting is refused |

## Trying to break the fixes

| Tried | Result |
|---|---|
| An untied call planned again by two people at once | One saved, the other `{"saved": false}`; one meeting. A second save makes no second one |
| One person moves the call while the one who lost the deal cancels the meeting | Both go through; the call keeps its new time and is untied |
| The message to the wrong person | Not found. It goes only to people who can change the call, never to whoever took the meeting away. On a brand whose Account Manager changed: the new one, who can open the brand and the call |
| `could_change_call` | Only the database owner may run it. `call_change` through `can_see_thread_record` answers a signed-in person about themselves: true for the six roles that may change the call, false for the other eight |
| A remark on `call_change` or `task_approval` | Refused by `start_thread` (Business Head, Head of Sales) and by a direct insert (Business Head) |
| Grouping of the reviewer question | 600 mixed tasks (departments, givers, assignees, brands; some worked on by the giver or a head), against the old function asked for each task: handed in 460 messages, reviewers set 204, reviewer off and department changed 195. No difference. From the code: everything `can_write_task` and `can_see_task` read of a task is in the group, and who worked on it is asked for each |
| The organiser left, and the new time clashes | Nothing saved, nobody told, the old meeting as it was. With a reason: saved, reason kept. The clash shows no title and no id |
| Google: the same change twice, an old cancellation late, a change to an untied or a dropped meeting | Ignored, or only the meeting changes; the call is right and nobody is asked twice for a new meeting |
| `draft_sow_line` | Founder, Business Head and Account Manager only. Extra columns (archive, SOW) are not written |

## What is left, all Low

- **S-1. One test of the joined tree fails, so CI will be red.** `notifications/04_message_fixes` #47 expects that nobody signed in can run `work.page_day` and `work.page_time`. Commit a57f5599 opened them on purpose. They only write dates, so that is no risk. Fix: take these two out of the list in #47.
- **S-2. Nobody is told when the Head of Sales has no login** and neither the call's person, the deal's owner nor the Account Manager can act. The probe wrote no message. `alerts.sales_owner` asks for access, not for a login, and the Business Head is not tried. The deal page still says "Not in the calendar". Fix: take the first of Head of Sales and Business Head for whom `could_change_call` is true.
- **S-3. `organiser_left` stays when that person gets access back.** The meeting is not sent to Google until somebody changes it. Fix: in `calendar_work`, clear this error once the organiser has access again.

Notes, no change needed:
- An untied call that is saved without a change invites the person it still belongs to, also when that is who lost the deal or has left. The message could add "and check who takes it".
- docs/02 F16 says that somebody who lost the deal "can still move or cancel" the meeting. In the panel only cancelling works; moving is refused (42501). In Google both work.
- The builder writes that nobody signed in can ask `call_change` about somebody else. Whoever may change the call can, through `thread_mention_check` (up to 50 people). As with `task_approval`, that is no secret.

## Test files run

`calendar/01 to 04`, `triggers/performance_terms, sow_line_draft, sales, client_reviews`, `notifications/02, 04`, `threads/01, 08`, `rls/01, 02, 27`.

```
FAIL notifications/04_message_fixes.test.sql plan=47 ok=46 not_ok=1 errors=0      (#47, S-1)
kdb summary: files=15 tests=707 failed_files=1
```

No High or Medium is left. S-1 has to be changed before the merge, or CI stops it.

PASS

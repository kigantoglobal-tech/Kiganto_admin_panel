# P5 round 2: review of the new functions (QA first, security second)

Head 1f498d7f, compared with p1-foundation. Access rights (Operations Head, stand-in, read rights of update lines) are the other reviewer's. No code was changed. Web findings come from throw-away unit tests that render the real forms with a mocked server; database findings from a private kdb.

**Result: 1 High, 2 Medium, 7 Low.**

## Findings

### F-1 High. A complaint "only the Founder will read it" is sent to HR and the Business Head on the second press
- **Where:** `web/src/app/(app)/people/_components/PeopleForms.tsx`, `AskHrForm`.
- **Repeat:** as an Employee choose "This is about the Business Head. Only the Founder will read it", type a text, press Send while the connection is cut (or get any refusal). Press again, as the message says.
- **Happens:** React resets the form after its action. The radio goes back to "HR", but the form's own state stays "founder". The button still says "Send to the Founder" and the hint "Only the Founder reads this". Measured: first press sent `readers=founder`, second press `readers=hr`. The second one is saved as an open request, and the database tells HR and the Business Head. After a successful send the form is in the same wrong state, so the next complaint goes wrong too.
- **Should:** what the button says is what is sent.
- **Origin:** the form is older than this round (Q-45). The new text "Press again in a moment" now leads people into it.
- **Smallest fix:** send the choice from a hidden field with the state's value, take `name` off the two radios, and make them anew after each answer (as `MeetingForm` does with its round). Add the form to `refused-saves.test.tsx`. Not tried.
- The other forms with an action that hold `checked` in state: MeetingForm handles it; the rest save from onSubmit and are not reset.

### F-2 Medium. "It is not saved twice" is wrong for a text with a line break: the third press saves a second record
- **Where:** `web/src/lib/once.ts`, `nextOnceId`.
- **Repeat:** a "once" form with two lines of text. Press 1 is saved, its answer is lost. Press 2: "already saved". Press 3 without changing anything.
- **Happens:** a browser sends a line end as CR LF, so the values the server gives back have CR LF and the form has LF. The comparison takes that for a change and makes a new id. Measured: 2 rows with two lines of text, 1 row with one line. (`plainText` in tasks/_lib/schema.ts knows this already.)
- **Hits:** blocker, decision, client issue, HR request, leave, requisition; whoever gets them is told twice. **Not** invoice, payment, deal, contract, proposal: the first two have no multi-line field, the sales forms compare in the browser.
- **Should:** no change, no second record.
- **Smallest fix:** compare with `\r\n?` turned into `\n` on both sides.

### F-3 Medium. New task: a task that was never saved is reported as saved
- **Where:** `web/src/app/(app)/tasks/actions.ts`, `createTask`, the branch for `REPEAT`.
- **Repeat:** a Team Lead files "Monthly report" for client A, then the same title for client B to the same person with the same due time. The second press does not reach the server. Press again.
- **Happens:** the action finds the task of client A (same title, last hour) and compares only text, assignee, priority, effort and due time. It opens client A's task as if it were the new one; nothing is inserted. The task for client B is lost without a word. With another assignee it says "This task was already saved the first time you pressed, as KG-1", which is not true, and "Open it to change it" would take the first person's task away.
- **Should:** only the task of that press counts as saved.
- **Smallest fix:** compare client, department, project, SOW line, reviewer and source too; when they differ, say "You filed a task with this title in the last hour, KG-1. Look whether it is this one" and let the person save anyway.

### F-4 Low. The task of a handoff is still due at 18:30
`web/src/app/(app)/tasks/_components/HandoffData.ts:174` starts the due time with `T18:30`, the old end of the day. New task uses 19:30. `e2e/f09-f22-registers.spec.ts:698` pins 18:30 as well. Fix: 19:30 in both.

### F-5 Low. A daily report can go to a client minutes after the box is ticked
The job opens reports for two hours after the set time, "so that a contact ticked in the afternoon gets the first report the next morning" (`private.client_reports_tick`), and /reports says "starts the morning after". At 07:30 that window was before office hours; at 10:30 it is 10:30 to 12:30. Measured: ticked after 10:33, the report opened at 11:35 the same day. Fix: open only for contacts ticked before the set time, or change the sentence. The user may want to say which.

### F-6 Low. Recurring work that stops a second time tells nobody
Client paused: the lead is told. The client goes on, on notice with a known last day, and tasks are made again. The contract ends: no task and no message. The row in `private.recurring_stops` is cleared only when there is no known last day. docs/02 promises one message per stop. Fix: clear it when `v_missed` is null and `v_client.reason` is null, whatever the last day, provided a stop that is only "after the last day" does not then repeat.

### F-7 Low. Two messages that are lost
- Reviewer taken off a task while it waits for review: the department's lead, who has to review it now, is not told (`work_tasks_tell` looks at a new reviewer only).
- A deferred decision given to another decider: that person is told neither then nor when it is opened again (`work_decisions_tell`: status open, and only when the decider changes). The alert speaks after the new day.

### F-8 Low. A draft given out less than 24 hours before it is due
The assignee gets "gave you a task, due ..." and at the next run "Due soon" for the same time. docs/03 says not in that case. The job asks for the creation time and a change of assignee, not for leaving draft.

### F-9 Low. Edit the task: the second press after a lost answer blames somebody else
The first press arrived; the second says "Somebody else changed the same thing". Nothing is lost or doubled. Fix: when the stored value is already the typed one, answer "Saved".

### F-10 Low. Tick boxes that confirm are not kept
"This invoice was a mistake" (void), "I want HR and the Business Head to read it" and "This is right" on a payment are empty after a lost answer, although the message says nothing typed is lost. Safe, only untidy.

## What was checked

**1. Saves without an answer.** Every use of "once", "harmless" and "look" was listed.
- **"once", 21 kinds of record:** no trigger of these tables writes the id (searched in all migrations), and a signed-in person may insert it (column grants). Sent twice as the real role for HR request, decision, contact, invoice, payment, client issue and handoff: one row, the second is refused by the primary key. The rest by reading. A payment sent again asks about the double first, and ticking the box still meets the same id: no double payment.
- **"harmless":** unique keys, state checks or versions found for ad account, platform access, holiday, studio category, budget plan, brand member, KPI target, access request, remit, reviews, interviews (ask, book), leave and HR moves, handoff moves, deal moves, meeting answers, Meta leads, sending and reopening a client report, task moves, daily update, weekly summary. By reading, a second press sends no second message in those.
- **Kept text:** selects, tick boxes, radios, several values with one name (interviewers, channels of a budget plan), files (never in a form that is reset). Only F-1 and F-10 fail.
- **Not read to the end:** the functions behind creating, approving and cancelling a joiner, setup requests, and connections under Integrations.

**2. Messages.** Right person, once, none for the doer, right words and link: file, hand on, submit, return, approve, accept_handoff (also twice), follow-up of a decision, recurring work (none), handing on recurring work. Due soon: a second run is silent. It counts 24 clock hours, so for a Monday task it comes on Sunday, as docs/03 says.

**3. Tasks.** Requester and stranger cannot accept a handoff; accepting twice makes one task; a declined or done one makes none; "improvement" with a reference is refused. The assignee cannot change the priority. BH-06 and OPS-06 read the two sources, count by the due date and closing, and leave out cancelled tasks.

**4. Recurring work.** First day, 19:00 as a due time, Sunday skipped, pause and going on: right, but for F-6.

**5. Digest.** A reply that failed or was held back stands under "held back" only, any other under "replies" only; what goes beyond ten waits for the next digest; a digest that failed lists them again. By reading and the existing tests.

**6. New times.** The settings, the fallbacks in the functions, docs and training pages have the new values. Left: F-4, and F-5 as a consequence.

**7. Daily update lines.** 20+4 changed to 4+20 is saved; 24.5, 0, NaN and -Infinity are refused; a second tab without a version is refused; an open task of somebody else is refused; no hours stays "not given".

**Security:** besides F-1 nothing found. `/api/session` reads nothing and is not stored; `accept_handoff` asks for the caller's side before it says anything about the handoff.

## Runs

- kdb, 16 files, 971 tests, 0 failed: notifications/02, 03; delivery/02, 03, 08_digest_failed, 08_recurring_details; triggers/tasks_handoffs_p5, daily_update_lines, work_tasks, work_updates, client_reports; helpers/02, 03; kpis/02; alerts/04; threads/08.
- vitest, 24 files, 272 tests, all passed (keep-typed, forms, tasks, updates, handoffs, decisions, PeopleForms). None of them covers F-1 to F-3.
- Not run: browser tests, build, the full suite, mutants. F-1 and F-2 were not seen in a real browser; the line ends were checked with Node's own encoder.

FAIL

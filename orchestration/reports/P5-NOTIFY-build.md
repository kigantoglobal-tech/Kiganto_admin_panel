# P5-NOTIFY build: task and decision messages, replies in the digest, handoffs without a lead, Go to

Branch p5-notify, 27 Dec 2026. Findings A-1/M-1, A-3, A-7, A-8, A-9, A-10, S-7. Each was checked in the code first; all were true.

## What was built

**Tasks and decisions** (`20261227090000_44_task_messages.sql`)
- Two statement triggers on `tasks` (`private.work_tasks_tell`) and one on `decisions` (`private.work_decisions_tell`), through `threads.notify`.

| Kind | Who | When |
|---|---|---|
| `task_assigned` | new assignee | filed for them, handed to them, or leaves draft |
| `task_submitted` | reviewer, else the department's lead (`alerts.lead_of`, as the alert `task_review_waiting`) | handed in; or a new reviewer while it waits |
| `task_returned` | assignee, with the note | changes requested |
| `task_approved` | assignee | approved |
| `task_due_soon` | assignee | 24 hours before the due time (docs/03a) |
| `decision_needed` | decider | raised for them or handed to them, while open |

- They look at the columns, not at a page, so the "Edit the task" form of p5-tasks works: assignee and due date changed together are one message with the new date.
- `task_due_soon`: no existing job fits (the recurring job runs once a night, the alert engine and the update reminder belong to other rules), so there is a small one, `kiganto-tasks-due-soon`, every 15 minutes. `private.task_reminders` remembers the due time that was told (a private table like `private.recurring_stops`, not in the spec).

**Alerts, digest, links** (`20261227091000_45_alert_messages_and_links.sql`; shared functions patched in place, it stops if a line is not found)
- A-8: `alerts.tell` sends the first message of `remark_overdue`, `meeting_conflict` and `call_unclaimed` as the kinds docs/03a has for them. A late remark is emailed at once. No kind was added or removed, so the spec is unchanged.
- A-9: `alerts.handoff_owner`: the lead, else the head of the unit, else the Operations Head, else the Business Head. A lead who has left counts as none. The alert says that the department has no lead.
- A-7: `delivery.unread_replies` and a digest section "Replies you have not read". `delivery.held_back` is untouched.
- S-7: `threads.record_facts` (emails, pushes) and `kpi.record_card` link to the record: ad account, post, Studio item, meeting, invoice; meeting, handoff, blocker, decision. Also the alert `decision_overdue`.

**Web**
- S-7: `goToHref` and `recordRef` (was `brandSlug`): deals, projects, meetings, SOW lines, client issues, SEO, campaigns and creators in them, handoffs, blockers, decisions. In the chat of a whole record, Go to leads to the row of the remark one is on.
- A-10: "Meta attribution" and "Own brands in revenue" have no field, only "Fixed:" and what really holds. The server action refuses them too.
- The bell shows "Alert" for the three kinds of A-8.

## Decisions taken

1. **Quiet:** nobody signed in (jobs, migrations), an import (`kiganto.import_sheet`), a hand-over (`kiganto.handover`, it sends its own), and new recurring tasks. Those are filed for the lead a week ahead; `task_due_soon` tells the day before.
2. **Many at once:** one message per person, kind and statement, with the number, naming no task. There are no project or onboarding templates that make tasks today; if one comes and files its tasks in one statement, it is one message.
3. **Not twice:** no `task_due_soon` for work given less than 24 hours before it is due (that message named the time). The remark's own system line about a task made from it tells nobody already. A reply is not in the digest when its remark is there as waiting, or when it is under "held back".
4. **Text:** a task's key and title and a decision's title are named, as remarks and the digest already do. `threads.notify` drops whoever cannot open the record; who covers and cannot open it gets the general line.
5. **An alert set to critical** stays `alert_raised`, because only that kind goes by WhatsApp.
6. The three kinds go to who covers *alerts*, as before (`access.cover_of`).
7. `task_due_soon` is 24 hours on the clock, also over a weekend, as docs/03a says. Quiet hours hold the push.
8. A-10 is in the web app only. The two keys stay in the database; nothing reads them.

## Left or uncertain

- A remark on an SEO row or a campaign is read by everyone who can open the brand. Go to now opens the SEO or influencer page, as the row's own badge does; somebody whose role has no such page sees the no-access panel there. Emails still open the brand for these.
- A task taken away from somebody, and a due date that moved, send nothing: docs/03a has no kind for them.
- If the lead hands work in for somebody and there is no reviewer, nobody is told (the lead did it). The alert `task_review_waiting` still comes.
- e2e was written and linted, not run.

## Gates

pgTAP, private kdb `ntf` (removed), fresh `up`, 162 migrations, all 191 files in 3 parts at the same time:
```
kdb summary: files=63 tests=7775 failed_files=3   auth/session_check #10 (known gap), kpis/30_delivery_kpis, triggers/person_setup
kdb summary: files=64 tests=4924 failed_files=2   kpis/06_home, triggers/billing
kdb summary: files=64 tests=5131 failed_files=2   kpis/04_later_changes, triggers/client_reviews
```
All but the known gap were "ERROR: deadlock detected" between the parts. My own new test took a table lock then (`alter table ... disable trigger`); that is changed. The six files and both new ones again, alone:
```
ok kpis/30_delivery_kpis 340, kpis/06_home 59, kpis/04_later_changes 72, triggers/billing 78, triggers/client_reviews 19, triggers/person_setup 139
ok notifications/02_task_messages 54, notifications/03_replies_kinds_links 35
kdb summary: files=8 tests=796 failed_files=0
```
`triggers/work_tasks` #135 failed once when it was the very first file on a new database (it counts the keys KG-10xx, and its own tasks got such keys), and passed after that. It does not depend on this change, but I did not run it on the branch without it.

New tests without the change, and mutants:
```
without the triggers                        not ok 2, 5, 7, 8, ...
1 imports are not quiet                     not ok 25
2 a moved due time is not told again        not ok 43, 44
3 a lead who left gets the alert            not ok 30, 31, 32
4 a held-back reply is listed twice         not ok 15
```
Speed, 2,000 tasks in one statement: 1,647 ms with the messages, 2,006 ms without (five earlier runs: 1,462 to 1,948 with, 1,427 to 1,768 without). One message.

Web: typecheck 0, lint 0, prettier clean. `pnpm test`: first run 1 failed of 3,648 (`internal-links`: page prefixes in `model.ts`, fixed). Second run 3,646 passed and 2 timed out at 5 s while the database tests ran (`client-values`, `recurrence`); alone: 29 passed. `node --test scripts/`: 102 of 103 passed, 0 failed. `python spec/spec.py`: no diff.
Not run: Deno (`_shared/render.test.ts` has a new assertion), Playwright, a build.

## Files outside this task's own area

- Shared SQL functions changed in place: `alerts.tell`, `access.cover_of`, `private.alert_facts`, `alerts.rule_handoff_not_accepted`, `alerts.rule_decision_overdue`, `delivery.digest_items`, `delivery.digest_title`, `threads.record_facts`, `kpi.record_card`. `delivery.mark_held_back` is redefined.
- Tests that pinned the old kind or link: `alerts/05_other_rules`, `09_meeting_conflict`, `09_sales_rules`.
- Web, also touched by other branches: `components/threads/{model,data}.ts`, `PopoverProvider.tsx`, `admin/settings/_lib/settings.ts`.
- e2e: steps in `f08-tasks` and `f09-f22-registers`; `f08-tasks` and `qa-p1t14-pages` also remove their notifications.
- Docs: 02 (F8, F9, F22, job table), 03 §5 and §6, runbook, training (everyone, employee, team_lead).

## Fix round (28 Dec 2026)

After P5-round2-functions-review (F-6, F-7, F-8) and the browser test f08. One new migration, `20261227175000_46_message_fixes.sql`; shared functions are patched in place.

| What | Now |
|---|---|
| F-6 | A stop is over when tasks are made for all days ahead, also with a known last day, so the next stop is told. A stop that is only "after the last day" is told once, also for monthly work with nights on which nothing falls behind that day. New: a client who is back from a pause when the last day is only days away is a new stop as well. For that `private.recurring_stops` has a column `after_last_day`. "After the last day" and then "the client has left" stay one stop |
| F-7, reviewer | While work waits, whoever has to review it now is told when the reviewer is taken off or changed, or the department changes. Not when it is the same person as before, and not the person who made the change |
| F-7, decision | A deferred decision that is handed on tells the new decider ("It is deferred until ..."). A decision that is opened again tells its decider |
| F-8 | Leaving draft counts as giving the task out: no "Due soon" when that was less than 24 hours before |
| Nobody hears of work handed in | `private.review_goes_to`: reviewer; department's lead; whoever gave the task; the owner of the alert `task_review_waiting` and the Team Lead step of its ladder; head of the unit; Business Head. The first with a login. From whoever gave the task on, only somebody who could approve it (`private.could_approve_task`, the question Home asks for "work to review", asked through `threads.person_sees`, which stays the only function that switches claims). Never the assignee or the person who hands it in |
| Times | `work.page_time` and `work.page_day` write "Fri 5 Mar, 6:30 pm", with the year when it is another one, as `lib/format.ts`. Used in every task and decision message and in the text of the handoff alert |

Decisions:
- A reviewer who is named but has no login or has left is passed over in the same way; before, nobody heard of that either.
- When the lead hands work in for somebody, the next one up is told. That was listed as a gap above.
- The other alerts (`alerts.at_text`) still write 15:00. They belong to all alert rules and I left them.
- The alert `task_review_waiting` itself is unchanged: it still goes to a lead without a login and then upwards.
- e2e `f08-tasks` keeps its named reviewer: another spec may link the seeded lead at the same time, so the other way is tested in pgTAP only.

Tests: `notifications/04_message_fixes` (43, new); `02_task_messages` has the new way of writing times. Without the fix 16 fail on what they check, and 8 more only because the new functions were empty stand-ins there. Among the 16: 7 (nobody told), 24 (reviewer taken off), 28 (deferred decision), 33 (draft) and 37 (second stop). Mutants:
```
1 anybody with a login is told                  not ok 11, 18
2 a stop ends whenever nothing was left out     not ok 39, 40, 41, 42
3 told again though the same person reviews     not ok 25
4 back for the last days is not a new stop      not ok 42
```

Runs (kdb `ntf`, removed; one file after another):
```
notifications, delivery, triggers, alerts, threads, handover, schema, rls/01, kpis/06_home
kdb summary: files=107 tests=9114 failed_files=1     threads/08_claims #2
```
That failure was right: my first version switched claims in a function of its own, and only `threads.person_sees` may do that. Now it is asked through it, with the type `task_approval` in `can_see_thread_record`. Then a fresh database (169 migrations):
```
notifications, threads, delivery/08*, triggers/work_tasks + tasks_handoffs_p5, alerts/02 05 90, rls/01, handover/02
kdb summary: files=26 tests=933 failed_files=1       threads/01_shape #24
```
`threads/01_shape` #24 lists the callers of `threads.person_sees`. I added `private.could_approve_task` to that list: the people it is asked about are worked out by the task trigger, and nobody signed in may call it. **Please have the security reviewer look at this one line.** After that `threads/01_shape`, `rls/03_policy_shape_t04`, `alerts/08_round3`, `alerts/qa_r3_recheck` and `triggers/daily_update_lines` were run on the same database: `files=5 tests=265 failed_files=0`.
The mutants above ran on the first version; mutant 1 is the same line in both.
Web: `internal-links` and `recurrence` 31 passed; `scheduled-jobs` 7 passed. No web file changed.

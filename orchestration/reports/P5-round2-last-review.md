# P5 round 2: last review (QA and security): messages, projects, menu and lists, the joined state

Head `ec9d60fd`, worktree `wt/p5-review-d`. No code was changed. Database: private `kdb-rvd`, all 175 migrations, fictional data. Probes ran as signed-in people (role `authenticated`, own claims).

**Result: 0 High, 1 Medium, 6 Low.** The joined functions hold every earlier change.

## Findings

### F-1 Medium. A corrected message is sent to people who may no longer read the record
- **Where:** `threads.after_message_update` (20261227150000), the line `update public.notifications set body = left(new.body, 140) where thread_id = t.id and link_query = v_query`.
- **Repeat:** the Team Lead writes "Hello @Am old text" on a task; the Account Manager is told. The Account Manager loses the brand: they read 0 rows of the task and 0 of the chat. The Team Lead then edits the message to "Hello @Am NEW SECRET". As the Account Manager: `select body from notifications`.
- **Happens:** `remark_mention: Hello @Am NEW SECRET`. The first 140 characters of the new wording reach the notification row, which the bell reads and which is in the realtime publication. There is no time limit for edits, so this can be weeks later. The same for a stand-in whose cover has ended (by reading).
- **Should:** nobody gets text written after they lost the record. `threads.notify` asks this for each new notice; the correction does not.
- **Smallest fix, tried in a rolled-back transaction:** add `and threads.person_sees(n.recipient_id, t.record_type, t.record_id, threads.spot(t.record_type, t.page_key, t.anchor))` to that update. The Account Manager keeps the old text, the owner gets the new one. Add the case to `threads/14_message_changes`.

### F-2 Low. An answer sent in the same moment does not stop the rewriting of an instruction
- **Repeat:** two sessions. The owner's answer is inserted and not committed yet; the raiser edits the first message; the answer commits.
- **Happens:** both are saved: "Do A" became "Do Z" under the answer "done A". The guard looked before the answer was visible, then waited for the lock and did not look again. The window is milliseconds in real use, and "Edited" with the first wording is shown.
- **Smallest fix:** ask "has somebody answered" again in `after_message_update`, after its `for update` on the thread, and refuse there.

### F-3 Low. A reaction stays under a wording it was not given for
- **Repeat:** the owner reacts "acknowledged" to an instruction and writes nothing. The raiser changes the wording.
- **Happens:** the edit is allowed and "acknowledged" with the owner's name stands under the new text. The chat says "Edited", and a line follows only if the owner's read mark is set (in the page it is; through the API alone there was no line).
- **Smallest fix:** set reactions on the first message to `none` when its wording changes; or say in docs/03 that a reaction is for the first wording.

### F-4 Low. A kept draft writes over a newer correction without a word
- **Repeat (throw-away unit test, removed again):** open Edit, type "Pause set B", close the chat. In another window correct the same message to "Pause set C". Open the chat, press Edit, Save.
- **Happens:** the form shows the draft and takes the newer version as the one it was begun on, so the save goes through: "Pause set C" is gone. docs/03 §1 promises that the form shows both. Only one's own messages are concerned.
- **Smallest fix:** keep `edited_at` with the draft and start `seen` from it (`MessageTools.tsx`, `EditForm`).

### F-5 Low. `G` then `H` does not go home from the Inbox, Updates tab
- **Repeat (by reading, not tried in a browser):** Inbox, Updates, choose a line with `J`, press `G`, `H`.
- **Happens:** the Inbox has its own `H` (snooze). Its listener is on `document` and runs before the one on `window`: the snooze window opens, and the page does not change.
- **Smallest fix:** let `InboxLayout` leave a key alone that follows `G`, by a shared "going" mark in `lib/shortcuts.ts`.

### F-6 Low. `menu_counts` costs more with every alert ever closed
Measured per call, average by role, on this PC:

| Alerts in the table | Employee | Team Lead | Founder |
|---|---|---|---|
| seed only | 28 ms | 28 ms | 39 ms |
| 20,000, of them 1,333 open | 71 ms | 114 ms | 185 ms |
| 120,000, of them 1,333 open | 151 ms | 204 ms | 187 ms |

- **Why:** the policy of `alerts` is asked for every row before the state is, so the closed ones are read too (plan: sequential scan, 19,992 rows thrown away for 8). The rest is `my_alerts()`, which the Alerts tab uses as well.
- **What 200 people cost:** a hidden tab does not ask. With 200 tabs in view, one call a minute: about 6 s of database time a minute at the start (a tenth of a core), 15 to 20 s with 20,000 alerts, about 30 s with 120,000 (half a core, all day, for the numbers in the menu). Fine for the opening, not for the second year. New messages add calls.
- **Cheaper, in this order:**
  1. In the page: the one-minute timer need not ask for the menu. Read it on news, on the person's own action, when the tab comes back, and else every 5 minutes (`MenuCounts.tsx`). A fifth of the calls.
  2. In the database: give `my_alerts()` the ids of the open alerts first (a small definer function over the partial index, `a.id = any (array(select ...))`); the policy still decides. Tried with 120,000 alerts: same rows for all 14 roles; 34 ms instead of 141 for an Employee, 95 instead of 187 for a Team Lead. For the Founder and Business Head it was slower (about 275 instead of 162), and for the Digital Marketing Head too, so they need the present form, or ids narrowed further (own, covered, escalated).

### F-7 Low, older than this round. An AI or Tech project can pass its internal approval by a detour
- **Repeat:** as the Account Manager of the brand, with a project that waits for approval: update `status = 'active'` together with unit and department of Social Media, then the unit and department back to Tech.
- **Happens:** the project stands in Tech as active, `needs_approval` true, `approved_at` empty. Directly the same step is refused, and `build` stays refused after the detour. No page offers it, only the API, and the audit log has both moves. The branch for other units returned early before this round as well.
- **Smallest fix:** in `private.tech_projects_flow`, refuse a change of unit out of AI and Tech while `needs_approval` is true and `approved_at` is empty.

## What was checked

**1. Messages.** All 14 roles, on a task remark, through the tables:
- Another person's message, a system line, moving a message to another remark, deleting: 0 rows or refused for everybody, the Founder included. Reacting in somebody else's name, muting somebody else, writing `removed_at` of a file or `thread_id` of a reaction: refused.
- After a removal nobody reads text, first wording, mentions or files in the tables, and no notification has the text. The file: gone for all but the person who uploaded it, while the remark is open (docs/03 says "nobody else"). A download link lives 60 seconds. The search has no messages in it.
- The audit log keeps the text, for the Founder and the Business Head, when they may read the remark (as docs/03 §1 says); the content columns are closed to a direct read.
- An email that waits after a removal is skipped, one after an edit has the new text (test 14, and by reading `delivery.plan`, `claim`, `digest_items`, `unread_replies`).
- Mention in a correction: refused for who cannot see the record; not told twice.
- Overdue clock and EMP-06: reacting changes nothing; an answer taken back opens the remark with its old reply-by. An answer removed after the reply-by still counts as on time in the KPI: this is what docs/03 says. Resolve, remove the first message, reopen: possible, and every step stands in the chat.
- Mute: only `remark_reply` with reason reply or watching; escalation, mention, done-check and assigned still come.
- Two edits of one message at once: the second gets 0 rows, nothing is mixed.
- `founder_only`: an HR request is no record a remark can be on, so none of the new functions reaches it; its audit rows stay closed to all but the Founder (by reading).

**2. Projects.** `create_project` for the 14 roles, 6 combinations of department and brand each: only Founder, Business Head, unit heads, the Team Lead in their own department and the Account Manager for their brand; Sales, HR, Talent, Finance, Portal Admin and Employee never. The list of the form agrees. A bad step (no name, no day, not a day, not an object) leaves no project behind. Wrong first state, end before start, owner from HR, unknown department: refused. `project_steps`: only the Founder and the Business Head; empty names, numbers and more than 10 are refused. `access_target` answers a hidden and a missing project the same. The tabs Influencers and Studio ask the role first and read under the same policies as their own pages; the campaign budget shows only where `/agency/influencers` shows it.

**3. Menu and lists.** Counts run as the caller; a remark on a closed record is not counted. Saved views: nobody writes one for somebody else or gives theirs away; sharing refused for an Employee; one that was taken away is gone for the others; the same name twice is refused, also on bringing an old one back. Shortcuts: not while typing, in windows or menus, with Ctrl, Alt or Meta, held down or switched off. Filters, sorting and the alert strip read under the policies of the person (by reading).

**4. The joined state.** The definition of every function was taken after each 20261227 migration, and every line a migration added was looked for in the last definition. 49 functions are touched by two or more. Each line that is gone was replaced on purpose by the later migration; I read all of those replacements. **No change is lost.** `private.guard_calls` is touched once in this round (120000). Policies altered twice (`audit_log_select`, `hr_requests_update`, `leave_requests_update`): the last text has the earlier rules.

| Function | Migrations (20261227...) | Verdict |
|---|---|---|
| `alerts.rule_daily_update_missing` | 031000, 070000 | Holds; an earlier line was replaced on purpose |
| `alerts.rule_decision_overdue` | 091000, 100000 | Holds, every line is there |
| `alerts.rule_handoff_not_accepted` | 091000, 175000 | Holds; an earlier line was replaced on purpose |
| `alerts.rule_weekly_summary_missing` | 031000, 070000 | Holds; an earlier line was replaced on purpose |
| `alerts.run` | 011000, 080000 | Holds, every line is there |
| `assign_policy` | 000000, 002000 | Holds, every line is there |
| `audit.secret_columns` | 002000, 030000 | Holds, every line is there |
| `brand_work_lines` | 070000, 110000 | Holds, every line is there |
| `can_read_audit_content` | 000000, 001100 | Holds, every line is there |
| `can_write_task` | 000000, 010000 | Holds, every line is there |
| `can_write_task_columns` | 000000, 100000 | Holds, every line is there |
| `daily_update_board` | 010000, 031000, 070000 | Holds; an earlier line was replaced on purpose |
| `decide_joiner_setup` | 000000, 002000 | Holds; an earlier line was replaced on purpose |
| `decide_setup_request` | 000000, 001100 | Holds, every line is there |
| `delivery.digest_items` | 091000, 166000 | Holds, every line is there |
| `delivery.held_back` | 002000, 040000, 166000 | Holds; an earlier line was replaced on purpose |
| `delivery.plan` | 002000, 070000, 150000 | Holds, every line is there |
| `kpi.delivery_update_facts` | 031000, 070000 | Holds; an earlier line was replaced on purpose |
| `kpi.summaries_due` | 031000, 070000 | Holds; an earlier line was replaced on purpose |
| `leave_facts` | 000000, 080000 | Holds; an earlier line was replaced on purpose |
| `private.after_people_request` | 000000, 001100 | Holds, every line is there |
| `private.alert_facts` | 000000, 091000 | Holds, every line is there |
| `private.ask_for_leave_decision` | 002000, 080000 | Holds; an earlier line was replaced on purpose |
| `private.can_read_record_content` | 000000, 080000 | Holds, every line is there |
| `private.guard_hr_requests` | 001100, 002000 | Holds, every line is there |
| `private.guard_leave_requests` | 000000, 080000 | Holds, every line is there |
| `private.guard_tasks` | 000000, 100000 | Holds, every line is there |
| `private.handover_kinds` | 000000, 002000 | Holds, every line is there |
| `private.home_facts` | 001100, 031000, 070000 | Holds; an earlier line was replaced on purpose |
| `private.home_waiting` | 000000, 001100, 010000 | Holds, every line is there |
| `private.hr_requests_hidden` | 000000, 001100 | Holds; an earlier line was replaced on purpose |
| `private.import_cell_check` | 030000, 121000 | Holds; an earlier line was replaced on purpose |
| `private.monthly_reports_tick` | 031000, 070000 | Holds, every line is there |
| `private.schedule_kiganto_jobs` | 020000, 070000 | Holds, every line is there |
| `private.send_update_reminders` | 070000, 165000 | Holds, every line is there |
| `private.setting_problem` | 130000, 165000 | Holds, every line is there |
| `private.setting_rule` | 070000, 130000, 165000 | Holds, every line is there |
| `private.tell_about_tasks` | 090000, 175000 | Holds; an earlier line was replaced on purpose |
| `private.tell_tasks_due_soon` | 090000, 175000 | Holds; an earlier line was replaced on purpose |
| `private.tell_the_other_one` | 000000, 001100, 002000 | Holds; an earlier line was replaced on purpose |
| `private.work_decisions_tell` | 090000, 175000 | Holds; an earlier line was replaced on purpose |
| `private.work_tasks_tell` | 090000, 175000 | Holds; an earlier line was replaced on purpose |
| `setup.apply_request` | 001100, 002000 | Holds, every line is there |
| `setup.joiner_checks` | 000000, 001100 | Holds, every line is there |
| `setup_request_card` | 000000, 001100 | Holds, every line is there |
| `tasks.create_recurring` | 060000, 175000 | Holds; an earlier line was replaced on purpose |
| `weekly_summary_board` | 031000, 070000 | Holds; an earlier line was replaced on purpose |
| `work.in_panel_on` | 031000, 070000 | Holds; an earlier line was replaced on purpose |
| `work.panel_opened_on` | 070000, 165000 | Holds; an earlier line was replaced on purpose |

## Runs

- pgTAP on a fresh database, 23 files: `kdb summary: files=23 tests=900 failed_files=0` (threads 03, 06, 07, 10, 12, 14; rls 01, 23, 44, 45, 93; triggers projects_for_all, milestone_moved, tech_approval, tasks_handoffs_p5, daily_update_lines; delivery 03, 08_digest_failed, 09; notifications 02, 04; calendar 03; helpers 03).
- vitest, 39 files (threads, layout, views, alerts, shortcuts, sort, projects, tech, tasks page, brand pages): the first run had 1 failed of 457; I did not keep its name. The second run, nothing changed: 457 passed. One test there is unstable.
- Not run: the full suites, mutants, a build, a browser. Storage and realtime are stand-ins in kdb, so realtime payloads were judged by the publication and the policies.

FAIL

## Second look

Head `84ac5a6f`, worktree `wt/p5-look-d`, private `kdb-rvd` with all 179 migrations. The `FAIL` above is the verdict of the first look.

**F-1 to F-7 are fixed. Two Low points are left, none of them High or Medium.**

### My own cases again

| | Now |
|---|---|
| F-1 | The Account Manager who lost the brand keeps "Hello @Am old text"; the new wording is in no row of theirs |
| F-2 | Two real sessions: the edit waits, then is refused, "Somebody has already answered this". The same when the owner marks it done meanwhile. The other way round (edit first) the answer comes after the new wording, as it should |
| F-3 | The reaction on the first message is `none` after the edit |
| F-4 | The form shows both wordings, and a plain Save is refused (the builder's new test is my case; it passes) |
| F-5 | `H` after `G` is left to the shell (`inbox-keys.test.tsx`, and by reading) |
| F-6 | Without news the menu asks about every 5 minutes. The cost of one call is as it was; the second step (open ids first in `my_alerts()`) is still open and can wait |
| F-7 | Refused, straight and with the move |

The table of the 14 roles gives the same answers as before.

### Left

**L-1 Low, older than this round: a changed proposal goes to work without a new approval.**
- **Repeat:** a Tech project whose proposal was approved and not sent yet. As the Account Manager change the scope: the approval is gone, as it should be. Then `proposal_drafting`, `on_hold`, `build`. Or `cancelled`, then `planning`.
- **Happens:** all accepted; it ends as `build`, `needs_approval` false, not approved. The page offers these steps too (`projectSteps`, by reading). By the same rule a second proposal that the approver sent back can take this way.
- **Why:** `needs_approval` is false for good after the first approval (`tech_projects_track`). docs/02 F26 says "a change after the approval asks for it again", but closes hold and cancel only for one that was "never approved". Sending the proposal stays refused without an approval.
- **Smallest fix:** set `needs_approval` to true again whenever the approval is taken away or the project goes back to drafting. `tech_detour` pins "proposal_drafting false not approved" and changes with it. If the first approval is meant to be enough, say so in F26.

**L-2 Low: an edit racing "make a task of this message".**
- **Repeat:** two sessions: `promote_thread` not committed yet, the author edits the message, both commit.
- **Happens:** the message says "CHANGED", the task says "Do D". The window is milliseconds, and the first wording can be looked at.
- **Smallest fix:** the new check after the lock (F-2) asks for `promoted_task` and `promoted_decision` too, for any message.

### Tried to break, held

- **Copies of the new wording,** for somebody who lost the record: named again in the correction, a second correction that names somebody else, taken out and named again (refused), digest, search, reactions, messages, audit log: nothing. The person newly named gets it. A removal still empties the old notice.
- **Waiting emails:** 9 hours on, `send` for who reads the record, `skip / no_access` for who lost it. They carry title and link only. Pushes go through the same check in `delivery.plan`; I had no device in the test, so that is by reading. Quiet hours and waiting are unchanged.
- **Realtime:** the row of who lost the record is not updated, so nothing is sent for it. By reading; kdb has a stand-in.
- **KPI remark with 200 people told,** half of whom may read it: 100 have the new wording, 100 the old one. The edit took 235 ms, one that names somebody 449 ms.
- **Projects:** never approved, then cancelled and to planning; `needs_approval` typed by hand; no department; no brand; a department of another unit; out to Management, active there, and back: all refused, or no change. Imports are not bound, as the migration says.
- **Casts (`9e954610`):** each one that went stood only for a missing type. No argument or column changed, and `pnpm typecheck` is clean. The three helpers that take `Record<string, unknown>` (tech, KPIs, reviews) still do not check the names of arguments, as before.

### Runs

- pgTAP, 18 files: 15 passed at once. `threads/03`, `threads/14` and `notifications/03` failed only because the rows of my two-session test were still in the database. On a fresh one: `files=3 tests=151 failed_files=0`.
- vitest, 89 files (threads, layout, notifications, shortcuts, and the pages the cast commit touched): 1139 passed, 0 failed. The unstable test of the first look did not show.
- `pnpm typecheck`: clean. Not run: full suites, build, browser.

PASS

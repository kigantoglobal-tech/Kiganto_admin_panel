# P1-T15 re-check, round 2 (combined QA and security)

Reviewer: one combined re-check agent (speed rule 2). Worktree `admin_panel-p1-t15`, branch p1-t15, PR #14.
Verdict head: **`4756081`**. It is the round 2 build `a622027`, plus the foundation merge (P1-T04b, P1-T12,
P1-T13, 14c), plus the p1-t14 round 2 merge, plus `e0298c9` (the delivery cron files expect 8 jobs), plus the
coordinator's pin commit `4756081`. The working tree has no changes apart from this report.

Where the evidence comes from:
- **My own kdb (`kdb-t15r`)**: a fresh `up` with 44 migrations and the seeds. Every probe ran in a
  rolled-back transaction. Probe file:
  `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t15r\probe.sql`. Mutant driver:
  `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t15r\mut.py`.
- **Reading the code.**
- **GitHub CI.** No local e2e was run (speed rule 1).

`kdb.sh all` started after the coordinator's two test edits were on disk (01:47). They were committed
unchanged as `4756081` (01:53), and no migration changed between them. So the run below is a run of `4756081`.

## Gates

| Gate | Result |
|---|---|
| `kdb.sh all` (fresh up, timeout 2700 s) | `kdb summary: files=77 tests=6181 failed_files=1`. The only failure is `auth/session_check.test.sql` #10, the known stand-in gap. |
| Files that matter here | all pass: work_updates 87/87; alerts/04 33/33; alerts/07 44/44; alerts/qa_p1t13_probes 199/199; delivery/01_cron 33/33; delivery/qa_p1t12_r3_probes 67/67; rls/28 31/31; rls/qa_p1t04b_probes 36/36; triggers/work_tasks 118/118 |
| Web | `typecheck=0`, `lint=0`, "All matched files use Prettier code style!", `Test Files 53 passed (53)`, `Tests 810 passed (810)` |
| Spec | `python spec/spec.py`: "ok: 113 tables, 1577 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2497 schema tests". The tree is unchanged afterwards. |
| CI on `e0298c9` (run 51427957221) | FAIL: `alerts/qa_p1t13_probes` #167 and #170, and `delivery/qa_p1t12_r3_probes` #17. These pins assumed the old params and only two notification writers. The coordinator re-pinned them in `4756081`. |
| CI on `4756081` (run 51429987390) | **success**: database tests and e2e, web, edge functions, spec check |

The round 2 build report lists two foundation failures, `qa_p1t04b_probes` #27 and `work_tasks` #25, #26,
#30 and #40. Both pass on this head; the p1-t14 round 2 merge resolved them.

## QA

### Round 2 fixes

| Item | Check | Result |
|---|---|---|
| QA-1: a day not owed is never late | work_updates covers a holiday, the Mon-Fri person's Sunday and an approved-leave day, each filed days later: `is_late = false`, and the board shows them as submitted. My probe R6 filed as the Employee (authenticated) for an approved-leave day 30 days back, at now: `is_late = f`. | **Fixed** |
| | `work.daily_update_is_late` is now the only place is_late is computed. `work_daily_updates_flow` (D3) calls it for authenticated and service_role writes and freezes it once submitted. 05c's own is_late code is gone, because 07 replaces `private.guard_daily_updates`. | |
| | Edge case the builder accepts: leave approved after a late update was filed does not clear `is_late`. | |
| QA-2: the weekly label | `weeks.ts`: `weekText` gives "Week of <week_start - 7>" and `dueText` gives the due time from `due_at`. The remark label is "Social media · weekly summary, week of DD Mon" (pinned in work_updates, and `summaryLabel` has a unit test). The alert title and text name the covered week ("week of 22 Feb", alerts/04). | **Fixed** |
| QA-3: the reopen reason is kept | `Conversation.onAction` now returns true or false. `ReopenAction` clears and closes only on true. The reason is posted through `send` after the move, so a failed post stays as "Not sent" with Retry. Focus goes back to the Reopen button. `send` is declared before `onAction` (line 272 against 310), so the deps array is safe. 4 unit tests in `ReopenAction.test.tsx`. | **Fixed** |
| 05c's guard is the one rule for future days | R7, as the Employee: a future draft is accepted. Submitting that draft gives `42501` "daily_updates.work_date: an update is submitted for today or an earlier day (IST)". Inserting a future day already submitted gives the same 42501. 07's old D1 (22023) and its duplicate day freeze are gone. `errors.ts` maps 05c's two messages. | **Correct** |
| The times live only in settings | Live functions that still read `'cutoff'` or `'remind'` (`pg_get_functiondef` over alerts, work, private, public, threads, delivery): **0 rows**. The only SQL fallbacks are in `work.daily_update_due`, `work.weekly_summary_due` and `work.daily_update_reminder_at`. 05c's and 09's copies are replaced. The web has no time constants (grep for `19:00`, `11:00`, `cutoff` and `remind` finds only test fixtures and comments). alerts/04 #32 moves the cut-off to 20:00 in settings and shows the moved alert and its text. | **Correct** |
| The param keys are dropped and refused | R5: the seeded rows hold `daily_update_missing {}` and `weekly_summary_missing {}`. `params_problem` refuses `{"cutoff"}`, `{"remind"}` and `{"due"}` ("take exactly these keys: none") and accepts `{}`. All 45 rules' current params are still valid (`bad = 0`). `alerts.param_spec` differs from P1-T13's only in these two rows. | **Correct** |

### The reminder (QA side)

On a fixed Wednesday, 3 Mar 2027:
- Nothing goes out at 17:59 IST.
- Reminders go out at 18:01 IST. The title is "Your daily update for Wed 03 Mar is not submitted", with no body, low priority and a link to `/updates?view=mine&date=…`.
- A second run sends 0.
- Nothing goes out on a holiday, on a Sunday or after the cut-off.

My own probes:
- **R2**: exited (06), notice with exit_on passed (07), `daily_update_required = false` (08) and `on_leave`
  (13) are all excluded. A person with only a draft (10) is still reminded, which is correct.
- **R4**: if the reminder time is moved earlier the same day after a run, no second reminder goes out (max 1
  per person). A malformed reminder setting falls back to 18:00 IST.

### Mutants (4, the maximum; on kdb, each a one-line `create or replace`, the file run, the original restored and compared with `pg_get_functiondef`: identical each time)

| # | Mutant | Result |
|---|---|---|
| M1 | `send_update_reminders`: `and auth_hooks.person_has_access(p.id)` becomes `and true` | **SURVIVED**. work_updates passes 87/87 (see QA-R1) |
| M2 | `send_update_reminders`: `and work.daily_update_owed(v_day, p.id)` becomes `and true` | KILLED: work_updates #83, #84, #85 |
| M3 | `send_update_reminders`: the once-per-day check becomes `and false` | KILLED: work_updates #82 |
| M4 | 07b `schedule_kiganto_jobs`: the environment guard becomes `if false` | KILLED: delivery/01_cron #5 and #6; qa_p1t12_probes #67 |

A driver bug left M1 live for a few minutes during the first attempt. I restored the function by hand and
checked its `prosrc` against the 07 migration body (they match) before the clean run above. No test file ran
against the mutant except the clean run.

### QA findings

- **QA-R1 (Low): no test pins the reminder's access rule.**
  - M1 survives. Removing `person_has_access` changes nothing that is tested, because the
    employment_status filter already excludes `exited`.
  - The gap is a person on notice whose `exit_on` has passed but whose status has not been changed yet. My
    probe R2 shows the code handles it correctly (07 got none).
  - Ask: add one work_updates case, for example 07 Sales ops on notice with `exit_on = today - 1`, which
    gets no reminder.
  - In a fixed-`p_now` test, `person_has_access` reads `now()`, not `p_now`. So `exit_on` must be set
    relative to the real today.
- **QA-R2 (Info).** `v_n` counts a send even if `threads.notification_kinds()` had no
  `daily_update_reminder` row and nothing was inserted. The kind exists and is pinned by
  `schema/01_notification_kinds`, so this is cosmetic.
- Round 1's QA-4 (the weekly board covers only departments led by a Team Lead) is unchanged. It was Info.

## Security

### `private.send_update_reminders(p_now)`

- **Who may call it.**
  - R3: `proacl {postgres=X/postgres}`, security definer, owner postgres, `search_path=public, pg_temp`.
  - `has_function_privilege` is false for anon, authenticated and service_role.
  - Called as authenticated, it fails with `42501 permission denied for function send_update_reminders`.
  - anon has no USAGE on `private`. `private` is not an API schema.
  - work_updates pins the grant.
- **Reach (R1, R2).**
  - In the seed it reaches 12 people: 03 to 14. The Founder and BH are exempt by `daily_update_required`.
  - It never reaches exited people, people whose exit_on has passed, people on leave (status or approved
    leave), people not required to file, or people whose day is a holiday or day off.
  - It goes to the same set as the `daily_update_missing` rule.
  - Each reminder is about the recipient's own update, so it cannot tell anyone about someone else.
  - The Portal Admin (14) gets one because the `portal_admin` role profile has `daily_update_required = true`
    (only founder and business_head are exempt in spec). That is the same rule the missing alert applies.
    It is correct as specified; whether IT should file updates is a role-profile question.
- **People without a login.** See SEC-I1.
- **The text.**
  - The title is fixed text plus `to_char(day, 'Dy DD Mon')`. There is no body, no name and no record id.
  - The link is the person's own `/updates?view=mine&date=`. There is nothing personal in it.
- **One per person per day.**
  - Before inserting, it checks for an existing `(recipient, kind, link_query naming the day)`.
  - A transaction advisory lock serializes overlapping runs. Under READ COMMITTED, the second run's loop
    query takes its snapshot after the lock, so it sees the first run's rows.
  - The recipient cannot insert notifications: authenticated holds only `update (read_at, seen_at, done_at,
    snoozed_until)`. So no one can block or forge the dedupe row.
  - Tested by work_updates #82 (M3 killed) and R4.
- **The delivery fields fit P1-T12.**
  - R1: `reason = owner` (one of notify's allowed reasons), `priority = low` (the kind's), and
    record_type, record_id, actor, thread, alert and group_key are null.
  - `push_state`, `email_state` and `whatsapp_state` are null, which is exactly what `delivery.claim`
    selects.
  - `delivery.plan` on the row: push gives `skip/no_device` (no subscription), and email gives `skip/off`
    (`kind_channels`: push true, email none).
  - So `delivery.can_receive` (access and bans), the per-kind mute in `notification_preferences`, quiet
    hours and the send caps all apply. They live in `plan` and `claim`, not in `notify`.
  - The kind's `can_mute` matters to notify only for thread mutes, and a reminder has no thread.

### A third writer of notifications (the coordinator's question)

**Verdict: acceptable.**

What `threads.notify` adds on top of a plain insert, and what the reminder does instead:

| notify's check | The reminder |
|---|---|
| The kind must be known | A fixed kind that exists |
| The reason must be on the allowed list | `owner` |
| A title is required and is cut to 200 characters | Fixed, under 60 characters |
| The body is cut to 280 characters | null |
| The actor is dropped from the recipients | No actor |
| Muted thread participants are skipped | No thread |
| **The reader filter**: `threads.person_sees(recipient, record)` | No record |

The reader filter exists so that a notification never tells someone about a record they cannot read. The
reminder carries no record, its recipient is the subject, and its text is only a date, so there is nothing
for that filter to protect.

`notify` also cannot send a notification without a record. `person_sees` returns false when record_type is
null, and on a kdb probe that was false for the Employee and for HR, even with page_key `updates`. A
`person` record would reach HR only, which the builder found. So a direct writer is the right design here.

What keeps the risk contained:
- It is owner-only.
- It takes no recipient, title or text from a caller. The only argument is `p_now`.
- The P1-T12 pin (`qa_p1t12_r3_probes` #17) now names exactly three writers, so a fourth one fails CI.

### 07b against 14c

- The function body of `private.schedule_kiganto_jobs()` in 07b is 14c's line for line: the same
  signature, attributes, search_path, 55000 guard and seven `cron.schedule` calls. 07b adds one call:
  `kiganto-daily-update-reminder`, `*/15 10-13 * * *` UTC (15:30 to 19:15 IST, which covers the 18:00 to
  19:00 window), command `select private.send_update_reminders()`. The comment and the revoke from
  public, anon, authenticated and service_role are unchanged. 14c on this branch is identical to
  p1-foundation's (`diff`).
- That makes **8 jobs, scheduled only on staging or production.**
  - The DO block unschedules every `kiganto-*` job anywhere else.
  - The block also gains a `to_regclass('cron.job') is null` branch, which is harmless.
  - delivery/01_cron (33/33) pins the 8 rows (names, schedules, commands, active).
  - The jobs run as postgres, and no command holds a secret or a URL.
  - qa_p1t12_probes #67 pins the guard, and M4 is killed.
- The reminder needs no Vault secret, and nothing leaves the database.

### The params cleanup and P1-T13

- The migration `update`s strip only `cutoff` and `remind` from `daily_update_missing`, and only `due` from
  `weekly_summary_missing`. No other rule's params are touched. After migration and seed, all 45 rules
  pass `params_problem` (R5).
- The engine (`alerts.num` and `alerts.txt`) reads only keys that `param_spec` defines. The replaced rule
  functions read the settings instead. No live function reads the dropped keys (QA table).
- Every P1-T13 test passes on kdb and in CI: alerts/01 to 07 and qa_p1t13_probes 199/199.
- The two P1-T13 assertions that pinned the old keys (#167, #170) now expect 22023. That is the intended
  change, and it was committed by the coordinator in `4756081`.

### Decided items (not reopened)
- The name `private.send_update_reminders` is accepted.
- L-1 stands: a line manager, HR included, reads their own reports' updates.
- L-2 is routed to P1-T22. The comment in 07 says so.

### Security findings
- **SEC-I1 (Info): reminders for people who have never signed in.**
  - `person_has_access` checks status and exit_on, not `auth_user_id`. So someone owed an update but not
    yet linked (for example a new joiner) gets an in-app reminder every working day.
  - In the seed nobody is linked, and all 12 got one (R1).
  - No one else can read these rows. Push needs a device, which needs a login, and email is `none` for
    this kind, so nothing is delivered.
  - The cost is a backlog of stale in-app reminders when the person first signs in. `notify` would have
    dropped them (`person_sees` needs `auth_user_id`).
  - Optional: add `and p.auth_user_id is not null`. This matches notify and changes nothing for linked
    people.
- **SEC-I2 (Info): `work.daily_update_owed` reveals whether someone had approved leave on a day.**
  - It is security definer and granted to authenticated, so a signed-in SQL caller could learn it as a yes
    or no.
  - `work` is not an API schema (config.jsonc `api.schemas`), so no one can reach it through PostgREST.
    This matches every other `work.*` helper (helpers/02_working_time #1).
- No High or Medium finding.

## Result
- QA: every round 2 item is verified. The Medium (QA-1) and both Lows from round 1 are fixed. One new Low
  is a test gap (QA-R1, the code is correct), plus one Info.
- Security: no High or Medium. A third notifications writer is acceptable. 07b keeps 14c's 8-job,
  staging-and-production-only schedule. The params cleanup breaks no P1-T13 rule, and the two pins that
  needed it are updated.
- CI is green on `4756081`.

PASS

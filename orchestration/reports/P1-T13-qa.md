# P1-T13 QA report (database part, build rounds 1 and 2)

QA: qa-tester. Worktree `admin_panel-p1-t13`, branch p1-t13, head c0bb4e2 (PR #10). Nothing committed. Production code
was not edited.

## 0. Verdict in one paragraph

The engine does what docs/03 §5 and the BUILD_PLAN row ask, at the exact thresholds, for all 11 work rules, with
holidays and per-person working days. Dedupe, refresh, auto-resolve, reopen, the ladders and "told n of m" are correct
and honest. The Operations Head sees a reached alert but cannot act on it. manual_resolve, the column grants, the
guard, alert_auto_resolved and the alert_rules values all hold. Two concurrent runs make no duplicates, and no alert
repeats hidden text. My 199 assertions pass on a fresh reset of the shared stack, and so do the 9 pin and neighbour
files. 12 of the 12 non-equivalent mutants were killed.

**One defect fails N10 (and, through it, N9):** a snooze can be renewed before it ends, and the 24-hour cap counts
from each renewal. So the owner can keep a high alert snoozed for as long as they like, and while it is snoozed its
ladder never climbs (D1).

## 1. Scope checked

- Task diff against the merge base b4b0886: migrations 08, 09 and 10, `supabase/tests/alerts/*` (8 files), and the
  files outside the write paths that the build report lists and the coordinator approved: `spec/spec.py`,
  `spec/notification_kinds.json`, `docs/03a-alert-rules.generated.md`, `supabase/tests/rls/24_security_r2.test.sql`,
  `supabase/tests/threads/01_shape.test.sql` and `web/src/types/database.ts`. Nothing else changed.
- I added one file: **`supabase/tests/alerts/qa_p1t13_probes.test.sql` (199 assertions)**. It is new and uncommitted.
  It needs to be committed so that CI runs it.

## 2. What my own cases show (qa_p1t13_probes)

The calendar is March 2027 (Mon 1 Mar). I planted holidays on Fri 5 Mar and Tue 9 Mar. 09 Isha and 12 Lokesh work
Mon to Fri; everyone else works Mon to Sat. Every expected time below was worked out by hand, and 2 assertions check
that `work.add_working_hours` agrees. For each rule I ran the engine one second before the threshold (nothing) and at
the threshold (raised). The exception is the "past" rules, whose threshold is the first second after the due time:
remark, task due and decision. For each ladder step I did the same at -1 s and at the step's time.

| Rule | Threshold checked | Ladder checked (who is told) | Clears |
|---|---|---|---|
| task_overdue | due_at itself no, +1 s yes; medium, high at exactly 3 days | L1 at 72 h after first seen (09, "told 1 of 1"); L3 at 168 h (01 and 02, "told 2 of 2") | due moved: auto-resolved by the engine with the note; high, so only the owner gets alert_auto_resolved; the medium twin cleared quietly |
| task_blocked | 3 days − 1 s no, 3 days yes; owner and Team Lead told at open | L3 at 72 h (02, 1 of 1) | unblocked; only the owner is told |
| task_review_waiting | 13 (Mon-Sat): Sat 17:30 IST; 09 (Mon-Fri): Mon 17:30 IST (Fri holiday, weekend skipped) | L1 at 2 working days, Tuesday holiday skipped: Thu 17:30 IST, to 03 (the owner leads the department, so the owner's manager) | review decision; medium, quiet |
| daily_update_missing | 19:00 IST − 1 s no, 19:00 yes; nothing on the holiday; Saturday for 10, not for 12 | L1 at 09:30 on the next working day after the Friday holiday (Sat), 09 | submitted late; approved leave; low, quiet |
| weekly_summary_missing | Mon 11:00 IST − 1 s no, 11:00 yes; only the department led by a Team Lead | L2 Wed 11:00 (Tue holiday) to 03; L3 Thu 11:00 to 02 | submitted |
| blocker_unowned | 24 h − 1 s no, 24 h yes; owner the task department's lead | L2 at 1 working day, to 04 (the Operations Head, 1 of 1) | fields filled; medium, quiet |
| handoff_not_accepted | 1 working day of 09 (holiday and weekend skipped) → Mon 15:30 IST; past due_on from 00:00 IST | L2 Wed 15:30 IST (Tue holiday), to 04 | accepted, declined |
| remark_overdue | due_at no, +1 s yes; link opens `thread=<id>` | L1 at 24 h, to 09 | answered |
| decision_overdue | 23:59:59 IST on the day no, 00:00 yes | L3 at 24 h to 01 only for the BH decider; never for the OH decider | deferred to a new date; high, so the decider is told |
| access_request_pending | 24 h − 1 s no, 24 h yes; owner the Team Lead | L3 at 24 h more, to 02 | approved |
| capacity_overload | exactly 120% (12 of 10 points) 14 days ago: no; one task created exactly 14 days ago tips it: yes | L2 at 168 h, to 04 | back under |

Lifecycle and the other items:
- **Dedupe and refresh:** one episode across 7 runs. A refresh moves only last_seen_at. Two refreshes write no audit row.
- **Reopen:** a stale "I'm on it" is still acknowledged at 24 h − 1 s and open at 24 h, and the owner is told "Still
  open: ...". An ended snooze is still snoozed at −1 s and open at the end, with the event "Snooze ended and it is
  still true."
- **Snooze caps (N10, single snooze):** high: 24 h is accepted, 24 h + 1 s refused. Medium: 7 d accepted, 7 d + 1 s
  refused. A snooze in the past or with no end is refused. A plain update cannot stretch the snooze. Once escalated,
  the owner cannot snooze, the owner's manager can, and the cap still binds the Founder.
- **Lifecycle guard:** authenticated has UPDATE on exactly state, ack_note, snoozed_until, resolution_note and owner_id.
  A loop over every other column of alerts (the record, the rule, the key, the text, times, level and stamps) gets
  42501, for the Founder too. Nobody inserts. There is no delete policy. A hand-over outside the caller's reach is
  refused by RLS. A closed alert is closed for good.
- **manual_resolve:** on a self-clearing rule, resolving is refused with 42501 for the owner, for the Founder by plain
  update, and for a resolution note alone. With manual_resolve set, resolving needs a note, resolved_by is the caller,
  the next run opens a new episode while the cause remains, and the alert does not auto-clear when the cause goes.
- **alert_auto_resolved:** sent for high and critical (rule severity raised to critical; a switched-off rule too),
  never for medium or low, and only to the owner.
- **Operations Head:** sees nothing at level 0. Once reached, sees the alert, its history and its badge. Gets
  42501 "You cannot act on this alert" for acknowledge, snooze and take-over, and a plain update changes 0 rows.
  Someone the ladder did not name still sees nothing.
- **alert_badges_for:** 10, 09 and 01 get "2 high, newest = the blocked alert" for a task with an overdue and a
  blocked alert. 07 and 04 get nothing. A cleared alert stops counting. A non-array input gives no rows, and more than
  500 keys gives 22023.
- **alert_rules_overview:** the Founder sees 45 rules, may edit all, and 11 run. The BH may change all 5 columns of
  all 45. The Portal Admin gets {enabled,params} on the 3 integration rules only. An employee may change none. A
  caller with no person record gets 0 rows. anon may execute none of the 3 RPCs. The ladder in force shows the
  parameters applied (72 h and 168 h), and a stored ladder replaces it.
- **alert_rules values:** 33 cases. Params: missing or extra key, number as text, 0, negative, 1.5, above 10,000,000,
  null and non-object are refused, and the bounds 1 and 10,000,000 are accepted. Times: "23:59" passes, "24:00" and
  "7:00" fail. due: "Tue 10:30" passes, "Monday 11:00" and "mon 11:00" fail. A rule with no thresholds takes none.
  The Portal Admin is checked too and cannot reach work rules. An employee changes 0 rows. Ladder: level 4, levels
  going down, an unknown target, an empty "to", two timings or none, 0 h, 8761 h, "9:30", a bad owner_role and an
  unknown key are all refused; 8760 h and null are accepted. The Portal Admin may not set a ladder (42501); the BH may.
- **Hidden text (I-1):** every free-text source I planted (task titles and descriptions, task event note, blocker
  impact and next action, remark message, decision title and context, request reason, leave reason, daily update and
  summary content) carries a marker. No alert title, detail, link or event note, and no alert notification, contains
  it. The planted sources cover 20 or more alerts.

## 3. Concurrency (scratch container, committed rows)

Two sessions ran `alerts.run('15m', same p_now, 'task_overdue')` over 20 overdue tasks. A held its transaction open
for 4 s; B started 1 s after A.

```
A start 13:47:04.715  {"raised": 20, "touched": 0, ...}   A committed 13:47:09.282
B start 13:47:06.025  {"raised": 0, "touched": 20, ...}   B done 13:47:09.472   (waited on the advisory lock)
alerts 20 | keys 20 | raised events 20 | notifications 20
```

I repeated this with the advisory lock removed (a mutant, restored afterwards; md5 checked). B then waited on A's row
locks and still raised 0, with 20 alerts, 20 events and 20 notifications. The lock and the partial unique index with
`on conflict do nothing` each prevent duplicates on their own.

## 4. Mutation testing (scratch container; every mutant restored and md5 checked)

Each mutant is one textual change to the live function, run against all 9 alert files.

| # | File | Change | Result | My file |
|---|---|---|---|---|
| M01 | 10 guard | high snooze cap 24 h → 25 h | killed (06, qa) | 2 fail |
| M02 | 10 guard | manual_resolve check removed | killed (06, qa) | 5 |
| M03 | 10 run | stale ack `<=` → `<` (one tick late) | killed (qa only) | 2 |
| M04 | 10 tell_cleared | medium clears also notify | killed (05, qa) | 3 |
| M05 | 10 can_see_alert_reached | drop `p_level > 0` | survived: **equivalent** (every step has level ≥ 1, so level 0 already matches no step) | - |
| M05b | 10 can_see_alert_reached | `bool_or(true or ...)`: anyone signed in sees a reached alert | killed (06, qa) | 1 |
| M06 | 10 run | step `> p_now` → `>= p_now` (one tick late) | killed (02, 03, qa) | 23 |
| M07 | 09 task_overdue | `due_at < p_now` → `<=` | killed (qa only) | 3 |
| M08 | 09 daily_update_missing | cut-off `>=` → `>` | killed (qa only) | 3 |
| M09 | 09 task_review_waiting | SLA on the company calendar, not the reviewer's | killed (qa only) | 3 |
| M10 | 08 params_problem | numbers accept 0 | killed (07, qa) | 2 |
| M11 | 08 step_due | next working day ignores holidays | killed (qa only) | 1 |
| M12 | 08 audit.log_row_change | ignore step removed | killed (03, qa) | 1 |

12 of 12 non-equivalent mutants were killed, all of them by my file. 5 of them (M03, M07, M08, M09 and M11, the
exact-threshold, holiday and per-person calendar cases) survive the builder's 8 files alone.

## 5. Defects

**D1 (Medium, N10 and N9): a snooze can be renewed indefinitely, and the ladder never climbs while it lasts.**
- **Where:** `private.guard_alert_write()` (10, lines 100-110) measures the cap as `new.snoozed_until <= now() + cap`
  on every change, including snoozed → snoozed. `alerts.run` (10, line 296) escalates only open alerts.
- **Steps** (scratch, two separate transactions as 10, the owner of a high task_blocked alert at level 0): snooze until
  now() + 24 h; 4 seconds later, snooze again until now() + 24 h.
- **Expected:** the high alert's snooze is capped at 24 hours (N10, "in the UI and the database"). An owner cannot keep
  it below its next ladder step by snoozing (docs/03 §5 "an escalation cannot be snoozed below level 1"; N9).
- **Actual:** both succeed:
  ```
  snooze at 13:47:59.696 -> 2026-12-24 13:47:59.696
  snooze at 13:48:03.959 -> 2026-12-24 13:48:03.959
  state snoozed | snoozed_until 2026-12-24 13:48:03.959 | first snooze 2026-12-23 13:47:59.696 | total 1 day 00:00:04.26
  ```
  Renewed every day, a high alert stays snoozed and at level 0 for as long as the owner keeps renewing it. A medium
  alert renewed weekly does the same. The guard's "once escalated, the owner cannot snooze" check never comes into
  play, because the alert never escalates.
- **Fix options** (for the builder, one place):
  - measure the cap from when the current snooze began (the latest 'snoozed' event), or refuse to extend a snooze
    beyond its old end;
  - and/or let the ladder keep climbing while an alert is snoozed (or acknowledged), so that a snooze only quiets the
    owner's own reminders.

## 6. Decisions for the coordinator (not defects)

1. **A note resets the "I'm on it" clock.** The reopen test is `greatest(acknowledged_at, updated_at) <= p_now - 24 h`,
   and a note (alert_act 'note') moves updated_at. Scratch, separate transactions: acknowledged 23 h ago, no note →
   the run 2 h later reopens (1). The same with a note at 23 h → it does not reopen (0). docs/03 says "24 h without
   change", so this follows the wording. Together with "escalation waits while acknowledged", though, the owner can
   also hold the ladder by adding a note each day. Decide this together with D1.
2. **"(the others cannot see this alert)" is wrong when the target has no login yet.**
   - Scratch: with the BH's auth_user_id null, the event reads "for: Asha T., Bharat T., Isha T.; told 2 of 3 (the
     others cannot see this alert)".
   - The count is honest; the reason is not, because the BH can see it but has never signed in. It only happens before
     first sign-in. Possible wording: "(the others cannot see it or have not signed in yet)".
3. **alert_badges_for and a malformed id.** A record_id that matches the filter `^[0-9a-fA-F-]{36}$` but is not a UUID
   (36 dashes) fails the whole call with 22P02, where it could skip that key. Low, since the UI sends ids it read from
   the database.
4. **The `wake` action on an open alert** returns ok and changes nothing. The guard's "This alert is already open" is
   unreachable. Cosmetic.
5. **remark_overdue link_path** is the remark's record link, for example `/brands/<slug>`, and a brand slug is the
   brand's name. Alert readers through the owner path who cannot read that brand would see the slug. I found no seeded
   case where the owner's line cannot read the brand. Worth a look for the security review (I-1 says "record keys
   that name nothing").
6. **task_overdue level 1 goes to the owner's manager**, where the spec says "Team Lead". In the seed and in docs/03
   ("level 1 their manager (or Team Lead)") they are the same person. The ladder table was accepted as built.

## 7. Gate output

### 7.1 Shared stack, one lock period (14:08:45 to 14:12:09 UTC), fresh `supabase db reset` from this worktree

The lock period started before the coordinator's "Per-agent databases" change reached me, so I let it finish; 7.2
repeats it on kdb.

```
head c0bb4e2 branch p1-t13
reset exit 0 14:10:21
Applying migration 20261223140000_08_alerts_engine.sql...
Applying migration 20261223140100_09_alert_rules_work.sql...
Applying migration 20261223140200_10_alerts_round2.sql...
Applying migration 20261223150000_07c_threads_audit_policy.sql...
Finished supabase db reset on branch p1-t13.
test exit 0 14:12:08
alerts/01_engine_shape .... ok      alerts/02_task_rules ...... ok      alerts/03_audit_ignore .... ok
alerts/04_update_rules .... ok      alerts/05_other_rules ..... ok      alerts/06_lifecycle ....... ok
alerts/07_rule_values ..... ok      alerts/90_no_hidden_text .. ok      alerts/qa_p1t13_probes .... ok
threads/01_shape .......... ok      threads/02_visibility ..... ok      threads/04_notify ......... ok
rls/01_grants ............. ok      rls/02_policy_shape ....... ok      rls/03_policy_shape_t04 ... ok
rls/24_security_r2 ........ ok      schema/00_spec_columns .... ok
All tests successful.
Files=17, Tests=3221, 95 wallclock secs
Result: PASS
```

### 7.2 kdb (private database `kdb-qa13`, built by kdb.sh from this worktree, 34 migrations), the same 17 files

```
ok alerts/01_engine_shape plan=27   ok alerts/02_task_rules plan=35   ok alerts/03_audit_ignore plan=13
ok alerts/04_update_rules plan=31   ok alerts/05_other_rules plan=47  ok alerts/06_lifecycle plan=51
ok alerts/07_rule_values plan=44    ok alerts/90_no_hidden_text plan=9  ok alerts/qa_p1t13_probes plan=199
ok threads/01_shape plan=27         ok threads/02_visibility plan=26  ok threads/04_notify plan=32
ok rls/01_grants plan=30            ok rls/02_policy_shape plan=16    ok rls/03_policy_shape_t04 plan=42
ok rls/24_security_r2 plan=115      ok schema/00_spec_columns plan=2477
kdb summary: files=17 tests=3221 failed_files=0
```
`kdb.sh down qa13` → removed kdb-qa13.

The concurrency probes (section 3), the D1 and decision probes (sections 5 and 6) and the mutants (section 4) ran in
my earlier private scratch container `qa13-scratch` (removed), not in kdb or on the shared stack.

### 7.3 CI (PR #10, head c0bb4e2, before my test file existed)

```
$ gh run list --branch p1-t13
completed  success  P1-T13 alert engine, database part (CI check before merge)  CI  p1-t13  pull_request  51344206770  5m35s
jobs: Web success; Spec check and key guard success; Database tests and e2e against local Supabase success; Edge functions success
supabase test db: Files=56, Tests=4879 ... Result: PASS
```

### 7.4 Scratch (private container `qa13-scratch`, postgres 17.12.0.009, stand-ins as in P1-T09 §6.1)

- Baseline: the builder's 8 alert files 27, 35, 13, 31, 47, 51, 44 and 9 assertions, 0 failed; my file 199, 0 failed.
- The container was removed at the end (`docker rm -f qa13-scratch`).

## 8. Files

```
?? supabase/tests/alerts/qa_p1t13_probes.test.sql   (new, 199 assertions)
?? orchestration/reports/P1-T13-qa.md
```

FAIL

## Round 2

QA re-check of build round 3 (head fbf177a, PR #10). Nothing committed; no production code edited.

**Not run.** I never got a kdb slot. Every `kdb.sh up t13r2` from the start of this review answered
`BUSY: 6 (later 7) kdb containers running (max 6)`, for about 45 minutes, and I was told to hand back before
one freed. So none of the following has been run yet: the requested test files, `kdb.sh all`, my probes and
the mutants. Nothing below is a measured result.

Reviewed by reading only:
- `git diff 8809a70 fbf177a`.
- `threads.notify` diffed line by line against P1-T09's text on p1-foundation (`07_threads.sql` lines
  619-687). The only change is `v_type := 'alert'` becoming `'alert_row'` (plus a comment). It is the intended
  change.
- The builder's changes to `qa_p1t13_probes.test.sql` (lines 443, 483, 525 and 612). They follow the
  coordinator's decisions and do not weaken my file.

Prepared, not yet run (scratchpad `t13r2/`):
- `qa_r2_probes.sql`: about 120 pgTAP probes covering D1, the ack clock, the new columns, M-2 chains, the
  L-2 oracle, L-1 with `'alert_row'` (including an every-person, every-alert check that it equals
  `alerts_select`), D-3, the Lows and the L-4 call count.
- `ack_bypass.sql`.
- `d1_realtime.sql`.
- `mut/MU01..MU14.sql`: 14 one-line mutants of migration 10, made by `mkmut.py`, with the runner
  `runmut.sh`.

Suspected defect, from reading only and still to be confirmed by `ack_bypass.sql`:

**D2 (Medium, N9): the owner can hold the ladder indefinitely with "wake" plus "I'm on it".**
- **Cause:** an acknowledged alert does not climb (`alerts.run`, `continue when a.state <> 'open'`). The
  guard lets the owner move acknowledged → open (wake) and then open → acknowledged, which restamps
  `acknowledged_at`.
- **Effect:** two clicks every day restart the 24-hour clock. This works at level 1 or above too, where M-2
  forbids the owner a snooze.
- **Why it matters:** this is the same class as round 1's D1, and it makes the "a note does not reset the
  clock" decision moot.
- **Possible fixes:**
  - only the engine reopens an acknowledged alert (the owner wakes only a snoozed one);
  - or count "I'm on it" time per episode, as `snooze_seconds` does;
  - or apply M-2's who-may rule to "I'm on it" at level 1 or above.

Head moved during the review: the builder's uncommitted round 3c change to `rls/22_collab.test.sql` is in this
worktree. The re-run must include rls/*, as the coordinator asked.

BLOCKED

## Round 3 re-check

Combined QA and security re-check of build rounds 3, 3b, 3c and 3d (one agent, speed rules). Worktree
`admin_panel-p1-t13`, branch p1-t13. Nothing committed; no production code edited. The security part is in
`P1-T13-security.md`, "Round 3 re-check".

**The head moved three times during the review**, each time by the coordinator:
- b81f663 (the given head) → 0913792 (two test pins: rls/22_collab #28, rls/qa_p1t04b_probes #27);
- 0913792 → 01c32d6 (merge of p1-foundation with P1-T12 and the N18 e2e timing fix; new migrations
  14_cron, 14b_send_caps and 10c_notification_kinds);
- 01c32d6 → **f9c8bd0** (test only: `supabase/functions/_shared/kinds.test.ts` expects 29 kinds).

The verdict is on **f9c8bd0**. Its database is the one at 01c32d6, because f9c8bd0 changes only an edge-function
test. I checked that test's assertion in Python: `spec/notification_kinds.json` has 29 kinds, and each appears
exactly twice in `spec/notification_kinds.sql`. Deno is not installed here, so CI runs the test itself.

Every database result below comes from my private kdb `kdb-t13rc`, not from the shared stack or CI:
- `ack_bypass.sql` and `qa_r2_probes.sql` ran on the first build (b81f663's migrations, 36). None of P1-T12's
  three migrations changes an alerts function, the alerts policies or `threads.notify`.
- `qa_r3_recheck`, `all` and the mutants ran on the rebuild at 01c32d6 (39 migrations).

### 1. Round 1 and round 2 QA findings: state

| Finding | State | Evidence |
|---|---|---|
| D1 (Medium): a snooze could be renewed for ever | **Closed** | `snooze_seconds` per episode. My r2 probes D1 a1 to a9 (26 assertions) pass: renewal held to the rest, exact cap accepted, +1 s refused, give-back on wake and ack, nothing back from an ended snooze, a new episode starts at 0, medium 7 days. New: C1 to C12 below |
| D2 (Medium, round 2, suspected): wake + "I'm on it" held the ladder | **Closed** | `ack_bypass.sql` (below): all three alerts end "open L3"; B1 to B6 below |
| Note 1: a note reset the "I'm on it" clock | **Closed** | r2 probes ack b1, b2: open exactly 24 h after the ack, notes and a second "acknowledge" did not move it |
| Note 2: "(the others cannot see this alert)" when there is no login | **Closed** | 08_round3 #40, #41 ("has no login yet") |
| Note 3: alert_badges_for and a malformed id | **Closed** | r2 probe Low 3: uppercase counted; 37 characters and a bad separator skipped, no error |
| Note 4: `wake` on an open alert | **Closed** | r2 probes Low 4 and my A10: 22023 "This alert is already open"; someone who cannot act gets the plain 42501 |
| Note 5: remark_overdue link was the record page (brand slug) | **Closed** | `/inbox` with `thread=<id>` (05 #19, 08 #53) |
| Note 6: task_overdue level 1 is the Team Lead | **Closed** | r2 probes Low 6: ladder `["team_lead"]`, the manager when the owner leads |

### 2. The probe asked for: `ack_bypass.sql` (kdb-t13rc, rolled back)

```
ack1 ok / ack2 ok / wake2 ok / reack2 ok / level3before 1
ack3 42501: This alert was escalated, so the person it was escalated to (or above) says who is on it
snooze3 42501: This alert was escalated, so the person it was escalated to (or above) decides on a snooze
after 1 open L3
after 2 open L3
after 3 open L3
wake2b 22023: This alert is already open
reack2b 42501: ... says who is on it
wake3b 22023: This alert is already open
reack3b 42501: ... says who is on it
```
All three alerts end **open L3**, as required.

### 3. New probe file: `supabase/tests/alerts/qa_r3_recheck.test.sql` (66 assertions, new, uncommitted)

It needs to be committed so that CI runs it. All 66 pass on kdb (in `all`, below).

- **A. Who may decide at level 1** (task_overdue, owner 10, reached TL 09): the owner is refused through
  `alert_act` acknowledge and snooze and through plain UPDATEs to acknowledged and to snoozed (A1 to A4); the
  owner cannot type `acknowledged_at`, ack in the TL's name, reset `snooze_seconds` or lower the level (A5 to
  A8, column grants); a note is allowed and holds nothing (A9); wake on open 22023, resolve 42501 (not
  manual), an unknown action 22023, a hand-over up to the TL 42501 (A10 to A13). A delegation from the reached
  TL to the owner does not let the owner decide (A14); the TL's delegate outside the line cannot act (A15).
  The hander (09 took Y over at level 0 and handed it back) is refused ack, snooze, and "take it back and
  snooze in one statement" (A16 to A18). The owner rewriting `owner_id` to itself plus an ack is refused
  (A19). The reached TL may ack, stamped 09 and now() (A21); the BH may snooze (A22); the owner may wake the
  BH's snooze (it only shortens the hold; the unused hour is given back) but not snooze again (A23, A24).
- **B. The window per episode**: acknowledged → snoozed → acknowledged keeps the first `acknowledged_at` (B2);
  the TL's wake + ack keeps it too while `acknowledged_by` becomes 09 (B3); held 1 s before 24 h, open at 24 h
  (B4); a later ack is accepted and holds nothing (B5); a new episode starts with no ack and no snooze time
  (B6).
- **C. snooze_seconds boundaries** (task_blocked, high): until now(), the past, null and `'infinity'` are
  refused (C1 to C4); `snoozed_until` without the state is refused (C5); 24 h + 1 s refused, exactly 24 h
  accepted (86400), the same renewal at the same instant keeps 86400, +1 s refused (C6 to C9); with 30 s
  left, 31 s gets "used all its snooze time", exactly 30 s is accepted, and waking gives the 30 s back
  (86370) (C10 to C12).
- **D. Severity rise during a snooze** (medium → high one hour later): 25 h is cut by 1 h to end 24 h after it
  began; exactly 24 h is untouched and gets no cut note; 24 h + 1 s is cut by 1 s; an acknowledged alert has
  nothing to cut; still snoozed 1 s before the cut end, open at it (D0 to D5). With 08_round3's "nothing left:
  open in the same run" this covers the 3d Low.
- **E. Restricted record** (capacity_overload on person 12, OH reached at level 2): the OH reads only the
  generic title and detail, is told once with no record and `/inbox?alert=<id>`, has no remark access;
  someone not reached sees no row, no history, and `alert_row` false (E0 to E5). E6 pins, as built, that the
  OH reads the owner's free-text ack note (security Low R3-L1).

Other round 2 probes re-run (`t13r2/qa_r2_probes.sql`, 106 assertions, kdb-t13rc): 88 pass. The 18 others are
probe errors or observations, not defects: 10 used or depended on a `threads.title` column that does not
exist (the L-1 remark cases; covered instead by 08_round3's L-1 cases and my E4); 4 are "observe" lines
(mention check on `alert_row` for the owner: `04true,06false`, only to a caller who sees the alert;
`thread_defaults('alert_row')`: 1 row; service_role may update every alerts column; L-4 call count
`level0=2 level2=204`, so the reached branch is skipped at level 0); #33 (authenticated
has the table-level INSERT privilege on every alerts column, the Supabase default, while `alerts_insert`
is `with check (false)`, pinned by rls/22_collab "alerts insert: the alert engine only"); #38 (with an
update grant opened inside the test, a `snooze_seconds` write is refused by the guard, stronger than the
probe expected); #61 (the hander's combined statement on an alert then owned by the Founder hits the
update policy's zero rows, not the guard; my A18 covers the case the probe meant); #88 (98 person-alert
pairs, not over 100; #87, `alert_row` equals `alerts_select` for every pair, passes).

### 4. Mutants (4, kdb-t13rc; each a one-line change of migration 10 inside a transaction, rolled back)

Run against every `alerts/*` file (qa_r3_recheck included), rls/22_collab and threads/04_notify.

| # | Mutant (migration 10) | Result |
|---|---|---|
| R1 | D2 (b): "I'm on it" not gated by `v_may_decide` (`if not v_may_decide` → `if false`) | killed: 08_round3 3 failures, qa_r3_recheck 9 |
| R2 | D2 (a): `acknowledged_at := coalesce(old.acknowledged_at, now())` → `now()` | killed: 08_round3 4, qa_r3_recheck 4 |
| R3 | M-2 / D2 (b): the hander exclusion dropped (`e.actor_id = v_me` → `false`) | killed: **qa_r3_recheck only** (5) |
| R4 | 3d Low: the cut when `snooze_seconds > 86400` → `>= 86400` | killed: **qa_r3_recheck only** (1, "no cut note" at exactly 24 h) |

4 of 4 were killed. R3 and R4 survive the builder's files, so `qa_r3_recheck.test.sql` has to be committed for CI to
keep those two rules pinned. Mutants and runner:
`C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t13r3\` (`mkmut.py`, `runmut.sh`, `mut\R1..R4.sql`,
`mut.out`).

### 5. P1-T04b and P1-T12 composition

- 05c (P1-T04b) has no alerts row in `column_guard_rules()` and no trigger on `public.alerts`; the alert
  columns are guarded only by P1-T13's column grants (update: `ack_note, owner_id, resolution_note,
  snoozed_until, state`) and `alerts_20_guard`. Triggers on alerts: `_stamp_actor, alerts_20_guard,
  alerts_25_handover, alerts_30_after_update, audit_row_change, audit_truncate`. rls/27, 28, 29_column_guards
  and both P1-T04b probe files pass.
- 0913792's two pins are right: the AM reads 2 alerts because P1-T04b's seed makes a08 the AM of every seed
  brand (`can_see_record`), and the alert owner's `ack_note` + `severity` statement is refused with 42501
  (it is the column grant that refuses it, "permission denied", before the guard; the comment's wording
  says the guard). Both files passed on a kdb built at 0913792 (partial run, below) and again at 01c32d6.
- P1-T12: `14_cron` does not touch `threads.notify`, so 10's redefinition (with `'alert_row'`) stands.
  `10c_notification_kinds` sorts after 10 and leaves one source for the 29 kinds (security I-6 closed);
  schema/01_notification_kinds passes. `14b`'s grouping trigger only touches `remark_escalation`.

### 6. Gate output

`kdb.sh all` on a fresh `up` at 01c32d6 ("kdb kdb-t13rc ready: 39 migrations"), timeout 2700 s. Every line that is not `ok`,
then the summary:
```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
# Failed test 10: "sign-out: the session's refresh tokens went with it"
#         have: 1
#         want: 0
# Looks like you failed 1 test of 41
kdb summary: files=74 tests=5897 failed_files=1
```
The only failure is the known kdb stand-in gap, auth/session_check #10. Some of the files in this run:
```
ok alerts/08_round3.test.sql plan=82 ok=82 not_ok=0 errors=0
ok alerts/qa_p1t13_probes.test.sql plan=199 ok=199 not_ok=0 errors=0
ok alerts/qa_r3_recheck.test.sql plan=66 ok=66 not_ok=0 errors=0
ok rls/22_collab.test.sql plan=53 ok=53 not_ok=0 errors=0
ok rls/qa_p1t04b_probes.test.sql plan=36 ok=36 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2497 ok=2497 not_ok=0 errors=0
ok schema/01_notification_kinds.test.sql plan=3 ok=3 not_ok=0 errors=0
```
That is CI's 73 files and 5831 tests, plus my file (66).

An earlier `all` ran on a kdb built from b81f663's migrations; 0913792 differs from b81f663 only in two test files. The coordinator's
merge to 01c32d6 landed while that run was going, so schema/00_spec_columns was read with conflict markers in it.
That run does not count, and I stopped it. Before the merge, 51 files had passed in it, among them rls/22_collab (53/53) and
rls/qa_p1t04b_probes (36/36) at 0913792. The log is kept at
`C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t13rc_all_0913792_partial.log`.

Web at 01c32d6 (in the worktree):
```
TYPECHECK_EXIT=0
LINT_EXIT=0
FORMAT_EXIT=0
 Test Files  49 passed (49)
      Tests  756 passed (756)
TEST_EXIT=0
```
`python spec/spec.py`: "ok: 113 tables, 1577 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification
kinds, 41 import templates, 2497 schema tests", no diff left.

No local e2e (speed rules). CI on 0913792 (run 51405803486): web, edge functions and spec jobs passed; the
database job's pgTAP step passed and its e2e step failed one test, `n-threads.spec.ts` N18 (the "Yesterday"
separator, a run at 23:59 IST). That is P1-T10's spec, not this task; 4e71ae4 (in 01c32d6) fixes it. The coordinator reports
that CI on 01c32d6 passed the database tests (73 files, 5831 tests) and all 75 e2e. It failed only the edge test that
f9c8bd0 fixes. CI on f9c8bd0 is the merge gate.

`git status --short`:
```
?? supabase/tests/alerts/qa_r3_recheck.test.sql
```
(plus this report and the security report). kdb-t13rc is down ("removed kdb-t13rc").

No defect found. One Low and four Info items, all for decision, not merge blockers, are listed in the security section.
`qa_r3_recheck.test.sql` must be committed with the branch.

PASS

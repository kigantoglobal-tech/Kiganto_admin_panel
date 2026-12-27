# P1-T13 security review: the alert engine, database part (rounds 1 and 2)

Reviewer: security-reviewer. Worktree `admin_panel-p1-t13`, branch p1-t13, head c0bb4e2. Read-only. Nothing committed; this file is the only one written.

Under review:
- `supabase/migrations/20261223140000_08_alerts_engine.sql`
- `supabase/migrations/20261223140100_09_alert_rules_work.sql`
- `supabase/migrations/20261223140200_10_alerts_round2.sql`

I read these together with `orchestration/reports/P1-T13-build.md` (round 2 included), docs/03 §1 and §5, docs/04 §3 and §4, P1-T04's `03_rls_collab` / `02b_rls_helpers_more` and P1-T09's `07_threads`.

## Result

**No High findings.** 2 Medium, 5 Low, 7 Info. Details and evidence follow.

| # | Grade | Finding | One-line fix |
|---|---|---|---|
| M-1 | Medium | A hand-over to one's own report sends the next escalation step back to the person who handed the alert away, not to their manager | Work out the ladder targets from the rule's own owner (the hit's `owner_id`, or the owner at `raised`), not from a hand-picked `alerts.owner_id` |
| M-2 | Medium | The same hand-over gets around "the owner cannot snooze once the alert has escalated" | In the guard, refuse a snooze at level 1 or more from anyone who owned the alert before (a `handed_over` event by them), or allow only the top and the people it was escalated to |
| L-1 | Low | Reached people (and new owners) read the remarks on the alert, written for the owner's line, even when the alert's record is a person | Leave the 'alert' branch of `can_see_thread_record` without `can_see_alert_reached` for alerts whose `record_type` is restricted (`person`), or accept it and record the decision |
| L-2 | Low | A hand-over may name someone who cannot read the alert's record. That person then reads the alert's remarks and history | In `guard_alert_write`, require `threads.person_sees(new.owner_id, new.record_type, new.record_id, null)`, or require it via `can_see_record` as that person |
| L-3 | Low | Reach is worked out again on every read. A ladder edit by the top, or a new role holder, sees every past escalated alert of the rule, closed ones and their remarks included | Store the people reached at escalation time (an `escalated` event list) and test membership in it |
| L-4 | Low | The third branch of `alerts_select` adds per-row cost (definer call, `alerts.rules()` dynamic SQL, `alerts.targets`) that any signed-in user triggers with `select * from alerts` | Cache the ladder (`alert_rules.escalation` filled from the registry at seed) or short-circuit on `escalation_level = 0` in the policy itself |
| L-5 | Low | Notification volume: anyone who can create blockers, handoffs or tasks can produce one `alert_escalated` (high, cannot mute) per record for the Operations Head, BH or Founder. There is no grouping across alerts | Give escalations a per-recipient group base (`alert_escalated:<rule>`) or a daily digest above N per rule |
| I-1 | Info | `can_see_alert_reached` is callable with any arguments | Accept (it says only "would I be reached for this owner and department", which the directory already shows), or move it to `private` and call it only from the policy |
| I-2 | Info | Hand-over error order is an oracle of "active person id" (22023) against "active, outside my line" (42501) | Accept (the directory is readable by everyone signed in), or check reach before employment status |
| I-3 | Info | `alert_badges_for`: a 36-character string of dashes passes the uuid regex and raises 22P02 | Use a strict uuid regex, or cast in a `case` |
| I-4 | Info | `audit.ignored_columns()` matches on `tg_table_name` only (no schema) | Add the schema (`tg_table_schema`) when a second entry is added |
| I-5 | Info | `alerts.escalation_level` has no check constraint (0 to 3). Only the engine writes it, and `can_see_alert_reached(…, 99)` is true | Add `check (escalation_level between 0 and 3)` in a later schema task |
| I-6 | Info | Merge risks with unmerged branches: p1-t04b `05c_column_guards` and p1-t12 `14_cron` | See below |
| I-7 | Info | Hand-over accepts a person with no login or access (only `exited` is refused) | Also require `auth_hooks.person_has_access(new.owner_id)` |

## What passes

### Definer functions, owner and execute

All 38 functions in schema `alerts` have these properties (P1):
- owner `postgres`;
- `search_path=public, pg_temp`;
- ACL `{postgres=X/postgres}`;
- `auth=false anon=false svc=false`.

Schema `alerts` has ACL `{postgres=UC/postgres}`. USAGE is false for anon, authenticated, service_role and authenticator. The schema is not in `api.schemas` (`config.jsonc`: public, graphql_public).

The definer functions created in 09 and 10 after 08's revoke are revoked again: 09's last line, and the explicit revoke on `alerts.tell_cleared`. Re-created functions such as `alerts.run` keep their ACL.

New public functions:
- `can_see_alert_reached`, `alert_act`, `alert_badges_for` and `alert_rules_overview`: authenticated and service_role yes, anon no.
- `audit.ignored_columns`, `audit.log_row_change`, `private.guard_alert_write` and `threads.notification_kinds`: owner only.

**Can a signed-in user run `alerts.run` to spam notifications? No.** Evidence (P2):
```
employee 10: select alerts.run('all')            -> 42501: permission denied for schema alerts
Founder 01:  select alerts.run('all')            -> 42501: permission denied for schema alerts
employee 10: select alerts.rule_task_overdue()   -> 42501: permission denied for schema alerts
service_role: perform alerts.run('all')          -> 42501 permission denied for schema alerts
anon: can_see_alert_reached / alert_rules_overview -> 42501 permission denied for function ...
```
pg_cron runs as the owner, as the build report says.

### Visibility: `can_see_alert_reached`

It is false at level 0, and it decides from the row's own columns (rule_code, owner_id, department_id, escalation_level). It never looks the alert up by id, so `alerts_select` cannot recurse.

Probe P3 used blocker_unowned: owner Team Lead 09, ladder level 2 to the Operations Head 04. At level 0 the owner wrote a remark containing `SECRET-REMARK`. Results as OH 04 (alert / alert threads / messages / events):
```
level 0:  0 0 0 0
level 2:  1 1 1 2          message read: "SECRET-REMARK about the client"
record:   blockers 0, tasks 0  (the record stays closed)
alert:    "Blocker incomplete on KG-9101 / Missing: owner, next action, review date. Raised by Jai T. on 02 Mar 10:30. / /tasks/KG-9101?alert=<id>"
events:   "- | Level 2, owner Isha T., for: Dev T.; told 1 of 1"
notification: "Escalated: Blocker incomplete on KG-9101 / Missing: owner, ..."
alert_act acknowledge -> 42501: You cannot act on this alert
alert_badges_for(blocker) -> blocker 1
outsider 06: alert 0, messages 0
```

So someone reached by the escalation sees:
- the generic text (task key and people's names only, I-1 holds);
- the link, which opens a record they cannot read (the UI's label read fails under RLS);
- the alert's history;
- **the remarks on the alert**, which they may also reply to. This is the round-2 design ("remarks on the alert also become readable"); see L-1 and L-3.

They cannot act on the alert.

### Raising escalation_level on purpose

Not possible for people:
- `escalation_level` and `escalated_at` are outside the column grant. Results: `42501: permission denied for table alerts` for the owner 09 and for the Founder (P4).
- The column grant is `ack_note, owner_id, resolution_note, snoozed_until, state` (P1d).
- Step times count from `first_seen_at`, which people cannot write.
- Ladders and work-rule params belong to the Founder and the Business Head only. The Portal Admin's rows are the integration rules, and none of them runs yet.

What people *can* move is who a reached step names (M-1, L-3).

### Lifecycle guard and column grants (L-5)

- Rule, record, key, text, severity, level and times are refused by the grant, and by the guard's jsonb comparison as a second check.
- A closed alert is final. Resolving needs `manual_resolve` (round 2).
- Snooze caps hold (24 hours for high and critical, 7 days otherwise).
- Hand-over: the target must not have left, and the policy's WITH CHECK keeps it within the caller's line. Results (P5):
  - 09 → HR 11: `42501: new row violates row-level security policy`;
  - the Founder → HR 11: allowed, and HR then reads the alert and its 2 remarks but not the blocker or the task (`1 2 0 0`). See L-2.
- The engine keeps a handed-over owner (`owner after run | 11`).

### The actions RPCs

- **`alert_act`** is invoker. A missing alert, an invisible one and a visible one the caller may not act on all give the same `42501: You cannot act on this alert` (P5, P3e): no oracle.
- **`alert_badges_for`** is invoker, capped at 500 keys (a 500-key call returned 0 rows without error), and decided by `alerts_select`.
- **`alert_rules_overview`** is definer:
  - It returns only rule configuration, which every signed-in user may already read (`alert_rules_select`).
  - It needs `current_person_id()` (45 rows for an employee).
  - anon is refused.

### Audit change

`audit.log_row_change()` is P1-T05's text (05_audit is its only earlier definition) plus the one step. P7 results:
```
last_seen_at only       -> 0 audit rows
last_seen_at + ack_note -> 1 audit row, after.ack_note = 'bundled'
```

A real change cannot hide behind `last_seen_at`:
- The comparison drops only the ignored keys and compares everything else, so any other changed column writes the full row.
- People cannot write `last_seen_at` (it is not in the grant).
- The only "touch" path is the engine's `update ... set last_seen_at` statement.
- The audit trigger is AFTER, so it sees the stamped `updated_at` and the guard's edits.
- `public.alerts` is the only table named `alerts`.

### The `alert_rules` params check (R2-L4) and who edits rules

P8 results:

| Who | Change | Result |
|---|---|---|
| Portal Admin | escalation of integration_stale | `42501` (guard_alert_rules runs first, as intended) |
| Portal Admin | `{"runs": 0}` | `22023 ... whole number from 1 to 10000000` |
| Portal Admin | an extra key | `22023 ... take exactly these keys: runs` |
| Portal Admin | a work rule | 0 rows |
| Team Lead | anything | 0 rows |
| Business Head | `"hours": "1"` | `22023 must be a number` |
| Business Head | `1e7` | accepted (10,000,000) |
| Business Head | `10000001` | `22023` |
| Business Head | a bad `owner_role` | `22023` |
| Business Head | JSON `null` | `22023` (SQL null resets to the default) |

The engine reads only keys the spec defines (`alerts.num`, `alerts.txt`).

### Existence oracles

- `alert_act`: none (above).
- `can_see_thread_record('alert', id)`: false for missing and invisible alike.
- Hand-over error order: I-2.
- Rule errors name only the keys, which `alert_rules_overview` shows anyway.

### Copied P1-T09 functions

I extracted the text and compared it:
- **`threads.notification_kinds()`**: 28 → 29 kinds. Removed: none. Added: `('alert_auto_resolved', 'normal', true)`. Header, language, volatility and search_path are identical. The only other difference is a line break.
- **`public.can_see_thread_record()`**: the only difference is the `'alert'` branch, which gains `or public.can_see_alert_reached(a.rule_code, a.owner_id, a.department_id, a.escalation_level)` from the same row. The comment is identical.
- The grants are kept: execute for authenticated and service_role, not anon (P1).
- `07_threads` is byte-identical to p1-foundation. `07c` (sorts later) touches only `audit_log_select`.

## Findings in detail

### M-1 (Medium): hand-over diverts the escalation away from the owner's manager

`alerts.targets(..., a.owner_id, ...)` works out `manager`, `team_lead` and `unit_head` from the **current** owner. A person with reports can hand the alert to a report (the policy allows anyone in their line), and the engine then keeps that owner for good. From then on:
- `manager` names the person who handed it over;
- `team_lead` (no longer equal to the owner) names them too.

The step that should reach their own manager reaches them instead. Probe P11 used task_review_waiting, reviewer Team Lead 09, ladder L1 `team_lead` (the reviewer leads the team, so the step falls to their manager, Chitra T. 03):
```
KG-9103 not handed:          Level 1, owner Isha T., for: Chitra T.; told 1 of 1
KG-9102 handed 09 -> 10:     Level 1, owner Jai T.,  for: Isha T.;   told 1 of 1
```

The manager can still see the alert (in_line_of), and the `handed_over` event is in the history. But the escalation, the control docs/03 §5 describes, never tells them. Steps that name roles (Operations Head, Business Head, Founder) are not affected.

**Fix:** work out the targets from the rule's owner (pass `h.owner_id` from the hits, or the owner recorded at `raised`). Alternatively, allow a hand-over below oneself only before level 1, or only for the top.

### M-2 (Medium): the escalated-snooze rule is bypassed through hand-over

The guard refuses a snooze at level 1 or more only when `v_me = old.owner_id`. After handing the escalated alert to a report, the former owner is "above the owner" and may snooze it, up to 7 days for medium (P11b):
```
09 snoozes escalated KG-9103 (still owner) -> 42501: This alert was escalated, so the person it was escalated to (or above) decides on a snooze
09 snoozes escalated KG-9102 (handed to 10) -> snoozed
```
Escalation waits while an alert is snoozed. Together with M-1, a Team Lead can keep their manager from ever being told, and delay level 3 by days.

**Fix:** at level 1 or more, allow a snooze only from the top or from people the ladder reached (`can_see_alert_reached`). Never allow it from someone with a `handed_over` event on the alert.

### L-1 to L-5

These are in the table above.

L-4 measured on the shared stack: 3,000 invisible alerts, employee 06 running `select count(*) from public.alerts`, a loaded host.
```
escalation_level 2 -> 14,060 ms     escalation_level 0 -> 9,182 ms
```
Most of the cost is the two P1-T04 branches already there. The third adds about 50% on escalated rows.

### I-6 (Info): coordination for the merge

- **p1-t04b `20261223120000_05c_column_guards.sql`** adds `guard_columns` on `public.alerts` with `'only'` columns `state, acknowledged_by, acknowledged_at, ack_note, snoozed_until, resolution_note`.
  - Once merged, it will refuse `owner_id` (hand-over).
  - It will also refuse `resolved_by` and `resolved_at`, which `alerts_20_guard` sets on resolve. `alerts_20_guard` fires first by name.
  - P1-T13's column grant already covers L-5, so p1-t04b can drop its alerts row, as the build report §1.3 suggests.
- **p1-t12 `20261223130000_14_cron.sql`** writes `threads.notification_kinds()` from `spec/notification_kinds.sql`. It sorts *before* 10, so 10's hand-written copy wins.
  - The two must stay identical. p1-t12's pin `schema/01_notification_kinds` will show any drift.
  - After both merge, a later migration should leave one source.

## Probes run

Shared database, under the lock. Two periods, each starting with a fresh `supabase db reset` from this worktree:
- 13:59–14:03 UTC: the first run stopped at a fixture error (a remark needs `page_key`);
- 14:06–14:08 UTC: the full run.

The reset applied 08, 09, 10 and 07c (`Finished supabase db reset on branch p1-t13.`). Everything ran in one transaction that was rolled back (`ROLLBACK`).

| Probe | What it covered |
|---|---|
| P1 | grants, owners, search_path |
| P2 | running the engine |
| P3 | reach and remarks |
| P4 | the level |
| P5 | hand-over and oracles |
| P6 | arbitrary-argument calls |
| P7 | audit |
| P8 | rule values and editors |
| P9 | badge input |
| P10 | cost |
| P11 | hand-over against escalation and snooze |

The script is `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\p1t13_sec_probe.sql`, and its output is `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\p1t13_sec_probe.out`. No scratch container was used. The lock was released at 14:08:38 UTC. No test files were run, because this review only probes.

PASS

## Round 3 re-check

Combined QA and security re-check (speed rules) of build rounds 3, 3b, 3c and 3d. The verdict is on head
**f9c8bd0**. The given head was b81f663. During the review the coordinator moved it three times:
- to 0913792 (two test pins);
- to 01c32d6 (merge of p1-foundation with P1-T12; new migrations 14_cron, 14b_send_caps and 10c_notification_kinds);
- to f9c8bd0 (the edge kinds test expects 29 kinds; test only, and the database is unchanged from 01c32d6). Every database result is from my private kdb `kdb-t13rc`, rebuilt at 01c32d6
(39 migrations). The probes, the new test file and the full suite are described in `P1-T13-qa.md`,
"Round 3 re-check". Nothing committed.

### Round 1 findings: state

| # | State | Evidence |
|---|---|---|
| M-1 hand-over diverts the ladder | **Closed** | `rule_owner_id`; the ladder, `can_see_alert_reached`, `alerts_select` and `can_see_thread_record` use `coalesce(rule_owner_id, owner_id)`. r2 probe: "Level 1, owner Jai T., for: Chitra T.; told 1 of 1". With a grant opened, the guard refuses `rule_owner_id`, and the engine rewrites it from the rule |
| M-2 escalated snooze bypassed through hand-over | **Closed** | `v_may_decide`: at level 1 or above, only the top or a reached person, never the owner or a hander. r2 probes M-2 c0 to c7 pass, and my A16 to A18 add the hander's combined "take back and snooze" |
| D2 (round 2, the same class as M-2): wake + "I'm on it" | **Closed** | D2 (a): `acknowledged_at` is the first ack of the episode. D2 (b): "I'm on it" uses `v_may_decide`. `ack_bypass.sql`: all three alerts end open L3 |
| L-1 reached people read remarks on restricted records | **Closed** (coordinator decision 3b) | The `'alert'` remark branch leaves out reached people on restricted records. `'alert_row'` is used for alert notifications only. A reached OH is told generically (`/inbox?alert=<id>`, no record) and cannot read or start remarks. See R3-L1 for the notes on the row |
| L-2 hand-over to someone who cannot read the record | **Closed** | `alerts_25_handover` requires access, a login and `person_sees`. rls/22_collab #32 and #33 pass, and so do 08 #28 to #31 |
| L-3 reach worked out again on every read | **Deferred**, accepted by the coordinator ("ladder edits rare"). Owner: P1-T17 or later | No change |
| L-4 per-row cost of the reached branch | **Closed** | `escalation_level > 0 and ...`. Call count: level 0 = 2 calls (from earlier statements), level 2 = 204 for 200 rows |
| L-5 escalation notification volume | **Deferred**. Partly covered by P1-T12's send caps, now merged. Grouping `alert_escalated` per recipient and rule has **no named owner**: the coordinator should route it | `alerts.tell` groups per alert (`alert:<id>`). 14b groups only `remark_escalation` |
| I-1 `can_see_alert_reached` callable with any arguments | Accepted | Unchanged |
| I-2 hand-over error order as an oracle | Accepted | Unknown and exited both give 22023. Active but outside the line gives 42501 from the policy, and `check_handover` says nothing first. The directory shows the same |
| I-3 badge uuid regex | **Closed** | Strict regex. Malformed keys are skipped |
| I-4 `audit.ignored_columns()` matches on table name only | Accepted | Left alone |
| I-5 `escalation_level` check | **Closed** | `alerts_escalation_level_check` (0 to 3) |
| I-6 merge coordination | **Closed** | P1-T04b dropped its alerts row: 05c has no alerts rule and no trigger on alerts. P1-T12: `10c_notification_kinds` sorts after 10 and leaves one source for the list. schema/01_notification_kinds passes |
| I-7 hand-over to someone with no login or access | **Closed** | 08 #29 |

### What I tried against the new may-decide check (all held)

The details are in qa_r3_recheck A1 to A24 and C1 to C12.
- **The owner after escalation**: `alert_act` acknowledge and snooze, plain UPDATEs to acknowledged and to snoozed, and `owner_id` rewritten to itself together with an ack. All are refused with 42501.
- **Typed stamps**: `acknowledged_at`, `acknowledged_by` (acking in the reached TL's name), `snooze_seconds` and `escalation_level` are all refused by the column grants. With a grant opened, the guard still refuses them (D-3, r2 #38).
- **The hander**, who is reached as the TL, is refused for ack, snooze, and "take it back and snooze in one statement".
- **Delegations** (`covers` includes alerts):
  - the reached TL's delegation to the owner does not let the owner decide;
  - the TL's delegate outside the owner's line cannot act at all, because the update policy is the owner's line.
  - No policy or check reads an alerts delegation, so a delegate gains nothing.
- **The other actions**:
  - note: allowed, holds nothing;
  - wake: 22023 on an open alert; on a snoozed one it only shortens the hold and gives back the unused time;
  - resolve: 42501 for a rule without manual resolve;
  - hand_over: up the line, 42501;
  - an unknown action: 22023.
- **snooze_seconds arithmetic**:
  - refused: now(), the past, null, `'infinity'`, and `snoozed_until` without the state;
  - exactly 24 h is accepted, and 24 h + 1 s is refused;
  - a renewal at the same instant stays at 86400;
  - with under a minute left, the message is "used all its snooze time";
  - the exact rest is accepted;
  - give-back uses floor, so it never returns more than was left.
- **Severity rise**:
  - a snooze of exactly 24 h is not cut;
  - 24 h + 1 s is cut by 1 s;
  - an acknowledged alert has nothing to cut;
  - the cut end is exact to the second;
  - with nothing left, the alert opens in the same run (08_round3).
- **Mutants** (4, all killed; see the QA section): ack not gated, re-ack restarting the window, the hander check dropped, and the cut boundary off by one.

### Restricted records (3b): what leaks

- **Text.** Title and detail are generic, for example "Person overloaded: Lokesh T." and "Open work has been above 120% of the weekly capacity for 2 weeks.". The daily_update_missing text is a name and a date. The OH's notification has no `record_type` or `record_id`, and its link is `/inbox` with `alert=<id>`.
- **Who sees nothing.** Someone not reached sees no row and no history, and `can_see_thread_record('alert_row', ...)` is false for them. Across 98 person-alert pairs, `alert_row` equals `alerts_select` exactly. An unknown id is false.
- **Remarks.** `'alert_row'` cannot carry a remark: `threads.record_types()` refuses it, and `threads.notify` is not executable by API roles. `thread_mention_check` and `thread_defaults` on `'alert_row'` answer only to a caller who already sees the alert.

### New findings

**No High, no Medium.** 1 Low, 4 Info.

| # | Grade | Finding | Fix |
|---|---|---|---|
| R3-L1 | Low | On a restricted record, a person reached only through the ladder reads the owner's free-text `ack_note` and `resolution_note` on the row. The `acknowledged` event in `alert_events` repeats the same note. E6 pins this as built: the OH reads "PRIVATE-ACK-NOTE" on a capacity_overload alert about person 12. The remark channel is closed to them, so a note written for the HR line reaches the Operations Head | For reached-only readers of a restricted alert, serve the row without the two notes and the event notes (a definer read RPC or a view), or decide it is accepted and have the UI say "people the alert was escalated to see this note". Coordinator's decision. If it is accepted, keep E6; if it is changed, flip E6 |
| R3-I1 | Info | The rule is strict: at level 1, 03 (the unit head, above the reached TL) is not on the ladder, so cannot ack or snooze (A20). The message says "the person it was escalated to (or above)", but "above" means only the top | Reword to "(or the Founder or Business Head)", or allow `in_line_of(reached person)` |
| R3-I2 | Info | D2 (a) consequence: once the episode's 24 hours of "I'm on it" have run out, a reached person's ack holds nothing. The next run reopens the alert and tells the owner "Still open". The reached person's remaining lever is a snooze, within what is left of the cap | UI copy: "I'm on it" shows the time left in the episode |
| R3-I3 | Info | A rule owner who is top (the BH as decider) is neither owner nor hander after the Founder hands their alert to someone else. So the BH may snooze it once escalated, although the ladder escalates above them (analysis only, needs the Founder's own hand-over) | Exclude `rule_owner_id` as well as the owner in `v_may_decide` |
| R3-I4 | Info | 0913792's pin comment in rls/qa_p1t04b_probes #27 says P1-T13's guard refuses `ack_note` + `severity`. It is the column grant ("permission denied") that refuses it first. The result, 42501, is right | Wording only |

### 10c_notification_kinds (asked by the coordinator)

- `threads.notification_kinds()` and `delivery.kind_channels()`:
  - owner `postgres`, ACL `{postgres=X/postgres}`, not security definer, stable;
  - only `create or replace`, no grant, so the ACL from 14_cron and 10 is kept.
- Schemas `threads` and `delivery`: `{postgres=UC/postgres}`. authenticated, anon and service_role have neither USAGE nor CREATE on either.
- `delivery` has no tables. The kinds and channels are code, so they change only by migration. **No user can change a kind or a channel.**
- Both lists have 29 rows, and a full join on `kind` finds no kind missing from either. alert_auto_resolved is `normal`, mutable, with push and email `if_unread`. schema/01_notification_kinds and delivery/* pass.
- `threads.notify` is not redefined by 14_cron, 14b or 10c, so 10's `'alert_row'` version is the one in force.

No High finding. R3-L1 (Low) and L-5's missing owner are for the coordinator to route; neither blocks the merge.

PASS

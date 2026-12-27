# P1-T13 build report, round 1 (database part)

Builder: db-engineer. Worktree `admin_panel-p1-t13`, branch p1-t13 (from p1-t09 at 734940a). Nothing committed.
The frontend part (AlertStrip, AlertPopover, AlertBadge, /admin/alert-rules) is left for the frontend
engineer; section 6 is their contract.

## 1. What was built

| File | What |
|---|---|
| `supabase/migrations/20261223140000_08_alerts_engine.sql` | The engine: audit ignored columns, schema `alerts`, the hit type, the rule registry, the spec's parameters, helpers, `alerts.run`, people's writes on alerts (column grants, guard, event log, `alert_act`), alert_rules value checks, `alert_rules_overview`, `alert_badges_for`, grants |
| `supabase/migrations/20261223140100_09_alert_rules_work.sql` | The 11 work rules `alerts.rule_<code>(p_now)` and their registry (schedule, first responders, default ladder, clear note) |
| `supabase/tests/alerts/01_engine_shape.test.sql` (24) | Registry, param_spec against the seeded rules, default ladders, grants, triggers, not in Realtime |
| `supabase/tests/alerts/02_task_rules.test.sql` (33) | task_overdue, task_blocked, task_review_waiting: raise, dedupe (N8: 4 runs, 1 alert), escalate (N9: owner kept), clear, new episode |
| `supabase/tests/alerts/03_audit_ignore.test.sql` (13) | The audit-ignore pin and its controls |
| `supabase/tests/alerts/04_update_rules.test.sql` (31) | daily_update_missing, weekly_summary_missing |
| `supabase/tests/alerts/05_other_rules.test.sql` (40) | blocker_unowned, handoff_not_accepted, remark_overdue, decision_overdue, access_request_pending, capacity_overload |
| `supabase/tests/alerts/06_lifecycle.test.sql` (47) | L-5, who may act, acknowledge (escalation pauses), snooze (N10), wake, hand over, badges, resolve, switched-off rule |
| `supabase/tests/alerts/07_rule_values.test.sql` (44) | R2-L4 params keys and kinds, ladder shape, values used, alert_rules_overview |
| `supabase/tests/alerts/90_no_hidden_text.test.sql` (9) | I-1: marked text in every source, no alert, event or notification carries it |
| `supabase/tests/rls/24_security_r2.test.sql` | One assertion changed, one added (section 5; needs your approval) |
| `web/src/types/database.ts` | Regenerated |

241 new assertions in 8 files.

### 1.1 The engine (08)

- **Rules.** A rule is `alerts.rule_<code>(p_now timestamptz default now()) returns setof alerts.hit`.
  - `alerts.hit` = (dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path, link_query, brand_id, department_id), as docs/03 §5.
  - `p_now` lets the tests play several runs inside one transaction.
- **Registry.** `alerts.rules()` unions every `alerts.registry_<area>()` function. Each later rule file adds its own registry, so no one replaces another's.
  - Columns: code, bucket (15m, hourly, daily), first_also (targets told when the alert opens), ladder (the default escalation), cleared (the auto-resolve note).
- **`alerts.run(p_schedule default 'all', p_now default now(), p_rule default null) returns jsonb`.**
  - Definer, owner only. Unknown schedule: 22023. Takes an advisory transaction lock, so two runs never overlap.
  - For each registered and seeded rule of the schedule:
    1. A switched-off rule auto-resolves its active alerts ("Cleared: the rule was switched off.").
    2. A hit with no live alert for its key opens one. `on conflict (dedupe_key) where state in (...) do nothing` against the existing partial unique index. It logs `raised` and calls `notify()` (alert_raised, reason owner, priority from severity: critical, high, normal, low) for the owner and the rule's first_also.
    3. A hit with a live alert:
       - if nothing changed, `last_seen_at` only (not audited, section 1.2);
       - if severity, text, link, brand, department or owner changed, one update (audited). A new owner gets an `owner_changed` event and is told.
       - The owner a person handed the alert to (a `handed_over` event) is kept.
    4. A live alert whose key is not among the hits is auto_resolved, unless the rule is manual_resolve. It gets resolved_at = p_now, resolved_by null, the rule's "Cleared: ..." note and an `auto_resolved` event.
    5. A snoozed alert whose snooze ended, or an acknowledged one 24 hours after its last change, is open again. Event `reopened`; the owner is told ("Still open: ...").
    6. An open alert climbs its ladder: every step whose time has come adds its people (alert_escalated, reason escalated); the owner stays. Escalation waits while the alert is acknowledged or snoozed.
  - Returns counts: rules, raised, touched, changed, cleared, reopened, escalated.
- **Ladders.** `alert_rules.escalation` when set, else the registry's default with parameters filled in.
  - A step is `{"level": 1..3, "to": [targets], one timing, "owner_role"?}`.
  - Timings:
    - `after_hours`;
    - `after_working_days` (n × the working day, through `work.add_working_hours` on the owner's calendar);
    - `next_working_day_at` ("HH:MM" IST on the owner's next working day, `work.add_working_days`).
  - Targets: manager, team_lead, unit_head, operations_head, digital_marketing_head, sales_head, hr, business_head, founder. Only people with access; never the owner.
  - Every step counts from `first_seen_at`.
- **Notifications** all go through `threads.notify()`, which drops whoever cannot see the alert (can_see_alert_for, evaluated as that person). The engine does not switch claims itself; the escalation event says "for: <names>; told n of m".

### 1.2 Audit: the 15-minute refresh is not recorded

- New `audit.ignored_columns()` returns (table_name, column_name). Today: (`alerts`, `last_seen_at`). It is not definer, so the audit schema rule (only the two trigger functions are definer) holds.
- `audit.log_row_change()` is replaced with P1-T05's text plus one step: on UPDATE, if the row minus the ignored columns is unchanged, it returns null.
- An update that changes an ignored column together with anything else is recorded in full.
- Pinned by 03_audit_ignore #1. #5 shows that three refreshes write no row; #7, #9 and #11 show that a mixed update, an engine change and a person's change are recorded; #12 shows that another table is unaffected.

### 1.3 People's writes on alerts (P1-T04 security L-5)

- `UPDATE` on `public.alerts` for authenticated is now column-level: state, ack_note, snoozed_until, resolution_note, owner_id. Any other column (record_type, record_id, rule_code, dedupe_key, title, severity, level, times) is refused with 42501 by the grant, for the Founder too (06 #1 to #6).
- **P1-T04b can skip its guard "alert owners cannot re-point an alert's record": this task does it.** It is pinned by 06_lifecycle #1 to #5 and 01_engine_shape #20.
- Trigger `alerts_20_guard` (`private.guard_alert_write`, invoker, acts only for `authenticated`):
  - A resolved or auto_resolved alert is closed for good (42501).
  - → acknowledged from open or snoozed needs an ack_note. It sets acknowledged_by and acknowledged_at.
  - → snoozed from open or acknowledged needs snoozed_until > now(). The cap is 24 hours for high and critical and 7 days otherwise (N10). Once escalated (level 1 or more), the owner cannot snooze; someone above can, and so can the top.
  - → open from snoozed or acknowledged ("wake").
  - → resolved needs a resolution_note and sets resolved_by and resolved_at. → auto_resolved is refused.
  - The hand-over target must not have left. The policy's own check (can_see_alert_for of the new owner) decides reach.
- Trigger `alerts_30_after_update` (definer, acts only when the role setting is `authenticated`) writes alert_events: acknowledged, snoozed, reopened, resolved, note, handed_over, with the person as actor.
- RPC `public.alert_act(...)` is invoker, so the policy, the grants and the guard decide. It raises 42501 when no row was reachable.

### 1.4 alert_rules values (P1-T04 security R2-L4)

- Trigger `values_check` (`alerts.check_rule_values`, BEFORE UPDATE, authenticated only). It is named to sort after `guard_alert_rules`, so a column the caller may not change still gets P1-T04's 42501 first.
  - It is UPDATE only. Nobody inserts rules through the API, and a BEFORE INSERT check would answer 22023 before the `alert_rules_insert` policy's 42501. The scratch run of rls/22_collab #5 caught this, and I fixed it.
- **params** must have exactly the keys of `alerts.param_spec()`, a copy of spec/alert_rules.json for all 45 rules.
  - Each value must be the same JSON kind as its default.
  - Numbers are whole, from 1 to 10,000,000.
  - remind and cutoff are "HH:MM"; due is "Mon 11:00".
  - Errors are 22023 with a message naming the keys.
- **escalation** must be null or a valid ladder (section 1.1). The engine reads only keys the rule defines.
- 01_engine_shape #7 pins param_spec against the seeded keys and kinds. TODO(P1-T12): spec.py generates param_spec, as for the notification kinds.

### 1.5 The 11 work rules (09)

| Rule | Bucket | Condition (at p_now) | Owner | Default ladder | Clears when |
|---|---|---|---|---|---|
| task_overdue | 15m | due_at passed, not approved, closed or cancelled. High once tl_after_days late | assignee | L1 manager at 24×tl_after_days h; L3 BH and Founder at 24×top_after_days h | approved, closed, cancelled, due moved |
| task_blocked | 15m | blocked since (latest task_event to blocked, else updated_at) ≥ days | assignee; Team Lead told at open | L3 BH after 24×days h | unblocked |
| task_review_waiting | 15m | submitted or under_review, not reviewed since the submission, `working_days` working days (reviewer's calendar) | reviewer, else the department's Team Lead | L1 team_lead after 2 working days | review decision |
| daily_update_missing | 15m | per person and day, last 7 days; today only after cutoff (IST). Conditions: daily_update_required; active, onboarding or notice; has access; joined; record existed that day; working day; no approved leave; no submitted update. Live older episodes stay until submitted | the person (record: person) | L1 manager at 09:30 the next working day | submitted, leave, left or no longer required |
| weekly_summary_missing | 15m | departments led by a team_lead with access; week_start = this ISO Monday; after `due` (Mon 11:00 IST); no submitted summary. Older live episodes stay | the Team Lead (record: department) | L2 unit_head after 1 working day; L3 BH after 2 | submitted |
| blocker_unowned | hourly | open, missing owner, next_action or review_on, raised `hours` ago | Team Lead of the task's or project's department, else the raiser's manager | L2 operations_head after 1 working day | complete or closed |
| handoff_not_accepted | hourly | requested and (`working_days` working days of the receiving lead, or due_on passed) | receiving department's lead | L2 operations_head after 1 working day | accepted, declined, done |
| remark_overdue | 15m | not a note, has an owner, due_at passed, open or reopened. High for an escalation | remark owner (record: thread; link opens the remark: `thread=<id>`) | L1 manager after manager_after_hours | answered, done, resolved |
| decision_overdue | daily | open, required_by before today (IST) | decider | L3 Founder after 24 h, only when the decider is the BH | decided, deferred, cancelled |
| access_request_pending | hourly | pending `hours` hours | requester's Team Lead (requester without a managing post), else their manager | L3 BH after `hours` h | decided |
| capacity_overload | daily | open effort points (1, 2, 3, 5, 8) above pct% of capacity_points_per_week now, 7 and 14 days ago | the person's Team Lead, else their manager (record: person) | L2 operations_head after 168 h | back under |

**Alert text (I-1).**
- Title and detail hold only the rule's words, thresholds, task keys, people's names (the directory), department names and IST dates.
- They never hold task titles, blocker text, remark labels or bodies, decision text, request reasons or update content.
- The UI shows the record's own label by reading the record under RLS.
- 90_no_hidden_text marks every such source. It runs every rule with the ladders climbing and finds the marker in no alert, alert event or alert notification. It also shows that the Founder reads person-record alerts they cannot open, and that those alerts are generic.

## 2. Cron: a documented hook for P1-T12

No schedule is added here: pg_cron is P1-T12's. The calls need no Vault secret (nothing leaves the database), and they are in the 08 header:

```sql
select cron.schedule('alerts-15m',    '*/15 * * * *',   $$select alerts.run('15m')$$);
select cron.schedule('alerts-hourly', '5 * * * *',      $$select alerts.run('hourly')$$);
select cron.schedule('alerts-daily',  '30 2,3,4 * * *', $$select alerts.run('daily')$$);  -- 08:00, 09:00, 10:00 IST
```

pg_cron runs as the owner, which is the only role that may execute `alerts.*`.

## 3. Decisions for the coordinator

1. **Resolve is allowed for every rule.**
   - BUILD_PLAN says "alert owners may resolve their alerts". docs/03 §5 says manual resolve applies only to manual_resolve rules.
   - I followed BUILD_PLAN: resolving closes the episode, and if the cause remains, the next run opens a new one (06 #43).
   - To restrict it: one line in the guard (`old` rule's manual_resolve).
2. **No notification on auto-resolve.** docs/03 says the owner is told when a high or critical alert clears, but the spec has no notification kind for it. It needs a spec kind (e.g. `alert_cleared`), which is outside my paths.
3. **Escalation targets outside the owner's line are not told.**
   - can_see_alert_for (P1-T04) is the top, the owner's line, and the Portal Admin for integration rules.
   - The Operations Head is in no work line here, so the operations_head steps (blocker_unowned, handoff_not_accepted, capacity_overload) reach level 2 but notify() tells nobody. The event says "told 0 of 1 (the others cannot see this alert)" (05 #6).
   - Fix options: widen can_see_alert_for to "people the alert was escalated to" (P1-T04's helper), or route these steps differently.
4. **Ladders count from first_seen_at.** For a 15-minute rule that is within 15 minutes of the condition, except at go-live or after a rule is switched back on.
5. **Default ladders live in code** (the registry), because the seed leaves `alert_rules.escalation` null. Where the spec names a target but no time, I chose the times shown in the table (flagged in the 09 comments).
6. **weekly_summary_missing week_start** is the Monday of the week the summary is due in.
7. **Owner re-pointing.** The engine follows the rule's owner (for example a reassigned task) unless a person handed the alert over.
8. **Alerts are not in Realtime.** threads/01_shape pins the publication to 4 tables, and the 15-minute refresh would be noisy. The UI follows `notifications` (which carries alert_id) and refetches.
9. **The 18:00 daily reminder** (`params.remind`) is a notification, not an alert. Left as TODO(P1-T15).
10. **capacity_overload history** uses today's assignee: there is no assignment history.

## 4. Measured cost (scratch container under heavy host load, 14 seeded people, 40 tasks; the shared stack ran all 8 alerts files in 13 s)

```
select alerts.run('all', '2027-03-03 14:00+00');   -- raised 125   Time: 9696 ms
select alerts.run('15m', '2027-03-03 14:15+00');   -- touched 125  Time: 1361 ms
select alerts.run('all', '2027-03-06 14:15+00');   -- 36 raised, 125 escalated  Time: 22474 ms
```

Most of the time is `notify()`'s per-recipient visibility check (claim switch per person). A run that only touches is about 11 ms per alert. Raising or escalating is about 80 to 150 ms per alert. At go-live, daily_update_missing raises nothing for days before a person's record existed, so there is no backlog burst.

## 5. Outside my write paths (needs approval)

`supabase/tests/rls/24_security_r2.test.sql` (D-6). P1-T04's own R2-L4 finding makes this assertion wrong: integration_stale defines no thresholds.

Old:
```sql
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014',
    $q$ update public.alert_rules set params = '{"hours": 6}'::jsonb where code = 'integration_stale' $q$),
  '1', 'D-6: the Portal Admin changes the threshold of integration_stale');
```
New (plan 114 → 115):
```sql
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014',
    $q$ update public.alert_rules set params = '{"runs": 5}'::jsonb where code = 'work_sheet_sync_failed' $q$),
  '1', 'D-6: the Portal Admin changes the threshold of an integration rule (work_sheet_sync_failed runs)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014',
    $q$ update public.alert_rules set params = '{"hours": 6}'::jsonb where code = 'integration_stale' $q$),
  '22023', 'D-6 / R2-L4: but not a key the rule does not define (integration_stale has no thresholds)');
```

`audit.log_row_change()` is P1-T05's function. It is replaced (`create or replace`, nothing dropped) from my migration, as BUILD_PLAN asks.

## 6. Frontend contract

### Reads (as the signed-in user; RLS decides)

- **`public.alerts`**, through `alerts_select`: can_see_alert_for(owner, rule) or can_see_record(record).
  - Live alerts: `state in ('open','acknowledged','snoozed')`.
  - Columns:
    - id, rule_code, record_type, record_id, brand_id, department_id, owner_id;
    - severity (enum order critical, high, medium, low, so ascending sort puts critical first);
    - title, detail (generic text, safe to show to anyone who can read the row);
    - link_path, link_query (already includes `alert=<id>`, plus `thread=<id>` for remark alerts);
    - state, first_seen_at, last_seen_at;
    - acknowledged_by, acknowledged_at, ack_note, snoozed_until;
    - escalation_level (0 to 3), escalated_at;
    - resolved_at, resolved_by, resolution_note.
  - AlertStrip: filter by the page's brand_id, department_id or record ids.
  - Inbox Alerts tab: `owner_id = me`, or alerts the person was told about (`notifications.alert_id`).
- **`public.alert_events`**: the alert's history (kind, actor_id, at, note). Kinds: raised, owner_changed, escalated, reopened, auto_resolved, acknowledged, snoozed, resolved, note, handed_over. actor_id is null for the engine.
- **`public.notifications`** with alert_id: alert_raised and alert_escalated. This is the live signal. Alerts themselves are not in Realtime: refetch the alert when a notification with its alert_id arrives.
- **RPC `public.alert_badges_for(p_keys jsonb)`** → (record_type, record_id, open_count, top_severity, newest_alert_id).
  - Input: `[{"record_type":"task","record_id":"<uuid>"}, ...]`, at most 500 (22023 above that).
  - Invoker: records with no visible live alert return no row.
- **RPC `public.alert_rules_overview()`** → code, name, enabled, severity, params, param_defaults (the keys params takes), escalation (stored, may be null), escalation_in_force (the ladder the engine uses), manual_resolve, schedule, runs (the engine runs it yet: 11 rules today), run_bucket, can_edit, editable_columns.
- The record's label is read from the record itself under RLS (for example `tasks.title` by record_id). If the read fails, show only the alert's generic text.

### Writes

- **RPC `public.alert_act(p_alert_id uuid, p_action text, p_note text = null, p_until timestamptz = null, p_owner uuid = null) returns setof alerts`** (the row after the change):
  - `acknowledge` (p_note required): "I'm on it";
  - `snooze` (p_until; up to 24 h for high and critical, 7 days otherwise; after escalation not by the owner);
  - `wake`: end a snooze or an acknowledge;
  - `resolve` (p_note required);
  - `note` (p_note): update ack_note;
  - `hand_over` (p_owner, within the caller's reach; the top may give it to anyone with access).
  - Errors: 42501 (cannot act, closed, escalated snooze by the owner, outside reach) and 22023 (missing note, snooze cap, bad action). The messages are plain sentences meant to be shown as they are.
- Plain PostgREST `update` on alerts works for the same five columns with the same rules. alert_act is the intended path.
- **/admin/alert-rules**: `update public.alert_rules set <cols> where code = ...`.
  - Founder and Business Head: every rule, every column (enabled, severity, params, escalation, manual_resolve).
  - Portal Admin: enabled and params of ad_account_disconnected, integration_stale and work_sheet_sync_failed only.
  - Everyone else: 0 rows.
  - Errors: 42501 (column not yours), 22023 (params keys or kinds, ladder shape; the message names the problem).
  - The ladder editor writes the step format of section 1.1. Writing null returns the rule to its default ladder.

## 7. Gate output

The process changed during the task (AGENT_RULES, 2026-12-23): the full `supabase test db` now runs in GitHub CI at merge. Locally, I ran only the files this change affects, plus the shape and audit pins, on a fresh reset of the shared stack.

### 7.1 Lock period 1 (12:03 to 12:11 UTC): fresh reset, 17 files

Files run:
- `supabase/tests/alerts` (8 files);
- `rls/01_grants`, `rls/02_policy_shape`, `rls/03_policy_shape_t04`, `schema/00_spec_columns`;
- `triggers/audit`, `triggers/audit_hardening`;
- `rls/22_collab` (alerts and alert_rules policies), `rls/24_security_r2` (the edited assertion), `threads/01_shape` (Realtime and notify pins).

```
reset exit 0 12:04:06
Applying migration 20261223140000_08_alerts_engine.sql...
Applying migration 20261223140100_09_alert_rules_work.sql...
Finished supabase db reset on branch p1-t13.
test exit 1 12:11:20
.../alerts/01_engine_shape.test.sql .... ok
.../alerts/02_task_rules.test.sql ...... ok
.../alerts/03_audit_ignore.test.sql ....
All 12 subtests passed
.../alerts/04_update_rules.test.sql .... ok
.../alerts/05_other_rules.test.sql ..... ok
.../alerts/06_lifecycle.test.sql ....... ok
.../alerts/07_rule_values.test.sql .....
All 43 subtests passed
.../alerts/90_no_hidden_text.test.sql .. ok
.../rls/01_grants.test.sql ............. ok
.../rls/02_policy_shape.test.sql ....... ok
.../rls/03_policy_shape_t04.test.sql ... ok
.../schema/00_spec_columns.test.sql .... ok
.../triggers/audit.test.sql ............ ok
.../triggers/audit_hardening.test.sql .. ok
.../rls/22_collab.test.sql ............. ok
.../rls/24_security_r2.test.sql ........ ok
.../threads/01_shape.test.sql .......... ok
Test Summary Report
.../alerts/03_audit_ignore.test.sql  (Wstat: 0 Tests: 13 Failed: 1)
  Failed test:  12
  Parse errors: Tests out of sequence.  Found (10) but expected (11) ... Bad plan.  You planned 12 tests but ran 13.
.../alerts/07_rule_values.test.sql   (Wstat: 0 Tests: 44 Failed: 1)
  Failed test:  43
  Parse errors: Tests out of sequence.  Found (38) but expected (39) ...
Files=17, Tests=3144, 430 wallclock secs
Result: FAIL
```

**Cause of the two failures:** a test bug, not an engine bug. Every assertion passed ("All 12 subtests passed", "All 43 subtests passed"). Each file had one bare setup statement `select pg_temp.act(...)` that printed `ok`, and pg_prove read that line as a test. My scratch runner counts only `ok <n>`, so it missed this.

**Fix:** the two setup statements are now assertions themselves (`is(pg_temp.act(...), 'ok', ...)`, plans 12 → 13 and 43 → 44). I checked every alerts file: the number of `ok` lines equals its plan.

### 7.2 Lock period 2 (12:34 to 12:35 UTC): fresh reset, `supabase/tests/alerts`

```
reset exit 0 12:35:03
Applying migration 20261223140000_08_alerts_engine.sql...
Applying migration 20261223140100_09_alert_rules_work.sql...
Finished supabase db reset on branch p1-t13.
.../alerts/01_engine_shape.test.sql .... ok
.../alerts/02_task_rules.test.sql ...... ok
.../alerts/03_audit_ignore.test.sql .... ok
.../alerts/04_update_rules.test.sql .... ok
.../alerts/05_other_rules.test.sql ..... ok
.../alerts/06_lifecycle.test.sql ....... ok
.../alerts/07_rule_values.test.sql ..... ok
.../alerts/90_no_hidden_text.test.sql .. ok
All tests successful.
Files=8, Tests=241, 13 wallclock secs
Result: PASS
test exit 0 12:35:22
```
The other 9 files of period 1 passed against the same migrations, which have not changed since. Only the two test files changed between the periods. My scratch container (`p1t13-scratch`) is removed.

### 7.3 Scratch (private container, before the lock periods)

- Every alerts file passed.
- triggers/audit, audit_hardening, qa_p1t05_probes, schema/00_spec_columns, seed/seed_shape, every threads file and rls/22_collab, 23_platform passed. rls/10 to 21 passed in the first full scratch pass.
- Two scratch-only failures, both unrelated to this change:
  - `auth/session_check #10`: the scratch auth stand-in has no cascade from sessions to refresh_tokens.
  - `threads/07_badges #9`: a 50 ms timing check, failed with a host load average of 25 on 4 cores.
- rls/24_security_r2 and 26_security_r3 did not finish in scratch under that load (over 40 minutes). 24 passed on the shared stack (7.1). 26 is left to CI.
- The first scratch pass also found the BEFORE INSERT problem in `values_check` (rls/22_collab #5: 22023 instead of 42501), fixed in section 1.4.

### 7.4 Spec and types

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
$ git status --short spec/     (no change)
$ supabase gen types typescript --local > web/src/types/database.ts   (in lock period 1; exit 0, 5471 lines)
```
The types diff is additive: `alert_act`, `alert_badges_for` and `alert_rules_overview` under Functions (+50, -1 lines).

### 7.5 Web (scratch copy: `git archive HEAD web ...`, the regenerated database.ts copied in, `pnpm install --offline --frozen-lockfile`)

```
typecheck exit 0
lint exit 0
test exit 0
 Test Files  20 passed (20)
      Tests  411 passed (411)
```

## 8. git status --short

```
 M supabase/tests/rls/24_security_r2.test.sql
 M web/src/types/database.ts
?? orchestration/reports/P1-T13-build.md
?? supabase/migrations/20261223140000_08_alerts_engine.sql
?? supabase/migrations/20261223140100_09_alert_rules_work.sql
?? supabase/tests/alerts/
```


## Round 2

The coordinator's decisions on section 3: 1 to 3 built here; 4 to 10 accepted as built; 11 (cron) deferred. Nothing is committed. Round 1 (3da273e) is not edited: everything is in one new migration that sorts after it.

### What changed

**New migration `supabase/migrations/20261223140200_10_alerts_round2.sql`** (create or replace and alter only, nothing dropped):

1. **Manual resolve (decision 1, docs/03 §5).** `private.guard_alert_write()` is 08's text plus one check: moving an alert to `resolved` needs `alert_rules.manual_resolve = true` for its rule. Otherwise it fails with 42501 "This alert clears itself when the cause is fixed; only alerts of manual-resolve rules are resolved by hand". This applies to `alert_act(..., 'resolve')`, to a plain update and to the Founder. All 11 work rules are seeded with manual_resolve false, so today nobody resolves a work alert by hand.
2. **`alert_auto_resolved` (decision 2, docs/03 §5 "The owner is told only if the alert was high or critical").**
   - `spec/spec.py` NOTIFS has a new row: `("alert_auto_resolved", "normal", 1, "if_unread", 0, 1, "A high or critical alert you own cleared itself")`. I chose normal priority, push on, email if_unread, no WhatsApp, and can_mute true (it is good news); change the row if you want otherwise. `python spec/spec.py` then regenerated `spec/notification_kinds.json` and `docs/03a-alert-rules.generated.md`. No table or column changed.
   - `threads.notification_kinds()` (P1-T09's copy) now lists 29 kinds.
   - New `alerts.tell_cleared(alert, note)`: if the alert was high or critical, it notifies the owner (reason owner) with the title "Cleared: <title>" and the rule's clear note as the body. For low and medium it does nothing.
   - `alerts.run()` is 08's text plus two calls to it: step 4 (the cause is gone) and the switched-off rule.
3. **Escalation reaches the person it names (decision 3).**
   - New `public.can_see_alert_reached(rule_code, owner_id, department_id, escalation_level)`. It is definer, stable, with search_path set, executable by authenticated and not by anon. It returns true when the signed-in person is named by a step of the ladder in force at or below the alert's escalation_level, for the current owner and department, counting a step with an `owner_role` only when the owner holds that role (as alerts.run does). It works from the row's own columns, not a lookup by id (QA D1), and is false at level 0.
   - `alter policy alerts_select` adds it as a third branch. alert_events follows alerts_select.
   - `public.can_see_thread_record`'s `'alert'` branch (which `threads.notify` uses through person_sees) also asks it, so the people a step reaches are told.
   - It grants seeing only. alerts_update and alert_act are unchanged: the Operations Head gets "You cannot act on this alert". Remarks on the alert also become readable to people a step reached, because they share the same 'alert' branch.
   - History now says "told 1 of 1" for blocker_unowned, handoff_not_accepted and capacity_overload.

### Tests

The alerts files went from 241 to 257 assertions. No assertion was removed or weakened. The ones whose expected values changed are listed below.

| File | Plan | Round 2 |
|---|---|---|
| alerts/01_engine_shape | 24 → 27 | can_see_alert_reached shape and grants; the alerts_select text; alerts_update unchanged |
| alerts/02_task_rules | 33 → 35 | task_overdue (risen to high) clears and tells its owner only; task_blocked (high) clears and tells its owner with the "Cleared: ..." title and the clear note |
| alerts/05_other_rules | 40 → 47 | blocker_unowned: the OH cannot see it before level 2; once reached they see it and its history, are told, and cannot act; a medium alert clears quietly. #6 now expects "told 1 of 1"; handoff_not_accepted and capacity_overload get "told 1 of 1" checks; the capacity told list now has `04 alert_escalated escalated high` |
| alerts/06_lifecycle | 47 → 51 | the owner and the Founder cannot resolve task_blocked (42501) and the alert stays open. Then, as postgres, `manual_resolve = true` is set on task_blocked and the existing resolve tests run unchanged (they prove a manual_resolve rule can be resolved by hand). The switched-off clear tells the owner |
| threads/01_shape (outside my paths) | same | the kinds pin now lists 29 kinds with `('alert_auto_resolved', 'normal', true)` |

### Ladder times I chose (decision 4, so the user can change them)

These are in `alerts.registry_work()` (09). The Founder or the Business Head can override any of them in `alert_rules.escalation`, and alert_rules_overview shows the ladder in force. "(chosen)" means the spec names a target but no time.

| Rule | Ladder |
|---|---|
| task_overdue | L1 manager after tl_after_days × 24 h; L3 Business Head and Founder after top_after_days × 24 h |
| task_blocked | first also to the Team Lead; L3 Business Head after days × 24 h (chosen) |
| task_review_waiting | L1 Team Lead after 2 working days |
| daily_update_missing | L1 manager at 09:30 on the next working day |
| weekly_summary_missing | L2 unit head after 1 working day; L3 Business Head after 2 working days (chosen) |
| blocker_unowned | L2 Operations Head after 1 working day (chosen) |
| handoff_not_accepted | L2 Operations Head after 1 working day |
| remark_overdue | L1 manager after manager_after_hours |
| decision_overdue | L3 Founder after 24 h, only when the owner is the Business Head (chosen) |
| access_request_pending | L3 Business Head after the hours parameter |
| capacity_overload | L2 Operations Head after 168 h (chosen) |

### Outside my write paths

- `spec/spec.py`, plus the generated `spec/notification_kinds.json` and `docs/03a-alert-rules.generated.md`: the new kind (decision 2).
- `threads.notification_kinds()` and `public.can_see_thread_record()` (P1-T09 objects): replaced in my migration with P1-T09's text plus the one change each. I checked that both texts are identical between 3da273e and p1-foundation 0a5843c.
- Policy `alerts_select` (P1-T04): altered to add the third branch.
- `supabase/tests/threads/01_shape.test.sql`: the kinds pin.
- `web/src/types/database.ts`: regenerated; one new entry (`can_see_alert_reached`).

### Gate output

`python spec/spec.py` (after the merge; no unstaged diff afterwards):
```
ok: 113 tables, 1561 columns, 73 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2477 schema tests
```

Lock period 1, 13:02–13:16 UTC, fresh `supabase db reset` before the merge, 17 files (alerts/*, rls/01_grants, 02_policy_shape, 03_policy_shape_t04, schema/00_spec_columns, rls/22_collab, rls/24_security_r2, threads/01_shape, 02_visibility, 04_notify):
```
alerts/02_task_rules.test.sql   (Wstat: 0 Tests: 35 Failed: 1)  Failed test: 13
alerts/05_other_rules.test.sql  (Wstat: 0 Tests: 46 Failed: 1)  Failed test: 8
Files=17, Tests=3072, 787 wallclock secs
Result: FAIL
```
Both failures were wrong expectations in my new assertions, not engine faults:
- 05 #8 expected priority `medium`, but alert_raised priority comes from priority_of(medium), which is `normal`.
- 02 #13 expected a medium task_overdue alert to clear quietly, but by then the rule had raised it to high (tl_after_days late), so its owner was rightly told.

I corrected both, and added a medium-clears-quietly check on blocker_unowned (05). Every other file in that run, the pins included, passed.

Then, as the coordinator asked, I ran `git merge --no-commit --no-ff p1-foundation` (0a5843c). The merge was automatic with no conflicts, and my round 2 diff was re-applied on top with `git apply --3way`. Lock period 2, 13:25–13:27 UTC, fresh reset, then `supabase gen types typescript --local` (exit 0, 5491 lines, written to web/src/types/database.ts; diff +3 lines), then:
```
Applying migration 20261223100000_18_imports.sql...
Applying migration 20261223140000_08_alerts_engine.sql...
Applying migration 20261223140100_09_alert_rules_work.sql...
Applying migration 20261223140200_10_alerts_round2.sql...
Applying migration 20261223150000_07c_threads_audit_policy.sql...
Finished supabase db reset on branch p1-t13.
alerts/01_engine_shape .... ok    alerts/02_task_rules ...... ok
alerts/03_audit_ignore .... ok    alerts/04_update_rules .... ok
alerts/05_other_rules ..... ok    alerts/06_lifecycle ....... ok
alerts/07_rule_values ..... ok    alerts/90_no_hidden_text .. ok
threads/01_shape .......... ok    threads/10_security_r2 .... ok
Files=10, Tests=315, 9 wallclock secs
Result: PASS
```
- **Not re-run after the merge:** the pins of lock period 1 (they passed before the merge) and the files the merge brought in (rls/90_perf, 25_workflow_integrity, threads/11_qa_r2 and others). CI runs them in the full suite.
- **Web was not checked in round 2:** this worktree has no web/node_modules. The type change only adds one function entry.
- **Cleanup:** no scratch container was used in round 2, and I hold no lock.

## Round 3

Builder: backend-engineer. Worktree `admin_panel-p1-t13`, branch p1-t13, from head 8809a70. Nothing committed. The three
migrations are not merged, so they were edited in place and keep their versions (20261223140000, 20261223140100,
20261223140200). All database results below come from my private kdb database `kdb-be13`, not the shared stack;
the shared stack was used only for `supabase gen types` (see Gate output).

### What changed

| # | Decision | Where | Tests |
|---|---|---|---|
| 1 | **D1, snooze cap per episode.** New column `alerts.snooze_seconds` (spec.py, `int req def:0 @sys`): the snooze time granted in this episode, the current snooze counted to its end. A renewal gives back what is left of the current snooze and may not end later than the rest of the cap allows (24 h high and critical, 7 days otherwise). A snooze after one ran out has only the rest. Waking early, "I'm on it" or resolving gives back the unused part. A new episode starts at 0. | 10 §0 (column), §A guard | 08_round3 #1 to #18: renewal refused past the rest (with "4 h 0 min left"), the cap reached exactly (accepted), +1 s refused, a plain update refused, a snooze after expiry refused for the owner and the Founder, give-back on wake and on "I'm on it", the medium 7-day rest |
| 2 | **"I'm on it" clock.** Runs from `acknowledged_at`; a note does not reset it; only a new ack (after the alert is open again) does. docs/03 §5: the state diagram line and a new bullet. | 10 §B `alerts.run` step 5 | 08 #19 to #24 (acknowledged 23 h ago plus a note 1 h ago: open at exactly 24 h after the ack, not one second before; a new ack restarts the clock) |
| 3 | **M-1.** New column `alerts.rule_owner_id` (spec.py, `uuid fk:people @sys`): the owner the rule names, set on every run from the hit. The ladder's targets, its calendar (`step_due`) and `owner_role` use `coalesce(rule_owner_id, owner_id)`; so do `alerts_select`'s reached branch and `can_see_thread_record`. The current (hand-picked) owner is never a target. | 10 §0, §B, §C | 08 #32 to #35: the probe's scenario (task_review_waiting, reviewer TL 09 hands to report 10): level 1 still reaches 09's manager Chitra ("Level 1, owner Jai T., for: Chitra T.; told 1 of 1"), the control alert the same; owner 10, rule owner 09 |
| 4 | **M-2.** At level 1 or more a snooze is allowed only from `is_top()` or someone `can_see_alert_reached` names, and never from the current owner or anyone with a `handed_over` event on the alert (the top included when they are the owner or the hander). This is checked before the cap. | 10 §A guard | 08 #36 to #39 (hander 09 and owner 10 refused, reached 03 and the BH allowed); QA #520 (below) |
| 5 | **L-1.** `alerts.record_is_restricted(type, id)`: person, people_private, people_costs, performance_reviews, leave_requests, hr_requests (both spellings), and a remark (`thread`) on one of them. For those, `can_see_thread_record('alert')` leaves out the reached branch. | 10 §0, §C | 08 #43 to #47 (capacity_overload on person 12: OH reached, sees the row, not the remarks; the owner reads them; an unrestricted record's reached person reads them) |
| 6 | **L-2 (and I-7).** New definer trigger `alerts_25_handover` (`alerts.check_handover`, BEFORE UPDATE OF owner_id, API callers only, after the guard): the new owner must have access and a login, and `threads.person_sees(new owner, record)` must be true. Outside the caller's reach it says nothing and lets the policy refuse (42501), so it is no oracle about that person. `can_see_thread_record` now also answers for the record types an alert lives on that are not remark records (blocker, handoff, decision, access_request: the content check; department: everyone reads departments), so person_sees can answer for them. | 10 §A, §C | 08 #28 to #31 (Talent refused for a social media task, no login refused, out of reach still 42501, the unit head accepted); 06 hand-over (below) |
| 7 | **L-4.** `alerts_select`'s third branch is `escalation_level > 0 and (select can_see_alert_reached(...))`. | 10 §C | 01 #20 pin; 08 #48 |
| 8 | **L-3, L-5: accepted, no change.** L-3: "ladder edits rare; P1-T17 or later". L-5: "per-group cap in P1-T12 covers bursts; grouping per recipient and rule later". | none | none |
| 9 | **Info.** `alert_badges_for` uses a strict uuid regex and skips malformed ids (also QA Low 2). `check (escalation_level between 0 and 3)` (`alerts_escalation_level_check`). `audit.ignored_columns()` left alone. | 08 §G; 10 §0 | 08 #27, #49, #50 |
| 10 | **QA Lows.** The escalation event names why each person was not told: "has no login yet", "sees the alert but is not notified, as its record is restricted", or "cannot see this alert" (worked out from the notifications the call inserted). `alert_act('wake')` on an open alert raises 22023 "This alert is already open" (after the update, so only someone who may act learns it; the no-op is rolled back). task_overdue level 1 is `team_lead`; the `team_lead` target now falls back to the owner's manager when the department has no lead (for every rule that names it). | 10 §B; 08 `alert_act`, `alerts.targets`; 09 registry | 08 #25, #26 (wake), #40, #41 (event text), #42 (team_lead fallback); QA probes below |
| 11 | **QA note 4.** remark_overdue `link_path` is `/inbox` with `link_query` `thread=<thread id>`, never the record's page. | 09 | 05 #19, 08 #51 |
| 12 | **D-3 (P1-T04b QA, added by the coordinator).** Who acknowledged or resolved an alert, and when, is the database's: the guard stamps `acknowledged_by`/`acknowledged_at` (on "I'm on it") and `resolved_by`/`resolved_at` (on a manual resolve) from `public.current_person_id()` and `now()`, and now refuses any hand-typed change to those four columns with 42501 "Who acknowledged or resolved an alert, and when, is recorded by the database", whatever a column grant would allow. (On this branch the grants already left them out, and the generic changed-columns check refused them; D-3 came from 05c's alerts row, which listed `acknowledged_by` as editable because spec.py tagged it `@emp`.) spec.py: `acknowledged_by` is now `@sys`, so the generated role data sheet no longer lists it as editable. There is no `snoozed_by`: who snoozed is the `snoozed` event's actor, written by the after-update trigger (alert_events has no insert policy). The ids are people ids (`current_person_id()`), not `auth.uid()`, as the columns reference people. | 10 §A guard; spec.py | 08 #54 to #65 (numbers as of 3b): no column grant; a plain write refused by the grants; then, with the four columns granted inside the test (rolled back), an ack naming someone else, an ack with a typed time, a rewrite and a clear after the ack, a resolve naming someone else and one with a typed time are all refused; plain ack and resolve record the caller and now() |

### Decisions and consequences for the coordinator

1. **L-1 stops the notification too, not only the remarks.** `threads.notify` decides alert notifications with the same `can_see_thread_record('alert')`, so a person reached on a restricted record is no longer *told*; they still see the row (alerts_select) with its generic text. Today this affects capacity_overload's level 2 (the Operations Head): "told 0 of 1 (Dev T. sees the alert but is not notified, as its record is restricted)". daily_update_missing's level 1 (the manager) is in the owner's line, so it is still told. If the OH should be told, the options are a notify path for alert notifications that does not go through the remark check (a change to P1-T09's notify), or routing that step to someone in the line.
2. **L-2 calls `threads.person_sees` with a person an API caller named.** P1-T09's rule says its claim switching is used only with people the migration computed; threads/01_shape's call-site pin lists only the public, private, threads, auth_hooks and work schemas, so `alerts.check_handover` does not show up there (and the pin passes). I kept it narrow: the reach check runs first, the person must already be in the caller's line (or the caller is top), and the answer is only "can they open this record".
3. **M-2 is strict.** The top may not snooze an escalated alert they own or handed over (for example the BH as the decider of an escalated decision_overdue). Who may snooze is checked before the cap.
4. **"Acknowledge" on an already acknowledged alert** is only a note change (the state does not change), so it does not reset the clock either; the clock is reset by "I'm on it" from open or snoozed.
5. **L-4 measured** (below): the reached function is no longer called for level 0 rows (300 calls → 0), but the wall time on kdb did not move measurably: the cost is in P1-T04's two branches (can_see_alert_for, can_see_record).

### Tests changed (decided behaviour only)

- **QA probe file `qa_p1t13_probes.test.sql`** (plan unchanged, 199):
  - line 443 (assertion 99), capacity_overload level 2: "told 1 of 1" → "told 0 of 1 (Dev T. sees the alert but is not notified, as its record is restricted)" (L-1).
  - line 483 (assertion 107), waking an open alert: "ok open 0" → "22023: This alert is already open open 0" (QA Low).
  - line 525 (assertion 126), the owner's manager snoozing H at level 3: '1' → '42501' (M-2: task_blocked's level 3 reaches the BH only; H has also used its 24 h, D1).
  - line 612 (assertion 153), the default ladder in force: `"to": ["manager"]` → `"to": ["team_lead"]` (QA Low, task_overdue level 1).
- **05_other_rules** (47): remark_overdue link (record page) → `/inbox` `thread=<id>`; capacity_overload event "told 1 of 1" → "told 0 of 1 (...)" and its told list loses `04 alert_escalated`.
- **06_lifecycle** (51 → 52): the Founder's hand-over to Talent (who cannot read the social media task) is now refused (new assertion); the hand-over goes to the unit head 03 instead, so the owner kept is 03 and the history says "Handed to Chitra T.". The 8-day medium cap check is made by the manager (reached), because the owner now gets M-2's 42501 first.
- **01_engine_shape** (27): the alerts_select text, the trigger list (`alerts_25_handover`), the task_overdue default ladder.
- **New `alerts/08_round3.test.sql` (63 assertions in round 3, 65 after 3b; D-3 is #54 to #65).**
- **schema/00_spec_columns** regenerated by spec.py (2477 → 2480).

### Outside my write paths

- `spec/spec.py` (the two columns; `acknowledged_by` tag `@emp` → `@sys` for D-3) and what `python spec/spec.py` regenerates: `spec/schema.json`, `spec/schema.sql`, `docs/05-data-model.generated.md`, `docs/06-role-data-sheets-and-kpis.generated.md`, `supabase/tests/schema/00_spec_columns.test.sql`.
- `docs/03-remarks-alerts-notifications.md` §5 (the coordinator allowed it): the "I'm on it" clock and the snooze cap per episode.
- `public.can_see_thread_record` (P1-T09) again: the 'alert' branch and the five alert record types (decision 2 above).
- `web/src/types/database.ts`: regenerated (two alerts columns).

### Gate output (kdb-be13, rebuilt from the worktree, then the files run)

Files run: every file in `supabase/tests/alerts/` (01_engine_shape, 02_task_rules, 03_audit_ignore, 04_update_rules, 05_other_rules, 06_lifecycle, 07_rule_values, 08_round3, 90_no_hidden_text, qa_p1t13_probes), threads/01_shape, 02_visibility, 04_notify, rls/01_grants, 02_policy_shape, 03_policy_shape_t04, 24_security_r2, schema/00_spec_columns. Final run (after the D-3 change, on a fresh kdb build), verbatim:

```
kdb kdb-be13 ready: 34 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t13
ok alerts/01_engine_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok alerts/02_task_rules.test.sql plan=35 ok=35 not_ok=0 errors=0
ok alerts/03_audit_ignore.test.sql plan=13 ok=13 not_ok=0 errors=0
ok alerts/04_update_rules.test.sql plan=31 ok=31 not_ok=0 errors=0
ok alerts/05_other_rules.test.sql plan=47 ok=47 not_ok=0 errors=0
ok alerts/06_lifecycle.test.sql plan=52 ok=52 not_ok=0 errors=0
ok alerts/07_rule_values.test.sql plan=44 ok=44 not_ok=0 errors=0
ok alerts/08_round3.test.sql plan=63 ok=63 not_ok=0 errors=0
ok alerts/90_no_hidden_text.test.sql plan=9 ok=9 not_ok=0 errors=0
ok alerts/qa_p1t13_probes.test.sql plan=199 ok=199 not_ok=0 errors=0
ok threads/01_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok threads/02_visibility.test.sql plan=26 ok=26 not_ok=0 errors=0
ok threads/04_notify.test.sql plan=32 ok=32 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=30 ok=30 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok rls/24_security_r2.test.sql plan=115 ok=115 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2480 ok=2480 not_ok=0 errors=0
kdb summary: files=18 tests=3288 failed_files=0
```

An earlier run on the same build found 4 failures, all fixed before the final run above: 01 #20 (the alerts_select pin) and #24 (the trigger list) were pins to update; 06 #22 (the owner's 8-day snooze now gets M-2's 42501 first, so the cap is shown by the manager); 08 #29 (`person_has_access` is true for a person with no login, so the hand-over check also requires `auth_user_id is not null`).

### L-4 measurement (kdb-be13)

The probe: 3,000 resolved blocker_unowned alerts owned by TL 09 (social media), which employee 06 cannot see; `select count(*) from public.alerts` as 06 (and as OH 04). Wall times on kdb are noisy (the same query varies by up to 70% between runs), so I also ran an A/B on one database and a call count.

Before (head 8809a70, round 2 policy):
```
 level 2, employee 06: 0 rows in 53846 ms
 level 2, employee 06: 0 rows in 49113 ms
 level 2, employee 06: 0 rows in 39723 ms
 level 2, OH 04 (reached): 3000 rows in 52307 ms
 level 0, employee 06: 0 rows in 24506 ms
 level 0, employee 06: 0 rows in 28783 ms
 level 0, employee 06: 0 rows in 27836 ms
 (level 0, OH 04: not printed, the psql call hit its 300 s timeout)
```
After (round 3 build, same probe):
```
 level 2, employee 06: 0 rows in 54646 ms
 level 2, employee 06: 0 rows in 42641 ms
 level 2, employee 06: 0 rows in 72213 ms
 level 2, OH 04 (reached): 3000 rows in 91380 ms
 level 0, employee 06: 0 rows in 49772 ms
 level 0, employee 06: 0 rows in 42314 ms
 level 0, employee 06: 0 rows in 45441 ms
 level 0, OH 04: 0 rows in 43539 ms
```
A/B, one database and one load, the two policies swapped in turn (`alter policy` inside the probe's transaction):
```
 level 0 OLD (round 2): 0 rows in 24777 ms
 level 0 NEW (round 3): 0 rows in 24301 ms
 level 0 OLD (round 2): 0 rows in 35056 ms
 level 0 NEW (round 3): 0 rows in 28234 ms
 level 2 OLD (round 2): 0 rows in 64604 ms
 level 2 NEW (round 3): 0 rows in 71061 ms
```
Call count, 300 invisible level-0 alerts (`pg_stat_xact_user_functions`, track_functions = all):
```
 round 3 policy, level 0: 0 rows seen, can_see_alert_reached called 0 times
 round 2 policy, level 0: 0 rows seen, can_see_alert_reached called 300 times
```
Reading: the short circuit works (no reached-branch call for a level-0 row), but on kdb the wall time is dominated by the other two branches (`can_see_alert_for`, `can_see_record`, P1-T04's), about 8 ms a row either way; the L-4 change does not move it measurably. Making the hidden-alerts case fast is P1-T04's helpers, not this policy.

### Types, typecheck, spec

- `web/src/types/database.ts` regenerated under the shared lock (held 15:41:24 to 15:43:54Z: `supabase db reset` from this worktree, exit 0, then `supabase gen types typescript --local`, exit 0, released). The diff is only `alerts.rule_owner_id` and `alerts.snooze_seconds` (Row, Insert, Update, the new foreign key, and the row type `alert_act` returns).
- Web typecheck in a scratch copy (`git archive HEAD web` + `pnpm install --offline --frozen-lockfile`, the new database.ts copied in): `next typegen && tsc --noEmit`, exit 0.
- `python spec/spec.py`: "ok: 113 tables, 1563 columns, 73 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2480 schema tests"; the md5 of `git diff` was the same before and after the run (no diff left).
- kdb-be13 taken down (`removed kdb-be13`).

### git status --short

```
 M docs/03-remarks-alerts-notifications.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M orchestration/reports/P1-T13-build.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/migrations/20261223140000_08_alerts_engine.sql
 M supabase/migrations/20261223140100_09_alert_rules_work.sql
 M supabase/migrations/20261223140200_10_alerts_round2.sql
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/05_other_rules.test.sql
 M supabase/tests/alerts/06_lifecycle.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/src/types/database.ts
?? supabase/tests/alerts/08_round3.test.sql
```

### Round 3b

Coordinator decision 1 on L-1: people the ladder reached are told, generically, even when the alert's record is restricted. Decisions 2 and 3 accepted as they were.

**What changed** (migration 10, edited in place, version kept):
- `public.can_see_thread_record` (P1-T09) answers a new pseudo type `'alert_row'`: may the person see the alert row itself, by alerts_select's three branches (owner's line and top, the record's readers, the people the escalation reached). It is not a remark type: no remark can carry it (`threads.record_types()` is checked when a remark is written). The `'alert'` remark branch is unchanged, so reached people still cannot read the remarks on a restricted alert.
- `threads.notify` (P1-T09) is redefined with P1-T09's text and one change: an alert notification (`p_alert_id` given, no thread) is checked against `'alert_row'` instead of the remark check. Thread and remark notifications (`p_thread_id`, or a record) keep the remark check. The claim switching is still only in `threads.person_sees`, which is not touched. threads/01_shape's function count and person_sees caller pins still pass.
- `alerts.tell` (08) is redefined in 10, because it needs `alerts.record_is_restricted`. An `alert_escalated` notification on a restricted record carries the alert's own (generic) title and detail, no record (`record_type`/`record_id` null), and the link `/inbox` with `alert=<id>`. Every other alert notification is as before.
- The escalation event no longer has the "sees the alert but is not notified" reason. What remains: "has no login yet" and "cannot see this alert".
- docs/03 §6 Fan-out, step 2: an alert notification goes to whoever can see the alert; on a restricted record the reached people get the generic text and `/inbox?alert=<id>`.

**Tests changed back or added:**
- QA probe line 443: back to its original "Level 2, owner Kavya T., for: Dev T.; told 1 of 1" ("the Operations Head told").
- 05_other_rules capacity_overload: back to "told 1 of 1", and the told list back to `04 alert_escalated escalated high, 09 alert_raised owner low`.
- 08_round3 (63 → 65):
  - #43 is now "told 1 of 1".
  - New #44: the OH's notification is `/inbox alert=<id>`, with no record, and the alert's own title and detail.
  - New #48: `threads.notify` for a remark on that alert (record 'alert', the remark check) still tells the OH nobody (0).
  - Because of the two new assertions, the 08 numbers in the Round 3 table from #44 on are one higher, and from #47 on two higher. For example, L-4 is now #50, I-5 #51 and #52, QA note 4 #53, and D-3 #54 to #65.

**Gates** (fresh kdb-be13 build, 34 migrations, then the same 18 files as above), verbatim:
```
ok alerts/01_engine_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok alerts/02_task_rules.test.sql plan=35 ok=35 not_ok=0 errors=0
ok alerts/03_audit_ignore.test.sql plan=13 ok=13 not_ok=0 errors=0
ok alerts/04_update_rules.test.sql plan=31 ok=31 not_ok=0 errors=0
ok alerts/05_other_rules.test.sql plan=47 ok=47 not_ok=0 errors=0
ok alerts/06_lifecycle.test.sql plan=52 ok=52 not_ok=0 errors=0
ok alerts/07_rule_values.test.sql plan=44 ok=44 not_ok=0 errors=0
ok alerts/08_round3.test.sql plan=65 ok=65 not_ok=0 errors=0
ok alerts/90_no_hidden_text.test.sql plan=9 ok=9 not_ok=0 errors=0
ok alerts/qa_p1t13_probes.test.sql plan=199 ok=199 not_ok=0 errors=0
ok threads/01_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok threads/02_visibility.test.sql plan=26 ok=26 not_ok=0 errors=0
ok threads/04_notify.test.sql plan=32 ok=32 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=30 ok=30 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok rls/24_security_r2.test.sql plan=115 ok=115 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2480 ok=2480 not_ok=0 errors=0
kdb summary: files=18 tests=3290 failed_files=0
```

The first attempt at this run is not counted. Two builds of kdb-be13 raced, because a stray background start of mine overlapped the real one, and every file failed before any test ran (`MIGRATION FAIL 00_core_schema: duplicate key ... pg_extension_name_index`). I took kdb down and rebuilt it ("ready: 34 migrations") before the run above.

- `python spec/spec.py`: the same "ok: ..." line as before, and the md5 of `git diff` is unchanged by the run (no diff).
- Types: no table or function signature changed in 3b, so `database.ts` was not regenerated, and the round 3 types and typecheck still stand.
- kdb-be13 is down.

`git status --short`:
```
 M docs/03-remarks-alerts-notifications.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M orchestration/reports/P1-T13-build.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/migrations/20261223140000_08_alerts_engine.sql
 M supabase/migrations/20261223140100_09_alert_rules_work.sql
 M supabase/migrations/20261223140200_10_alerts_round2.sql
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/05_other_rules.test.sql
 M supabase/tests/alerts/06_lifecycle.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/src/types/database.ts
?? supabase/tests/alerts/08_round3.test.sql
```

### Round 3c

CI on fbf177a failed in `rls/22_collab` test 32, "R2: handing AL1 to someone outside one's line: only top": have founder 22023, bh 22023; want 1 and 1. My round 3 gates did not include rls/22, so I missed it.

**Why:** the test hands AL1 (task_overdue on task 1, KG-1001, a social media task, owner the Employee) to Talent (person 12). Talent has a login in that test (`auth_user_id = id`) and has access, but cannot read task 1. So `threads.person_sees(Talent, 'task', task 1)` is false, and L-2's hand-over check refuses it with 22023, as decided. The trigger is right, so the test changes. No migration changed in 3c.

**Test change** (`supabase/tests/rls/22_collab.test.sql`, plan 52 → 53; outside my own paths, as the coordinator asked):
- Test 32 now hands AL1 to the Account Manager (08). The AM is outside the owner's line (the AM reports to the Head of Sales) but reads task 1 and has a login, so the hand-over check passes. The expected result is unchanged: `1 1 42501 0 0 0 0 0 42501 42501 0 0 0 0` (only the top may hand outside the line).
- New test 33 hands AL1 to Talent again: `22023 22023 42501 0 0 0 0 0 42501 42501 0 0 0 0`. Nobody can do it. The top gets the hand-over check's 22023. The owner's line (DMH, TL, Employee) is refused first by the policy with 42501, because Talent is outside their reach and the check says nothing about a person the caller cannot reach (the round 3 L-2 design). Everyone else cannot act on AL1, so 0 rows. "22023 for everyone" holds only for those who could otherwise hand the alert over at all, that is, the top.

**Gate:** a fresh kdb-be13 build ("kdb kdb-be13 ready: 34 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t13"), then `kdb.sh all be13 <worktree>` (every test file, the same set CI runs). Every line that is not `ok`, then the summary:
```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
# Failed test 10: "sign-out: the session's refresh tokens went with it"
#         have: 1
#         want: 0
# Looks like you failed 1 test of 41
kdb summary: files=58 tests=5148 failed_files=1
```

rls/22_collab in that run: `ok rls/22_collab.test.sql plan=53 ok=53 not_ok=0 errors=0`.

The one failure, `auth/session_check` #10 (the refresh tokens after sign-out), is the known kdb stand-in gap that kdb.sh itself lists ("stand-in gaps: auth/session_check #10"). It does not touch this task. Every other file passed: all 23 rls files (rls/90_perf included), alerts/*, threads/*, schema/00_spec_columns and the rest.

kdb-be13 is down. Nothing committed.

`git status --short`:
```
 M orchestration/reports/P1-T13-build.md
 M orchestration/reports/P1-T13-qa.md
 M supabase/tests/rls/22_collab.test.sql
```

### Round 3c/3d

Round 3c (the 22_collab fix) is above, unchanged. Round 3d adds the security reviewer's D2 and one Low, in the same uncommitted change. The branch is not merged, so migration 10 (20261223140200) was edited in place again and keeps its version.

**D2 (a): the 24 hours of "I'm on it" are per episode.** I picked **keep the first `acknowledged_at` of the episode**, not counting the ack-hold time like snooze_seconds. One timestamp already answers the question, the engine's check (`coalesce(acknowledged_at, first_seen_at) <= p_now - 24 h`) stays as it is, and no column is added.
- **Guard:** on "I'm on it", `acknowledged_at := coalesce(old.acknowledged_at, now())` and `acknowledged_by := caller`. So `acknowledged_by` is the latest person who said it, and `acknowledged_at` is when the window opened. A hand-typed value is still refused (D-3).
- **Episode boundaries:** nothing clears `acknowledged_at` within an episode (wake, the engine's reopen and snooze all leave it). A new episode is a new alert row, so it starts with null.
- **Consequence:** once the first window has run out, a later "I'm on it" in the same episode, by anyone, holds the ladder for nothing.
- **Docs and spec:** docs/03 §5 (the state line and the bullet) now say so. The spec comment for `acknowledged_at` is now "First I'm on it of the episode (the 24 hours run from it)", and spec.py was re-run.
- **One leftover:** the database's column comment, from P1-T02's 00_core_schema, still reads "When". I did not add a `comment on column`; the schema tests do not check comments.

**D2 (b): once escalated, "I'm on it" follows M-2.** The guard now works out one `v_may_decide` value. It is true at level 0. At level 1 or more it is true only for the top or someone the ladder reached, and never for the current owner or anyone with a `handed_over` event. Both snooze and the move to acknowledged use it. The new refusal is 42501 "This alert was escalated, so the person it was escalated to (or above) says who is on it". The snooze message is unchanged. Note edits on an alert that is already acknowledged are not a state change, so this check does not apply to them.

**Low: the severity rises during a snooze.** In `alerts.run`, when a snoozed alert goes from low or medium to high or critical and has been granted more than 24 hours in the episode:
- `snoozed_until` moves back by the excess and `snooze_seconds` becomes 86400.
- A `snoozed` event with no actor records it: "Now high: the snooze is cut to the 24 hours in all that high alerts allow".
- If nothing is left, step 5 of the same run reopens the alert ("Snooze ended and it is still true.").

**The reviewer's probe** `scratchpad/t13r2/ack_bypass.sql`, rolled back, before and after. Before is a kdb build of HEAD fbf177a (`git archive HEAD supabase`, `kdb-be13h`, 34 migrations); after is the worktree:
```
BEFORE (fbf177a)                                   AFTER (round 3d)
 ack1 ok                                            ack1 ok
 ack2 ok                                            ack2 ok
 wake2 ok                                           wake2 ok
 reack2 ok                                          reack2 ok
 level3before 1                                     level3before 1
 ack3 ok                                            ack3 42501: This alert was escalated, so the person it was escalated to (or above) says who is on it
 snooze3 42501: ... decides on a snooze             snooze3 42501: ... decides on a snooze
 after 1 open L3                                    after 1 open L3
 after 2 acknowledged L0                            after 2 open L3
 after 3 acknowledged L1                            after 3 open L3
 wake2b ok                                          wake2b 22023: This alert is already open
 reack2b ok                                         reack2b 42501: This alert was escalated, so the person it was escalated to (or above) says who is on it
 wake3b ok                                          wake3b 22023: This alert is already open
 reack3b ok                                         reack3b 42501: This alert was escalated, so the person it was escalated to (or above) says who is on it
 after2 1 open L3                                   after2 1 open L3
 after2 2 acknowledged L0                           after2 2 open L3
 after2 3 acknowledged L1                           after2 3 open L3
 events 2 raised,acknowledged(10),reopened(10),     events 2 raised,acknowledged(10),reopened(10),acknowledged(10),reopened,escalated
   acknowledged(10),acknowledged(10),reopened(10)
 events 3 raised,escalated,reopened(10),            events 3 raised,escalated,escalated
   acknowledged(10),acknowledged(10)
```
Before the fix, alerts 2 and 3 were held at L0 and L1 for good. After it, all three escalate to L3, like the control.

**Tests:**
- **08_round3** (65 → 82):
  - Round 3 #24 ("a new I'm on it restarts the clock") now expects `open`: a later ack does not restart the clock (D2 (a)).
  - New D2 (b) checks on the M-1/M-2 alerts:
    - The owner, the hander and the owner of an alert nobody handed over are refused.
    - The reached unit head 03 and the Founder are allowed.
  - New D2 (a), the reviewer's scenario on KG-9409:
    - The owner acks, and the ack is set back 23 h.
    - Wake, ack, wake, ack: `ok ok ok ok`.
    - `acknowledged_at` is still the first one, and the alert is still acknowledged.
    - Still on hold 1 s before 24 h, open at 24 h.
    - Another ack is allowed but holds nothing (open one second later).
  - New Low checks on KG-9407 and KG-9408:
    - A 2-day snooze cut to `high snoozed 86400` ending now() + 1 day, with the history note.
    - The other alert, still medium, keeps its 5 days.
    - Three days on, that one is cut with nothing left: `high open 86400`.
- **03_audit_ignore** #10: the alert is at level 1 when acknowledged, so the Team Lead (reached) acknowledges it, not the owner. The audit counts it checks are unchanged. This is a decided-behaviour change (D2 (b)).
- **22_collab** (3c): unchanged since 3c.

**Gate:** a fresh kdb-be13 build, then `kdb.sh all be13 <worktree>`. Every line that is not `ok`, then the summary:
```
kdb kdb-be13 ready: 34 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t13
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
# Failed test 10: "sign-out: the session's refresh tokens went with it"
#         have: 1
#         want: 0
# Looks like you failed 1 test of 41
kdb summary: files=58 tests=5165 failed_files=1
```
The only failure is the known kdb stand-in gap, `auth/session_check` #10. Every other file passed, including alerts/03_audit_ignore (13), alerts/08_round3 (82) and rls/22_collab (53).

An earlier `all` run in 3d found one more file to update: alerts/03_audit_ignore #10, where the owner acknowledged an alert at level 1 (decided behaviour, changed as described above). After that fix I rebuilt kdb, and the run above is from the fresh build.

- `python spec/spec.py` leaves no diff: the md5 of `git diff` was the same before and after the run.
- There are no web or type changes in 3c/3d (no table or function signature changed), so the round 3 `database.ts` and typecheck stand.
- No mutants were run in 3d (the speed rules allow at most 4; the new rules are covered by the tests above).
- kdb-be13 and kdb-be13h are both down. Nothing committed.

`git status --short`:
```
 M docs/03-remarks-alerts-notifications.md
 M docs/05-data-model.generated.md
 M orchestration/reports/P1-T13-build.md
 M orchestration/reports/P1-T13-qa.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/migrations/20261223140200_10_alerts_round2.sql
 M supabase/tests/alerts/03_audit_ignore.test.sql
 M supabase/tests/alerts/08_round3.test.sql
 M supabase/tests/rls/22_collab.test.sql
```

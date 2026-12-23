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

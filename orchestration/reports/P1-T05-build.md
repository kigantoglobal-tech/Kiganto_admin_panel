# P1-T05 build report, round 1

Builder: db-engineer. Date: 2026-12-22. Worktree `admin_panel-p1`, branch `p1-foundation` (HEAD `11506ae` when finished). Nothing committed.

Built after P1-T02, as the architect ordered. The scope follows the architect's decision (LOG.md 2026-12-22, P1-T05 DECISION; BUILD_PLAN row updated in `1f46697`).

## Changed files

| File | Change |
|---|---|
| `supabase/migrations/20261222133534_05_audit.sql` | New, from `supabase migration new 05_audit` |
| `supabase/tests/triggers/audit.test.sql` | New: 68 assertions |

`web/src/types/database.ts` was regenerated after this migration and came out byte-identical (`cmp`). The `audit` schema is not exposed through the Data API, so P1-T05 adds nothing to the types. The +9 lines in that file belong to P1-T02.

## What was done (short)

**One generic audit trigger, attached by function.**
- Every audited table gets two triggers:
  - `audit_row_change`: `AFTER INSERT OR UPDATE OR DELETE FOR EACH ROW EXECUTE FUNCTION audit.log_row_change(<key>, <masked columns>)`;
  - `audit_truncate`: `AFTER TRUNCATE FOR EACH STATEMENT EXECUTE FUNCTION audit.log_truncate()`, because TRUNCATE fires no row trigger.
- `audit.attach(table)` and `audit.attach_all()` create them with `create or replace trigger`, so no `drop` is needed.
- The functions live in a new schema `audit`. It is not exposed through the Data API, and execute is revoked from `public`. Trigger functions need no EXECUTE grant to fire; the probe below shows this for an `authenticated` writer.

**What each audit row holds.**
- `action`: insert, update, delete or truncate. `table_name`.
- `record_id`: the table's single-column uuid primary key. That is `id`, or `person_id` on `people_private` and `person_settings`. Tables with a composite or text key (for example `settings`) get null; their key is inside `before` and `after`.
- `before` and `after`: the full row as jsonb.
- `actor_id` and `actor_role`: the person whose `auth_user_id = auth.uid()`, with their role at the time. For active people this equals `current_person_id()`. An exited person's write is still attributed to them. Migrations, seeds, jobs and `service_role` have no `auth.uid()`, so their rows carry a null actor.
- `ip`: the first `x-forwarded-for` value of the API request, best effort. A value that is not an address gives null instead of an error.

**Masking.**
- Masked columns: the spec's `pii` columns plus the architect's secret-like list (`push_subscriptions.p256dh` and `auth`, `integration_connections.secret_ref`).
- A masked value shows as `"[masked]"`. After an update that changed it, `after` shows `"[masked, changed]"`. A null stays null.
- A test checks that no pii value appears anywhere in the audit rows.

**Skipped writes.** An update that changes nothing writes no row.

**Where the masked list comes from, and how it stays in sync.**
- `spec.py` writes "[restricted personal data]" into the comment of every pii column, and the migrations copy those comments. `audit.pii_columns(table)` reads the marker.
- `audit.secret_columns()` is the explicit secret-like list.
- `audit.trigger_args(table)` combines the key and both lists, and `audit.attach` writes them as trigger arguments. The list is visible in the trigger definition and costs no catalog lookup per row.
- **When the spec changes:** the new migration copies the generated table and comment lines and ends with `select audit.attach_all();`.
- **The test fails if:**
  - any non-excluded table lacks the triggers;
  - any trigger's arguments differ from the current comments and secret list;
  - the marked pii columns differ from the spec's 15 (the list is pinned in the test);
  - the exclusion list or secret list changes.

**Tables not audited.** The one list is `audit.excluded_tables()` in the migration; the test pins it exactly and checks that each table exists. The rule: every column is filled by `sys` or `integ.*` in `spec/spec.py`, there is no CSV import template, and the data can be re-derived. 103 of the 113 tables are audited.

| Excluded table | Reason |
|---|---|
| `audit_log` | The log itself; auditing it would recurse |
| `ad_metrics_daily` | Meta and Google Ads sync only (hourly, 7-day backfill); can be re-pulled |
| `ad_spend_intraday` | Hourly spend snapshots for cap alerts, sync only, 90-day retention |
| `social_metrics_daily` | Meta, YouTube and LinkedIn sync only (daily 02:00) |
| `seo_metrics_daily` | Search Console and GA4 sync only (daily 02:00) |
| `kpi_measurements` | Written only by `kpi.compute_all()` (nightly cron); recomputed from audited source rows |
| `work_sheet_rows` | Written only by the `sync-sheets` job; the daily updates it fills are audited |
| `sync_runs` | One row per sync job run, machine-written |
| `notifications` | Written by `notify()`; the events behind them are audited. The person only sets their own inbox state (`done_at`, `snoozed_until`) |
| `alert_events` | Alert-engine history, every column `sys`. The person-made changes it mirrors (acknowledge, snooze, notes) are audited on `alerts` |

Kept audited, although partly machine-written, because people change them:
- `alerts` (acknowledge, snooze, notes);
- `ad_campaigns` (`planned_launch_on`, `priority`);
- `ad_creatives` (`studio_item_id`);
- `competitor_snapshots`;
- `push_subscriptions` (a person's action; its keys are masked);
- `monthly_deliverables`, `client_reports`, `person_setup_steps`, `thread_participants`, `task_events`, `opportunity_stage_history`;
- every table people can load through CSV imports.

**`audit_log` is append-only for everyone.**
- `revoke all` from `public`, `anon`, `authenticated` and `service_role`. Then `select` is granted to `authenticated` (rows only through the P1-T04 policy) and to `service_role`, and `insert` only to `service_role`, so edge functions can log sign-in and export events.
- `authenticated` cannot insert directly, so nobody can forge a row under another person's name. Rows come from the security definer trigger.
- `audit_log_append_only`, a statement-level `BEFORE UPDATE OR DELETE OR TRUNCATE` trigger, raises `42501 audit_log is append-only: <op> is not allowed` for every role, including the table owner `postgres`, even when no row matches.
- All privileges on the identity sequence are revoked from the API roles. A `setval` would otherwise make every audited write fail on a duplicate id.
- No audit_log policies were written; that is P1-T04.

## Commands run and real output (lint, typecheck, unit, supabase test db, spec check, e2e)

Shell: Git Bash with the PATH from the brief.

```
$ supabase migration new 05_audit
{"path":"C:\\Users\\ADMIN\\Downloads\\admin_panel-p1\\supabase\\migrations\\20261222133534_05_audit.sql","message":"Migration created"}
```

```
$ supabase db reset
Target: local stack (127.0.0.1:54322)
Resetting local database...
Recreating database...
Initialising schema...
Seeding globals from roles.sql...
Applying migration 20261222125112_00_core_schema.sql...
Applying migration 20261222133231_01_helpers.sql...
Applying migration 20261222133534_05_audit.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Restarting containers...
Finished supabase db reset on branch p1-foundation.
{"version":"","message":"Reset local database.","target":{"kind":"local","host":"127.0.0.1","port":54322}}
```

```
$ supabase test db
Target: local stack (127.0.0.1:54322)
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/helpers/01_identity.test.sql ...... ok
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/helpers/02_working_time.test.sql .. ok
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/rls/00_rls_guard.test.sql ......... ok
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/schema/00_spec_columns.test.sql ... ok
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/seed/seed_shape.test.sql .......... ok
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/triggers/audit.test.sql ........... ok
All tests successful.
Files=6, Tests=2638,  3 wallclock secs ( 0.33 usr  0.08 sys +  0.18 cusr  0.25 csys =  0.84 CPU)
Result: PASS
```

2638 = 2460 schema + 45 identity + 39 working time + 2 RLS guard + 24 seed shape + 68 audit.

The audit file, run through `psql` in the db container to show each assertion's name. It is wrapped in a transaction that creates pgTAP and is rolled back by the file's own `rollback`.

```
1..68
ok 1 - the exclusion list is exactly audit_log plus the sync- and cron-only tables
ok 2 - every excluded table exists (a rename would silently audit or skip it)
ok 3 - every public table not excluded has the audit trigger
ok 4 - no excluded table has an audit trigger
ok 5 - 103 of the 113 tables are audited
ok 6 - every audit trigger is AFTER INSERT OR UPDATE OR DELETE FOR EACH ROW
ok 7 - every audited table also logs TRUNCATE (AFTER TRUNCATE FOR EACH STATEMENT)
ok 8 - trigger arguments match the current key, pii comments and secret list of every table (run audit.attach_all() after a spec change)
ok 9 - the secret-like column list is exactly push_subscriptions.p256dh, auth and integration_connections.secret_ref
ok 10 - every secret-like column exists
ok 11 - the pii columns marked in the database are the spec's 15
ok 12 - insert: action
ok 13 - insert: table_name
ok 14 - insert: record_id
ok 15 - insert: no before
ok 16 - insert: after has the row
ok 17 - insert: pii email masked
ok 18 - insert: pii phone masked
ok 19 - insert: actor_id is the signed-in person
ok 20 - insert: actor_role
ok 21 - insert: ip from x-forwarded-for
ok 22 - update: action
ok 23 - update: before has the old value
ok 24 - update: after has the new value
ok 25 - update: unchanged pii masked in before
ok 26 - update: unchanged pii masked in after
ok 27 - update: changed pii masked in before
ok 28 - update: changed pii shows only that it changed
ok 29 - no pii value appears anywhere in the audit rows
ok 30 - update: pii set to null shows as null
ok 31 - delete: action
ok 32 - delete: before has the row
ok 33 - delete: no after
ok 34 - delete: pii masked in before
ok 35 - people_private: record_id is person_id
ok 36 - people_private: personal_email masked
ok 37 - people_private: date_of_birth masked
ok 38 - people_private: other columns kept
ok 39 - push_subscriptions: p256dh masked
ok 40 - push_subscriptions: auth masked
ok 41 - push_subscriptions: other columns kept
ok 42 - integration_connections: secret_ref masked
ok 43 - integration_connections: account_ref kept
ok 44 - settings: audited
ok 45 - settings: text key, record_id null
ok 46 - settings: before value
ok 47 - saved_views is empty, so the truncate below removes nothing
ok 48 - a truncate of an audited table writes one audit row
ok 49 - a write to an excluded table (sync_runs) writes no audit row
ok 50 - an update that changes nothing writes no audit row
ok 51 - signed out (migration, job): actor_id null
ok 52 - an unreadable x-forwarded-for gives ip null, not an error
ok 53 - an exited person's write is still attributed to them
ok 54 - authenticated: no insert, update, delete or truncate on audit_log
ok 55 - service_role: no update, delete or truncate on audit_log
ok 56 - anon: nothing on audit_log
ok 57 - postgres (table owner): update refused by the trigger
ok 58 - postgres (table owner): delete refused by the trigger
ok 59 - postgres (table owner): truncate refused by the trigger
ok 60 - postgres: refused even when no row matches (statement trigger)
ok 61 - service_role: update refused
ok 62 - service_role: delete refused
ok 63 - service_role: insert allowed (edge functions log events)
ok 64 - authenticated: update refused
ok 65 - authenticated: delete refused
ok 66 - authenticated: direct insert refused
ok 67 - anon: delete refused
ok 68 - audit rows are still there
```

Probe: a write by a signed-in `authenticated` user is audited. This is the path that matters once P1-T03 and P1-T04 add policies. It ran in a rolled-back transaction with a throwaway insert policy on `holidays`. The HR person was signed in through `request.jwt.claims`.

```
authenticated has execute on audit.log_row_change|f
authenticated has usage on schema audit|f
INSERT 0 1
audit row|insert|holidays|hr|Probe holiday
ROLLBACK
audit rows after reset (seed)|544|544
seed rows by table (top 5)|sheet_template_columns|192
seed rows by table (top 5)|kpi_definitions|117
seed rows by table (top 5)|alert_rules|45
seed rows by table (top 5)|tasks|40
seed rows by table (top 5)|services|23
```

Loading the seed writes 544 audit rows, all with a null actor (no signed-in user).

```
$ supabase gen types typescript > web/src/types/database.ts
gen exit 0
$ cmp web/src/types/database.ts <copy taken after P1-T02>
database.ts unchanged by P1-T05
$ python spec/spec.py && git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
spec check exit 0
$ psql: select rolsuper from pg_roles where rolname = 'postgres'
postgres rolsuper|f
```

**Not run:** `pnpm -C web lint`, `typecheck`, `test` and e2e. This task changes no web file; the types are unchanged, as shown above.

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| An update writes before and after | ok 22 to 28, 30 (and insert ok 12 to 21, delete ok 31 to 34) |
| `pii` columns masked | ok 17, 18, 25 to 30, 34, 36, 37; ok 11 pins the spec's 15 pii columns; ok 8 checks every table's masked list |
| Secret-like columns masked (`push_subscriptions.p256dh` and `auth`, `integration_connections.secret_ref`) | ok 9, 10, 39, 40, 42 |
| Update or delete on `audit_log` fails for everyone | ok 57 to 62, 64, 65, 67 (postgres, service_role, authenticated even as the Founder, anon); privileges ok 54 to 56; truncate ok 59 |
| Tables written only by sync jobs or cron are not audited, listed in one place and pinned by a test | `audit.excluded_tables()`; ok 1 to 5 and ok 49 |
| Audit trigger on every other table | ok 3, 5, 6, 7 |

## Limits (what is not enforceable inside the database)

- **The table owner or a superuser can turn the protection off.**
  - The owner (`postgres`; not a superuser locally: `rolsuper = f`) can `alter table ... disable trigger` or drop the trigger, on `audit_log` and on any audited table.
  - A superuser (`supabase_admin`) can also skip triggers with `session_replication_role = replica`.
  - These are kept out by G-17 and by migrations going through review and CI only.
- **`service_role` holders can insert audit rows with any `actor_id`.** Edge functions hold that key and are trusted (G-05). They cannot update or delete rows.
- **`ip` is the left-most `x-forwarded-for` value**, which a client can set. It is informational, not proof. For writes made by Next.js server code acting as the user, it is the server's address unless the app forwards the client's.
- **`audit_log` has no column for the raw `auth.uid()` or the database role.** A signed-in user with no `people` row (the P1-T06 hook should prevent this), and writes by `service_role`, jobs or migrations, all show `actor_id` null. Adding columns would be a spec change.

## TODO(Q-xx) defaults used

None in this task.
- Retention of `audit_log` (7 years, docs/07 §8, Q-30) is housekeeping's job. Nothing here deletes, and nothing can.

## Anything outside the write paths that is needed

- **P1-T04 (platform policies) for `audit_log`:**
  - a select policy: Founder all rows; Portal Admin rows of platform tables only (architect decision);
  - insert and update policies for G-02 that never pass (`with check (false)`, `using (false)`). `authenticated` already has no insert or update grant;
  - no delete policy.
- **Future migrations that add a table or a pii column:** copy the generated comment lines and end with `select audit.attach_all();`.
  - For a new table written only by sync or cron, `create or replace function audit.excluded_tables()` in that migration, and update the list in `audit.test.sql`.
  - To mask a new secret-like column, do the same with `audit.secret_columns()`.
- **Architect suggestion:** let `spec.py` emit, into `00_spec_columns.test.sql`, a `col_description(...) like '%[restricted personal data]%'` check per pii column. The chain spec → comment → trigger arguments would then be checked without the hand-pinned list in `audit.test.sql` (ok 11).
- **Volume to watch, not changed here:**
  - the alert engine updating `alerts.last_seen_at` every 15 minutes writes one audit row per open alert per run;
  - hourly `ad_campaigns` syncs write a row whenever a synced value changes (no-op upserts write nothing).
  - If this grows, the architect can exclude columns or skip engine-only updates.
- **Migration order:** `05_audit` runs after `01_helpers` but does not depend on it. It uses `auth.uid()` and `people` directly.

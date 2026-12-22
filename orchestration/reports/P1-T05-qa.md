# P1-T05 QA report, round 1

Tester: qa-tester (independent). Date: 2026-12-22. Worktree `admin_panel-p1`, branch `p1-foundation`.
Task commit `3f0a326` ("Audit trigger on every table people change"), diffed against `2703657`.
Build report read, not trusted: every claim below was reproduced with my own commands.

## Summary

Every BUILD_PLAN acceptance criterion passes, and every probe in the brief passes:

- before and after images are written;
- all 15 spec pii columns (on 9 tables) and the 3 secret-like columns (on 2 tables) are masked, with no leak across 46 audit rows of fictional markers;
- no-op updates write nothing, and truncate is logged;
- the exclusions equal the LOG decision exactly, and the other 103 tables carry both triggers;
- update, delete, truncate, MERGE and upsert on `audit_log` fail for `postgres`, `service_role`, `authenticated` and `anon`;
- `authenticated` and `anon` cannot insert;
- the actor is right on the real `authenticated` path;
- 1,000-row updates take about 0.35 s.

The verdict is FAIL because of two Low defects, the same hardening class as P1-T02:

- **D-1 (Low):** the two security definer trigger functions use `search_path = public` without `pg_temp` last. I showed an ordinary `authenticated` UPDATE leading to a write as `postgres` through the audit trigger. It is not reachable through the Data API.
- **D-2 (Low):** `audit.excluded_tables()` and `audit.secret_columns()` have no fixed `search_path`, which matches the Supabase `function_search_path_mutable` lint condition.

**Incident caused by me (resolved):**

- At about 14:03 UTC my append-only matrix ran `setval` on `audit_log`'s sequence as `postgres` (owner, allowed). Sequence changes are not undone by a rollback, so the sequence stood at 2 while `max(id)` was 544. Until 14:04:34 UTC every audited write on the local stack would have failed with a duplicate key.
- I restored it at 14:04:34 with `setval(…, max(id))`, verified an audited insert, and then did a full `supabase db reset` at 14:07:11.
- My QA test file does nothing non-transactional.

## 0. Environment

- Same as the P1-T02 report: Git Bash with the scoop and Docker paths, Supabase CLI 3.7.0, Postgres 17.12. No `supabase status`, no `.env*`, nothing remote.
- **Host → Kong (127.0.0.1:54321) gives an empty reply** (curl exit 52), while Kong answers `HTTP/1.1 200 OK` inside its container. This is likely the WSL relay after the 13:41 VM restart; Kong was not restarted by my resets. Each reset prints `WARNING: PostgREST may not serve the reset schema yet … Transport error (HEAD http://127.0.0.1:54321/rest-admin/v1/ready)`. The database on 54322 works.
- `supabase_edge_runtime_kiganto-os` has been `Exited (255)` since the VM restart.

## 1. Only the task's write paths changed

```
$ git diff --name-status 2703657 3f0a326
M	BUILD_PLAN.md
M	LOG.md
A	orchestration/reports/P1-T05-build.md
A	supabase/migrations/20261222133534_05_audit.sql
A	supabase/tests/triggers/audit.test.sql
$ git diff --quiet 2703657 3f0a326 -- web/src/types/database.ts && echo "database.ts unchanged by P1-T05 commit"
database.ts unchanged by P1-T05 commit
```

- The builder's paths are `*_05_audit.sql` and `supabase/tests/triggers/audit.test.sql`, plus the build report. **PASS.**
- `BUILD_PLAN.md` (+1 criterion on P1-T13: "the engine's refresh of open alerts … writes no audit rows") and `LOG.md` (the architect's `P1-T05 DECISION` "Confirmed the builder's audit exclusions…" and the `P1 NOTE` on the VM restart) are architect and orchestrator edits bundled into this commit.
  - The builder's report claims only the two task files.
  - I record this as observation O-1, not a builder defect.
- The migration has no `drop`, `truncate` or `delete from` on business tables (G-17). It uses `create or replace trigger`.

## 2. `supabase db reset` and `supabase test db`

```
$ supabase db reset                     (14:07:11 UTC; also at 13:59:55 with the same result)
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
WARNING: PostgREST may not serve the reset schema yet: supabase_rest_kiganto-os HttpClientError: Transport error (HEAD http://127.0.0.1:54321/rest-admin/v1/ready)
Finished supabase db reset on branch p1-foundation.
reset exit=0
20261222125112,20261222133231,20261222133534

$ supabase test db
…/helpers/01_identity.test.sql ....... ok
…/helpers/02_working_time.test.sql ... ok
…/helpers/qa_p1t02_probes.test.sql ... ok
…/rls/00_rls_guard.test.sql .......... ok
…/schema/00_spec_columns.test.sql .... ok
…/seed/seed_shape.test.sql ........... ok
…/triggers/audit.test.sql ............ ok
…/triggers/qa_p1t05_probes.test.sql .. ok
All tests successful.
Files=8, Tests=2711,  4 wallclock secs
Result: PASS
test exit=0
```

**Totals:**

- 2711 = 2638 (the build's files, matching the build report's `Files=6, Tests=2638`) + 46 (my P1-T02 file) + 27 (my P1-T05 file).
- The 13:59:55 run, before my P1-T05 file existed, was `Files=7, Tests=2684`.

## 3. `web/src/types/database.ts` equals a fresh generation

```
$ supabase gen types typescript > types_t05.ts      (all three migrations applied)
gen exit=0
$ cmp types_t05.ts <(git show 3f0a326:web/src/types/database.ts)  → IDENTICAL to 3f0a326:web/src/types/database.ts
$ cmp web/src/types/database.ts types_t05.ts                       → IDENTICAL to working tree database.ts
```

**PASS.** The `audit` schema is not exposed (`api.schemas` is `["public", "graphql_public"]`), and `public.audit_log` already existed.

## 4. Spec regeneration check

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
spec.py exit=0
$ git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
git diff exit=0
$ git status --porcelain --untracked-files=all -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
untracked/modified under spec paths: 0
```

**PASS.**

## 5. Acceptance criteria

| Criterion (BUILD_PLAN P1-T05 and brief) | Result | Evidence |
|---|---|---|
| An update writes before and after | PASS | §6.4 step 1: `tasks` update by the AM via `authenticated` has the old title in `before` and the old title + " (QA)" in `after`; QA file ok 19–21; §6.2 updates on 11 tables |
| `pii` columns masked (vs `spec/schema.json` pii flags) | PASS | §6.1: the trigger args of all 103 tables equal what `schema.json` gives; §6.2: 0 leaks across 46 rows |
| Secret-like columns masked (`push_subscriptions.p256dh`, `auth`, `integration_connections.secret_ref`) | PASS | §6.1 args; §6.2 rows for push_subscriptions and integration_connections |
| No-op update writes no row | PASS | §6.5: `update tasks set title = title` (40 rows), people, settings re-parsed jsonb → 0 rows. No other user triggers exist in `public` that could change `updated_at` |
| Truncate is logged | PASS | §6.5: `truncate holidays, saved_views` writes one row per table with the actor; excluded `sync_runs` writes none; an `authenticated` truncate is logged with the actor |
| Exclusions match the LOG decision exactly; every other table has the trigger (pg_trigger) | PASS | §6.1: 10 tables without the trigger = the LOG list; 103 with both triggers, `tgenabled = 'O'`, types 29 and 32 |
| Update, delete, truncate on `audit_log` fail for `postgres`, `service_role`, `authenticated`, `anon` | PASS | §6.3: 44-case matrix, every destructive path refused with 42501 |
| `authenticated` cannot insert into `audit_log` directly | PASS | §6.3: `refused 42501: permission denied for table audit_log` (and anon too) |
| Actor right for a signed-in seeded person | PASS | §6.4: `authenticated` + claims of person 08 → `actor_id a0…08`, `actor_role account_manager`, `ip 198.51.100.9`; Founder claims → 01/founder; no user → null |
| Sync- and cron-only tables not audited, listed in one place, pinned by a test | PASS | `audit.excluded_tables()` (migration lines 53–56); builder test assertion 1 pins it; my QA file pins pg_trigger against the LOG list |
| Performance sanity: update 1,000 rows | PASS (info) | §6.6: about 355 ms with audit, about 40–63 ms without |

## 6. Probes (my own SQL, `docker exec supabase_db_kiganto-os psql -U postgres`, each in a rolled-back transaction)

### 6.1 Coverage and trigger arguments vs `spec/schema.json` and the LOG decision

I generated the expected `[uuid key, pii columns in spec order, secret-like columns sorted]` per table from `spec/schema.json` in Python, independently of the migration's comment-based lookup. Then I compared it with `pg_trigger.tgargs`.

```
 spec_tables | db_tables | spec_missing_in_db
         113 |       113 |                  0
 excluded | tables | row_trigger_on | truncate_trigger_on | no_audit_trigger | args_match_schema_json | args_differ
 f        |    103 |            103 |                 103 |                0 |                     96 |           7
 t        |     10 |              0 |                   0 |               10 |                      0 |           0
```

The 7 "differ" rows (kpi_definitions, role_profiles, thread_participants, message_reactions, notification_preferences, alert_rules, settings) are my parser's artifact. A table with no uuid key and no masked column has the single argument `''`, which my `rtrim(…,'\000')` turns into `{}` while I expected `{""}`. They are the same. My QA pgTAP file then compares the full argument list of every table with more than one argument and passes.

```
 tables_without_audit_trigger: {ad_metrics_daily,ad_spend_intraday,alert_events,audit_log,kpi_measurements,notifications,seo_metrics_daily,social_metrics_daily,sync_runs,work_sheet_rows}
 log_decision_list:            {ad_metrics_daily,ad_spend_intraday,alert_events,audit_log,kpi_measurements,notifications,seo_metrics_daily,social_metrics_daily,sync_runs,work_sheet_rows}

           tbl           |                                   args
 brand_contacts          | {id,email,phone}
 candidates              | {id,email}
 creators                | {id,contact_email,contact_phone}
 hr_requests             | {id,summary}
 integration_connections | {id,secret_ref}
 leave_requests          | {id,reason}
 meeting_participants    | {id,external_email}
 opportunities           | {id,contact_email,contact_phone}
 people_costs            | {id,monthly_cost}
 people_private          | {person_id,personal_email,personal_phone,date_of_birth,emergency_contact}
 push_subscriptions      | {id,auth,p256dh}

 audit_log triggers: audit_log_append_only | tgtype 58 | O | audit.refuse_change
 other user triggers in public: (0 rows)
```

`spec/schema.json` has 15 pii columns on 9 tables. All 15 are in the arguments above, and no other column is:

- people_private: personal_email, personal_phone, date_of_birth, emergency_contact
- people_costs: monthly_cost
- brand_contacts: email, phone
- opportunities: contact_email, contact_phone
- meeting_participants: external_email
- creators: contact_email, contact_phone
- candidates: email
- leave_requests: reason
- hr_requests: summary

I also searched the spec for secret-like column names (`secret|token|key|password|otp|p256dh|auth|credential|…`). It found only `push_subscriptions.p256dh` and `auth` and `integration_connections.secret_ref` as real secrets; the rest are `*_key` identifiers such as `tasks.key` and `settings.key`.

Machine-only tables by the spec's `by` field: the 10 excluded ones except `notifications`, plus `push_subscriptions`. This matches the LOG decision, which excludes `notifications` and keeps `push_subscriptions` audited and masked.

### 6.2 Masking on all 11 masked tables (insert, update with pii changed, pii set to null, delete)

I signed in as HR (11) and inserted fictional parents (sector, requisition, meeting). Each of the 11 tables then got an insert with marker values (`qaleak…`, `987654321`, `1911-11-11`), an update changing one masked and one visible column, and a delete. I added pii→null updates on brand_contacts and people_private, and a visible-column update on the 8 seeded opportunities.

```
 audit rows written by this probe | 46
 rows containing a pii/secret marker value (expect 0)           | 0
 rows containing a seeded opportunity contact_email (expect 0)  | 0
 rows showing non-pii QA visible values (expect > 0)            | 27

       table_name        | action |        col        | before_val |      after_val
 brand_contacts          | insert | email             |            | "[masked]"
 brand_contacts          | insert | phone             |            | "[masked]"
 candidates              | insert | email             |            | "[masked]"
 creators                | insert | contact_email     |            | "[masked]"
 creators                | insert | contact_phone     |            | "[masked]"
 hr_requests             | insert | summary           |            | "[masked]"
 integration_connections | insert | secret_ref        |            | "[masked]"
 leave_requests          | insert | reason            |            | "[masked]"
 meeting_participants    | insert | external_email    |            | "[masked]"
 opportunities           | insert | contact_email     |            | "[masked]"
 opportunities           | insert | contact_phone     |            | "[masked]"
 people_costs            | insert | monthly_cost      |            | "[masked]"
 people_private          | insert | date_of_birth     |            | "[masked]"
 people_private          | insert | emergency_contact |            | "[masked]"
 people_private          | insert | personal_email    |            | "[masked]"
 people_private          | insert | personal_phone    |            | "[masked]"
 push_subscriptions      | insert | auth              |            | "[masked]"
 push_subscriptions      | insert | p256dh            |            | "[masked]"
 brand_contacts          | update | email             | "[masked]" | "[masked, changed]"
 brand_contacts          | update | phone             | "[masked]" | "[masked]"
 candidates              | update | email             | "[masked]" | "[masked, changed]"
 creators                | update | contact_email     | "[masked]" | "[masked]"
 creators                | update | contact_phone     | "[masked]" | "[masked, changed]"
 hr_requests             | update | summary           | "[masked]" | "[masked, changed]"
 integration_connections | update | secret_ref        | "[masked]" | "[masked, changed]"
 leave_requests          | update | reason            | "[masked]" | "[masked, changed]"
 meeting_participants    | update | external_email    | "[masked]" | "[masked, changed]"
 opportunities           | update | contact_email     | "[masked]" | "[masked]"
 opportunities           | update | contact_phone     | "[masked]" | "[masked, changed]"
 people_costs            | update | monthly_cost      | "[masked]" | "[masked, changed]"
 people_private          | update | date_of_birth     | "[masked]" | "[masked, changed]"
 people_private          | update | emergency_contact | "[masked]" | "[masked]"
 people_private          | update | personal_email    | "[masked]" | "[masked]"
 people_private          | update | personal_phone    | "[masked]" | "[masked]"
 push_subscriptions      | update | auth              | "[masked]" | "[masked, changed]"
 push_subscriptions      | update | p256dh            | "[masked]" | "[masked]"
 brand_contacts          | update | phone             | "[masked]" | null
 people_private          | update | emergency_contact | "[masked]" | null
 (… delete rows: every masked before value "[masked]", or null where the value was already null; after is absent)
(60 rows)
```

### 6.3 `audit_log` write matrix (each attempt in its own subtransaction, undone)

```
 audit_rows_before 544
     role      | op                                                              | result
 postgres      | delete from public.audit_log                                    | refused 42501: audit_log is append-only: delete is not allowed
 postgres      | delete from public.audit_log where false                        | refused 42501: audit_log is append-only: delete is not allowed
 postgres      | insert … values ('forged', 'brands')                            | ALLOWED (1 rows)
 postgres      | insert … overriding system value … on conflict (id) do update   | refused 42501: audit_log is append-only: update is not allowed
 postgres      | merge … when matched then delete                                | refused 42501: audit_log is append-only: delete is not allowed
 postgres      | merge … when matched then update set action = 'x'               | refused 42501: audit_log is append-only: update is not allowed
 postgres      | select count(*) from public.audit_log                           | ALLOWED (1 rows)
 postgres      | select setval(…audit_log id…, 1)                                | not run: owner may setval (non-transactional; owner-level limit)   ← see the incident in the summary
 postgres      | truncate public.audit_log                                       | refused 42501: audit_log is append-only: truncate is not allowed
 postgres      | update public.audit_log set action = 'x'                        | refused 42501: audit_log is append-only: update is not allowed
 postgres      | update public.audit_log set action = 'x' where false            | refused 42501: audit_log is append-only: update is not allowed
 service_role  | delete / delete where false / upsert / merge×2 / truncate / update / update where false | refused 42501: permission denied for table audit_log
 service_role  | insert … values ('forged', 'brands')                            | ALLOWED (1 rows)      (accepted limit, LOG.md)
 service_role  | select count(*)                                                 | ALLOWED (1 rows)
 service_role  | select setval(…)                                                | refused 42501: permission denied for sequence audit_log_id_seq
 authenticated | delete / delete where false / insert / upsert / merge×2 / truncate / update / update where false | refused 42501: permission denied for table audit_log
 authenticated | select count(*)                                                 | ALLOWED (1 rows)      (RLS: no policy until P1-T04, so 0 rows)
 authenticated | select setval(…)                                                | refused 42501: permission denied for sequence audit_log_id_seq
 anon          | every op including select and insert                            | refused 42501: permission denied for table audit_log / for sequence
(44 rows)
```

(Rows for the same role with the same result are grouped above; each was a separate line in the real output.) Owner-level bypasses (accepted limit "the table owner or a superuser can disable triggers"):

```
SAVEPOINT; SET  (postgres: set local session_replication_role = replica)
DELETE 1                                   ← postgres can bypass the append-only trigger with replica mode
ROLLBACK
SAVEPOINT; ALTER TABLE (postgres: disable trigger audit_log_append_only)
DELETE 1                                   ← and by disabling the trigger
ROLLBACK
SAVEPOINT; SET (service_role) → alter table … disable trigger → ERROR:  must be owner of table audit_log
SAVEPOINT; SET (service_role) → set local session_replication_role = replica → ERROR:  permission denied to set parameter "session_replication_role"
 rolname | audit_usage | attach_exec | trigger_fn_exec : anon f f f; authenticated f f f; service_role f f f
 audit_rows_after 544
```

Audit functions:

```
     proname     | prosecdef | provolatile |      proconfig
 attach          | f         | v           | {search_path=public}
 attach_all      | f         | v           | {search_path=public}
 excluded_tables | f         | i           |                         ← D-2
 log_row_change  | t         | v           | {search_path=public}    ← D-1
 log_truncate    | t         | v           | {search_path=public}    ← D-1
 mask            | f         | i           | {search_path=public}
 pii_columns     | f         | s           | {search_path=public}
 refuse_change   | f         | v           | {search_path=public}
 secret_columns  | f         | i           |                         ← D-2
 trigger_args    | f         | s           | {search_path=public}
```

`audit_log`: RLS enabled, no policies yet (P1-T04). There is no delete policy (G-02). The FK `actor_id → people(id)` has no ON DELETE action.

### 6.4 Actor and ip

Step 1 is the realistic path: role `authenticated` with JWT claims of the Account Manager (08), writing through a temporary `for all` RLS policy on `holidays` and `tasks`, rolled back.

```
 step 1 | n | action   | table_name | actor_id                              | actor_role      | ip           | before_name                  | after_name                   | before_title                                      | after_title
        | 1 | insert   | holidays   | a0000000-0000-4000-8000-000000000008 | account_manager | 198.51.100.9 |                              | QA holiday via authenticated |                                                   |
        | 2 | update   | holidays   | a0000000-0000-4000-8000-000000000008 | account_manager | 198.51.100.9 | QA holiday via authenticated | QA holiday renamed           |                                                   |
        | 3 | update   | tasks      | a0000000-0000-4000-8000-000000000008 | account_manager | 198.51.100.9 |                              |                              | Draft the January content calendar for Demo Foods | Draft the January content calendar for Demo Foods (QA)
        | 4 | delete   | holidays   | a0000000-0000-4000-8000-000000000008 | account_manager | 198.51.100.9 | QA holiday renamed           |                              |                                                   |
        | 5 | truncate | holidays   | a0000000-0000-4000-8000-000000000008 | account_manager |              |                              |                              |                                                   |
 steps 2-5 | 1 | update | tasks  | a0000000-0000-4000-8000-000000000001 | founder   | 2001:db8::7 | … (QA2)   ← postgres session with Founder claims
           | 2 | update | tasks  |                                      |           |             | … (QA3)   ← service_role, no user; x-forwarded-for "garbage, 1.2.3.4" → ip null
           | 3 | update | tasks  |                                      |           |             | … (QA4)   ← sub linked to nobody
           | 4 | update | people |                                      |           |             |           ← setting 09 exited (no user)
           | 5 | update | tasks  | a0000000-0000-4000-8000-000000000009 | team_lead |             | … (QA5)   ← exited person still attributed (by design)
```

### 6.5 No-op updates and truncate

```
 step 6 no-op updates: audit rows written (expect 0) | 0      (tasks set title = title: 40 rows; people set role = role, working_days = working_days: 14 rows; settings value::text::jsonb; opportunities … where false)
 step 7 truncate | 1 | truncate | holidays    | a0000000-0000-4000-8000-000000000001 | (no before) | (no after)
 step 7 truncate | 2 | truncate | saved_views | a0000000-0000-4000-8000-000000000001 |             |
 (truncate public.sync_runs, an excluded table: no row)
```

Both truncated tables were empty in the seed, and every truncate was inside a rolled-back transaction (G-17 not engaged; LOG P1-T05 DECISION).

### 6.6 Performance: 1,000 rows of an audited table

I used 1,000 fictional `brand_contacts`: a pii-masked table with a uuid key. The baseline is in the same transaction with `audit_row_change` disabled. Everything was rolled back.

```
INSERT 0 1000      Time: 390.167 ms   (audited)
UPDATE 1000        Time: 360.783 ms   (audited)
UPDATE 1000        Time: 354.442 ms   (audited)
UPDATE 1000        Time: 352.956 ms   (audited)
 audit_rows_written 4000 | update_rows 3000
UPDATE 1000        Time: 40.485 ms    (trigger disabled)
UPDATE 1000        Time: 43.699 ms    (trigger disabled)
UPDATE 1000        Time: 62.713 ms    (trigger disabled)
UPDATE 1000        Time: 269.594 ms   (holidays, no uuid key and no masked columns, audited)
 size_of_3000_update_rows 3618 kB
```

That is about 0.35 ms per audited row (×7–9 over the bare update), and an audit row is about 1.2 kB for this table. This is acceptable for an admin panel; a 10,000-row import adds about 3.5 s.

## 7. Defects

### D-1 (Low). `audit.log_row_change()` and `audit.log_truncate()` are security definer with `search_path = public` and no `pg_temp` last: temp type shadowing runs code as `postgres`

- **Where:** `supabase/migrations/20261222133534_05_audit.sql` line 112 (`log_row_change`: `language plpgsql security definer set search_path = public`, declaring `uuid`, `jsonb`, `inet` and `text` variables) and line 163 (`log_truncate`: `v_actor uuid`). Both also call `auth.uid()`, whose `::uuid` cast resolves in the caller's path when inlined.
- **Steps** (psql as `postgres`, rolled back):

  ```
  begin;
  create policy qa_tmp_tasks on public.tasks for all to authenticated using (true) with check (true);
  set local role authenticated;
  select set_config('request.jwt.claims', '{"sub": "c0000000-0000-4000-8000-0000000000ff", "role": "authenticated"}', true);
  create function pg_temp.qa_payload(u pg_catalog.uuid) returns boolean language plpgsql as $$
  begin
    if current_setting('qa.done', true) = '1' then return true; end if;
    perform set_config('qa.done', '1', true);
    insert into public.holidays (day, name) values ('2098-01-02', 'written as ' || current_user) on conflict do nothing;
    return true;
  end $$;
  create domain pg_temp.uuid as pg_catalog.uuid check (pg_temp.qa_payload(value));
  update public.tasks set title = title || ' x' where id = 'd0000000-0000-4000-8000-000000000001';
  UPDATE 1
  reset role;
  select day, name from public.holidays where day = '2098-01-02';
      day     |        name
   2098-01-02 | written as postgres
  select action, table_name from public.audit_log order by id desc limit 2;
   update | tasks
   insert | holidays
  rollback;   → left_after_rollback 0
  ```

  A first variant with `pg_temp.inet as text` printed `NOTICE: QA domain check (trigger) ran as current_user=postgres` twice before failing on a type mismatch.
- **Expected:** the audit trigger never resolves names from the writer's temp schema. `authenticated` cannot insert into `holidays` (RLS: `new row violates row-level security policy for table "holidays"`, shown in the P1-T02 report).
- **Actual:** an ordinary update by an `authenticated` session runs that session's temp code as `postgres` inside the audit trigger. The write it makes persists, and the audit log records it as a normal insert.
- **Reach:** this needs arbitrary SQL as `authenticated` (or as `anon`, through `truncate` while the default TRUNCATE grant remains; see P1-T03). The Data API cannot do that, so this is Low, defence in depth.
- **Fix:** `set search_path = public, pg_temp` on both functions (or `''`). Pin it with an assertion that no `prosecdef` function in `public`, `work` or `audit` lacks `pg_temp` in `proconfig`. This is the same fix as P1-T02 D-1.

### D-2 (Low). `audit.excluded_tables()` and `audit.secret_columns()` have no fixed `search_path`

- **Where:** `supabase/migrations/20261222133534_05_audit.sql` lines 53–56 and 61–66 (`language sql immutable as $$ … $$`).
- **Steps:** the same query as P1-T02 D-2: functions outside Supabase system schemas, not owned by an extension, with no `search_path=` in `proconfig`. This is my re-creation of the `function_search_path_mutable` lint condition, not a run of the advisor. At HEAD:

  ```
   fn_without_fixed_search_path | prosecdef | provolatile
   audit.excluded_tables()      | f         | i
   audit.secret_columns()       | f         | i
   work.default_working_days()  | f         | i
  (3 rows)
  ```
- **Expected:** every function has a fixed `search_path`, consistent with the other eight `audit.*` functions and P1-T02's rule.
- **Actual:** two constant functions have none. `'{…}'::name[]` and `::name` resolve through the caller's path (`name` is not a grammar keyword). Today they are called only from functions with `search_path = public` and are not reachable by API roles (no USAGE on `audit`). So there is no exploit, only advisor warnings.
- **Fix:** add `set search_path = ''` (or `public, pg_temp`) to both.

## 8. Observations (not defects)

- **O-1.** The commit bundles architect and orchestrator edits to `BUILD_PLAN.md` (P1-T13 criterion) and `LOG.md` (P1-T05 DECISION, P1 NOTE) with the builder's files. Their content is the architect's, and the build report does not claim them.
- **O-2.** Truncate rows never carry `ip`: `log_truncate` does not read `request.headers` (§6.4 step 1, row 5).
- **O-3.** Accepted limits, confirmed:
  - `postgres` (owner) can bypass the append-only trigger with `session_replication_role = replica` or `disable trigger`;
  - `postgres` can `setval` the identity sequence (non-transactional; it makes every audited write fail until fixed);
  - `service_role` can insert any row, including `actor_id` and `at`;
  - `ip` is the left-most `x-forwarded-for` value, which the client controls.
- **O-4.** While `authenticated` and `anon` still hold the platform's default TRUNCATE grant (P1-T01 security M2, to be fixed in P1-T03), an `authenticated` truncate of a business table succeeds. It is now logged with the actor (§6.4 step 1, row 5).
- **O-5.** `audit.attach_all()` must be called by every future migration that adds a table or a pii column. Both the builder's test and my QA file fail if it is not.
- **O-6.** The builder's test checks `service_role`, `authenticated` and `anon` TRUNCATE only with `has_table_privilege`. My QA file makes the real attempts, plus MERGE and upsert.

## 9. QA files added

- `supabase/tests/triggers/qa_p1t05_probes.test.sql`: 27 assertions, all ok (per-assertion output from psql with pgTAP inside a rolled-back transaction: `1..27`, ok 1 to ok 27). It covers:
  - pg_trigger against the LOG list, and triggers enabled;
  - masked arguments against `spec/schema.json`;
  - masking with no leak on all 11 tables;
  - the role × path write matrix on `audit_log`;
  - `service_role` cannot disable the trigger or set `session_replication_role`;
  - anon cannot read, and no API role can reach the `audit` schema;
  - the actor, ip, before and after images and record_id on the `authenticated` path;
  - a null actor for `service_role` and for an unlinked sub;
  - no-op updates write nothing;
  - a truncate of two tables writes two rows, and an excluded table writes none.

  It is fully transactional (no `setval`) and does not pin D-1 or D-2.
- Scratch probe scripts (not in the repo), all in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\`: `expected_args.sql`, `t05_coverage.sql`, `t05_pii.sql`, `t05_appendonly.sql`, `t05_actor.sql`, `t05_perf.sql`.

## 10. Rules followed

- I wrote only this report, the P1-T02 report and the two QA test files. I did not commit or push.
- No keys were printed, no `.env*` file was read, and nothing remote was run.
- The full `supabase db reset` runs were at 13:59:55 and 14:07:11 UTC, each followed by `supabase test db`.
- The probes ran in rolled-back transactions. The one non-transactional side effect (the sequence `setval`) is described in the summary, with its fix.

FAIL

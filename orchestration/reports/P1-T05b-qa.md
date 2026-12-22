# P1-T05b QA report (rounds 1 and 1b)

- **Tested:** branch `p1-t05b` at `1f9835f` (worktree `C:\Users\ADMIN\Downloads\admin_panel-p1-t05b`).
- **Criteria:** the P1-T05b row in BUILD_PLAN.md and the LOG.md lines for P1-T05b on `p1-foundation`:
  - round 1b adds created_at and updated_at stamping;
  - no global default-privilege revoke;
  - the trigger-path tightening stays.
- **Method:** I wrote my expectations first and read the build report last.
  - Every probe ran inside a transaction that was rolled back.
  - Every database command ran under `dblock.sh`, in two lock periods:
    - token `181810-17815552`, 18:18:10Z to 18:29:46Z;
    - token `184553-3208058`, 18:45:53Z to 18:47:27Z.
  - Each lock period started with `supabase db reset` from this worktree. I did not stop or start the stack.
- **Scripts and raw output:** `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qa-p1t05b\`.

## Paths written by the builder (G-01)

```
git diff --name-only 3b4723f..1f9835f
orchestration/reports/P1-T05b-build.md
supabase/migrations/20261222173754_05b_hardening.sql
supabase/tests/triggers/audit_hardening.test.sql
```

All three are within the task's paths. The worktree is clean (`git status --porcelain` is empty).

## Gates

### Clean reset from the p1-t05b worktree (18:18:14Z to 18:19:24Z)

```
Applying migration 20261222150000_13_auth_hook.sql...
Applying migration 20261222173754_05b_hardening.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Restarting containers...
Finished supabase db reset on branch p1-t05b.
exit=0
```

### `supabase test db` (18:19:32Z to 18:19:57Z)

```
.../auth/auth_hook.test.sql ............ ok
.../helpers/00_search_path.test.sql .... ok
.../helpers/01_identity.test.sql ....... ok
.../helpers/02_working_time.test.sql ... ok
.../helpers/qa_p1t02_probes.test.sql ... ok
.../rls/00_rls_guard.test.sql .......... ok
.../rls/01_grants.test.sql ............. ok
.../rls/02_policy_shape.test.sql ....... ok
.../rls/10_org.test.sql ................ ok
.../rls/11_clients.test.sql ............ ok
.../rls/12_catalogue.test.sql .......... ok
.../rls/13_sales.test.sql .............. ok
.../rls/14_billing.test.sql ............ ok
.../schema/00_spec_columns.test.sql .... ok
.../seed/seed_shape.test.sql ........... ok
.../triggers/audit.test.sql ............ ok
.../triggers/audit_hardening.test.sql .. ok
.../triggers/qa_p1t05_probes.test.sql .. ok
All tests successful.
Files=18, Tests=3294, 19 wallclock secs
Result: PASS
```

This matches the expected 18 files and 3294 tests.

The second lock period started with a fresh reset (18:46:02Z to 18:46:45Z, `Finished supabase db reset on branch p1-t05b.`), because another agent had reset the stack in between. The final run was:

```
supabase test db   (18:47:08Z)
All tests successful.
Files=18, Tests=3294, 17 wallclock secs
Result: PASS
```

Leftovers check after all probes and mutations:

```
leftover_qa_objects 0
pgtap_installed     0
auth_hooks_fns      13
qa_policies         0
qa_triggers         0
```

### Spec check

```
python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema   -> exit 0
git status --porcelain --untracked-files=all -- <same paths>                                                    -> 0 lines
```

### Generated types

```
supabase gen types typescript --local > qa-p1t05b/database.gen.ts   -> exit 0
cmp qa-p1t05b/database.gen.ts web/src/types/database.ts             -> IDENTICAL (279973 bytes each)
```

### Not run

`pnpm -C web lint | typecheck | test`: the branch changes no file under `web/`, the types are byte-identical, and this worktree has no `web/node_modules`.

## 1. service_role: no TRIGGER, REFERENCES or TRUNCATE in public

| Check | Result |
|---|---|
| `has_table_privilege(service_role, …, TRUNCATE / REFERENCES / TRIGGER)` on every r, p, v, m, f in public (113 tables, 7 views) | 0 |
| `has_any_column_privilege(service_role, …, REFERENCES)` | 0 |
| service_role still has SELECT, INSERT, UPDATE and DELETE | yes on all 113 tables, except UPDATE and DELETE on `audit_log` (by design since P1-T05) |
| `pg_default_acl` rows for postgres | public `r`: `service_role=arwdm`; no global (namespace 0) row for postgres that could give the privileges back |
| Scratch objects created as postgres inside a transaction (table, view, materialized view, serial table) | service_role has `DELETE,INSERT,SELECT,UPDATE` only on each |
| As service_role: `create trigger` on brands, on the new table, on audit_log | `ERROR: 42501` ×3 (SQLSTATE confirmed with `VERBOSITY sqlstate`) |
| As service_role: `truncate` saved_views, the new table, people | 42501 ×3 |
| As service_role: its own temp table with a trigger calling `audit.log_row_change`, `auth_hooks.record_sign_in` or `audit.log_truncate` | `permission denied for schema audit / auth_hooks`. A forged history row cannot come from a role's own table either. |
| Postgres-owned definer trigger functions in public, private, audit, auth_hooks or work that an API role can attach | none |
| authenticated: `create trigger` on brands, `truncate` | 42501 ×2 |

The CREATE privilege on schema public is false for anon, authenticated and service_role, so service_role cannot own a table there.

### What still works

- **Edge function** (`supabase/functions/revoke-sessions`):
  - It reads `my_role` through PostgREST as the caller (anon key plus the user's JWT), then calls `rpc('revoke_exited_sessions')` with the service key. No TRUNCATE, TRIGGER or REFERENCES is involved.
  - service_role keeps EXECUTE on `revoke_exited_sessions()`, a definer function.
  - Called as service_role with service claims, in a transaction: `revoked 0`, no error.
- **Seed:** `supabase db reset` runs it as postgres, and it seeded without error. `seed_shape.test.sql` passes.
- **e2e fixture** (`web/e2e/f1-sign-in.spec.ts` `localSql`): it runs psql with `E2E_DATABASE_URL` as postgres, the owner.
  - I replayed its statements as postgres in a rolled-back transaction: delete from auth.users, upsert a person, set the person exited, `revoke_exited_sessions()`, delete the person.
  - All succeeded, and nothing was stamped: `created_by` and `updated_by` stayed null.

## 2. Direct audit events carry no images

All refusals below are SQLSTATE 42501, confirmed with `VERBOSITY sqlstate`.

### As service_role

- **Refused, each with "carries no before or after image":** every event action (sign_in, export, impersonate_view) with any of these images:
  - before `{}`;
  - after `{}`;
  - both;
  - before `'null'::jsonb`;
  - after `'null'::jsonb`;
  - before `[]`;
  - after `""`.
- Also refused:
  - `insert … select` with an image;
  - a multi-row insert whose second row has an image;
  - `COPY … from stdin` with an image.
- **Accepted:**
  - all three events without images;
  - COPY without an image.
- **Refused with P1-T05's message:** direct `insert`, `update`, `delete`, `truncate`, `SIGN_IN` and null actions.

### Other roles

- **postgres typing an insert (depth 1):** an event with an image is refused, including `'null'::jsonb`. An event without one is accepted. A change-history row is refused.
- **authenticated and anon:** `permission denied for table audit_log`.

### Trigger path (the owner inside a trigger, depth 2)

- **Refused:** events with images, 4 cases.
- **Accepted:** events without images, 3 cases.
- **Accepted:** insert, update, delete and truncate, 4 cases. This is the audit triggers' path and is allowed by design.
- **Refused:** `forged`, `UPDATE`, `approve` and null actions.
- **service_role inside a trigger on its own temp table:** `update` is refused and an event without an image is accepted.
- **Rows written in that transaction:** every sign_in, export and impersonate_view row has both images null. Change history came only from the trigger path.

### P1-T06's real sign-in trigger

I fired it the way `auth_hook.test.sql` does: a new auth user, then a Google identity (the link trigger linked Jai), then 2 `auth.sessions` inserts.

```
 action  | table_name | record_id   | actor_id    | actor_role | b_null | a_null
 update  | people     | …0010       |             |            | f      | f        <- link / first_sign_in_at, audited
 sign_in | people     | …0010       | …0010       | employee   | t      | t
 update  | people     | …0010       |             |            | f      | f
 sign_in | people     | …0010       | …0010       | employee   | t      | t
```

The sign_in rows are still written, without images. `people.updated_by` and `updated_at` were not stamped, because Supabase Auth's path is not a signed-in caller.

## 3. Stamping (created_by, updated_by, created_at, updated_at)

### Setup

Nine tables from different modules:

- brands (clients);
- opportunities (sales; column-level SELECT);
- tasks (delivery);
- departments (org, `guard_lead_person_id`);
- services (catalogue, `guard_service_reach`);
- people (`guard_people`, column grants);
- kpi_measurements (KPIs, excluded from auditing);
- saved_views (platform);
- threads (remarks).

On each table:

- A temporary permissive policy made RLS not part of this test.
- A recording BEFORE ROW trigger named `guard_zz_qa`, which sorts after `_stamp_actor` like the `guard_*` triggers, logged what a later guard sees.
- The caller was the Founder. HR is the author of the rows postgres made at 2030 times. Forged values were the AM and 2001.

### Expected results by row

| Row | Done by | Expected |
|---|---|---|
| a1 | authenticated insert with all four forged | `founder now / founder now` |
| p1 | authenticated real update with all four forged | `hr past-c / founder now` |
| p2 | authenticated no-op update, then a forge-only update | `hr past-c / hr past-u`, no audit row |
| p3 | security definer function (postgres-owned) called by authenticated, which updates and writes forged values | `hr past-c / founder now` |
| a2 | security definer function called by authenticated, which inserts with forged values | `founder now / founder now` |
| s1 | service_role insert with supplied values | `hr past-c / am past-u` |
| p4 | service_role update with supplied values | `am forged / am forged` |
| p5 | postgres update with a person's claims set but no role switch | `am forged / am forged` |

### Result: 72 of 72 rows as expected, on all 9 tables

```
 brands a1 | founder now / founder now | t | 1 rows [insert by founder: founder now / founder now]
 brands p1 | hr past-c / founder now   | t | 2 rows [insert by null: hr past-c / hr past-u; update by founder: hr past-c / founder now]
 brands p2 | hr past-c / hr past-u     | t | 1 rows [insert by null: hr past-c / hr past-u]
 brands p3 | hr past-c / founder now   | t | 2 rows [...; update by founder: hr past-c / founder now]
 brands a2 | founder now / founder now | t | 1 rows [insert by founder: founder now / founder now]
 brands s1 | hr past-c / am past-u     | t | ...
 brands p4 | am forged / am forged     | t | ...
 brands p5 | am forged / am forged     | t | ...
 (identical pattern for opportunities, tasks, departments, services, people, saved_views, threads;
  kpi_measurements identical stamps with 0 audit rows, as it is excluded from auditing)
rows with ok = f: 0
```

What the stamp does in each case:

- **Insert:** forged values are replaced.
- **Update:** created_* is kept, and updated_* moves only on a real change.
- **No-op or forge-only update:** it changes nothing and writes no audit row. p2 has only its insert row.
- **postgres and service_role:** they keep what they supply.
- **Definer path:** the caller is recorded, for both insert and update.
- **Audit after images:** they hold the stamped values.

### people

An authenticated `update … set created_by = …` is refused by the column grant, `42501 permission denied for table people`. created_at and created_by are not in authenticated's UPDATE grant, so forging is refused before the trigger runs.

### What a later BEFORE trigger saw, across the 9 tables

```
 18 INSERT founder now / founder now     <- authenticated and definer inserts: stamped values, not the forged ones
 18 UPDATE hr past-c / founder now       <- real changes
 18 UPDATE hr past-c / hr past-u         <- no-op and forge-only
  9 INSERT hr past-c / am past-u         <- service_role (not stamped)
 18 UPDATE am forged / am forged         <- service_role and postgres (not stamped)
```

### Trigger order (catalog)

- The only tables with more than one BEFORE ROW trigger are business_units, departments, people and services, each with `_stamp_actor` first:

  ```
  business_units | _stamp_actor(23) guard_head_person_id(23)
  departments    | _stamp_actor(23) guard_lead_person_id(23)
  people         | _stamp_actor(23) guard_people(23)
  services       | _stamp_actor(23) guard_service_reach(19)
  ```
- No trigger in public has a name that sorts before `_stamp_actor` in C collation.
- Coverage, from a fresh reset:

  ```
  tables_with_cols 99 | with_good_trigger 99 (tgtype 23, enabled, audit.stamp_actor) | trigger_without_cols 0 | stamp_first 99
  ```
- The only other BEFORE ROW triggers in public are `audit_log_direct_insert_guard` (audit_log has none of the four columns) and the four `guard_*` triggers above.
- The six new or replaced audit functions are all security invoker with `search_path=public, pg_temp`.
- No audit function is executable by PUBLIC, anon, authenticated or service_role, and none of those roles has USAGE on schema audit.

## 4. Sequences

| Check | Result |
|---|---|
| Existing sequences: `ad_metrics_daily_id_seq` and `audit_log_id_seq` (both identity) | authenticated UPDATE `f`. `ad_metrics_daily_id_seq` keeps USAGE and SELECT. |
| postgres default for `S` in public | `authenticated=rU` (no `w`), no global row |
| New sequence and new serial table created as postgres | authenticated has `SELECT,USAGE` only |
| As authenticated: `setval` on the new sequence, the serial sequence and `ad_metrics_daily_id_seq` | 42501 ×3 |
| As authenticated: `nextval` and `currval` on the new sequence | `1`, `1` |
| Column defaults using `nextval` in public | 0. The two identity columns need no sequence privilege to insert. |

An insert that needs the sequence still works. authenticated has INSERT on `ad_metrics_daily`, whose `id` is an identity column. With a temporary permissive policy, in a rolled-back transaction:

- the authenticated insert succeeded (`has_id t`);
- `setval('public.ad_metrics_daily_id_seq', 1)` then failed with `ERROR: 42501`.

## 5. auth_hooks

- **ACLs:** all 13 functions have owner-only ACLs (`{postgres=X/postgres}`). `before_user_created(jsonb)` also has `supabase_auth_admin=X`.
- **Who can execute:** no function is executable by PUBLIC, anon, authenticated or service_role. None of those three roles has USAGE on the schema.
- **The pin:**
  - A new function added without a revoke (mutation M22) fails 5 assertions.
  - A PUBLIC grant on an existing function (M21) fails 4.

## 6. supabase_admin's default privileges for anon

I ran these as postgres (`rolsuper f`, not a member of supabase_admin):

```
alter default privileges for role supabase_admin in schema public revoke all on tables from anon;     ERROR:  42501
alter default privileges for role supabase_admin in schema public revoke all on sequences from anon;  ERROR:  42501
alter default privileges for role supabase_admin in schema public revoke all on functions from anon;  ERROR:  42501
  (message: permission denied to change default privileges)
set role supabase_admin;                                                                               ERROR:  42501
  (message: permission denied to set role "supabase_admin")
```

The builder's claim is confirmed. The defaults are still there: `supabase_admin | public | r | {…anon=arwdDxtm/supabase_admin…}`, and the same for S and f. 01_grants passes and stays the guard.

## 7. Mutation check

### Method

- **Runner:** each mutation was applied inside a transaction with pgTAP created in that same transaction, and the test file then ran in it. The file's own `rollback` undoes the mutation too.
- **Control, no mutation:** 55 ok, 0 not ok.
- **Wider runs:** where the new file missed a mutation, all 18 files were run under it the same way.

| Mutation (one at a time) | Item | New file: ok / not ok / errors | Caught |
|---|---|---|---|
| M01 grant TRIGGER on brands to service_role | 1 | 52 / 3 / 0 | yes |
| M02 postgres default in public grants TRIGGER to service_role | 1 | 51 / 4 / 0 | yes |
| M38 postgres **global** default grants TRIGGER to service_role | 1 | 52 / 3 / 0 | yes (scratch-table test) |
| M03 grant TRUNCATE on saved_views to service_role | 1 | 53 / 2 / 0 | yes |
| M04 grant REFERENCES (id) on people to service_role | 1 | 54 / 1 / 0 | yes |
| M05 check_insert accepts events with images | 2 | 49 / 6 / 0 | yes |
| M06 jsonb `'null'` treated as no image | 2 | 54 / 1 / 0 | yes |
| M07 trigger path accepts any action | 2 | 54 / 1 / 0 | yes |
| M08 trigger path accepts anything from the owner (events with images too) | 2 | 53 / 2 / 0 | yes |
| M29 trigger path drops `truncate` | 2 | 22 / 0 / 96 (truncate audit raised, file aborted) | yes |
| M25 trigger path without the owner check (depth alone) | 2 (P1-T05) | 55 / 0 / 0 | **missed by the new file**. Full suite: 3293 ok, 1 not ok (`audit.test.sql` #80: "service_role inside a trigger of its own: refused"). Caught by the suite. |
| M09 no-op rule removed (updated_* always move) | 3, no-op | 53 / 2 / 0 | yes |
| M10 created_by not kept on update | 3 | 49 / 6 / 0 | yes |
| M11 created_at not kept on update | 3 | 49 / 6 / 0 | yes |
| M12 created_at not set on insert | 3 | 53 / 2 / 0 | yes |
| M26 updated_by not set on insert | 3 | 53 / 2 / 0 | yes |
| M13 updated_at not moved on a real change | 3 | 51 / 4 / 0 | yes |
| M24 updated_by not moved on a real change | 3 | 51 / 4 / 0 | yes |
| M14 only `current_user` checked (definer path lost) | 3 | 54 / 1 / 0 | yes |
| M15 every role stamped (postgres and service_role values overwritten) | 3 | 46 / 9 / 0 | yes |
| M28 stamp keyed on the JWT claim role instead of the role setting | 3 | 52 / 3 / 0 | yes |
| M23 stamp_actor made security definer | 3 | 54 / 1 / 0 | yes |
| M16 `_stamp_actor` on people renamed to sort after `guard_people` | 3, order | 53 / 2 / 0 | yes |
| M17 a BEFORE trigger `Aguard_brands` that sorts before `_stamp_actor` | 3, order | 54 / 1 / 0 | yes |
| M18 `_stamp_actor` dropped on tasks | 3 | 53 / 2 / 0 | yes |
| M33 `_stamp_actor` on brands for UPDATE only | 3 | 54 / 1 / 0 | yes |
| M34 `_stamp_actor` disabled on brands | 3 | 54 / 1 / 0 | yes |
| M35 `_stamp_actor` on brands with only created_by and updated_by as arguments | 3 | 54 / 1 / 0 | yes |
| M27 `audit.attach_all()` no longer calls `attach_stamp_all()` | 3 (future tables) | 55 / 0 / 0 | **missed by the whole suite** (3294 ok, 0 not ok). See note 1. |
| M19 grant UPDATE on ad_metrics_daily_id_seq to authenticated | 4 | 53 / 2 / 0 | yes |
| M20 postgres default in public grants UPDATE on sequences to authenticated | 4 | 52 / 3 / 0 | yes |
| M37 postgres **global** default grants UPDATE on sequences to authenticated | 4 | 53 / 2 / 0 | yes (scratch-sequence test) |
| M21 grant EXECUTE on `auth_hooks.refusal()` to PUBLIC | 5 | 51 / 4 / 0 | yes |
| M22 new auth_hooks function without a revoke | 5 | 50 / 5 / 0 | yes |

Item 6 cannot be loosened: postgres cannot change supabase_admin's defaults, which is the point of the item.

## The builder's claims, compared

I read `P1-T05b-build.md` after the checks above. Its claims match what I measured:

- the privileges, default ACLs and the 42501s;
- 99 stamped tables with all four columns, and `_stamp_actor` first;
- the event and trigger-path rules;
- 3294 tests, and identical types.

The round 1 section's test numbers refer to the 58-assertion file, as the report itself says. I found nothing claimed that I could not reproduce.

## Defects

None.

## Notes (not defects)

1. **M27 (no test today):** if a later migration broke `audit.attach_all()`'s call to `attach_stamp_all()`, nothing fails until a new table with these columns is added. At that point the pins "99 tables…" and "every such table has `_stamp_actor`" fail, so the gap closes itself at the next schema change.
2. **Merge with P1-T04:** `23_platform.test.sql` "imports insert in HR's name" needs the own-name expectation, as LOG.md already records. With the stamp, nobody can file a row in someone else's name.
3. **Left in place, outside this row (the builder flagged these too):**
   - service_role keeps MAINTAIN and setval on public sequences;
   - authenticated keeps USAGE (nextval) on `ad_metrics_daily_id_seq`, which can burn ids but not reset the sequence.

PASS

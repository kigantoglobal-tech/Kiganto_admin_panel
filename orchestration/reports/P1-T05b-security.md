# P1-T05b security review

## Scope and method

**Change reviewed.** Branch `p1-t05b` at `1f9835f` (`git diff 3b4723f 1f9835f`):
- `supabase/migrations/20261222173754_05b_hardening.sql` (new);
- `supabase/tests/triggers/audit_hardening.test.sql` (new);
- the build report.

When I ran, the branch head was `51c6143`, which adds only `orchestration/reports/P1-T05b-qa.md` to `1f9835f`, so the database code is the same. Context read:
- the P1-T05b row in BUILD_PLAN.md and the LOG.md lines for P1-T03, P1-T05 and P1-T05b;
- `05_audit`, the P1-T03 grants cutback and guards (`02_rls_helpers`, `03_rls_org`, `03_rls_catalogue`), and `13_auth_hook`;
- the P1-T03 security report (all 3 rounds), the P1-T05 QA round 2 observations (O-R2-1 to O-R2-4) and the P1-T06 security report.

**Lock and database.** I used `dblock.sh` and put `run <token>` in front of every database or API command.

| Lock period | Token | Work |
|---|---|---|
| 19:17:00Z to 19:22:07Z | `191700-2020580` | two resets from this worktree (19:17:22Z and 19:19:55Z, see "Incident" below), every probe, the P1-T03 regression probes, `supabase test db` |
| 19:52:34Z to 19:53:26Z | `195234-181662078` | a reset (19:52:35Z), the sequence probe and the REST probe |

I did not stop or start the stack. Every SQL probe ran inside one transaction that ended in `rollback`. After each period:
- `audit_log` had 544 rows and 0 people were linked, as after a fresh reset;
- there were no probe objects and no extension in `public`;
- `audit_log_id_seq` was ahead of `max(id)`.

**How I tested.**
- **Signed-in callers.**
  - `stamp.sql`: a postgres session runs `set local role authenticated` with `request.jwt.claims`, as earlier reviews did.
  - `authr.sql`, `seq.sql`, `svc.sql`, `svc2.sql`: these run the way PostgREST connects. A `supabase_admin` connection was used only to run `set local session authorization authenticator`, then `set local role authenticated`, `anon` or `service_role`.
- **Data API.** `rest5b.sh` and the P1-T03 `rest.sh` call PostgREST on 127.0.0.1:54321.
- **Keys.** They were loaded into shell variables from `supabase status -o json` and never printed. jq is not installed on this machine, so I used a small node helper with the same behaviour as `jq -er`: it exits non-zero when the field is missing.

Scripts and outputs are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\sec-p1t05b\`:
- `cat.sql`, `stamp.sql`, `svc.sql`, `svc2.sql`, `authr.sql`, `anon.sql`, `seq.sql`, `rest5b.sh`;
- the copies of the P1-T03 probes;
- `run.sh` and `run2.sh`;
- each `*.out` file.

**Incident (my harness, fixed in the same lock period).** In the first pass, `svc.sql` probed `set local session authorization postgres`.
- That statement is checked against the login user. The login user was `supabase_admin`, so the statement was allowed, which is the harness artefact P1-T05 QA warned about.
- The rest of that script therefore ran as postgres. Its guarded `setval('public.audit_log_id_seq', 1)` then succeeded as the owner, at about 19:18:15Z.
- The following `supabase test db` (19:18:53Z) failed with `23505 duplicate key ... audit_log_pkey` (`run.log`).
- I still held the lock. I removed the two `session authorization postgres` probes and made each guarded probe require `current_user = 'service_role'`. Then I reset the database (19:19:55Z to 19:20:33Z) and ran every probe again.
- No other agent used the database in between.
- After the rerun, `audit_log_id_seq.last_value` was 1553 and `max(id)` was 544. In the second pass, the same setval as service_role was refused (`42501 permission denied for sequence audit_log_id_seq`).
- All results below come from the second pass.

**Keys in the diff.** `git diff 3b4723f 1f9835f`: no `sk_live`, `EAAG`, `ya29.`, `AIza`, private key, `sb_secret_` or JWT-shaped string.

## Summary

| # | Severity | Finding |
|---|---|---|
| L1 | Low | `01_grants` skips functions that belong to extensions, so an extension installed into `public` gives anon EXECUTE on its functions without failing any test. The migration says "no extension may be installed into public", but no test pins that. |
| L2 | Low | Event rows that service_role inserts directly are still free in `at`. With SQL as service_role (not through the Data API), the `id` is free too. So an event can be dated into the past, can fill a gap in the id sequence, or can take ids ahead of the identity sequence, and then every audited write fails until the sequence passes them. |

There is no High or Medium finding. Items 1 to 7 of the brief hold, with the evidence below.

## 1. `_stamp_actor`

### Forging or blanking the four columns

All of these are in `stamp.out`, run as the Account Manager (`am`) on `client_issues` of brand 1.
- **Labels:** `forged` means the Founder and 2001. `now` means the transaction time.
- **Starting rows:** the `S1` rows were set by postgres to HR, with `created_at` 2030-01-01 and `updated_at` 2030-02-02.

| Attack | Result |
|---|---|
| S1 multi-row insert with all four forged | both rows `am now / am now` |
| S2 multi-row update: real change plus all four forged | both rows `hr 2030-01-01 / am now` |
| S2b the audit after-images of those updates | `actor am`, after `hr 2030-01-01 / am now` (stamped values) |
| S3 forge-only multi-row update (only the four columns) | values unchanged, `new_audit_rows 0` |
| S3b `updated_by` only; S3c `updated_at = 2099` only | unchanged |
| S4 upsert, `on conflict (id) do update set` the four from `excluded`, with a real change | `hr 2030-01-01 / am now` |
| S4b upsert whose `do update` sets only the four columns to literals | unchanged |
| S5 `MERGE`, and a writable CTE | `hr 2030-01-01 / am now` |
| S6 writes through `brand_contacts_public` and `contracts_public` | `55000 cannot update view` / `cannot insert into view`. All 7 views give authenticated SELECT only (cat C10). |
| S7 `people`: HR makes a real change and forges `updated_*` | `hr now`. Setting `created_by` gives `42501` (column grant). |
| S8 a postgres-owned security definer function, called by the AM, writes forged values | `hr 2030-01-01 / am now` |
| R1a, as PostgREST runs it (session user authenticator, role authenticated): insert with forged values | `created_by = updated_by = ...0008` (the AM), `created_now t`, `updated_now t` |

### Changing what the stamp reads (the `role` setting)

**Inside a definer function** (S8b), `current_user` is postgres and `role` is `authenticated`. Both ways of changing `role` are refused:
- `set_config('role', 'postgres', true)` gives `42501 cannot set parameter "role" within security-definer function`;
- so does `SET ROLE`.

**With raw SQL in an authenticator session** (`authr.out` R2), these are refused with 42501:
- `set role postgres` and `set role supabase_admin`;
- `set_config('role','postgres')`;
- `session_replication_role = replica`.

`RESET ROLE` falls back to authenticator, which holds 0 privileges on relations in `public` (R2f and R2g give 42501). `set role anon` is allowed, but anon cannot write (R2i, 42501).

**What a session could switch to.** The roles authenticator can switch to are anon, authenticated, service_role and supabase_storage_admin (cat C5). So raw SQL as a signed-in user could become service_role. That is PostgREST's own trust boundary, and no client reaches raw SQL:
- **No pre-request function:** `PGRST_DB_PRE_REQUEST` is not set (only `PGRST_DB_SCHEMAS`, `EXTRA_SEARCH_PATH` and `ANON_ROLE`), and `pg_db_role_setting` has no `pgrst.*` entry.
- **The role comes from the signed JWT.** The P1-T03 `rest.sh` probes (`role=postgres`, `role=supabase_admin`, `alg none`, wrong key) are unchanged.
- **No function sets the role:** no function in any schema has `role`, `session_authorization` or `session_replication_role` in its config (C8: 0).
- **None calls `set_config` or `setval`:** none of the functions in public, private, work, audit or auth_hooks calls `set_config`, `setval`, `SET ROLE` or `disable trigger` (C8: 0).
- **No GraphQL:** pg_graphql is not installed (C14d).

`request.jwt.claims` can only be changed with raw SQL. Through PostgREST it comes from the verified JWT.

### Errors and denial of service

**Columns and nulls.**
- `created_at` and `updated_at` are NOT NULL on all 99 tables and are always stamped with `now()`.
- `created_by` and `updated_by` are nullable everywhere (S10). So a session that reaches no person gives no 23502.
- An unknown `sub` and an AM whose `exit_on` has passed are refused by RLS, with `42501 new row violates row-level security policy` and no row detail (S9).

**Other error sources.**
- The stamp raises nothing itself. `check_insert` messages echo only the caller's own `action` value.
- The stamp calls `public.current_person_id()`, which both authenticated and the definer owner may execute.

### Firing order and later triggers

- `_stamp_actor` is the first BEFORE ROW trigger on all 99 tables. It is enabled everywhere, and no table with any of the four columns lacks it (C9, C9b, C9d).
- The only other BEFORE ROW triggers in `public` are:
  - the four P1-T03 guards, which only raise;
  - `audit_log_direct_insert_guard`.
- The only trigger functions in the database that assign any of the four columns are `audit.stamp_actor()` and Supabase's `storage.update_updated_at_column()`, which is on storage tables (C9c).
- A column the caller supplies, a default, or `DEFAULT` cannot undo the stamp: it overwrites `NEW` (S1 to S5).
- There are no rules (C10) and no INSTEAD OF triggers.
- `audit_log` itself has no stamp trigger (C9e).

## 2. `audit.check_insert`

| Path | Result |
|---|---|
| authenticated: direct event and change inserts (R1b) | `42501 permission denied for table audit_log` |
| authenticated: own temp function, temp table and trigger that insert a change row (R1c) | created, but firing it gives 42501: it runs as authenticated |
| authenticated: `create trigger` on `public.client_issues`, `create function` in public (R1d, R1e) | 42501 |
| service_role SQL: change row (V3g) | `42501 ... may only record sign_in, export or impersonate_view, not update` |
| service_role SQL: event with an after image (V3h), with a jsonb `'null'` image (V3i) | `42501 an event (...) carries no before or after image` |
| service_role SQL: own temp trigger that inserts a change row (V1l) | 42501: it runs as service_role, so the trigger-path test fails |
| Data API with the service key (`rest5b.out` W1) | explicit id `400 428C9`; event with after `403 42501`; jsonb null `403 42501`; change row `403 42501`; upsert, PATCH and DELETE `403 42501` |
| service_role: event without images, any actor, `at` = 2025-01-01 (V3j) | **allowed** (L2) |

**The trigger path needs postgres-run code inside a trigger.**
- Only `audit.log_row_change()`, `audit.log_truncate()` and `auth_hooks.record_sign_in()` insert into `audit_log`.
- `record_sign_in()` writes a fixed `sign_in` row without images.

**Nobody can add a trigger where postgres-owned code writes.**
- No API role holds TRIGGER, TRUNCATE or REFERENCES on any table in `public` (C3).
- No API role has any privilege on `auth.users`, `auth.sessions`, `auth.refresh_tokens` or `auth.identities` (C3b: 0 rows). `end_sessions` and the exit trigger write those tables as postgres.
- No API role has CREATE on any schema (C4) or owns any object (C7).

**The planted trigger, attempted** (`svc2.out`):
- service_role's `create trigger` on `auth.sessions`, `auth.refresh_tokens` and `auth.users` all gave 42501.
- Exiting a linked person as service_role ended the session as postgres. The audit rows after the mark are the single `update people` row with the real exit, and there is no forged contracts row.

## 3. service_role and `audit_log`

**In `public`, now and for new tables.**
- **Now:** service_role holds TRIGGER, TRUNCATE and REFERENCES on 0 relations, and column REFERENCES on 0 (C1, C1b).
- **New tables:** postgres's default for tables in public is `service_role=arwdm` (C2).
- **What it keeps:** SELECT 120, INSERT 120, UPDATE, DELETE and MAINTAIN 119.

**On `audit_log`: SELECT and INSERT only** (C1c). All of these are refused:

| Attempt | Result |
|---|---|
| `update`, `delete`, `insert ... on conflict do update` (V3a to V3c) | 42501 |
| `lock ... access exclusive` and `share row exclusive` (V3d, V3e) | 42501 |
| `for update` (V3f) | 42501 |
| `truncate` (V2b) | 42501 |
| `alter table ... disable trigger all` (V2d) | `must be owner` |
| disabling `_stamp_actor` or `audit_row_change` on brands (V2e, V2f) | `must be owner` |
| `set session_replication_role = replica` (V2g) | `permission denied to set parameter`. No role but superusers may set it: `pg_parameter_acl` has no entry for it, and `has_parameter_privilege` is false for postgres too (C6). |
| `comment on column` (the pii marker drives masking, V2h) | `must be owner` |
| `alter sequence audit_log_id_seq restart` (V2i) | `must be owner` |
| `setval` on it (V4a) | `permission denied` |
| `audit.attach_all()`, `audit.attach_stamp()`, `auth_hooks.end_sessions()` (V5b to V5d) | `permission denied for schema` |

**What is left:**
- event rows with any actor and any `at`;
- with raw SQL, chosen ids (L2);
- UPDATE on `ad_metrics_daily_id_seq`. This is the sync table's sequence, not the audit one: setval works for service_role (V4b), but it is not exposed through the Data API.

## 4. Sequences

**In `public` there are two sequences, both bigint, maximum 9223372036854775807, no CYCLE** (`seq.out` Q1). Both are identity columns, `GENERATED ALWAYS`:

| Sequence | authenticated | anon | service_role |
|---|---|---|---|
| `ad_metrics_daily_id_seq` | USAGE and SELECT, no UPDATE | nothing | UPDATE |
| `audit_log_id_seq` | nothing | nothing | nothing |

Authenticated has UPDATE on no sequence in any schema it can use, except Supabase's `supabase_functions.hooks_id_seq` (Q1b). That schema is not exposed and the sequence is not used by this project.

**Signed in as the Founder, PostgREST-style, against `ad_metrics_daily_id_seq`:**

| Attempt | Result |
|---|---|
| `setval` to the sequence's own value | 42501 |
| `alter sequence ... restart`, `alter table ... alter column id restart` | `must be owner` |
| `truncate ... restart identity` | 42501 |
| insert with `OVERRIDING SYSTEM VALUE` and id = max bigint (to make the sequence collide later) | refused by RLS: the table has no policy (C12c) |
| through REST: `rpc/setval` | 404 (pg_catalog is not exposed) |
| through REST: the sequence read as a table | 404 |

**Exhaustion.** Each insert attempt, even one RLS refuses, uses one value (`ad_seq` went from `1 false` to `1 true` after Q2f). Values never come back. But at one value per request, using up 9.2e18 values is not practical.

## 5. auth_hooks

- **ACLs.** All 13 functions have `{postgres=X/postgres}`. `before_user_created` also has `supabase_auth_admin=X` (C13).
- **Schema USAGE.** Only supabase_auth_admin may use the schema.
- **Called as each role** (`authr.out` R3): every one of the 13 functions, called as anon, authenticated, service_role and authenticator (trigger functions by attaching them to a temp table), gives 42501.
- **Through REST** (`rest5b.out` W2): `Content-Profile: auth_hooks` gives `406 PGRST106`, and the same names in `public` give `404 PGRST202`.
- **Wrappers** (C13b): the only functions outside the schema that call into it are:
  - `public.current_person_id()`: intended, it returns the caller's own id;
  - `private.department_ids(boolean)` and `private.unit_ids(boolean)`: not executable by authenticated (R3b 42501);
  - `public.revoke_exited_sessions()`: service_role only (R3b and REST: 42501 for anon and authenticated).
- **Views and policies.** No view or policy mentions `auth_hooks` (C13c).
- **Triggers.** They exist on `auth.users`, `auth.identities` and `auth.sessions`, and `kiganto_end_sessions_on_exit` is on `people` (C13d). Only HR's own exit write reaches the last one, by design.

## 6. supabase_admin's default privileges for anon

**Today, after a reset:**
- anon holds no privilege on any table, view, column, sequence or function in `public`, extension members included (C14: 0 rows);
- anon has USAGE on the schema but not CREATE;
- the only other thing anon can use there is the 386 types that get PUBLIC USAGE by default, which is harmless;
- nothing in `public` is owned by anyone but postgres (C14c);
- no extension lives in `public` (C14d).

**Would 01_grants catch a new one?** In `anon.out`, as `supabase_admin` inside a rolled-back transaction, I created a table, a sequence and a function in `public`. anon got privileges on all three (N1), and service_role got TRIGGER on the table.
- The verbatim 01_grants anon queries list all three (N1b).
- The hardening test's query lists the table's service_role TRUNCATE, REFERENCES and TRIGGER (N1c).

So objects the platform creates are caught, but extension members are not. See L1.

## 7. Regressions

I re-ran the P1-T03 probes in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\sec-p1t03\` (copied unchanged into my folder; `rest.sh` changed only to `cd` into this worktree) and diffed them against their round 3 outputs:

| Probe | Differences from round 3 | Why |
|---|---|---|
| `grants.sql` | 33 lines | All intended. The `S` default is `authenticated=rwU` → `rU`. The `r` default is `service_role=arwdDxtm` → `arwdm`. The 7 views lose service_role TRUNCATE, REFERENCES and TRIGGER. 9 `_stamp_actor` triggers are added to the G17 list. Every anon and PUBLIC check (G1 to G3c) is unchanged. |
| `roles.sql` | 1 line | H5f, the AM forging `created_by` and `updated_by` as the Founder, now stores the AM (`...0008 | ...0008`, was `...0001 | ...0001`). This is the L1 fix working. |
| `roles2.sql`, `roles_r3.sql` | none | identical |
| `roles_r2.sql` | 1 line | `talent: future: 0` → `1`. A clock artefact of the probe, not this change: the probe dates the "future" delegation `current_date + 1` (UTC, 2026-12-22), while delegations are judged by the IST date, already 2026-12-23 at 19:20Z. P1-T05b touches no delegation code. |
| `rest.sh` | none | byte-identical |

**P1-T06's sign-in row** (`authr.out` R4). As `supabase_auth_admin`, the role Supabase Auth uses:
- an auth user was created and linked to `emp`;
- a session was inserted, which writes exactly one new `sign_in` row: actor `emp`, actor_role `employee`, table `people`, record `emp`, `before` and `after` both null, `at = now()`;
- `first_sign_in_at` was set, and the people update was audited.

`auth/auth_hook.test.sql` also passes in the suite.

**Full suite** (after the 19:19:55Z reset): `Files=18, Tests=3294 ... Result: PASS`. That includes `01_grants`, `audit.test`, `audit_hardening` and `qa_p1t05_probes`.

## Findings

### L1 (Low): an extension installed into `public` is invisible to 01_grants

**Steps.** Run `anon.sql`, N2 (as postgres, rolled back): `create extension pg_trgm schema public`.

**Result.**
- **The extension:** owned by `supabase_admin`, with 31 functions in `public`.
- **anon:** `anon_can_execute = 31`. The ACL is `{=X/supabase_admin,...,anon=X/supabase_admin,...}`, from supabase_admin's default privileges.
- **01_grants:** its anon function query returns `rows_01_grants_function_check = 0`, because it excludes extension members (`d.deptype = 'e'`). Its table check finds nothing, because pg_trgm adds no relation.
- **No other test fails.**
- **Reach:** each such function becomes callable by anon through `POST /rest/v1/rpc/<name>`. pg_trgm is harmless, but `http`, `dblink` or `pg_net` in `public` would not be; all three are available on this stack (C17).

**Why it matters here.** Section 6 of the migration says the guard "fails on any table, view, sequence or function in public that anon can use, whoever created it; and no extension may be installed into public". The first half is not true for extension functions, and nothing enforces the second half. Installing an extension needs a migration or a dashboard action, so this is Low.

**Fix.** Add to `01_grants.test.sql` (or `audit_hardening.test.sql`):

```sql
select is_empty($$ select extname from pg_extension where extnamespace = 'public'::regnamespace $$,
  'no extension is installed into public (its functions would be anon-executable through supabase_admin defaults)');
```

Or drop the `deptype = 'e'` exclusion from the anon function check for schema `public`. Then correct the comment in section 6.

### L2 (Low): direct event rows can be backdated, and with SQL their ids can be chosen

**Steps.** Run `svc.sql`: session user authenticator, role service_role, inside a rolled-back transaction.

| Probe | Statement | Result |
|---|---|---|
| V3j | `insert into public.audit_log (at, actor_id, actor_role, action, table_name, record_id) values ('2025-01-01', <Founder>, 'founder', 'sign_in', 'people', <Founder>)` | allowed |
| V3m | `insert into public.audit_log (id, at, action) overriding system value values (<the lowest unused id below max(id)>, '2025-01-01', 'export')` | allowed: the row fills a gap left by a rolled-back write, dated in the past |
| V3l | `insert into public.audit_log (id, action) overriding system value select g, 'sign_in' from generate_series(max+1, max+500) g` | allowed (500 rows) |
| V3n, V3n2 | two later audited updates of `brands` | both `23505 duplicate key value violates unique constraint "audit_log_pkey"` |

From V3n on, every audited write in the database fails until the identity sequence passes the planted ids. Each failure uses up one value.

**Reach.** service_role has INSERT on every `audit_log` column, `id` and `at` included (C1d):
- **`at`:** can be set through the Data API with the service key. I did not commit such a row: `audit_log` is append-only, and it would stay in the shared database.
- **`id`:** the Data API refuses it (`400 428C9 ... GENERATED ALWAYS`). Only raw SQL as service_role reaches it, which is NOLOGIN and can be reached only through PostgREST. That is the same class as the planted trigger this task closes.

LOG.md already accepts "service_role can insert audit rows with any actor". The time and the id were not named there, so I rate this Low. The service key is a trusted holder (G-05).

**Fix (either one).**
1. Give service_role column-level INSERT instead of table-level:

   ```sql
   revoke insert on public.audit_log from service_role;
   grant insert (actor_id, actor_role, action, table_name, record_id, ip) on public.audit_log to service_role;
   ```

   `at`, `id`, `before` and `after` then cannot be supplied, and `OVERRIDING SYSTEM VALUE` needs INSERT on `id`, so it fails. The trigger path is not affected: it inserts as the owner. Add a test for each refused column.
2. Or, in `audit.check_insert()`, set `new.at := now()` for every insert, and refuse an `id` that is not the sequence's own value. The first option is simpler and fails closed.

## Notes (not rated)

- **Storage and webhook tables.** Supabase's own defaults still give service_role TRIGGER, TRUNCATE and REFERENCES on 9 `storage.*` tables. They give anon and authenticated the same on `supabase_functions.hooks` and `migrations` (C3), and anon and authenticated UPDATE on `supabase_functions.hooks_id_seq`.
  - service_role can create a trigger on `storage.objects` (V1g).
  - No postgres-owned code in this project writes those tables, so such a trigger runs as the storage or webhook writer and cannot reach the audit trigger path.
  - None of these schemas is exposed through the Data API.
  - Worth a look when storage (buckets) or database webhooks arrive. They are platform-managed, so a revoke may need re-applying after upgrades.
- **`SET role` in a function's config.** Postgres accepts `create function ... set role = 'service_role'` (S8c, temp, rolled back).
  - A function like that, called through PostgREST, would run as service_role, because the session user (authenticator) is a member of it. `_stamp_actor` would then not stamp.
  - None exists today (C8).
  - A pin is cheap: no function in public, private, work, audit or auth_hooks has `role=`, `session_authorization=` or `session_replication_role=` in `proconfig`.
- **Rule for later BEFORE triggers.** The test pins that `_stamp_actor` fires first. Nothing pins that no later BEFORE trigger writes `created_by`, `updated_by`, `created_at` or `updated_at`. Today none does (C9c). A test built on the C9c query would keep that true for P1-T04b's column guards.
- **Other actor columns.** `approved_by`, `prepared_by`, `requested_by` and about 30 more `*_by` columns are not stamped (C9f). That is outside L1, which named `created_by` and `updated_by`, and P1-T04b already owns who may set them.
- **`app.settings.jwt_secret`.** The local stack sets it at database level (`pg_db_role_setting`), so any SQL role can read it with `current_setting`. It is the CLI's local default, and no function exposed through the Data API returns settings. P5 should confirm that staging and production do not set it.
- **Identity values.** Refused inserts still use identity values: `audit_log_id_seq` went from 544 to 547 over three refused REST inserts. This is harmless, since the column is bigint.

## Verdict

- No High and no Medium finding. Two Lows:
  - **L1:** the extension blind spot in 01_grants.
  - **L2:** free `at` and `id` on directly inserted event rows.
- **Item 1:** `_stamp_actor` cannot be forged, blanked or undone by a signed-in caller, through any statement form, a view, a definer function, an upsert or a role change reachable from the Data API.
- **Item 2:** the event-image rule holds on every path.
- **Item 3:** service_role has lost TRIGGER, TRUNCATE and REFERENCES in `public`, now and by default, and has no route to the owner's trigger path through the auth tables either.
- **Item 4:** sequences cannot be rewound by authenticated.
- **Item 5:** auth_hooks is closed to anon, authenticated, service_role and authenticator.
- **Item 7:** the P1-T03 probes show no regression, P1-T06's sign-in row goes in, and the full suite passes (3294).

PASS

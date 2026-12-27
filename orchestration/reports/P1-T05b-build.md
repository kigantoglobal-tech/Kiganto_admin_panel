# P1-T05b build report, round 1

Worktree `C:\Users\ADMIN\Downloads\admin_panel-p1-t05b`, branch `p1-t05b` (from `p1-foundation` at `3b4723f`). Nothing committed.

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261222173754_05b_hardening.sql` | New (from `supabase migration new 05b_hardening`). Sections 1 to 6 below. |
| `supabase/tests/triggers/audit_hardening.test.sql` | New, 58 assertions, one section per item. |
| `orchestration/reports/P1-T05b-build.md` | This report. |
| `web/src/types/database.ts` | Not changed. A fresh `supabase gen types typescript --local` is byte-identical to the committed file (4785 lines, `cmp` equal). |

No test under `supabase/tests/rls/` was needed. No other file was touched. `python spec/spec.py` leaves no diff.

## What was done (short)

1. **service_role in public.** `revoke truncate, references, trigger on all tables in schema public from service_role`, plus the same in `alter default privileges for role postgres in schema public ... on tables`. A table-level revoke also clears column-level REFERENCES. service_role keeps SELECT, INSERT, UPDATE, DELETE and MAINTAIN. **Repo check:** nothing needs the three privileges:
   - `supabase/functions/revoke-sessions` only calls `rpc('revoke_exited_sessions')` through PostgREST.
   - The seed, `reference.sql`, the migrations and the e2e `localSql` fixture all run as postgres.
   - `ci.yml` runs no SQL as service_role.
   - Every TRUNCATE in `supabase/tests` runs as postgres, except QA's `audit_log` probe, which expects 42501.
   - Nothing calls `setval`.
2. **`audit.check_insert()` replaced** (same trigger, same owner test).
   - An event row (`sign_in`, `export`, `impersonate_view`) must have `before` and `after` both SQL null, or it fails with 42501: `audit_log: an event (<action>) carries no before or after image`. This holds on every path, the owner's trigger path included, which is where P1-T06's `record_sign_in` writes. A jsonb `'null'` counts as an image.
   - Extra tightening: the trigger path (owner, `pg_trigger_depth() > 1`) now passes only `insert`, `update`, `delete` and `truncate`. Before, it passed any action string.
   - Everything else fails with P1-T05's unchanged message.
3. **`audit.stamp_actor()`** is a BEFORE INSERT OR UPDATE row trigger named `_stamp_actor` on all 99 public tables with `created_by` or `updated_by`. Its arguments are the actor columns the table has. It is attached by `audit.attach_stamp(regclass)` and `audit.attach_stamp_all()`, and `audit.attach_all()` now calls `attach_stamp_all()` too, so a later migration that ends with `select audit.attach_all();` keeps both trigger sets current. The rules:
   - **Who is stamped:** callers where `current_user = 'authenticated'`, or where the session's `role` setting is `authenticated`. The second case covers a security definer function that a signed-in person called; I measured it live: inside a definer function called by authenticated, `current_user` is postgres and `current_setting('role')` is `authenticated`.
   - **Who is not stamped:** postgres (migrations, seed, cron, the e2e fixture), service_role (edge functions) and Supabase Auth's role keep whatever values they supply.
   - **INSERT:** `created_by` and `updated_by` are set to `current_person_id()`.
   - **UPDATE:** `created_by` goes back to its old value. `updated_by` becomes `current_person_id()` only if something else changed (`to_jsonb(new) <> to_jsonb(old)`, the audit trigger's own no-op test). So a no-op update stays a no-op with no audit row, and an update that only forges `updated_by` changes nothing.
4. **Sequences.** `revoke update on all sequences in schema public from authenticated`, plus the same in postgres's default privileges for sequences. authenticated keeps USAGE (nextval) and SELECT. Identity inserts need no sequence privilege.
5. **auth_hooks.** All 13 functions are named one by one in a `revoke all ... from public, anon, authenticated, service_role`, and EXECUTE on `before_user_created(jsonb)` is granted again to `supabase_auth_admin`. 13_auth_hook was not edited.
6. **supabase_admin defaults.** These cannot be changed by a migration; the exact error is below. Section 6 of the migration documents it, and 01_grants stays the guard.

### Ordering decision (stamp vs audit vs the P1-T03 guards)

- BEFORE ROW triggers fire in bytewise name order. `_stamp_actor` sorts before every lower-case name (`_` is 0x5F), so it fires first.
- **Choice: stamp first.** Every later BEFORE trigger then sees trusted `created_by` and `updated_by` values:
  - P1-T03's `guard_*` triggers;
  - P1-T04b's column guards, still to come.

  The alternative was stamping last. Then a guard that read `new.created_by` on insert would be deciding on a forged value that is overwritten only afterwards.
- **Cost of this choice:** a later BEFORE trigger could overwrite the stamp, so no trigger other than `_stamp_actor` may write these two columns. The test pins that `_stamp_actor` is the first BEFORE ROW trigger on each of the 99 tables.
- **No effect on today's guards:**
  - none of them reads `created_by` or `updated_by`;
  - `UPDATE OF col` triggers fire on the statement's SET list, so the stamp neither fires nor hides them.
- **Audit:** the audit triggers are AFTER ROW, so their images always hold the stamped values (test 34). Because both use the same no-op test, the stamp and the audit trigger always agree on whether a row changed.
- Live firing order on the four guarded tables: `people: _stamp_actor < guard_people`, `departments: _stamp_actor < guard_lead_person_id`, `business_units: _stamp_actor < guard_head_person_id`, `services: _stamp_actor < guard_service_reach`.

## Commands run and real output

All database commands ran under `dblock.sh` (token `175147-153496211`, held 17:51:48Z to 17:56:13Z). An earlier exploration period used token `173640-441231486` (17:36:40Z, released before 17:38:16Z when P1-T04 took the lock): a reset from this worktree plus read-only catalog queries. Every DB command was prefixed with `dblock.sh run <token>`. I did not stop or start the stack.

### Reset (with the migration), 17:54:15Z to 17:54:56Z

```
Applying migration 20261222125112_00_core_schema.sql...
Applying migration 20261222133231_01_helpers.sql...
Applying migration 20261222133534_05_audit.sql...
Applying migration 20261222143627_02_rls_helpers.sql...
Applying migration 20261222143629_03_rls_org.sql...
Applying migration 20261222143631_03_rls_clients.sql...
Applying migration 20261222143634_03_rls_catalogue.sql...
Applying migration 20261222143636_03_rls_sales.sql...
Applying migration 20261222143639_03_rls_billing.sql...
Applying migration 20261222143641_04_views.sql...
Applying migration 20261222150000_13_auth_hook.sql...
Applying migration 20261222173754_05b_hardening.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Restarting containers...
Finished supabase db reset on branch p1-t05b.
```

### `supabase test db` (after), 17:55:30Z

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
Files=18, Tests=3297, 15 wallclock secs
Result: PASS
```

That is 3239 existing assertions plus 58 new ones, all passing. The new file run alone gives `All tests successful. Files=1, Tests=58  Result: PASS`.

First "after" run, for honesty: tests 1 to 50 passed. Then test 51 died on `ERROR: collations are not supported by type integer`, a bug in my test: `order by 1 collate "C"` reads `1` as an integer, not a column position. I fixed it to order by the expression. The rerun above is without a reset; every test rolls back.

### Control run: the new test file against the code before the change

The migration file was moved out of `supabase/migrations`, then `supabase db reset` ran (17:51:55Z to 17:53:31Z, ending `Finished supabase db reset on branch p1-t05b.` with 11 migrations), and then:

```
supabase test db supabase/tests/triggers/audit_hardening.test.sql
# Looks like you failed 33 tests of 58
Failed tests:  1-3, 5, 7-14, 19, 21-22, 25, 27, 30-36
               38-39, 43-46, 48-49, 51
Result: FAIL
```

The baseline full suite in the same state gave `Files=18, Tests=3297 ... Result: FAIL`. Every existing file was `ok`; only `audit_hardening.test.sql` failed (33/58). The migration was then moved back.

Failures by item (diagnostics copied from the output):

| Item | Failing on the old code | Evidence |
|---|---|---|
| 1 service_role | 1, 2, 3, 5, 7, 8, 9, 10 | Test 1 listed every table and view with TRUNCATE, REFERENCES and TRIGGER. Tests 7 and 8: `create trigger ... on public.brands` and on a later table, `caught: no exception`. Test 9: truncate as service_role, `caught: no exception`. Test 10: `have: 2 want: 0` planted triggers. |
| 2 event images | 11, 12, 13, 14, 19, 21, 22 | Service_role and postgres events with images: `caught: no exception`. Test 21, the owner inside a trigger writing `sign_in` with an after image: `caught: no exception`. Test 22, a `forged` action on the trigger path: `caught: no exception`. |
| 3 stamping | 25, 27, 30-36, 38, 39, 43 | Test 25: all 99 tables lack `_stamp_actor`. Test 30: `have: ...0001 want: ...0008` (forged Founder kept). Test 32: `have: ...0001 want: ...0011` (created_by rewritten). Test 34, audit after image: `have: ...0001 ...0001 want: ...0011 ...0008`. Test 39, definer call: `have: ...0011 want: ...0008`. Test 43, people insert by HR: `have: ...0001 ...0001 want: ...0011 ...0011`. |
| 4 sequences | 44, 45, 46, 48, 49 | Test 44: `Unexpected records: (ad_metrics_daily_id_seq)`. Test 45: `(UPDATE)`. Tests 48 and 49, setval: `caught: no exception`. Test 49 sets the sequence to its own current value and `is_called`, so the control changed nothing; the database was reset again anyway. |
| 5 auth_hooks | (51 was my collation bug, see above) | No assertion of item 5 can fail on the old code; see "Decisions" 1. The file carries its own control, tests 55 and 56: a function created in `auth_hooks` without a revoke is executable by PUBLIC and the pin lists exactly `auth_hooks.t05b_probe()`; after its own revoke the pin passes. Both pass on old and new code, which shows the pin catches the failure mode. |
| 6 supabase_admin | none (by design) | Tests 57 and 58 document the platform limit (below); they pass on both. |

The regression assertions passed on both old and new code, as intended:
- 4, 6: service_role keeps DML;
- 15 to 18: events without images still go in, and a change row is refused with the old message;
- 20: the owner inside a trigger writing a `sign_in` without images is allowed, which is P1-T06's path;
- 23: the triggers log insert, update, delete and truncate for postgres, service_role and authenticated;
- 29, 37, 40 to 42: no-op behaviour, and postgres and service_role values kept;
- 47, 50: USAGE and nextval kept.

### Item 6: the exact error

Run as postgres, the role migrations use (`current_user postgres, session_user postgres`; postgres `rolsuper f`, `pg_has_role('postgres','supabase_admin','member') = f`):

```
alter default privileges for role supabase_admin in schema public revoke all on tables from anon;
ERROR:  42501: permission denied to change default privileges
LOCATION:  ExecAlterDefaultPrivilegesStmt, aclchk.c:1146
(the same for "on sequences" and "on functions")
set local role supabase_admin;
ERROR:  42501: permission denied to set role "supabase_admin"
```

The default privileges in question, from `pg_default_acl`: `supabase_admin | public | r | {...,anon=arwdDxtm/supabase_admin,...}`, and the same for `S` and `f`. Test 58 pins the error. 01_grants stays the guard; it fails on any object in public that anon can use, whoever created it.

### Live state after the change (psql as postgres)

```
== 1. service_role privileges on public relations (count per privilege)
 DELETE 119 | INSERT 120 | MAINTAIN 119 | SELECT 120 | UPDATE 119      (TRUNCATE, REFERENCES, TRIGGER: none)
== 1+4. postgres default privileges in public
 S | {postgres=rwU/postgres,authenticated=rU/postgres,service_role=rwU/postgres}
 f | {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
 r | {postgres=arwdDxtm/postgres,authenticated=arw/postgres,service_role=arwdm/postgres}
== 4. sequences in public
 ad_metrics_daily_id_seq | {postgres=rwU/postgres,authenticated=rU/postgres,service_role=rwU/postgres}
 audit_log_id_seq        | {postgres=rwU/postgres}
== 3. stamp triggers
 stamp_triggers 99 | functions 1 | tgtype 23..23
== 5. auth_hooks ACLs: 12 x {postgres=X/postgres}; before_user_created {postgres=X/postgres,supabase_auth_admin=X/postgres}
== e2e fixture path: postgres upserts a person (rolled back); nothing stamped
 created_by a0000000-0000-4000-8000-000000000011 | updated_by (null)     audit: insert people, actor (null)
```

Before the change the same queries gave 119 for each of TRUNCATE, REFERENCES and TRIGGER, `service_role=arwdDxtm` in the `r` default, and `authenticated=rwU` on `ad_metrics_daily_id_seq` and in the `S` default.

### Spec check and types

```
python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
git status --short   ->  only the new migration, the new test file and this report
supabase gen types typescript --local  ->  IDENTICAL to web/src/types/database.ts (not rewritten)
```

### Not run

- **Web checks** (`pnpm -C web lint | typecheck | test`): no file under `web/` changed and the generated types are byte-identical.
- **e2e:** not run, because it needs the app and `E2E_TEST_PASSWORD`, and I do not read `.env` files. Its two database assumptions are covered:
  - The sign_in audit row through the insert guard: `auth_hook.test.sql` passes. It fires the real `kiganto_record_sign_in` trigger through `record_sign_in()` ("a session writes one audit_log sign_in row for the person", "each session writes a sign_in row"). Test 20 replays the same path, and test 21 shows that only images are refused there.
  - The fixture writing as postgres: the live probe above shows a postgres upsert into people keeps the supplied `created_by` and is audited with a null actor, as before.

## Acceptance criteria: each one with evidence

| Criterion (P1-T05b row) | Evidence |
|---|---|
| service_role cannot create a trigger on any public table, now or on a table created later | Tests 1, 3, 5, 7, 8, 10 pass after and fail before. Live: no TRIGGER on any relation; default `service_role=arwdm`. |
| (task brief) and loses REFERENCES and TRUNCATE, also by default | Tests 1, 2, 3, 5, 9; live state above. |
| A direct event insert with before or after data fails with 42501 | Tests 11 to 14, 19, 21 pass after and fail before. Message: `audit_log: an event (export) carries no before or after image` (test 11 checks it). |
| The audit triggers still log every action | Test 23 (postgres, service_role, authenticated: insert, update, delete, truncate). `audit.test.sql` (90) and `qa_p1t05_probes.test.sql` (32) also pass unchanged. |
| Full suite green | `Files=18, Tests=3297, Result: PASS`. |
| A trigger stamps created_by on insert and updated_by on update from current_person_id() for authenticated callers, on every table that has them | Tests 24 to 28 (99 tables; trigger shape; first in order; function shape) and 30 to 43 (behaviour: insert, update, no-op, forge-only, upsert, definer call, people column grants; service_role and postgres untouched). All pass after; before, 25, 27, 30-36, 38, 39 and 43 fail. |
| (brief) created_by never changes on update for authenticated | Tests 32, 36, 38. |
| (brief) postgres and service_role values left alone | Tests 29, 40, 41, 42; live e2e fixture probe. |
| Check whether migrations can reverse supabase_admin's default privileges for anon in public; if not, keep 01_grants as the guard and say so | Cannot: `ERROR: 42501: permission denied to change default privileges` (exact output above, pinned by test 58). 01_grants unchanged and passing. |
| authenticated loses UPDATE (setval) on sequences in public, also by default | Tests 44 to 46, 48, 49 pass after and fail before. Tests 47 and 50: USAGE and nextval kept. |
| Every auth_hooks function revokes EXECUTE from PUBLIC explicitly, and a test pins it | Migration section 5 names all 13. Tests 51 to 56 pin the list, no PUBLIC EXECUTE, the only grant, and the no-op schema default, with the in-file control. |

## TODO(Q-xx) defaults used

None.

## Anything outside the write paths that is needed

- **LOG.md entry:** not in my write paths. The orchestrator should append it.
- **For P1-T04 and P1-T04b, which share the stack:**
  - A table they add with `created_by` or `updated_by` must end with `select audit.attach_all();`, which now also attaches `_stamp_actor`. Otherwise test 25 fails, and test 24 (count 99) needs updating.
  - No BEFORE trigger may write those two columns, and a trigger name sorting before `_stamp_actor` fails test 27.
  - A new `auth_hooks` function must revoke from PUBLIC itself, and be added to the list in test 51.

## Decisions for the orchestrator

1. **Item 5 cannot have a test that fails on the code before this change.** 13_auth_hook section 7 already runs `revoke all on all functions in schema auth_hooks from public, anon, authenticated, service_role`, so all 13 functions already had owner-only ACLs. My explicit list changes no ACL.
   - The gap the security note names is for functions added later. My pin catches it: the in-file control, tests 55 and 56, shows this.
   - A real fix at the source would be a **global** `alter default privileges for role postgres revoke execute on functions from public`. It reaches every schema, not just auth_hooks, and it would also apply to anything postgres creates (I did not check whether `supabase test db` creates pgTAP as postgres).
   - I did not do it. Yours to decide.
2. **The definer-call stamping** (session role setting `authenticated`) goes further than P1-T03's guards, which trust any `current_user` other than authenticated. I chose it so that P1-T04b's definer RPCs record the person who called them. The alternative is `current_user` only; then a definer RPC must set `updated_by` itself.
3. **Not stamped:** `updated_at` and `created_at`. P1-T03 security L1 also suggested `updated_at`, but it is not in this row. Today authenticated can still forge both on every table except `people`, which has no UPDATE grant on `created_at`. Today nothing at all sets `updated_at` on update.
4. **Left in place, outside this row:**
   - service_role keeps MAINTAIN and DELETE in public, and UPDATE on sequences;
   - authenticated keeps USAGE on `ad_metrics_daily_id_seq`. Nothing outside the sync jobs needs it, but nextval cannot reset the sequence.
5. **Extra tightening in `check_insert()`:** the owner's trigger path now refuses any action other than insert, update, delete and truncate. It cannot break current code: the audit triggers write only those, and `record_sign_in` goes through the event branch. If you want this row's scope only, drop that condition.

---

# P1-T05b build report, round 1b

The coordinator's decisions on round 1 (committed as `c4021a0`):
- items 1, 2, 4 and 5 accepted as built, and no global default-privilege revoke;
- stamping inside definer functions accepted;
- the trigger-path tightening kept;
- **new:** for signed-in callers, `created_at` and `updated_at` must be trustworthy too.

Round 1b does only that last part. The round 1 sections above are unchanged, except that their test numbers refer to the round 1 file (58 assertions). The file now has 55 assertions, numbered as below.

## Changed files (round 1b)

| File | What |
|---|---|
| `supabase/migrations/20261222173754_05b_hardening.sql` | Edited in place, since it is not merged yet (as P1-T03 did). Only the header line for item 3 and section 3 changed. Same trigger (`_stamp_actor`), same function names. Nothing renamed. |
| `supabase/tests/triggers/audit_hardening.test.sql` | Section 3 rewritten with the times added. Plan 58 → 55. |
| `orchestration/reports/P1-T05b-build.md` | This section. |
| `web/src/types/database.ts` | Unchanged: a fresh generation is byte-identical. |

## What was done (round 1b)

All four columns are handled in the same `_stamp_actor` trigger, which still fires first among the BEFORE ROW triggers, for the same callers as round 1. That means `current_user` authenticated, or the session's role setting authenticated, which covers definer RPCs a signed-in person calls. postgres and service_role keep the values they supply.

| | created_by | created_at | updated_by | updated_at |
|---|---|---|---|---|
| INSERT | `current_person_id()` | `now()` | `current_person_id()` | `now()` |
| UPDATE, something else changed | old value | old value | `current_person_id()` | `now()` |
| UPDATE, nothing else changed | old value | old value | old value | old value |

- **No-op rule:** the same rule as round 1's `updated_by`. All four columns are first set back to their old values, then `to_jsonb(new) <> to_jsonb(old)` decides; this is the audit trigger's own test. So a no-op update, or an update that only forges these columns, changes nothing and writes no audit row.
- **Which time:** `now()` is the transaction start time, the same value the column defaults use.
- **Coverage:**
  - `audit.stamp_columns()` now returns those of `created_at, created_by, updated_at, updated_by` that a table has, in name order. Those are the trigger arguments, and the function sets only the columns named.
  - `audit.attach_stamp_all()` attaches to every public table with any of the four. Today that is the same 99 tables, and each has all four; the other 14 tables have none of them.
  - `audit.attach_all()` still calls `attach_stamp_all()`, so a later migration ending with `select audit.attach_all();` stays covered.
- The migration's comment now records that definer RPCs do not set these columns themselves, per your decision 2.

## Check of the seed and existing tests (signed-in writes that set created_at or updated_at on purpose)

```
grep -n -i "created_at\|updated_at" supabase/tests (minus the generated schema test), supabase/seed.sql,
supabase/seed/reference.sql, web/e2e, web/src (minus types), supabase/functions
```

**None found.** The hits are all of these kinds:
- inserts into `auth.users`, `auth.identities`, `auth.sessions` and `auth.refresh_tokens`, made as postgres in `supabase/tests/auth/auth_hook.test.sql` (lines 46, 60, 69, 80, 81, 577, 587, 705) and in the e2e fixture (`web/e2e/f1-sign-in.spec.ts:307`). Those tables have no stamp trigger, and postgres is never stamped.
- the column-grant pin in `supabase/tests/rls/01_grants.test.sql:121-122`;
- `health_updated_at` in `seed.sql:100`, a different column, loaded by postgres.

The seed runs as postgres, so it is never stamped anyway.

I also did a read-only check of P1-T04's worktree (`admin_panel-p1-t04`, `a0347f5`), for the combined run at the second merge. Its tests set no `created_at` or `updated_at` as a signed-in user. They do set **`created_by`**, which round 1's stamp already affects, so this is not new in round 1b:
- `supabase/tests/rls/23_platform.test.sql:234`, "imports insert in HR's name: only HR", inserts `created_by = HR` as each of the 14 users. It expects 42501 from everyone but HR, because `imports_insert` checks `created_by = current_person_id()`.
- With the stamp, `created_by` becomes the caller before RLS checks the row. So Portal Admin, AM, TL and Sales Ops will get `1` instead of `42501`, and the row is stored in their own name, not HR's.
- The expectation becomes the same as the own-name insert on line 231: `42501 42501 42501 42501 42501 42501 1 1 1 42501 1 42501 42501 1`. That is the intended outcome, since nobody can file an import in someone else's name any more.
- It is the only P1-T04 policy that reads any of the four columns (`imports_select/insert/update`, `03_rls_platform.sql:50-57`).
- One line for whoever does the combined run; I did not touch that branch.

## Commands run and real output (round 1b)

Lock token `180847-73307529`, held 18:08:47Z to 18:11:36Z. Every database command went through `dblock.sh run`. Both resets ran from this worktree. Raw files are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\p1t05b\r1b_*`.

### Control: the new test file against round 1 code

The migration file was set to `git show c4021a0:` (the script printed `control migration = round 1 (c4021a0): identical`), then reset (18:08:53Z to 18:10:13Z, ending `Finished supabase db reset on branch p1-t05b.`), then:

```
supabase test db supabase/tests/triggers/audit_hardening.test.sql
# Failed test 25: "every such table has _stamp_actor with all its stamped columns as arguments (created_at, created_by, updated_at, updated_by)"
#         have: {access_grants,access_requests,...,work_sheet_rows,work_sheets}      (all 99: round 1 passes only created_by, updated_by)
#         want: {}
# Failed test 30: "authenticated insert: authors are the caller and times are now, whatever was sent"
#         have: am forged / am forged
#         want: am now / am now
# Failed test 31: "authenticated update: created_by and created_at never change; updated_by is the caller and updated_at now"
#         have: hr forged / am forged
#         want: hr past-c / am now
# Failed test 32: "the audit row's after image holds the stamped values"
#         have: hr forged / am forged
#         want: hr past-c / am now
# Failed test 33: "a no-op or forge-only update keeps all four (updated_by and updated_at move only on a real change)"
#         have: hr forged / founder forged
#         want: hr past-c / hr past-u
# Failed test 34: "a no-op or forge-only update by authenticated writes no audit row"
#         have: 585
#         want: 584
# Failed test 35: "authenticated upsert: creation columns kept, updated_by the caller, updated_at now"
#         have: hr forged / founder forged
#         want: hr past-c / founder now
# Failed test 36: "a definer function called by authenticated: the caller and now, not the values the function wrote"
#         have: hr forged / am forged
#         want: hr past-c / am now
# Failed test 40: "people insert by HR: HR and now, not the forged Founder and 2001"
#         have: hr forged / hr forged
#         want: hr now / hr now
  Failed tests:  25, 30-36, 40
Files=1, Tests=55
Result: FAIL
```

How to read the values: `hr`, `am` and `founder` are the seeded HR, Account Manager and Founder. `past-c` and `past-u` are the 2030 times postgres wrote, `forged` is the 2001 time a caller sent, and `now` is the transaction time.

The remaining assertions passed on round 1 code as well, as they should:
- section 3's structure and order pins (24, 26–28);
- postgres and service_role keep supplied values (29, 37, 38, 39);
- every other section (1–23, 41–55).

### After: round 1b migration restored and reset (18:10:20Z to 18:11:07Z)

```
Applying migration 20261222173754_05b_hardening.sql...
Finished supabase db reset on branch p1-t05b.

supabase test db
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
Files=18, Tests=3294, 15 wallclock secs
Result: PASS

supabase test db supabase/tests/triggers/audit_hardening.test.sql
All tests successful.
Files=1, Tests=55
Result: PASS

supabase gen types typescript --local  ->  types IDENTICAL (web/src/types/database.ts not rewritten)
python spec/spec.py  ->  ok: 113 tables, 1560 columns, ... 2476 schema tests; git status shows only the migration and the test file
```

That is 3239 existing assertions plus 55 new ones, all passing. No web file changed, so web lint, typecheck, unit tests and e2e were not run, for the same reasons as in round 1.

## Acceptance (round 1b)

| Coordinator's rule | Evidence |
|---|---|
| Insert: `created_at = now()`, and `updated_at = now()` where it exists | Test 30 (`am now / am now`); test 40 (people, `hr now / hr now`). |
| Update: `created_at` kept; `updated_at = now()` only when something else changed, with the same no-op rule as `updated_by` | Tests 31, 35, 36 (`hr past-c / … now`); tests 33 and 34 (no-op and forge-only: all four unchanged, no audit row). |
| postgres and service_role keep the values they supply | Tests 29, 37, 38, 39. |
| Same `_stamp_actor` trigger, still first; in `audit.attach_all()` | Tests 25 to 28; `attach_all()` calls `attach_stamp_all()`. |
| Tests with a control (fail before, pass after) | Control above: 25, 30–36 and 40 fail on `c4021a0`; all 55 pass after. |
| Seed and existing tests checked for signed-in writes of these columns | None found (above), plus the P1-T04 `created_by` note. |
| Rename nothing | Trigger, functions and test file keep their names. |

## TODO(Q-xx) defaults used

None.

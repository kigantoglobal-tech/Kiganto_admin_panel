# P1-T06r build report, round 1

Builder: db-engineer. Date: 2026-12-23 (database runs 20:09 to 20:13 UTC on 2026-12-22, under lock token `200905-1649122139`). Worktree `admin_panel-p1-t06r`, branch `p1-t06r`, from `p1-foundation` at `e1a5f6f`. Nothing is committed.

## Changed files

| File | Change |
|---|---|
| `supabase/migrations/20261222195930_13b_session_check.sql` | New, made with `supabase migration new 13b_session_check`. It runs `create or replace` on `public.current_person_id()` to add the session check, updates the function's comment, and restates its grants. |
| `supabase/tests/auth/session_check.test.sql` | New: 41 assertions. |
| `orchestration/reports/P1-T06r-build.md` | This report. |

These files are not changed:
- `13_auth_hook.sql` is not edited.
- No new `auth_hooks` function was added. P1-T05b's pinned list (13 functions) is therefore unchanged, and the approved edit to that list was not needed.
- No spec change and no new table or column.
- `web/src/types/database.ts`: the regenerated types are identical to the file (see below), so it is not rewritten.

## What was done (short)

`public.current_person_id()` is the function behind every RLS helper and policy, `my_role()`, `is_top()`, `in_line_of()` and `public.me()`. It now does this:

1. If `auth.uid()` is null, it returns null, as before.
2. If `request.jwt.claims` has a `session_id` key, the value must be a JSON string and a valid uuid (`pg_input_is_valid`, so no exception block and no subtransaction per call). Then `auth.sessions` must have that `id` (one primary-key lookup), with the same `user_id` as `auth.uid()` and `not_after` null or `> now()`. Otherwise the function returns null.
3. If the claims have no `session_id` key, nothing changes. Only the JWT secret can mint such a token, and the 18 other test files sign in that way.
4. Then, as before, it returns the person linked through `people.auth_user_id`, provided `auth_hooks.person_has_access()` is true.

Shape kept:
- plpgsql, stable, security definer, owner postgres.
- `search_path = public, pg_temp`, which P1-T02's `00_search_path` test pins. pg_catalog is still searched first, implicitly.
- Every name is qualified: `auth.uid`, `auth.sessions`, `public.people`, `auth_hooks.person_has_access`, and `pg_catalog.*` for functions, types and the jsonb operators.

Grants are exactly as before. They were checked before and after (output below).

Decision taken (please confirm): when a `session_id` key is present but is not a uuid string (JSON null, empty, a number, an array, junk), the function **returns null** (fail closed). Supabase Auth leaves the key out when it is empty (Go `omitempty`), so no real token has an empty `session_id`.

What it covers: PostgREST, Realtime postgres_changes RLS and Storage all set `request.jwt.claims`, so all three now refuse a token whose session is gone. The `revoke-sessions` edge function checks its caller with `my_role()` under the caller's JWT, so it now refuses a signed-out HR token as well (401).

## Commands run and real output

PATH as given in the task. Every database or API command ran through `bash $S/dblock.sh run 200905-1649122139 ...`.

### 1. Reset up to P1-T05b (my migration skipped), from this worktree

`supabase db reset --last 1` (43 s):
```
Target: local stack (127.0.0.1:54322)
Resetting local database to version: 20261222173754
...
Applying migration 20261222150000_13_auth_hook.sql...
Applying migration 20261222173754_05b_hardening.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Restarting containers...
Finished supabase db reset on branch p1-t06r.
{"version":"20261222173754","message":"Reset local database.","target":{"kind":"local","host":"127.0.0.1","port":54322}}
```

### 2. Grants and shape BEFORE (old code)
```
         fn          |                                 proacl                                 | definer | volatility |            proconfig            |  owner   | lanname
---------------------+------------------------------------------------------------------------+---------+------------+---------------------------------+----------+---------
 current_person_id() | {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres} | t       | s          | {"search_path=public, pg_temp"} | postgres | plpgsql
        role         | can_execute
 anon                | f
 authenticated       | t
 service_role        | t
 supabase_auth_admin | f
 authenticator       | f
 public_execute_entries = 0      auth_hooks_functions = 13
 latest migration: 20261222173754 05b_hardening
```

### 3. Control run: the new test file against the OLD code

`supabase test db supabase/tests/auth/session_check.test.sql`:
```
# Failed test 3: "a token with a session_id: one scan of auth.sessions' primary key and no sequential scan"
#         have: {0,0}
#         want: {0,1}
# Failed test 11: "signed out: the old token reads nothing (no person, no me(), no role, no brands)"
#         have: person=a0000000-0000-4000-8000-000000000008 me=a0000000-0000-4000-8000-000000000008 role=account_manager brands=4
#         want: person=null me=null role=null brands=0
# Failed test 12: "signed out: me() is null"
#         have: {"role": "account_manager", "unit": {...}, "grants": [], "person": {"id": "a0000000-0000-4000-8000-000000000008", ...}, ...}
#         want: NULL
# Failed test 13: "signed out: brand count is 0"
#         have: 4
#         want: 0
# Failed test 16: "signed out everywhere: the second device's token reads nothing"            (have: the AM, brands=4)
# Failed test 17: "signed out everywhere: the newest token reads nothing"                     (have: the AM, brands=4)
# Failed test 19: "not_after in the past: nothing"                                           (have: the AM, brands=4)
# Failed test 20: "not_after exactly now: nothing (it must be in the future)"                 (have: the AM, brands=4)
# Failed test 22: "the account manager's sub with the founder's live session: nothing"        (have: the AM, brands=4)
# Failed test 23: "the founder's sub with the account manager's live session: nothing (no step up to the founder)"
#         have: person=a0000000-0000-4000-8000-000000000001 me=a0000000-0000-4000-8000-000000000001 role=founder brands=6
# Failed test 24: "a session_id that no session has: nothing"                                (have: the AM, brands=4)
# Failed test 27: "session_id not a uuid: nothing"                                           (have: the AM, brands=4)
# Failed test 28: "session_id empty: nothing"                                                (have: the AM, brands=4)
# Failed test 29: "session_id JSON null: nothing (the key is there, so it must name a live session)"
# Failed test 30: "session_id not a string: nothing"                                         (have: the AM, brands=4)
# Failed test 38: "exit_on moved forward: the token whose session the sweep ended still reads nothing"
#         have: person=5e550000-0000-4000-8000-000000000001 me=5e550000-0000-4000-8000-000000000001 role=employee brands=0
# Failed test 39: "re-hired: the token whose session the sweep ended still reads nothing"
#         have: person=5e550000-0000-4000-8000-000000000002 ... role=employee brands=0
# Failed test 41: "exit then re-hire: the token from before the exit reads nothing"
#         have: person=5e550000-0000-4000-8000-000000000001 ... role=employee brands=0
# Looks like you failed 18 tests of 41
  Failed tests:  3, 11-13, 16-17, 19-20, 22-24, 27-30, 38-39, 41
Files=1, Tests=41,  2 wallclock secs
Result: FAIL
```
I shortened the repeated `have:` lines. Every one reads `person=a0000000-...-08 me=a0000000-...-08 role=account_manager brands=4` where marked "the AM". The full output is in the scratchpad file `out_control_test.txt`.

The 23 assertions that pass on the old code check behaviour that must not change: shape and grants, live sessions read as today, no `session_id` reads as today, no claims means nothing, the access rule still refuses exited people, and the sweep deletes the rows. They pass both before and after by design.

### 4. API control: sign-out on the OLD code

This uses a Node script in the scratchpad (`api_demo.mjs`). It takes the API URL and publishable key from `supabase status -o json` and prints neither. The password is random and never printed. The steps:
1. The local test sign-in path: `POST /auth/v1/signup`, then the password grant, for the seeded fictional AM `harish.test@kigantoglobal.test`.
2. A verified Google identity for the account's own address, added with psql, as `web/e2e/f1-sign-in.spec.ts` does. The linking trigger then links the person.
3. PostgREST, then `/auth/v1/logout`, then PostgREST again with the same access token.
4. Cleanup: the person is unlinked and the account removed.

```
[old-code]   706 ms POST /auth/v1/signup 200
[old-code]   955 ms POST /auth/v1/token?grant_type=password 200
[old-code]   957 ms access token claims: aal,amr,app_metadata,aud,email,exp,iat,is_anonymous,iss,phone,role,session_id,sub,user_metadata | session_id present: true | exp in 3600 s
[old-code]   957 ms auth.sessions row for the token's session_id: 1
[old-code]  1932 ms people.auth_user_id linked to the token's sub: t
[old-code]  3020 ms before sign-out: GET /rest/v1/brands?select=id -> 200, rows: 4
[old-code]  3020 ms before sign-out: POST /rest/v1/rpc/me -> 200, body: person a0000000-0000-4000-8000-000000000008 role account_manager
[old-code]  3039 ms POST /auth/v1/logout?scope=local -> 204
[old-code]  3039 ms auth.sessions rows for that session_id now: 0
[old-code]  3577 ms after sign-out (same access token): GET /rest/v1/brands?select=id -> 200, rows: 4
[old-code]  3577 ms after sign-out (same access token): POST /rest/v1/rpc/me -> 200, body: person a0000000-0000-4000-8000-000000000008 role account_manager
[old-code]         538 ms between the logout response and the end of the second read; token still unexpired: true
[old-code]  3584 ms GET /auth/v1/user with the same token -> 403 session_not_found
[old-code]  3983 ms cleanup: account removed, person unlinked
```
This reproduces the QA finding: GoTrue already refuses the token (`session_not_found`), but the database still serves data to it.

### 5. Apply the migration and check the grants AFTER

`supabase migration up`:
```
Applying migration 20261222195930_13b_session_check.sql...
{"applied":["...\\supabase\\migrations\\20261222195930_13b_session_check.sql"],"message":"Migrations applied",...}
```
Shape and grants after, identical to the before output:
```
 current_person_id() | {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres} | t | s | {"search_path=public, pg_temp"} | postgres | plpgsql
 anon f | authenticated t | service_role t | supabase_auth_admin f | authenticator f
 public_execute_entries = 0      auth_hooks_functions = 13
 latest migration: 20261222195930 13b_session_check
```

### 6. The new test file on the NEW code
```
/Users/ADMIN/Downloads/admin_panel-p1-t06r/supabase/tests/auth/session_check.test.sql .. ok
All tests successful.
Files=1, Tests=41,  1 wallclock secs
Result: PASS
```

### 7. API: sign-out on the NEW code (same script)
```
[new-code]   307 ms POST /auth/v1/signup 200
[new-code]   398 ms POST /auth/v1/token?grant_type=password 200
[new-code]   398 ms access token claims: aal,amr,app_metadata,aud,email,exp,iat,is_anonymous,iss,phone,role,session_id,sub,user_metadata | session_id present: true | exp in 3600 s
[new-code]   398 ms auth.sessions row for the token's session_id: 1
[new-code]   741 ms people.auth_user_id linked to the token's sub: t
[new-code]   956 ms before sign-out: GET /rest/v1/brands?select=id -> 200, rows: 4
[new-code]   956 ms before sign-out: POST /rest/v1/rpc/me -> 200, body: person a0000000-0000-4000-8000-000000000008 role account_manager
[new-code]   967 ms POST /auth/v1/logout?scope=local -> 204
[new-code]   967 ms auth.sessions rows for that session_id now: 0
[new-code]  1130 ms after sign-out (same access token): GET /rest/v1/brands?select=id -> 200, rows: 0
[new-code]  1130 ms after sign-out (same access token): POST /rest/v1/rpc/me -> 200, body: null
[new-code]         163 ms between the logout response and the end of the second read; token still unexpired: true
[new-code]  1137 ms GET /auth/v1/user with the same token -> 403 session_not_found
[new-code]  1307 ms cleanup: account removed, person unlinked
```
The token is still valid for about an hour, yet it reads `[]` and gets `me() = null` 163 ms after sign-out.

### 8. Cost and plan (rolled-back transaction; scratchpad `bench.sql`)

Each run makes 50,000 calls, as postgres, with the AM linked:
```
 new code, token with session_id    | 50000 calls, 50000 person ids, 141.18 us per call
 new code, token without session_id | 50000 calls, 50000 person ids, 132.26 us per call
 old code (13_auth_hook), token with session_id | 50000 calls, 50000 person ids, 119.67 us per call
```
The check adds about 21 µs per call (about 18%). Most of the existing 120 µs is the access rule (`work.local_date` and settings).

The check's query on the live table:
```
 Index Scan using sessions_pkey on sessions s  (cost=0.28..8.30 rows=1 width=4)
   Index Cond: (id = '00000000-0000-4000-8000-000000000000'::uuid)
   Filter: ((user_id = '00000000-0000-4000-8000-000000000000'::uuid) AND ((not_after IS NULL) OR (not_after > now())))
 sessions_primary_key = auth.sessions_pkey, indkey 1 (id)
```
Test 3 pins this from inside the function: one call with a `session_id` makes exactly one scan of `sessions_pkey` and no sequential scan (`pg_stat_get_xact_numscans`). The file first fills `auth.sessions` with 2,000 rows, because on a near-empty table any planner prefers a sequential scan.

### 9. Clean full reset and the full suite

`supabase db reset`:
```
Applying migration 20261222125112_00_core_schema.sql...
... (01_helpers, 05_audit, 02_rls_helpers, 03_rls_org, 03_rls_clients, 03_rls_catalogue, 03_rls_sales, 03_rls_billing, 04_views)
Applying migration 20261222150000_13_auth_hook.sql...
Applying migration 20261222173754_05b_hardening.sql...
Applying migration 20261222195930_13b_session_check.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Restarting containers...
Finished supabase db reset on branch p1-t06r.
```
`supabase test db`:
```
.../auth/auth_hook.test.sql ............ ok
.../auth/session_check.test.sql ........ ok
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
Files=19, Tests=3335, 20 wallclock secs
Result: PASS
```

### 10. Types, spec check, auth health
- `supabase gen types typescript --local` (to a scratch file) and `web/src/types/database.ts`: both 4785 lines; `diff` (CR stripped) prints `types: identical`. Not rewritten.
- `python spec/spec.py`: `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`. `git status --short` afterwards shows only my two new files (no generated diff).
- `GET /auth/v1/health`: `auth health 200`. Lock released at 20:13:07Z, held about 4 minutes. No stop or start was needed: the running stack already had the hook config. The shared database is left reset from this worktree (all migrations including 13b, plus the seed).

### Not run
`pnpm -C web lint | typecheck | test | e2e`: this worktree has no `node_modules`, and installing them needs the network. No file under `web/` changed, and the types are identical.

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| After sign-out (session row gone) the old access token reads nothing through RLS and `me()` returns null, within the same second, through SQL | Tests 11 to 13 (and 16, 17 for sign-out everywhere): view `person=null me=null role=null brands=0`, `me()` null, brand count 0. All fail on the old code (§3) and pass on the new (§6). |
| ... through the API | §7: after `POST /auth/v1/logout` 204, the same unexpired token gets `GET /rest/v1/brands` 200 with 0 rows and `rpc/me` 200 `null`, 163 ms later. Control §4 on the old code: 4 rows and the person. |
| ... after revoke-sessions | Tests 34 to 41. `revoke_exited_sessions()` ends the session of X (exit_on passed) and of Y (exited). Their old tokens read nothing, and still read nothing after access comes back (exit_on moved forward, re-hire, exit then re-hire). Tests 38, 39 and 41 fail on the old code. Tests 34 to 37 pass before as well, because the access rule already refused those people and the sweep already deleted the rows; the new part is that an ended session stays ended. Sign-out everywhere (`delete ... where user_id`, as the admin API's global logout does): tests 16 and 17. |
| A session with `not_after` in the past gives nothing | Tests 19 (past) and 20 (exactly now) fail before and pass after. Test 21 (future) reads as today. |
| A `session_id` belonging to another user gives nothing | Tests 22 and 23 (in both directions: no step up from the AM's session to the founder) and test 24 (a session id that no session has) fail before and pass after. |
| A token with a live session is unaffected | Tests 7 to 9, 14, 15, 18, 21, 25, 33 and 40: identical `person / me / role / brand count` to the baseline. |
| Tokens without `session_id` behave as today | Test 26 (reads as today even with no session left), test 31 (no sub), test 32 (no claims). The other 18 test files (3,294 assertions) all sign in without a `session_id` and pass unchanged (§9). |
| The check is a primary-key lookup | Test 3: one `sessions_pkey` scan, 0 sequential scans. Test 4: no `auth.sessions` access without a `session_id`. The EXPLAIN in §8 shows `Index Scan using sessions_pkey` with `Index Cond: (id = ...)`. |
| SECURITY DEFINER, pinned search_path, qualified names, grants unchanged | Test 1 (exact ACL) and test 2 (plpgsql, definer, stable, owner postgres, `search_path=public, pg_temp`). §2 and §5 show the ACL identical before and after. |
| Full suite green on a clean reset | §9: 19 files, 3335 tests, PASS. |
| Types regenerated if anything changes; spec check | §10: types identical; spec check clean. |
| The shell (P1-T08 `requireMe`) sends such a caller away | **Not shown here**: P1-T08 round 2 is not on this branch. I read (without changing) `admin_panel-p1-t08/web/src/lib/auth/require-me.ts`: it redirects whenever `getMe()` is null, to `/no-access` when `getClaims()` still accepts the token, otherwise to `/login`. §7 shows that `rpc/me` now returns `null` for the signed-out token, so that redirect happens. P1-T08's QA should confirm it end to end once both are merged. |
| LOG records that the 1-hour access-token gap noted in P1-T06 is closed | LOG.md is not in my write paths: the orchestrator should add that line. |

Test numbers: 1 and 2 shape; 3 and 4 primary key; 5 to 9 baseline and live sessions; 10 to 18 sign-out (10 is the refresh-token cascade check); 19 to 21 not_after; 22 to 25 another user; 26 to 33 no or invalid `session_id`; 34 to 41 sweep and re-access.

## TODO(Q-xx) defaults used

None.

## Anything outside the write paths that is needed

- LOG.md line (orchestrator): the P1-T06 one-hour access-token gap is closed by P1-T06r.
- Nothing else. The approved P1-T05b list edit was not needed, because no `auth_hooks` function was added.

## Notes for QA and security

- A `session_id` that is present but not a valid uuid string returns null (fail closed). See the decision above.
- The check binds the session to `auth.uid()`, the same uid the function uses, which reads the legacy `request.jwt.claim.sub` first. Only `request.jwt.claims` is read for the `session_id`, which is where PostgREST 12+, Realtime and Storage put the whole token.
- What is not checked: inactivity timeout and `refreshed_at`. Supabase Auth enforces those at refresh time, and `sessions.timebox` and `inactivity_timeout` are off in config.jsonc. A `timebox` would set `not_after`, which is checked.
- Cost: about 21 µs per call (§8). The policies wrap the call as `(select public.current_person_id())` where they can, but the helpers call it per row. The P1-T08 security L-2 re-timing after P1-T04 will include this cost.
- Scratchpad evidence files, under `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\p1t06r\`: `out_*.txt`, `api_demo.mjs`, `bench.sql`, `acl.sql`.

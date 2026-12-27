# P1-T06s build report, round 1

Builder: db-engineer. Date: 2026-12-23. The database work ran from 22:14:31 to 22:18:50 UTC on 2026-12-22, under lock token `221431-1456719173`.

Worktree `admin_panel-p1-t06s`, branch `p1-t06s`, made from `p1-foundation` at `332975f` with `core.autocrlf false`. Nothing is committed.

Source: P1-T06r security L-1. A ban made through the Auth admin API or dashboard, outside the exit flow, leaves the session row in place. Before this change, the banned user's unexpired token kept reading data for up to an hour.

## Changed files

| File | Change |
|---|---|
| `supabase/migrations/20261222220622_13c_ban_check.sql` | New, from `supabase migration new 13c_ban_check`. It does `create or replace` of `public.current_person_id()`: the 13b body plus a ban check. It also updates the comment and restates the grants. |
| `supabase/tests/auth/ban_check.test.sql` | New: 29 assertions. |
| `orchestration/reports/P1-T06s-build.md` | This report. |

- `13_auth_hook.sql` and `13b_session_check.sql` are not edited.
- No `auth_hooks` function is added, so P1-T05b's pinned list is unchanged.
- No spec change.
- `web/src/types/database.ts` regenerates identically (see below), so it was not rewritten.

## What was done (short)

`current_person_id()` keeps everything from 13b: the `session_id` check against `auth.sessions`, then the linked person with `auth_hooks.person_has_access()`. Its last query now also requires:

```sql
and not exists (select 1 from auth.users u
                where u.id = v_user                    -- primary key lookup
                  and u.banned_until > pg_catalog.now())
```

How the check behaves:
- **Ban rule.** A ban counts while `now < banned_until`, which is how Supabase Auth reads it. An expired ban reads as before, and so does a lifted one (`ban_duration: "none"` sets `banned_until` to null).
- **Tokens without a session_id.** The check applies to them as well.
- **One lookup.** 13b does not read `auth.users`, so the check could not be folded into 13b's query. It is folded into the function's existing last query instead, as one equality on `auth.users_pkey`. It depends only on `auth.uid()`, so the planner runs it once as an InitPlan gate before `people` is read (plan below).
- **NOT EXISTS was chosen on purpose.** A sub with no `auth.users` row counts as not banned and reads as before. Supabase Auth only issues tokens for existing users. Deleting a user deletes its sessions, so its session-bound tokens already fail 13b. The other 19 test files link people to fictional auth ids that have no `auth.users` row, and they rely on this.

Shape kept:
- plpgsql, stable, security definer, owner postgres;
- `search_path = public, pg_temp`;
- every name qualified.

The grants are identical before and after (output below).

**Behaviour change to note.** A re-hired person whose exit ban (100 years, set by the exit trigger) has not been lifted now reads nothing, even with a token that has no `session_id`. Supabase Auth already refuses that person's sign-in. P5-T03's runbook lifts the ban by hand. This is tested in both directions: tests 28 and 29.

## Commands run and real output

PATH as given in the task. Every database or API command ran through `bash $S/dblock.sh run 221431-1456719173 ...`. There was no stop and no start.

### 1. Reset to 13b (my migration skipped)

`supabase db reset --last 1`:
```
Resetting local database to version: 20261222195930
Applying migration 20261222125112_00_core_schema.sql...
... (01_helpers to 05b_hardening)
Applying migration 20261222195930_13b_session_check.sql...
Finished supabase db reset on branch p1-t06s.
{"version":"20261222195930","message":"Reset local database.","target":{"kind":"local","host":"127.0.0.1","port":54322}}
```

### 2. Grants and shape BEFORE (13b)
```
 current_person_id() | {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres} | t | s | {"search_path=public, pg_temp"} | postgres | plpgsql
 anon f | authenticated t | service_role t | supabase_auth_admin f | authenticator f
 public_execute_entries = 0      auth_hooks_functions = 13
 latest migrations: 20261222195930 13b_session_check, 20261222173754 05b_hardening
```

### 3. Control run: the new test file against 13b

`supabase test db supabase/tests/auth/ban_check.test.sql`:
```
# Failed test 3: "a token without session_id: one auth.users primary-key scan, no sequential scan, auth.sessions not read"
#         have: {0,0,0,0}
#         want: {0,0,0,1}
# Failed test 4: "a token with a session_id: one primary-key scan each of auth.sessions and auth.users, no sequential scan"
#         have: {0,1,0,0}
#         want: {0,1,0,1}
# Failed test 10: "banned for 24 hours, live session: the token reads nothing (no person, no me(), no role, no brands)"
#         have: person=a0000000-0000-4000-8000-000000000008 me=a0000000-0000-4000-8000-000000000008 role=account_manager brands=4
#         want: person=null me=null role=null brands=0
# Failed test 11: "banned: me() is null"
#         have: {"role": "account_manager", ..., "person": {"id": "a0000000-0000-4000-8000-000000000008", ...}, ...}
#         want: NULL
# Failed test 12: "banned: brand count is 0"
#         have: 4
#         want: 0
# Failed test 13: "banned, token without session_id: nothing"                 (have: the AM, brands=4)
# Failed test 14: "banned, token without session_id: me() is null"            (have: the AM's me() object)
# Failed test 15: "banned for one more second: nothing"                       (have: the AM, brands=4)
# Failed test 16: "banned for 100 years (876000h): nothing"                   (have: the AM, brands=4)
# Failed test 21: "banned again: nothing"                                     (have: the AM, brands=4)
# Failed test 23: "the founder banned: the founder's token reads nothing"
#         have: person=a0000000-0000-4000-8000-000000000001 me=a0000000-0000-4000-8000-000000000001 role=founder brands=6
# Failed test 28: "re-hired with the exit ban still on the account: nothing, even with a token without session_id"
#         have: person=a0000000-0000-4000-8000-000000000010 me=a0000000-0000-4000-8000-000000000010 role=employee brands=3
# Looks like you failed 12 tests of 29
  Failed tests:  3-4, 10-16, 21, 23, 28
Files=1, Tests=29,  1 wallclock secs
Result: FAIL
```
Rows marked "(have: ...)" are shortened; the full output is in the scratchpad file `out_control_test.txt`.

The 17 assertions that pass on 13b check things that must not change: shape and grants, the no-ban views, an expired or lifted ban, another user's ban leaving the account manager alone, a sub with no `auth.users` row, the session row still existing while banned, the exit trigger's ban, and a re-hire with the ban lifted.

### 4. API control on 13b

This is a Node script in the scratchpad (`ban_demo.mjs`):
- The publishable and service keys come from `supabase status -o json` and are never printed. The password is random and never printed.
- It uses the test sign-in path (sign-up and password grant) for the seeded fictional AM, `harish.test@kigantoglobal.test`, linked by a verified Google identity as `web/e2e/f1-sign-in.spec.ts` does.
- It bans and unbans through `PUT /auth/v1/admin/users/{id}` with the service key.
- It removes the account with `DELETE /auth/v1/admin/users/{id}` after unlinking the person.

```
[old-13b]   448 ms POST /auth/v1/signup 200
[old-13b]   580 ms POST /auth/v1/token?grant_type=password 200
[old-13b]   582 ms session_id present: true | exp in 3600 s
[old-13b]   776 ms people.auth_user_id linked to the token's sub: t
[old-13b]  1019 ms before the ban: GET /rest/v1/brands?select=id -> 200, rows: 4
[old-13b]  1019 ms before the ban: POST /rest/v1/rpc/me -> 200, body: person a0000000-0000-4000-8000-000000000008 role account_manager
[old-13b]  1038 ms PUT /auth/v1/admin/users/{id} {"ban_duration":"24h"} (service key) -> 200 | banned_until set: true
[old-13b]  1038 ms auth.sessions rows for the token's session_id: 1 | banned now (banned_until > now()): t
[old-13b]  1497 ms banned (same access token): GET /rest/v1/brands?select=id -> 200, rows: 4
[old-13b]  1497 ms banned (same access token): POST /rest/v1/rpc/me -> 200, body: person a0000000-0000-4000-8000-000000000008 role account_manager
[old-13b]  1505 ms GET /auth/v1/user with the same token -> 403 user_banned
[old-13b]  1520 ms PUT /auth/v1/admin/users/{id} {"ban_duration":"none"} (service key) -> 200 | banned_until set: false
[old-13b]  1520 ms auth.sessions rows for the token's session_id: 1 | banned now (banned_until > now()): f
[old-13b]  1855 ms ban lifted (same access token): GET /rest/v1/brands?select=id -> 200, rows: 4
[old-13b]  1856 ms ban lifted (same access token): POST /rest/v1/rpc/me -> 200, body: person a0000000-0000-4000-8000-000000000008 role account_manager
[old-13b]         token still unexpired at the end: true
[old-13b]  2062 ms DELETE /auth/v1/admin/users/{id} (service key) -> 200 | auth.users rows left for the address: 0 | person linked: f
```
This reproduces L-1. GoTrue says `user_banned` and keeps the session row, but the database still serves data to the banned user.

### 5. Apply the migration and check the grants AFTER

`supabase migration up`:
```
Applying migration 20261222220622_13c_ban_check.sql...
{"applied":["...\\supabase\\migrations\\20261222220622_13c_ban_check.sql"],"message":"Migrations applied",...}
```
```
 current_person_id() | {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres} | t | s | {"search_path=public, pg_temp"} | postgres | plpgsql
 anon f | authenticated t | service_role t | supabase_auth_admin f | authenticator f
 public_execute_entries = 0      auth_hooks_functions = 13
 latest migrations: 20261222220622 13c_ban_check, 20261222195930 13b_session_check
```
These are identical to the before output.

### 6. The new test file on 13c
```
/Users/ADMIN/Downloads/admin_panel-p1-t06s/supabase/tests/auth/ban_check.test.sql .. ok
All tests successful.
Files=1, Tests=29,  0 wallclock secs
Result: PASS
```

### 7. API on 13c (same script)
```
[new-13c]   351 ms POST /auth/v1/signup 200
[new-13c]   444 ms POST /auth/v1/token?grant_type=password 200
[new-13c]   444 ms session_id present: true | exp in 3600 s
[new-13c]   628 ms people.auth_user_id linked to the token's sub: t
[new-13c]   919 ms before the ban: GET /rest/v1/brands?select=id -> 200, rows: 4
[new-13c]   919 ms before the ban: POST /rest/v1/rpc/me -> 200, body: person a0000000-0000-4000-8000-000000000008 role account_manager
[new-13c]   939 ms PUT /auth/v1/admin/users/{id} {"ban_duration":"24h"} (service key) -> 200 | banned_until set: true
[new-13c]   939 ms auth.sessions rows for the token's session_id: 1 | banned now (banned_until > now()): t
[new-13c]  1265 ms banned (same access token): GET /rest/v1/brands?select=id -> 200, rows: 0
[new-13c]  1265 ms banned (same access token): POST /rest/v1/rpc/me -> 200, body: null
[new-13c]  1271 ms GET /auth/v1/user with the same token -> 403 user_banned
[new-13c]  1282 ms PUT /auth/v1/admin/users/{id} {"ban_duration":"none"} (service key) -> 200 | banned_until set: false
[new-13c]  1282 ms auth.sessions rows for the token's session_id: 1 | banned now (banned_until > now()): f
[new-13c]  1623 ms ban lifted (same access token): GET /rest/v1/brands?select=id -> 200, rows: 4
[new-13c]  1623 ms ban lifted (same access token): POST /rest/v1/rpc/me -> 200, body: person a0000000-0000-4000-8000-000000000008 role account_manager
[new-13c]         token still unexpired at the end: true
[new-13c]  1809 ms DELETE /auth/v1/admin/users/{id} (service key) -> 200 | auth.users rows left for the address: 0 | person linked: f
```
While the ban holds, the banned user's unexpired token reads 0 rows and gets `me` null. Once the ban is lifted, the same token reads again. The account was removed afterwards: 0 `auth.users` rows remain and the person is unlinked.

### 8. Cost and plan (rolled-back transaction; scratchpad `bench.sql` and `bench2.sql`)

Each run makes 50,000 calls as postgres, with the AM linked to a real `auth.users` row and session. First run (`bench.sql`):
```
 13c (new), token with session_id    | 169.67 us per call
 13c (new), token without session_id | 212.02 us per call
 13b (old), token with session_id    | 141.51 us per call
 13b (old), token without session_id | 118.45 us per call
```
The no-session path came out slower than the session path in this run, which cannot be right. I re-ran it with the order reversed and each case twice (`bench2.sql`):
```
 13c (new), token without session_id        | 132.32 us per call
 13c (new), token with session_id           | 155.08 us per call
 13c (new), token without session_id, again | 129.15 us per call
 13c (new), token with session_id, again    | 154.44 us per call
 13b (old), token without session_id        | 123.65 us per call
 13b (old), token with session_id           | 139.18 us per call
 13b (old), token without session_id, again | 127.08 us per call
 13b (old), token with session_id, again    | 158.46 us per call
```
The first run was disturbed: other agents share the machine. In the second run the ban check costs about 5 to 15 µs per call, which is about the run-to-run noise (13b's own session case varies from 139 to 158 µs).

The plan of 13c's last query, as a generic plan with the uid as a parameter, as in the function:
```
 Result  (cost=8.44..16.70 rows=1 width=16)
   One-Time Filter: (NOT (InitPlan 1).col1)
   InitPlan 1
     ->  Index Scan using users_pkey on users u  (cost=0.27..8.29 rows=1 width=0)
           Index Cond: (id = $1)
           Filter: (banned_until > now())
   ->  Index Scan using people_auth_user_id_key on people p  (cost=8.44..16.70 rows=1 width=16)
         Index Cond: (auth_user_id = $1)
         Filter: auth_hooks.person_has_access(id)
 users_primary_key = auth.users_pkey
```
Tests 3 and 4 pin this from inside the function: exactly one `auth.users_pkey` scan per call, with no sequential scan of `auth.users` or `auth.sessions`, plus 13b's one `sessions_pkey` scan when the token has a `session_id`. The test file first adds 2,000 accounts and 2,000 sessions, so neither table is near-empty when the queries are first planned.

### 9. Clean full reset and the full suite

`supabase db reset`:
```
Applying migration 20261222125112_00_core_schema.sql...
... (01_helpers to 13_auth_hook, 05b_hardening)
Applying migration 20261222195930_13b_session_check.sql...
Applying migration 20261222220622_13c_ban_check.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Finished supabase db reset on branch p1-t06s.
```
`supabase test db`:
```
.../auth/auth_hook.test.sql ............ ok
.../auth/ban_check.test.sql ............ ok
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
Files=20, Tests=3364, 15 wallclock secs
Result: PASS
```
That is 3335 before this task plus the 29 new assertions.

### 10. Types, spec check, auth health
- `supabase gen types typescript --local`, written to a scratch file: 4785 lines, and `diff` against `web/src/types/database.ts` (CR stripped) says `types: identical`. Not rewritten.
- `python spec/spec.py`: `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`. `git status --short` shows only my new files.
- `GET /auth/v1/health`: `auth health 200`.
- The lock was released at 22:18:50Z after about 4.3 minutes. The shared database is left reset from this worktree, with every migration including 13c, and the seed.

### Not run
`pnpm -C web lint | typecheck | test | e2e`. The worktree has no `node_modules`, and installing them needs the network. No `web/` file changed and the types are identical.

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| A banned user's unexpired token reads nothing and `me()` is null, through SQL | Tests 10 to 16 and 21: the view is `person=null me=null role=null brands=0`, `me()` is null and the brand count is 0, for a 24-hour, a 1-second and a 100-year ban, with and without a `session_id`. All of them fail on 13b (§3) and pass on 13c (§6). |
| ... through the API | §7: after the admin-API ban (200) the same unexpired token gets `GET /rest/v1/brands` 200 with 0 rows and `rpc/me` 200 `null`. In the control on 13b (§4) it got 4 rows and the person. |
| A token without a session_id for a banned user reads nothing | Tests 13, 14 and 28, all failing on 13b. |
| Ban expired: as before | Test 18 (expired a second ago, live session), test 19 (expired, no session_id), test 20 (`banned_until` exactly now). |
| No ban, or the ban lifted: as before | Tests 5 to 8 (no ban, with and without a session_id), test 22 (lifted), §7 (lifted through the API: 4 rows again), test 29 (re-hired, ban lifted). |
| An unbanned user is unaffected by another's ban | Test 17 (the founder untouched while the AM is banned) and test 24 (the AM untouched while the founder is banned). Test 23 (the founder banned reads nothing) fails on 13b. |
| One primary-key lookup | Tests 3 and 4 (pg_stat counts) and the plan in §8: `Index Scan using users_pkey`, `Index Cond: (id = $1)`, as a one-time InitPlan. |
| Grants, owner, definer, stable and search_path exactly as they were | Tests 1 and 2, and §2 and §5 show identical output. |
| Full suite green on a clean reset | §9: 20 files, 3364 tests, PASS. |
| Types if needed; spec check | §10: types identical; the spec check is clean. |

Test numbers (the file's own order):
- 1 and 2: shape and grants
- 3 and 4: primary-key scans
- 5 to 8: no ban
- 9 to 17: banned (9 checks the session row survives; 17 is the founder being untouched)
- 18 to 22: expired a second ago, expired without a session_id, exactly now, banned again, lifted
- 23 to 25: the founder's ban, the AM unaffected, a sub with no `auth.users` row
- 26 to 29: the exit ban and a re-hire

The 12 that fail on 13b are 3, 4, 10 to 16, 21, 23 and 28 (§3).

## TODO(Q-xx) defaults used

None.

## Anything outside the write paths that is needed

- A LOG.md line (for the orchestrator): P1-T06s closes P1-T06r security L-1.
- A note for P5-T03's runbook: a re-hire must lift the exit ban (`ban_duration: "none"`). Until then, the database refuses the person as well as Supabase Auth.
- L-2 from the P1-T06r security review is not in scope and is not addressed. In that case refresh-token reuse detection revokes the tokens but keeps the session.

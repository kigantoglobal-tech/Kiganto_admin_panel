# P1-T04p security review

Reviewer: security-reviewer. Worktree `admin_panel-p1-t04p`, branch `p1-t04p`, head `69a3ffb`, diff `git diff 88a45d5...HEAD`
(6 files: `supabase/migrations/20261223022442_02c_rls_perf.sql`, `supabase/tests/rls/90_perf.test.sql`,
`supabase/tests/rls/24_security_r2.test.sql` (one line), `supabase/perf/90_perf_timing.sql`, `scripts/perf.sh` and the build
report). I read `.claude/agents/security-reviewer.md`, `CLAUDE.md`, the BUILD_PLAN row for P1-T04p, `P1-T04-security.md`
(H-2 and the parity sweep that closed it) and `P1-T08-security.md` (L-2 and search_records).

## Verdict

There are no High or Medium findings. Who sees what has not changed:
- An independent before/after comparison over a randomized fictional fixture gives the same visible rows (§3):
  - brands, projects and opportunities: all 56 callers;
  - audit_log: all 56 callers, apart from 2 rows my own setup step wrote;
  - tasks: 6 callers, the most base could finish.
- The fixture has 54 people, 60 delegations, 107 grants, memberships, contracts, 30 projects and 440 tasks.
- The seven `private.reach_*` functions can stay executable by `authenticated` (§1).
- Reading `current_person_id()` once per statement changes no answer. The session (13b), ban (13c) and exit checks
  still decide every rebuilt policy (§2).

| # | Rating | Finding | One-line fix |
|---|---|---|---|
| L-1 | Low | Timing shows whether a row exists on equality lookups (`id`, `key`, `slug`). A hidden row costs the caller's whole reach computation (tens of ms). A missing row costs about 0.2 ms. This class was there before the change too. Search shows no difference. | Accept and record it for P5 (rate limit on REST reads). If it must be closed, make every request pay the same cost with a PostgREST `db-pre-request` that warms the reach sets. Do not try to fix it inside the policies. |
| I-1 | Info | `private.reach_*` are executable by `authenticated`. They leak nothing, take no person parameter, and cannot be reached over REST or GraphQL. | Keep them as they are. Add a test that pins `schemas` in `supabase/config.jsonc` to `public, graphql_public`, so a later edit cannot expose `private`. |
| I-2 | Info | Because the person is read once per statement, code that changes `request.jwt.claims` inside one statement keeps the first identity in the policies. Nothing does this today. | P1-T09: change claims only between statements, or use the set-based readers list this row asks for. Never change them inside one SQL statement that runs over people. |
| I-3 | Info | `90_perf_timing.sql` runs a database-wide `ANALYZE` and an `UPDATE people` inside its transaction. The locks stay held until the rollback, and the `pg_class.reltuples` that ANALYZE writes is not rolled back. `perf.sh` targets any container that the docker CLI reaches. | Analyze only `brands`, `tasks` and `people`. Say in `perf.sh` to run it only while holding the shared lock. Refuse to run when `DOCKER_HOST` is set or the docker context is not the default. |
| I-4 | Info | The reach sets include ids from the caller's own grants that point at no row (dangling project grants). | No fix needed: the caller learns nothing about anyone else. |

## 1. Question 1: `private.reach_*` stay executable by `authenticated`

**Conclusion: safe. No revoke and no change are needed.**

**Signature and grants** (scratch catalog, probe K1).
- All seven are `SECURITY DEFINER`, `STABLE`, owner `postgres`, `search_path=public, pg_temp`, with no arguments, and
  return `setof uuid`.
- The ACL is `{postgres=X, authenticated=X, service_role=X}`. `has_function_privilege` is false for PUBLIC and for anon.
- None takes a person, a role or an id. Each reads the caller only through `current_person_id()`: directly in
  `reach_line_people`, through `private.me()` in the others. That function takes the identity from
  `request.jwt.claims`, which PostgREST sets from the verified JWT. A caller who could set those claims would already be
  that person everywhere, so these functions add no new path.
- The building blocks that do take an argument stay closed to `authenticated`, as before: `private.department_ids(boolean)`,
  `private.unit_ids(boolean)`, `private.me()` and `private.work_department_ids()`.

**Reachability.**
- Schema `private`: `authenticated` has USAGE, granted in 02_rls_helpers, which the policies need. anon and PUBLIC do not.
- Shared stack, after a reset from this worktree, with a minted local token (role authenticated, fictional unlinked sub):
  - `POST /rest/v1/rpc/reach_{brands,line_people,delivery_brands,projects}` with `Content-Profile: private`: **406
    PGRST106 "Invalid schema: private"**.
  - The same with `Accept-Profile: private` (GET): 406 PGRST106.
  - The same functions as public RPCs: **404 PGRST202**.
  - anon with `Content-Profile: private`: 406. `Accept-Profile: private` on a table: 406.
  - `supabase/config.jsonc` exposes `["public", "graphql_public"]` only.
- GraphQL: on the shared stack, `/graphql/v1` answers "pg_graphql extension is not enabled".
  - In a scratch database I enabled pg_graphql. As authenticated, `{ reachBrands }` gave "Unknown field" even with
    `private` first on the search_path, while `brandsCollection` worked as the control.
  - pg_graphql does not expose set-returning scalar functions in any case.
- Other SQL paths:
  - No public function runs caller-supplied dynamic SQL. The `execute format(...)` calls in 05_audit and 05b take no
    caller input.
  - `search_records` is invoker and does not use dynamic SQL (P1-T08 §3).
  - Apart from the three policies, the only callers of `reach_*` are `reach_delivery_brands` (calls `reach_brands`) and
    `reach_projects` (calls `reach_project_teams`) (probe K4).

**What a direct call returns** (scratch, randomized fixture; probe2).
- For each of the 54 linked people, the unlinked sub and the caller with no claims, I called each of the seven functions
  as `authenticated`. For every returned id that the same caller could not read through RLS, I checked whether the id
  exists at all.
- The ids were checked against `brands`, `projects`, `people`, `departments` and `business_units`.
- **Existing rows the caller cannot read: 0, for all seven functions.**
- The only extra ids were 5 in `reach_project_teams` and 5 in `reach_projects`. Each is a project grant held by the caller
  that points at no project (I-4).
- Every person can already read people, departments and business units (`(select current_person_id()) is not null`), and
  `manager_id` among them. So `reach_line_people` and `reach_work_*` reveal nothing new, even about other people.
- These callers get empty sets for all seven functions and 0 rows from the five tables:
  - signed out;
  - unlinked;
  - 4 exited people and 6 people whose exit_on has passed;
  - 3 banned people.

## 2. Question 2: `(select current_person_id())` once per statement

**Conclusion: the value cached for the statement is the value every call in that statement would have returned
anyway.**

- **A session ended or a ban mid-statement.** `current_person_id()` is a STABLE plpgsql function. STABLE functions run
  their queries with the calling statement's snapshot, so the per-row calls before this change could not see a session
  deleted or a ban committed after the statement started either. Caching adds no staleness. Statements by
  `authenticated` are capped at 8 s (role `statement_timeout`).
- **SET ROLE and definer functions calling each other.**
  - The identity comes from `request.jwt.claims` and not from `current_user`, so SECURITY DEFINER role switches do not
    change it.
  - Each SQL function call inside a helper is its own execution with its own initplans, so `(select ...)` inside a helper
    body is evaluated per call of that helper. This matches the old behaviour.
  - Definer functions owned by `postgres` bypass RLS. The new policies apply only `to authenticated`, as before.
- **Triggers.** Trigger functions run their own statements with their own initplans. The audit trigger and `_stamp_actor`
  are unchanged.
- **Mixing identities in one statement.** An initplan is computed once for each execution of its plan. If code changes
  `request.jwt.claims` with `set_config` inside one statement, the policies keep the first identity (I-2).
  - This can only make a statement answer as the person it started as. It never mixes in a second identity.
  - It matters only for claim-switching code such as P1-T09's draft `record_readers`. BUILD_PLAN already asks that code to
    avoid claim switching.
  - No migration calls `set_config('request.jwt.claims', ...)`.
  - The one edited test (`24_security_r2` pass 3) changes claims per user between statements (`pg_temp.matrix`). Its
    `(select current_person_id())` is correct there.
- **13b and 13c still apply to every rebuilt policy.**
  - 02c does not redefine `current_person_id()`. The live body is still 13c's: the session check for a `session_id`
    claim, then the person with `person_has_access` and not banned.
  - Each rebuilt policy reaches the person only through `my_role()`, `current_person_id()` or `private.me()`, and all
    three are built on that function.
  - Measured on scratch, as the Founder with valid claims: tasks/brands/projects/opportunities/audit_log/reach_brands/
    reach_line_people = `440,36,30,48,1516,1,1`.
  - The same claims with a session_id that does not exist: `0,0,0,0,0,0,0`.
  - The same claims with a non-string session_id (`123`): `0,0,0,0,0,0,0`.
  - The TL banned (`banned_until` an hour ahead): `0,0,0,0,0,0,0`. The TL with exit_on yesterday: `0,0,0,0,0,0,0`.

## 3. Question 3: the five rebuilt select policies

**By reading, branch by branch, against the helpers they replace (02b and 02_rls_helpers):**

- **tasks.**
  - `me.role in (founder, business_head)` and `me.id in (assignee, reviewer, assigner)` become initplans. `me` exists
    exactly when `current_person_id()` is not null, and then `me.id` equals it. A null caller gives NULL, and the row is
    left out, as `coalesce(..., false)` did before.
  - `in_line_of(assignee)` becomes `assignee_id in reach_line_people()`.
    - The old function walks up from the assignee: levels 1 to 6 of `manager_id` (the anchor is level 1, and the
      recursion stops at depth 6).
    - The new one walks down from the caller through levels 1 to 6.
    - x is in the set exactly when some k ≤ 6 has manager^k(x) = me, or when x = me. Cycles are bounded by the same depth.
    - Exited people in the chain still count, as before (handover, F24).
  - `work_department_ids()` is the same function as a set.
  - `delivery_brand(b)` becomes `reach_delivery_brands`. It equals `manages_brand` (AM role and AM column) plus, for roles
    outside the five all-brands roles, `can_see_brand`, which is the AM branch plus `reach_brands`.
  - `in_project(p)` becomes `reach_projects`: projects the caller owns, plus `reach_project_teams`, both for project roles
    only (R1).
- **brands.**
  - The all-brands roles, and the AM branch on the row's own `account_manager_id`, are unchanged in meaning.
  - `reach_brands` is the old membership, grant and live-contract-service branches as one set. It uses the same dates,
    statuses and `department_ids(role = 'team_lead')` / `unit_ids(role in (dmh, oh))` arguments.
  - It still reads no `brands` row, so INSERT ... RETURNING keeps working (P1-T03 round 2).
  - `where exists (select 1 from contracts)` only skips work.
- **projects.**
  - Every branch maps one to one: owner for project roles, `in_project_team`, delivery brands, work departments and work
    units.
  - `reach_project_teams` reads no `projects` row.
- **opportunities.** The helper is inlined unchanged: the five reader roles, the Sales executive on `owner_id`, the AM on
  `account_manager_id`.
- **audit_log.**
  - The Founder reads every row.
  - The Portal Admin reads only through `can_see_audit_row(table_name)`. That is a correlated subquery evaluated per row.
    The table list and the null check are unchanged.
  - Everyone else is refused once per statement.
- **Delegations** still go through the unchanged `department_ids` and `unit_ids`. Their dates are now read through
  `(select private.today())`, which is STABLE, so the result is the same.
- **The H-2 content rule.**
  - `private.can_read_record_content` and the row helpers it calls (`can_see_task`, `can_see_brand`, ...) are not
    changed in meaning: 02c only wraps the caller values in `(select ...)`.
  - P1-T04's parity between `can_see_record` and RLS therefore holds only if the new policies equal the helpers. 90_perf
    #5 to #9 and #12 to #14 check that, and §3's data comparison checks it independently.
  - The content audiences (HR and daily updates, and so on) are not decided by any of these five policies.

**By data. Two private scratch containers** (`public.ecr.aws/supabase/postgres:17.12.0.009`, `--rm`, no published port,
random password kept in a scratch file and never printed):
- `secp4p-base` holds every migration except 02c (88a45d5's state) and `secp4p-head` holds all 26. Both ran the same
  seeds.
- Both received the same deterministic randomized fictional fixture (`fixture.sql`): 40 extra people with random roles,
  statuses and exit_on, random managers including a 12-deep chain and cycles, and 3 banned auth users. It also has random
  department leads and unit heads, 30 brands, 60 delegations around today, and 80 + 25 grants (live, expired and
  dangling). It adds 70 memberships ending yesterday, today or later, 25 contracts in every status with 46 services, 30
  projects and 50 members, 400 tasks and 40 opportunities.
- The data hash was identical in both: people 54, tasks 440, delegations 60, grants 107, services 46, projects 30.

- My first fixture salted two picks with the reference seed's random uuids (department leads and unit heads), so those
  rows differed between the two containers. Comparing the TL's reach parts showed it: `department_ids(false)` was `sales`
  on head and empty on base.
- I copied head's leads and heads into base by code. I then confirmed that every other fixture table matches by content:
  departments, units, grants (as a set), delegations, memberships, people, contract services, projects, brands, members
  and tasks.

Results:
- **brands, projects, opportunities**, 56 callers (54 people, unlinked, no claims): count and md5 of the visible keys
  are **identical on base and head for every caller**.
- **audit_log**, same callers, compared by table and action:
  - Every caller has the same count of visible groups, and the Portal Admin sees the same 7 tables on both.
  - The only difference is 2 more `departments:update` rows on base (1,518 against 1,516 for the Founder). My alignment
    step wrote them.
- **tasks**: identical (count | md5 of the visible keys) for the 6 callers that base could finish. On base each read took
  12 to 15 minutes with the old per-row helpers.

| Caller | head | base (before 02c) |
|---|---|---|
| AM (seed) | 187 \| dda7d69a… | 187 \| dda7d69a… |
| TL (seed) | 185 \| 5d8b5dcc… | 185 \| 5d8b5dcc… |
| Employee (seed) | 176 \| 8ebd88f7… | 176 \| 8ebd88f7… |
| HR (seed) | 153 \| b63fa8f1… | 153 \| b63fa8f1… |
| Fixture TL with delegations | 142 \| 40efb5c5… | 142 \| 40efb5c5… |
| Fixture Operations Head | 52 \| 02ef3b2d… | 52 \| 02ef3b2d… |
- head also ran 90_perf against this larger fixture. #1 to #9 all passed, including the five parity checks (#5 to #9:
  policy = row helper, user by user). The run was then stopped at my 900 s limit.
- On head, `can_see_task(id)` (the lookup form the child tables use) matched the tasks policy for all 56 callers.

## 4. Question 4: timing oracles

**Search (P1-T08 L-2).**
- No oracle. The reach sets are initplans and hashed subplans, built once before any row is tested, and the RLS filter
  still runs before the `LIKE` (non-leakproof).
- Measured on head with 4,000 brands and 1,000 tasks hidden from the AM, medians of 30 on a loaded machine:

| Caller | `zzh hidden` (matches only hidden rows) | `qqnomatchqq` (matches nothing) |
|---|---|---|
| AM | 157 ms | 165 ms |
| Employee | 84 ms | 95 ms |
| HR | 112 ms | 137 ms |

- The pairs are within noise, and the hidden needle is never the slower one.
- 90_perf #17 pins the same thing deterministically: the function calls are identical.

**Lookups by indexed equality (L-1).** A different and older oracle.
- `GET /tasks?id=eq.X`, `?key=eq.KG-n` or `/brands?slug=eq.x` is planned as an index scan first, because uuid and text
  `=` are leakproof. The policy runs only on the rows found.
- A missing id never starts the initplans. A hidden one builds the caller's reach sets.

Medians of 300 on head, same fixture:

| Caller | task id hidden / missing | task key hidden / missing | brand id hidden / missing |
|---|---|---|---|
| AM | 99.8 / 0.27 ms | 95.8 / 0.28 ms | 30.0 / 0.21 ms |
| Employee | 51.4 / 0.26 ms | 54.3 / 0.27 ms | 16.5 / 0.20 ms |
| HR | 67.8 / 0.26 ms | 67.7 / 0.27 ms | 18.3 / 0.20 ms |

- **What it reveals.** A signed-in staff member can tell that a guessed task key or brand slug exists when they cannot
  read it. For example, "is there a client brand with slug x?", or the highest task number. Contents are never revealed.
- **Before this task.** The same class existed. The old per-row helper ran only on found rows and cost about 100 ms per
  hidden task row (build report §4).
  - For tasks the gap is about the same size after the change.
  - For brands it is probably larger now: the whole `reach_brands` set is built instead of one row's checks, and
    before, 6 brand rows cost 13 ms for the AM on the seed.
  - I did not time base for lookups. Its per-row reads took 544 s for one AM read of 440 tasks on the loaded scratch, so
    the run was not practical.
- **Rating.** Low: signed-in staff only, existence only, and it needs guesses.
- **Fix options.**
  - Accept it and add per-user rate limits on the Data API (P5).
  - Or equalize the cost per request (a `db-pre-request` that touches the reach sets), which costs every request a few
    ms.
  - Making the policies constant-time cannot work. Postgres does not run initplans for rows it never finds.

**Performance note for QA, not security.**
- With 60 delegations and 107 grants, a single hidden-row lookup takes 50 to 100 ms and a search 85 to 165 ms.
- The build report has 16 ms and 18 ms on the seed. I measured on a machine with about eight busy containers on four
  cores.
- The cost of the reach sets grows with delegations and grants, through the nested `department_ids`/`unit_ids` chain.
  The bounds in `90_perf_timing.sql` (seed and 4,000 hidden brands) do not cover that dimension.

## 5. Question 5: `scripts/perf.sh` and `supabase/perf/90_perf_timing.sql`

- **No secrets.**
  - The script reads only `project_id` from `supabase/config.jsonc`. It runs `docker exec -i <container> psql -U postgres`
    over the container's local socket, with no password, key or token.
  - The SQL holds only fictional ids. Claims are built in SQL with no signature.
  - `git diff 88a45d5...HEAD` scanned for `service_role|sk_live|EAAG|ya29.|AIza|-----BEGIN|eyJhbGci|password=` finds
    only prose.
- **Not destructive, and always rolled back.**
  - `begin; ... rollback;` with `ON_ERROR_STOP=1`. Any error, the final `raise exception 'PERF FAIL'`, or a killed psql
    ends the session with the transaction open, so the server rolls it back.
  - It contains no `drop`, `truncate` or `delete`. Its only `UPDATE` (`people.auth_user_id = id` for the 14 seeded
    people) does not touch `employment_status` or `exit_on`, so the exit-sessions trigger does not fire.
  - The build report shows `PERF_DB_CONTAINER` FAIL with exit 1, and brands back to 6 afterwards.
- **Remote by accident.**
  - The script cannot reach a hosted database: it never takes a URL or connection string, only a docker container name.
  - It would act on a remote host only if the docker CLI itself points there (`DOCKER_HOST`, or a docker context), or if
    `PERF_DB_CONTAINER` names a container that fronts something else. Neither happens by default (I-3).
- **Side effects that survive the rollback (I-3).**
  - `analyze` with no table runs over the whole database inside the transaction. It holds ShareUpdateExclusive locks on
    every table until the rollback, which blocks VACUUM and DDL for the whole run.
  - Its in-place `pg_class.reltuples`/`relpages` updates for brands and tasks (4,006 and 1,040 rows) are not undone.
    That changes plans until the next analyze, and changes no data.
  - The people UPDATE holds row locks for the whole run, so concurrent writes to those 14 rows wait.
  - Audit-log sequence values are spent.
  - On the shared stack, run it only under the lock.

## 6. Question 6: search_path and grants

| Function | Status | definer | search_path | PUBLIC | anon | authenticated |
|---|---|---|---|---|---|---|
| `public.my_role()` | replaced | yes | public, pg_temp | no | no | yes (unchanged) |
| `private.me()` | replaced | yes | public, pg_temp | no | no | no |
| `private.department_ids(boolean)` | replaced | yes | public, pg_temp | no | no | no |
| `private.unit_ids(boolean)` | replaced | yes | public, pg_temp | no | no | no |
| `private.work_department_ids()` | replaced | yes | public, pg_temp | no | no | no |
| `public.can_see_brand_row(uuid,uuid)` | replaced | yes | public, pg_temp | no | no | yes (unchanged) |
| `public.me()` | replaced | yes | pg_catalog, pg_temp | no | no | yes (unchanged; no service_role, as before) |
| `private.reach_*` (7) | new | yes | public, pg_temp | no (revoked) | no (revoked) | yes |
| `public.current_person_id()` | not changed | yes | public, pg_temp | no | no | yes |

- CREATE OR REPLACE keeps owner, ACL and proconfig. 02c restates search_path in every body. 90_perf #3 pins the seven
  new functions.
- `check_function_bodies` is turned off around `department_ids`/`unit_ids`, as in 02_rls_helpers, and reset afterwards.
- All names are schema-qualified. `public.me()` keeps its `pg_catalog, pg_temp` path and qualifies `public.`.

## How I tested

- **Scratch containers** `secp4p-head` and `secp4p-base` (private, `--rm`, no port).
  - Build script: `scratchpad/sec-p1t04p/build.sh`, with the auth stubs copied from the QA scratch.
  - Probes: `probe1.sql` (catalog, grants, policies, callers), `probe2.sql` (direct reach_* calls, no-access callers,
    13b/13c), `fixture.sql`, `dump*.sql`, `onetask.sh` (before/after parity), `timing.sql` (oracles), and 90_perf on head.
- **Shared stack**, lock "security P1-T04p":
  - Period 1, 06:33:26Z to 06:36:57Z: `supabase db reset` failed with a health-check timeout (CLI
    `HealthCheckTimeoutError`; the machine was loaded). The REST probes refused for lack of keys. Released, and the next
    holder reset.
  - Period 2, 07:42:30Z to 07:52:41Z: the first reset hit the same timeout. The retry succeeded (07:52:14Z), then the
    REST/GraphQL probes ran (`rest.sh`), then I released.
  - Every command ran through `dblock.sh run`, with `</dev/null` and `timeout`.
  - No token, key or password was printed. The token was minted locally with the stack's JWT secret, read into a variable
    and unset afterwards.
- Both scratch containers were removed at the end (`docker rm -f secp4p-head secp4p-base`).
- No commit. LOG.md, BUILD_PLAN.md and production code were not touched.

PASS

# P1-T06r security review

Reviewer: security-reviewer. Date: 2026-12-23 (database runs 21:45 to 21:57 UTC on 2026-12-22). Worktree `admin_panel-p1-t06r`, branch `p1-t06r`, commit `9088916`. Change reviewed: `git diff e1a5f6f 9088916`:
- `supabase/migrations/20261222195930_13b_session_check.sql`;
- `supabase/tests/auth/session_check.test.sql`;
- the build report.

Read first:
- `.claude/agents/security-reviewer.md` and `CLAUDE.md`;
- the P1-T06r and P1-T06 rows in BUILD_PLAN.md, and the LOG.md lines for P1-T06 and P1-T08 (the QA note that opened this task);
- `20261222150000_13_auth_hook.sql` in full, `supabase/functions/revoke-sessions/` (index.ts, handler.ts);
- `orchestration/reports/P1-T06-security.md` and `orchestration/reports/P1-T06r-build.md`.

## Verdict

**PASS.** There is no High or Critical finding.

Signed-out and revoked sessions end at the database. Each of these was tested live against GoTrue v2.199.0, PostgREST, the edge runtime and Postgres 17.12:
- sign-out of this device;
- sign-out of other devices;
- sign-out everywhere;
- refresh before sign-out;
- refresh racing sign-out;
- `not_after` passed;
- the exit trigger and re-hire;
- `revoke-sessions`;
- hard delete of the user.

The old access token then reads 0 rows and `me()` is null.

Across the whole database, a dead session reads 0 rows in every business relation and changes 0 rows in every table. Every RLS helper returns false or null for it. The function's shape and grants are unchanged. The P1-T03 regression probes show nothing reopened.

| # | Severity | Finding |
|---|---|---|
| L-1 | Low | A ban made through the Auth admin API or dashboard, outside the exit flow, leaves the session row in place. The banned user's unexpired tokens keep reading data at the database for up to 1 hour. |
| L-2 | Low | GoTrue's refresh-token reuse detection revokes the token family but keeps the session. That session's access tokens keep reading data until they expire, and GoTrue still accepts them too. |
| I-1 | Info | A token without `session_id` falls back to the old behaviour, as designed. Only the JWT secret can mint one: no GoTrue path, hook or provider here issues one. |
| I-2 | Info | Realtime and Storage set `request.jwt.claims`, so the check applies to them. Notes for P1-T09 and the storage task. |
| I-3 | Info | An admin soft delete of a linked account fails with 500 (the P1-T06 email guard), so the account and its sessions stay. A hard delete ends access. |
| I-4 | Info | Small differences from GoTrue: a passed `not_after` is refused by the database at once, but GoTrue's `/user` still answers 200. Other spellings of the same session uuid are accepted. |

## 1. Can a signed-out or revoked token still get data?

### Every use of `auth.uid()`, `auth.jwt()` and `request.jwt` (catalogue, C6, and `grep` of the migrations)

| Where | Use | Judgement |
|---|---|---|
| `public.current_person_id()` (13b) | `auth.uid()` and `request.jwt.claims` | The function under review (section 4). |
| `00_core_schema.sql:11` | The first `current_person_id()` | Replaced by 13_auth_hook, then by 13b. It no longer exists. |
| `audit.log_row_change()`, `audit.log_truncate()` (05_audit:164, 182) | Find the actor through `auth_user_id = auth.uid()` | Attribution only, inside AFTER triggers on writes that RLS has already allowed. Nobody can execute them directly (`authenticated` false, `anon` false). A dead session can write nothing (W1), so this is not a way in. |
| `realtime.apply_rls`, `realtime.authorize` | Set `request.jwt.claims` | Supabase's own code. Covered by the check (section 2). |

No RLS policy uses `auth.uid()`, `auth.jwt()`, `auth.role()` or `request.jwt` directly. Catalogue check C4 covers all 93 policies, all in `public`:
- no policy in `storage` or `realtime`;
- every policy rests on `current_person_id()`, `my_role()`, `is_top()`, `in_line_of()`, a `can_see_*` or `can_edit_*` helper, or `false`;
- the 31 lines C4 printed were only my regex missing `can_edit_`; for example, `calls_insert` was read in full (W3).

### Live sweep of every relation `authenticated` can SELECT, in every schema (sweep.sql, rolled back)

The Founder (widest reader) was counted with four claim sets:
- **live**: a live session;
- **dead**: a session id no row has, which is what sign-out leaves;
- **nosid**: no `session_id` key;
- **other**: the Founder's sub with the AM's live session.

```
 relations | dead_reads_rows | other_reads_rows | live_differs_from_nosid | live_reads_rows
       135 |               3 |                3 |                       0 |              13
```

- In the business relations (`public` tables and the 7 `*_public` views), the dead and other sessions read 0 rows everywhere. Examples, as live / dead: brands 6/0, people 14/0, opportunities 8/0, opportunities_public 8/0, services 23/0, departments 14/0, brand_members 13/0, access_grants 2/0, allowed_email_domains 2/0.
- The 3 non-zero rows are not business data, and they do not depend on the session:
  - `extensions.pg_stat_statements` and `pg_stat_statements_info` (views);
  - `supabase_functions.migrations`.

  None of those schemas is exposed through the Data API (`api.schemas` is `public` and `graphql_public`; PGRST106 for any other profile). Every caller sees them the same, so this change does not affect them. P1-T05b-security already lists the `supabase_functions` defaults.
- `live_differs_from_nosid = 0`: a live session reads exactly what a token without `session_id` reads, so live sessions are unaffected.
- RLS-off tables `authenticated` may touch (C12): `realtime.subscription`, `supabase_functions.hooks` and `supabase_functions.migrations`. They are platform tables and not exposed, so nothing changed.
- All 7 views readable by `authenticated` in `public` have `security_invoker=true` (C13).

### Writes and RPCs with a dead session (writes.sql, rolled back)

The Founder ran a no-op `update t set <col> = <col>` over every row of the 112 public tables with an updatable column:
```
 tables | dead_changed_rows | live_changed_rows
    112 |                 0 |                 5
```
- The live session changed rows in allowed_email_domains, brand_members, brands, business_units and departments.
- The dead session changed 0 rows everywhere.
- `people_private`: 42501 for both, from the column grants.

Every public function `authenticated` may execute that returns a decision (33) was called with seeded ids:
- `current_person_id`, `my_role` and `me` returned null with a dead session;
- `my_department_ids` and `my_unit_ids` returned `{}`;
- every `can_see_*`, `can_edit_*`, `is_top`, `in_line_of`, `manages_brand` and `delegated_to_me` returned false.

Live examples: `is_top` true, `can_see_brand` true, `can_edit_brand` true, `my_role` founder.

### Through the API (attack.mjs, real GoTrue tokens, test sign-in path, fictional `.test` accounts)

| Case | Token after the event | GoTrue |
|---|---|---|
| A1 `logout?scope=local` (204, 0 session rows) | `brands=0 people=0 me=null my_role=null cpid=null` (before: `brands=4 people=14 me=person`) | refresh `400 refresh_token_not_found`; `/user` `403 session_not_found` |
| A2 `scope=others` from B | B unchanged (`brands=4`); C `brands=0 ... null` | C refresh `400 refresh_token_not_found` |
| A3 `scope=global` | B and a newer D: `brands=0 ... null` | |
| A4 refresh (same `session_id`: true), then logout with the pre-refresh token | refreshed token `brands=0 ... null` | the old and the current refresh token both `400 refresh_token_not_found` |
| A5 refresh and logout sent together, 5 rounds | `{"refresh 200 logout 204":1,"refresh 400 logout 204":4}`; new tokens still reading data: 0 | |
| A7 `not_after` +1 h, then -1 s | +1 h reads; -1 s `brands=0 ... null` | `/user` 200 both (I-4); refresh `400 session_expired` |
| A8 revoke-sessions with the HR's token | before sign-out `200 {"ok":true,"people":0,...}`; after `401 {"error":"unauthorized"}` | |
| A9 status exited, then re-hired with the ban lifted | exited: 0 session rows, `brands=0 ... null`; re-hired: the old token still `brands=0 ... null` | |
| A11 hard delete of the user (200) | 0 session rows; `brands=0 ... null` (the person link is left dangling, P1-T06 decision 7) | |
| A14 Storage `GET /storage/v1/bucket`, signed out | `200 []` (no buckets exist) | |
| GraphQL | `pg_graphql extension is not enabled`, so there is no path | |

## 2. Claims tricks

### Who can obtain a token without `session_id` for a real user?

- **GoTrue-issued tokens** carry `session_id` (builder §4 and my A1 to A12). A refresh keeps the same `session_id` (A4: true).
- **Refresh tokens without a session:** 0 (C11). Those would be the only way GoTrue could issue a session-less token. There is no legacy data here, and production starts fresh.
- **Custom Access Token hook:** none.
  - `config.jsonc` has only `before_user_created`.
  - The running Auth server confirms it. Names and URIs only were printed:
    ```
    GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED=true
    GOTRUE_HOOK_BEFORE_USER_CREATED_URI=pg-functions://postgres/auth_hooks/before_user_created
    GOTRUE_JWT_EXP=3600   GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL=10   GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED=true
    ```
- **Anonymous sign-in, third-party auth, manual linking:** anonymous sign-in is off. Third-party auth (Firebase, Auth0, Cognito, Clerk, WorkOS) is all `enabled: false`. Manual linking is off.
- **anon and service_role keys:** they have no `sub`, so `current_person_id()` is null. `anon` has no EXECUTE at all.
- **Storage signed-URL tokens:** they have no `sub` or `role`. PostgREST maps a token without a role to anon or refuses it (P1-T03 `rest.sh` "no role claim": 401).
- **The test sign-in, admin `generateLink` and verify:** all create a session, so the token has `session_id`.
- **Result:** only a holder of the JWT secret can mint a session-less token. A secret holder can mint any `sub` anyway (A12 "no session_id (fallback)" reads; I-1).

### Can a caller change `request.jwt.claims`?

| Try | Answer |
|---|---|
| `POST /rest/v1/rpc/set_config` | `404 PGRST202` |
| the same with `Content-Profile: pg_catalog` or `auth` | `406 PGRST106` |
| `GET` `auth.sessions` with `Accept-Profile: auth` | `406 PGRST106` |
| a dead token plus headers named `request.jwt.claims` or `X-JWT-Claims` | brands 0 (headers only reach `request.headers`) |

- **PostgREST pre-request:** none. The `authenticator`, `authenticated` and `anon` role configs hold only timeouts and libraries, and there are 0 database-level `pgrst.*` settings (C10).
- **set_config:** no exposed function calls `set_config` (C5, `sets_config` false for all 34).

The claims come only from the verified JWT.

`auth.uid()` reads the legacy `request.jwt.claim.sub` first (C3d), while the session check reads `request.jwt.claims`:
- **A mismatched pair:** `claim.sub` = X with a `session_id` of Y's session fails closed, because the check requires `s.user_id = auth.uid()` (A12 "HR sub, AM live session": null).
- **`claim.sub` set, `request.jwt.claims` empty:** this would skip the check. No component does it:
  - PostgREST sets only `request.jwt.claims`;
  - `realtime.authorize` sets both from the same claims (W3 lines 24 and 25);
  - Storage sets both from the same token.

  Every one of these is transaction-local.

A12 (minted with the local JWT secret, never printed):
- the AM's sub with a dead session, with the HR's live session, with `session_id` null, `""` or an array: all null;
- the HR's sub with the AM's live session: null.

## 3. Race and lifetime

- **Refresh after sign-out:** refused (A1 and A4), including the rotated-out token inside the 10 s reuse interval (A4).
- **Refresh racing sign-out:** no token survives (A5). The check keys on the session, so a token minted by a refresh that won the race dies when the session row goes.
- **`not_after` in the future:** reads (A7, pgTAP test 21). In the past or exactly now: nothing (A7, tests 19 and 20).
- **Refresh-token revocation by reuse detection:** see L-2. The session is not ended, by GoTrue or by this check.
- **Sign out others / everywhere:** as intended (A2, A3).
- **Deleting a user:**
  - a hard delete cascades to `auth.sessions`, so the database ends access (FK `sessions_user_id_fkey` `on delete cascade`, C11; A11);
  - a soft delete of a linked account is refused (I-3).
- **Exit and re-hire:** the old token stays dead (A9). The pgTAP sweep tests 34 to 41 pass.
- **Auth admin ban:** see L-1.

## 4. The function itself

- **Shape and grants (C2):**
  - plpgsql, `security definer`, stable, owner `postgres`;
  - `proconfig {"search_path=public, pg_temp"}`;
  - ACL exactly `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}`;
  - 0 PUBLIC entries;
  - EXECUTE: anon f, authenticated t, service_role t; authenticator, supabase_auth_admin, storage, realtime, dashboard_user and pgbouncer all f.
- **Name resolution:**
  - `pg_catalog` is searched first, implicitly. `pg_temp` is last and is never searched for functions or operators.
  - Every relation and function is qualified: `auth.uid`, `auth.sessions`, `public.people`, `auth_hooks.person_has_access`, `pg_catalog.*`. The jsonb operators are `operator(pg_catalog.…)`.
  - The `=`, `>` and `is distinct from` operators therefore resolve to `pg_catalog` first.
  - Planting a lookalike is not possible: `anon` and `authenticated` cannot CREATE in `public`, `auth`, `auth_hooks` or `work` (C3b; only `supabase_auth_admin` on `auth`).
- **Exception paths:**
  - There is no `exception` block and no `raise`.
  - A `session_id` that is not a uuid string returns null before the cast (`pg_input_is_valid`).
  - The only place that returns a person id is after the session check passed, or when the key is absent.
  - It can still raise in two cases. Invalid JSON in `request.jwt.claims` cannot be reached: every component writes valid JSON. A non-uuid `sub` in `auth.uid()` raises 22P02 as before; that echoes only the caller's own claim and needs the secret. Neither returns an id, and neither leaks data.
- **Who can ALTER or REPLACE it (C3):** only `postgres` (owner) and `supabase_admin` (superuser). No other role is a member of `postgres`.
- **Trust carried from 13_auth_hook:** `auth.uid()` and `auth.sessions` are owned by `supabase_auth_admin`, the Auth server (C3c). The definer runs `auth.uid()`'s body as `postgres`, as 13_auth_hook already did. Reading `auth.sessions` adds no code path.
- **`postgres` reads `auth.sessions`:** it has `rolbypassrls` (C3c).
- **Hosted staging (P1-T23):** confirm there that the migration owner can still SELECT `auth.sessions`. If it cannot, every request fails closed with 42501. That is an outage, not a leak.

## 5. Denial of service (dos.sql, rolled back)

One unlinked account made 300,000 sessions:

```
before the flood (1 session):   AM live session  141.15 us per call
after 300,001 sessions:          AM live session  146.23 us per call
                                 AM dead session   19.71 us per call (0 person ids)
                                 AM no session_id 129.19 us per call
```

- The check reads only the caller's own session row through an index. My standalone EXPLAIN on the flooded table picked `sessions_user_id_idx`. pgTAP test 3 pins `sessions_pkey` inside the function. Both are a lookup of one row.
- It takes only AccessShareLock and is never blocked by GoTrue's row locks or deletes.
- Nobody else's session can be flooded or locked without signing in as them.
- Sign-ups and sign-ins are rate-limited to 30 per 5 minutes per IP. Production is Google only.
- A dead session is cheaper than a live one, so signed-out traffic is no amplifier.
- The remaining cost is the builder's measured +21 µs per call. It matters only where helpers are called per row; P1-T04p and the P1-T08 L-2 re-timing are already tracking that.

## 6. Regression

The P1-T03 probes from `sec-p1t03` were re-run on this branch after a clean reset. `rest.sh` and `rest2.sh` were copied into my scratch with only the worktree path changed, and `roles*.sql` and `grants.sql` were run unchanged. Each output was compared with P1-T03 round 3:

| Probe | Diff | Why |
|---|---|---|
| `rest.sh` (R1 to R6, 66 requests) | 0 lines | |
| `rest2.sh` | 0 lines | |
| `roles2.sql` | 0 lines | |
| `roles.sql` | 2 lines | H5f "AM writes created_by / updated_by of the Founder": now stamped with the AM's own id. This is P1-T05b's `_stamp_actor` fix (merged before this branch), an improvement. |
| `roles_r2.sql` | 2 lines | "talent: future: 0" is now 1. This is a clock artefact of the probe: it uses `current_date + 1`, and `current_date` is the UTC date, while the helpers use the IST date. At 21:46Z it was already the next day in IST, so the "future" delegation was active today. It does not involve the session. |
| `roles_r3.sql` | 2 lines | The same row in a different order. |
| `grants.sql` | 37 lines | All from P1-T05b: sequence default ACL `authenticated=rU`, no TRUNCATE for `service_role` in the table default ACL, 9 `_stamp_actor` triggers, and column order inside two aggregates. None of it involves `current_person_id`. |

The P1-T06 session checks were re-run live:
- the exit trigger (A9);
- the `revoke-sessions` caller check (A8: signed-out HR, 401);
- hard delete (A11);
- the hook and linking, through `auth_hook.test.sql`.

`supabase test db`: `Files=19, Tests=3335 ... Result: PASS`.

The original P1-T06 probe scripts were not re-run. They need the p1-t06 worktree, a web build and stack configuration changes, and they do not touch `current_person_id`.

## Findings

### L-1 (Low): a ban through the Auth admin API or dashboard does not end database access

**Steps** (A10):
1. Sign in as the AM.
2. `PUT /auth/v1/admin/users/{id}` with `{"ban_duration":"24h"}` (service key).
3. Read with the same access token.

**Result:**
```
ban -> 200; session rows 1; token: brands=4 people=14 holidays=0 me={person a0000000} my_role=account_ cpid=a0000000; /user -> 403 user_banned
refresh while banned -> 400 user_banned
```
GoTrue bans the account but keeps the session row. The check looks only at the session, so the banned person keeps reading data for up to `jwt_expiry` (1 hour). The P1-T08 row says "a banned access token can pass getClaims until it expires; RLS through current_person_id protects the data".
- That holds for the exit ban: `exited` fails `person_has_access`, and the trigger deletes the sessions.
- It does not hold for a ban made by hand in the dashboard. An operator might do that for a suspected compromise.

**Fix (pick one):**
- In `current_person_id()`, also require the session's user not to be banned. This is one more primary-key lookup:
  ```sql
  and not exists (select 1 from auth.users u where u.id = s.user_id and u.banned_until > now())
  ```
- Or write in the P5-T03 runbook: "to cut an account off, set the person exited, or run revoke-sessions or delete its `auth.sessions` rows. A dashboard ban alone does not end open tokens."

### L-2 (Low): refresh-token reuse detection revokes the tokens but not the session

**Steps** (reuse.mjs):
1. Sign in.
2. Rotate R1 to R2 to R3.
3. Wait 11.5 s, past the 10 s reuse interval.
4. Present R1 again.

**Result:**
```
reuse R1 after 11.5 s -> 400 refresh_token_already_used new token: false
session row: 1; refresh tokens revoked/total: 3/3
A3 (newest access token): brands=4 me=person; /user -> 200
A1 (first access token):  brands=4 me=person; /user -> 200
refresh with R3 (newest) after detection -> 200  new token: true
```
GoTrue's abuse detection revokes the whole refresh-token family but leaves the `auth.sessions` row. Every access token of that session keeps working until it expires, at the database and at GoTrue's `/user`. The newest refresh token still refreshed, because it was revoked less than 10 s earlier.
- The check behaves as designed: the session exists.
- The plan only names sign-out and revoke-sessions.

A stolen refresh token that triggers detection therefore leaves the thief's last access token alive for up to 1 hour. The same is true in plain Supabase Auth.

**Fix:**
- Decide and record it in LOG.md: it is consistent with Supabase Auth, and sign-out, revoke-sessions or an exit is the response to a known compromise.
- If it should end access too, also require a refresh token of the session that is not revoked: `exists (select 1 from auth.refresh_tokens t where t.session_id = s.id and not t.revoked)`. Check first that an index on `session_id` serves it.

  Two caveats:
  - GoTrue's 10 s grace can mint a new token after detection, as seen above.
  - Newer GoTrue refresh-token formats may stop using `auth.refresh_tokens`.

  So pin this with a test if it is adopted.

### I-1 (Info): tokens without `session_id`

These behave as before (A12 "no session_id (fallback)" reads), as the acceptance criteria require. Section 2 shows that nothing here issues one apart from the JWT secret: GoTrue tokens, refresh, the test sign-in, generateLink and verify, anon, service_role and signed URLs were each checked, there are 0 session-less refresh tokens, and no Custom Access Token hook or third-party provider is configured or running.

Re-review this branch of the function if either of these is ever enabled:
- a Custom Access Token hook;
- a third-party auth provider.

Optional hardening: fail closed on a missing `session_id` when `app.environment = 'production'`. pgTAP runs locally, so the tests would keep working.

### I-2 (Info): Realtime and Storage

Realtime is covered:
- `realtime.apply_rls` sets `role` and `request.jwt.claims` from each subscription's stored claims for every change (W3 lines 222 and 223), so `postgres_changes` RLS runs the session check on every row change.
- `realtime.authorize` sets `request.jwt.claims` and `request.jwt.claim.sub` from the same claims (lines 24 and 25).

Today there is nothing to reach:
- no table is in a `supabase_realtime` publication (C9);
- there is no `realtime.messages` policy;
- there is no storage bucket (C8, A14).

Notes for later tasks:
- **P1-T09:** Realtime decides private-channel (`realtime.messages`) access when a client joins. Check there whether a socket joined before sign-out keeps receiving broadcasts until its token's `exp`, and test it.
- **The storage task:** signed URLs are bearer links that outlive sign-out. Keep their expiry short.

### I-3 (Info): admin soft delete of a linked account fails

`DELETE /auth/v1/admin/users/{id}` with `should_soft_delete` answers 500 for a linked person:
```
soft delete -> 500; session rows 1; users.deleted_at set: f; person still linked: 1
```
GoTrue's soft delete rewrites the email, and P1-T06's `guard_user_update` refuses email changes for a person's account. Nothing was deleted, so the session and access remain. A hard delete ends access (A11). Runbook note (P5-T03): offboard through `exited`, not through Auth deletion.

### I-4 (Info): small differences from GoTrue

- **Passed `not_after`:** the database refuses at once, while GoTrue's `/user` still answers 200 (it checks `not_after` only at refresh: `session_expired`). The database is the stricter of the two, which is what the plan intends.
- **Other spellings of a live session id:** upper case and braces resolve to the same uuid and are accepted. Only the JWT secret can mint them, so this is harmless.

## Other checks

- **Secrets:**
  - `git diff e1a5f6f 9088916`, grepped for `service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|eyJ…|sb_secret_|sb_publishable_`, finds only role names in grant statements and ACL text.
  - My scratch outputs contain no token or key (grep for JWT and key prefixes: none).
  - No `.env` file was read. Keys and the JWT secret were read from `supabase status -o json` into memory only.
- **Acceptance item "the shell (P1-T08 requireMe) sends such a caller away":** not on this branch, as the build report says. `web/src/lib/auth/me.ts` on this branch returns null when `rpc('me')` is null, and §1 shows that `rpc/me` is null for a signed-out token.

  The proxy's `getClaims()` checks the JWT, not the session. Every access decision must keep going through `me()` and RLS, and it does on this branch. P1-T08's QA should confirm the redirect end to end.
- **revoke-sessions:** unchanged. Its caller check runs `my_role()` as the caller, so it now refuses a signed-out HR token (A8: 401).

## Commands run (all database, API and stack commands through `dblock.sh run <token>`)

PATH as given in the task.

| Lock period | Holder | Steps |
|---|---|---|
| 21:45:38Z to 21:48:57Z (3 min 19 s) | `security-reviewer P1-T06r` | `run.sh`: `supabase db reset` (from p1-t06r: migrations up to `20261222195930`, seed), `docker ps`, the Auth hook variables (names and URIs only), `cat.sql`, `sweep.sql`, `dos.sql`, `grants.sql` and `roles*.sql`, `rest.sh`, `rest2.sh`, `attack.mjs`, `supabase test db`, then a final `supabase db reset` |
| 21:55:38Z to 21:57:24Z (1 min 46 s) | `security-reviewer P1-T06r follow-up` | `run2.sh`: reset, `writes.sql`, `reuse.mjs`, then a final reset |

- Every SQL probe ran inside `begin ... rollback`.
- The API accounts (fictional `harish.test` and `kavya.test`) were removed and the people unlinked at the end of each script, and each lock period ended with a reset.
- Final state, both times:
  ```
  linked=0  audit=544  sessions=0  users=0  latest=20261222195930
  ```
- The stack was never stopped or started.

Scripts and outputs are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\sec-p1t06r\`:
- `cat.sql` and `cat.out`;
- `sweep.sql` and `sweep.out`;
- `writes.sql` and `writes.out`;
- `dos.sql` and `dos.out`;
- `attack.mjs` and `attack.out`;
- `reuse.mjs` and `reuse.out`;
- `*.r6.out` (regression);
- `testdb.out`, `go.out` and `run2.out`.

PASS

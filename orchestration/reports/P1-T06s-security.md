# P1-T06s security review

Reviewer: security-reviewer. Date: 2026-12-23. The database work ran from 22:40:17Z to 22:43:03Z on 2026-12-22, one lock period of 2 min 46 s.

Worktree `admin_panel-p1-t06s`, branch `p1-t06s`, commit `78bb3b1` (clean). The change reviewed is `git diff 332975f 78bb3b1`:
- `supabase/migrations/20261222220622_13c_ban_check.sql`;
- `supabase/tests/auth/ban_check.test.sql`;
- the build report.

No other path changed (G-01). The merged migrations are not edited (G-03).

Read first:
- `.claude/agents/security-reviewer.md` and `CLAUDE.md`;
- the P1-T06s and P1-T06r rows in BUILD_PLAN.md and their LOG.md lines;
- `orchestration/reports/P1-T06r-security.md` (its L-1 is what this task closes), with its probes in `sec-p1t06r\`;
- `orchestration/reports/P1-T06s-build.md`;
- `13_auth_hook.sql` (`end_sessions`, the exit trigger, the sweep, `me()`), `13b_session_check.sql`, and `supabase/functions/revoke-sessions/`.

## Verdict

**PASS.** There is no High, Medium or Low finding. Four Info notes follow.

A banned user gets nothing from the database, whether or not the token has a `session_id`. This was tested live against GoTrue v2.199.0, PostgREST v16.8, Realtime v2.191.0, the edge runtime and Postgres 17.12, through:
- SQL;
- the REST API;
- RPCs;
- Realtime `postgres_changes`;
- the `revoke-sessions` edge function.

The sweep covers:
- all 135 relations `authenticated` can read;
- all 112 public tables it can update;
- all 33 helper RPCs.

The banned Founder:
- reads 0 rows of business data (the same 3 platform relations as in P1-T06r stay non-zero);
- changes 0 rows;
- gets false, null or `{}` from every helper.

An unbanned user, an expired ban, `banned_until = now()`, a lifted ban and another user's ban all read exactly as before. The function's shape, grants and owner are unchanged. The user cannot reach `auth.users` at all. The exit flow leaves no window. The P1-T03 and P1-T06r regression probes match.

| # | Severity | Finding |
|---|---|---|
| I-1 | Info | A sub with no `auth.users` row counts as not banned, as the builder intends. Only the JWT secret can mint a token like that, and it already lets its holder mint any user's sub. Confirmed. |
| I-2 | Info | Lifting a ban gives the same unexpired token its access back (the admin ban keeps the session row), as GoTrue does. This is a runbook point for P5-T03. |
| I-3 | Info | The check sees `auth.users` only because the owner `postgres` bypasses RLS (`auth.users` has RLS on and 0 policies). Confirm this on hosted staging with a ban probe (P1-T23). |
| I-4 | Info | Realtime: a banned user's socket stays joined but gets no `postgres_changes` rows. Public broadcast and presence channels are outside RLS. This is a note for P1-T09. |

## 1. Can a banned user still get data?

### Every path that identifies the caller (cat.sql C4, C5, C7)

**Policies (C4).** No RLS policy in any schema reads `auth.uid()`, `auth.jwt()`, `auth.role()`, `auth.email()` or `request.jwt` directly.
- There are 93 policies, all in `public`. The five that rest on no helper are `false` policies: the insert policies of `access_grants`, `monthly_deliverables`, `onboarding_items` and `opportunity_stage_history`, and `access_grants_update`.
- There are no policies in `storage` or `realtime`.

**Functions outside `auth` that read the claims directly (C5).** This is the same set as in P1-T06r:
- `public.current_person_id` (the function under review);
- `audit.log_row_change` and `audit.log_truncate`: attribution only, inside AFTER triggers; no API role can execute them, and a banned user writes nothing (W1);
- `realtime.apply_rls` and `realtime.authorize`: they set `request.jwt.claims`, so the check applies (B8).

**Caching (C7).** Nothing caches the person id in a GUC or a table. The only `set_config` or `current_setting('app.…')` user is `auth_hooks.test_sign_in_enabled`.

**P1-T09 draft (not merged).** The P1-T06r QA note N-2 was that the attachments storage policy used `auth.uid()`. The draft (`cb009cb`) now routes storage ownership through `current_person_id()`. Its claim switching for computed readers will also see a banned recipient as seeing nothing, which fails closed.

### Sweep of everything readable, writable and callable (sweep.sql, rolled back)

The Founder (the widest reader and writer) was tested in 10 ban states. Every count ran as `authenticated`, and the script checks `current_user` before each count. Afterwards it was back to `postgres` in every case, with TimeZone restored to UTC.

```
     k      | relations | reads_rows | errors | differs_from_live
 live       |       135 |         13 |      0 |                 0
 ban_sid    |       135 |          3 |      0 |                10      banned +24h, live session
 ban_nosid  |       135 |          3 |      0 |                10      banned +24h, no session_id
 ban_inf    |       135 |          3 |      0 |                10      banned_until 'infinity'
 ban_tz_e   |       135 |          3 |      0 |                10      banned +1h, TimeZone Pacific/Kiritimati (UTC+14)
 ban_tz_w   |       135 |          3 |      0 |                10      banned +1h, TimeZone Etc/GMT+12 (UTC-12)
 ban_now    |       135 |         13 |      0 |                 0      banned_until = now() exactly
 ban_past   |       135 |         13 |      0 |                 0      ended 1 s ago
 ban_lifted |       135 |         13 |      0 |                 0      banned, then null (ban_duration none)
 bystander  |       135 |         13 |      0 |                 0      the AM banned, the Founder not
```

**What the 10 differing relations are.** They are exactly the public business relations the live Founder reads, which all fall to 0 when banned. As live and banned:
- access_grants 2/0, allowed_email_domains 2/0;
- brand_members 13/0, brands 6/0, business_units 6/0;
- departments 14/0, opportunities 8/0, opportunities_public 8/0;
- people 14/0, services 23/0.

**What the 3 relations still non-zero when banned are.** They are the ones P1-T06r already explained: `extensions.pg_stat_statements`, `extensions.pg_stat_statements_info` and `supabase_functions.migrations`. They are not business data, they read the same for every caller, and no API schema exposes them.

Writes and helper RPCs:

```
W1 UPDATE   live 112 tables, rows changed in 5 | every ban_* case: 0 | ban_now/ban_past/ban_lifted/bystander: 5 (= live)
F1 helpers  live 33 functions, 18 answer       | every ban_* case: 0 answer, 0 errors | ban_now/ban_past/ban_lifted/bystander: 18 (= live)
```

For example, as live and then banned (both `ban_sid` and `ban_nosid`):
- `is_top` true, then false;
- `can_see_brand` true, then false;
- `my_role` founder, then null;
- `me()` an object, then null;
- `my_unit_ids` `{73e0…}`, then `{}`.

`people_private` is 42501 in every case (column grants), as before.

### Through the API (attack_ban.mjs, real GoTrue tokens, fictional `.test` accounts)

| Case | Result |
|---|---|
| B1 AM signed in, then `PUT /auth/v1/admin/users/{id}` `{"ban_duration":"24h"}` (200; session rows: 1) | Before: `brands=4 people=14 opportunities=5 count(brands)=0-3/4 me={person a0000000} my_role=account_ cpid=a0000000 can_see_brand=true`. Banned, same token: `brands=0 people=0 opportunities=0 holidays=0 count(brands)=*/0 me=null my_role=null cpid=null can_see_brand=false`. |
| B1 `Prefer: timezone=Pacific/Kiritimati` and `Etc/GMT+12` (PostgREST applied both) | brands=0 both times |
| B1 GoTrue while banned | `/user` 403 `user_banned`; refresh 400 `user_banned`; new password sign-in 400 `user_banned`; self-update `PUT /user` 403 `user_banned` |
| B1 other surfaces | GraphQL: `pg_graphql extension is not enabled`. Storage `GET /bucket`: 200 `[]` (no buckets). `Accept-Profile: auth` GET and `Content-Profile: auth` PATCH of `users.banned_until`: 406 PGRST106. |
| B2 tokens minted with the JWT secret for the banned AM: no `session_id`; the AM's live session; the HR's live session; upper-case sub | all `brands=0 … me=null cpid=null` |
| B3 ban lifted (`"none"`), same token | reads again (`brands=4 … me={person a0000000}`), and `/user` 200 (I-2) |
| B4 `ban_duration` `"3s"` | at once nothing; after 4 s it reads again (`banned_now=false`) |
| B5 `"876000h"` (100 years) | nothing |
| B6 `revoke-sessions` with the HR's token | before 200 `{"ok":true,…}`; banned 401 `{"error":"unauthorized"}` (its caller check runs `my_role()` as the caller); lifted 200 |
| B8 Realtime | §2 |

## 2. Realtime's claims path, live (attack_ban.mjs B8)

Setup:
- `public.brands` was added to the `supabase_realtime` publication for the test, then removed.
- The Founder (the control) and the AM each joined a `postgres_changes` channel on `public.brands` with their own access tokens.
- A brand the AM can see was touched as `postgres` four times.

```
subscribed: founder true am true;  realtime.subscription rows: 2; with the AM's sub: 1
1 nobody banned                  events: founder +1 am +1
ban AM 24h -> 200 banned_now=true
2 AM banned                      events: founder +1 am +0
3 AM banned, again               events: founder +1 am +0
unban AM -> 200 banned_now=null
4 ban lifted                     events: founder +1 am +1
errors: founder [] am []
publication tables left: 0
```

- Realtime checks only the JWT signature and expiry, so the banned AM's socket stays joined.
- `realtime.apply_rls` runs the policies with the subscription's stored claims for each change. `current_person_id()` refuses the banned sub, so no row reaches the AM. The same socket gets rows again once the ban is lifted.
- Realtime created its two logical replication slots for the test. The final reset removed them (`slots=0`, as before the run).

## 3. Edge cases (edge.sql, rolled back)

`now()` is the transaction's start time, so "exactly now" is exact. Each case shows the view of the AM (person, `me()`, role, brands).

| # | Case | Result |
|---|---|---|
| E1a | no ban, live session | `person=a0000000 me=a0000000 role=account_manager brands=4` |
| E1b | `banned_until = now()` exactly | reads as before. GoTrue also bans only while `now < banned_until`. |
| E1c | `now() + 1 µs` | nothing |
| E1d | `now() - 1 µs` | reads as before |
| E1e, E1g | `'infinity'`, `9999-12-31` | nothing |
| E1f | `'-infinity'` | reads as before |
| E1h | 100 years, no `session_id` | nothing |
| E1i | NULL (lifted) | reads as before |
| E2a to E2c | ban +30 min, caller TimeZone +14, -12 or Asia/Kolkata | nothing. `banned_until` is `timestamptz` (C3c), so the comparison does not depend on the time zone. |
| E2d | ended 30 min ago, TimeZone -12 | reads as before |
| E3a | banned AM's sub with Jai's live session | nothing |
| E3b | Jai's sub with the banned AM's session | nothing |
| E3c | banned AM through the legacy `request.jwt.claim.sub` only, with claims `{}` | nothing. The unbanned control reads as the AM: `auth.uid()` and the ban check use the same identity. |
| E3d | banned sub in upper case | nothing |
| E3e | the database role `anon` | `42501 permission denied for function current_person_id` |
| E4a | a sub with no `auth.users` row, no `session_id` | reads as before (I-1) |
| E4b, E4c | the same with a random session, or with another user's live session | nothing |
| E4d to E4i | a linked user, then banned (nothing), then hard deleted (1 row) | sessions left: 0 (FK `sessions_user_id_fkey` `on delete cascade`, C9). The old session-bound token: nothing. A session-less token minted with the secret: reads, because the person link dangles (no FK, P1-T06 decision 7) and the ban went with the row (I-1). |
| E5a | `deleted_at` set (soft delete), not banned, live session | reads (I-1) |
| E7 | exit flow | §5 |

### Can a user change their own ban? (E6, C3d, C3e)

- **Grants:** `authenticated` and `anon` have only USAGE on `auth`. They have no SELECT, INSERT, UPDATE or DELETE on `auth.users`, nothing on `banned_until`, and nothing on `auth.sessions`. `service_role` has nothing on `auth.users` in SQL either.
- **Banned AM's attempts:**
  - `update auth.users set banned_until = null` (own row): 42501;
  - `select` from `auth.users`: 42501;
  - insert into `auth.sessions`: 42501;
  - `auth_hooks.end_sessions(...)`: 42501 (schema);
  - `revoke_exited_sessions()`: 42501;
  - update of the own `people` row: 42501;
  - `anon` updating `auth.users`: 42501.

  The ban was still on afterwards (`true`).
- **Functions that write `auth.users`, `auth.sessions` or `auth.refresh_tokens` (C3e):** only `auth_hooks.end_sessions`, which no API role can execute. It only ever sets a ban (100 years) and deletes sessions. Nothing in the migrations lowers or clears `banned_until`: `grep banned_until` finds only 13_auth_hook lines 459, 461 and 515, and 13c.
- **Through the API:** the `auth` profile is not exposed (406 PGRST106). GoTrue answers `PUT /user` from a banned user with 403 `user_banned`. `ban_duration` and `banned_until` are admin-only in GoTrue.

### Who can mint a token for a sub with no `auth.users` row? (I-1)

- **GoTrue's own tokens** all carry `session_id` (B1, and P1-T06r A1 to A12).
- **A deleted user's tokens:** hard-deleting a user deletes its sessions (C9; E4g 0), so its session-bound tokens die at 13b's check (E4h). Soft delete of a linked account fails on the P1-T06 email guard (P1-T06r I-3).
- **Other issuers.** None is running:
  - third-party auth (Firebase, Auth0, Cognito, Clerk): `enabled: false`;
  - OAuth server: off;
  - anonymous sign-in: off (`GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED=false`);
  - Custom Access Token hook: none. The running Auth server shows only `GOTRUE_HOOK_BEFORE_USER_CREATED_*`.
- **Legacy and service tokens:**
  - refresh tokens without a session: 0 (C11);
  - the anon and service keys have no `sub`.
- **Only the JWT secret** can mint such a token, and its holder can already mint any active user's sub (B2 control: a random sub with no row and no person reads nothing). So treating a missing row as "not banned" gives an attacker nothing.

## 4. The function itself

- **Body:** the live body is the 13c one. The latest migration is `20261222220622`, and the body has both the session check and the ban check (C0, checked in `run.sh` before any probe).
- **Diff against 13b:** two comment lines, and three conditions added to the final query: the `not exists` on `auth.users`.
- **Shape and grants (C2):**
  - plpgsql, `security definer`, stable, not leakproof, owner `postgres`;
  - `proconfig {"search_path=public, pg_temp"}`;
  - ACL exactly `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}`, with 0 PUBLIC entries;
  - EXECUTE: `anon` f, `authenticated` t, `service_role` t; `authenticator`, `supabase_auth_admin`, storage, realtime, `dashboard_user` and `pgbouncer` all f;
  - the comment mentions P1-T06s.

  This is identical to P1-T06r's C2.
- **Names:**
  - every relation and function is qualified: `auth.users`, `auth.sessions`, `public.people`, `auth_hooks.person_has_access`, `pg_catalog.now()`;
  - the new `=` and `>` are unqualified, but `pg_catalog` is searched first implicitly;
  - no API role can CREATE in `public`, `auth` or `auth_hooks`. Only `supabase_auth_admin` can create in `auth`, its own schema (C3b).
- **Who can ALTER or REPLACE it (C3):** only `postgres` (the owner) and `supabase_admin` (superuser).
- **Error paths:**
  - There is no `exception` block. A person id is returned only from the final query, and that query carries the ban check.
  - The new condition cannot raise: it compares `timestamptz` values with a NULL-safe outcome.
  - The two old raise cases (invalid claims JSON, a non-uuid `sub`) return no id, and only the JWT secret can reach them.
- **Lookup:** one primary-key lookup on `auth.users_pkey`, run once per call (the build report's plan). pgTAP tests 3 and 4 pin it, and they passed in my full suite run.
- **Clocks:** `now()` is the transaction start, so a ban that runs out during a request still counts until that request ends, which fails safe.

## 5. The exit flow (edge.sql E7, attack_ban.mjs B7)

| Step | SQL (E7) | API (B7) |
|---|---|---|
| Before the exit | Jai reads as himself | the AM reads (`brands=4`) |
| `employment_status = 'exited'` | sessions left 0, banned 100 years: true; old session token and session-less token: nothing | session rows 0, banned true, old token: nothing |
| Re-hired, ban kept | banned true; old session token, session-less token, and even a hand-inserted new session row: all nothing | old token nothing; new sign-in 400 `user_banned`; minted session-less token: nothing |
| Ban lifted (runbook) | new session reads; the old (deleted) session: nothing | old token still nothing; new sign-in 200 and reads |
| `exit_on` = yesterday (IST), not exited, a session row left before the sweep | no ban; that session's token and a session-less token: nothing (`person_has_access` uses the IST date at query time) | |
| `exit_on` cleared | reads again (P1-T06 round 2 design: no ban on an `exit_on` exit) | |

**Reads before the sweep.**
- An exit by status ends sessions and bans in the same transaction as the update, through the trigger.
- An `exit_on` that passes at midnight is refused at query time by `person_has_access`.
- So there is no window before the sweep.

**Reads after a re-hire.** A re-hire without lifting the ban reads nothing, through every path, including session-less tokens: this is the build report's noted behaviour change.

## 6. Regression

**Probes.** All ran on this branch after a clean reset from `p1-t06s`:
- P1-T03's `rest.sh` and `rest2.sh`, copied with only the worktree path changed;
- `roles*.sql` and `grants.sql`, unchanged.

| Probe | Diff vs P1-T03 r3 | Diff vs P1-T06r | Why |
|---|---|---|---|
| `rest.sh` (66 requests) | 0 | 0 | |
| `rest2.sh` | 0 | 0 | |
| `roles2.sql` | 0 | 0 | |
| `roles.sql` | 2 | 0 | P1-T05b `_stamp_actor` (as in P1-T06r) |
| `roles_r2.sql` | 2 | 0 | "talent: future" clock artefact (UTC date vs IST date after 18:30Z), as in P1-T06r |
| `roles_r3.sql` | 0 | 2 | the same row (`person_has_access`) in a different order |
| `grants.sql` | 33 | 4 | P1-T05b changes, as in P1-T06r. Against P1-T06r, only the column order inside two unordered aggregates (`creators`, `people_private`), with the same columns. |

**Suite.** `supabase test db`: `Files=20, Tests=3364 … Result: PASS`, including `ban_check.test.sql` and `session_check.test.sql`.

## Findings

### I-1 (Info): a sub without an `auth.users` row counts as not banned

**Steps:** E4a, E4i, E5a, and §3 "Who can mint".

**Result:**
- A session-less token for a sub with no row reads as the linked person.
- After a hard delete, the ban goes with the row, and the person link dangles. A session-less token minted with the secret then reads (E4i).
- A soft-deleted row (`deleted_at` set) is not refused by the database (E5a).

**Why it is not exploitable:**
- Only the JWT secret can mint those tokens, and it can mint any active user anyway.
- GoTrue tokens carry `session_id`, and deleting a user deletes its sessions (E4h: nothing).
- Soft delete of a linked account is refused (P1-T06r I-3).

**Fix:** none needed.
- Re-review this choice if third-party auth, the OAuth server or a Custom Access Token hook is ever enabled (P1-T06r I-1).
- Optional hardening: also refuse `u.deleted_at is not null`.

### I-2 (Info): lifting a ban revives the same unexpired token

**Steps:** B3; B4; sweep `ban_lifted`.

**Result:**
- An admin ban keeps the session row, so after `ban_duration: "none"`, or when a short ban runs out, the same token reads again, with `/user` 200.
- This matches GoTrue.
- It does not apply to the exit flow, which deletes the sessions (B7: the old token stays dead after the re-hire and the unban).

**Fix:** a P5-T03 runbook line. Its row's condition "unless current_person_id() refuses banned users" is now met, so the line should say:
- a dashboard ban now ends database access at once;
- to cut a compromised account off for good, also end its sessions (revoke-sessions, sign-out everywhere, or exit);
- lift a ban only after that.

### I-3 (Info): the ban check depends on the owner bypassing RLS on `auth.users`

**Evidence:** C3c.
- `auth.users` and `auth.sessions` have RLS enabled with 0 policies.
- `postgres` has `rolbypassrls`, so the definer sees the rows (proved by every refused case above).

**What could go wrong:** if a hosted project's migration owner did not bypass RLS, the `not exists` would see no row and the ban check would pass silently. Two things limit this:
- the session check reads `auth.sessions` the same way, so every session-bound token would fail closed (a loud outage, not a leak);
- only session-less tokens, which need the secret, would slip through.

**Fix:** when P1-T23 checks hosted staging that the owner can read `auth.sessions`, also ban a test account there and confirm its token reads nothing.

### I-4 (Info): Realtime

**Evidence:** B8.
- A banned user's socket stays joined, because Realtime checks only the JWT signature and expiry.
- It gets no `postgres_changes` rows, because RLS runs `current_person_id()` with the stored claims for every change. It gets them again once the ban is lifted.
- Public broadcast and presence channels are not covered by RLS at all. Nothing uses them today.

**Fix:** for P1-T09, use private channels only, with `realtime.messages` policies through `current_person_id()` (already in its row). Its test for "a socket joined before sign-out" should also ban the user.

## Other checks

- **Secrets:**
  - `git diff 332975f 78bb3b1`, grepped for `service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|eyJ…|sb_secret_|sb_publishable_`, finds only role names in grant statements, ACL text and test names.
  - My scratch outputs contain no token or key (the same grep finds 0 matches in each file).
  - No `.env` file was read. Keys and the JWT secret were read from `supabase status -o json` into memory only.
- **Web:** `loadMe()` (`web/src/lib/auth/me.ts`) returns null when `rpc('me')` is null, and B1 shows `rpc/me` is null for a banned token. The proxy's `getClaims()` checks only the JWT, so every access decision still goes through `me()` and RLS.
- **Edge functions:** `revoke-sessions` is the only one. It refuses a banned HR (B6).

## Commands run (every database, API and stack command through `dblock.sh run <token>`)

PATH as given in the task. The lock was taken by `go.sh` (one try every 30 s) at 22:40:17Z and released at 22:43:03Z. It was held by `qa-tester P1-T04 r2 mut1` before that.

`run.sh` did these steps in order:
1. `git rev-parse` (`78bb3b1 p1-t06s dirty=0`).
2. `supabase db reset` from `p1-t06s` (migrations up to `20261222220622_13c_ban_check.sql`, then the seed).
3. Checked the function body (`latest=20261222220622 ban_check=true session_check=true`); the script stops if it is not the 13c body.
4. `docker ps`; the Auth server variables (names, enabled flags and URIs only).
5. `cat.sql`, `sweep.sql` and `edge.sql`.
6. `grants.sql` and `roles*.sql`.
7. `rest.sh` and `rest2.sh`.
8. `node attack_ban.mjs … realtime`.
9. `supabase test db`.
10. A final `supabase db reset` from `p1-t06s`.

How the state was kept clean:
- Every SQL probe ran inside `begin … rollback`.
- The API accounts (fictional `harish.test`, `kavya.test` and `asha.test`) were deleted and the people unlinked at the end of the script.
- `public.brands` was removed from the publication.
- The stack was never stopped or started.

The state before and after was the same, except that the run started from the 13b database the previous holder left:
```
pre:   linked=0 audit=544 sessions=0 users=0 slots=0
final: linked=0 audit=544 sessions=0 users=0 latest=20261222220622 pub_tables=0 slots=0
```

Scripts and outputs are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\sec-p1t06s\`:
- `go.sh`, `go.out` and `run.sh`;
- `cat.sql` and `cat.out`;
- `sweep.sql` and `sweep.out`;
- `edge.sql` and `edge.out`;
- `attack_ban.mjs` and `attack.out`;
- `rest.sh`, `rest2.sh` and `*.r7.out` (regression);
- `testdb.out`, `reset1.out` and `reset2.out`.

PASS

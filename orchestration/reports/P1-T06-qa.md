# P1-T06 QA report, round 1

- Tester: qa-tester.
- Date: 2026-12-22.
- Worktree: `admin_panel-p1-t06`, branch `p1-t06`, commit `03cc0fa`. Diff under test: `git diff 8a24b35 03cc0fa`.
- I edited no file in the worktree except this report. Web work ran in a scratch copy made with `git archive 03cc0fa web spec/schema.json supabase/migrations`.
- Every database and stack command ran through `dblock.sh run` under my lock, from 15:06:37Z to 15:22:52Z.
- No `.env` file was read. No key, password or database URL is printed below. Keys were read with `supabase status -o json` into shell variables, and only their lengths were echoed.
- The e2e password was made fresh with `openssl rand -hex 16` plus `Aa1`. It was never printed, and its temporary file is deleted.

## Verdict

**FAIL.**
- One acceptance criterion is not met: a passed `exit_on` does not end access (D-1, High).
- Every other criterion is met with my own evidence. The remaining defects are Low.

## Defects

### D-1 (High): a passed `exit_on` does not end access. The criterion is not met.

**Criterion (P1-T06 row):** "a passed `exit_on` date ends access even if `employment_status` was not changed (helpers or a daily job, with a test)". LOG.md, P1-T03 decision (10), assigns it here: "A past exit_on is P1-T06's."

**Where the gap is:**
- Nothing in the diff reads `exit_on` except the e2e fixture.
- `public.current_person_id()` (00_core_schema, unchanged) checks only `employment_status <> 'exited'`.
- The hook, the linking trigger and `revoke_exited_sessions()` check only `employment_status`.
- The trigger fires only on `UPDATE OF employment_status`.
- No pgTAP or e2e test covers `exit_on`.
- No other task covers it: I searched BUILD_PLAN, LOG.md and docs/02, 04 and 07, and the P1-T12 row has no such job.

**Steps (run live, section 3 of `live.mjs`):**
1. Insert the fictional person `qa.exit2@kigantoglobal.test` with `employment_status = 'notice'` and `exit_on` = today in IST minus 3 days.
2. Sign up through `/auth/v1/signup`. Link with a verified Google identity row. Sign in with the password grant.

**Expected:** access ends: `me()` is null, the sweep ends the sessions, and sign-up is refused.

**Actual:**

```
person: notice exit_on=2026-12-19 today_ist=2026-12-22
sign-up allowed though exit_on passed: 1 account
linked by verified Google identity: t
password grant 200
rpc/me 200 returns the person: true
my_role(): "employee"
revoke_exited_sessions() as postgres ends: 0 people
after sweep: /user 200; banned=f
```

**What a fix needs (the orchestrator decides the design):** treat `exit_on < today (Asia/Kolkata, G-09)` as exited in all of:
- `current_person_id()`, which also covers `me()` and `my_role()`;
- the hook;
- the linking trigger;
- the sweep, so sessions end and the user is banned;
- a pgTAP test for each.

A daily job that flips the status is the other route the criterion allows; P1-T12 has no such job today.

### D-2 (Low): one `/login/test` case answers HTTP 200 instead of 404

**Case:** the build was made with the switch on and without `VERCEL_ENV`, and then runs with `VERCEL_ENV=production`.

**Actual:** the page shows the not-found UI with no form, but the status is 200, not 404. The builder documents this in a page comment.

**Why it is Low:**
- On Vercel, `VERCEL_ENV` is set at both build and runtime. A build with the switch on and `VERCEL_ENV=production` is a static 404 with a real 404 status (build B below).
- The Server Action refuses in that case (V2 below), and the database refuses in production.

### D-3 (Low): the redirect allow-list globs match more than the comment says

**Config:** `config.jsonc` adds `http://localhost:3000/auth/callback?**` and the same entry for 127.0.0.1. The comment says `"?" matches one character (here the literal "?")`.

**Actual:** GoTrue's glob `?` matches any one character other than a separator, so these paths are also allowed:

```
http://localhost:3000/auth/callbackX/evil -> ALLOWED
http://localhost:3000/auth/callbacks      -> ALLOWED
http://localhost:3000/auth/callback.evil  -> not allowed
https://localhost:3000/auth/callback?x=1  -> not allowed   (scheme pinned)
http://localhost:3001/auth/callback?x=1   -> not allowed   (port pinned)
http://localhost:3000/other               -> not allowed
```

- Scheme, host and port stay pinned. The path is pinned only up to `/auth/callback` plus one character, on the app's own origin.
- Fix: escape the `?` (gobwas/glob supports `\?`), or fix the comment.

**Related note for P1-T23 (not a P1-T06 defect):** GoTrue also allows any URL on the site URL's own hostname, whatever the port, scheme or path:

```
http://127.0.0.1:3001/auth/callback?x=1 -> ALLOWED
https://127.0.0.1:3000/auth/callback?x=1 -> ALLOWED
```

The staging site URL needs the same thought.

### D-4 (Low): the e2e exit fixture breaks a later local `supabase test db`

**Cause:** `web/e2e/f1-sign-in.spec.ts` upserts the person `a0000000-0000-4000-8000-0000000000e1` and leaves it in the database. That id is also inserted by P1-T02's `supabase/tests/helpers/01_identity.test.sql`.

**Effect:** after e2e, `supabase test db` on the same database fails in three files other than the 2 known ones, until a reset.

```
psql: .../01_identity.test.sql:108: ERROR:  duplicate key value violates unique constraint "people_pkey"
DETAIL:  Key (id)=(a0000000-0000-4000-8000-0000000000e1) already exists.
  Parse errors: Bad plan.  You planned 45 tests but ran 44.
qa_p1t02_probes: Failed test 38 (have 15 want 14), Failed test 40 (have 47 want 46)
seed_shape: Failed tests 1, 3-5, 7 ("seed: 14 people" ...)
Files=10, Tests=2868 ... Result: FAIL
```

**Notes:**
- CI is not affected, because `supabase test db` runs before e2e.
- The build report says "the pgTAP file is also safe after e2e". That is true for `auth_hook.test.sql` only.
- Fix: pick a fixture id no other test uses. Optionally also delete the fixture at the end, or note the order rule.

### Observations (not defects)

- **`authenticated` and `people.auth_user_id`.** `authenticated` still holds UPDATE on `public.people`, including `auth_user_id` (Supabase default grants: `has_column_privilege` = t). It cannot use it today, because `people` has no UPDATE policy:
  - PostgREST PATCH of its own `auth_user_id`, and of another person's: `200 []`, with nothing changed;
  - SQL `update ... returning`: 0 rows.

  The plan gives the column revoke to P1-T04. It must land before any UPDATE policy on `people` exists.
- **Trailing-dot addresses never reach the hook.**
  - Supabase Auth refuses them first with `400 validation_failed "Unable to validate email address: invalid format"`, not the hook's 403.
  - That check depends only on the address format, so it reveals nothing about the allowlist.
  - Called directly, the hook refuses trailing dots with the fixed refusal.
- **`.github/workflows/ci.yml` is changed in this commit.** It holds the F1 e2e settings step and the new `functions` (Deno) job. Decision 6 says the architect edits it, and the content matches the builder's request.

## Write paths

`git diff --name-only 8a24b35 03cc0fa` lists 25 files. All are in the task's Writes, plus decision 6's widening (`routes`/`callback` and their tests, `me.test.ts`, `.env.example`, `supabase/tests/auth/`, `web/e2e/f1-sign-in.spec.ts`) and `ci.yml` (architect). Nothing else changed. `git status --porcelain --untracked-files=all` in the worktree was empty before this report.

## Acceptance criteria, each with my evidence

| Criterion | Result | Evidence (sections below) |
|---|---|---|
| Wrong domain is refused | met | A1 live 403 with the fixed text; A2 hook via SQL; M1 mutation caught |
| Unknown person is refused | met | A1 (`.test` and `.com`), A2 |
| Exited person loses access within 1 minute | met | A3: all checks done 514 ms after the update started; e2e test 14 passed |
| A passed `exit_on` ends access | **NOT met** | D-1 |
| e2e F1 | met | E: 22 passed, 1 skipped by design |
| Email sign-up off, or the hook refuses every provider but Google, apart from the test sign-in | met | A1: the email provider is refused outside `.test`; A2: phone, azure, `"google "`, github and SSO are refused; pgTAP adds anonymous and no provider |
| Test sign-in accepts only `kigantoglobal.test` | met | A1, A2 (email provider, `.com` person: refused); W2 mutation; e2e 12; V4 |
| Test sign-in impossible in production | met | P (builds A, B, C); V2 and V3 (Server Action posted directly); M4 and W1 mutations; pgTAP `app.environment = production` |
| Test sign-in never links `auth_user_id` | met | L: live after e2e, `jai.test` signed in by the test sign-in has `auth_user_id = null` and 0 `sign_in` audit rows; `qa.allowed` after a password grant: null, `me()` null; SQL: an email identity with `email_verified` true is not linked; M6 mutation |
| Domain edge-case tests (case, subdomains, trailing dots, plus addressing) | met | A1 and A2; pgTAP section 2 |
| Lower case on both sides | met | A1 (upper-case sign-up allowed, stored lower case); A2 (upper-case Google allowed); pgTAP mixed-case stored domain |
| Hook executable only by `supabase_auth_admin` | met | A2 grants line; `authenticated` gets 42501; Data API `rpc/before_user_created` gives 404 |
| Linking tested with a Google identity row in pgTAP | met | pgTAP section 3 passes; my SQL probes L |
| Google stays off in `config.jsonc` | met | Auth container: `GOTRUE_EXTERNAL_GOOGLE_ENABLED=false` |
| Redirect entries pin scheme, host and path, no wildcard hosts | partly | No wildcard host; scheme and host are pinned; the path is loose by one character (D-3) |
| An exited person's 1-hour token: revoke-sessions plus RLS enforce exits | met for `employment_status` | A3: the session is gone, refresh is refused, the user is banned, and `me()` is null at once. For a passed `exit_on`, see D-1 |

### Item 9: the final migration text applied for the first time

Run from the p1-t06 worktree under my lock:

```
$ supabase db reset
Applying migration 20261222125112_00_core_schema.sql...
Applying migration 20261222133231_01_helpers.sql...
Applying migration 20261222133534_05_audit.sql...
Applying migration 20261222150000_13_auth_hook.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Finished supabase db reset on branch p1-t06.
```

```
$ supabase test db
.../auth/auth_hook.test.sql ............ ok
.../helpers/00_search_path.test.sql .... ok
.../helpers/01_identity.test.sql ....... ok
.../helpers/02_working_time.test.sql ... ok
.../helpers/qa_p1t02_probes.test.sql ... ok
.../rls/00_rls_guard.test.sql .......... ok
.../schema/00_spec_columns.test.sql .... ok
.../seed/seed_shape.test.sql ........... ok
.../triggers/audit.test.sql ............ ok
.../triggers/qa_p1t05_probes.test.sql ..
# Failed test 3: "masked columns per table match spec/schema.json pii flags plus the secret-like list"
# Failed test 11: "only postgres and service_role may insert into audit_log; authenticated and anon may not"
Failed 2/27 subtests
Files=10, Tests=2869,  9 wallclock secs
Result: FAIL
```

- The migration applies cleanly.
- The total is 2869. The only failures are the 2 known ones in `qa_p1t05_probes.test.sql` (tests 3 and 11, pending on another branch).
- `auth_hook.test.sql` passes 111 of 111.

### Auth container after `supabase stop` and `supabase start` from p1-t06

Setting names only:

```
GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED=true
GOTRUE_HOOK_BEFORE_USER_CREATED_URI=pg-functions://postgres/auth_hooks/before_user_created
GOTRUE_PASSWORD_MIN_LENGTH=12
GOTRUE_PASSWORD_REQUIRED_CHARACTERS=abcdefghijklmnopqrstuvwxyz:ABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789
GOTRUE_EXTERNAL_GOOGLE_ENABLED=false
GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED=false
GOTRUE_EXTERNAL_PHONE_ENABLED=false
GOTRUE_SECURITY_MANUAL_LINKING_ENABLED=false
GOTRUE_URI_ALLOW_LIST=http://127.0.0.1:3000/auth/callback,http://127.0.0.1:3000/auth/callback?**,http://localhost:3000/auth/callback,http://localhost:3000/auth/callback?**
health 200
```

### A1. The hook, live through `POST /auth/v1/signup`

- Email provider, fictional people inserted by me.
- "REFUSED-FIXED" means status 403 and `msg` equal to the hook's refusal text.

```
  REFUSED-FIXED  403 unknown  unknown person, .test
  REFUSED-FIXED  403 unknown  unknown person, .com (email provider)
  REFUSED-FIXED  403 unknown  exited person
  REFUSED-FIXED  403 unknown  disallowed domain
  REFUSED-FIXED  403 unknown  look-alike kigantoglobal.com.evil.example
  REFUSED-FIXED  403 unknown  look-alike evil-kigantoglobal.com
  REFUSED-FIXED  403 unknown  look-alike sub.kigantoglobal.com
  REFUSED-FIXED  403 unknown  look-alike kigantoglobal.test.evil.example
  REFUSED-FIXED  403 unknown  look-alike evil-kigantoglobal.test
  REFUSED-FIXED  403 unknown  look-alike sub.kigantoglobal.test
  OTHER  400 validation_failed  trailing dot .test.  msg="Unable to validate email address: invalid format"
  OTHER  400 validation_failed  trailing dot .com.  msg="Unable to validate email address: invalid format"
  REFUSED-FIXED  403 unknown  plus-addressed known person
  OTHER  400 validation_failed  upper-case trailing dot  msg="Unable to validate email address: invalid format"
  REFUSED-FIXED  403 unknown  email provider outside .test (known person on kigantoglobal.com)
  REFUSED-FIXED  403 unknown  upper-case email provider outside .test
  distinct 403 bodies: 1
  auth.users rows created for refused addresses: 0
  allowed cases:
    200 known .test person, lower case
    200 known .test person, UPPER/mixed case; stored as: qa.upper@kigantoglobal.test
    people.auth_user_id after email sign-up (allowed, upper): null, null
    password grant (what the test sign-in does): 200; linked after: null; me() = null
```

- Every hook refusal is byte-identical (1 distinct body).
- The trailing-dot cases are refused earlier by Supabase Auth (see Observations).

### A2. The hook called directly, as `supabase_auth_admin`

`hook.sql`, run in a rolled-back transaction. `OK` means the result matched the expectation: `refused` is byte-equal to `auth_hooks.refusal()`, and `allowed` is `{}`.

```
OK    refused  google, unknown person .test
OK    refused  google, unknown person .com
OK    refused  google, exited person
OK    refused  google, disallowed domain
OK    refused  google, kigantoglobal.com.evil.example
OK    refused  google, evil-kigantoglobal.com
OK    refused  google, sub.kigantoglobal.com
OK    refused  google, trailing dot .com.
OK    refused  google, trailing dot .test.
OK    refused  google, upper-case + trailing dot
OK    refused  google, plus-addressed known person
OK    refused  google, email_verified false
OK    refused  google, email_verified "false"
OK    refused  google, email_verified missing
OK    refused  google, email_verified 1
OK    refused  email provider, known person on .com
OK    refused  email provider, upper-case .com
OK    refused  phone provider
OK    refused  azure provider, verified
OK    refused  provider "Google " with a space
OK    refused  email with a newline inside
OK    refused  email with a NBSP
OK    refused  email with a zero-width space in domain
OK    allowed  ALLOWED google verified, .com person
OK    allowed  ALLOWED google verified, UPPER .com
OK    allowed  ALLOWED email provider, .test person
OK    allowed  ALLOWED google, notice status person
distinct refusal bodies: 1
execute hook: supabase_auth_admin=true anon=false authenticated=false service_role=false public_in_acl=false
NOTICE:  authenticated: permission denied (42501)
```

Through the Data API, with an employee's token:

```
rpc to auth_hooks functions through the Data API: link_person_from_identity 404; before_user_created 404
```

### L. Linking (`hook.sql`, rolled back, plus live checks)

```
unverified google (false):            linked=false
unverified google ("false"):          linked=false
google, no email_verified:            linked=false
email provider, verified true:        linked=false
github, verified true:                linked=false
provider "Google" (capital), verified: linked=false
google verified, mixed case:          linked to u3=true
second user, same address:            still u3=true
linked user identity -> other address: qa.l4 linked=false, qa.l3 still u3=true
unverified then verified on update:   linked=true
exited person, verified google:       linked=false
authenticated UPDATE own auth_user_id: rows=0
qa.l3 still u3 after the attempt: true
```

Live, after e2e:

```
jai.test account exists=true provider=email sessions=2 people.auth_user_id=null sign_in audit rows for jai=0
```

Live, as `qa.emp` (an employee):

```
column privilege authenticated UPDATE(auth_user_id): t; table UPDATE: t; update policies on people: 0
PATCH own people.auth_user_id via PostgREST: 200 []
PATCH another person's auth_user_id to own user: 200 []
db after: qa.emp still linked to own user: t; qa.allowed auth_user_id: null
```

What this shows:
- Links come only from a verified Google identity.
- The test sign-in never links.
- A person linked to a live account is never relinked.
- `authenticated` cannot change the link today, through RLS. The column privilege is P1-T04's (see Observations).

### A3. Exit, live timing (re-measured)

Setup: the fictional `qa.exit1` was signed up, linked through a verified Google identity, and signed in twice.

```
before: rpc/me 200 person=true; /user 200; sessions=3
exit update committed in 472 ms; all checks done 514 ms after the update started
after: rpc/me 200 body=null
after: GET /auth/v1/user session1 403 session_not_found; session2 403 session_not_found
after: refresh session1 400 refresh_token_not_found; session2 400 refresh_token_not_found
after: new password grant 400 user_banned
db: sessions=0 refresh_tokens=0 banned_100y=true
```

- The 472 ms includes `docker exec psql` start-up.
- After the e2e run, the e2e exit fixture shows `sign_in audit rows=1`, `first_sign_in_at set=true`, `banned=true`, `sessions=0`. Its audit actions are `insert,update,sign_in,update,update`.

### R. revoke-sessions edge function

Served by the stack's edge runtime from the p1-t06 worktree.

```
  401  POST, no token: {"error":"unauthorized"}
  401  POST, bad token: {"error":"unauthorized"}
  401  POST, forged JWT (alg none): {"error":"unauthorized"}
  401  POST, publishable key as bearer: {"error":"unauthorized"}
  401  POST, anon key as bearer: {"error":"unauthorized"}
  401  POST, service role key as bearer: {"error":"unauthorized"}
  401  POST, x-cron-secret (none configured): {"error":"unauthorized"}
  403  POST, employee JWT: {"error":"forbidden"}
  405  GET, HR JWT: {"error":"method_not_allowed"}
  405  PUT, HR JWT: {"error":"method_not_allowed"}
  qa.sweep exited without the trigger: sessions=2
  200  POST, HR JWT: {"ok":true,"people":1,"sessions_ended":2}
  qa.sweep after: sessions=0 banned=t
  200  POST, HR JWT, second run: {"ok":true,"people":0,"sessions_ended":0}
  401  POST, HR JWT after HR exited: {"error":"unauthorized"}
```

- `verify_jwt = false` is in effect: a call with no token reaches the handler's own 401 body.
- The 500 and 503 paths are not reachable live; they are covered by `handler.test.ts`.
- Deno is not installed here, so `deno check` and `deno test` were not run locally. They run in the new CI `functions` job.

### P. `/login/test`: the 404 page and the production gate

Production builds in my copy, served on 127.0.0.1:3461.

| Build env | Route | Run env | Status | Form | Test words |
|---|---|---|---|---|---|
| A: switch unset | `○ /login/test` | unset | 404 | 0 | 0 |
| A: switch unset | | `KIGANTO_TEST_SIGN_IN=on` | 404 | 0 | 0 |
| B: switch on and `VERCEL_ENV=production` | `○ /login/test` | the same | 404 | 0 | 0 |
| C: switch on | `◐ /login/test` | on | 200 | 1 | 2 |
| C | | on and `VERCEL_ENV=production` | 200 (D-2) | 0 | 0 |
| C | | unset | 200 (D-2) | 0 | 0 |
| C | | `KIGANTO_TEST_SIGN_IN=On` (wrong case) | 200 (D-2) | 0 | 0 |

**The Server Action, posted directly.**
- Request: `Next-Action` header, React reply encoding, a real test account and the e2e password.
- Build: the e2e build (switch on, Supabase settings inlined), run under each env below.

```
V1-switch-on-control: status=200 redirect=/;push session_cookie=true message="(none)"
V2-switch-on-VERCEL_ENV=production: status=200 redirect=- session_cookie=false message="Test sign-in is not available here."
V3-switch-unset: status=200 redirect=- session_cookie=false message="Test sign-in is not available here."
V3b-switch-ON-uppercase: status=200 redirect=- session_cookie=false message="Test sign-in is not available here."
V4-switch-on-company-domain: status=200 redirect=- session_cookie=false message="Use a test account address"
V5-switch-on-VERCEL_ENV=preview: status=200 redirect=/;push session_cookie=true message="(none)"
```

- The action refuses in production and when the switch is off, even when the page is bypassed.
- It refuses `kigantoglobal.com` addresses before any Supabase call.
- Preview (staging) is allowed by design.

### E. Web gates and e2e (scratch copy, `pnpm install --offline`)

```
$ pnpm lint           -> exit 0
$ pnpm format:check   -> All matched files use Prettier code style! (exit 0)
$ pnpm typecheck      -> ✓ Types generated successfully (exit 0)
$ pnpm test           -> Test Files  20 passed (20) / Tests  393 passed (393) (exit 0)
$ pnpm build          -> ✓ Compiled successfully; ○ /login/test (switch unset) (exit 0)
```

**e2e in CI-like mode.** Settings, as the CI step sets them:
- `CI=1`;
- `KIGANTO_TEST_SIGN_IN=on`;
- `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from `supabase status -o json`;
- `E2E_TEST_PASSWORD`, fresh;
- `E2E_DATABASE_URL` from `.DB_URL`. Its port was rewritten to the container's 5432, because this machine has no psql and `E2E_PSQL` runs psql through `docker exec`.

```
  ✓   1 … the sign-in hook refuses › an unknown person on an allowed domain
  ✓   2 … the sign-in hook refuses › a wrong domain, with the hook's refusal
  ✓   3 … the sign-in hook refuses › an unknown person on the company domain
  ✓   4-8 … the domain edge cases (sub., .example.com suffix, evil prefix, +e2e, trailing dot)
  -  10 … the test sign-in › is a 404 page where it is switched off
  ✓   9 … a refused Google sign-in shows the not-allowed message
  ✓  12 … where it is switched on › refuses an address that is not on the test domain
  ✓  11 … where it is switched on › signs a test account in and goes to the deep link
  ✓  13 … where it is switched on › gives one plain answer for a wrong password
  ✓  15-23 smoke.spec.ts (9 tests)
  ✓  14 … an exited person › loses access within one minute (2.4s)
  1 skipped
  22 passed (30.9s)
```

- No retries and no flaky tests.
- Test 10 skips itself when the switch is on. Builds A and B above cover the switch-off case.

**Spec check:**
- `python spec/spec.py`: `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`.
- `git diff --exit-code` and `git status --porcelain --untracked-files=all` on the generated paths: empty.

**Key guard:** the CI `git grep` pattern finds no hits in `web/` at `03cc0fa`.

### M. Mutation checks: each one fails tests, and each is restored byte-identical

**Database.**
- Each function was changed in place with `create or replace` from its own `pg_get_functiondef`, run against `supabase test db supabase/tests/auth/auth_hook.test.sql`, then restored.
- The restore check is md5 of `pg_get_functiondef`, plus a final check against the definitions straight after a fresh `db reset`.

```
baseline: PASS no failures
M1 hook domain check removed: FAIL, Failed 1/111 — 35: known person on a domain that is not allowed: refused — restored identical: True
M2 hook exited check removed: FAIL, Failed 2/111 — 61, 62: exited person (Google, email provider): refused — restored identical: True
M3a hook verified-identity check removed: FAIL, Failed 2/111 — 40: Google, address not verified; 41: no email_verified claim — restored identical: True
M3b link trigger verified-identity check removed: FAIL, Failed 1/111 — 70: unverified Google address: not linked — restored identical: True
M4 DB test-sign-in production gate removed: FAIL, Failed 3/111 — 55, 56: app.environment = production; 58: unknown value — restored identical: True
M5 exit trigger made a no-op: FAIL, Failed 4/111 — 98 sessions deleted, 99 refresh tokens deleted, 100 user banned, 103 sweep after trigger — restored identical: True
M6 link trigger accepts the email provider: FAIL, Failed 3/111 — 69 never linked, 82 unlinked session writes nothing, 84 me() null — restored identical: True
after all restores: PASS no failures
every mutated function identical to its pristine definition: True
```

My first mutation run wrote CRLF into the restored function bodies (Python text mode on Windows). It is superseded:
- I reset the database;
- I reran the checks with binary IO (above, all identical);
- a fresh `db reset` and the final restore from `admin_panel-p1` followed later.

**Web.**
- Edited in the scratch copy only, never the worktree.
- Tests run: vitest on `gate.test`, `actions.test` and `callback.test`.
- Restore check: sha256 of each file before and after.

```
baseline: 60 passed (60)
W1 web production gate removed (VERCEL_ENV check): 2 failed — gate.test "is off when the setting is on in Vercel production", actions.test "is refused in Vercel production even with the setting on" — restored byte-identical: True
W2 web test-domain check widened to any domain: 6 failed — 5 parseTestEmail refusals + actions.test non-test address — restored byte-identical: True
W3 Server Action switch check removed: 1 failed — actions.test "is refused in Vercel production even with the setting on" — restored byte-identical: True
W4 callback no longer maps the hook refusal: 1 failed — callback.test "reports the sign-in hook's refusal as not_allowed" — restored byte-identical: True
after restores: 60 passed (60)
```

The copy's `gate.ts`, `actions.ts` and `callback.ts` have the same sha256 as `03cc0fa`.

## Stack and lock

- **Lock.** Taken 15:06:37Z with `dblock.sh take`, token checked by the helper for every command, released 15:22:52Z.
- **Order of work:**
  1. `supabase db reset` from p1-t06 (first);
  2. `supabase test db`;
  3. `supabase stop`, then `supabase start` from p1-t06, so the hook is on;
  4. the probes;
  5. a second `db reset` before the mutation rerun;
  6. e2e;
  7. a pgTAP run after e2e (D-4).
- **Restore before release:**
  - `supabase stop`;
  - `supabase start` from `C:\Users\ADMIN\Downloads\admin_panel-p1` (`06538cc`);
  - `supabase db reset` there: migrations 00, 01 and 05, "Finished supabase db reset on branch p1-foundation";
  - `/auth/v1/health` answers 200, and the auth container is back to `GOTRUE_PASSWORD_MIN_LENGTH=6` with no hook.
- **Test data.** Every account I made used `@kigantoglobal.test` or `.example` addresses, except one fictional `qa.person@kigantoglobal.com` people row. That row's sign-up was refused, and the final reset removed it.

## Scratch files

All in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qa-p1t06\`:

| File | What it holds |
|---|---|
| `live.mjs`, `live1.out` | Live probes A1, A3, D-1, linking and revoke-sessions |
| `hook.sql`, `hook1.out` | Hook and linking probes in SQL |
| `mut.py`, `mut2.out` | Database mutation checks |
| `webmut.py`, `webmut.out` | Web mutation checks |
| `action.mjs` | Direct Server Action probe |
| `probe-page.sh` | Page status probe |
| `testdb1.log` | First full `supabase test db` run |
| `testdb2.log` | Full run after e2e |
| `e2e1.log` | e2e run |
| `gate-*.log` | Web gates |

FAIL

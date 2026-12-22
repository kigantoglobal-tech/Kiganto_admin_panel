# P1-T06 security review

Reviewer: security-reviewer. Date: 2026-12-22. Worktree `admin_panel-p1-t06`, branch `p1-t06`, commit `03cc0fa`. Change reviewed: `git diff 8a24b35 03cc0fa`.

Read first: `.claude/agents/security-reviewer.md`, `CLAUDE.md`, the P1-T06 and P1-T06a rows in BUILD_PLAN.md, the LOG.md line `P1-T06 | - | DECISION` (decisions 1 to 16), docs/02 F1 and F24, docs/04, and `orchestration/reports/P1-T06-build.md`.

## Verdict

**FAIL.** One High finding: a passed `exit_on` does not end access. This is a P1-T06 security criterion, and LOG.md (P1-T03 decision 10) assigns it to this task. Nothing in the change implements it, and the build report does not list it.

The rest of the design holds up well, live as well as on paper:
- the hook gives one identical refusal for every reason;
- exit by status ends access at once, even in a race with a token refresh;
- grants are tight;
- the test sign-in cannot run in a production deployment.

| # | Severity | Finding |
|---|---|---|
| H-1 | High | A passed `exit_on` does not end access |
| M-1 | Medium | GoTrue's automatic identity linking can turn a password account into a person; the linking trigger only looks at the new identity row |
| L-1 | Low | `?` in the redirect globs is a one-character wildcard, not a literal `?` |
| L-2 | Low | The `sign_in` audit IP is chosen by the client on the local stack |
| L-3 | Low | The e2e psql guard checks only the URL host part |
| L-4 | Low | Admin-API accounts bypass the hook (accepted risk); a database guard is cheap |
| L-5 | Low | On staging the email provider also serves magic links, recovery and email change for real staff |
| L-6 | Low | The test sign-in has no per-client limit, so all visitors share one Supabase Auth bucket |

## Findings

### H-1 (High): a passed `exit_on` does not end access

**Requirement.** BUILD_PLAN P1-T06: "a passed `exit_on` date ends access even if `employment_status` was not changed (helpers or a daily job, with a test)".

**What the code does.** Every access decision looks only at `employment_status <> 'exited'`:
- `public.current_person_id()` (P1-T02, unchanged here);
- `auth_hooks.before_user_created`;
- `auth_hooks.link_person_from_identity`;
- `auth_hooks.record_sign_in`;
- `public.revoke_exited_sessions()`;
- `public.me()`, through `current_person_id()`.

`exit_on` appears in no function, test or report line, except where the pgTAP exit test sets it together with `exited`.

**Effect.** A person whose last working day has passed, while HR has not yet flipped the status (for example still `notice`), keeps everything:
- full access;
- their sessions and refresh tokens;
- the ability to create a first account.

**Evidence** (live, local stack with this worktree's config, fictional `.test` fixtures; probe 5a):

```
--- 5a. passed exit_on, status not changed (notice):
me() with exit_on 3 days ago: {"person":"probe.exit@kigantoglobal.test","status":"notice"}
sweep picks them up? 0 rows
/auth/v1/user: 200
--- a person whose exit_on has passed but status is still notice (probe.pastexit):
200 | {"id":"uuid","email":"probe.pastexit@kigantoglobal.test","error_code":null,"msg":null}   <- the hook let a new account be made
```

**Fix.**
1. Add one predicate and use it everywhere access is decided. `exit_on` is the last working day as a local date (G-09), so access ends when that day ends in Asia/Kolkata. For example, a helper `public.person_has_access(status, exit_on)` that is true when status is not `exited` and `exit_on is null or exit_on >= work.local_date(now())`.
2. Use the predicate in:
   - `current_person_id()` (a `create or replace` in this unmerged migration is fine);
   - the hook;
   - the linking trigger;
   - `record_sign_in`;
   - `revoke_exited_sessions()`. The sweep must also ban users whose `exit_on` has passed, so P1-T12's daily cron ends their sessions. Today it selects `employment_status = 'exited'` only.
3. Add pgTAP cases:
   - `exit_on` = yesterday with status `notice`: `current_person_id()` and `me()` are null, the hook refuses, linking refuses, and the sweep bans and deletes sessions;
   - `exit_on` = today or tomorrow: still allowed.

### M-1 (Medium): automatic identity linking can turn a password account into a person

**The gap.** `link_person_from_identity()` checks only the new `auth.identities` row: provider `google`, `email_verified` true, an allowed domain, and a matching person. It does not check whether the auth user receiving that identity was created by that Google account.

**How GoTrue links.** Supabase Auth links identities automatically by email.
- In `internal/models/linking.go`, `DetermineAccountLinking` puts `email` and `google` in the same "default" linking domain.
- A new verified Google identity whose email matches an existing user's email identity therefore gets the decision `LinkAccount` to that existing user.
- No new user is created, so the hook cannot stop this. The hook is consulted before the decision, and it passes because the person exists.

**Two ways in.**
- **Email change.** A password (test) account changes its email to the target's address. The hook runs only on user creation, so it never sees the change. When the target later signs in with Google, the Google identity is added to the password account, and the trigger links the person to it. Whoever knows the password then signs in as that person.
- **Address recycling.** A Workspace address that once belonged to a linked user is reused for a new Google account. The new account gets a different Google `sub` but auto-links to the old, already linked user.

**Evidence** (live, local; probes 4 and 4b):

```
PUT /user email -> probe.victim: 200 {"email":"jai.test@kigantoglobal.test","new_email":"probe.victim@kigantoglobal.test","email_change_sent_at":true,...}
mailpit messages: [{"to":["probe.victim@kigantoglobal.test"],...},{"to":["jai.test@kigantoglobal.test"],...}]
auth.users jai after: email=probe.victim@kigantoglobal.test email_change= confirmed=true has_password=true
identity email email=probe.victim@kigantoglobal.test
--- now Google signs the real owner of probe.victim in; GoTrue LinkAccount adds a Google identity to the SAME user (simulated row):
people probe.victim auth_user_id = jai user? true
password grant as probe.victim@kigantoglobal.test then me(): {"person":"probe.victim@kigantoglobal.test","role":"employee"}

(4b) PUT /user email -> probe.other@site.example: 200 ... new_email "probe.other@site.example"
  follow link of message 2: 303 ; now: email=probe.other@site.example email_change= confirm_status=0
```

What the evidence shows:
- One click on the link sent to the new address completed the change. Locally, autoconfirm is on, so secure email change needs only one of the two links, and every mail lands in the local Mailpit.
- 4b moved a test account onto a domain the hook would refuse.
- The Google identity row in probe 4 is a stand-in for GoTrue's `LinkAccount` insert, because Google is off.
- The e2e exit fixture links a password account the same way. That contradicts the criterion "the test sign-in never links `auth_user_id`".

**Where it can be exploited.**
- **Local stack:** once P1-T06g turns Google on locally. Anyone who can reach the local API and Mailpit can do it, and the LAN exposure is the open, accepted P0-T03 risk H-1. Local data is fictional.
- **Staging:** blocked today only because staging should have `enable_confirmations = true` and secure email change on. Then the old `.test` address must also confirm, and it cannot receive mail. Those are dashboard settings that nothing in the repository pins or tests.
- **Production:** the email provider is meant to be off. Address recycling stays possible wherever Google is on.

**Fix.**
1. In `link_person_from_identity()`, do not link, and preferably raise so the sign-in fails closed, when:
   - the auth user has any identity other than this Google identity, or a non-empty `encrypted_password`;
   - or the user already has a Google identity with a different `provider_id`;
   - or the user is already linked.

   To keep the e2e fixture, the first rule may skip addresses on the test domain where `test_sign_in_enabled()` is true. Real domains then never link a password account.
2. Add a `before update of email on auth.users` trigger that refuses an email change:
   - for any user linked to a person;
   - for any email-provider user, to an address outside the test domain.
3. P1-T23: record staging's `enable_confirmations` and secure email change settings as checked settings. For example, a CI check through the Management API, or the `[remotes]` section of config if the CLI supports it.

### L-1 (Low): `?` in the redirect globs is a wildcard

**The claim.** `config.jsonc` says `"?" matches one character (here the literal "?")`.

**What happens.** In GoTrue's globs (gobwas/glob, compiled with separators `.` and `/`), `?` matches any one character other than those separators. So `http://localhost:3000/auth/callback?**` also accepts `/auth/callbackX/<anything>`.

**Evidence** (probe 8, `GET /auth/v1/verify` with a bogus token):

```
http://localhost:3000/auth/callbackX/../../steal  ->  http://localhost:3000/steal     (accepted)
http://localhost:3000/auth/callback/../../steal   ->  http://127.0.0.1:3000/         (refused, site_url)
http://evil.example/auth/callback                 ->  http://127.0.0.1:3000/         (refused)
http://localhost:3000.evil.example/auth/callback?x ->  http://127.0.0.1:3000/         (refused)
http://localhost:3000@evil.example/auth/callback?x ->  http://127.0.0.1:3000/         (refused)
http://127.0.0.1:9999/other-port                  ->  accepted (GoTrue: site_url host on loopback, any port)
```

**Why the risk is low.**
- The host stays pinned.
- The PKCE code is useless without the verifier cookie.
- GoTrue already allows any path on the `site_url` origin, and any port or scheme on loopback.

**Fix.**
- Escape the character (`"http://localhost:3000/auth/callback\\?**"`; gobwas supports `\` escapes) and check it live; or keep the entries and correct the comment.
- Give P1-T23's staging list the same shape.

### L-2 (Low): the `sign_in` audit IP is chosen by the client on the local stack

**Evidence.** A password grant sent with `X-Forwarded-For: 203.0.113.77` produced `audit sign_in rows ... ip: 203.0.113.77`.

**Why.** GoTrue takes the first valid `X-Forwarded-For` entry unless the platform header is present. P1-T05's `audit.request_ip()` uses the same rule. Hosted Supabase sets its own forwarding header, so this may hold only locally.

**Fix.**
- P1-T23: confirm on staging.
- Until then, treat `audit_log.ip` as advisory (P5-T01).

### L-3 (Low): the e2e psql guard checks only the URL host part

**The gap.** `isLocalDatabase()` reads `new URL(url).hostname`. libpq also accepts the parameters `host`, `hostaddr` and `service` in the query string. So `postgresql://u@127.0.0.1/postgres?host=db.remote.example` passes the check but can connect elsewhere.

**Risk.** The value comes from CI or a developer, so this is a guard against mistakes. It was not exploited live.

**Fix.** Refuse a URL with any query string, and refuse when `PGHOST`, `PGHOSTADDR` or `PGSERVICE` is set.

### L-4 (Low): admin-API accounts bypass the hook (decision 10, accepted)

**Judgement.** Acceptable while only CI and edge functions hold the secret key, and CI makes only `.test` accounts. Combined with M-1, though, an admin-created password account at a staff address becomes that person at their first Google sign-in.

**Fix.** A `before insert on auth.users` trigger that refuses `raw_app_meta_data->>'provider' = 'email'` outside the test domain, or whenever `test_sign_in_enabled()` is false. Then "no password accounts in production" becomes a database fact instead of a dashboard setting.

### L-5 (Low): staging's email provider also serves real staff

The email provider stays on in staging for the test sign-in. That also enables these for Google-created staff accounts:
- `/auth/v1/otp` magic links;
- `/auth/v1/recover`;
- email change.

**Effects.**
- Anyone can make Supabase Auth send magic-link or recovery mail to staff addresses. This is a nuisance, and it looks like phishing even though it comes from the real sender.
- A staff member can end up with a password on staging.
- `/otp` with `create_user: false` reveals whether an account exists.

This finding is static: I have no staging access.

**Fix** (P1-T23), either of:
- a Send Email hook on staging that drops mail to any address outside `kigantoglobal.test`;
- or the email provider off on staging, with CI test sessions made another way.

### L-6 (Low): the test sign-in has no per-client limit

**The gap.** The Server Action calls Supabase Auth from the web server. Auth's per-IP limit (`sign_in_sign_ups`, 30 per 5 minutes) therefore sees one address for every visitor. An outsider can use up that bucket and block staging e2e. Guessing the 128-bit CI password is not realistic.

**Fix** (P1-T23), either of:
- Vercel Deployment Protection on staging, with a bypass token for CI;
- a per-client limit in the action.

## Checked and found sound

### Account linking

- **Unverified Google address, or a non-Google provider:** not linked (pgTAP section 3).
- **Second identity on an already linked user:** the trigger returns early, so one auth user links to one person. The hole that remains is the auto-link itself (M-1).
- **Email changed after linking:** the link stays on `auth_user_id`, and authorisation never reads the JWT email.
- **Plus addressing, subdomains, trailing dots:** all refused.
  - `asha.test+sec@` gives the hook's 403.
  - `sub.kigantoglobal.test` gives the hook's 403.
  - `kigantoglobal.test.` gives Supabase Auth's own 400 `validation_failed`.
- **Unicode:**
  - Cyrillic look-alikes are refused (pgTAP).
  - `lower()` folds U+212A KELVIN SIGN to `k` (ICU `en_US.UTF-8`), so the hook accepts `Kavya.test@...` under Google.
  - Supabase Auth folds the same way: the stored address was plain `kavya.test@kigantoglobal.test`. The hook and Auth agree, so there is no mismatch to exploit.

### The hook

- **One refusal for every reason.** Wrong domain, unknown person, exited person, plus-address and subdomain all returned the same 403 body (same SHA-256 prefix `e49eca6ad01a`).
- **No staff enumeration.** The email provider is refused for `kigantoglobal.com` before the `people` lookup, so outsiders cannot list staff. The Google path needs a verified company Google account.
- **Accounts on the local stack.** Locally, sign-up of an existing account answers `422 user_already_exists`: confirmations are off, and this is local only.

### Exit by status

**Live probe 5b and after.** Ending access is immediate:
- `me()` is null and `my_role` is null;
- `/auth/v1/user` gives `session_not_found`;
- a refresh gives `refresh_token_not_found`;
- a new password grant gives `user_banned`;
- `banned_until` is 100 years ahead, and the user has 0 sessions and 0 refresh tokens.

**Race.** A refresh sent while the exit transaction was still open waited 3,319 ms. It then got `400 session_not_found` and no new token.

**An existing access token until expiry.** PostgREST still accepts the JWT, but every helper returns null. Live, on this branch:
- no public table has a policy yet;
- no table or view is readable without RLS;
- the only public functions `authenticated` can execute are `current_person_id`, `in_line_of`, `is_top`, `me` and `my_role`, and all of them go through `current_person_id()`.

Note for P1-T03/T04: a policy must never rest on the `authenticated` role alone. Exited tokens (for up to 1 hour) and unlinked test accounts are both `authenticated`.

### Definer functions and grants (live)

- **search_path and names.** All 10 functions have `search_path = pg_catalog, pg_temp`, and every name in them is schema-qualified (read in full).
- **Who may execute what:**
  - the hook: only `supabase_auth_admin`;
  - the other `auth_hooks` functions: nobody but the owner;
  - `me()`: `authenticated` only;
  - `revoke_exited_sessions()`: `service_role` only;
  - `PUBLIC`: no EXECUTE on any of them.
- **`supabase_auth_admin`** has USAGE on `auth_hooks` and EXECUTE on the hook, and nothing on `public.people` or `public.audit_log`.
- **Reach from the API:**
  - the `auth_hooks` schema answers PGRST106 (not exposed);
  - `rpc/test_sign_in_enabled` answers 404;
  - `revoke_exited_sessions` answers 403 for `authenticated` and 401 for anon;
  - `me` answers 401 for anon.
- **Writes to auth tables** exist only in `end_sessions()`. Only the exit trigger and the `service_role` sweep reach it.
- **Audit row.** The `sign_in` row passes the P1-T05 insert guard and has the right actor. An `authenticated` insert of `sign_in` is refused with 42501.

### revoke-sessions (live)

| Call | Answer |
|---|---|
| GET | 405 |
| POST with no credentials | 401 |
| POST with the publishable key | 401 |
| POST with a forged JWT | 401 |
| POST with `x-cron-secret` (route off) | 401 |
| POST from an unlinked test account | 401 |
| POST from an exited person's token | 401 |
| POST from an employee | 403 |
| POST from the business head | 200, swept the one planted session |
| POST from the founder | 200, idempotent (0) |

- The role is read from the database (`my_role`).
- The caller cannot pass an id.
- Bodies are generic, and the logs hold counts only.
- The service key is read only inside `supabase/functions`.
- `Access-Control-Allow-Origin: *` comes from the gateway, not the handler. It does no harm on a bearer-token endpoint without cookies.

### Test sign-in (live, my own build in scratch)

The app was built with `KIGANTO_TEST_SIGN_IN=on`, then run three ways:

| How it ran | Page | A direct POST to the Server Action (id from the manifest) |
|---|---|---|
| `VERCEL_ENV=production` | 404 content, no form | `{"error":"Test sign-in is not available here."}` |
| Setting unset | 404 content, no form | `{"error":"Test sign-in is not available here."}` |
| Setting on, preview | the form | passed the gate |

- The client bundle has no `KIGANTO_TEST_SIGN_IN`.
- The only Supabase key in the bundle is the publishable key.
- The bundle's `sb_secret_` string is supabase-js's own prefix check, not a key.
- `NODE_ENV` is deliberately not a gate, because CI e2e runs a production build.
- **Other safeguards:**
  - passwords need 12+ characters with upper case, lower case and digits;
  - the action checks its inputs;
  - `next` goes through `safeNextPath`;
  - the database hook and an email provider that is off add two further layers in production.

### CI, config and secrets

- **Key guard:** `git grep -nE 'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' 03cc0fa -- web/` finds nothing (exit 1).
- **Logs:** no token or email is logged in `web/src` or the function.
- **CI secrets:**
  - `E2E_TEST_PASSWORD` (random for each run) and `E2E_DATABASE_URL` are masked;
  - Playwright traces on a retry could hold that run's password. It is local and short-lived, so this is harmless.
- **Auth config:**
  - Google off;
  - manual linking off;
  - anonymous sign-in off;
  - the hook on at `pg-functions://postgres/auth_hooks/before_user_created`;
  - secure password change on;
  - OTP expiry 900 s.

  All were confirmed in the auth container.
- **P1-T06a protections:** unchanged. `/login/test` sits under `/login/`, where the proxy does no session work. The callback maps provider errors to fixed codes only.

## How I tested

- **Static review:** the full diff, P1-T02's `current_person_id()`, P1-T05's audit guard, and GoTrue source for user update, account linking, the redirect check and IP handling (read on GitHub).
- **Web:** `git archive 03cc0fa web spec/schema.json` into scratch, `pnpm install --offline`, then `pnpm build` with a dummy publishable key and `KIGANTO_TEST_SIGN_IN=on` (exit 0). The app then ran with `next start` on ports 3917 to 3919, which were stopped afterwards.
- **Database lock:**
  - waited from 15:02Z while QA held it;
  - held 15:27:18Z to 15:32:57Z, and checked with `dblock.sh check` before use;
  - ran `supabase db reset` from p1-t06 (4 migrations, exit 0), then `supabase stop` and `supabase start` from p1-t06 (hook on: `GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED=true`);
  - ran the probes;
  - restored the stack: `supabase stop`, `supabase start` and `supabase db reset` from admin_panel-p1 (3 migrations), `/auth/v1/health` 200;
  - released the lock.
- **Accounts:** every account I made was on `kigantoglobal.test` or `site.example`, and the final reset removed them all.
- **Secrets:** no key, token or `.env` file was read into output.

FAIL

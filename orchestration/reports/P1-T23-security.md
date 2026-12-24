# P1-T23 security review (first review): staging deploy, code part

Reviewer: security. Worktree `admin_panel-p1-t23`, branch p1-t23, head **d9a90f5** (PR #24). I changed nothing in the tree except this report. Nothing remote was run: no `supabase link`, `db push`, `vercel` or Management API call. No `.env*` file was read. The scripts ran only through their unit tests (fakes and recorded fixtures). The one network read was Vercel's public request-headers documentation, for the IP question.

Note: during the review another agent was running mutants in place in this worktree. I saw `scripts/staging-settings.mjs`, then `scripts/smoke-app.mjs`, modified and later restored. My `node --test scripts/` verdict therefore comes from a clean `git archive d9a90f5` export. At the end, `git status --short` was empty apart from this report.

## Verdict

No High findings. There are two Medium findings, both hardening and both cheap to fix: M-1 must be fixed before P5-T06 creates production. There are five Low findings and some Info notes. **PASS.**

## Findings

### M-1 (Medium): the Supabase CI token is account-wide; the doc's mitigation does not hold
- **The problem.** `docs/11` step 3.1 has the human create a **personal** access token. It then says "Production lives in its own organisation (P5-T06)", as if that limited the token. It does not. A Supabase personal access token acts on every organisation and project its user belongs to. Once the same person is a member of the production organisation, `SUPABASE_ACCESS_TOKEN` reaches production too.
- **Why it matters.** The token sits in **repository** secrets (GitHub Free, decision 11), so anyone with write access can reach it through a workflow. It is also in job-level `env` next to third-party actions pinned by tag (L-1).
- **What the deploy already protects.** The preflight protects the deploy path, not a stolen token.
- **Fix (doc, before P5-T06):**
  - mint the CI token from a dedicated Supabase user that is a member of the staging organisation only, or use a project-scoped credential if Supabase offers one by then;
  - correct the sentence in step 3.1.
- Production does not exist yet, so this is Medium, not High.

### M-2 (Medium): `apply` and `ban-probe` do not check the target themselves
- **The problem.** `runApply` PATCHes `site_url`, `uri_allow_list`, providers and the Send Email hook of whatever `STAGING_PROJECT_REF` names. In the workflow it is safe only because `preflight` ran earlier in the same job.
- **What a mistake would do.** Suppose a human runs `node scripts/staging-settings.mjs apply` by hand, or a later workflow reuses it, with the production ref. Then:
  - production's site URL and allow-list point at the staging origin, so production auth codes go to staging;
  - the email provider is switched on;
  - `drop_email` is enabled, so production auth mail errors.
- `ban-probe` likewise runs against any ref. It rolls back, but it is a write.
- **Fix (a few lines):** `runApply` and `runBanProbe` call `runPreflight` first and stop unless it says `staging`. Add a test with the fixture `preflight.json` set to `production`.

### L-1 (Low): secrets are scoped wider than needed
- **Exposure through job-level env.**
  - `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` (database job) and `VERCEL_TOKEN` (web job) are job-level `env`.
  - So they are visible to `supabase/setup-cli@v1` and `pnpm/action-setup@v4`, both third-party and pinned by mutable tags.
  - They are also visible to `npm install -g vercel` install scripts, and to `vercel build`, which installs and builds `web/` dependencies with `VERCEL_TOKEN` in the environment.
- **Command line.** `--token "$VERCEL_TOKEN"` puts the token on the command line. GitHub masks it in the log, so this is minor.
- **Fix:** move each secret to step-level `env` on the steps that need it. Pin third-party actions by commit SHA (repo-wide; ci.yml uses the same tags).

### L-2 (Low): the seed guard is a deny-list, and the CLI's stop-on-error is unverified
- **Deny-list.** `private.refuse_on_production` raises only when the value is exactly `production`. It protects production only once P5-T06 sets that value. The hook comment and the P5-T06 criteria already say it will.
- **Unverified CLI behaviour.** The claim that the CLI stops a remote seed file at its first error is reasonable (the batch runs in an implicit transaction) but was not verified offline.
- **Why this is Low.** The primary layer is the workflow preflight, an allow-list: `app.environment` must equal `staging`, and unset fails. That makes the seed guard a second layer only.
- **Recommendation.** Keep "`app.environment = 'production'` is set" as an explicit P5-T06 acceptance check.

### L-3 (Low): the email provider is on, with sign-ups allowed, while nothing on staging uses it
- **Why there is no usable account.** `before_user_created` allows the email provider only for an existing `kigantoglobal.test` person, outside production. Confirmations are on and all mail is dropped.
- **What remains possible.** Anyone holding the publishable key can still create unconfirmed `auth.users` rows for seeded `.test` addresses. That squats the addresses before the future staging-e2e task creates its accounts, and adds Auth noise.
- **Recommendation.** Pin `external_email_enabled: false` until the task that turns on the staging test sign-in. Real-domain pre-account-takeover is **not** possible: the hook refuses the email provider for any domain but `.test`.

### L-4 (Low): some Auth settings are not pinned
`check` does not fail on:
- any other hook enabled: custom access token, MFA verification attempt, password verification attempt. A dashboard-enabled custom access token hook could rewrite claims;
- a custom SMTP configuration;
- a high `rate_limit_email_sent`, which is only a WARN above 30. R2-I1 says keep it low; since all mail is dropped, the impact is nil today.

Recommendation: FAIL when any `hook_*_enabled` other than the two pinned ones is true.

### L-5 (Low): the Vercel token is team-wide
`docs/11` step 2.6 creates a team-scoped Vercel token with a 90-day expiry. That is the narrowest scope Vercel offers. Note in P5-T06 that the production Vercel project should live in a separate team, or get its own token. Otherwise this token can deploy over production.

### Info
- **I-1.** `auth_hooks.drop_email` is `security definer` but touches no table. `security invoker` would do, and nothing is exploitable either way: `search_path` is pinned, every name is qualified, and the answer is constant.
- **I-2 (client IP).** Vercel's documentation says it overwrites `X-Forwarded-For` "to prevent IP spoofing", and that `x-vercel-forwarded-for` is identical to it. So a browser cannot choose the value forwarded here.
  - `parseIp` allows only hex, colons and dots, so header injection is impossible.
  - "Hosted Supabase appends its own hops after the value it receives" is not documented. It stays a live check (docs/11 step 10.5), as the build report says.
  - The direct-to-Auth residual is acknowledged, and `audit_log.ip` stays advisory.
- **I-3.** `smoke-realtime.mjs` passes on any non-`ok` join reply, including an error for an unrelated reason. A wrong key closes the socket, which fails, so this is acceptable.
- **I-4.** `smoke-app.mjs` checks one redirect hop per probe, and the protection check runs after the alias already points at the new deployment. Both are fine for staging.
- **I-5.** The templates endpoint still reports `max_rows: 2000` (handler.ts:176) for every sheet. This is display only; the 150-row people cap is enforced server-side in `readFile` on both the check and apply paths.

## What was checked and found sound

- **Workflow triggers.**
  - The deploy runs on `push` to `staging` (branches only, no tags) and on `workflow_dispatch`.
  - The `ci` job has `if: github.ref == 'refs/heads/staging'`, and every later job `needs` it, so a dispatch from another branch skips everything.
  - Fork PRs cannot trigger a deploy: `pull_request` is not a trigger, and ci.yml gets no secrets (none passed to `workflow_call`, and none used).
  - The residual is that anyone with write access can push to `staging` (no branch protection on GitHub Free). It is acknowledged, with P5-T06 named as the move.
- **Permissions and concurrency.**
  - Permissions are `contents: read` at the top and on the called CI, and checkout uses `persist-credentials: false`.
  - Concurrency is `deploy-staging` with no cancel, separate from CI's group, so there is no deadlock.
- **No injection.**
  - There is no `${{ }}` inside any `run:` block. Inputs reach steps only as `yes`/`no` in env (`inputs.x && 'yes' || 'no'`, which is `no` on push).
  - `STAGING_APP_ORIGIN` is a variable passed through env and validated by `case` and by `parseOrigin`.
  - There is no `set -x` and no echo of a secret; the missing-settings loop prints names only.
- **Preflight and push order.**
  - Preflight runs **before** `supabase link` and the dry run.
  - It is read-only, fails closed on an error, an unset value or any value but exactly `staging`, and uses the same ref as the push.
  - The order is preflight, link, dry run, push with `--include-seed`, functions, then `apply`. Hooks are enabled only after the migrations create them.
  - `--include-seed` is safe: reference data, then seed.sql (guard first; every insert `on conflict do nothing`; its two `update`s touch only seeded fictional rows).
- **Ban probe.** It is a single DO block that always raises. I ran the exact `BAN_PROBE` text from the module on my kdb inside a savepoint, with a fictional linked user:
  - result: `ERROR: kiganto-ban-probe: before=true after=false`;
  - then `banned_until is null` was `t` (rolled back), and 0 probe users were left after the outer rollback.
  - No `auth.users` trigger fires on `banned_until`, and `pg_net` queueing is transactional.
- **staging-settings.mjs.**
  - The token appears only in the Authorization header. It is scrubbed from API error text, network errors print only the error name, and `redirect: "error"` is set.
  - The ref is validated as `^[a-z0-9]{20}$` (no path injection), and the database query takes the ref as a bound parameter.
  - Digests are compared, never printed.
  - The pinned set matches the routed items: confirmations, secure email change, manual linking, anonymous and phone off, other providers turned off, the exact site URL, an allow-list compared as a set where extras fail, both hooks, and Realtime `private_only`.
  - A missing field fails closed.
- **Secure cookies.** `onVercel()` reads `VERCEL === "1"`, which Vercel sets in build and runtime. The flag is ORed into `isHttpsRequest` in both the server and proxy clients.
- **drop_email.**
  - Grants: EXECUTE revoked from public, anon, authenticated and service_role; granted to supabase_auth_admin only (my mutant M1 proved the test pins this).
  - It answers `{}` on staging and a 500 error on production.
  - It cannot break production auth unless someone enables it there: production uses Google, which sends no auth mail, and only `apply` enables it (see M-2).
- **G-05.** CI's exact key pattern, run with `git grep` on d9a90f5 over `web/`, finds no match (exit 1). The only `service_role` text in `web/src` is a test asserting its absence.
- **docs/11.** Secrets go only to the password manager and the named screen ("never paste a secret into chat"). Vercel Authentication plus the bypass secret are kept in GitHub secrets. The Founder's real address is set by hand in staging SQL only, never in the repository (G-13). The token scope text is wrong (M-1).

## Commands and real output

`kdb.sh up t23s` (fresh), then `kdb.sh all t23s` (timeout 2700 s):
```
kdb kdb-t23s ready: 61 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t23
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=102 tests=11251 failed_files=1
```
Only the known stand-in gap failed (session_check #10). These results are from kdb; CI on PR #24 is the merge gate.

`node --test scripts/` on a clean `git archive d9a90f5` export:
```
ℹ tests 29
ℹ pass 29
ℹ fail 0
```

Mutants (4). The SQL mutants were each run as `begin;` plus the mutated object plus `staging_guards.test.sql`, whose own `rollback` ends the transaction. Afterwards, `authenticated` could not execute `drop_email` (`f`) and the function answered `{}`, so all were rolled back. The unmutated file gave `ok 22`.

| # | Mutant | Result |
|---|---|---|
| M1 | `grant execute on auth_hooks.drop_email(jsonb) to authenticated` | killed: `not ok 18 - authenticated may not execute drop_email` |
| M2 | `drop_email` answers the production error everywhere (`when true then`) | killed: `not ok 20`, `not ok 21` (staging mail dropped / `{}`) |
| M3 | the seed guard `raise exception` becomes `raise warning` | killed: `not ok 7`, `not ok 12`, `not ok 13` (the guard raises; the insert after the guard did not happen) |
| M4 | `runPreflight` accepts anything but `production` (a scratch copy of scripts/) | killed: `✖ preflight refuses anything but app.environment = staging` (13 pass, 1 fail) |

Cleanup: `kdb.sh down t23s` printed `removed kdb-t23s`, and `docker ps -a` shows no t23s container. The scratch mutant files are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t23s-mut` (no secrets).

PASS

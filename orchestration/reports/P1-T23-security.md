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

## Round 2 re-check (combined)

Reviewer: combined QA + security re-check (speed rule 2). Worktree `admin_panel-p1-t23`, head **e76f6c3** (PR #24), compared with 8a4f48a. I changed nothing in the tree except this section, and I committed nothing. Nothing remote was run: no `supabase link`, `db push`, `vercel`, Management API call or web read. No `.env*` file was read. The scripts ran only offline: their tests, `plan`, `--fixture`, and a local fake `fetch`. I did not touch the shared Supabase stack and started no kdb. Local e2e was not run.

**Scope.** `git diff 8a4f48a..e76f6c3 --stat` lists 9 files:
- `.github/workflows/deploy-staging.yml` and `docs/11-staging-setup.md`;
- `scripts/README.md`, `scripts/staging-settings.mjs` and `scripts/staging-settings.test.mjs`;
- 3 fixtures, one of them new;
- the build report.

`git diff --stat -- supabase web` is empty. No SQL and no `web/` file changed, so round 1's kdb results (102 files, only the known session_check #10 gap) and the web gates stand.

### Security

| Finding | Status | Evidence |
|---|---|---|
| M-1, CI token scope | **Fixed** | See the M-1 notes below. |
| M-2, apply and ban-probe check their own target | **Fixed, fail-closed** | `refuseUnlessStaging` runs `runPreflight` before any other request. See the M-2 notes below. |
| L-1, secrets at job level | **Fixed** | See the L-1 notes below. |
| L-2, seed guard is a deny-list | No change needed | This was a recommendation for P5-T06 only. |
| L-3, email provider on | **Fixed** | `external_email_enabled: false` is pinned, and `PROVIDERS_ON` holds Google only. `plan` prints `external_email_enabled = false`, and the drift test now treats email on as a FAIL. `drop_email` stays pinned on. |
| L-4, other hooks and SMTP | **Fixed** | Any `hook_*_enabled` outside the two pinned hooks is a FAIL in `check`, and `apply` turns it off. The test covers 5 named hook kinds and one invented kind. Custom SMTP and an email rate limit above 30 are WARNs, with a reason I accept: `drop_email` means SMTP is never used. |
| L-5, Vercel team token | **Fixed (doc)** | Step 2.6 says production goes in a separate Vercel team with its own token. |

**M-1 notes.** Step 3.1 now mints the token from a dedicated CI user who belongs only to the staging organisation.
- The step explains the reason: a token can do whatever its user can, in every organisation the user belongs to.
- It forbids inviting the CI user to any other organisation, and it requires production (P5-T06) in a separate organisation.
- The wrong sentence is gone.
- The role is Administrator. A stolen token could therefore still manage the staging organisation, for example invite members or create projects. It still cannot reach production, which is what M-1 asked for.
- Whether Developer would be enough is live check 10 in the build report. Administrator errs toward working.

**M-2 notes.** I probed this with a fake `fetch` (scratch `t23r2-check/m2probe.mjs`): 23 preflight answers, each one run through both `runApply` and `runBanProbe`.
- These answers were refused, and no other request was sent: `'Staging '`, `'staging '`, `' staging'`, `'staging2'`, `'STAGING'`, `'production'`, `''`, a null value, an empty array, `[{}]`, `[null]`, a null body, a non-JSON body, two rows with the second saying staging, HTTP 500, HTTP 401, HTTP 403 with a body that says staging, and a network error.
- Three malformed row shapes make the preflight **throw** before any other request: a bare string row, an `r` that is not JSON, and `r = "null"`. Through the CLI that means exit 1 and nothing sent; I checked this with a fixture copy whose preflight was `["staging"]`, which exited 1. See R2-I1.
- Only the two controls went on: `staging`, and `staging` inside an `r` string.
- Through the CLI, `ban-probe --fixture` with `preflight-production.json` printed the preflight FAIL, then `FAIL ban probe refused: ... nothing was changed`, and exited 1.
- The workflow's `apply` step still comes after the job's own preflight step, so the deploy now checks twice.

**L-1 notes.** A PyYAML walk of the workflow found **no `secrets.` value in any job-level or top-level `env`**. Job env holds only `STAGING_APP_ORIGIN`, `INCLUDE_ALL`, `VERCEL_TELEMETRY_DISABLED`, `SMOKE_APP_ORIGIN` and `BAN_PROBE`.
- No secret is passed through `with:` to any action.
- No `${{ }}` appears inside a `run:` block.
- The setup actions and `npm install -g vercel` get no env secrets.
- `vercel build` gets only the two IDs, which are not secrets.
- Actions are still pinned by tag, as in ci.yml. The header says so, and pinning by SHA is left as a repository-wide change.

New Info notes (none blocks):
- **R2-I1.** `firstRow` calls `JSON.parse` on an `r` string. Odd row shapes therefore end in an uncaught exception and a stack trace instead of a plain `FAIL preflight` line. This is fail-closed (exit 1, nothing sent) and prints no secret. Optionally, catch the error in `runPreflight` and print a plain FAIL line.
- **R2-I2.** Step-level secrets inside one job are defence in depth, not isolation. The Build step runs `web/`'s dependency scripts on the same runner, and they could tamper with what the next step runs (for example the globally installed `vercel` binary or `PATH`). The Deploy step then runs that with `VERCEL_TOKEN`. Real isolation would be a build job that uploads `.vercel/output` and a deploy job that installs nothing from `web/`. This suits P5-T06 (production), and is not needed for staging.
- **R2-I3.** Recorded for the P5-T06 list: production gets its own Supabase organisation and Vercel team with separate tokens (step 3.1.3 and step 2.6 now say so).

### QA

**Q-1, step numbers: fixed.**
- docs/11 has 12 `### N.` headings in order, and the "What is needed" list matches them one for one.
- All 20 citations in the workflow and `staging-settings.mjs` use the form `step N, <heading>)`. I checked each one by hand against what the line is about:
  - "not set": step 4;
  - the project reference: step 3;
  - the origin: step 1;
  - Vercel: step 2;
  - app.environment and jwt_secret: step 5;
  - the function secrets and LIVE_CALLS: step 6;
  - Vault: step 7;
  - cron: step 9;
  - Google: step 10;
  - linked and ban probe: step 11.
  
  All are correct.
- The cron WARN now gives the fix, and step 9.5 has that line. `private.schedule_kiganto_jobs()` uses named `cron.schedule` calls, so "safe to run again; it replaces the jobs" is true. It is owned by postgres, so the SQL Editor can run it.

**Q-2: fixed.** The new step 8 turns Google off if docs/10 step 8.8 turned it on, keeps the client values for step 10, and requires `select count(*) from auth.users` to be 0, reporting the number only.

**Q-3: fixed.** Step 2.4.7 sets Ignored Build Step to "Don't build anything", or disconnects the repository. The `git.deploymentEnabled` sentence now says why it is not enough on its own.

**N-1 to N-4: all done.**
- N-1: the Pro seat is mentioned under Q-31.
- N-2: step 1.4.
- N-3: `LIVE_CALLS` is a WARN, it is gone from the fixture, and the good fixture is asserted to give 0 WARNs. I confirmed with `check --fixture`, which printed 0 `WARN` lines.
- N-4: "lower-case" in step 3.3, plus a bash regex refusal in the workflow and the script message.

**The step-number test, mutants (4).** Each mutant ran on a scratch `git archive e76f6c3`; the worktree was not touched.

| # | Mutant | Result |
|---|---|---|
| M1 | workflow `step 4, GitHub Actions secrets…` → `step 6, GitHub Actions secrets…` (wrong number, old topic) | killed: `docs/11 step 6 is "edge function secrets", not "GitHub Actions secrets and one variable"` |
| M2 | Vault WARN `step 7, Vault secrets)` → `step 8)` (bare number, the round-1 style) | killed: `a step must be cited as "step N, <its heading>)"` |
| M3 | docs/11 `### 7. Vault secrets` renamed `### 7. Database keys` (the docs drift, the code does not) | killed: `docs/11 step 7 is "database keys", not "Vault secrets"` |
| M4 | workflow "Not set" line → `step 6, Edge Function secrets` (wrong place, but a valid pair) | **survived, as expected** |

The test catches a renumbering, a renamed heading and a bare number. It cannot judge whether a valid step-and-heading pair fits the message (M4). That is why I checked all 20 citations by hand, above.
- The pattern is case-sensitive, so a future `Step 6` or `§6` would not be checked. Today there is none in the scanned files.
- Adding a 13th step fails `headings.size === 12` on purpose, which forces the citations to be revisited.

**docs/11 readability after the renumbering.** I checked every cross-reference inside docs/11:
- step 1 to step 9;
- 2.4.7;
- the step 4 table (3.1 to 3.4, 2.6, 2.5, 2.4.2, 2.4.4);
- 5 and 6 to 7;
- 8 to 10;
- 9.4 to 10 and 11;
- 9.5 to 1;
- 9.6 to 10.

I also checked the docs/10 references (7, 7.4, 7.5, 8.6, 8.8) against docs/10's text. All are correct. The page reads in order for a non-expert, and each step says where to click and what to expect.

Two nits, neither blocking:
- 9.5 opens with "If a step fails, read its FAIL line", but its first bullet is a WARN.
- 3.1 nests four numbered sub-steps under a "Why" bullet. That renders fine, but the table cites "step 3.1" for the token, which is really sub-step 3.1.4.

**`vercel build` with no token: likely to work.**
- After `vercel pull`, the project settings and the Preview env are local in `.vercel/`.
- `vercel build` is a local build that needs the API only to pull missing settings. As I recall, the CLI does not ask a token for `build`. I could not verify that offline: no Vercel CLI is installed here, and I downloaded nothing.
- Vercel's own GitHub Actions example passes `--token` to every command, including build. So this is the one deviation from the documented flow.
- If it fails, the Build step fails plainly, before any deploy or alias. Nothing half-done reaches the staging host.
- **Fallback:** add `VERCEL_TOKEN: ${{ secrets.VERCEL_TOKEN }}` to the Build step only, and pass `--token "$VERCEL_TOKEN"`. That gives back the L-1 exposure to `web/` dependency scripts in that one step. It is acceptable for staging (see R2-I2 for the stronger fix).
- It is live check 9 in the build report.

**Regression gates (real output).**
- `node --test scripts/` (Node v26.15.1): `tests 35`, `pass 35`, `fail 0`. Round 1 had 29 tests.
- CLI, offline, against the good fixture:
  - `apply`, `check`, `ban-probe` and `preflight` each end in `PASS`;
  - `plan` prints the pinned set with no token.
- YAML: both workflows parse with PyYAML.
  - deploy-staging: `on=['push','workflow_dispatch']`, `permissions={'contents':'read'}`, jobs ci → database → web → verify.
  - ci.yml is unchanged in round 2.
- `bash -n` on every `run:` block of both workflows: `run blocks 39 bash -n failures 0`. Each block was written with LF endings and checked with Git Bash.
- `python spec/spec.py`: exit 0, with no change to the tree.
- `git status --short` was empty before this section was appended.

Scratch files, with no secrets: `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t23r2-check` (`m2probe.mjs`, `yamlcheck.py`, `bashn.py`, the `fx` fixture copy). No container was started.

### Verdict

Every round-1 finding is fixed in substance, not only reworded: M-1, M-2, L-1, L-3, L-4 and L-5 from security, and Q-1 to Q-3 and N-1 to N-4 from QA. There are no new High or Medium findings, and three Info notes (R2-I1 to R2-I3). The live checks in the build report (round 1 items 1 to 8, round 2 items 9 and 10) remain for the first staging run, and CI on PR #24 remains the merge gate.

PASS

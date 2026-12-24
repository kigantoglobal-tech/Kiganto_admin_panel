# P1-T23 build report: staging deploy (code part)

Builder: architect. Worktree `admin_panel-p1-t23`, branch p1-t23, from p1-foundation 3011ae4. Not committed. Nothing remote was run: no `supabase link`, `db push`, `vercel`, Management API call or account action. No `.env*` file was read (only `.env.example`). No secret value is in any file, log or this report. Reads of public documentation only: the Supabase Management API OpenAPI file (to get the field names right), the Supabase IP-forwarding guide, one GitHub discussion, and `npm view vercel version`.

## Result

Built everything that needs no human account or secret. The human part is `docs/11-staging-setup.md` (**HUMAN CHECKLIST**, 11 numbered steps, summary in section 7).

| Row item | Where | Status |
|---|---|---|
| `deploy-staging.yml`: CI first, migrate, seed, functions, pin settings, deploy `web/` (bom1), smoke checks | `.github/workflows/deploy-staging.yml`, `ci.yml` (`workflow_call`), `web/vercel.json` | built; runs only once the human does steps 1 to 8 |
| `seed.sql` starts with a guard that raises when `app.environment = 'production'` (P1-T01 M1) | migration `20261224600000_23_staging_guards.sql` (`private.refuse_on_production`), `supabase/seed.sql` first statement | built; did not exist before; pgTAP + node test |
| `app.environment = 'staging'` on staging | checklist step 5; the workflow's preflight refuses any other value | human |
| Staging test accounts only on kigantoglobal.test; Google-only plus the test sign-in | pinned Auth providers; the hook already refuses others; test sign-in stays **off** on the web (decision 4) | built |
| Secure cookies on Vercel whatever `X-Forwarded-Proto` says (P1-T06a R2-L1) | `cookies.ts` `onVercel()`, `server.ts`, `proxy.ts` | built, tested, mutant killed |
| Site URL is the exact origin; redirect allow-list; nothing else on that host (P1-T06 D-3) | `staging-settings.mjs` pins `site_url`, `uri_allow_list`; `parseOrigin` refuses anything but `https://host` | built |
| Auth settings pinned and checked by a script: confirmations on, secure email change on (M-1); manual linking, anonymous, phone off (P1-T06g L-3, S-2) | `scripts/staging-settings.mjs` `apply` / `check` / `plan` (dry run) / `--fixture` | built, 14 tests |
| sign_in audit IP is the real client IP behind Vercel (L-2) | `web/src/lib/supabase/client-ip.ts`, used by the server and proxy clients | built, tested, mutant killed; confirm live (step 10.5) |
| Mail only to kigantoglobal.test (L-5), dead confirm-email mails (R2-I1) | Send Email hook `auth_hooks.drop_email` (drops every auth mail), pinned on | built (decision 2) |
| Deployment protection or a per-client limit (L-6) | Vercel Authentication (checklist 2.4.4); `smoke-app.mjs` fails the deploy if `/login` answers without the bypass | built |
| `app.settings.jwt_secret` not set at database level (P1-T05b) | `staging-settings.mjs check` | built |
| Ban a linked account, its token reads nothing (P1-T06s I-3) | `staging-settings.mjs ban-probe` (rolled back), workflow input `ban_probe` | built; runs after step 10 |
| Realtime private_only, checked by an anon join (P1-T09) | pinned by `apply` (Management API `config/realtime`), checked by `check` and by `scripts/smoke-realtime.mjs` (anon `phx_join` to `thread:<id>`) | built |
| No open redirect on any path (P1-T06g L-1) | `scripts/smoke-app.mjs`, 12 probe paths after every deploy | built |
| `smoke-exposed-schemas.mjs` in deploy-staging; Q-6 (root may need a secret key) | wired; `public` check falls back to an rpc lookup (404 PGRST202) | built, 2 new tests |
| CRON_SECRET = Vault `kiganto_cron_secret`; APP_URL for attachment-check | checklist steps 6 and 7; `check` compares digests and prints only match or differs | built (WARN if the API gives no digest) |
| People import ~150 rows or chunked apply (P1-T20 L-4) | **row cap**: 150 rows per people file in the import function; UI text says so | built (decision 3) |
| Start the shared or staging stack only from the checkout with `supabase/.env` (S-1) | note in docs/11 | doc only |
| The Founder signs in on staging with Google (G-1) | checklist steps 9 to 11, with P1-T06g's live checks | human |

## 1. Changed files

New:
- `.github/workflows/deploy-staging.yml`
- `web/vercel.json`: `regions: ["bom1"]`, Git deployments off (only the workflow deploys).
- `supabase/migrations/20261224600000_23_staging_guards.sql`: `private.refuse_on_production(text)` and `auth_hooks.drop_email(jsonb)`. Version from the range reserved for P1-T23.
- `supabase/tests/auth/staging_guards.test.sql`: 22 assertions.
- `web/src/lib/supabase/client-ip.ts`, `client-ip.test.ts`, `proxy-client-options.test.ts`.
- `scripts/staging-settings.mjs`, `staging-settings.test.mjs`, `fixtures/staging-settings/*.json` (7 recorded answers, fictional, no credential).
- `scripts/smoke-app.mjs`, `scripts/smoke-realtime.mjs`, `scripts/smoke-app.test.mjs` (tests both).
- `scripts/seed-guard.test.mjs`.
- `docs/11-staging-setup.md`: the human checklist.

Changed:
- `.github/workflows/ci.yml`: `workflow_call` added; `staging` removed from `push` (deploy-staging calls CI, so it runs once and the deploy waits for it); new step `node --test scripts/` in the guards job (the P1-T07 note that the smoke test was not in CI).
- `supabase/seed.sql`: the guard as its first statement.
- `web/src/lib/supabase/cookies.ts` (`onVercel`), `server.ts`, `proxy.ts`, and their tests `cookies.test.ts`, `server.test.ts`, `proxy.test.ts`.
- `scripts/smoke-exposed-schemas.mjs` and its test: Q-6 fallback; `isMain` fix (below).
- `supabase/functions/import/handler.ts` and `handler.test.ts`: people cap.
- `web/src/app/(app)/admin/imports/_components/ImportsWorkspace.tsx`: one line of help text ("2,000 rows (150 rows for people)").
- `supabase/config.jsonc`: two comments only (staging settings are pinned by the script, never `config push`).
- Pins of behaviour this task changes, updated in the same round:
  - `supabase/tests/auth/auth_hook.test.sql` #24: the "only the hook is executable in auth_hooks" pin now allows the second hook (`drop_email`, supabase_auth_admin only);
  - `supabase/tests/triggers/audit_hardening.test.sql` #48 and #50: the auth_hooks function list (13 to 14) and the only-grants list gain `drop_email`.
- `scripts/README.md`.

**Outside the row's Writes column** (which lists only the workflow): every file above except the workflow. Each is an item the row or the brief routes to P1-T23. Not edited: LOG.md, BUILD_PLAN.md, QUESTIONS.md, FILE_STRUCTURE.md (it may want a line for `docs/11-staging-setup.md` and `web/vercel.json`; coordinator's call).

## 2. Decisions

1. **The deploy waits for the full CI.** `deploy-staging.yml` calls `ci.yml` as a reusable workflow and every later job `needs` it, so red code never reaches staging. To avoid two CI runs per staging push, `staging` left `ci.yml`'s `push` list. Concurrency: `deploy-staging`, never cancelled (a migration may be running); CI keeps its own group.
2. **Mail: a Send Email hook that drops everything.** Simplest safe option. Nothing on staging needs an auth email: staff use Google, and test accounts are on `kigantoglobal.test`, which has no mailboxes (RFC 6761). The hook answers `{}` so GoTrue counts the mail as sent, and nothing leaves. That closes L-5 (magic links, recovery and email-change mail to staff) and R2-I1 (dead confirm-email mails). On production it answers an error, so a mistaken enable fails loudly. A filter that forwards only `.test` mail would need a mail provider for nothing.
3. **People import: a row cap, not chunked apply.** 150 rows per people file (`SHEET_MAX_ROWS`), checked in the import function before any database call; other sheets keep 2,000. Reason: P1-T18's apply is one transaction with a check, ready, apply state machine per file. Chunking would break that and is a redesign. A file over the 8 s timeout already fails whole, so the cap only turns a slow failure into an immediate, clear one. The SQL keeps its 2,000 backstop. Measure the first real people import on staging (P1-T20 measured about 300 joiners in 10 to 11 s locally).
4. **The test sign-in stays off on the staging web app.** `KIGANTO_TEST_SIGN_IN` is not set on Vercel (checklist 2.4.5), and `smoke-app.mjs` fails if `/login/test` answers. The email provider stays on in Auth ("Google-only plus the test sign-in", as the brief says), with confirmations on and all mail dropped, so a sign-up gives no usable account. No CI step creates staging test accounts: that would need the secret key in CI and nothing uses them yet. The task that adds staging e2e turns it on (`SMOKE_TEST_SIGN_IN=on`) and adds the accounts, `.test` only.
5. **Staging is a Vercel Preview deployment, aliased to the staging host.** `vercel pull --environment=preview`, `vercel build`, `vercel deploy --prebuilt`, then `vercel alias set <url> <host>`. So `VERCEL_ENV` is `preview`, never production (the test sign-in gate reads it), and the staging host stays fixed for `site_url`. Deployment protection: Vercel Authentication, Standard Protection, which covers non-production domains. CI passes with the "Protection Bypass for Automation" secret, and the smoke check fails the deploy if `/login` answers without it.
6. **The sign-in IP.** The Google code exchange and the test sign-in run on the web server, so GoTrue would record Vercel's address. The server and proxy clients now send `X-Forwarded-For: <x-vercel-forwarded-for>`, only when `VERCEL=1`, and only a valid IPv4 or IPv6 address. Vercel sets that header; the browser cannot. A client-sent `X-Forwarded-For` or `X-Real-IP` is never read. GoTrue takes the first valid `X-Forwarded-For` entry, and the hosted platform appends its hops after the value it receives (per a public GitHub discussion; not documented by Supabase). So the recorded IP should be the visitor's: **confirm live**, checklist step 10.5. Supabase's own `sb-forwarded-for` header was ruled out: it needs the secret key, which G-05 keeps out of `web/`. Residual: anyone can call Auth directly with their own `X-Forwarded-For`; a staff member could misstate only their own sign-in. `audit_log.ip` stays advisory (P5-T01).
7. **Settings as code, never `supabase config push`.** `config.jsonc` is the local stack: confirmations off, a 127.0.0.1 site URL. `staging-settings.mjs apply` PATCHes only the pinned Auth keys (field names taken from the Management API's OpenAPI file) plus Realtime `private_only`. It turns off any other provider that is on and never sends a credential. Google's client ID and secret stay a dashboard step. `check` fails closed when a pinned field is missing from the answer (a renamed field).
8. **Preflight fails closed.** Before `db push`, the target database must say `app.environment = 'staging'`, set once by the human (step 5). A wrong `STAGING_PROJECT_REF` (production, or a fresh project) is therefore never migrated or seeded. The seed guard is the second layer.
9. **Seeds.** `db push --include-seed` loads `seed/reference.sql` (needed: units, departments, settings) and `seed.sql` (fictional people; the Founder's row gets the real address by hand, step 10.1, on staging only). If the CLI re-runs a changed seed, that is safe: every insert is `on conflict do nothing`. If it only updates the stored hash, reference-data changes must come as migrations, which is the rule anyway.
10. **CLI 3.7.0 facts checked locally (`--help` only).** `db push` targets the local database unless `--remote` is given, so each remote command names `--remote="$STAGING_PROJECT_REF"`. Hosted changes need `--yes`. `functions deploy` takes `--remote`, not `--project-ref`, and `--use-api` bundles without Docker. `--skip-vault` is set because config.jsonc holds no staging Vault values. `SUPABASE_DB_PASSWORD` is passed as job environment, never on the command line. That the CLI reads it for `--remote` is the documented CI pattern, not verified here.
11. **GitHub Free.** No environments for private repositories, so these are repository secrets, reachable by anyone with write access through a workflow. They move to a protected `staging` environment with GitHub Team (P5-T06). Said in the checklist.
12. **`isMain` fix** in `smoke-exposed-schemas.mjs` (and the new scripts): the old test `import.meta.url.endsWith(argv[1] ?? "")` is true when `argv[1]` is missing (`node -e`, some loaders), so importing the module could run the CLI. It now compares `pathToFileURL(resolve(argv[1]))`.

Open items for the coordinator:
- `vercel alias set` with a `*.vercel.app` name, and `vercel build` from the repository root with Root Directory `web`, are the documented CLI flows. Pinned `vercel@69.10.0` (the npm version today). They can only be proven by the first run.
- The Management API's secrets list returns `value`. `check` compares it as a SHA-256 hex digest. If it is something else, the APP_URL and CRON_SECRET match lines become WARN, never a guess and never printed.
- The `database/query` endpoint is marked beta. If it changes, `preflight` fails closed, so nothing is pushed.
- Whether `alter database postgres set app.environment` is allowed for the hosted `postgres` role (P1-T12 security note 4) is checklist step 5. If it is refused, the human stops and reports.

## 3. Tests and gates (real output)

### pgTAP on my kdb (`kdb-t23`)

Affected files on the first `up`, before the auth_hook pin update:

```
ok auth/staging_guards.test.sql plan=22 ok=22 not_ok=0 errors=0
FAIL auth/auth_hook.test.sql plan=172 ok=171 not_ok=1 errors=0
not ok 24 - no auth_hooks function but the hook is executable by anon, authenticated, service_role or supabase_auth_admin
#     Unexpected records:
#         ("auth_hooks.drop_email(jsonb) supabase_auth_admin")
ok rls/01_grants.test.sql plan=35 ok=35 not_ok=0 errors=0
ok seed/seed_shape.test.sql plan=24 ok=24 not_ok=0 errors=0
kdb summary: files=4 tests=253 failed_files=1
```

That failure was expected: a new function that supabase_auth_admin may execute. Pin #24 was updated (section 1).

First full run (`kdb.sh all t23`, fresh `up`), before the audit_hardening pin update:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
FAIL triggers/audit_hardening.test.sql plan=55 ok=53 not_ok=2 errors=0
not ok 48 - the 13 auth_hooks functions (a new one must revoke EXECUTE from PUBLIC itself, then be listed here)
not ok 50 - the only grant in auth_hooks is EXECUTE on the hook for supabase_auth_admin
kdb summary: files=102 tests=11251 failed_files=2
```

#48 and #50 list `auth_hooks.drop_email(jsonb)` (have vs want): the expected pin change, now updated. session_check #10 is the known stand-in gap.

Final run, fresh `up` of the final tree (every other file `ok`; session_check #10 is the known stand-in gap, as AGENT_RULES says). These results are from kdb; CI on the draft PR is the merge gate:

```
kdb kdb-t23 ready: 61 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t23
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=102 tests=11251 failed_files=1
```

### Mutants (4, on the riskiest new rules)

| # | Mutant | Caught by |
|---|---|---|
| M1 | client-ip: fall back to the client's `x-forwarded-for` when `x-vercel-forwarded-for` is missing | `client-ip.test.ts` "never falls back to a client-supplied X-Forwarded-For or X-Real-IP" (1 failed / 31) |
| M2 | proxy: drop `|| onVercel()` from the cookie `secure` flag | `proxy.test.ts` "writes Secure cookies on Vercel whatever X-Forwarded-Proto says" and `proxy-client-options.test.ts` "on Vercel: Secure cookies…" (2 failed / 64) |
| M3 | migration: the production test reads `= 'prod'` instead of `= 'production'` (the sed hit the same comparison in both new functions), applied on kdb | `staging_guards` 4 failed / 22: #7 "the seed guard raises", #12 and #13 "a script that starts with the guard raises before its first insert" / "the insert after the guard did not happen", #22 |
| M4 | migration: `drop_email` never answers the production error (`when false then`) | `staging_guards` #22 "production: drop_email answers an error" (1 failed / 22) |

Each mutant was reverted: the web files from a copy (their `git diff --stat` afterwards is the intended change only), the SQL by re-applying the migration on kdb, after which `staging_guards` 22/22, `audit_hardening` 55/55 and `auth_hook` 172/172 passed.

### Web (`web/`, after `pnpm install --frozen-lockfile`)

```
lint exit=0          ($ eslint)
format:check exit=0  (All matched files use Prettier code style!)
typecheck exit=0     (next typegen && tsc --noEmit; ✓ Types generated successfully)
test exit=0          Test Files  82 passed (82)   Tests  1155 passed (1155)
```

`pnpm build` was not run: the only frontend change is one line of help text. CI's web job builds.

### Scripts (`node --test scripts/`, Node 26, the same command CI's guards job now runs)

```
ℹ tests 29
ℹ pass 29
ℹ fail 0
```

These are: 6 smoke-exposed-schemas (2 new, for Q-6), 3 seed-guard, 14 staging-settings, and 6 smoke-app and smoke-realtime. They cover:
- the dry run with no token;
- `check --fixture` through the real CLI;
- every pinned drift as a FAIL naming the setting;
- a missing field failing closed;
- apply turning other providers off and sending no credential;
- a CRON_SECRET / Vault mismatch, and APP_URL with a trailing slash, as FAIL;
- an unknown digest format as WARN;
- preflight refusing `''`, `production`, `local` and `Staging`;
- the ban-probe answers;
- the token scrubbed from API errors;
- the protected app, a public app, an open redirect and the test sign-in page;
- `//evil.example/` probes staying on the app host;
- Realtime accepted, refused or silent.

The SQL that `check` and `ban-probe` send was also run on kdb (stand-ins; everything inside a rolled-back transaction):
- writing the probe found a wrong table name in my first draft (`public.units`; the table is `business_units`), fixed before the run;
- `DB_QUERY` with two fixture Vault secrets: `{"app_environment" : "", "jwt_secret_set" : false, "vault_functions_url_ok" : true, "vault_cron_secret_long" : true, "vault_cron_secret_sha256" : "<64 hex>", "cron_jobs" : 0, "owner_reads_auth" : true, "hooks_callable" : true, "reference_loaded" : true, "test_domain_allowed" : true, "linked_people" : 0}`, and the SQL digest equals Node's SHA-256 of the same fixture value (the comparison `check` makes);
- `BAN_PROBE` with a seeded person linked to a fictional auth user: first run `ERROR: kiganto-ban-probe: before=t after=f`. Postgres formats a boolean as `t`/`f`, which the reader would have called "unexpected": a real bug, fixed with `::text`. Re-run: `ERROR:  kiganto-ban-probe: before=true after=false`, read as `ok   ban probe: ...`; afterwards 0 linked people (nothing kept).

### Edge function (import), Node shim (Deno is not installed; CI runs real deno)

```
$ node scratchpad/p1t18/deno-shim/run.mjs . csv.test.ts handler.test.ts templates.test.ts
38 passed, 0 failed (38 tests)
```

### Spec and guards

- `python spec/spec.py`: exit 0, and no change under spec, the generated docs, templates, reference.sql or tests/schema.
- The CI key guard's pattern over the changed `web/` files: no match (grep exit 1).

### Workflow lint

- `actionlint` is not installed, and per the brief it was not downloaded.
- Instead, both workflows were parsed with PyYAML. Results:
  - triggers: deploy-staging has `push` and `workflow_dispatch`; ci has `pull_request`, `push`, `workflow_dispatch` and `workflow_call`;
  - jobs: ci, database, web, verify;
  - `permissions: contents: read`;
  - actions pinned exactly as in ci.yml: checkout@v5, setup-node@v5, pnpm/action-setup@v4, supabase/setup-cli@v1.
- Every `run:` block had `bash -n` run on it.
  - Two blocks reported `invalid indirect expansion`. That is an artefact of passing the script through Python's subprocess on Windows.
  - Run directly, the same loop works: `missing: B`. `bash -n` passes on it.
  - The origin `case` was checked on 5 inputs: `https://host` ok; a trailing `/`, `?` or a path refused; `http://` and `https://` alone refused.

## 4. Security notes for the reviewers

- Secrets reach steps only as `env:` from `${{ secrets.X }}`, and are never interpolated into a script. No step echoes them. The bypass secret is scrubbed from smoke-app output, and the token from API error text.
- `STAGING_APP_ORIGIN` is a repository **variable**, not a secret: it is public by nature.
- The derived Supabase URL contains the ref. The ref is a secret, so GitHub masks it.
- The cron-secret digest crosses only from the database to CI memory and is never printed. Booleans and counts are the only other database answers.
- `drop_email` and `refuse_on_production`:
  - `search_path = pg_catalog, pg_temp`, and every name is qualified;
  - EXECUTE is revoked from public, anon, authenticated and service_role;
  - `drop_email` may be executed by supabase_auth_admin only;
  - `refuse_on_production` is security invoker and owner-only.
- The ban probe runs as postgres through the Management API, inside a DO block that always raises. Its ban and role switches roll back with it.

## 5. Scratch and cleanup

- `kdb-t23`: `kdb.sh down t23` printed "removed kdb-t23"; `docker ps -a` then lists no t23 container.
- The scratch files are in `scratchpad/t23/`:
  - the OpenAPI copy (public);
  - the gate logs;
  - the fixture generator;
  - edit helpers;
  - the db-query probe.
- None of them holds a secret.

## 6. git status --short

```
 M .github/workflows/ci.yml
 M scripts/README.md
 M scripts/smoke-exposed-schemas.mjs
 M scripts/smoke-exposed-schemas.test.mjs
 M supabase/config.jsonc
 M supabase/functions/import/handler.test.ts
 M supabase/functions/import/handler.ts
 M supabase/seed.sql
 M supabase/tests/auth/auth_hook.test.sql
 M supabase/tests/triggers/audit_hardening.test.sql
 M web/src/app/(app)/admin/imports/_components/ImportsWorkspace.tsx
 M web/src/lib/supabase/cookies.test.ts
 M web/src/lib/supabase/cookies.ts
 M web/src/lib/supabase/proxy.test.ts
 M web/src/lib/supabase/proxy.ts
 M web/src/lib/supabase/server.test.ts
 M web/src/lib/supabase/server.ts
?? .github/workflows/deploy-staging.yml
?? docs/11-staging-setup.md
?? orchestration/reports/P1-T23-build.md
?? scripts/fixtures/
?? scripts/seed-guard.test.mjs
?? scripts/smoke-app.mjs
?? scripts/smoke-app.test.mjs
?? scripts/smoke-realtime.mjs
?? scripts/staging-settings.mjs
?? scripts/staging-settings.test.mjs
?? supabase/migrations/20261224600000_23_staging_guards.sql
?? supabase/tests/auth/staging_guards.test.sql
?? web/src/lib/supabase/client-ip.test.ts
?? web/src/lib/supabase/client-ip.ts
?? web/src/lib/supabase/proxy-client-options.test.ts
?? web/vercel.json
```

## 7. Human checklist summary (full steps in docs/11-staging-setup.md)

Never paste a secret into chat. Secrets go only in the password manager and the screen named.

1. Choose the staging origin (for example `https://kiganto-os-staging.vercel.app`), exact, no path.
2. Create the Vercel project (Pro team):
   - import the repository, with Root Directory `web`;
   - Node version, and region bom1;
   - Vercel Authentication on, plus a Protection Bypass for Automation secret;
   - Preview environment variables `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; no `KIGANTO_TEST_SIGN_IN`;
   - note the Project ID and Team ID, and create a token.
3. Supabase: create an access token; find the DB password, the project ref and the publishable key.
4. GitHub Actions secrets and variable:
   - secrets `SUPABASE_ACCESS_TOKEN`, `STAGING_DB_PASSWORD`, `STAGING_PROJECT_REF`, `STAGING_SUPABASE_PUBLISHABLE_KEY`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `VERCEL_AUTOMATION_BYPASS_SECRET`;
   - variable `STAGING_APP_ORIGIN`.
5. SQL editor: `alter database postgres set app.environment = 'staging'`, then check it (and that `jwt_secret` is unset). If permission is denied, stop and report.
6. Edge Function secrets: `APP_URL` = the origin, and `CRON_SECRET` = a new random value. No `LIVE_CALLS`.
7. Vault: `kiganto_functions_url`, and `kiganto_cron_secret` (the same value as `CRON_SECRET`).
8. After the merge: create the `staging` branch from `p1-foundation`. That starts the first deploy, about 40 minutes. `WARN` lines for Google off and "nobody linked" are expected.
9. Check that both hooks are on (Authentication, Hooks), then turn Google on with the staging client. Skip nonce check and "Allow users without an email" stay off.
10. Put the Founder's real address on the seeded Founder row (staging only), and sign in with Google (G-1). Then run the P1-T06g live checks:
    - the identity SQL;
    - a refused account;
    - the sign-in IP is your own;
    - the cookie is Secure.
11. Run the workflow by hand with `ban_probe` ticked. Expect "ok ban probe".

## Round 2

Fixes for `P1-T23-security.md` (PASS with M-1, M-2, L-1, L-3, L-4, L-5) and `P1-T23-qa.md` (FAIL on Q-1 to Q-3, plus notes N-1 to N-4). Only the files below changed. No SQL and no `web/` file changed, so kdb and the web gates were not re-run (their round 1 results stand). Nothing remote was run. No `.env*` file was read. Nothing was committed.

**The checklist is renumbered.** A new step 8, "Google off and no accounts yet", comes before the first deploy. Old steps 8 to 11 are now 9 to 12, and docs/11 is the source for numbers. The numbered human checklist in the round 1 section above uses the old numbers; docs/11 supersedes it.

### What changed

| Finding | Fix | Where |
|---|---|---|
| Sec M-1 | Step 3.1 is rewritten. The CI token comes from a dedicated Supabase user that is a member of the staging organisation only, with role Administrator: Developer cannot change Auth settings or function secrets, per Supabase's access-control page. The step says why in plain words: a token can do whatever its user can, in every organisation the user belongs to. It also says the user must never be invited to another organisation, and that production (P5-T06) must be in a separate organisation. The sentence "Production lives in its own organisation" is gone. | docs/11 step 3.1 |
| Sec M-2 | `runApply` and `runBanProbe` call `runPreflight` first. If the target does not say `staging`, they stop with `FAIL apply refused` or `FAIL ban probe refused` and send nothing. There are two fixture tests (new `fixtures/staging-settings/preflight-production.json`, selected through a new `files` argument of `fixtureFetch`). They assert that no PATCH was sent, that only the preflight query ran, and that on staging the preflight runs first. | `staging-settings.mjs`, its test, the fixture |
| Sec L-1 | Every secret moved from job-level to step-level `env:`, only on the steps that use it. The setup actions, the Vercel CLI install and `vercel build` see no token. The build gets no `VERCEL_TOKEN`, because the settings were already pulled into `.vercel/`; this is live check 9 below. Actions stay pinned by tag, because ci.yml is not pinned by SHA; the workflow header says so. | `deploy-staging.yml` |
| Sec L-3 | `external_email_enabled: false` is pinned, and `PROVIDERS_ON` is Google only, so `apply` turns email sign-ups off and `check` fails if they are on. `drop_email` stays pinned on. The docs/11 notes say a future staging e2e task turns email on in this script. | `staging-settings.mjs`, docs/11 Notes |
| Sec L-4 | `check` FAILs when any `hook_*_enabled` other than `before_user_created` and `send_email` is true. The pattern also catches hook kinds added later. `apply` turns such a hook off. Custom SMTP (`smtp_host` set) is a WARN, and an email rate limit above 30 stays a WARN. I did not pin these two: with `drop_email` on, SMTP is unused, and the hosted email limit can only be changed with custom SMTP. | `staging-settings.mjs` |
| Sec L-5 | Step 2.6: production goes in a separate Vercel team with its own token. A team token reaches every project in its team. | docs/11 step 2.6 |
| QA Q-1 | Every FAIL or WARN line that sends the human to the checklist now cites `docs/11-staging-setup.md step N, <heading>`, with N corrected. The workflow's "not set" lines and the script's function-secret line point to step 4 and step 6. Vault is step 7. The cron WARN says to run `select private.schedule_kiganto_jobs();` (safe to repeat), and step 9.5 now has that line. The jwt_secret FAIL names the reset command. A new test reads the `### N.` headings of docs/11, checks that they run 1 to 12, then finds every `step N` in the workflow, `staging-settings.mjs`, the three smoke scripts and `scripts/README.md`. Each must be written as `step N, <topic>)`, and the topic must be part of heading N. It finds 20 citations and fails if there are fewer than 15. | workflow, script, test, docs/11 step 9.5 |
| QA Q-2 | New step 8: if Google is on (docs/10 step 8.8), turn it off until step 10. Then `select count(*) from auth.users;` must be 0; if not, stop and report the number only. | docs/11 step 8 |
| QA Q-3 | New step 2.4.7: Settings, Git, Ignored Build Step, "Don't build anything", or disconnect the repository. The sentence "only the workflow deploys" is corrected: `vercel.json` is read from the commit being pushed, so 2.4.7 is what covers every branch. | docs/11 step 2 |
| QA N-1 | The Founder's Vercel seat is a paid Pro seat, part of the budget (Q-31). | docs/11 step 2.4.4 |
| QA N-2 | Do not use the project's production domain as the staging origin. | docs/11 step 1.4 |
| QA N-3 | `check` WARNs when `LIVE_CALLS` is among the function secrets, citing step 6. `LIVE_CALLS` was removed from the fixture `secrets.json`. The good-fixture test now also asserts the finished project gives no WARN at all. | script, fixture, test |
| QA N-4 | Step 3.3 says "exactly 20 lower-case letters and digits". The database job's settings step now refuses any other `STAGING_PROJECT_REF` before anything runs, citing step 3. The script's message says lower case and cites step 3. | docs/11, workflow, script |

Hand check of docs/11's own cross-references after renumbering. Each was compared with its target:
- inside docs/11: 1 (step 9 alias), 2.4.7, 3.4, 5.1, 6 and 7 (CRON_SECRET and Vault), 8 (step 10 twice), 9.4 (steps 10 and 11), 9.5 (step 1), 9.6 (step 10);
- the step 4 table: 2.4.2, 2.4.4, 2.5, 2.6, 3.1 to 3.4;
- docs/10: 7, 7.4, 7.5, 8.6 and 8.8 (8.8 is "Turn Google on", 8.6 is the staging client).

### Commands and real output

`node --test scripts/` (Node 26):
```
ℹ tests 35
ℹ suites 0
ℹ pass 35
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```
There were 29 tests in round 1. The 6 new ones: apply refused on production; ban-probe refused on production; other hooks FAIL and are turned off; SMTP and rate-limit WARNs; the LIVE_CALLS WARN; the step-citation test. Existing tests gained assertions: email off is pinned, email on is drift, and the good fixture has no WARN.

The workflow was parsed with PyYAML, and every `run:` block was put through `bash -n`: all exit 0. The step env lists, as printed:
- database: only the settings, preflight, link, dry-run, push, functions and apply steps carry `SUPABASE_ACCESS_TOKEN` and `STAGING_PROJECT_REF`; only settings, link, dry-run and push carry `SUPABASE_DB_PASSWORD`;
- web: only settings, pull and deploy carry `VERCEL_TOKEN`; build carries only the two IDs;
- verify: each step has only its own secrets;
- job-level env holds only `STAGING_APP_ORIGIN`, `SMOKE_APP_ORIGIN`, `INCLUDE_ALL`, `BAN_PROBE` and `VERCEL_TELEMETRY_DISABLED`.

The new ref check, run in bash: `abcdefghijklmnopqrst` passes; `ABCDEFGHIJKLMNOPQRST`, `abc` and an empty value are refused. actionlint is not installed and was not downloaded.

`python spec/spec.py`: exit 0.

Mutants, on a scratch copy at `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t23r2-mut` (the worktree was not touched):

| # | Mutant | Result |
|---|---|---|
| M1 | `runApply` skips the preflight | killed: "apply checks its own target first ..." |
| M2 | `runBanProbe` skips the preflight | killed: "ban-probe checks its own target first ..." |
| M3 | other hooks are ignored (`hooksOn = []`) | killed: "any other Auth hook that is on FAILs ..." |
| M4 | the Vault WARN cites step 8 instead of 7 | killed: "every checklist step the code cites exists in docs/11 ..." |

I also ran a fifth mutant, one over the limit of 4: the step 8 heading shortened to "Google off". It survived, as expected, because no code line cites step 8 (it is a human-only step). I'm noting it here because it went over the limit.

### Left for the first live run (in addition to round 1's list)

9. `vercel build` with no token works after `vercel pull`. Vercel's documentation implies the token is needed only to pull missing settings. If a CLI version needs it, the Build step fails plainly. The fix would be to add `VERCEL_TOKEN` to that one step.
10. The Administrator role is enough for every call the CI user makes: `db push`, `functions deploy`, the Auth and Realtime PATCH, `/secrets` and `database/query`.

`git status --short` at the end:
```
 M .github/workflows/deploy-staging.yml
 M docs/11-staging-setup.md
 M scripts/README.md
 M scripts/fixtures/staging-settings/auth.json
 M scripts/fixtures/staging-settings/secrets.json
 M scripts/staging-settings.mjs
 M scripts/staging-settings.test.mjs
?? scripts/fixtures/staging-settings/preflight-production.json
 M orchestration/reports/P1-T23-build.md
```

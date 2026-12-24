# P1-T23 QA (first review): staging deploy, code part

Reviewer: QA. Worktree `admin_panel-p1-t23`, branch p1-t23, head d9a90f5 (PR #24), diffed against its parent 3011ae4 (39 files). Nothing remote was run: no `supabase link`, `db push`, `vercel`, Management API call or `gh secret`. No `.env*` file was read. The scripts were run only offline (`plan`, `--fixture`). Local e2e was not run (speed rule 1). The verdict assumes CI on PR #24 is green.

## Verdict

The code is sound. The workflow order, the CLI flags, the guards, the migration, the cookie and IP changes, the row cap and the pin updates all check out. No test was weakened.

The verdict is FAIL because of three small defects in the human-facing part (Q-1 to Q-3). The worst one: the error lines meant to send a non-expert to the right checklist step name the wrong step. Each is a fix of a few lines, and a combined re-check is enough. Nothing in the code part is blocked. The live-only checks are listed in section 6.

## 1. Acceptance criteria and routed items

| Item (BUILD_PLAN row, LOG routes) | Where | Result |
|---|---|---|
| A merge to `staging` migrates and deploys | `deploy-staging.yml`: ci → database → web → verify | implemented; live |
| Vercel project, root `web`, bom1, Pro (docs/07 §11) | docs/11 step 2; `web/vercel.json` `regions: ["bom1"]` | documented and implemented |
| CI secrets `SUPABASE_ACCESS_TOKEN`, `STAGING_DB_PASSWORD`, `STAGING_PROJECT_REF`, Vercel token | docs/11 steps 3 and 4 | documented; the names match the workflow exactly (section 3) |
| The Founder signs in with Google (G-1) | docs/11 step 10 | left for the live run |
| Google-only apart from the test sign-in | `pinnedAuth`: email on (hook refuses everyone but `.test`), every other provider turned off by `apply` and FAILed by `check` | implemented. The test sign-in is off on the web app (decision 4), and `smoke-app` asserts `/login/test` is 404. This is an accepted choice. |
| `seed.sql` starts with the production guard (P1-T01 M1) | `private.refuse_on_production`; the first statement of seed.sql; `seed-guard.test.mjs` | implemented and tested |
| `app.environment = 'staging'` on staging | docs/11 step 5; `preflight` fails closed | documented and implemented |
| Test accounts only on `kigantoglobal.test` | existing hook; no CI step creates staging accounts | implemented (none are created) |
| Secure cookies on Vercel whatever `X-Forwarded-Proto` says (P1-T06a R2-L1) | `onVercel()` in `server.ts` and `proxy.ts` | implemented and tested |
| Site URL is the exact origin; nothing else on that host (P1-T06 D-3) | `parseOrigin`, the workflow `case`, `site_url` and allow-list pinned; docs/11 step 1.3 | implemented and documented |
| Auth pinned and checked by script: confirmations on, secure email change on (M-1) | `staging-settings.mjs apply` and `check` | implemented, 14 tests |
| Manual linking, anonymous and phone off (P1-T06g L-3/S-2) | `pinnedAuth` | implemented |
| sign_in audit IP is the real client IP (L-2) | `client-ip.ts` (only `x-vercel-forwarded-for`, only when `VERCEL=1`) | implemented and tested; live check in step 10.5 |
| Mail only to `.test`: Send Email hook (L-5), dead confirm mails (R2-I1) | `auth_hooks.drop_email` drops all auth mail, pinned on | implemented. The email rate limit is only a WARN above 30, which is acceptable because all mail is dropped. |
| Deployment protection or a per-client limit (L-6) | Vercel Authentication (step 2.4.4); `smoke-app` fails the deploy if `/login` answers without the bypass | implemented and documented. Residual: direct calls to the Auth API are still possible, as the row's "or" allows. |
| `jwt_secret` not set at database level (P1-T05b) | `check` (`jwt_secret_set`), docs/11 step 5.2 | implemented |
| Ban a linked account; its token reads nothing (P1-T06s I-3) | `ban-probe` (DO block that always raises), workflow input | implemented; live (step 11) |
| Realtime private_only, checked by an anon join (P1-T09) | `apply` pins it, `check` reads it, `smoke-realtime.mjs` tries the join | implemented; live |
| S-1: start stacks only from the checkout with `supabase/.env` (P1-T06g) | docs/11 Notes | documented |
| No open redirect on any path (P1-T06g L-1) | `smoke-app.mjs`, 12 probes | implemented; live |
| `smoke-exposed-schemas.mjs` in deploy-staging; Q-6 fallback (P1-T07 M-2) | verify job; rpc 404 PGRST202 fallback | implemented, 2 new tests |
| Cron jobs scheduled once `app.environment` is set (P1-T12) | Migrations call `private.schedule_kiganto_jobs()` when the setting is staging. Step 5 comes before step 8, so the first `db push` schedules them. `check` WARNs when there are 0 jobs. | implemented by ordering. See Q-1: the WARN points to a step that does not mention it. |
| People import about 150 rows (P1-T20 L-4) | `SHEET_MAX_ROWS.people = 150`, applied in both validate and apply (`readFile` at handler.ts 195 and 244) | implemented and tested |

No routed item was missed. Every item is implemented, documented, or explicitly left for the live run.

## 2. The workflow

- **Job order:** `ci` (`uses: ./.github/workflows/ci.yml`) → `database` (needs ci) → `web` (needs database) → `verify` (needs web). PyYAML parse of both files (`actionlint`, `shellcheck` and `yamllint` are not installed and were not downloaded):
  ```
  .github/workflows/ci.yml on= ['pull_request', 'push', 'workflow_dispatch', 'workflow_call']
  .github/workflows/deploy-staging.yml on= ['push', 'workflow_dispatch']
     ci needs= None uses= ./.github/workflows/ci.yml if= github.ref == 'refs/heads/staging' perm= {'contents': 'read'}
     database needs= ci / web needs= database / verify needs= web
    top perms {'contents': 'read'} concurrency {'group': 'deploy-staging', 'cancel-in-progress': False}
  ```
- **ci.yml change:**
  - `workflow_call` was added, and `staging` was removed from `push` (now `[main]`). `pull_request` is unchanged, so PR CI still runs.
  - ci.yml uses no `secrets.` or `vars.`, so the missing `secrets: inherit` costs nothing.
  - Its `env` and `permissions` are its own (`contents: read`), which is within the caller's grant.
  - Its concurrency group is `ci-<ref>`, different from the caller's `deploy-staging`, so there is no deadlock.
  - The only `if:` is `failure()`, so `github.event_name` being `push` when called does not matter.
  - The new guards step `node --test scripts/` has its own setup-node.
- **CLI 3.7.0 flags** (local `--help`, offline):
  - `db push` has `--remote[=<ref|branch|url>]`, `--include-seed`, `--skip-vault`, `--dry-run`, `--include-all` and global `--yes`.
  - `functions deploy` has `--remote[=<ref|branch>]`, `--use-api` and `--yes`.
  - `link` has `--project-ref`.
  - Every flag used exists. The seed paths in config.jsonc are `./seed/reference.sql` and `./seed.sql`.
  - That the CLI reads `SUPABASE_DB_PASSWORD` from the environment (rather than `--password`) is not verifiable offline: live.
- **Vercel flow:** `vercel pull --yes --environment=preview`, then `vercel build` (preview, matching the pulled env), then `url=$(vercel deploy --prebuilt)`, then `vercel alias set "$url" "$host"`. The CLI is pinned to 69.10.0. `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` are set as job env. This is the documented flow; that it works with Root Directory `web` from the repository root is live.
- **Shell:** `${!name}` indirect checks and `flags` arrays are fine under bash `-e`; the `[ ... ] && flags+=` lines are not the last command. Secrets reach steps only through `env:`. `--token "$VERCEL_TOKEN"` on the command line is Vercel's documented pattern, and GitHub masks it.

## 3. The human checklist (docs/11)

Good:
- 11 ordered steps, each saying where to click.
- "Never paste a secret into chat" is in a box at the top and repeated in 10.7.
- Every secret and variable name the workflow reads appears in step 4: the 8 secrets plus `STAGING_APP_ORIGIN`.
- The docs/10 cross-references (7.4 password, 7.5 reference, 8.6 staging client) are correct.
- The Founder email update in step 10.1 works as postgres. Probe on kdb, rolled back: `UPDATE 1`, KG-0001 gets the new address.

Defects:

- **Q-1 (Low, must fix): wrong step numbers in the FAIL and WARN lines.** docs/11 8.5 tells the human "read its FAIL line: it names the setting and the step of this page", so these send a non-expert to the wrong place:
  - `deploy-staging.yml:83` "steps 4 and 6": the secrets and the variable are step 4 (the values come from step 3); step 6 is the Edge Function secrets.
  - `deploy-staging.yml:143` "steps 2 and 6": the Vercel secrets are entered in step 4.
  - `staging-settings.mjs:163` function secret not set, "step 7": should be step 6.
  - `staging-settings.mjs:221-222` Vault, "step 8": should be step 7.
  - `staging-settings.mjs:223` "run select private.schedule_kiganto_jobs(); ... (step 8)": step 8 does not mention it, and no step does. Add a line to step 8 (or a troubleshooting bullet in 8.5): if this WARN shows, run that select in the SQL Editor; it is safe to repeat.
- **Q-2 (Low, must fix): Google may already be on.** docs/10 step 8.8 (Phase 0) already told the human to turn Google on in the staging project, before any hook exists there. docs/11 assumes it is off: step 8.4 expects "Google is off", and step 9 says "Google must not be on without the first [hook]". Add before step 8:
  - if Google is already on, turn it off until step 9;
  - in the SQL Editor, `select count(*) from auth.users;` should be 0. Any account made before the hook existed was never checked, so report it.
- **Q-3 (Low, must fix): Vercel Git deployments.** The note after step 2 says "web/vercel.json turns Vercel's own Git deployments off: only the workflow deploys". But `git.deploymentEnabled` is read from the commit being deployed. Every other branch (main, the p1-* branches) still auto-builds through the Git integration, using the Preview variables, which point at staging Supabase. Pushes to the default branch build Production. Add to step 2.4: **Settings, Git, Ignored Build Step: "Don't build anything"** (or disconnect the repository; the CLI deploy needs no Git link). Then fix the sentence.

Not blocking (notes):
- N-1: Vercel Authentication needs the Founder as a Vercel team member, which is a paid Pro seat. Mention it under Q-31 (budget).
- N-2: Do not pick the Vercel project's own production domain as the staging origin (Standard Protection leaves production domains public; `smoke-app` would FAIL). One clause in step 1.
- N-3: docs/11 step 6.2 says never set `LIVE_CALLS`, but `check` does not look for it. The fixture `secrets.json` even has `LIVE_CALLS` set, and `check --fixture` passes with no WARN. A WARN when `LIVE_CALLS` is present would pin it.
- N-4: Step 3.3 says "20 letters and digits". The script requires lower case. Harmless, since refs are lower case.
- N-5: The import page has no client-side pre-check per sheet (`/sheets` returns only `max_rows: 2000`). A 151-row people file gets the clear server message "The file has 151 rows; the limit is 150 for the people sheet. Split it into smaller files." That is acceptable.

## 4. Scripts, cap and pins

- `node --test scripts/` (Node 26.15.1): tests 29, pass 29, fail 0. These include fixture coverage of every check path.
- `plan` prints the pinned settings with no token. A bad origin (`https://kiganto-os-staging.vercel.app/`) gives a plain refusal with exit 2. `check --fixture` with the test origin prints `staging-settings check: PASS`. The error messages are plain, apart from the step numbers in Q-1.
- **Row cap:** import tests under the Node shim: 38 passed, 0 failed.
  - 150 rows pass the file check; 151 fail before any database call.
  - Other sheets keep 2,000.
  - Help text: "At most 2,000 rows (150 rows for people) and 2,000,000 characters per file."
- **Pins, not weakened:**
  - `auth_hook` #24 excludes only the pair (`drop_email`, `supabase_auth_admin`). anon, authenticated and service_role are still checked against `drop_email`.
  - `audit_hardening` #48 and #50 each gain exactly one entry.
  - The removed people-over-2000 assertion is replaced by the 150 boundary plus a 2,001-row invoices check.
  - Mutant M4 (below) proves #24 and #50 still bite.
- **The migration:** both functions use `search_path = pg_catalog, pg_temp`, qualified names, and EXECUTE revoked from public, anon, authenticated and service_role. `drop_email` is granted to supabase_auth_admin only. The P1-T07 generic pins and the role files all pass on kdb: `helpers/00_search_path`, `rls/01_grants`, `02_policy_shape`, `03_policy_shape_t04`, `schema/00_spec_columns`, `auth/staging_guards` 22/22. Probe: `refuse_on_production` passes and `drop_email` answers `{}` under `staging`.

## 5. Gates run (real output)

- `kdb.sh all t23q` on a fresh `up` (61 migrations): `kdb summary: files=102 tests=11251 failed_files=1`. The only failure is `auth/session_check.test.sql` #10, the known stand-in gap. These results come from kdb; CI is the merge gate.
- Web: lint exit 0, format:check exit 0, typecheck exit 0, test `Test Files 82 passed (82)`, `Tests 1155 passed (1155)`. Build was not run (one line of help text; CI builds it).
- `python spec/spec.py`: exit 0, no git diff.
- Mutants (4), every one reverted. `git status --short` is empty at the end.

| # | Mutant | Caught by |
|---|---|---|
| M1 | preflight accepts any non-empty `app.environment` | `preflight refuses anything but app.environment = staging` (1 failed / 29) |
| M2 | smoke-app counts every redirect target as the same origin | `an open redirect on any probe fails (L-1)` (1 failed / 29) |
| M3 | `SHEET_MAX_ROWS.people = 2000` | handler.test.ts `validate: damaged CSV, empty file, no rows, too many rows` FAIL |
| M4 | `grant execute on auth_hooks.drop_email(jsonb) to authenticated` (kdb) | staging_guards #18, auth_hook #24, audit_hardening #50 (3 of 3 files failed). After the revoke, 249 tests, 0 failed files |

- kdb `t23q` removed ("removed kdb-t23q"; no container left).

## 6. Left for the first live run (not judged here)

1. `alter database postgres set app.environment` is allowed for hosted postgres (step 5).
2. The CLI uses `SUPABASE_DB_PASSWORD` for `--remote`; `db push --include-seed` seeds the remote; `functions deploy --use-api` works.
3. `vercel build` from the repository root with Root Directory `web`; `vercel alias set` on the chosen `*.vercel.app` name; Standard Protection covers the alias (`smoke-app`).
4. Management API field names (`/config/auth`, `/config/realtime`, `/postgrest`, `/secrets` digest format, `database/query` with `parameters`). `check` fails closed on a missing field.
5. Hosted Realtime refuses the anon public join; the Data API exposure check passes or falls back as intended.
6. G-1 Google sign-in, the P1-T06g identity checks, the refusal, the sign-in IP is the visitor's (10.5), the Secure cookie (10.6).
7. The ban probe on hosted (postgres may update `auth.users`; the probe raises before=true after=false).
8. Cron jobs scheduled after the first push (`check` shows "N kiganto cron jobs active").

FAIL

# P0-T05 QA report, round 1

Tester: qa-tester (independent). Date: 2026-12-22. Repository `C:\Users\ADMIN\Downloads\admin_panel`, branch `p0-setup`. PR #1 (`p0-setup` → `main`) on `kigantoglobal-tech/Kiganto_admin_panel` (private). CI run under test: **51060827309**.

Task row (verbatim):

> P0-T05 | CI: `ci.yml` running lint, typecheck, unit tests, the spec regeneration check, `supabase test db` (Supabase CLI in Actions) and Playwright against local | architect | P0-T03, T04 | `.github/workflows/ci.yml` | CI green on a pull request

Inputs read: the task row, BUILD_PLAN rule 7, the LOG.md DECISION on skipping `supabase test db`, CLAUDE.md G-05/G-06, FILE_STRUCTURE.md line 154, docs/07, `.claude/commands/build-next.md` and `.github/workflows/ci.yml`. **There is no `orchestration/reports/P0-T05-build.md`** (defect 1). I tested the workflow and the run directly.

**Note on timing.** `ci.yml` is identical at `b78e954` (run 51060827309) and at `e9a38af`, which the orchestrator pushed while I was testing (`git diff b78e954 e9a38af -- .github | wc -l` → `0`). That push started run 51063425557, which I only read (see section 2b).

## 1. What the workflow runs, against the row and rule 7

| Required | Where in `ci.yml` | In the run log? |
|---|---|---|
| lint | job `web`, line 43 `pnpm lint` | yes, `$ eslint`, exit 0 |
| typecheck | line 45 `pnpm typecheck` | yes, `next typegen && tsc --noEmit`, "✓ Types generated successfully" |
| unit tests | line 46 `pnpm test` | yes, vitest "Test Files 1 passed (1) / Tests 1 passed (1)" |
| spec regeneration check (rule 7) | job `guards`, lines 60-61 `python spec/spec.py` + `git diff --exit-code -- spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema` | yes, "ok: 113 tables, … 2460 schema tests", no diff |
| `supabase test db`, CLI in Actions | job `local`: `supabase/setup-cli@v1` with 3.7.0 (line 77), `supabase start -x studio,imgproxy` (line 81), skip-guarded `supabase test db` (lines 85-89) | Supabase started; the step printed the documented skip notice (no migrations) |
| Playwright against local | job `local`, lines 102-107: Chromium install, `pnpm e2e` (production build via the Playwright `webServer`) on the same runner as the local Supabase stack | yes, "1 passed (13.4s)" |
| Extra (not required) | `pnpm format:check` (44), `pnpm build` (47), G-05 key guard (62-70), report upload on failure (108-114) | all ran; upload skipped because nothing failed |

The `git diff` pathspecs match BUILD_PLAN rule 7 exactly, and every pathspec matches tracked files, so none of them is vacuous:

```
$ for p in spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema; do git ls-files -- "$p" | wc -l; done
  spec                         6 tracked files
  docs/*.generated.md          3 tracked files
  templates                    42 tracked files
  supabase/seed/reference.sql  1 tracked files
  supabase/tests/schema        1 tracked files
```

## 2. Run 51060827309: green, and every step really ran

```
$ gh pr view 1 --json number,state,baseRefName,headRefName,headRefOid,statusCheckRollup
{"baseRefName":"main","headRefName":"p0-setup","headRefOid":"b78e9549002b149d8d9187317d45c149831a7c6b","mergeable":"MERGEABLE","number":1,"state":"OPEN","statusCheckRollup":[
 {"name":"Web (lint, format, typecheck, unit tests, build)","conclusion":"SUCCESS","startedAt":"2026-12-22T12:45:26Z","completedAt":"2026-12-22T12:46:20Z", ...},
 {"name":"Spec check and key guard","conclusion":"SUCCESS","startedAt":"2026-12-22T12:45:25Z","completedAt":"2026-12-22T12:45:32Z", ...},
 {"name":"Database tests and e2e against local Supabase","conclusion":"SUCCESS","startedAt":"2026-12-22T12:45:26Z","completedAt":"2026-12-22T12:48:03Z", ...}]}

$ gh run view 51060827309 --json ... --jq '{id,status,conclusion,event,headBranch,headSha,jobs:[...steps]}'
{"conclusion":"success","event":"pull_request","headBranch":"p0-setup","headSha":"b78e9549002b149d8d9187317d45c149831a7c6b","id":51060827309,"status":"completed","jobs":[
 {"name":"Spec check and key guard","steps":["1 Set up job: success","2 Run actions/checkout@v5: success","3 Run actions/setup-python@v6: success","4 Regenerate from the spec; generated files must not change (G-03): success","5 No service_role key in web/ (G-05): success", ...]},
 {"name":"Web (lint, format, typecheck, unit tests, build)","steps":[... "5 Run pnpm install --frozen-lockfile: success","6 Run pnpm lint: success","7 Run pnpm format:check: success","8 Run pnpm typecheck: success","9 Run pnpm test: success","10 Run pnpm build: success", ...]},
 {"name":"Database tests and e2e against local Supabase","steps":[... "3 Run supabase/setup-cli@v1: success","4 Start local Supabase: success","5 supabase test db: success", ... "8 Install web dependencies: success","9 Install Playwright Chromium: success","10 End-to-end tests (production build): success","11 Keep the Playwright report when e2e fails: skipped", ...]}]}

$ gh run view 51060827309 --log > run-51060827309.log ; cut -f1 | uniq -c
    869 Database tests and e2e against local Supabase
    191 Spec check and key guard
    340 Web (lint, format, typecheck, unit tests, build)
```

Log excerpts, one or more per step (timestamps stripped):

```
[guards] Run actions/setup-python@v6        Successfully set up CPython (3.12.16)
[guards] Regenerate from the spec           ##[group]Run python spec/spec.py
                                            git diff --exit-code -- spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema
                                            ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
[guards] No service_role key in web/        ##[group]Run if git grep -nE 'SERVICE_ROLE|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web; then
                                            (no match lines, no ::error::, step success)
[web] checkout                              5929e04832dbad8a17a787da5cca248f43a382f7   (refs/pull/1/merge)
[web] Run pnpm install --frozen-lockfile    Packages: +601 (100% downloaded) / ✓ Lockfile passes supply-chain policies / Done in 9.2s using pnpm v12.30.1
[web] Run pnpm lint                         $ eslint
[web] Run pnpm format:check                 $ prettier --check . / All matched files use Prettier code style!
[web] Run pnpm typecheck                    $ next typegen && tsc --noEmit / ✓ Types generated successfully
[web] Run pnpm test                         $ vitest run / ✓ src/app/page.test.tsx (1 test) 82ms / Test Files 1 passed (1) / Tests 1 passed (1)
[web] Run pnpm build                        ▲ Next.js 16.5.3 (Turbopack) / ✓ Compiled successfully in 4.8s / ✓ Generating static pages using 1 worker (4/4) / ┌ ○ / └ ○ /_not-found
[local] Set up job                          GITHUB_TOKEN Permissions: Contents: read / Metadata: read
[local] Start local Supabase                error from registry: Rate exceeded / Retrying after 4s: public.ecr.aws/supabase/storage-api:v1.112.4
                                            Starting database... / Initialising schema... / ▲ no files matched pattern: supabase/seed.sql
                                            Starting containers... / Started supabase local development setup.   (12:45:34 -> 12:46:54)
[local] supabase test db                    ##[group]Run if compgen -G "supabase/migrations/*.sql" > /dev/null; then
                                            ##[notice]No migrations yet: supabase test db starts with P1-T01 (BUILD_PLAN rule 7).
[local] Install web dependencies            Packages: +601 (100% reused) / Done in 4.4s using pnpm v12.30.1
[local] Install Playwright Chromium         Chrome for Testing 161.0.8219.4 (playwright chromium v1260) downloaded ... / Chrome Headless Shell 161.0.8219.4 ... downloaded
[local] End-to-end tests (production build) $ playwright test
                                            [WebServer] $ next build
                                            [WebServer] $ next start --hostname 127.0.0.1 --port 3000
                                            Running 1 test using 1 worker
                                              ✓  1 [chromium] › e2e/smoke.spec.ts:3:1 › home page loads (404ms)
                                              1 passed (13.4s)
[local] Complete job                        ##[warning]Node.js 20 is deprecated. The following actions target Node.js 20 but are being forced to run on Node.js 24: pnpm/action-setup@v4, supabase/setup-cli@v1.
```

Each required check ran and printed real output. `supabase test db` did not run. It skipped, as BUILD_PLAN rule 7 and the LOG.md DECISION allow while there are no migrations.

### 2b. Second run (read only, not re-run by me): 51063425557 on `e9a38af`

```
$ gh run view 51063425557 --json status,conclusion,headSha,event,jobs
{"conclusion":"success","event":"pull_request","headSha":"e9a38afc1ddae0c9052a9086ecf6dc60cba8fb97","jobs":[
 {"name":"Web (lint, format, typecheck, unit tests, build)","conclusion":"success","startedAt":"2026-12-22T12:58:38Z","completedAt":"2026-12-22T12:59:17Z"},
 {"name":"Database tests and e2e against local Supabase","conclusion":"success","startedAt":"2026-12-22T12:58:39Z","completedAt":"2026-12-22T13:02:14Z"},
 {"name":"Spec check and key guard","conclusion":"success","startedAt":"2026-12-22T12:58:38Z","completedAt":"2026-12-22T12:58:43Z"}],"status":"completed"}
log: "ok: 113 tables ...", "All matched files use Prettier code style!", "Tests 1 passed (1)", "##[notice]No migrations yet ...", "1 passed (17.4s)",
     and again "Error response from daemon: error from registry: Rate exceeded" / "Retrying after 4s: public.ecr.aws/supabase/storage-api:v1.112.4"
     (Start local Supabase 12:58:47 -> 13:00:51, 2 min 04 s)
```

## 3. BUILD_PLAN rule 7, run by me (scratch clone of `b78e954`, `core.autocrlf=false`, Node v26.15.1, pnpm 12.30.1)

```
$ pnpm -C web install --frozen-lockfile     ... Done in 54.5s using pnpm v12.30.1   exit=0
$ pnpm -C web lint                          $ eslint                                exit=0
$ pnpm -C web typecheck                     ✓ Types generated successfully         exit=0
$ pnpm -C web test                          Test Files 1 passed (1) / Tests 1 passed (1)   exit=0
$ Test-Path supabase/migrations             False   -> supabase test db skipped (rule 7)
$ python spec/spec.py; git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
exit=0
$ git status --porcelain
(empty)
```

## 4. Will `supabase test db` start running once a migration exists?

The step has no `working-directory` (lines 82-89), so it runs at the repository root, which is where `supabase/migrations/` lives. `compgen -G` is a bash builtin and the step shell is `/usr/bin/bash -e {0}` (log). I extracted the exact `run:` block from `ci.yml` with awk and ran it under `bash -e`. `supabase` was replaced by a stub function, so nothing real ran:

```
--- snippet extracted from ci.yml ---
if compgen -G "supabase/migrations/*.sql" > /dev/null; then
  supabase test db
else
  echo "::notice::No migrations yet: supabase test db starts with P1-T01 (BUILD_PLAN rule 7)."
fi
-------------------------------------
1) no supabase/migrations dir (today's checkout):  ::notice::No migrations yet: ...   step exit=0
2) empty supabase/migrations/:                     ::notice::No migrations yet: ...   step exit=0
3) only .gitkeep:                                  ::notice::No migrations yet: ...   step exit=0
4) .sql only in a subfolder:                       ::notice::No migrations yet: ...   step exit=0
5) P1-T01-style migration supabase/migrations/20270105093000_00_core_schema.sql:
                                                   RUNS: supabase test db             step exit=0
6) two migrations, one name with a space:          RUNS: supabase test db             step exit=0
7) same, with nullglob and failglob set:           RUNS: supabase test db             step exit=0
8) migration present, supabase test db fails (stub returns 3):
                                                   RUNS: supabase test db -> pgTAP failures   step exit=3 (non-zero = step fails)
GNU bash, version 5.3.20(1)-release
```

The skip ends automatically with the first top-level `*.sql` in `supabase/migrations/`, which is where P1-T01 writes (`supabase/migrations/*_00_core_schema.sql`). A pgTAP failure then fails the job. `supabase start` (line 81) runs before the test and applies the migrations to the fresh stack. The CLI also reads migrations only from the top level, so case 4 matches the CLI's behaviour.

## 5. The `service_role` guard (G-05)

All probes are fake. The JWT header and signature are made up, the payload ref is fictional, and no real key was used. Probes ran in the scratch clone; the main working tree was not touched.

```
$ (exact CI guard on web/ at b78e954, and again at e9a38af)
guard silent: step passes

$ python -I make_probes.py <clone>     (brute force: base64url of random text containing "service_role", same regex as line 66)
  offset mod 3 = 0: 10298/10298 matched
  offset mod 3 = 1: 10199/10199 matched
  offset mod 3 = 2: 9503/9503 matched
control (anon/authenticated payloads): 0/30000 matched
payload jwt_compact: service_role byte offset mod 3 = 1
payload jwt_spaced: service_role byte offset mod 3 = 0
payload jwt_role_first: service_role byte offset mod 3 = 0

$ (exact CI guard, one probe file at a time, files git-added under web/guard-probe/)
  web/guard-probe/a_service_role_env.ts            FIRES (CI fails)     process.env.SUPABASE_SERVICE_ROLE_KEY
  web/guard-probe/d_sb_secret_value.ts             FIRES (CI fails)     "sb_secret_QAPROBEfakeNotARealKey000"
  web/guard-probe/jwt_jwt_compact.ts               FIRES (CI fails)     fake JWT, payload {"iss":"supabase","ref":"qaprobefakeref000000","role":"service_role",...}
  web/guard-probe/jwt_jwt_spaced.ts                FIRES (CI fails)     same with "role": "service_role"
  web/guard-probe/jwt_jwt_role_first.ts            FIRES (CI fails)     {"role":"service_role",...}
  web/guard-probe/jwt_jwt_anon_control.ts          silent (CI passes)   fake JWT with "role":"anon" (correct: no false positive)
  web/guard-probe/e_new_style_secret_env.ts        silent (CI passes)   process.env.SUPABASE_SECRET_KEY        <- defect 2
  web/guard-probe/f_old_service_key_env.ts         silent (CI passes)   process.env.SUPABASE_SERVICE_KEY       <- defect 2
  web/guard-probe/g_camel_case.ts                  silent (CI passes)   process.env.serviceRoleKey

$ sample fake JWT (decoded payload):
{"iss":"supabase","ref":"qaprobefakeref000000","role":"service_role","iat":1700000000,"exp":2000000000}
```

As required, the guard catches `SUPABASE_SERVICE_ROLE_KEY`, `sb_secret_` values, and a JWT whose payload has `"role":"service_role"` at every byte alignment. The three base64 fragments contain no `+` or `/`, so base64 and base64url give the same result. It does not fire on the current `web/`, where the prose in `web/.env.example` and `web/README.md` is lowercase or reworded. It misses the new-style secret key's variable name (defect 2).

## 6. Permissions, secrets and logs

```
$ grep -nE "secrets\.|\$\{\{ *secrets|env\.[A-Z_]*KEY|GITHUB_TOKEN" .github/workflows/ci.yml
exit=1 (1 = the workflow uses no secrets)

run log, Set up job (every job):  GITHUB_TOKEN Permissions / Contents: read / Metadata: read
run log, setup-python:            token: ***        (masked)

$ secret-shape scan of the full run log (sbp_, sb_secret_, sb_publishable_, JWT, gh*_ tokens, github_pat_, AKIA, PEM, hex S3 keys); values fully redacted in this report:
1005: Publishable │ <publishable key, 46 chars>        <- printed by `supabase start`
1006: Secret      │ <secret key, 41 chars>             <- printed by `supabase start`
1013: Access Key  │ <32 hex chars>                     <- printed by `supabase start` (local Storage S3)
1014: Secret Key  │ <64 hex chars>                     <- printed by `supabase start` (local Storage S3)
(no other hit in 1,400 lines)

$ (same 4 values taken from the CI log) grep -a -c -F <value> C:\Users\ADMIN\scoop\apps\supabase\3.7.0\supabase.exe
  CI-log value printed for Secret       (len 41): occurrences in supabase.exe 3.7.0 = 2
  CI-log value printed for Publishable  (len 46): occurrences in supabase.exe 3.7.0 = 2
  CI-log value printed for Access Key   (len 32): occurrences in supabase.exe 3.7.0 = 2
  CI-log value printed for Secret Key   (len 64): occurrences in supabase.exe 3.7.0 = 2
```

- **Permissions.** They are least-privilege. Workflow-level `permissions: contents: read` (lines 16-17) applies to all 3 jobs, and the runner confirms `Contents: read, Metadata: read`. The trigger is `pull_request`, not `pull_request_target`. No job asks for more, and `upload-artifact` and the setup-node cache need no extra scope.
- **Secrets.** No repository secret is referenced and none is printed. The only secret-shaped strings in the log are the four local-stack defaults that `supabase start` prints. They are constants compiled into the Supabase CLI binary, shared by every local install, and the CLI itself says "API keys and JWT secrets are shared defaults. Do not use in production". So this is not a leak. See observation 1 for keeping the log clean anyway.

## 7. GitHub Actions minutes (private repository on GitHub Free)

```
$ gh api repos/kigantoglobal-tech/Kiganto_admin_panel/actions/runs/51060827309/timing
{"billable":{"UBUNTU":{"total_ms":0,"jobs":3,"job_runs":[{"job_id":157656397845,"duration_ms":0},{"job_id":157656398549,"duration_ms":0},{"job_id":157656398597,"duration_ms":0}]}},"run_duration_ms":166000}
$ gh api "/users/kigantoglobal-tech/settings/billing/usage?year=2026&month=12"
gh: Not Found (HTTP 404) / This API operation needs the "user" scope.   (I did not change gh auth scopes)
```

The timing endpoint's `billable` field reads 0 (GitHub is retiring it), so I worked the cost out from the job times. GitHub bills each job rounded up to a whole minute, with Linux at a 1x multiplier:

| Run | Spec check and key guard | Web | Database tests and e2e | Billed minutes | Wall clock |
|---|---|---|---|---|---|
| 51060827309 | 7 s → 1 | 54 s → 1 | 2 min 37 s → 3 | **5** | 2 min 46 s |
| 51063425557 | 5 s → 1 | 39 s → 1 | 3 min 35 s → 4 | **6** | about 3 min 36 s |

- **Where the time goes** (run 51060827309): `supabase start` took 80 s, Playwright install 28 s and e2e 14 s. In run 51063425557, `supabase start` took 2 min 04 s.
- **Allowance.** GitHub Free includes 2,000 Linux minutes a month for private repositories. At 5-6 minutes a run, that is roughly 330-400 runs a month. Every push to a PR and every push to `main` or `staging` uses one run.
- **Growth.** The database job will grow when `supabase test db` and real e2e suites start (P1). I could not read this account's actual usage because the billing API needs the `user` scope.

## Acceptance criterion

| Criterion | Result | Evidence |
|---|---|---|
| CI green on a pull request | pass | Run 51060827309: `event: pull_request`, PR #1, head `b78e954`, all 3 jobs `success`; logs show each check executing (section 2). Run 51063425557 on `e9a38af` is also green. |
| Row scope: lint, typecheck, unit, spec check, `supabase test db` (CLI in Actions), Playwright against local | pass, with defects 2 and 3 in the guards | Sections 1 to 4 |

## Defects

1. **No build report for P0-T05.** Severity: low (process), but CLAUDE.md "Definition of done" item 5 and build-next step 2 ("It must write `orchestration/reports/<ID>-build.md`") both require one.
   - Steps: `ls orchestration/reports/`, then `git log --all --name-only --format= | grep -i "P0-T05"`.
   - Expected: `orchestration/reports/P0-T05-build.md` with changed files, the commands run and their output, the acceptance evidence, and the reason for each third-party action (`pnpm/action-setup@v4`, `supabase/setup-cli@v1`, `actions/upload-artifact@v4`; G-18 spirit).
   - Actual: only `P0-T02-build.md`, `P0-T03-build.md` and `P0-T04-build.md` exist. Commit `b78e954` is titled "CI workflow (P0-T05) and the P0-T02 report", and the P0-T02 report says only "P0-T05 adds the workflow".
   - File: `orchestration/reports/P0-T05-build.md` (missing).

2. **The G-05 key guard misses the new-style secret key's variable name** (`SUPABASE_SECRET_KEY`, also `SUPABASE_SERVICE_KEY`). Severity: medium. It is an enforcement gap in a hard rule that FILE_STRUCTURE.md line 154 says CI enforces ("CI greps for it and fails").
   - Steps: in a clone, create `web/guard-probe/e.ts` containing `export const k = process.env.SUPABASE_SECRET_KEY;`, `git add` it, and run the command from `ci.yml` line 66.
   - Expected: the guard fires and the job fails.
   - Actual: silent, exit 1 from `git grep`, the step passes (section 5).
   - Why it matters:
     - This project uses Supabase's new API keys: `web/.env.example` names `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Their server-side counterpart is the secret key `sb_secret_…`, which acts as `service_role` and bypasses RLS. Its natural variable name contains `SUPABASE_SECRET`, not `SERVICE_ROLE`.
     - Literal key values never reach git, because `.env*` is ignored. That leaves the variable-name match as the only part of the guard that fires on real code, and it knows only the legacy name.
   - Fix, tested: add `SUPABASE_SECRET|SERVICE_KEY` to the pattern. The full pattern is `'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG'`. On the current `web/` at `e9a38af` it is still silent (`git grep … -- web` → exit 1).
   - File: `.github/workflows/ci.yml` line 66; the comment on lines 63-64 says the guard "Matches the variable name", which is true only for the legacy name.

3. **The spec regeneration check passes when a generated file was never committed.** Severity: low. The check copies the `git diff --exit-code` command from BUILD_PLAN rule 7, and `git diff` ignores untracked files.
   - Steps: in a clean clone, simulate a spec change whose new generated file was not committed: `git rm --cached templates/import/ad_accounts.csv && git commit -m probe && rm templates/import/ad_accounts.csv`. Then run `python spec/spec.py` followed by the command from `ci.yml` lines 60-61.
   - Expected: the step fails, because the committed tree is not what the spec generates (G-03).
   - Actual:
     ```
     ok: 113 tables, ... 2460 schema tests
     $ git diff --exit-code -- spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema
     exit=0   <- 0 means CI would pass
     $ git status --porcelain -- spec docs templates supabase/seed supabase/tests/schema
     ?? templates/import/ad_accounts.csv
     ```
   - Fix, tested: after the `git diff`, also run `test -z "$(git status --porcelain --untracked-files=all -- spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema)"`. In the clean clone the output is empty and the test passes. In the probe the output is `?? templates/import/ad_accounts.csv` and the test fails. BUILD_PLAN rule 7 should get the same wording; the architect owns both.
   - File: `.github/workflows/ci.yml` lines 60-61.

## Observations (non-blocking; recommended)

1. **`supabase start` output.** It prints the local default publishable, secret and S3 keys into the CI log (lines 1005-1014). They are public CLI constants (section 6), but they trip secret scanners and blur the "no secrets in logs" rule (G-06). Redirecting the output would keep the log clean, for example `supabase start -x studio,imgproxy > /dev/null` and then `supabase status -o json | jq 'del(.ANON_KEY,.SERVICE_ROLE_KEY,.SECRET_KEY,.S3_PROTOCOL_ACCESS_KEY_SECRET)'` when debugging is needed.
2. **Checkout credentials.** `actions/checkout@v5` runs with the default `persist-credentials: true` in all 3 jobs (log: `persist-credentials: true`). The token is `contents: read` on a private repository. Meanwhile 601 npm packages, Docker images and Playwright run in the same jobs. Setting `persist-credentials: false` costs nothing; no step pushes.
3. **Action pinning.** Actions are pinned to major tags (`@v5`, `@v4`, `@v1`, `@v6`), not commit SHAs. The log shows the SHAs that resolved (for example `actions/checkout@v5` → `fbc6f399…`, `supabase/setup-cli@v1` → `1dedf2c6…`).
4. **Node 20 deprecation warning.** It covers `pnpm/action-setup@v4` and `supabase/setup-cli@v1` (forced onto Node 24). It works today.
5. **ECR rate limit in both runs.** `supabase start` hit "error from registry: Rate exceeded" on `public.ecr.aws` in both runs and recovered on a retry. Expect occasional slow or flaky starts. In run 51063425557, start took 2 min 04 s against 80 s.
6. **"Playwright against local" is only nominally wired to Supabase.** The e2e step gets no `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from the local stack. That is harmless now: `git grep -nE "process\.env|NEXT_PUBLIC_SUPABASE|createClient|@supabase" -- web/src web/e2e` → exit 1, so no web code reads them. The first P1 task whose pages call Supabase will need them, for example exported from `supabase status -o env` into `$GITHUB_ENV`. `ci.yml` is P0-T05's write path, so plan that change with the architect rather than leave a P1 builder blocked by G-01.
7. **Cancelled runs on `main` and `staging`.** `concurrency.cancel-in-progress: true` (line 14) also applies to pushes to those branches. Two quick merges cancel the first commit's CI. Consider `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`.
8. **The e2e job runs its own `next build`.** The Playwright `webServer` builds again, after the `web` job's `pnpm build`. That is about 20-30 s of duplicate minutes per run, which is acceptable on the Free allowance.
9. **Two `service_role` greps disagree.** `.claude/commands/verify.md` step 5 still uses `service_role|SUPABASE_SERVICE_ROLE`, while `ci.yml` uses a different pattern. P0-T03 security L-5 and P0-T04 QA defect 1 already raised this. When defect 2 is fixed, align the two.
10. **Silent pass if `web/` moves.** The guard treats any non-zero `git grep` result as "clean". If `web/` were renamed or the pathspec matched nothing, the step would pass silently. This is minor.
11. **pnpm build scripts awaiting approval.** pnpm reports "Packages awaiting approval: @tanstack/react-table skills" in both jobs, so their build scripts are not run. This belongs to P0-T04's dependency set, not P0-T05.

FAIL

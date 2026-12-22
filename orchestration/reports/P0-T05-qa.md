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

---

# P0-T05 QA report, round 2

Tester: qa-tester (independent). Date: 2026-12-22. Branch `p0-setup`. Round-2 commit under test: **`4d1ce76`**, diffed against `e9a38af`. CI run under test: **51064988685** (PR #1, `pull_request`, head `4d1ce769db2c6fbfe6747322a64841f11ba8d249`). Inputs: the round-2 diff of `.github/workflows/ci.yml` and BUILD_PLAN rule 7, `orchestration/reports/P0-T05-build.md` (both sections), and my round-1 report above.

All probes ran in a scratch clone of `4d1ce76` under the session scratchpad (`core.autocrlf=false`). I deleted the clone after testing. The main working tree, Docker and `admin_panel-p1` were not touched, and I did not re-run or cancel any CI run.

**Note on timing.** While I tested, the orchestrator pushed `7ddc8ad` and then `1c3b0ca` to `p0-setup`. Neither changes `ci.yml` or rule 7:
- `gh api …/compare/4d1ce76…1c3b0ca` lists only `.claude/agents/architect.md`, `.claude/settings.json`, `.mcp.json`, `BUILD_PLAN.md` (the G-0, P0-T03 and P1-T06 rows), `LOG.md` and the P0-T03 and P0-T04 reports;
- `git diff 4d1ce76 HEAD -- .github/workflows/ci.yml | wc -l` → `0`.

## 0. What round 2 changed

`git diff --name-only e9a38af 4d1ce76`: `.github/workflows/ci.yml`, `BUILD_PLAN.md`, `LOG.md`, `orchestration/reports/P0-T02-qa.md`, `orchestration/reports/P0-T05-build.md` and `orchestration/reports/P0-T05-qa.md` (my round-1 report, committed unchanged).

- `ci.yml` is the task's write path.
- The rule 7 wording change in `BUILD_PLAN.md` is the one round 1 asked for, and the architect owns it. The P0-T02 tick and `LOG.md` are the orchestrator's close steps.

The `ci.yml` changes are:
- the `cancel-in-progress` expression;
- `persist-credentials: false` on all three checkouts;
- the spec step's untracked-file check;
- two more names in the key guard;
- the new step "Pass the local URL and publishable key to the web app".

## 1. Defect 1 (no build report): fixed

`orchestration/reports/P0-T05-build.md` exists in `4d1ce76` (72 lines). It has a round-1 section under the build-next template headings and a round-2 section. I checked each claim against `ci.yml`, `web/` and the run logs:

| Claim in the build report | My check | Result |
|---|---|---|
| pnpm version taken from `web/package.json` `packageManager` | `ci.yml` 37-39 `package_json_file: web/package.json`; `web/package.json:54` `"packageManager": "pnpm@12.30.1"`; log "Done in 4.5s using pnpm v12.30.1" | accurate |
| Node 26 with the pnpm cache | `ci.yml` 21, 40-44; log "Cache hit for: node-cache-Linux-x64-pnpm-…" | accurate |
| Playwright Chromium with system deps; production build because `CI` is set | `ci.yml` 123 `--with-deps chromium`; `web/playwright.config.ts:19` `command: process.env.CI ? …`; log `[WebServer] $ next build`, `[WebServer] $ next start` | accurate |
| Playwright report kept 7 days when e2e fails | `ci.yml` 127-133 | accurate |
| Permissions `contents: read`, no repository secrets | `ci.yml` 17-18; log "Contents: read / Metadata: read" in all 3 jobs | accurate |
| `printf 'const k = process.env.SUPABASE_SERVICE_ROLE_KEY\n' \| grep -cE 'SERVICE_ROLE\|sb_secret_'` → `1` | re-ran it: `1` | accurate |
| Run 51060827309: guards 7 s, web 54 s, local 157 s; run 51063425557 green | my round-1 figures: 7 s, 54 s, 2 min 37 s; 51063425557 success | accurate |
| Round 2: guard also matches `SUPABASE_SECRET` and `SERVICE_KEY`, still silent on `web/` | section 2 | accurate; wording nit in observation 5 |
| Round 2: spec check fails on untracked generated files; rule 7 says so | section 3 | accurate |
| Round 2: e2e gets URL and publishable key; secret key never exported | section 4 | accurate |
| Round 2: `persist-credentials: false` everywhere; PR-only cancel | section 5 | accurate |
| Not changed: SHA pinning left to P5; registry rate limit recovers on the CLI's retry | log lines 544-545, 556-558, 760-761: 3× "error from registry: Rate exceeded", each followed by "Retrying after 4s" | accurate |

The round-2 section lists none of the commands its author ran. It defers its evidence to this QA report (observation 3).

## 2. Defect 2 (key guard missed the new key names): fixed

I extracted the step's exact `run:` block from `ci.yml` at `4d1ce76` with awk, not by hand, and ran it under `bash -e` in the clone. Each probe was git-added alone under `web/guard-probe/`, checked, then removed. All probes are fake: the JWT header and signature are made up, the ref is fictional, and no real key was used.

```
--- guard_step.sh (extracted from ci.yml) ---
if git grep -nE 'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web; then
  echo "::error::A service_role key or its variable is in web/ (CLAUDE.md G-05)"
  exit 1
fi

== exact CI guard on the real web/ at 4d1ce76 (24 tracked files) ==
step exit=0                                   (silent: CI passes)
same pattern, git grep at e9a38af -- web:     exit 1 (no match)
same pattern, main working tree -- web:       exit 1 (no match)

== one probe at a time ==
a_service_role_env.ts      FIRES  (step exit=1, CI fails)   process.env.SUPABASE_SERVICE_ROLE_KEY
d_sb_secret_value.ts       FIRES  (step exit=1, CI fails)   "sb_secret_QAPROBEfakeNotARealKey000"
e_new_style_secret_env.ts  FIRES  (step exit=1, CI fails)   process.env.SUPABASE_SECRET_KEY        <- round-1 defect 2
f_old_service_key_env.ts   FIRES  (step exit=1, CI fails)   process.env.SUPABASE_SERVICE_KEY       <- round-1 defect 2
h_secret_key_bracket.ts    FIRES  (step exit=1, CI fails)   process.env["SUPABASE_SECRET_KEY"]
i_server_only_secret.ts    FIRES  (step exit=1, CI fails)   const { SUPABASE_SECRET_KEY } = process.env
j_service_key_admin.ts     FIRES  (step exit=1, CI fails)   createClient(url, process.env.SUPABASE_SERVICE_KEY!)
jwt_jwt_compact.ts         FIRES  (step exit=1, CI fails)   fake JWT, {"…","role":"service_role",…}
jwt_jwt_spaced.ts          FIRES  (step exit=1, CI fails)   fake JWT, "role": "service_role"
jwt_jwt_role_first.ts      FIRES  (step exit=1, CI fails)   fake JWT, {"role":"service_role",…}
jwt_jwt_anon_control.ts    silent (step exit=0)             fake JWT, "role":"anon"                (control: correct)
k_publishable_control.ts   silent (step exit=0)             process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (control: correct)
l_url_control.ts           silent (step exit=0)             process.env.NEXT_PUBLIC_SUPABASE_URL   (control: correct)
g_camel_case.ts            silent (step exit=0)             process.env.serviceRoleKey             (known gap, round 1)
m_lowercase_secret.ts      silent (step exit=0)             supabase_secret_key                    (case-sensitive)
n_generic_secret_key.ts    silent (step exit=0)             process.env.SECRET_KEY                 (generic name)

== what CI prints when it fires (probes e and f together) ==
web/guard-probe/e_new_style_secret_env.ts:1:export const k = process.env.SUPABASE_SECRET_KEY;
web/guard-probe/f_old_service_key_env.ts:1:export const k = process.env.SUPABASE_SERVICE_KEY;
::error::A service_role key or its variable is in web/ (CLAUDE.md G-05)
step exit=1

$ python -I make_probes_r2.py   (round-1 generator, regex replaced by the new pattern)
  offset mod 3 = 0: 10298/10298 matched
  offset mod 3 = 1: 10199/10199 matched
  offset mod 3 = 2: 9503/9503 matched
control (anon/authenticated payloads): 0/30000 matched
```

On CI (run 51064988685, log lines 1449-1465), the guard step shows the new pattern in its group header, prints nothing and succeeds.

- **Both earlier misses are now caught.** `SUPABASE_SECRET_KEY` and `SUPABASE_SERVICE_KEY` fire, in every form I tried.
- **Every round-1 case still fires.** That includes JWTs with `service_role` at all three base64 alignments.
- **No false positives.** The anon, publishable-key and URL controls stay silent, and so does the real `web/`.

Three gaps remain, all minor (observation 4): camelCase `serviceRoleKey`, lowercase `supabase_secret_key` and the generic `SECRET_KEY`.

## 3. Defect 3 (spec check passed with uncommitted generated files): fixed

I extracted the step's `run:` block from `ci.yml` the same way and ran it unchanged under `bash -e` (Python 3.12.10, GNU bash 5.3.20):

```
--- spec_step.sh (extracted from ci.yml) ---
python spec/spec.py
paths=(spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema)
git diff --exit-code -- "${paths[@]}"
untracked=$(git status --porcelain --untracked-files=all -- "${paths[@]}")
if [ -n "$untracked" ]; then echo "$untracked"; echo "::error::Generated files are missing from git"; exit 1; fi

== A) clean tree at 4d1ce76 ==
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
step exit=0
git status --porcelain --ignored -- spec templates docs supabase:   (empty; no __pycache__ left by spec.py, and .gitignore:34-35 ignore it anyway)

== B) round-1 probe: git rm --cached templates/import/ad_accounts.csv; git commit; rm the file ==
ok: 113 tables, … 2460 schema tests
?? templates/import/ad_accounts.csv
::error::Generated files are missing from git
step exit=1                                   <- round 1: exit 0
-- for contrast, the round-1 command alone:
git diff exit=0

== C) generated doc docs/03a-alert-rules.generated.md never committed (glob pathspec) ==
?? docs/03a-alert-rules.generated.md
::error::Generated files are missing from git
step exit=1
== D) generated schema test supabase/tests/schema/00_spec_columns.test.sql never committed ==
?? supabase/tests/schema/00_spec_columns.test.sql
::error::Generated files are missing from git
step exit=1
== E) tracked generated file differs from the spec output (a line appended to supabase/seed/reference.sql and committed) ==
diff --git a/supabase/seed/reference.sql b/supabase/seed/reference.sql   (the diff is printed)
step exit=1
== F) control: untracked files outside the checked paths (web/qa-untracked.txt, orchestration/qa-untracked.txt) ==
step exit=0
== H) control: untracked QA test under supabase/tests/rls (not a generated path) ==
step exit=0
```

- **The fix works.** The round-1 reproduction (B) now fails the step.
- **The glob pathspec works for untracked files too** (C).
- **The `git diff` part still works** (E).
- **Untracked files outside the generated paths do not trip it** (F, H), so QA's own tests under `supabase/tests/rls` will not break the check.

On CI (log lines 1430-1448), the group header shows all five new lines. The step then prints only "ok: 113 tables, …" and succeeds.

**BUILD_PLAN rule 7 wording.** The rule now reads "…`git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema`, with no untracked files under those paths either (`git status --porcelain --untracked-files=all -- <same paths>` empty)". That matches the CI step: the same command, the same five paths, and "empty" means pass. `.claude/commands/verify.md` step 1 still has only the `git diff`. It is outside P0-T05's write path (observation 4).

## 4. New step: "Pass the local URL and publishable key to the web app"

**Reading `ci.yml` 94-100:**
- the step's output is redirected to `/tmp/status.json`;
- only `.API_URL` and `.PUBLISHABLE_KEY` are read, and each is appended to `"$GITHUB_ENV"`;
- nothing is echoed to stdout, and the file is deleted afterwards;
- `SECRET_KEY`, `SERVICE_ROLE_KEY`, `JWT_SECRET`, `ANON_KEY` and `DB_URL` are never referenced.

**Simulation.** I ran the extracted block unchanged except that `/tmp/status.json` pointed to a scratch path. A stub `supabase` printed a fake status JSON with every key name, including fake secret, service-role, JWT and S3 values. A small `jq -r` stand-in was used because jq is not installed locally.

```
1) all keys present:        step exit=0; stdout: []; stderr: [Stopped services: [...]]
                            GITHUB_ENV: NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
                                        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_FAKEqaPROBE
                            status.json removed; fake secret values in GITHUB_ENV/stdout/stderr: 0
2) PUBLISHABLE_KEY renamed: step exit=0; GITHUB_ENV gets NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=null      <- fails open (observation 1)
3) supabase status fails:   step exit=1
(and with no jq at all:     step exit=0; both values empty)
```

**The real run (51064988685).** Values are redacted here; lengths and comparisons come from a script that never prints them.

```
874-884  [Pass the local URL …] group header: the 4 script lines, shell, env (no NEXT_PUBLIC_* yet)
885      [Pass the local URL …] Stopped services: [supabase_studio_kiganto-os]     <- the step's only output (stderr of supabase status)
897      [supabase test db]   NEXT_PUBLIC_SUPABASE_URL: http://127.0.0.1:54321     <- env header of the next step
898      [supabase test db]   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: <46 chars>

$ python -I scan_log.py run-51064988685.log
values printed by `supabase start`:
  Publishable len 46 first at line 867; occurrences in whole log: 7
       1 x Start local Supabase (key table)
       1 x each in the env header of: supabase test db, pnpm/action-setup, setup-node, Install web dependencies,
           Install Playwright Chromium, End-to-end tests (production build)
  Secret      len 41 first at line 868; occurrences in whole log: 1   (Start local Supabase key table only)
NEXT_PUBLIC_SUPABASE_URL: 1 distinct value; not null/empty; starts with http://127.0.0.1: (= "Project URL" in the start table)
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 1 distinct value, len 46; equal to supabase start "Publishable": True; null/empty: False
secret-shape scan of all 1,479 lines:
  sb_secret_       line 868 only (supabase start)
  sb_publishable_  line 867 (supabase start) + the 6 env headers above
  64-hex           Docker image digests ("Digest: sha256:…") and setup-node cache keys only
  40-hex           28 commit SHAs
  JWT, sbp_, gh*_ tokens, github_pat_, AKIA, PEM, the names SERVICE_ROLE_KEY / SECRET_KEY / JWT_SECRET: none
```

- **No secret or service key is exported.** Only the URL and the publishable key leave the step, and only through `$GITHUB_ENV`. The publishable key read from the CLI is the same 46-character value that `supabase start` prints.
- **The log gains no new value.** The secret key appears once, in `supabase start`'s own table. The URL and publishable key are repeated in later steps' env headers, which is how GitHub shows `$GITHUB_ENV`. Both are values `supabase start` already printed, and both are public CLI defaults.
- **The S3 keys from round 1 no longer appear,** because P0-T03 turned the S3 protocol off.
- **The e2e step now gets both values** (log line 1246, env header of "End-to-end tests").

## 5. `persist-credentials` and `cancel-in-progress`

```
ci.yml: actions/checkout@v5 at lines 34, 57, 86; persist-credentials: false at 36, 59, 88   (3 of 3)
log 51064988685:  37 [web] / 381 [local] / 1313 [guards]   "persist-credentials: false"
                  "Removing auth" x3 (git config --local --unset-all http.https://github.com/.extraheader at the end of each checkout)
```

`ci.yml` 15 reads `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`. The triggers are `pull_request`, `push` to `main` and `staging`, and `workflow_dispatch`, so the expression is true only for pull requests.

- **Pull requests (seen live).** Run 51065754382 (head `7ddc8ad`) was cancelled by GitHub when 51066046747 (head `1c3b0ca`) queued. Its annotation reads "Canceling since a higher priority waiting request for ci-refs/pull/1/merge exists". I did not cancel it.
- **Push to `main` and `staging` (checked by reading only).** `gh run list --branch main --limit 3` returns no runs, so the false branch has not run yet. See observation 2.

## 6. CI run 51064988685 on `4d1ce76`

```
$ gh run list --branch p0-setup --limit 3
in_progress  …  pull_request  51064988685  1m13s  2026-12-22T13:06:12Z
completed success … 51063425557 / 51060827309
$ gh run watch 51064988685 --exit-status --interval 15
… ✓ every step (listed below) …
watch exit=0

$ gh run view 51064988685 --json … 
{"conclusion":"success","event":"pull_request","headBranch":"p0-setup","headSha":"4d1ce769db2c6fbfe6747322a64841f11ba8d249","status":"completed","jobs":[
 {"name":"Web (lint, format, typecheck, unit tests, build)","conclusion":"success","startedAt":"13:06:20Z","completedAt":"13:07:09Z",
  "steps":["1 Set up job","2 Run actions/checkout@v5","3 Run pnpm/action-setup@v4","4 Run actions/setup-node@v5","5 Run pnpm install --frozen-lockfile",
           "6 Run pnpm lint","7 Run pnpm format:check","8 Run pnpm typecheck","9 Run pnpm test","10 Run pnpm build", "18-21 post/complete"]: all success},
 {"name":"Database tests and e2e against local Supabase","conclusion":"success","startedAt":"13:06:27Z","completedAt":"13:09:59Z",
  "steps":["1 Set up job","2 Run actions/checkout@v5","3 Run supabase/setup-cli@v1","4 Start local Supabase",
           "5 Pass the local URL and publishable key to the web app","6 supabase test db","7 Run pnpm/action-setup@v4","8 Run actions/setup-node@v5",
           "9 Install web dependencies","10 Install Playwright Chromium","11 End-to-end tests (production build)", "22-25 post/complete"]: all success,
           "12 Keep the Playwright report when e2e fails": skipped (nothing failed)},
 {"name":"Spec check and key guard","conclusion":"success","startedAt":"13:06:20Z","completedAt":"13:06:26Z",
  "steps":["1 Set up job","2 Run actions/checkout@v5","3 Run actions/setup-python@v6",
           "4 Regenerate from the spec; generated files must not change (G-03)","5 No service_role key in web/ (G-05)", "9-11 post/complete"]: all success}]}

$ gh run view 51064988685 --log > run-51064988685.log; cut -f1 | uniq -c
    342 Web (lint, format, typecheck, unit tests, build)
    935 Database tests and e2e against local Supabase
    202 Spec check and key guard
```

Log excerpts, at least one for each step that does work. Timestamps are stripped and key values redacted.

```
[all 3]  checkout              HEAD is now at 4e0ba24 Merge 4d1ce769db2c6fbfe6747322a64841f11ba8d249 into ac154425292f2bf906123a3d2d4bc05780bd4282
[web]    pnpm install          Packages: +601 (100% reused) / ✓ Lockfile passes supply-chain policies / Done in 4.5s using pnpm v12.30.1
[web]    pnpm lint             $ eslint
[web]    pnpm format:check     All matched files use Prettier code style!
[web]    pnpm typecheck        ✓ Types generated successfully
[web]    pnpm test             Test Files 1 passed (1) / Tests 1 passed (1)
[web]    pnpm build            ✓ Compiled successfully in 4.4s / ✓ Generating static pages using 1 worker (4/4) in 252ms
[guards] setup-python          Successfully set up CPython (3.12.16)
[guards] spec step             (5-line script in header) ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
[guards] key guard             (new pattern in header) no output, success
[local]  Start local Supabase  3x "error from registry: Rate exceeded" + "Retrying after 4s" (mailpit, realtime, storage-api)
                               Started supabase local development setup.   (13:06:34 -> 13:08:40, 2 min 06 s)
[local]  Pass the local URL …  Stopped services: [supabase_studio_kiganto-os]   (13:08:40 -> 13:08:42)
[local]  supabase test db      env: NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (redacted)
                               ##[notice]No migrations yet: supabase test db starts with P1-T01 (BUILD_PLAN rule 7).
[local]  Install web deps      Packages: +601 (100% reused) / Done in 5.2s using pnpm v12.30.1
[local]  Playwright Chromium   Chrome for Testing 161.0.8219.4 … downloaded / Chrome Headless Shell 161.0.8219.4 … downloaded
[local]  e2e                   [WebServer] $ next build / [WebServer] $ next start --hostname 127.0.0.1 --port 3000
                               Running 1 test using 1 worker / ✓ 1 [chromium] › e2e/smoke.spec.ts:3:1 › home page loads (381ms) / 1 passed (14.3s)
[web], [local] Complete job    ##[warning]Node.js 20 is deprecated … pnpm/action-setup@v4 (web); pnpm/action-setup@v4, supabase/setup-cli@v1 (local)
```

Every job and step ran and passed. As in round 1, `supabase test db` printed the skip notice that BUILD_PLAN rule 7 and the LOG.md DECISION allow while `supabase/migrations/` has no migrations.

Billed minutes for this run, using whole minutes per job: guards 6 s → 1, web 49 s → 1, local 3 min 32 s → 4, so **6** in total.

## 7. BUILD_PLAN rule 7, run by me (scratch clone of `4d1ce76`, Node v26.15.1, pnpm 12.30.1, Python 3.12.10)

```
$ pnpm -C web install --frozen-lockfile   Done in 1m 11.4s using pnpm v12.30.1   exit=0
$ pnpm -C web lint                        $ eslint                               exit=0
$ pnpm -C web typecheck                   ✓ Types generated successfully        exit=0
$ pnpm -C web test                        Test Files 1 passed (1) / Tests 1 passed (1)   exit=0
$ test -d supabase/migrations             no supabase/migrations -> supabase test db skipped (rule 7)
$ bash -e spec_step.sh  (exact CI block)  ok: 113 tables, … 2460 schema tests     exit=0
$ git status --porcelain                  (empty)
```

## Round-1 observations: where they stand

| # | Round-1 observation | Now |
|---|---|---|
| 1 | `supabase start` prints local default keys | open. The S3 keys are gone (P0-T03 turned S3 off); the local default publishable and secret keys are still in the start table |
| 2 | `persist-credentials` | fixed (section 5) |
| 3 | Actions pinned to major tags, not SHAs | deferred to P5 by the builder |
| 4 | Node 20 deprecation warning | open, same actions |
| 5 | ECR rate limit | open. 3 retries this run; `supabase start` took 2 min 06 s |
| 6 | e2e had no Supabase URL or key | fixed (section 4) |
| 7 | `cancel-in-progress` on `main` and `staging` | fixed; see observation 2 |
| 8 | e2e runs its own `next build` | open, acceptable |
| 9 | `verify.md` grep differs from CI | open (observation 4) |
| 10 | Guard passes silently if `web/` moves | open, minor |
| 11 | pnpm build scripts awaiting approval | open, P0-T04 scope |

## Acceptance criterion

| Criterion | Result | Evidence |
|---|---|---|
| CI green on a pull request | pass | Run 51064988685: `event: pull_request`, PR #1, head `4d1ce76`, all 3 jobs `success`, every step ran; the logs show each check's real output (section 6) |
| Row scope: lint, typecheck, unit, spec check, `supabase test db` (CLI in Actions), Playwright against local | pass | Sections 3, 6 and 7; round 1 section 4 for the `supabase test db` gate, which is unchanged |
| Round-1 defects 1-3 | fixed | Sections 1, 2 and 3 |

## Defects

None.

## Observations (non-blocking; recommended)

1. **The env step fails open.** If `jq` were missing, or a future CLI renamed `PUBLISHABLE_KEY` or `API_URL`, the step would still pass. It would export `null` or an empty value, and the failure would surface later as a confusing e2e error (section 4, simulation cases 2 and "no jq"). It works today: jq ships on `ubuntu-latest`, the CLI is pinned to 3.7.0, and the run log shows correct values. A cheap hardening is to assign first, so that `bash -e` stops on a missing key:

   ```
   url=$(jq -er .API_URL /tmp/status.json)
   key=$(jq -er .PUBLISHABLE_KEY /tmp/status.json)
   ```

   Then append both to `"$GITHUB_ENV"`.
2. **Runs on `main` can still be skipped.** The `ci.yml` comment says "runs on main and staging always finish". That is now true for a run already in progress. But GitHub keeps only one pending run per concurrency group, so if three pushes land in quick succession, the waiting run is replaced and the middle commit is never tested. If every commit on `main` must be tested, put the SHA in the group for pushes, for example `group: ci-${{ github.event_name == 'pull_request' && github.ref || github.sha }}`.
3. **The round-2 build section lists no commands.** It states its fixes but no command it ran or its output, and points to this report for evidence. BUILD_PLAN rule 5 and G-19 ask each report to list its own commands and real output. Every claim checked out (section 1), so this does not block.
4. **The guard and the local checks differ.**
   - `.claude/commands/verify.md` step 5 still uses `service_role|SUPABASE_SERVICE_ROLE`, and its step 1 lacks the untracked-file check. Local verification is therefore weaker than CI on both points. Align it with `ci.yml` and rule 7. That file is not in P0-T05's write path.
   - The guard does not match camelCase `serviceRoleKey`, lowercase `supabase_secret_key` or a generic `SECRET_KEY`. These are low risk.
5. **Wording nit in the build report.** It calls `SUPABASE_SECRET` and `SERVICE_KEY` "the new-style server key names". Only `SUPABASE_SECRET_KEY` is new-style; `SUPABASE_SERVICE_KEY` is an older community name. The comment in `ci.yml` (lines 72-73) labels them correctly.

PASS

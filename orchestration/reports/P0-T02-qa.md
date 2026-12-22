# P0-T02 QA report, round 1

Tester: qa-tester (independent). Date: 2026-12-22. Repository `C:\Users\ADMIN\Downloads\admin_panel`, branch `p0-setup`. Remote `kigantoglobal-tech/Kiganto_admin_panel`, PR #1 (`p0-setup` → `main`).

Task row (verbatim):

> P0-T02 | `git init`, `.gitignore` (`.env*` except `.env.example`), first commit of the design package, push to the private GitHub repository from P0-T06. Protect `main` and `staging` once the organisation is on GitHub Team; GitHub Free cannot protect branches in a private repository (docs/07 §12) | architect | Q-04, P0-T06 | `.gitignore`, `.github/` | Remote exists and the first commit is pushed; on Free, the missing branch protection is noted in LOG.md

Inputs read: the task row, BUILD_PLAN rule 7, CLAUDE.md, `.claude/commands/build-next.md`, LOG.md, docs/07 §12 (lines 168, 183, 203) and `orchestration/reports/P0-T02-build.md`.

**Note on timing.** I started on `b78e954`. During testing the orchestrator committed and pushed `e9a38af` ("Round 2 for P0-T03 and P0-T04, guard rails, review reports"). That commit changes `.gitignore` (4 new patterns) and adds `.gitattributes`. I re-ran every P0-T02 check at `e9a38af`; the results below hold for both commits.

## 1. Remote and first commit

```
$ git remote -v
origin	https://github.com/kigantoglobal-tech/Kiganto_admin_panel.git (fetch)
origin	https://github.com/kigantoglobal-tech/Kiganto_admin_panel.git (push)

$ git ls-remote origin            (taken at b78e954)
ac154425292f2bf906123a3d2d4bc05780bd4282	HEAD
ac154425292f2bf906123a3d2d4bc05780bd4282	refs/heads/main
b78e9549002b149d8d9187317d45c149831a7c6b	refs/heads/p0-setup
b78e9549002b149d8d9187317d45c149831a7c6b	refs/pull/1/head
5929e04832dbad8a17a787da5cca248f43a382f7	refs/pull/1/merge

$ git ls-remote origin            (re-run after the e9a38af push)
ac154425292f2bf906123a3d2d4bc05780bd4282	HEAD
ac154425292f2bf906123a3d2d4bc05780bd4282	refs/heads/main
e9a38afc1ddae0c9052a9086ecf6dc60cba8fb97	refs/heads/p0-setup
e9a38afc1ddae0c9052a9086ecf6dc60cba8fb97	refs/pull/1/head
ebf3f6424366c388c2ae81962c5d681e1ecea4ff	refs/pull/1/merge

$ git rev-parse main origin/main
ac154425292f2bf906123a3d2d4bc05780bd4282
ac154425292f2bf906123a3d2d4bc05780bd4282

$ git rev-list --max-parents=0 --all          (the only root commit)
ac154425292f2bf906123a3d2d4bc05780bd4282

$ git show --stat --format="%H %an <%ae>%n%s" ac15442 | head -2 ; ... | tail -1
ac154425292f2bf906123a3d2d4bc05780bd4282 kigantoglobal-tech <367275189+kigantoglobal-tech@users.noreply.github.com>
Design package: docs, spec, build plan and prototype (P0-T02)
 86 files changed, 49164 insertions(+)

$ git log --all --format="%h %an <%ae> | %cn <%ce>"     (at b78e954)
b78e954 kigantoglobal-tech <367275189+kigantoglobal-tech@users.noreply.github.com> | kigantoglobal-tech <367275189+kigantoglobal-tech@users.noreply.github.com>
aa0eb12 kigantoglobal-tech <367275189+kigantoglobal-tech@users.noreply.github.com> | kigantoglobal-tech <367275189+kigantoglobal-tech@users.noreply.github.com>
95e9f2d kigantoglobal-tech <367275189+kigantoglobal-tech@users.noreply.github.com> | kigantoglobal-tech <367275189+kigantoglobal-tech@users.noreply.github.com>
18ae081 kigantoglobal-tech <367275189+kigantoglobal-tech@users.noreply.github.com> | kigantoglobal-tech <367275189+kigantoglobal-tech@users.noreply.github.com>
ac15442 kigantoglobal-tech <367275189+kigantoglobal-tech@users.noreply.github.com> | kigantoglobal-tech <367275189+kigantoglobal-tech@users.noreply.github.com>
$ git config --local --get user.email
367275189+kigantoglobal-tech@users.noreply.github.com

$ git config --local --get core.autocrlf
false
```

Remote `main` = local `main` = `ac15442`, the root and first commit. Its message and 86 files match the build report. Every commit uses the GitHub no-reply address, so no personal email is in the history.

## 2. Repository is private; branch protection really is unavailable

```
$ gh repo view kigantoglobal-tech/Kiganto_admin_panel --json visibility,isPrivate,defaultBranchRef,owner
{"defaultBranchRef":{"name":"main"},"isPrivate":true,"owner":{"id":"U_kgDOFeQstQ","login":"kigantoglobal-tech"},"visibility":"PRIVATE"}

$ gh api repos/kigantoglobal-tech/Kiganto_admin_panel/branches/main/protection
{"message":"Upgrade to GitHub Pro or make this repository public to enable this feature.", ... "status":"403"}
exit=1

$ gh api repos/kigantoglobal-tech/Kiganto_admin_panel/rulesets
{"message":"Upgrade to GitHub Pro or make this repository public to enable this feature.", ... "status":"403"}
exit=1

$ gh api user --jq "{login, type, plan: .plan.name}"
{"login":"kigantoglobal-tech","plan":null,"type":"User"}

$ git ls-remote --heads origin staging
(empty: no staging branch yet)
```

The owner is a personal account (`type: User`) on GitHub Free. Branch protection and rulesets both return 403, which confirms the gap the row describes.

## 3. `.gitignore`

`git check-ignore -v` also prints paths that match a negation (`!`) rule, so I used the non-verbose form, which prints only ignored paths.

```
$ git check-ignore --no-index .env .env.local web/.env.local supabase/.env .claude/settings.local.json node_modules/ supabase/.temp/ .env.example web/.env.example supabase/.env.example
.env
.env.local
web/.env.local
supabase/.env
.claude/settings.local.json
node_modules/
supabase/.temp/
exit=0

$ git check-ignore --no-index .env.example web/.env.example supabase/.env.example
exit=1 (1 = none ignored)

$ git check-ignore -v --no-index <path>   (one call per path in a loop; output put into columns: path, then file:line:pattern that matched)
.env                          .gitignore:2:.env*
.env.local                    .gitignore:2:.env*
web/.env.local                web/.gitignore:34:.env*
supabase/.env                 .gitignore:2:.env*
.claude/settings.local.json   .gitignore:6:.claude/settings.local.json
node_modules/x/index.js       .gitignore:9:node_modules/
supabase/.temp/cli-latest     supabase/.gitignore:3:.temp
.env.production               .gitignore:2:.env*
supabase/functions/.env       .gitignore:2:.env*
.env.example                  .gitignore:3:!.env.example     (negation: kept)
web/.env.example              web/.gitignore:35:!.env.example (negation: kept)
supabase/.env.example         .gitignore:3:!.env.example     (negation: kept)

$ git check-ignore -v web/node_modules supabase/.temp      (real directories on disk)
web/.gitignore:4:/node_modules	web/node_modules
supabase/.gitignore:3:.temp	supabase/.temp
```

`web/.gitignore` and `supabase/.gitignore` (P0-T03, P0-T04) match some paths first. To prove P0-T02's root file works on its own, I copied only the root `.gitignore` into an empty scratch repository and created every test path:

```
$ (scratch repo with ONLY the root .gitignore) git status --porcelain --ignored -uall
?? .env.example
?? .gitignore
?? supabase/.env.example
?? web/.env.example
!! .claude/settings.local.json
!! .env
!! .env.local
!! node_modules/x/a.js
!! supabase/.env
!! supabase/.temp/cli-latest
!! supabase/functions/.env
!! web/.env.local
!! web/node_modules/b.js
```

The root file alone ignores every sensitive path at every depth and keeps every `.env.example`.

The 4 patterns added in `e9a38af` also work:

```
$ git check-ignore -v --no-index supabase/signing_keys.json supabase/snippets/a.sql certs/dev.pem web/certs/dev.key
.gitignore:26:supabase/signing_keys.json	supabase/signing_keys.json
.gitignore:25:supabase/snippets/	supabase/snippets/a.sql
.gitignore:29:*.pem	certs/dev.pem
.gitignore:30:*.key	web/certs/dev.key
```

Working tree at the end: `git status --porcelain --ignored` lists `.claude/settings.local.json`, `supabase/.temp/`, `supabase/.branches/` and `web/node_modules/` as `!!` (ignored); none of them is tracked.

## 4. No `.env` file or secret in any commit

```
$ git log --all --name-only --format= | sort -u | grep -iE "(^|/)\.env|settings\.local|\.pem$|\.key$|credentials|secret"
supabase/.env.example
web/.env.example
(re-run at e9a38af: the same two files)

$ (every revision of both example files: names and value lengths only)
=== aa0eb12:supabase/.env.example ===
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=<value chars: 0>
SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=<value chars: 0>
=== 95e9f2d:web/.env.example ===
NEXT_PUBLIC_SUPABASE_URL=<value chars: 0>
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<value chars: 0>
(e9a38af: web/.env.example still has the same two names with empty values; only comment line 3 changed)

$ git grep -nE "sbp_|sb_secret_|sk_live|-----BEGIN|AIza|ya29\." $(git rev-list --all) | cut -c1-220
<5 commits>:.claude/agents/security-reviewer.md:16:- **Keys:** no `service_role` key or other secret in `web/`, ... (`git grep -nE "service_role|sk_live ...
b78e954:.github/workflows/ci.yml:66:          if git grep -nE 'SERVICE_ROLE|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web; then
e9a38af: the same two, plus orchestration/reports/P0-T03-security.md:170,185 and P0-T04-qa.md:308,313,316,413 (each one quotes a grep pattern)

$ git grep -nE "eyJ[A-Za-z0-9_-]{10,}\.eyJ|ghp_[A-Za-z0-9]{20}|github_pat_|gho_[A-Za-z0-9]{20}|sb_publishable_[A-Za-z0-9]|AKIA[0-9A-Z]{16}|xox[bpas]-|GOCSPX-|apps\.googleusercontent\.com|service_role\"?\s*[:=]\s*\"?ey" $(git rev-list --all)
exit=1   (b78e954 and earlier: nothing)
(e9a38af: 2 hits, P0-T03-qa.md:59 and P0-T03-security.md:187; both are grep patterns written as prose)

$ git show HEAD:.mcp.json
{ "mcpServers": { "supabase": { "type": "http", "url": "https://mcp.supabase.com/mcp?project_ref=hysfptkffgzjmxjjbsmf&read_only=true&features=..." } } }
```

My judgement: every hit is prose, either an agent instruction, a report quoting a grep, or the CI guard's own pattern. No key, token, private key or JWT value is in any commit. `.mcp.json` holds only the project reference, which is part of the public project URL and not a secret.

## 5. LOG.md records the missing branch protection

```
$ grep -nE "branch protection|protect|GitHub Free|GitHub Pro|GitHub Team" LOG.md
22: ... | P0 | - | DECISION | ... GitHub Free cannot protect branches in a private repository: P0-T02 logs the gap; GitHub Team at P5-T06. ...
23: ... | P0 | - | NOTE | ... the GitHub Free branch protection gap ... moved to docs/07 §12 ...
25: 2026-12-22 | P0 | P0-T06 | NOTE | GitHub done (docs/10 step 6): private repository kigantoglobal-tech/Kiganto_admin_panel ... Owner is a personal account, not an organisation ... Branch protection needs GitHub Pro on this account, or the repository moved into an organisation on GitHub Team, before go-live (docs/07 §12); until then changes go only through pull requests with CI green. ...
```

docs/07 line 203 says the same: "**GitHub Free** cannot protect branches in a private repository. Until GitHub Team (P5-T06), changes go only through pull requests with CI green." The log entry also correctly notes that a personal account needs GitHub Pro, not Team, which matches the API's 403 message.

## 6. Write paths (G-01)

```
$ git show ac15442 --name-only --format= | grep -E "^\.(gitignore|github)"
.gitignore
$ git show --name-status --format= b78e954
A	.github/workflows/ci.yml          (P0-T05)
M	BUILD_PLAN.md                     (status tick [ ] -> [~] for P0-T05 only)
A	orchestration/reports/P0-T02-build.md
```

P0-T02 wrote `.gitignore`, the design package in the first commit, as the row requires, and its own report. It wrote nothing under `.github/`, and none was required.

## 7. BUILD_PLAN rule 7 (run by me, in a scratch clone of `b78e954` with `core.autocrlf=false`)

```
$ pnpm -C web lint
$ eslint
exit=0
$ pnpm -C web typecheck
$ next typegen && tsc --noEmit
✓ Types generated successfully
exit=0
$ pnpm -C web test
 Test Files  1 passed (1)
      Tests  1 passed (1)
exit=0
$ Test-Path supabase/migrations
False          -> supabase test db skipped while there are no migrations (rule 7, LOG.md DECISION)
$ python spec/spec.py; git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
exit=0
$ git status --porcelain
(empty)
```

CI run 51060827309 on PR #1 (head `b78e954`) is green with the same checks; see `P0-T05-qa.md`.

## Acceptance criteria

| Criterion | Result | Evidence |
|---|---|---|
| Remote exists | pass | `origin` = `https://github.com/kigantoglobal-tech/Kiganto_admin_panel.git`; `gh repo view`: `"visibility":"PRIVATE"` |
| First commit is pushed | pass | `git ls-remote origin`: `refs/heads/main` = `ac15442…` = local `main` = the only root commit |
| `.gitignore` (`.env*` except `.env.example`) | pass | Section 3: all 7 required paths ignored, root file alone suffices, all `.env.example` files kept |
| No secret in any commit | pass | Section 4: only the two `.env.example` files, with empty values; every pattern hit is prose |
| On Free, missing branch protection noted in LOG.md | pass | LOG.md lines 22 and 25; GitHub API 403 confirms the plan limit |

## Defects

None.

## Observations (no change needed for this task)

1. The build report's "Commands run" section has only git commands, not the rule 7 checks that the build-next template lists. When the first commit was made, `web/` did not exist. I ran rule 7 myself at `b78e954` (section 7): green.
2. 43 tracked files are stored with CRLF (`git ls-files --eol`): 41 `templates/import/*.csv` and 2 `docs/sources/*.txt`. This is intentional. `spec.py` writes CSVs with the Python csv default, and `.gitattributes` (added in `e9a38af`) marks both as `-text`. The spec regeneration check passes.
3. There is no `staging` branch yet. The row does not require one now. When it is created, it cannot be protected on Free either.
4. LOG.md has no `P0-T02 | rounds: n` line yet. Per build-next step 6, the orchestrator appends it on PASS.

PASS

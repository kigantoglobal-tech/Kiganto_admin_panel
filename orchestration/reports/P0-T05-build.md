# P0-T05 build report, round 1

Builder: architect role (run by the orchestrating Claude Code session). Date: 2026-12-22. (Written in round 2: QA round 1 found the round-1 report missing.)

## Changed files

- `.github/workflows/ci.yml` (new, commit b78e954)

## What was done (short)

One workflow, three jobs, on pull requests and on pushes to `main` and `staging`:

- **web:** checkout, pnpm (version from `web/package.json` `packageManager`), Node 26 with the pnpm cache, `pnpm install --frozen-lockfile`, `lint`, `format:check`, `typecheck`, `test`, `build`.
- **guards:** Python 3.12, `python spec/spec.py`, then `git diff --exit-code` on the generated paths (G-03); a `git grep` on `web/` for a service key (G-05).
- **local:** Supabase CLI 3.7.0 (`supabase/setup-cli@v1`), `supabase start -x studio,imgproxy`, `supabase test db` once `supabase/migrations/*.sql` exists (BUILD_PLAN rule 7; before that a notice), then pnpm, Playwright Chromium with system deps, `pnpm e2e` (production build because `CI` is set), and the Playwright report kept for 7 days when e2e fails.
- Permissions `contents: read`; no repository secrets used.

## Commands run and real output

```
$ git grep -nE 'SERVICE_ROLE|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web
(nothing) -> guard passes on web/
$ printf 'const k = process.env.SUPABASE_SERVICE_ROLE_KEY\n' | grep -cE 'SERVICE_ROLE|sb_secret_'
1
$ python spec/spec.py && git diff --exit-code ... -> no diff

PR #1, run 51060827309 (b78e954): conclusion success
  Spec check and key guard: success (7 s)
  Web (lint, format, typecheck, unit tests, build): success (54 s)   Test Files 1 passed (1), Tests 1 passed (1)
  Database tests and e2e against local Supabase: success (157 s)
    Started supabase local development setup.
    ##[notice]No migrations yet: supabase test db starts with P1-T01 (BUILD_PLAN rule 7).
    1 passed (13.4s)
Run 51063425557 (e9a38af): success, same three jobs.
```

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| ci.yml runs lint, typecheck, unit tests | web job steps; run logs |
| spec regeneration check | guards job |
| `supabase test db` with the Supabase CLI in Actions | local job; skipped with a notice until the first migration (rule 7) |
| Playwright against local | local job, e2e step, 1 passed |
| CI green on a pull request | PR #1 runs 51060827309 and 51063425557 |

## TODO(Q-xx) defaults used

None.

## Anything outside the write paths that is needed

None.

---

# P0-T05 build report, round 2

QA round 1: FAIL (3 defects). Fixes in `.github/workflows/ci.yml` and BUILD_PLAN rule 7:

1. Build report: this file.
2. Key guard: the pattern also matches `SUPABASE_SECRET` and `SERVICE_KEY` (the new-style server key names). Still silent on the current `web/`.
3. Spec check: also fails when generated files under the checked paths are untracked (`git status --porcelain --untracked-files=all`); BUILD_PLAN rule 7 now says so.

Also, from the QA notes:
- the local job exports `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from `supabase status` (local defaults built into the CLI; the secret key is never exported), so P1 pages that call Supabase work in e2e;
- every checkout uses `persist-credentials: false`;
- `cancel-in-progress` applies to pull requests only, so runs on `main` and `staging` always finish.

Not changed: actions stay on major-version tags (pinning to commit SHAs is a P5 hardening item); the registry rate limit seen during `supabase start` recovered on the CLI's own retry.

Evidence: the CI run on this commit (see the QA round 2 report).

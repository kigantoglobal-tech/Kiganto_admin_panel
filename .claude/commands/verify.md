---
description: Run the full Kiganto OS verification (spec drift, lint, types, unit, pgTAP, e2e) and report real results
---

Run every check from BUILD_PLAN rule 7 from the repository root and report the real output. Do not fix anything here.

1. `python spec/spec.py` then `git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema`, and `git status --porcelain --untracked-files=all -- <same paths>` must print nothing
2. `supabase db reset` then `supabase test db`
3. `pnpm -C web lint`, `pnpm -C web format:check`, `pnpm -C web typecheck`, `pnpm -C web test`, `pnpm -C web build`
4. `pnpm -C web e2e` (needs `supabase start` and `pnpm -C web dev`)
5. The CI key guard: `git grep -nE 'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web` must return nothing (untracked files are not searched: commit or add them first)

Report a table: check | pass or fail | the key lines of output. For each failure, give the likely owner agent and the task id it belongs to. If a step cannot run (a missing tool such as Docker or Node), say which, and say that the step was not run.

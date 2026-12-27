# P1-T18 QA report: imports page (frontend half, `/admin/imports`)

QA: qa-tester. Worktree `admin_panel-p1-t18fe`, branch `p1-t18fe`.

- **Heads.** I started at `3d2425c`, which includes p1-t18 at `3e00812`. During my run the coordinator committed `05a2aa1`, which only adds 35 lines to `orchestration/reports/P1-T18-frontend-security.md` (`git diff --stat 3d2425c HEAD`). So the code I tested is that of `3d2425c`.
- **What I changed.** I committed nothing and edited no application code. My only additions are this report and the e2e screenshots in `orchestration/reports/P1-T18/`.
- **Scope.** BUILD_PLAN P1-T18 (the `/admin/imports` half), docs/04 §3 (the imports row), docs/09 §`/admin/*`, CLAUDE.md G-05, G-08, G-10 and G-14. I tested against the backend round 2 contract (`P1-T18-build.md`, "## Round 2").

## Verdict summary

The page itself works:
- `f-imports` passed 3 of 3 against the round 2 function on a fresh reset.
- The unit tests pass: 220 tests, 179 of them under `/admin/imports`.
- 10 of 12 one-change mutants were killed.

But **CI is red on PR #7**. The repository's own G-05 key guard trips on a literal in one of the page's tests (D-1), so the branch cannot merge as it is. There is also one low-severity text defect: three texts still say HR and Finance load only their round 1 sheets (D-2).

## Defects

### D-1 (High, gate): the CI key guard fails on `import-api.test.ts`

- **Where:** `web/src/app/(app)/admin/imports/_lib/import-api.test.ts` line 234, in the test "no file of /admin/imports names the service role or reads a secret":
  ```ts
  /service_role|SERVICE_ROLE|SECRET|sb_secret_/,
  ```
- **What it trips:** the "Spec check and key guard" job in `.github/workflows/ci.yml`. It runs
  `git grep -nE 'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|…' -- web` and fails on any match.
- **Steps:**
  1. `gh run view 51327246084 --log-failed` (PR #7, head `3d2425c`).
  2. Locally: `git grep -nE 'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web`.
- **Expected:** no match, so the job passes. On p1-t18 the same grep exits 1, with no match.
- **Actual:**
  ```
  web/src/app/(app)/admin/imports/_lib/import-api.test.ts:234:        /service_role|SERVICE_ROLE|SECRET|sb_secret_/,
  ##[error]A service_role key or its variable is in web/ (CLAUDE.md G-05)
  ```
  The CI run concluded `failure`. The other three jobs passed: web (lint, format, typecheck, unit tests, build), database tests with e2e, and edge functions.
- **Since:** round 1. The same literal is at line 200 of `ef8df0c`.
- **Not a leak.** It is the pattern of a test that checks no secret is named. But BUILD_PLAN rule 7 and the definition of done need the gates green.
- **Fix suggestion:** build the pattern without the literal tokens, for example `new RegExp(["service", "role"].join("_") + "|" + ["SERVICE", "ROLE"].join("_") + "|SECRET|" + ["sb", "secret", ""].join("_"))`. Do not weaken the CI guard.

### D-2 (Low, wording): three texts give the round 1 uploader lists

docs/04 §3 now reads: HR "import people, people costs"; Finance "import billing, people costs". The round 2 `may_upload` gives both of them `people_costs`, and the picker shows it (e2e). But these texts still give the round 1 lists:

| File | Text |
|---|---|
| `page.tsx` line 41 (no-access panel) | "Imports are for HR (people), Finance (invoices and payments) and the Portal Admin." |
| `_components/ImportsWorkspace.tsx` (read-only InfoBox for the Founder and the BH) | "HR loads people and their private details, Finance loads invoices and payments, and the Portal Admin loads every sheet." |
| `_lib/messages.ts` line 54 (`sheet_not_allowed` detail) | "HR loads people and private details, Finance loads invoices and payments, and the Portal Admin loads every sheet." |

- **Expected:** people costs named for HR and Finance.
- **Effect:** none on access. The texts are informational, and RLS decides every row.
- The comment in `page.tsx` lines 20 to 23 is stale in the same way.

## Gates and CI

| Gate | Result |
|---|---|
| CI, PR #7, run 51327246084 (`3d2425c`) | **failure**: "Spec check and key guard" (D-1). Success: "Web (lint, format, typecheck, unit tests, build)", "Database tests and e2e against local Supabase" and "Edge functions (deno check and test)" |
| Unit tests, run by me in this worktree | `pnpm exec vitest run "src/app/(app)/admin/imports" src/lib/nav`: `Test Files 9 passed (9)`, `Tests 220 passed (220)` |
| Lint, typecheck, format, build | Not run by me locally; CI's web job ran them all and passed |
| The full e2e suite | Not run locally (the 2026-12-23 process change). CI's database and e2e job passed |

## e2e: `f-imports` against the round 2 function (lock period 12:27:20Z to 12:32:29Z)

**How I ran it.** My own scripts in `scratchpad/t18qa2/` (`fe-period.sh`, `fe-edge.sh`), modelled on the builder's period script:
1. `supabase db reset` from this worktree (exit 0), then the auth health check (200).
2. **The side container.** `t18qafe-edge` served **this worktree's** `supabase/functions/import` (the round 2 function) on 127.0.0.1:54399, with `verifyJWT: true`. It used the stack's `edge-runtime:v1.82.0` image, main service and env, on `supabase_network_kiganto-os`. The env file was deleted at once.
3. **The run.** `CI=1 pnpm e2e e2e/f-imports.spec.ts` (a production build, then `next start`), with `KIGANTO_IMPORT_FUNCTION_URL=http://127.0.0.1:54399/import`. Only the lengths of the env values were printed.
4. Afterwards, the cleanup check. Then the container was removed and the lock released.

```
reset exit=0
auth health: 200
t18qafe-edge up: rc=0
function ready: GET templates without a token -> 401 after 2 tries
  ✓  1 [chromium] › e2e\f-imports.spec.ts:283:3 › imports › HR: a people.csv with 1 bad row shows the row and column and writes nothing; the fixed file applies; history and cancel (19.2s)
  ✓  2 [chromium] › e2e\f-imports.spec.ts:506:3 › imports › Finance can pick finance sheets, never people, and loads people_costs (3.6s)
  ✓  3 [chromium] › e2e\f-imports.spec.ts:551:3 › imports › an employee gets the no-access panel (2.9s)
  3 passed (1.6m)
e2e exit=0
people e2e18.* (not the finance fixture): 0
finance fixture kept (acted, audit actor): 1
imports by Kavya or the finance fixture: 0
people_private / people_costs of e2e18.*: 0 / 0
linked people: 0
e2e18 identities: 0
auth users e2e18 or kavya: 0
t18qafe-edge removed
```

The function's log from that run (codes and counts only):
```
validate people: failed (2 rows, 1 with problems)
validate people: ready (2 rows, 0 with problems)
apply people: applied (2 rows, 0 with problems)
validate people_private: ready (2 rows, 0 with problems)
apply people_private: applied (2 rows, 0 with problems)
validate people_costs: ready (1 rows, 0 with problems)
apply people_costs: applied (1 rows, 0 with problems)
validate people: ready (1 rows, 0 with problems)
validate people_costs: ready (1 rows, 0 with problems)
apply people_costs: applied (1 rows, 0 with problems)
```

- The Finance fixture is left in the local DB, unlinked, because `audit_log` names it as an actor (the builder's documented choice, local only). The next agent's reset clears it.
- **Screenshots** from my run are in `orchestration/reports/P1-T18/` (1 to 7). I looked at:
  - `1-hr-bad-row`: the problems table, with row 3, `joined_on` and "must be a date as YYYY-MM-DD", and no Apply;
  - `6-hr-file-changed`: the 409 alert "people_cancel.csv: This file is not the one you checked / Check it again before applying. Nothing was written.", with the import still Ready, Apply and Cancel shown;
  - `4-hr-mobile`: 375 px history cards.
- Cosmetic, not a defect: `people_costs_hr.csv` wraps mid-word in the history's file column at 1280 px.

## Checks against the brief

| Check | How | Result |
|---|---|---|
| The sheet picker follows `may_upload` per role | e2e: HR has exactly people, people_private and people_costs; Finance exactly people_costs, invoices and payments. Mutant F08 (picker ignores `may_upload`) is killed by `page.test.tsx`. Backend live: `may_upload` per role matches the sheet rule (P1-T18-qa.md R12d) | holds |
| Bad-row errors show the row and column | e2e: row 3, column joined_on, problem text; 0 people written; no Apply | holds |
| Apply, cancel and history | e2e: apply of 2 rows ("2 rows written", 2 people with manager Isha and created_by Kavya); people_private and people_costs applied with exact paise (8500000, 9000050); cancel from the history (status cancelled, no more actions); history chips, counts, "by you", Show problems | holds |
| `file_changed` | e2e: after a reload, Apply in the history asks for the file again, a changed copy gets the 409 alert, nothing is written, and the import stays Ready | holds |
| `import_busy`, `apply_not_finished` | Code: both are in `KEEPS_FILE`, so the checked text is kept, and Apply from the history sends it again with no file picker. Unit: `ImportsWorkspace.test.tsx` (the alert, then a re-apply that succeeds) and `outcome.test.ts`. Mutants F01 and F02 (the kept file dropped) are killed. Mutant F07 (route answers `import_busy` with 502) survives (test gap T-2) | holds |
| `outcome_unknown` with `import: null` | Code: the alert reads "We could not confirm whether the rows were written… Reload this page", never "nothing was written". With a null import, no problems table. Mutant F03 (it says "Nothing was written") is killed | holds |
| `rate_limited` | The route passes `Retry-After` on (mutant F05 killed), and the text gives the wait ("Try again in 10 minutes"). Backend live: 429 with `Retry-After` | holds |
| 413 `file_too_large` | Route: the streamed 4 MiB cap and the 2,000,000-character cap, unit-tested. Browser: both checks before the upload. Mutant F04 (browser byte-size check removed) survives (test gap T-1); the character check and the server cap still stop such a file | holds |
| Rupee notes | Formats: "35000.50 is ₹35,000.50". With `monthly_cost_inr` (people_costs): "85000 is ₹85,000. No commas or ₹ sign.", through `formatRupees` (e2e checks the Finance text). No stored cost is shown | holds (G-08) |
| No-access, empty and error states | e2e: Employee gets the no-access panel. e2e: Finance with no history gets "No imports yet". Unit (`page.test.tsx`, `ImportsWorkspace.test.tsx`): templates or history unavailable gives `ErrorState`, and the Founder/BH read-only view has no upload controls (mutants F09 and F10 killed). Counts are "Not counted yet" when null, never 0 (G-10); applied is "Not applied" | holds; texts per D-2 |
| Keyboard and accessible names (G-14) | Code review: every control is a native element (select, file input, buttons, links, `details/summary`), so all are in the tab order. Each has a label or an accessible name: "Sheet", "CSV file", "Check file", "Apply people.csv", "Cancel people.csv", "Show problems of …", tables "Imports, newest first" and "Problems in …". Results go to a polite live region (`role="alert"` or `"status"`), and focus moves to the result heading (`tabIndex=-1`). The hidden re-apply file input is `aria-hidden` and `tabIndex=-1`, and only the named Apply button opens it. The e2e runs axe at 1280 px and 375 px, light and dark (passed). Icons are lucide, `aria-hidden`. Text is sentence case, with no emoji | holds. I did not run a keyboard-only e2e of my own |
| G-05 | No service key in `web/`; the function is called with the user's token and the publishable key (unit and source tests). But see D-1: the guard's literal fails CI | D-1 |

## Mutation testing (page unit tests)

- **Where:** a scratch copy of `web/`, with junctions to this worktree's `node_modules`, `spec`, `docs`, `supabase` and `templates`. Each mutant: the imports folder copied fresh, one text replaced, then `vitest run "src/app/(app)/admin/imports"`. The worktree was never edited.
- **Baseline:** `Test Files 8 passed (8)`, `Tests 179 passed (179)`.
- **Clean-up:** the junctions were removed with `rmdir` before the copy was deleted. This worktree's `node_modules` is intact (29 entries before and after).

| Mutant | Result |
|---|---|
| F01 `import_busy` drops the kept file | killed (`409 import_busy: nothing written, and the same checked file applies again`) |
| F02 `apply_not_finished` drops the kept file | killed |
| F03 `outcome_unknown` says "Nothing was written" | killed (2 tests) |
| F04 no byte-size check in the browser | **survived** (T-1) |
| F05 `Retry-After` not passed on | killed |
| F06 401 read from the body | killed |
| F07 the route answers `import_busy` with 502 | **survived** (T-2) |
| F08 the picker ignores `may_upload` | killed (2 tests) |
| F09 the Founder may upload | killed (2 tests) |
| F10 Apply on someone else's ready import | killed |
| F11 never "Stalled" | killed (2 tests) |
| F12 the route answers `file_changed` with 400 | killed |

### Test gaps (not defects)

- **T-1:** no unit test sends a file over 4 MiB (`MAX_BODY_BYTES`) but under 2,000,000 characters to the browser check. The route's streamed cap would still answer 413.
- **T-2:** `routes.test.ts` does not pin the HTTP status of `import_busy` (or `apply_not_finished`). The client reads the outcome body, so the page behaves the same, but the route's status map can drift.

## Commands (main ones; output above)

```
gh run list --branch p1-t18fe; gh run view 51327246084 --json jobs; gh run view 51327246084 --log-failed
git grep -nE 'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|...' -- web
pnpm exec vitest run "src/app/(app)/admin/imports" src/lib/nav            # in web/
python -I scratchpad/t18qa2/femut.py                                     # mutants, scratch copy
bash scratchpad/t18qa2/waitrun2.sh fe-wrap.sh fe                          # reset, t18qafe-edge, f-imports, cleanup check
```

FAIL

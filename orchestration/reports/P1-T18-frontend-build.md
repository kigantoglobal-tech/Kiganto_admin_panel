# P1-T18 build report: imports (frontend half, `/admin/imports`)

Task: BUILD_PLAN P1-T18, frontend half (`web/src/app/(app)/admin/imports/**`, `web/e2e/f-imports.spec.ts`), against the backend contract in `orchestration/reports/P1-T18-build.md` and the notes in `P1-T18-security.md`.

Worktree `admin_panel-p1-t18fe`, branch `p1-t18fe`, from `p1-t18` at e3fab50. No commits.

## Files

All new. Nothing outside the task's write paths was changed (`nav.ts` already had the Imports link for the right roles; a unit test pins that).

| Path | What |
|---|---|
| `web/src/app/(app)/admin/imports/page.tsx` | Server page: `requireMe()` first, the access decision, then templates and history in parallel |
| `.../imports/loading.tsx` | Loading skeleton |
| `.../imports/actions.ts` | Server Functions: `cancelImport` (PostgREST as the user, per the contract) and `loadProblems` (one import's `errors`) |
| `.../imports/validate/route.ts`, `.../imports/apply/route.ts` | POST route handlers (thin: call `_lib/routes.ts`) |
| `.../imports/_lib/routes.ts` | Same-origin check, `requireMe()`, body limits, zod, pass-through to the function, HTTP status per outcome |
| `.../imports/_lib/import-api.ts` | Server-only calls to the edge function with the user's access token and the publishable key |
| `.../imports/_lib/outcome.ts` | Pure: the function's HTTP status and body into an outcome (every contract code) |
| `.../imports/_lib/contract.ts` | zod schemas and types of the contract; limits; `isStalled`, `canCancel` |
| `.../imports/_lib/messages.ts` | Plain-words text for every error code |
| `.../imports/_lib/csv.ts` | Template CSV, problems CSV with formula escaping (security I-3) |
| `.../imports/_lib/access.ts` | Role to `upload` / `read` / `none` (docs/04 §3) |
| `.../imports/_lib/history.ts` | History loader (RLS), `requireMe()` first |
| `.../imports/_components/ImportsWorkspace.tsx` | Client: sheet, template download, file, check, result, apply, cancel |
| `.../imports/_components/ImportHistory.tsx` | Client: history table (desktop) and cards (phone), actions, problems on demand |
| `.../imports/_components/ProblemsTable.tsx` | Row, column, problem; table or cards; download as CSV |
| `.../imports/_components/client-api.ts` | Browser to own route handlers, `redirect: "manual"` |
| `*.test.ts(x)` beside them (8 files) | Unit tests, 165 |
| `web/e2e/f-imports.spec.ts` | e2e against the real function |
| `orchestration/reports/P1-T18-frontend/*.png` | Screenshots from the e2e |

## Design and decisions

### Who sees what

- **No access** (`NoAccess` panel, nothing read, no templates call): every role but the five in docs/04 §3's imports row.
- **Read** (Founder, Business Head): the history only (RLS shows them every import), and a note on who loads files. The templates are not requested, and there are no Apply or Cancel buttons.
- **Upload** (HR, Finance, Portal Admin): the sheet list is exactly the templates that `GET /import/templates` marks `may_upload` for the caller, in load order. So in this worktree's function (`p1-t18` e3fab50) Finance gets `invoices` and `payments`, HR gets `people` and `people_private`, and the Portal Admin gets all 41. Round 2 adds `people_costs` for both HR and Finance; it shows up with no web change, because the picker follows `may_upload`, not the role. This is a convenience only. RLS decides, and a refused upload shows the 403 `sheet_not_allowed` message.
- The `nav.ts` link already matched these roles. A unit test checks that the sidebar link and `importsAccess` agree for all 14 roles.

### Calls: server side only (G-05, no CORS)

- **Browser to app:** the browser only calls this app's own `POST /admin/imports/validate` and `/admin/imports/apply`, with `redirect: "manual"`. A proxy redirect to `/login` is reported as "session ended".
- **App to function:** `_lib/import-api.ts` sends `Authorization: Bearer <session.access_token>` from `createClient().auth.getSession()`, after `requireMe()`, plus `apikey: <publishable key>`. No service key exists in `web/`. A source test fails if any file under `/admin/imports` names `service_role`, `SERVICE_ROLE`, `SECRET` or `sb_secret_`, or if a client component imports the server module or `functions/v1`.
- **Route handlers, not Server Actions, for validate and apply:**
  - a CSV may be up to 2,000,000 characters, and Server Actions take 1 MB by default;
  - `next.config.ts` (`serverActions.bodySizeLimit`) is not this task's file;
  - the proxy buffers up to 10 MB, which is enough for the function's 4 MiB.
- **What each route handler does, in order:**
  1. `checkSameOrigin` (the sign-out route's check). Cross-site requests get 403 `forbidden_origin`.
  2. `requireMe()`. Its redirect becomes a 401 `signed_out` JSON answer, and `MeUnavailableError` becomes 503 `try_again`.
  3. Checks the declared length, then the real byte length against 4 MiB, and the CSV against 2,000,000 characters (413).
  4. Parses the body with zod. A `sheet` that is not a template-like name gets `unknown_sheet`; an `import_id` that is not a uuid gets `bad_request`.
  5. Passes the request on.
- **Timeouts and `maxDuration`:** the fetch to the function times out after 90 s (the function itself waits up to 75 s). `maxDuration = 120` is set on both routes.
- **Cancel and listing** use PostgREST directly as the user, as the contract says:
  - `update({status:"cancelled"}).eq("id").select("id")`. A 42501 error, or no row back, reads "can no longer be cancelled".
  - The list selects the contract's columns plus `updated_at` (for "stalled") and the uploader's name through `people!imports_created_by_fkey`, newest first, limit 50. The list does not select `errors`. The problems of one import are loaded when the person opens them (`loadProblems`), so 50 × 500 problems never ship with the page.
- **Every server entry point calls `requireMe()` first.** That is the page, both Server Functions, the history loader and the route module. `routes.test.ts` scans these files, as `require-me.test.ts` does for pages. Route files are not in that shared scan, and `require-me.test.ts` is not in my write paths.
- **New server-only env var `KIGANTO_IMPORT_FUNCTION_URL`:**
  - it is optional and for local e2e only. The default is `${NEXT_PUBLIC_SUPABASE_URL}/functions/v1/import`, which `supabase start` serves in CI;
  - any value that is not plain `http://127.0.0.1` or `http://localhost` (no user info, query or odd characters) throws, so it can never send a user's token elsewhere;
  - it exists because the shared stack's edge runtime serves `admin_panel-p1`'s functions, which have no `import` (see the e2e section).
  - Worth adding to `web/.env.example`, which is not my path.

### Every error code in the contract

`outcome.ts` (pure) reads the function's answer, and the page shows one plain-words title and next step per code (`messages.ts`). Unit-tested for each code:

| Code | What the page does |
|---|---|
| 400 `bad_request`, `unknown_sheet` | Says so; nothing recorded |
| 401 `unauthorized` (any body: the gateway answers first), `signed_out` | "Your session has ended. Sign in again" |
| 403 `sheet_not_allowed`, `not_uploader` | Says who may do it |
| 404 `import_not_found` | "Upload the file again" |
| 409 `import_not_ready` | Names the status ("It is now cancelled") |
| 409 `file_changed` (round 2: sha256 differs from the checked file) | "This file is not the one you checked. Check it again before applying. Nothing was written." |
| 413 `file_too_large` | Limits stated. A file over 4 MiB or 2,000,000 characters is refused in the browser before upload |
| 429 `rate_limited` | "Try again in 10 minutes" from `retry_after_seconds`. The route passes `Retry-After` on |
| 502 `outcome_unknown` | "We could not confirm whether the rows were written", never "nothing was written", plus the recorded whole-file note. The history shows the import as **Stalled** after 5 minutes without change |
| 503 `try_again` | "Try again in a moment" |
| 500 `internal`, unknown body, unreachable, timeout | Plain text. For an apply it says to look at the history first, since the outcome may be unknown |

- **The function's own `message` is not shown for HTTP errors.** The gateway's 401 has another body, and fixed texts let the page say what to do next. Row problems (`errors[].message`) are always shown exactly as the function wrote them, rendered as text.

### The flow

- **Check:**
  - the browser reads the file with `file.text()` and posts `{sheet, file_name, csv}`;
  - the answer is shown in a live region and focus moves to its heading;
  - `failed` shows "nothing was written", the counts, and the problems table (row, column, problem; whole file or whole row where null);
  - `ready` shows "every row passed the check", with "N rows will be written when you apply", **Apply N rows** and **Cancel import**.
- **Apply:**
  - the checked text is kept in memory, by import id, and sent again;
  - after a reload, Apply on a ready import in the history opens a file picker for the same file, as the contract asks. The function re-checks every row either way;
  - `applied` shows the count and `applied_at` in IST.
- **History:**
  - shows file and sheet, the status chip (`enums.ts` import_status), "Stalled" for validating more than 5 minutes after `updated_at`, the counts ("Not counted yet" when null, never 0, G-10), uploaded at (IST) and by whom, and applied at ("Not applied");
  - Apply appears for the uploader's ready imports, Cancel for the uploader's validating, ready and failed imports, and Show problems for failed or stalled ones;
  - a table on wide screens, cards on a phone.
- **CSV downloads** are `data:` links:
  - the template is the header row from `GET /templates` `columns`;
  - problems are a CSV of row, column and problem. Every cell starting with `=`, `+`, `-`, `@`, tab or CR gets a leading apostrophe, then RFC 4180 quoting (security I-3; unit-tested with `=HYPERLINK(1)` and an echoed `=cmd` header).
- **Money** appears in the format notes ("35000.50 is ₹35,000.50", through `formatRupees`). When the chosen template has `monthly_cost_inr` (people_costs), a note under the columns says it is the full monthly cost of one person in rupees: "85000 is ₹85,000", also through `formatRupees` (paise in, rupees out). The page never shows a stored cost. Dates and times go through `formatDateTime` (IST). Counts use Indian grouping.
- **States:** loading (`loading.tsx` skeleton), empty ("No imports yet"), error (templates or history could not be loaded: `ErrorState` with Try again), and no-access.

### Not done here (outside this task or not built yet)

- **ThreadBadge on import rows:** `ThreadBadge` and `BadgeProvider` do not exist yet (P1-T10). Imports are bookkeeping, not business records.
- **Deep links `?thread=` and `?alert=`:** no remark window exists yet.
- **Round 2 of the backend** (people_private pii columns, `people_costs` for HR and Finance, 409 `file_changed`, no direct `imports` inserts, apply marked applied in the same transaction): the page already codes to the endpoints only. `file_changed` is handled and tested, and the e2e option checks allow `people_costs`. I have not run against the round 2 function; the final contract diff may need a recheck. Cancel and listing are the two direct PostgREST uses the contract names. If round 2 changes cancel, `actions.ts` `cancelImport` is the one place to change.

### e2e: how the function runs locally

- The shared stack's edge runtime serves `admin_panel-p1`'s functions, which have no `import`. So for each lock period a side container (`p1t18fe-edge`, the stack's own edge-runtime image) served **this worktree's** `supabase/functions` on `127.0.0.1:54399`, on the stack's network, the same way the backend builder did. `KIGANTO_IMPORT_FUNCTION_URL=http://127.0.0.1:54399/import` was set for the e2e web server only. The container was removed at the end of the period (`p1t18fe-edge removed`).
- In CI, `supabase start` serves the repo's functions at the default URL, so the variable is not needed there.
- e2e data:
  - HR is the seeded Kavya;
  - two fixtures, `e2e18.finance@kigantoglobal.test` and `e2e18.employee@kigantoglobal.test`, are inserted as postgres and linked by an `auth.identities` row, after sign-in (the f1 and shell pattern);
  - cleanup on the local DB as postgres removes Kavya's imports, the imported `e2e18.*` people, the fixtures and the links (the existing f1 and shell precedent, local only);
  - a check after the run shows nothing was left (below).
- The tests are in `web/e2e/f-imports.spec.ts`:
  1. **HR**:
     - the picker offers people and people_private (and people_costs once round 2 lands), never a finance sheet, and the template downloads as `people.csv`;
     - `people_bad.csv` (row 3 `joined_on` = `01-12-2026`) shows "nothing was written" and the cell row 3 / joined_on / "must be a date as YYYY-MM-DD", with no Apply button. The DB count of the two codes is 0;
     - `people_fixed.csv` shows "every row passed the check", and the DB count is still 0. **Apply 2 rows** shows "2 rows written", and the DB has the 2 people, with manager Isha and created_by Kavya;
     - the `imports` rows read `people_bad.csv:failed:1:false,people_fixed.csv:applied:2:true`;
     - the history shows Applied, the counts, "by you" and Show problems;
     - a third file is checked and then cancelled from the history. Its status is cancelled and nothing more is written;
     - axe passes at 1280 px and 375 px, light and dark.
  2. **Finance**: the picker has invoices and payments, and nothing beyond invoices, payments and people_costs. There is no people or people_private option, and the history reads "No imports yet".
  3. **Employee**: the no-access panel.

## Round 2 changes handled (coordinator messages)

- `file_changed` (409) was added to `ERROR_CODES` and to the route status map (409). Its text is "This file is not the one you checked" / "Check it again before applying. Nothing was written." It is tested in `outcome.test.ts`, `routes.test.ts`, `messages.test.ts` and `ImportsWorkspace.test.tsx`.
- `people_costs` for HR and Finance needs no code: the picker follows `may_upload`. The e2e option checks allow it. For a template with `monthly_cost_inr` the page shows "85000 is ₹85,000" through `formatRupees` (unit-tested).
- Not checked against the round 2 function itself: this worktree has the round 1 function. Once round 2 lands, rerun `f-imports` against it (the HR and Finance option checks already accept people_costs).

## Gates (real output, final code)

Run from `web/` after the last edit.

```
$ pnpm lint
$ eslint
lint exit=0
$ pnpm typecheck
Generating route types...
✓ Types generated successfully
typecheck exit=0
$ pnpm format:check
Checking formatting...
All matched files use Prettier code style!
format exit=0
```

```
$ pnpm test
 Test Files  42 passed (42)
      Tests  690 passed (690)
   Duration  119.16s
test exit=0
```

Of these, 165 tests in 8 files are under `/admin/imports`.

```
$ env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY -u KIGANTO_TEST_SIGN_IN NEXT_TELEMETRY_DISABLED=1 pnpm build
✓ Compiled successfully in 26.0s
Route (app)
┌ ◐ /
├ ○ /_not-found
├ ◐ /admin/imports
├ ƒ /admin/imports/apply
├ ƒ /admin/imports/validate
├ ƒ /auth/callback
├ ƒ /auth/signout
├ ◐ /login
├ ○ /login/test
└ ◐ /no-access
ƒ Proxy (Middleware)
build exit=0
```

`.next` was deleted before and after the build.

### e2e (lock period 10:23:55Z to 10:29:43Z, reset from this worktree)

Following the coordinator's process change of 2026-12-23, only this task's spec was run locally. The full e2e suite runs in CI at merge, so the earlier baseline (44 passed + 1 skipped) was **not** rerun locally.

```
== reset 10:23:55Z
reset exit=0
auth health: 200
== edge 10:27:01Z
p1t18fe-edge up: rc=0
function ready: GET templates without a token -> 401 after 2 tries
== e2e 10:27:12Z
$ playwright test e2e/f-imports.spec.ts
Running 3 tests using 1 worker
  ✓  1 [chromium] › e2e\f-imports.spec.ts:236:3 › imports › HR: a people.csv with 1 bad row shows the row and column and writes nothing; the fixed file applies; history and cancel (32.9s)
  ✓  2 [chromium] › e2e\f-imports.spec.ts:416:3 › imports › Finance can pick finance sheets, never people (13.4s)
  ✓  3 [chromium] › e2e\f-imports.spec.ts:447:3 › imports › an employee gets the no-access panel (6.9s)
  3 passed (2.3m)
e2e exit=0
== cleanup check 10:29:37Z
people e2e18.*: 0
imports by Kavya: 0
linked people: 0
e2e18 identities: 0
auth users e2e18 or kavya: 0
p1t18fe-edge removed
== done 10:29:43Z
```

- The `[WebServer] [ELIFECYCLE] Command failed with exit code 1` line in the log is Playwright stopping `next start` at the end. It is not a test failure.
- The function's log lines from that run (codes and counts only):
  - `validate people: failed (2 rows, 1 with problems)`
  - `validate people: ready (2 rows, 0 with problems)`
  - `apply people: applied (2 rows, 0 with problems)`
  - `validate people: ready (1 rows, 0 with problems)`
- The reset line shown is the CLI's last line ("We recommend updating…"). The exit code is 0.

**Earlier attempts:**
- At 06:37Z, `supabase db reset` failed with HealthCheckTimeoutError: the DB container was restarting. I stopped that period, killed its scripts, removed my edge container and released the lock.
- One retry script then ran after the lock had passed to another agent. The lock helper refused every guarded step (exit 97: reset, edge, e2e, cleanup), so it ran nothing against the DB.
- After that I waited about 3.5 hours for the lock.

### Screenshots

These come from the passing run and are in `orchestration/reports/P1-T18-frontend/`:
- `1-hr-bad-row.png`: the problems table;
- `2-hr-ready.png`;
- `3-hr-history.png`;
- `4-hr-mobile.png`: 375 px, with history cards;
- `5-finance.png`.

## Scope notes

- **No dependency added.** I used zod, lucide and the existing components, and did not hand-edit `components/ui`.
- **Nothing outside my write paths was changed.** Two suggestions for other owners:
  - add `KIGANTO_IMPORT_FUNCTION_URL` (optional, local e2e only) to `web/.env.example`;
  - add route handlers to the shared `require-me.test.ts` scan.
- **No secrets:**
  - the function is called with the user's token and the publishable key only;
  - the env values were passed to the e2e run in memory, and only their lengths were printed;
  - the temporary status file was deleted.

## `git status --short --untracked-files=all`

```
?? orchestration/reports/P1-T18-frontend-build.md
?? orchestration/reports/P1-T18-frontend/1-hr-bad-row.png
?? orchestration/reports/P1-T18-frontend/2-hr-ready.png
?? orchestration/reports/P1-T18-frontend/3-hr-history.png
?? orchestration/reports/P1-T18-frontend/4-hr-mobile.png
?? orchestration/reports/P1-T18-frontend/5-finance.png
?? web/e2e/f-imports.spec.ts
?? web/src/app/(app)/admin/imports/_components/ImportHistory.tsx
?? web/src/app/(app)/admin/imports/_components/ImportsWorkspace.test.tsx
?? web/src/app/(app)/admin/imports/_components/ImportsWorkspace.tsx
?? web/src/app/(app)/admin/imports/_components/ProblemsTable.tsx
?? web/src/app/(app)/admin/imports/_components/client-api.ts
?? web/src/app/(app)/admin/imports/_lib/access.ts
?? web/src/app/(app)/admin/imports/_lib/contract.ts
?? web/src/app/(app)/admin/imports/_lib/csv.test.ts
?? web/src/app/(app)/admin/imports/_lib/csv.ts
?? web/src/app/(app)/admin/imports/_lib/history.ts
?? web/src/app/(app)/admin/imports/_lib/import-api.test.ts
?? web/src/app/(app)/admin/imports/_lib/import-api.ts
?? web/src/app/(app)/admin/imports/_lib/messages.test.ts
?? web/src/app/(app)/admin/imports/_lib/messages.ts
?? web/src/app/(app)/admin/imports/_lib/outcome.test.ts
?? web/src/app/(app)/admin/imports/_lib/outcome.ts
?? web/src/app/(app)/admin/imports/_lib/routes.test.ts
?? web/src/app/(app)/admin/imports/_lib/routes.ts
?? web/src/app/(app)/admin/imports/actions.test.ts
?? web/src/app/(app)/admin/imports/actions.ts
?? web/src/app/(app)/admin/imports/apply/route.ts
?? web/src/app/(app)/admin/imports/loading.tsx
?? web/src/app/(app)/admin/imports/page.test.tsx
?? web/src/app/(app)/admin/imports/page.tsx
?? web/src/app/(app)/admin/imports/validate/route.ts
```

Result: PASS for the frontend half. The real function on the round 1 backend was checked end to end. Round 2 is handled in code and unit tests, and it should get one e2e rerun when it lands.


## Round 2

Inputs:
- `orchestration/reports/P1-T18-frontend-security.md` (PASS: L-1 to L-3, I-1 to I-4);
- the coordinator's round 2 brief;
- the backend round 2 contract changes, from the "## Round 2" section of `P1-T18-build.md` on `p1-t18`.

My round 1 work was committed by the coordinator as ef8df0c. No commits were made by me.

### Merge of p1-t18

I ran `git merge --no-commit --no-ff p1-t18`, with MERGE_HEAD 3e00812, which is round 2 d9f2a67 plus the README regeneration plus p1-foundation.

- It merged without conflicts.
- **The merge is staged and not committed, as the brief asks.**
- My round 2 web changes are on top of it, unstaged.
- The only web file the merge brings in is `web/src/types/database.ts` (`imports.file_sha256`).

### Security findings

**L-1:** `importFunctionUrl` ignores `KIGANTO_IMPORT_FUNCTION_URL` when `VERCEL_ENV === "production"`.
- It does not throw, the same way `testSignInEnabled` ignores the test sign-in setting. The function used is then always the project's own.
- Preview and local keep the loopback-only override.
- Unit test: in production the URL is the default even with a valid or a hostile override; on preview the override is still used.

**L-2:** `routes.ts` `readCapped` reads `request.body` with a stream reader.
- As soon as more than `MAX_BODY_BYTES` have arrived, it cancels the stream and answers 413 `file_too_large`, whether or not a Content-Length was sent.
- It then decodes with a strict UTF-8 decoder; a body that is not UTF-8 gets 400.
- The check of the declared Content-Length stays.
- Unit tests:
  - an endless stream with no Content-Length gets 413 after at most 5 chunks of 1 MiB, the stream is cancelled, and the function is not called;
  - a chunked body under the cap is read whole;
  - a body that is not UTF-8 gets 400.

**L-3:** `csvCell` now quotes every cell, empty cells included, after the formula apostrophe. This applies to both the template and the problems CSV.
- Tests include `a;=cmd|'/C calc'!A0`, which stays one quoted cell, in `csvCell` and in `problemsCsv`, and `"a;=1","b"` from `csvLine`.
- The function's parser reads quoted headers: `supabase/functions/import/csv.ts` accepts `"..."` values.

**I-1:** the server fetch to the function now has `redirect: "error"`. A unit test checks the `RequestInit`, and a second test checks the source.

**I-2:** this was **not done**. The `server-only` package is not a dependency: there is nothing in `package.json` and no `node_modules/server-only` or `.pnpm` entry. Following G-18 I did not add it. The folder's source test already fails if a client component imports the server modules, and they pull in `next/headers`.

**I-3:** I left `require-me.test.ts` alone, as asked.

### Backend round 2 contract changes (from its report)

| # | Change | Page |
|---|---|---|
| 1 | 409 `file_changed` | It was already handled: "This file is not the one you checked" / "Check it again before applying. Nothing was written." The kept text is dropped, so Apply asks for the file again. |
| 2 | 409 `import_busy` (new) | New code mapped to 409: "Another import of yours is running" / "Try again in a moment, when it has finished. Nothing was written. The import is still ready to apply." The kept text stays, so Apply from the history sends the same checked file without a file picker. |
| 3 | 502 `apply_not_finished` (new), with `import` that may be null | New code mapped to 502: "The apply did not finish" / "It was rolled back, so nothing was written. The import is still ready: apply it again." The kept text stays. |
| 4 | `outcome_unknown` now always comes with `import: null` | A null import is read as no import. The text is now "The answer was lost and the import could not be read back. Reload this page: the history shows whether it is applied or still ready." It never says "nothing was written". |
| 5 | A lost apply answer can now come back as a normal 200 | No change: a 200 `{ import }` is shown by its status. |
| 6 | A damaged file at apply gives 409 `file_changed` | Covered by #1. |
| 7 | 409 `import_not_ready`, now also for an applied import | No change: it names the status ("It is now applied."). |
| 8 | `validating` no longer means "claimed for an apply" | No change: "Stalled" still marks a check that never reported after 5 minutes. |
| 9 | `may_upload` gives people_costs to HR and Finance | No code change: the picker follows `may_upload`. The e2e now pins the exact lists: HR has people, people_private and people_costs; Finance has people_costs, invoices and payments. |
| 10 | Validate refused as `busy` is recorded failed with a whole-file problem | No change: it is shown as a failed check with its problem. |
| 11 | Direct inserts into `imports` are refused | No change: the page never inserts. Its report says cancel (PATCH status `cancelled`) and listing are unchanged, and the e2e confirms that cancel still works as a plain update as the user. |
| 12 | `imports.file_sha256` | Not read. It is not in the function's `import` object. |

New and changed unit tests for these:
- `outcome.test.ts`: `import_busy`, `apply_not_finished` with and without an import, and `outcome_unknown` with `import: null`.
- `ImportsWorkspace.test.tsx`: for both `import_busy` and `apply_not_finished`, the alert appears, then Apply from the history sends the same kept text and the import is applied. The `outcome_unknown` test now uses a null import.
- `messages.test.ts`: covers every code, including the new ones.

### e2e against the round 2 function

`f-imports` was extended:
- **HR:**
  - the picker has exactly people, people_private and people_costs;
  - HR then imports `people_private.csv` for the two new people. The DB stores the personal email, date of birth and `documents_complete`;
  - HR imports `people_costs.csv` for e2e18.one: 85000 rupees is stored as `8500000` paise, with `created_by` = Kavya;
  - **file_changed:** HR checks `people_cancel.csv` and gets ready, reloads, clicks Apply in the history, and picks a changed copy in the file chooser. The 409 alert reads "This file is not the one you checked … Nothing was written.", and the people count is unchanged. The same import is then cancelled as a plain update (status cancelled).
- **Finance:**
  - the picker has exactly people_costs, invoices and payments;
  - the `monthly_cost_inr` note shows "85000 is ₹85,000";
  - Finance imports `people_costs.csv` for the employee fixture: 90000.50 rupees is stored as `9000050` paise, with `created_by` = Finance, and the history shows it as Applied.
- All amounts, contacts and dates are fictional, and the emails are `@kigantoglobal.test`. The cost figures are made-up round numbers for fictional test people. Nothing real was entered.

**Cleanup:**
- The e2e now also deletes `people_costs` and `people_private` rows of `e2e18.*` people, and the Finance fixture's imports. This is on the local DB as postgres, like the f1 and shell specs.
- The **Finance fixture is kept, unlinked**, once it has acted. It is named as actor in the append-only `audit_log`, so deleting it would violate the foreign key. Deleting it there is also not wanted (G-17). In CI, `supabase start` gives a fresh DB.

Lock period 11:57:21Z to 12:00:14Z, with a reset from this worktree (the merge plus my changes). Only this spec was run, per the process change.

```
== reset 11:57:21Z
reset exit=0
auth health: 200
== edge 11:59:00Z
p1t18fe-edge up: rc=0
function ready: GET templates without a token -> 401 after 2 tries
== e2e 11:59:06Z
$ playwright test e2e/f-imports.spec.ts
Running 3 tests using 1 worker
[WebServer] [imports] apply: file_changed
  ✓  1 [chromium] › e2e\f-imports.spec.ts:283:3 › imports › HR: a people.csv with 1 bad row shows the row and column and writes nothing; the fixed file applies; history and cancel (13.2s)
  ✓  2 [chromium] › e2e\f-imports.spec.ts:506:3 › imports › Finance can pick finance sheets, never people, and loads people_costs (7.9s)
  ✓  3 [chromium] › e2e\f-imports.spec.ts:551:3 › imports › an employee gets the no-access panel (3.2s)
  3 passed (1.1m)
e2e exit=0
== cleanup check 12:00:12Z
people e2e18.* (not the finance fixture): 0
finance fixture kept (acted, audit actor): 1
imports by Kavya or the finance fixture: 0
people_private / people_costs of e2e18.*: 0 / 0
linked people: 0
e2e18 identities: 0
auth users e2e18 or kavya: 0
p1t18fe-edge removed
== done 12:00:14Z
```

The edge function's own log from that run (codes and counts only):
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

The function does not log the `file_changed` refusal itself; the web server's code-only line `[imports] apply: file_changed` shows it.

**Screenshots** are in `orchestration/reports/P1-T18-frontend/`:
- 1 to 5 were taken again;
- `6-hr-file-changed.png` (the 409 alert, with the import still Ready in the history) is new;
- `7-finance-costs.png` is new.

### Gates (final code, after the merge)

```
$ pnpm lint
$ eslint
lint exit=0
$ pnpm typecheck
Generating route types...
✓ Types generated successfully
typecheck exit=0
$ pnpm format:check
Checking formatting...
All matched files use Prettier code style!
format exit=0
$ pnpm test
 Test Files  42 passed (42)
      Tests  704 passed (704)
test exit=0
$ env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY -u KIGANTO_TEST_SIGN_IN NEXT_TELEMETRY_DISABLED=1 pnpm build
build exit=0
✓ Compiled successfully in 20.9s
├ ◐ /admin/imports
├ ƒ /admin/imports/apply
├ ƒ /admin/imports/validate
```

Of these, 179 tests in 8 files are under `/admin/imports`; in round 1 there were 165. `.next` was deleted before and after the build.

### git status --short (round 2)

- Staged, from the merge (38 entries): BUILD_PLAN.md, LOG.md, docs/04-06, the P1-T04m, P1-T04p and P1-T18 reports, scripts/perf.sh, spec/*, supabase/functions/import/*, supabase/migrations, supabase/tests, templates/import/README.md and web/src/types/database.ts.
  - These are p1-t18's changes, not mine. My own write paths were not touched by the merge.
- Unstaged and untracked, mine:

```
 M orchestration/reports/P1-T18-frontend-build.md
 M orchestration/reports/P1-T18-frontend/1-hr-bad-row.png
 M orchestration/reports/P1-T18-frontend/2-hr-ready.png
 M orchestration/reports/P1-T18-frontend/3-hr-history.png
 M orchestration/reports/P1-T18-frontend/4-hr-mobile.png
 M orchestration/reports/P1-T18-frontend/5-finance.png
 M web/e2e/f-imports.spec.ts
 M web/src/app/(app)/admin/imports/_components/ImportsWorkspace.test.tsx
 M web/src/app/(app)/admin/imports/_components/ImportsWorkspace.tsx
 M web/src/app/(app)/admin/imports/_lib/contract.ts
 M web/src/app/(app)/admin/imports/_lib/csv.test.ts
 M web/src/app/(app)/admin/imports/_lib/csv.ts
 M web/src/app/(app)/admin/imports/_lib/import-api.test.ts
 M web/src/app/(app)/admin/imports/_lib/import-api.ts
 M web/src/app/(app)/admin/imports/_lib/messages.ts
 M web/src/app/(app)/admin/imports/_lib/outcome.test.ts
 M web/src/app/(app)/admin/imports/_lib/outcome.ts
 M web/src/app/(app)/admin/imports/_lib/routes.test.ts
 M web/src/app/(app)/admin/imports/_lib/routes.ts
?? orchestration/reports/P1-T18-frontend/6-hr-file-changed.png
?? orchestration/reports/P1-T18-frontend/7-finance-costs.png
```

**Round 2 result: PASS.** L-1, L-2, L-3 and I-1 are fixed. I-2 was skipped because `server-only` is not a dependency. The 12 round 2 contract changes are handled. f-imports passed 3 of 3 against the round 2 function, with people_private, people_costs from HR and Finance, file_changed and cancel.

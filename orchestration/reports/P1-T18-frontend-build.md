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


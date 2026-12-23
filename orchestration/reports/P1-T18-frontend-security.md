# P1-T18 security review: imports frontend (`/admin/imports`)

Reviewer: security-reviewer. Worktree `admin_panel-p1-t18fe`, branch `p1-t18fe`, head `ef8df0c`. Diff reviewed: `git diff e3fab50...HEAD` (33 files: `web/src/app/(app)/admin/imports/**`, `web/e2e/f-imports.spec.ts`, `web/.env.example`, the build report and screenshots). No commits made. The shared database was not used: this was a static review plus two local checks (below).

## How it was checked

- I read every non-test source file under `web/src/app/(app)/admin/imports`. I also read the helpers they rely on: `lib/supabase/same-origin.ts`, `lib/auth/require-me.ts` (it uses `getClaims` and then the `me` RPC), `proxy.ts` and `next.config.ts`. I checked the parts of the backend that the page echoes: `private.import_cell`, the messages in `import_rows`, and `supabase/functions/import/templates.ts`.
- Secret grep over the whole `web/` tree at HEAD:
  - `git grep -nIiE "service_role|SERVICE_ROLE_KEY|sb_secret_|SUPABASE_SECRET|sk_live|EAAG|ya29\.|AIza|-----BEGIN" HEAD -- web/`, excluding tests, matched one line only: a `pnpm-lock.yaml` integrity hash that happens to contain the letters "EAAG". That is a false positive.
  - In the diff, the only key-like strings are the test placeholder `sb_publishable_test` and the source test's own refusal regex.
- Unit tests for the folder:
  - `pnpm exec vitest run "src/app/(app)/admin/imports"` gave `Tests 165 passed (165)`.
- Formula-escaping probe: I ran a copy of `_lib/csv.ts` under `node --experimental-strip-types`, with real output:

  ```
  "=1+1" -> "'=1+1"            "+1" -> "'+1"        "-1" -> "'-1"
  "@SUM(A1)" -> "'@SUM(A1)"    "\t=1" -> "'\t=1"    "\r=1" -> "\"'\r=1\""
  " =1" -> " =1"               "a;=1" -> "a;=1"     "＝1" -> "＝1"
  "=HYPERLINK(\"x\",\"y\")" -> "\"'=HYPERLINK(\"\"x\"\",\"\"y\"\")\""
  problemsFileName("../../etc/=evil\".csv") -> .._.._etc_evil_-problems.csv
  ```

- Dependencies: `web/package.json` and `pnpm-lock.yaml` are unchanged in the diff. Nothing was added, so I did not run `pnpm audit` for this task.

## What holds

### Route handlers (`validate/route.ts`, `apply/route.ts` → `_lib/routes.ts`)

- **Order of checks:** `checkSameOrigin`, then `requireMe()`, then the body is read. So no unauthenticated or cross-site request makes the server buffer a body or call the function.
  - The origin check comes before `requireMe()`. It is cheap and needs no database call, so this order is acceptable.
  - A `NEXT_REDIRECT` becomes 401 `signed_out`, and `MeUnavailableError` becomes 503. Any other error is rethrown, and Next's production 500 page carries no details.
- **CSRF:**
  - `Sec-Fetch-Site: cross-site` or `same-site` is refused.
  - An `Origin` that is present must equal the app's origin exactly.
  - With no `Origin` (or `"null"`), only `Sec-Fetch-Site: same-origin` passes.
  - This is the same check as the sign-out route. A cross-site form post with `text/plain` cannot pass: browsers that lack Sec-Fetch-Site still send `Origin` on a POST.
- **Size:**
  - a declared `Content-Length` over 4 MiB is refused before the read;
  - after the read, the real UTF-8 byte length is checked against 4 MiB;
  - the CSV is checked against 2,000,000 characters;
  - zod limits `file_name` to 1 to 255 characters, `sheet` to `^[a-z][a-z0-9_]*$` with at most 63 characters, and `import_id` to a uuid.
  - The browser refuses the file before upload too (`file.size`, then the character count).
  - For buffering, see L-2.
- **Error text:** every answer is a fixed `ImportOutcome` code. The function's `message` is never passed on for HTTP errors, and nothing from Postgres reaches the page.
  - The logs hold codes only: `[imports] validate: <code>`, `history: <sqlstate>`, `cancel: <sqlstate>`. No token, cell or message is logged (G-06).
- **Caching:**
  - every route answer sends `Cache-Control: no-store`;
  - the fetch to the function and the browser's fetch both use `cache: "no-store"`;
  - there is no `"use cache"` or `unstable_cache` in the folder. The page is dynamic: it reads cookies through `requireMe`.
  - The history list does not select `errors`. Problems are loaded one import at a time through the `loadProblems` Server Function, which runs `requireMe()` first and reads under RLS.
- **Browser storage:** none. The checked CSV text is kept only in a `useRef` `Map` in memory, keyed by import id. There is no `localStorage`, `sessionStorage` or IndexedDB, and no `Blob` or object URL left behind.
- **Redirects:** `client-api.ts` posts with `redirect: "manual"`. A redirect from the proxy to `/login` is reported as `signed_out`, so the POST is never re-sent to `/login`.

### Token forwarding (G-05)

- `_lib/import-api.ts` sends `Authorization: Bearer <session.access_token>` and `apikey: <publishable key>`, and nothing else.
  - The token comes from `getSession()` (cookies). That is acceptable here: `requireMe()` has already verified the claims and the person, and the function checks the JWT again (`verify_jwt`, then `current_person_id()`).
- There is no service role key or secret anywhere in `web/`. A source test fails the build of the suite if any file in the folder names `service_role`, `SERVICE_ROLE`, `SECRET` or `sb_secret_`, or if a client component imports the server module or `functions/v1`.
- The browser never calls the edge function. The function sends no CORS headers.
- The e2e reads `E2E_TEST_PASSWORD`, `E2E_DATABASE_URL` and the publishable key from the environment, the same way the existing e2e specs do. No value is written into the repository.

### `KIGANTO_IMPORT_FUNCTION_URL` (SSRF)

`isLocalHttpUrl` accepts only `http://` with hostname `127.0.0.1` or `localhost`. It rejects user info, `?`, `#`, `@`, `,`, `%`, `\` and whitespace. Before `new URL` runs, it also rejects tricks like `localhost.evil.test`, `localhost@evil` and `[::1]`.

The value is server-only (not `NEXT_PUBLIC_`), and only the deployment operator can set it. A user cannot steer it, because the route segment (`templates`, `validate` or `apply`) is fixed in code. So there is no user-driven SSRF. The production hardening point is L-1.

### XSS

- Row problems (`errors[].message`), column names, file names, sheet names and uploader names are all rendered as React text. There is no `dangerouslySetInnerHTML` and no `innerHTML`.
- The only `href`s are `data:text/csv` links built from `encodeURIComponent` output, plus a static `/`.
- The `download` names are `template.sheet`, which matches the regex, and `problemsFileName`, which keeps only `[A-Za-z0-9._-]` (probe above).

### CSV export (backend I-3)

- `csvCell` puts `'` in front of a cell that starts with `=`, `+`, `-`, `@`, tab or CR, then applies RFC 4180 quoting. This is checked by the probe and the unit tests, on both the problems CSV and the template CSV.
- One gap remains for semicolon-separated spreadsheet locales: L-3.

### Role gating

- `importsAccess`: HR, Finance and the Portal Admin may upload; the Founder and the Business Head may read; everyone else gets the no-access panel, and nothing is fetched for them.
- The sheet picker is exactly the templates that `GET /import/templates` marks `may_upload` for the caller. Every write still goes through the function and RLS, and a refused sheet gets 403 `sheet_not_allowed`. The backend stays the authority (G-04).
- Apply and Cancel are shown only on the caller's own imports (`created_by === me.person.id`). Cancel then goes to PostgREST as the user, where the `imports_bookkeeping` trigger and RLS decide.
- **New decision:**
  - **Upload of `people_costs` (HR and Finance):** this needs no web change, because the picker follows `may_upload`.
  - **HR may read `people_costs`:** the page never reads `people_costs`. It never shows a stored cost; the only rupee amounts it shows are format examples ("85000 is ₹85,000").
  - **Problem messages for money columns:** the backend says `must be rupees, e.g. 35000 ...`, which does not echo the value. So a `people_costs` import's problems, which the Founder, the Business Head and the Portal Admin can read, carry no amounts.
- **409 `file_changed`:** mapped to 409 and shown as "This file is not the one you checked ... Nothing was written". The kept text is dropped on any failed apply other than `rate_limited`, so the person must check the file again. The function compares sha256 values (round 2); the page only reports the result.

## Findings

No High and no Medium findings.

### L-1 Low: the function URL override is not refused in production

- **What:** `importFunctionUrl()` accepts `KIGANTO_IMPORT_FUNCTION_URL` (plain http on loopback) in any deployment.
- **Impact:** if someone set it on Vercel by mistake, every user's access token would be sent over plain http to whatever listens on the instance's loopback port. On Vercel nothing listens there, so the call fails as `unreachable`. On a self-hosted runtime, another local process could receive the tokens.
- **Who can trigger it:** only someone who can change the deployment's environment. A user cannot.
- **Precedent:** `KIGANTO_TEST_SIGN_IN` is refused when `VERCEL_ENV === "production"` (`login/test/gate.ts`).
- **Fix:** in `importFunctionUrl`, ignore or throw on the override when `env.VERCEL_ENV === "production"` (or whenever `VERCEL_ENV` is set). Add a unit test.

### L-2 Low: the body is buffered before the real size check when no Content-Length is sent

- **What:** `readJson` checks the declared `Content-Length` and then calls `request.text()`. A chunked body with no length header is read in full before the 4 MiB check. After the read, `TextEncoder().encode(text)` makes another full copy.
- **Bound:** this needs a signed-in, same-origin caller. The body is also capped upstream: the Next 16 proxy buffers at most 10 MB (the proxy body limit), and a Vercel function request is at most 4.5 MB.
- **Fix:** read `request.body` with a reader, stop as soon as more than `MAX_BODY_BYTES` have arrived (answer 413), then decode. Or refuse requests that carry no `Content-Length`.

### L-3 Low: the formula escape can be bypassed in spreadsheet locales that split on semicolons

- **What:** `csvCell` quotes a cell only when it holds a comma, a quote or a line end. A header the uploader wrote, such as `a;=cmd|'/C calc'!A0`, has no comma or quote. So it is written unquoted, and the probe shows `"a;=1" -> a;=1`.
- **Impact:** a spreadsheet set to `;` as the list separator (many EU locales) splits that cell. The second part then starts with `=` and is read as a formula.
- **Who is exposed:** the problems CSV of an HR or Finance upload can be downloaded by the Founder, the Business Head and the Portal Admin. Indian locales use the comma, so the practical risk is small.
- **Fix:** in `csvCell`, always wrap every cell in double quotes, or at least quote any cell that contains `;`. Add the probe values to `csv.test.ts`.

### I-1 Info: the fetch to the function follows redirects

- **What:** `import-api.ts` calls `fetch` without `redirect`, so the default `"follow"` applies.
- **Impact:** Node's undici drops `Authorization` on a cross-origin redirect, so the token is not passed on. The `apikey` header (publishable) would be sent, and the page would read a foreign answer as `bad_response`.
- **Fix:** pass `redirect: "error"` (or `"manual"`) to the fetch.

### I-2 Info: no `server-only` marker on the server modules

- **What:** `_lib/import-api.ts`, `_lib/history.ts` and `_lib/routes.ts` do not `import "server-only"`.
- **Today:** a client import already fails (they pull in `next/headers` through `createClient`), and the folder's source test also checks it.
- **Fix:** add `import "server-only"` to the three modules, as a cheap compile-time guard. This applies only if the package is already present; otherwise skip it (G-18).

### I-3 Info: route handlers are not in the shared `requireMe` scan

- **What:** `routes.test.ts` pins `requireMe()` first for this folder, but `lib/auth/require-me.test.ts` does not scan `route.ts` files. The builder noted this too.
- **Fix:** the owner of `require-me.test.ts` extends the scan to `app/**/route.ts`, allowing handlers that delegate to a module which is itself scanned.

### I-4 Info (scope and report accuracy): `web/.env.example` is changed in this diff

- **What:** the diff adds a commented `KIGANTO_IMPORT_FUNCTION_URL=` entry to `web/.env.example`. It holds no value, so it is safe.
- **Mismatch:** the build report says this file "is not my path" and lists it as a suggestion. Its `git status` list also omits the file.
- **Fix:** the coordinator confirms who made the change and records it. Otherwise move it to the task that owns `.env.example` (G-01, G-19).

## Checklist

| Item | Result |
|---|---|
| Origin / CSRF check on both POST routes | Holds |
| `requireMe()` before body, function call, DB | Holds (origin check first, no DB) |
| Body limits | Hold. Pre-check buffering: L-2 |
| Errors do not leak internals | Hold (fixed codes; logs hold codes only) |
| User's token only, no service key in `web/` (G-05) | Holds (grep clean) |
| `KIGANTO_IMPORT_FUNCTION_URL` SSRF | No user-driven SSRF. Production gate: L-1 |
| XSS in problems, file names, sheet names | None (React text; sanitised download names) |
| CSV formula escaping (I-3) | Holds for `= + - @ \t \r`. Semicolon locales: L-3 |
| No-store / no client storage of file content | Holds |
| UI gating matches `may_upload`; backend authority | Holds |
| `people_costs` (HR and Finance upload, HR read); `file_changed` 409 | Holds (no amounts shown or echoed) |
| Dependencies | None changed |

PASS

## Round 2

- **Reviewer:** security-reviewer. **Branch:** `p1-t18fe`, head `3d2425c`. **Diff:** `git diff ce3dec0 3d2425c -- web` (13 files).
- **Read in full:** `_lib/routes.ts`, `_lib/import-api.ts`, `_lib/csv.ts`, `_lib/outcome.ts`, `_lib/messages.ts`, `_lib/contract.ts` and the `ImportsWorkspace.tsx` change.
- **Run by me:** `pnpm exec vitest run "src/app/(app)/admin/imports"` in this worktree gave `Test Files 8 passed (8)`, `Tests 179 passed (179)`. The secrets grep (`service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|eyJ`) over the web diff found nothing.
- **Result:** no High or Medium findings. All three Lows and I-1 are closed, and I-2 is closed as accepted. One new Info.

### Round 1 findings

| Finding | Status | Evidence |
|---|---|---|
| L-1 override in production | Closed | `importFunctionUrl` treats the override as `""` when `VERCEL_ENV === "production"`, the same rule as `KIGANTO_TEST_SIGN_IN`. Pinned by `import-api.test.ts` ("ignores the override on Vercel production"). |
| L-2 body buffered before the size check | Closed | `readCapped` reads `request.body` with a reader and cancels as soon as more than `MAX_BODY_BYTES` have arrived, with or without `Content-Length`. A declared length over the cap is still refused first. It decodes with `TextDecoder("utf-8", { fatal: true })`, so bad UTF-8 gets `bad_request`. There is no second full copy. Pinned by `routes.test.ts`: streamed without a length past 4 MiB, under the cap, and not UTF-8. |
| L-3 `;` formula split | Closed | `csvCell` now quotes every cell and still prefixes `= + - @ TAB CR` with `'`. `csv.test.ts` pins `a;=cmd|'/C calc'!A0` and `a;=1`. |
| I-1 redirects followed | Closed | `redirect: "error"` is set on the function fetch, and is pinned both by behaviour and by a source test. |
| I-2 no `server-only` | Closed (accepted) | The package is not a dependency, and G-18 argues against adding one for this. The guard that matters is already there: the three modules import `next/headers` through `createClient`, so a client import fails to build, and the folder's source test checks this. I would not keep it open as a Low. |
| I-3, I-4 | Unchanged | These are for the coordinator and the owner of `require-me.test.ts`, as in round 1. |

### New error paths (`import_busy`, `apply_not_finished`, `outcome_unknown`)

- **Messages:** the page never shows the function's `message`. `errorText` gives fixed wording per code, and none of it carries a value, a row or another person's data.
- **Shape:** `outcomeFromAnswer` keeps only `error`, a `status` from the enum list, `retry_after_seconds` and an `import` that passes `importSchema`. That schema is a `z.object`, so unknown keys such as `created_by` are dropped. The function's `publicRow` also omits the uploader id.
- **Whose import:** the function sends an `import` for `apply_not_finished` only after it has checked `created_by === me`, so it is always the caller's own import. `outcome_unknown` now always carries `import: null`.
- **Status codes:** `import_busy` maps to 409 and `apply_not_finished` to 502. Neither adds a header beyond `Retry-After` for 429.
- **Kept file text:** the page keeps the file text after `rate_limited`, `import_busy` and `apply_not_finished`. It stays in that browser tab's memory and is not stored anywhere.

### New finding

#### I-5 Info: a Vercel preview still accepts the loopback override

- **What:** the override is ignored only when `VERCEL_ENV === "production"`. A preview deployment would still accept `http://127.0.0.1…`. Nothing listens there on Vercel, so the call fails as `unreachable`.
- **Fix (optional):** ignore the override whenever `VERCEL_ENV` is set.

PASS

# P1-T06a build report, round 1

Builder: frontend-engineer. Branch `p1-foundation`, worktree `admin_panel-p1`. Nothing committed or pushed.

## Changed files

New (all inside the task's write paths):

| File | What it is |
|---|---|
| `web/src/proxy.ts` | Next.js 16 proxy (formerly middleware). `src/` layout, so it sits beside `app/` as the docs require. Calls `updateSession`; matcher skips build output and public static files |
| `web/src/lib/supabase/server.ts` | `createClient()` for Server Components, Server Actions and Route Handlers: `createServerClient`, publishable key, `getAll`/`setAll` over `cookies()` |
| `web/src/lib/supabase/browser.ts` | `createClient()` for Client Components (`createBrowserClient`, publishable key); `googleSignInAvailability()` asks `GET /auth/v1/settings` whether Google is switched on |
| `web/src/lib/supabase/proxy.ts` | `updateSession(request)`: refreshes the session with `getClaims()`, applies the redirect rules, carries refreshed or cleared cookies onto the redirect, `Cache-Control: private, no-store` on the redirect |
| `web/src/lib/supabase/routes.ts` | The pure redirect rules: `isPublicPath`, `safeNextPath` (open-redirect guard), `loginPath`, `callbackUrl`, `decideRoute`, `parseLoginError`, error codes |
| `web/src/lib/supabase/env.ts` | Reads `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; missing gives `configured: false`; a key that is not a publishable or legacy anon key (or a non-http URL) throws `SupabaseConfigError` without echoing the value |
| `web/src/lib/supabase/callback.ts` | `/auth/callback` logic: provider error, missing code, not configured, exchange failure each go to `/login?error=<code>`; success goes to the validated `next` |
| `web/src/lib/supabase/signout.ts` | `/auth/signout` logic: `signOut({ scope: "local" })`, then 303 to `/login` |
| `web/src/lib/supabase/redirect.ts` | `redirectToPath()`: route-handler redirects with a relative `Location` (see "What was done", point 5) |
| `web/src/app/auth/callback/route.ts` | `GET` → `handleAuthCallback` |
| `web/src/app/auth/signout/route.ts` | `POST` → `handleSignOut` (GET answers 405) |
| `web/src/app/auth/signout/sign-out-button.tsx` | `SignOutButton`: a plain form POST to `/auth/signout`, for the top bar in P1-T08 |
| `web/src/app/(auth)/login/page.tsx` | `/login`: heading "Kiganto OS", one line of help text, not-set-up notice, error slot in `<Suspense>`, Google button |
| `web/src/app/(auth)/login/google-sign-in-button.tsx` | Client button: checks the provider, then `signInWithOAuth({ provider: "google", options: { redirectTo: <origin>/auth/callback?next=… } })`; shows problems in an alert |
| `web/src/app/(auth)/login/login-error.tsx` | Reads `?error=` and shows fixed text (never URL text) |
| `web/src/app/(auth)/login/login-alert.tsx` | Alert box: `role="alert"`, lucide `CircleAlert` plus words |
| `web/src/app/(auth)/login/messages.ts` | All sign-in copy |
| Tests (10 files) | `web/src/lib/supabase/{routes,env,proxy,callback,signout,browser,redirect}.test.ts`, `web/src/app/(auth)/login/{google-sign-in-button,login-error}.test.tsx`, `web/src/app/auth/signout/sign-out-button.test.tsx` |

Modified:

| File | Change |
|---|---|
| `web/e2e/smoke.spec.ts` | Replaced the old "home page loads" test with 5 signed-out tests (below) |
| `web/.env.example` | Kept the architect's line 3 (merged mid-task); added 3 comment lines: key format, set before build, behaviour when unset. Still names only |

Screenshots: `orchestration/reports/P1-T06a/` (`login.png`, `login-keyboard-focus.png`, `login-error-bad-code.png`, `login-click-google-off.png`, `login-mobile-provider-error.png`, `login-not-set-up.png`).

Not touched: `web/src/app/page.tsx` (kept as is, per the brief), `playwright.config.ts`, `next.config.ts`, `components/ui`, `globals.css`, other builders' files.

## What was done (short)

1. **Proxy.** `web/src/proxy.ts` (Next 16 name and location for a `src/` app: `node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md`). Its logic is in `lib/supabase/proxy.ts`. The redirect is a convenience only: RLS stays the control (G-04). Signed-in visitors to `/login` are not sent away, so `/login` is always reachable. That also avoids a loop once P1-T06/T08 send people without a `people` row elsewhere.
2. **Redirect rules** are one pure module (`routes.ts`) with 64 table-driven unit tests.
   - Public paths are `/login`, `/login/*`, `/auth/*` and static files.
   - `next` keeps the requested path and query, so `?thread=` and `?alert=` deep links survive sign-in (G-15).
   - `safeNextPath` rejects absolute and protocol-relative URLs, backslashes, control characters (URL parsers drop tabs and newlines), the sign-in pages themselves, and paths over 2048 characters.
   - It also rejects paths that **normalise** to `//host`. `new URL("/.//evil.com", base).pathname` is `//evil.com` on the same origin, and so is `/%2e%2e//evil.com`. A plain "starts with one slash" check misses these, so the normalised result is checked again.
3. **Env unset (local today, and the CI `web` build job).** The app still runs and fails closed.
   - Everyone counts as signed out, and the proxy logs one warning that names the two variables.
   - `/login` shows a notice and disables the button. In development the notice says what to set; in production it says "Sign-in is not set up on this server yet. Contact IT."
   - The callback redirects to `/login?error=not_configured`.
   - `pnpm build` passes.
4. **G-05 build guard.** A key that is neither `sb_publishable_…` nor a JWT with role `anon` throws. `/login` is prerendered, so this **fails `next build`** with a clear message and never echoes the value (shown below). `NEXT_PUBLIC_` values are inlined into the browser bundle, so build time is the place to stop a secret key.
5. **Host bug found and fixed.** `NextRequest` reports `127.0.0.1` as `localhost` (`next/dist/server/web/next-url.js`).
   - So `NextResponse.redirect(new URL(path, request.url))` in a route handler would send a local browser to `localhost:3000` just after the session cookie was set for `127.0.0.1`, and the person would look signed out.
   - The route handlers now send a relative `Location` (`redirect.ts`, same-origin paths only).
   - The proxy keeps an absolute URL, because Next's proxy adapter turns a same-host `Location` into a relative one (`next/dist/server/web/adapter.js`). The e2e tests assert the host does not change.
6. **Error text.** `?error=` carries only fixed codes (`missing_code`, `exchange_failed`, `provider`, `not_configured`), mapped to fixed sentences. Any other value shows "Sign-in did not work. Try again.", so `/login` cannot be used to display someone else's message. Supabase's `error_description` is never passed on.
7. **Google switched off locally.** `signInWithOAuth` makes no request of its own; it only navigates to `/auth/v1/authorize`. With the provider off, that page is a raw JSON 400. So the button first reads `GET /auth/v1/settings` and shows "Google sign-in is not switched on here yet. Ask IT to finish the Google sign-in setup."
   - Verified against the local stack someone else had running on :54321, which answers `"google":false`.
   - If the endpoint can't be reached: "Could not reach the sign-in service…". If the answer has an unexpected shape, sign-in goes ahead and Supabase decides.
   - An error returned by `signInWithOAuth` is shown as it is: "Google sign-in could not start: <provider message>".
8. **Sign-out.** POST only, so no link or prefetch can sign anyone out. It uses `scope: "local"` (this device) and answers 303 to `/login`. Cross-site POSTs arrive without the SameSite=Lax auth cookies, so they sign nobody out.
9. **Cache Components.** `cacheComponents: true` is on. `/login` reads `searchParams` only inside a `<Suspense>` child, so the page is a partial prerender (`◐ /login` in the build output). The button reads `next` from `window.location` at click time and needs no Suspense.

No dependency added. `server-only` was not used, because it is not installed; `server.ts` imports `next/headers`, which already fails a client import.

## Commands run and real output

Environment: Git Bash, `PATH` as given. No Docker, Supabase CLI or `.env` reads.

**Unintended side effect, reported honestly.** The first `pnpm exec prettier …` printed `[WARN] The modules directory … has to be recreated. Unexpected virtual store location`, and pnpm 12 re-linked `node_modules` before running:

```
Packages: +601 (100% reused)
✓ Lockfile passes supply-chain policies
· Lockfile is up to date, resolution step is skipped
Done in 1m 19.1s using pnpm v12.30.1
```

Nothing was downloaded or added, and `git status` shows no change to `web/package.json`, `web/pnpm-lock.yaml` or `web/pnpm-workspace.yaml`. The node_modules tree had probably been installed from another location before the merge.

### Lint

```
$ pnpm -C web lint
$ eslint
EXIT lint: 0
```

### Format

```
$ pnpm -C web format:check
Checking formatting...
[warn] src/lib/__qa__/qa-r2-deeplink.test.ts
[warn] src/lib/__qa__/qa-r2-format.test.ts
[warn] src/lib/__qa__/qa-r2-nav.test.ts
[warn] Code style issues found in 3 files. Run Prettier with --write to fix.
EXIT format:check: 1
```

The 3 files are the P1-T08a QA agent's temporary probes, not this task's. (An earlier run flagged P1-T08a's in-progress `src/lib/format.test.ts`.) My files on their own:

```
$ pnpm exec prettier --check src/lib/supabase "src/app/(auth)" src/app/auth src/proxy.ts e2e/smoke.spec.ts
Checking formatting...
All matched files use Prettier code style!
EXIT: 0
```

### Typecheck

```
$ pnpm -C web typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
EXIT typecheck: 0
```

### Unit tests (Vitest)

```
$ pnpm -C web test
 Test Files  14 passed (14)
      Tests  232 passed (232)
EXIT test: 0

$ pnpm exec vitest run src/lib/supabase "src/app/(auth)" src/app/auth     # this task's 10 files
 Test Files  10 passed (10)
      Tests  144 passed (144)
```

Excerpt of the redirect-rule tests (`--reporter=verbose`; 144 lines, 0 failures):

```
✓ src/lib/supabase/routes.test.ts > isPublicPath > lets /login through without a session
✓ src/lib/supabase/routes.test.ts > isPublicPath > lets /auth/callback through without a session
✓ src/lib/supabase/routes.test.ts > isPublicPath > needs a session for /
✓ src/lib/supabase/routes.test.ts > isPublicPath > needs a session for /loginx
✓ src/lib/supabase/routes.test.ts > isPublicPath > needs a session for /login%2F..%2Fbrands
✓ src/lib/supabase/routes.test.ts > safeNextPath > keeps the same-origin path /brands/demo-foods?tab=ads&thread=42
✓ src/lib/supabase/routes.test.ts > safeNextPath > falls back to / for an absolute URL
✓ src/lib/supabase/routes.test.ts > safeNextPath > falls back to / for a protocol-relative URL
✓ src/lib/supabase/routes.test.ts > safeNextPath > falls back to / for a backslash
✓ src/lib/supabase/routes.test.ts > safeNextPath > falls back to / for a tab that the URL parser drops
✓ src/lib/supabase/routes.test.ts > safeNextPath > falls back to / for a dot segment that collapses to //
✓ src/lib/supabase/routes.test.ts > safeNextPath > falls back to / for an encoded dot segment that collapses to //
✓ src/lib/supabase/routes.test.ts > safeNextPath > falls back to / for the sign-in page
✓ src/lib/supabase/routes.test.ts > decideRoute > sends a signed-out visitor from / to /login
✓ src/lib/supabase/routes.test.ts > decideRoute > keeps a signed-out deep link in next
✓ src/lib/supabase/proxy.test.ts > updateSession (Supabase settings missing) > redirects a signed-out / to /login
✓ src/lib/supabase/proxy.test.ts > updateSession (Supabase settings present, no session c…) > redirects a signed-out / to /login
✓ src/lib/supabase/proxy.test.ts > updateSession (Supabase settings present, no session c…) > lets GET /auth/callback?code=abc through
✓ src/lib/supabase/proxy.test.ts > updateSession when the settings are missing > warns once with the names to set
✓ src/lib/supabase/proxy.test.ts > proxy matcher > runs for /
✓ src/lib/supabase/proxy.test.ts > proxy matcher > skips the static file /_next/static/chunks/main.js
```

Also covered: callback (no code, provider error text never passed on, not configured, bad code, throw, success to the deep link, 3 open-redirect `next` values); sign-out (scope local, 303, error, not configured); env (missing, blank, publishable, legacy anon, refused keys not echoed, bad URL); `redirectToPath` (relative, never off-site); the button (accessible name, disabled, `redirectTo` with `next`, Google off, unreachable, provider error shown as is); `LoginError` (fixed text, URL text never shown).

### Build (Supabase env unset, as in the CI `web` job)

```
$ env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY pnpm -C web build
✓ Compiled successfully in 4.0s
  Finished TypeScript in 5.3s ...
Route (app)
┌ ○ /
├ ○ /_not-found
├ ƒ /auth/callback
├ ƒ /auth/signout
└ ◐ /login
ƒ Proxy (Middleware)
EXIT build: 0
```

G-05 guard: building with a key that is not a publishable key fails, and the value is not printed:

```
$ NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=not-a-publishable-key pnpm build
Error occurred prerendering page "/login". Read more: https://nextjs.org/docs/messages/prerender-error
Error [SupabaseConfigError]: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not a publishable key. Use the publishable key (it starts with sb_publishable_) or the legacy anon key. The secret key must never be in web/ (CLAUDE.md G-05).
Export encountered an error on /(auth)/login/page: /login, exiting the build.
EXIT build (bad key): 1
```

### e2e (Playwright, `web/e2e/smoke.spec.ts`)

Three runs on the final spec: two production builds (`CI=1`, as in CI) and the dev server (the local default).

```
=== run 1: CI=1 (production build), Supabase env unset
[WebServer] [auth] Sign-in is not set up: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are not set. Copy web/.env.example to web/.env.local, fill in the values from `supabase status`, and restart the dev server. Until then every visitor is treated as signed out.
Running 5 tests using 2 workers
  ✓  1 [chromium] › e2e\smoke.spec.ts:35:1 › /login is reachable signed out (526ms)
  ✓  3 [chromium] › e2e\smoke.spec.ts:41:1 › a signed-out deep link keeps its path for after sign-in (597ms)
  ✓  2 [chromium] › e2e\smoke.spec.ts:15:1 › a signed-out visit to / lands on the sign-in page (761ms)
  ✓  5 [chromium] › e2e\smoke.spec.ts:73:1 › the auth callback with a bad code shows a plain error (462ms)
  ✓  4 [chromium] › e2e\smoke.spec.ts:52:1 › the auth callback without a code shows a plain error (562ms)
  5 passed (15.4s)
EXIT e2e run 1: 0

=== run 2: CI=1 (production build), URL of the running local stack + placeholder publishable key
  ✓  1 [chromium] › e2e\smoke.spec.ts:15:1 › a signed-out visit to / lands on the sign-in page (671ms)
  ✓  2 [chromium] › e2e\smoke.spec.ts:35:1 › /login is reachable signed out (683ms)
  ✓  3 [chromium] › e2e\smoke.spec.ts:41:1 › a signed-out deep link keeps its path for after sign-in (584ms)
  ✓  4 [chromium] › e2e\smoke.spec.ts:52:1 › the auth callback without a code shows a plain error (699ms)
[WebServer] [auth] callback: code exchange failed (pkce_code_verifier_not_found).
  ✓  5 [chromium] › e2e\smoke.spec.ts:73:1 › the auth callback with a bad code shows a plain error (384ms)
  5 passed (16.7s)
EXIT e2e run 2: 0

=== dev server (no CI), Supabase env unset; spec as of before the alert-scoping fix below
  ✓  1 [chromium] › e2e\smoke.spec.ts:27:1 › /login is reachable signed out (4.7s)
  ✓  2 [chromium] › e2e\smoke.spec.ts:7:1 › a signed-out visit to / lands on the sign-in page (5.1s)
  ✓  3 [chromium] › e2e\smoke.spec.ts:33:1 › a signed-out deep link keeps its path for after sign-in (743ms)
  ✓  4 [chromium] › e2e\smoke.spec.ts:44:1 › the auth callback without a code shows a plain error (3.1s)
  ✓  5 [chromium] › e2e\smoke.spec.ts:65:1 › the auth callback with a bad code shows a plain error (2.6s)
  5 passed (25.5s)
EXIT e2e (dev server, env unset): 0
```

Fix made during e2e: Next.js renders a hidden route announcer with `role="alert"`, so a bare `getByRole("alert")` could pass on the announcer. The spec now looks only for alerts inside `<main>` and checks their text. Runs 1 and 2 are on the final spec.

### HTTP checks against `next start` (placeholder env, port 3100)

```
307 0.006274s  Location: http://127.0.0.1:3100/login  <- /
200 0.022686s  Location:   <- /login
307 0.004415s  Location: http://127.0.0.1:3100/login?next=%2Fbrands%2Fx%3Fthread%3D1  <- /brands/x?thread=1
307 0.051377s  Location: http://127.0.0.1:3100/login?error=missing_code  <- /auth/callback
307 0.012402s  Location: http://127.0.0.1:3100/login?error=exchange_failed  <- /auth/callback?code=bad
200 0.024583s  Location:   <- /login?error=provider
HTTP/1.1 303 See Other          (POST /auth/signout)
location: /login
HTTP/1.1 405 Method Not Allowed (GET /auth/signout)
HTTP/1.1 307 Temporary Redirect (GET /auth/callback)
location: /login?error=missing_code
HTTP/1.1 307 Temporary Redirect (GET /)
cache-control: private, no-store
location: /login
```

Raw `Location` headers are relative, so the host is kept. `/login?error=<b>Call 000</b>` renders "Sign-in did not work. Try again." and the HTML contains no "Call 000".

Screenshot script output (dev server, placeholder env, local stack up):

```
/ -> http://127.0.0.1:3100/login
first Tab focuses: "Sign in with Google"
callback bad code -> http://127.0.0.1:3100/login?error=exchange_failed
click, local auth server says Google is off: "Google sign-in is not switched on here yet. Ask IT to finish the Google sign-in setup."
```

Production build with env unset: `button disabled: true`, notice `"Sign-in is not set up on this server yet. Contact IT."`

### CI key guard

```
$ git grep -nE 'SERVICE_ROLE|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web
exit=1
$ git grep -nE 'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web     # widened pattern now in ci.yml
exit=1
$ grep -rnE '<same widened pattern>' web/src web/e2e web/.env.example      # sees untracked files
exit=1
```

Nothing found. In the gitignored build output `web/.next`, the only match is supabase-js's own key-format check, `a.startsWith("sb_publishable_")||a.startsWith("sb_secret_")`. That is library code, not a key, and `git grep` does not see it.

### `supabase test db` and spec check

Not run. This builder may not run Docker or Supabase commands, and `python spec/spec.py` writes outside this task's paths. The task touches no database, spec or generated file:

```
$ git status --porcelain --untracked-files=all -- spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema
(empty)  exit=0
$ git diff --exit-code --stat -- <same paths>
git diff exit=0
```

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| Signed-out `/` redirects to `/login` | e2e "a signed-out visit to / lands on the sign-in page": URL `/login` with no query, same host, title "Kiganto OS", h1 "Kiganto OS", button "Sign in with Google". Passes in both runs. Unit: `proxy.test.ts` "redirects a signed-out / to /login" (settings missing and present); `routes.test.ts` decideRoute. curl: `307 Location: /login` with `cache-control: private, no-store` |
| `/login` and `/auth/callback` reachable signed out | e2e "/login is reachable signed out" (status 200). The callback e2e tests land on `/login?error=…`, not `/login?next=/auth/callback`, so the proxy let the callback through. Unit: proxy "lets GET /login through", "lets GET /auth/callback?code=abc through", "lets POST /auth/signout through"; matcher tests |
| Callback with no or a bad code goes to `/login` with a plain error | e2e: no code gives `/login?error=missing_code` and the alert "…the link back from Google was incomplete. Try again." A bad code gives `exchange_failed` ("Sign-in did not finish. The sign-in link may have expired. Try again."), or `not_configured` with the page notice when the settings are unset. Both check the host is kept. Unit: `callback.test.ts` (7 cases plus 3 open-redirect cases), `login-error.test.tsx` |
| No secret key in `web/` (CI guard) | Both guard patterns find nothing, including untracked files. Extra: a non-publishable key fails `next build` (output above), and the error never echoes the value (`env.test.ts`) |
| Vitest for the redirect rules | `routes.test.ts`: 64 tests (public paths, `safeNextPath` open-redirect cases, `loginPath`, `callbackUrl`, `decideRoute`, `parseLoginError`). `proxy.test.ts`: 27 (`updateSession` both modes, matcher) |
| e2e smoke updated | `web/e2e/smoke.spec.ts`: 5 tests, passing with the env unset (production build and dev server) and with the env set (production build) |

Definition of done notes: no records are shown (no thread badges); error states exist (callback errors, provider off, unreachable, not set up); keyboard reachable (the first Tab focuses the button, see `login-keyboard-focus.png`); mobile layout checked (`login-mobile-provider-error.png`, 390 px). The LOG.md entry is left to the orchestrator: LOG.md is not in this task's write paths.

## TODO(Q-xx) defaults used

None.

## Anything outside the write paths that is needed

Nothing blocks this task. `playwright.config.ts` needs no change: the smoke tests pass with the env unset and with it set, and never need Supabase to answer. For the architect:

1. **FILE_STRUCTURE.md** still lists `web/middleware.ts` and `lib/supabase/{server,browser,middleware}.ts`. In Next 16 with a `src/` app these are `web/src/proxy.ts` and `web/src/lib/supabase/proxy.ts`. `lib/supabase/` now also holds `env.ts`, `routes.ts`, `callback.ts`, `signout.ts` and `redirect.ts`: still no secret, only the publishable key.
2. **CI e2e env (merged mid-task).** The `local` job now exports `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from `supabase status -o json`, so CI e2e runs the configured path (run 2 above). If `jq -r .PUBLISHABLE_KEY` ever printed `null` (a CLI rename), the build would stop at `/login` with "not a publishable key". That is fail-fast by design, but the message will point at the key.
3. **Supabase redirect allow-list (P1-T06, `supabase/config.jsonc`).** `redirectTo` carries `?next=…` for deep links. `additional_redirect_urls` holds exact URLs (`http://localhost:3000/auth/callback`), and an exact entry will not match a URL with a query string. As far as I know, Supabase Auth accepts any redirect on the `site_url` host, so `127.0.0.1` and staging should be fine, but P1-T06 should verify it. For `localhost`, use a pattern such as `http://localhost:3000/auth/callback**`. If Supabase rejects a `redirectTo`, it falls back to `site_url` and the deep link is lost.
4. **Focus ring.** The shared shadcn button's ring uses the `--ring` token, a neutral grey at 50%. It is visible (3 px), but faint on the white card. docs/09 §1 wants the cobalt accent as the focus ring. That is a `globals.css` token change (theme task, P1-T08 or design tokens), not a local override.
5. **Sun/moon toggle on the sign-in page (docs/09 §1)** is not built. No theme mechanism exists yet; it belongs with the theme switch.
6. **Typed clients.** `createClient()` has no `Database` generic, because `web/src/types/database.ts` belongs to P1-T01/P1-T08 and is changing. Add `createServerClient<Database>` and `createBrowserClient<Database>` once the types land (one line each).
7. **`SignOutButton`** is at `web/src/app/auth/signout/sign-out-button.tsx`. Nothing renders it yet, since `page.tsx` stays as is. P1-T08 should place it in the top bar (or move it to `components/layout`).
8. **Decisions to confirm.**
   - Sign-out is `scope: "local"`; ending every session of someone who leaves stays with P1-T06 revoke-sessions.
   - Signed-in visitors to `/login` are not sent away.
   - The Google-on check costs one `GET /auth/v1/settings` per click, and sign-in goes ahead when the answer is unclear.
   - Supabase `?error=` becomes the single code `provider`. P1-T06 can add a code for the hook's domain refusal (docs/09 "domain error message") in `routes.ts` and `messages.ts`.
9. **Observed, not mine.** `netstat` shows the local Supabase gateway on `0.0.0.0:54321`. Gate G-0 wants the local ports on loopback only (P0-T03 security H-1).

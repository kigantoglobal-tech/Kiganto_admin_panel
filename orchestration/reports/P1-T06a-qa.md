# P1-T06a QA report

Tester: qa-tester (independent). Date: 2026-12-22. Worktree `admin_panel-p1`, branch `p1-foundation`.
Task commit `11506ae`, diffed against `ff5a105`. While I tested, HEAD moved to `01d7c91` (P1-T02, P1-T05 and the P1-T06a security review). None of those commits touches this task's files:

```
$ git diff --exit-code --stat 11506ae HEAD -- web/src/lib/supabase web/src/proxy.ts "web/src/app/(auth)" web/src/app/auth web/e2e web/.env.example
task paths changed since 11506ae: exit=0 (0 = unchanged)
```

Environment: Git Bash, Node v26.15.1, pnpm 12.30.1, Next.js 16.5.3. No `.env*` file read. I did not run `supabase status`, Supabase or Docker commands. No key value is printed below. The placeholder publishable key was `sb_publishable_` plus 24 random base64url characters, stored in a scratch file and never echoed.

**Isolation, and why.** At 19:17:41 another agent ran `next build` in the shared `web/.next` while my production server was running from it. After that, chunks returned 500 (`Failed to load resource: 500`, `requestfailed …/_next/static/chunks/2r0au2arzxl_3.js net::ERR_ABORTED`), so the browser results from that run were invalid. I threw them away and moved to a scratch copy of exactly `11506ae`:

```
git archive 11506ae web | tar -x -C <scratchpad>/qa-copy
git archive 11506ae spec | tar -x -C <scratchpad>/qa-copy   # nav.test.ts (P1-T08a) reads ../spec/schema.json
cd <scratchpad>/qa-copy/web && pnpm install --offline --frozen-lockfile
Packages: +601 (100% reused) … Done in 52.7s using pnpm v12.30.1
```

All the server and browser evidence below comes from that copy. The worktree gates were run in the worktree as well.

## 1. Write paths

```
$ git diff --name-only ff5a105 11506ae | grep -vE '^(web/src/lib/supabase/|web/src/proxy\.ts$|web/src/app/\(auth\)/login/|web/src/app/auth/callback/route\.ts$|web/src/app/auth/signout/|web/e2e/smoke\.spec\.ts$|web/\.env\.example$|orchestration/reports/P1-T06a-build\.md$|orchestration/reports/P1-T06a/|FILE_STRUCTURE\.md$|LOG\.md$)'
paths outside the allowed set: exit=1 (1 = none)
$ git diff ff5a105 11506ae -- web/package.json web/pnpm-lock.yaml | wc -l
0
```

There are 38 files, all inside the task's write paths. The other paths are the architect's: `FILE_STRUCTURE.md`, which swaps `web/middleware.ts` for `web/src/proxy.ts` and lists the new `lib/supabase` files, and `LOG.md`, which adds one line. No dependency was added (G-18). `web/src/proxy.ts` is in the place the Next 16 docs give: "Create a `proxy.ts` … in the project root, or inside `src` if applicable, so that it is located at the same level as `pages` or `app`" (`node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md:25`).

## 2. Gates

### Worktree (`pnpm -C web …`)

```
$ pnpm -C web lint
$ eslint
EXIT lint: 0
$ pnpm -C web format:check
All matched files use Prettier code style!
EXIT format:check: 0
$ pnpm -C web typecheck
$ next typegen && tsc --noEmit
✓ Types generated successfully
EXIT typecheck: 0
$ pnpm -C web test
 Test Files  14 passed (14)
      Tests  232 passed (232)
EXIT test: 0
$ env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY pnpm -C web build
✓ Compiled successfully in 8.2s
✓ Generating static pages using 3 workers (7/7) in 423ms
Route (app)
┌ ○ /
├ ○ /_not-found
├ ƒ /auth/callback
├ ƒ /auth/signout
└ ◐ /login
ƒ Proxy (Middleware)
EXIT build: 0
$ env -u … CI=1 pnpm -C web e2e                       # run 1: env unset, production build
[WebServer] [auth] Sign-in is not set up: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are not set. …
  ✓  1 … /login is reachable signed out (4.7s)
  ✓  2 … a signed-out visit to / lands on the sign-in page (4.9s)
  ✓  3 … a signed-out deep link keeps its path for after sign-in (308ms)
  ✓  4 … the auth callback without a code shows a plain error (439ms)
  ✓  5 … the auth callback with a bad code shows a plain error (378ms)
  5 passed (23.4s)
EXIT e2e run1: 0
$ NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<placeholder> CI=1 pnpm -C web e2e   # run 2
  ✓ 1..5 (same five tests)
[WebServer] [auth] callback: code exchange failed (pkce_code_verifier_not_found).
  5 passed (23.3s)
EXIT e2e run2: 0
```

(At that point the worktree also held another agent's uncommitted change to `web/src/types/database.ts`. It did not break anything.)

### Isolated copy of `11506ae` (the same gates)

```
$ pnpm lint                → EXIT lint: 0
$ pnpm format:check        → All matched files use Prettier code style!  EXIT 0
$ pnpm typecheck           → ✓ Types generated successfully  EXIT 0
$ pnpm test                → Test Files 14 passed (14)  Tests 232 passed (232)  EXIT 0
   (the first run failed only because the copy lacked ../spec/schema.json: "ENOENT … qa-copy\spec\schema.json"; it passed after I added spec/)
$ pnpm exec vitest run src/lib/supabase "src/app/(auth)" src/app/auth
 Test Files  10 passed (10)
      Tests  144 passed (144)
$ env -u … CI=1 pnpm e2e    # run 1, env unset
  5 passed (21.2s)   EXIT e2e run1 (env unset): 0
$ NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<placeholder> CI=1 pnpm e2e   # run 2
[WebServer] [auth] callback: code exchange failed (pkce_code_verifier_not_found).
  5 passed (14.2s)   EXIT e2e run2 (env set): 0
```

`supabase test db` and `python spec/spec.py` were not run: this task touches no database or spec file, and I may not run Supabase commands.

**About the local stack.** During my run, `127.0.0.1:54321` gave empty replies (`curl … /auth/v1/health` → exit 52, code `000`). Nothing below depends on it. In fact this let me exercise the "auth server unreachable" paths.

## 3. Acceptance criteria, probed against a running production build

I ran `pnpm start --hostname 127.0.0.1 --port 3100` from the isolated copy, using the configured build from e2e run 2, unless the probe says "env unset". `probe.sh` prints the status, `Location`, the number of `Set-Cookie` headers and `Cache-Control` (`curl --path-as-is`).

### 3a. Signed-out `/`, deep links and deep paths → 307 to `/login?next=…` with path and query kept: PASS

```
/                                             | 307 | location: /login | set-cookie:0 | cache-control: private, no-store
/brands?thread=7f9c2b1e-4a3d-4c8e-9b21-0d5e6f7a8b9c | 307 | location: /login?next=%2Fbrands%3Fthread%3D7f9c2b1e-4a3d-4c8e-9b21-0d5e6f7a8b9c | set-cookie:0 | cache-control: private, no-store
/brands/demo-foods/ads?tab=ads&alert=3f2a1b0c-1111-4222-8333-944455556666 | 307 | location: /login?next=%2Fbrands%2Fdemo-foods%2Fads%3Ftab%3Dads%26alert%3D3f2a1b0c-1111-4222-8333-944455556666 | set-cookie:0 | cache-control: private, no-store
/inbox/a/b/c/d                                | 307 | location: /login?next=%2Finbox%2Fa%2Fb%2Fc%2Fd | set-cookie:0 | cache-control: private, no-store
/people?x=1&y=2                               | 307 | location: /login?next=%2Fpeople%3Fx%3D1%26y%3D2 | set-cookie:0 | cache-control: private, no-store
/LOGIN                                        | 307 | location: /login?next=%2FLOGIN
/loginx                                       | 307 | location: /login?next=%2Floginx
/login%2F..%2Fbrands                          | 307 | location: /login?next=%2Flogin%252F..%252Fbrands
/login/../brands                              | 307 | location: /login?next=%2Fbrands
/%2e%2e/brands                                | 307 | location: /login?next=%2Fbrands
/brands?next=//evil.com                       | 307 | location: /login?next=%2Fbrands%3Fnext%3D%252F%252Fevil.com
RSC request (-H RSC:1) /brands?thread=1&_rsc=abc12 | 307 | location: /login?next=%2Fbrands%3Fthread%3D1
```

In Chromium, the URL after landing kept the deep link: `next = /brands?thread=7f9c2b1e-…` and `next = /inbox/a/b?alert=1&x=2`. The env-unset build gives the same results: `/` → `307 /login`, and `/brands?thread=…` → `307 /login?next=%2Fbrands%3Fthread%3D…`.

### 3b. `/login` and `/auth/callback` reachable signed out: PASS

```
/login                     | 200 OK | set-cookie:0 | Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate
/login?error=missing_code  | 200 OK | set-cookie:0
/login?next=%2Fbrands      | 200 OK | set-cookie:0
/auth/callback             | 307    | location: /login?error=missing_code     (handled by the route, not sent to /login?next=/auth/callback)
```

### 3c. Callback with no code, an empty code, a garbage code or a very long code → `/login?error=<fixed code>` with a plain sentence: PASS

HTTP:

```
/auth/callback                                | 307 | location: /login?error=missing_code
/auth/callback?code=                          | 307 | location: /login?error=missing_code
/auth/callback?code=garbage-not-a-code        | 307 | location: /login?error=exchange_failed
/auth/callback?code=%00%0d%0aSet-Cookie:%20x=1 | 307 | location: /login?error=exchange_failed | set-cookie:0
/auth/callback?code=abc&code=def              | 307 | location: /login?error=exchange_failed
/auth/callback?error=access_denied&error_description=Call%20000%20to%20unlock | 307 | location: /login?error=provider
/auth/callback?error_code=otp_expired         | 307 | location: /login?error=provider
/auth/callback?code=abc&error=server_error    | 307 | location: /login?error=provider
/auth/callback?code=A...(4000 chars)          | 307 | location: /login?error=exchange_failed
/auth/callback?code=b...(12000 chars)         | 307 | location: /login?error=exchange_failed
/auth/callback?code=c...(20000 chars)         | 431 Request Header Fields Too Large     (Node's 16 KB header limit, before the app; see note N-3)
callback with a fake PKCE verifier cookie, auth server unreachable | 307 | location: /login?error=exchange_failed
   server log: [auth] callback: code exchange failed (AuthRetryableFetchError).
env-unset build: /auth/callback?code=garbage  | 307 | location: /login?error=not_configured
env-unset build: /auth/callback?error=access_denied | 307 | location: /login?error=provider
```

In Chromium (`browser-probe.cjs`, alerts inside `<main>` only, which leaves out Next's route announcer), "raw text in HTML" checks whether the URL text "Call 000" appears anywhere in the page:

```
/auth/callback -> …/login?error=missing_code | ["Sign-in did not finish because the link back from Google was incomplete. Try again."] | raw text in HTML: false
/auth/callback?code= -> …/login?error=missing_code | [same sentence] | false
/auth/callback?code=garbage-not-a-code -> …/login?error=exchange_failed | ["Sign-in did not finish. The sign-in link may have expired. Try again."] | false
/auth/callback?code=xxxx…(8020 chars) -> …/login?error=exchange_failed | [same sentence] | false
/auth/callback?error=access_denied&error_description=Call+000+to+unlock -> …/login?error=provider | ["Google did not complete the sign-in. Use your company Google account, then try again."] | false
/auth/callback?code=bad&next=%2Fbrands%3Fthread%3D7f9c… -> …/login?next=%2Fbrands%3Fthread%3D7f9c…&error=exchange_failed | ["Sign-in did not finish. …"] | false
/login?error=<b>Call 000</b>                -> ["Sign-in did not work. Try again."] | raw text in HTML: false
/login?error=Call 000 to unlock your account -> ["Sign-in did not work. Try again."] | raw text in HTML: false
/login?error=something_else                 -> ["Sign-in did not work. Try again."]
```

The env-unset `/login` shows `role="alert"` "Sign-in is not set up on this server yet. Contact IT." with the button disabled (`disabled=""`, `data-disabled=""`). Server logs carry only error codes, never the code value or the URL text.

### 3d. Open redirects in `next` are refused: PASS

Server side: the callback's failure path re-validates `next` before putting it back on `/login`.

```
next=%2F%2Fevil.com          -> /login?error=missing_code            (dropped)
next=%2F%5Cevil.com          -> /login?error=missing_code            (dropped)
next=%2F%252F%252Fevil.com   -> /login?next=%2F%252F%252Fevil.com&…  (kept as the literal path "/%2F%2Fevil.com": same origin, see below)
next=%2F%2F%2Fevil.com, %2F.%2F%2Fevil.com, %2F%2E%2E%2F%2Fevil.com, %2Fa%2F..%2F%2Fevil.com -> dropped
next=https%3A%2F%2Fevil.com, http:evil.com, javascript%3Aalert(1), %5C%5Cevil.com -> dropped
next=%2F%09%2Fevil.com, %2F%0A%2Fevil.com, %2F%0D%2Fevil.com, %09%2F%2Fevil.com -> dropped
next=%2F%40evil.com          -> kept as "/@evil.com" (a path)
next=%2Flogin, %2Fauth%2Fsignout -> dropped (no loop)
next=%2Fbrands%3Fthread%3D1  -> kept
```

`safeNextPath` itself (`routes.ts` run directly with Node type stripping). The last column is where a browser resolves the returned value from `http://127.0.0.1:3100`:

```
"//evil.com" -> /            "/\\evil.com" -> /          "\\\\evil.com" -> /        "/\\/evil.com" -> /
"/%2F%2Fevil.com" -> /%2F%2Fevil.com      "/.//evil.com" -> /     "/%2e%2e//evil.com" -> /    "///evil.com" -> /
"https://evil.com" -> /      "HTTPS://evil.com" -> /     "javascript:alert(1)" -> /     "JaVaScRiPt:alert(1)" -> /
"/\t/evil.com" -> /          "\t//evil.com" -> /         "/\n/evil.com" -> /            "/\r/evil.com" -> /
"/ /evil.com" -> /%20/evil.com     "/。evil.com" -> /%E3%80%82evil.com     "/／／evil.com" -> /%EF%BC%8F%EF%BC%8Fevil.com
"/@evil.com" -> /@evil.com   "/%5Cevil.com" -> /%5Cevil.com    "/#//evil.com" -> /#//evil.com    "/?//evil.com" -> /?//evil.com
"/login" -> /   "/auth/callback?code=x" -> /   2048-char path kept, 2049-char path -> /
every result: browser resolves to origin http://127.0.0.1:3100
```

The server never turns an encoded `/%2F%2Fevil.com` back into `//evil.com`: a direct `GET /%2F%2Fevil.com` → `307 /login?next=%2F%252F%252Fevil.com`. Next's own handling of a literal `//evil.com` or `/\evil.com` in the request path is `308 location: /evil.com`, which is also a path.

Client side: on `/login?next=…`, the Google button builds `redirectTo`. I stubbed `/auth/v1/settings` to `google:true` and caught `/auth/v1/authorize`:

```
"/brands?thread=7f9c…"  -> provider google | redirect_to http://127.0.0.1:3100/auth/callback?next=%2Fbrands%3Fthread%3D7f9c2b1e-4a3d-4c8e-9b21-0d5e6f7a8b9c
"//evil.com" | "/\\evil.com" | "/.//evil.com" | "https://evil.com" | "javascript:alert(1)" | "/\t/evil.com" | "/\n/evil.com" | "/login"
                        -> provider google | redirect_to http://127.0.0.1:3100/auth/callback
"/%2F%2Fevil.com"       -> redirect_to http://127.0.0.1:3100/auth/callback?next=%2F%252F%252Fevil.com   (same-origin path)
```

The success branch (a good code, then `next`) needs a real Google session, so I could not drive it end to end. It is covered by `callback.test.ts` ("goes to the deep link after a good exchange", plus 3 open-redirect `next` cases) and goes through the same `safeNextPath` and `redirectToPath` (relative `Location`, `//` and `\` refused: `redirect.ts:16-20`).

### 3e. The host is never switched between 127.0.0.1 and localhost: PASS

Every `Location` header is relative, including under spoofed headers:

```
Host: 127.0.0.1:3100 | Host: localhost:3100 | Host: evil.example | X-Forwarded-Host: evil.example | X-Forwarded-Proto: https
  /brands?thread=1        -> location: /login?next=%2Fbrands%3Fthread%3D1
  /auth/callback          -> location: /login?error=missing_code
  /auth/callback?code=bad -> location: /login?error=exchange_failed
```

In the browser, every landing URL stayed on `http://127.0.0.1:3100`. `redirect_to` uses `http://127.0.0.1:3100`, and the PKCE verifier cookies were written for `domain=127.0.0.1 sameSite=Lax`.

### 3f. Sign-out: PASS (one hardening note, N-1)

```
GET: 405   HEAD: 405   PUT: 405   DELETE: 405   PATCH: 405
POST, no cookie                               -> 303 location: /login   (no Set-Cookie)
POST, fake session cookie, no Origin          -> 303 location: /login   set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; SameSite=lax
POST, fake session cookie, Origin: https://evil.example, Sec-Fetch-Site: cross-site
                                              -> 303 location: /login   set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; SameSite=lax
   server log: [auth] sign-out reported AuthRetryableFetchError.   (auth server unreachable; the local cookie is still cleared)
```

So the handler checks neither `Origin` nor `Sec-Fetch-Site`: any POST that carries the cookie signs out. Whether a browser sends the cookie was tested in Chromium. I set a fake session cookie on `127.0.0.1` (SameSite=Lax, as `@supabase/ssr` sets it: `DEFAULT_COOKIE_OPTIONS.sameSite: "lax"`), and an attacker page auto-submitted a form POST to `/auth/signout`:

```
attacker page http://localhost:3999  (cross-site)               -> landed on /login | auth cookie before: true, after: true   (not signed out)
attacker page http://127.0.0.1:3999  (same site, other origin)  -> landed on /login | auth cookie before: true, after: false  (signed out)
```

**Does it matter?** Very little. A cross-site page cannot sign anyone out, because the Lax cookie is not sent; the comment at `signout.ts:12-13` is right. A page on the same registrable domain can force a sign-out of that one device: another port on 127.0.0.1 locally, or any `*.kigantoglobal.com` page in production. It gains no access and leaks no data. Hardening is a one-line `Origin` check in `handleSignOut` (N-1). It is not blocking.

### 3g. Static assets, `/_next/*` and `favicon.ico` are not redirected: PASS

```
/_next/static/chunks/0cz1d0mv5g_q7.js        | 200 | Cache-Control: public, max-age=31536000, immutable
/_next/static/chunks/1f7sttuy59bv2.css       | 200 | Cache-Control: public, max-age=31536000, immutable
/_next/static/media/07a39a8a4660cc7c-s.p.0r6juujl39pe6.woff2 | 200
/favicon.ico                                 | 200 | cache-control: public, max-age=0, must-revalidate
/favicon.ico?favicon.117ezoe8m31dk.ico       | 200
/_next/image?url=%2Ffavicon.ico&w=64&q=75    | 200
/_next/static/does-not-exist.js | /robots.txt | /icons/icon-192.png | /logo.svg | /brands/logo.png  -> 404, no redirect (no public/ folder yet)
```

The matcher tests in `proxy.test.ts` cover the same list (`unstable_doesMiddlewareMatch`).

### 3h. No `Set-Cookie` for a signed-out visitor unless needed: PASS

Every probe above shows `set-cookie:0` for signed-out visitors, on `/`, deep links, `/login`, callback errors and static files. Chromium after signed-out browsing: `cookies after signed-out browsing: []`. A garbage or unverifiable `sb-127-auth-token` cookie with the auth server unreachable → `307 /login`, no `Set-Cookie`: the cookie is kept, which is right for a network fault. The only `Set-Cookie` seen is sign-out clearing a real session cookie, which is needed. The PKCE verifier cookies come from supabase-js in the browser only after the button is clicked.

## 4. No secret key in `web/`: PASS

```
$ git grep -nE 'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web
exit=1
$ (same pattern) at 11506ae
exit=1
$ grep -rniE '<same pattern>' web/src web/e2e web/.env.example        # includes untracked files, case-insensitive
exit=1
$ grep -nE "SERVICE_ROLE\|" .github/workflows/*.yml
76:          if git grep -nE 'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web; then
$ git grep -nE 'eyJ[A-Za-z0-9_-]{10,}\.|sb_publishable_[A-Za-z0-9_-]{8,}' -- web
(only the fixture "sb_publishable_test-only-value" in 6 test files)
```

Built client bundle (`.next/static` of the configured build, 25 files):

```
== CI pattern in client bundle:
.next/static/chunks/1vv-lofx1qg2m.js: …eE=a=>a.startsWith("sb_publishable_")||a.startsWith("sb_secret_"),eF=new Set,…   (supabase-js key-format check, library code, no value)
== case-insensitive service_role / secret key names: (none)
== JWT-looking strings (eyJ…): 0
== sb_publishable_ occurrences, value masked: 3 × "sb_publishable_" (library strings), 1 × "sb_publishable_<masked>" (the placeholder)
== env names present in client bundle: 2 × NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, 2 × NEXT_PUBLIC_SUPABASE_URL (the "not set up" message text)
```

The build-time guard works with secret-shaped placeholders (random values, not real keys):

```
=== build with a secret-prefixed placeholder key (sb_secret_<random>): exit 1
Error occurred prerendering page "/login".
Error [SupabaseConfigError]: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not a publishable key. Use the publishable key (it starts with sb_publishable_) or the legacy anon key. The secret key must never be in web/ (CLAUDE.md G-05).
Export encountered an error on /(auth)/login/page: /login, exiting the build.
value echoed in build output: no
=== build with a service-role-jwt placeholder key (unsigned, role service_role): exit 1
(same error)   value echoed in build output: no
```

`.env.example` holds names only. The build report and the builder's screenshots contain no key values: they match the guard pattern only (lines 263-271), and I viewed the screenshots.

## 5. UI (G-14): PASS (one note, N-2)

Chromium, configured production build:

```
status 200 title Kiganto OS
button count 1 | disabled false
button svg class: lucide lucide-log-in | aria-hidden: true
body text: "Kiganto OS\n\nSign in with your company Google account.\n\nSign in with Google"
emoji present: false
aria snapshot of main:
- main:
  - region "Kiganto OS":
    - heading "Kiganto OS" [level=1]
    - paragraph: Sign in with your company Google account.
    - button "Sign in with Google"
first Tab focuses: {"tag":"BUTTON","name":"Sign in with Google","focusVisible":true}
second Tab focuses: BODY            (the button is the only control)
focused style after the transition: border 1px lab(66.1) (the --ring token), box-shadow 0 0 0 3px oklab(0.708 / 0.5)
google:false     -> ["Google sign-in is not switched on here yet. Ask IT to finish the Google sign-in setup."] | button enabled again: true
network error    -> ["Could not reach the sign-in service. Check your connection and try again."] | button enabled again: true
```

- All copy is sentence case ("Kiganto OS" and "Google" are names), in plain words, with no emoji.
- Icons are lucide: `LogIn`, `LoaderCircle`, `CircleAlert`, `LogOut`, all `aria-hidden`.
- The button's accessible name is "Sign in with Google". `SignOutButton` reads "Sign out" with a hidden icon.
- Errors are `<p role="alert">` with an icon and words, not colour alone (`login-alert.tsx:5-16`).
- The button is reachable with the keyboard and shows a visible focus ring. The ring is faint; see N-2.

Screenshot: `orchestration/reports/P1-T06a/qa-login.png` (1280×800, configured build). I viewed it: a centred card with the "Kiganto OS" heading, the help line and a dark "Sign in with Google" button with the log-in icon.

## 6. Vitest covers the redirect rules, and the tests catch broken rules: PASS

`routes.test.ts` has 64 tests: `isPublicPath` (11 public, 10 private including `/loginx`, `/LOGIN`, `/login%2F..%2Fbrands`), `safeNextPath` (5 kept, 18 refused), `loginPath`, `callbackUrl`, `decideRoute` and `parseLoginError`. `proxy.test.ts` has 27 tests: `updateSession` with the settings missing and present, pass-through for `/login`, the callback and sign-out POST, the one-time warning, and matcher cases. Baseline: `Tests 91 passed (91)`.

Mutations in the isolated copy. Each was restored from `git show 11506ae:<file>` and checked with `cmp`:

```
M1 drop `if (path.startsWith("//")) return HOME_PATH;` (routes.ts:77)   -> Tests 3 failed | 88 passed
   × falls back to / for a dot segment that collapses to //   × … a parent segment …   × … an encoded dot segment …
M2 `pathname.startsWith(`${LOGIN_PATH}/`)` -> `startsWith(LOGIN_PATH)` (routes.ts:40) -> 3 failed
   × needs a session for /login%2F..%2Fbrands   × … /login-help   × … /loginx
M3 decideRoute drops request.search from next (routes.ts:120)           -> 3 failed
   × keeps a deep link in next (proxy, both modes)   × keeps a signed-out deep link in next (routes)
M4 proxy redirect without Cache-Control (lib/supabase/proxy.ts)         -> 2 failed
   × redirects a signed-out / to /login (both modes)
each: "restored …: byte-identical to 11506ae"
```

One mutation in the worktree itself (M2, open for 6 seconds, 19:25:43 to 19:25:49):

```
 web/src/lib/supabase/routes.ts | 2 +-
     × needs a session for /loginx
     × needs a session for /login-help
     × needs a session for /login%2F..%2Fbrands
      Tests  3 failed | 61 passed (64)
$ git checkout -- web/src/lib/supabase/routes.ts
git diff --exit-code (routes.ts): 0
git diff --exit-code (all task paths): 0
cmp with pre-mutation copy: identical
```

## Defects

None.

## Notes for the architect (non-blocking)

- **N-1. Sign-out has no same-origin check** (`web/src/lib/supabase/signout.ts:15-31`, `web/src/app/auth/signout/route.ts:4-6`).
  - Steps: a page on another origin of the same site posts a form to `/auth/signout`.
  - Expected: the request is refused.
  - Actual: 303, and the session cookie is cleared (shown in 3f with `127.0.0.1:3999`). A cross-site page is already blocked by SameSite=Lax.
  - Impact: a forced sign-out of one device only.
  - Fix suggestion (P1-T06 or now): refuse when `Origin` is present and differs from the request origin, or when `Sec-Fetch-Site` is not `same-origin`.
- **N-2. The focus ring is faint.** It is the shared shadcn button (`components/ui/button.tsx`, `--ring` = oklch 0.708).
  - Contrast against the white card: the 1 px border is about 2.58:1 and the 3 px ring at 50% is about 1.54:1. Against the dark button fill the border is 6.94:1.
  - It is visible, so WCAG 2.4.7 is met. Measured against the white card it is under the 3:1 of 1.4.11.
  - Already in the DECISION line for P1-T08 (cobalt accent token). Not this task's file.
- **N-3. An over-long URL gets 431.** A callback URL over about 16 KB gets `431 Request Header Fields Too Large` from Node before the app runs, so it never reaches `/login`. Codes up to 12,000 characters are handled. This is platform behaviour, not app code.
- **N-4. The matcher skips any path ending in an image extension** (`web/src/proxy.ts:14`, `.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$`). A future dynamic page such as `/brands/[slug]` opened as `/brands/x.png` would skip the session refresh and the redirect. RLS still guards the data (G-04). Worth remembering when P1-T08 adds routes.
- **N-5. A refused key still lands in local build output.** When the build refuses a non-publishable key, the value has already been inlined into the local `.next` (1 file in `.next/static/chunks`, 4 in `.next/server`) before prerender fails. Nothing is deployed because the build fails, but anyone who hits that error should delete `web/.next`.
- **N-6. Agents share one `web/.next`.** Another agent's `next build` replaced it under my running server, causing chunk 500s. QA and builders should use their own copy, or serialise web builds.
- **N-7. Not verified end to end:** a signed-in session (refresh and pass-through) and the successful code exchange. Both need Google or a seeded session, which is out of scope for this "no database" task. Unit tests cover them (`decideRoute` signed-in cases, `callback.test.ts` "goes to the deep link after a good exchange").

Servers I started on :3100 (three times) were stopped with `taskkill`. Ports 3000 and 3100 are free.

PASS

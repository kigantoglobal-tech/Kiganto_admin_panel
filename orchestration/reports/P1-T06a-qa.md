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

---

# Round 2: re-test of the hardening in `c03d00e` (diffed against `375f51b`)

Tester: qa-tester (independent). Date: 2026-12-22. The round-2 changes:

- Secure cookies over https (`cookies.ts`);
- `Cache-Control: private, no-store` on the callback and sign-out redirects;
- sign-out refuses cross-origin and same-site requests with 403 (`same-origin.ts`);
- the matcher is anchored, and its image rule covers only top-level `public/` and `public/icons/` files;
- the proxy does no session work on `/login` and `/auth/*`.

The architect accepted these in the newest DECISION line in LOG.md (line 62).

**Isolation.** Everything in this round ran in my own scratch copy of exactly `c03d00e`. The shared `web/.next` and `web/node_modules` were not touched, and no Supabase or Docker command was run.

```
$ git archive c03d00e web spec | tar -x -C <scratchpad>/qa-t06a-r2      # spec/ for P1-T08a's nav.test.ts
$ cd <scratchpad>/qa-t06a-r2/web && pnpm install --offline --frozen-lockfile
Done in 42.6s using pnpm v12.30.1
EXIT install: 0
# after all mutations below, every file under web/src, web/e2e and web/.env.example compared with `git show c03d00e:<file> | cmp`:
scratch copy vs c03d00e (web/src, web/e2e, .env.example): identical
```

The placeholder key was `sb_publishable_` plus 24 random base64url characters, kept in a scratch file and never printed. The local gateway on :54321 answered throughout (`/auth/v1/health` → 200). No result depends on database state.

## R2-1. Write paths

`c03d00e` itself changes 24 files: 21 under `web/`, plus `orchestration/reports/P1-T06a-build.md`, `FILE_STRUCTURE.md` and `LOG.md`. The range `375f51b..c03d00e` also contains `5f4029c` and `32dddf2`, which are other tasks' commits (P1-T02/T05 QA, spec); they are not part of this round.

```
$ git show --name-only --format= c03d00e | grep -vE '^(web/src/lib/supabase/|web/src/proxy\.ts$|web/src/app/\(auth\)/login/|web/src/app/auth/callback/route\.ts$|web/src/app/auth/signout/|web/e2e/smoke\.spec\.ts$|web/\.env\.example$|orchestration/reports/P1-T06a-build\.md$|orchestration/reports/P1-T06a/|FILE_STRUCTURE\.md$|LOG\.md$)'
exit=1 (1 = none)
$ git show c03d00e -- web/package.json web/pnpm-lock.yaml | wc -l
0                      (no dependency added)
```

## R2-2. Gates (isolated copy of `c03d00e`)

```
$ pnpm lint                → $ eslint                                     EXIT lint: 0
$ pnpm format:check        → All matched files use Prettier code style!   EXIT format:check: 0
$ pnpm typecheck           → ✓ Types generated successfully               EXIT typecheck: 0
$ pnpm test                → Test Files  17 passed (17)   Tests  336 passed (336)   EXIT test: 0
$ pnpm exec vitest run src/lib/supabase src/app/auth "src/app/(auth)"
                           → Test Files  13 passed (13)   Tests  248 passed (248)
$ env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY pnpm build
✓ Compiled successfully in 17.8s
Route (app)
┌ ○ /
├ ○ /_not-found
├ ƒ /auth/callback
├ ƒ /auth/signout
└ ◐ /login
ƒ Proxy (Middleware)
EXIT build: 0
```

e2e, run 1: `CI=1`, production build, Supabase env unset.

```
  ✓  2 … /login is reachable signed out (665ms)
  ✓  1 … a signed-out visit to / lands on the sign-in page (942ms)
  ✓  3 … a signed-out deep link keeps its path for after sign-in (511ms)
  ✓  4 … the auth callback without a code shows a plain error (629ms)
  ✓  5 … the auth callback with a bad code shows a plain error (527ms)
[WebServer] [auth] sign-out refused (cross-site).
  ✓  6 … the sign-out form works from a page of the app (664ms)
  ✓  7 … sign-out refuses a form posted from another site (624ms)
[WebServer] [auth] sign-out refused (no-origin).
  ✓  9 … sign-out refuses a POST without Origin or Sec-Fetch-Site (190ms)
[WebServer] [auth] sign-out refused (cross-site).
  ✓  8 … sign-out refuses a form posted from another port on the same host (325ms)
  9 passed (33.9s)
EXIT e2e run1 (env unset): 0
```

e2e, run 2: `CI=1`, `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` and the placeholder key.

```
  ✓  1 … /login is reachable signed out (505ms)
  ✓  3 … a signed-out deep link keeps its path for after sign-in (427ms)
  ✓  2 … a signed-out visit to / lands on the sign-in page (715ms)
[WebServer] [auth] callback: code exchange failed (pkce_code_verifier_not_found).
  ✓  5 … the auth callback with a bad code shows a plain error (635ms)
  ✓  4 … the auth callback without a code shows a plain error (708ms)
  ✓  7 … sign-out refuses a form posted from another site (569ms)
  ✓  6 … the sign-out form works from a page of the app (810ms)
  ✓  9 … sign-out refuses a POST without Origin or Sec-Fetch-Site (416ms)
  ✓  8 … sign-out refuses a form posted from another port on the same host (660ms)
  9 passed (31.5s)
EXIT e2e run2 (env set): 0
```

All 9 tests passed in both runs. (The `[ELIFECYCLE] Command failed` line at the end of run 2 is Playwright stopping the web server.)

## R2-3. Round-1 probes, re-run against `next start` of the run-2 build (port 3100): all still pass

| Round-1 check | Result now |
|---|---|
| Signed-out `/`, `/brands?thread=<uuid>`, the `?alert=` deep link, `/inbox/a/b/c/d`, `/people?x=1&y=2`, `/LOGIN`, `/loginx`, `/login%2F..%2Fbrands`, `/login/../brands`, `/%2e%2e/brands` | 307 to `/login?next=…` with path and query kept, `set-cookie:0`, `cache-control: private, no-store` (same rows as round 1 §3a) |
| `/login`, `/login?error=…`, `/login?next=…` | 200, `set-cookie:0` |
| `/auth/callback`: no code, empty, garbage, CR/LF injection, two codes, provider `error`/`error_code`, 4,000 and 12,000-character codes | `missing_code` / `exchange_failed` / `provider`, `set-cookie:0`, and now `cache-control: private, no-store` on every one |
| 18 open-redirect `next` values through the callback (`//`, `/\`, `///`, `/.//`, `/%2E%2E//`, `/a/..//`, `https:`, `http:evil.com`, `javascript:`, tab, LF, CR, leading tab, `\\`, `/login`, `/auth/signout`) | all dropped. `/%252F%252F…` is kept only as a same-origin path, `/brands?thread=1` is kept |
| Host never switched (`Host` 127.0.0.1 / localhost / evil.example, `X-Forwarded-Host: evil.example`, `X-Forwarded-Proto: https`) | every `Location` is relative |
| `//evil.com`, `/\evil.com`, `/%2F%2Fevil.com`, RSC request with `_rsc` | `308 /evil.com`, `308 /evil.com`, `307 /login?next=%2F%252F%252Fevil.com`, `307 /login?next=%2Fbrands%3Fthread%3D1` |

In Chromium (the round-1 `browser-probe.cjs`, resolving Playwright from the scratch copy), every section gave the same result as round 1:

- signed-out redirects keep `next`, and no cookies are set;
- `/login` UI: 200, title "Kiganto OS", a lucide `log-in` icon, the button named "Sign in with Google", no emoji, and the first Tab lands on the button with `focusVisible: true`;
- every `?error=` value shows a fixed sentence, and raw URL text never appears in the HTML;
- the callback paths show the plain sentences;
- for the 10 `next` values, the button's `redirect_to` keeps the deep link and drops every off-site value;
- Google off and auth unreachable each show their message, and the button is enabled again afterwards.

## R2-4. New behaviour

### a. `Secure` present with `X-Forwarded-Proto: https`, absent on http: PASS

The proxy writes cookies when it clears a cookie that holds JSON but no session (`c-nosession`) on a protected path:

```
X-Forwarded-Proto <none>       GET /inbox -> sb-127-auth-token=<v>; Path=/; Max-Age=0; SameSite=lax
X-Forwarded-Proto http         GET /inbox -> sb-127-auth-token=<v>; Path=/; Max-Age=0; SameSite=lax
X-Forwarded-Proto https        GET /inbox -> sb-127-auth-token=<v>; Path=/; Max-Age=0; Secure; SameSite=lax
X-Forwarded-Proto HTTPS        GET /inbox -> sb-127-auth-token=<v>; Path=/; Max-Age=0; Secure; SameSite=lax
X-Forwarded-Proto https, http  GET /inbox -> sb-127-auth-token=<v>; Path=/; Max-Age=0; Secure; SameSite=lax
X-Forwarded-Proto http, https  GET /inbox -> sb-127-auth-token=<v>; Path=/; Max-Age=0; Secure; SameSite=lax
X-Forwarded-Proto wss          GET /inbox -> sb-127-auth-token=<v>; Path=/; Max-Age=0; SameSite=lax
```

The route-handler client on an allowed sign-out, with a well-formed fake session (an unsigned HS256 JWT):

```
-- plain http, Origin http://127.0.0.1:3100, Sec-Fetch-Site same-origin
HTTP/1.1 303 See Other
cache-control: private, no-cache, no-store, must-revalidate, max-age=0
expires: 0
location: /login
pragma: no-cache
set-cookie: sb-127-auth-token=<v>; Path=/; Max-Age=0; SameSite=lax
-- X-Forwarded-Proto: https, Origin https://127.0.0.1:3100, Sec-Fetch-Site same-origin
HTTP/1.1 303 See Other
cache-control: private, no-cache, no-store, must-revalidate, max-age=0
expires: 0
location: /login
pragma: no-cache
set-cookie: sb-127-auth-token=<v>; Path=/; Max-Age=0; Secure; SameSite=lax
```

The browser client on an https page (P4 of `r2-browser.cjs`). Chromium opened `https://kiganto.test` (a secure context). Playwright forwarded each request to the app with `X-Forwarded-Proto: https` and `X-Forwarded-Host: kiganto.test`, as Vercel would. Playwright cannot hand a 3xx back to Chromium, so each 3xx was passed on as a 200 page carrying the app's real headers (`Set-Cookie` included) and a meta refresh.

```
signed-out deep link: app answered 307 /login?next=%2Fbrands%3Fthread%3D7f9c2b1e-4a3d-4c8e-9b21-0d5e6f7a8b9c | cache-control: private, no-store
page now: https://kiganto.test/login?next=%2Fbrands%3Fthread%3D7f9c… | secure context: true
redirect_to: https://kiganto.test/auth/callback?next=%2Fbrands%3Fthread%3D7f9c2b1e-4a3d-4c8e-9b21-0d5e6f7a8b9c
cookies after click: ["sb-127-auth-token-flow-<id>-code-verifier domain=kiganto.test secure=true sameSite=Lax httpOnly=false",
                      "sb-127-auth-token-flows-code-verifier domain=kiganto.test secure=true sameSite=Lax httpOnly=false",
                      "sb-127-auth-token-code-verifier domain=kiganto.test secure=true sameSite=Lax httpOnly=false"]
callback: app answered 307 /login?error=exchange_failed | cache-control: private, no-store | set-cookie: none
   server log: [auth] callback: code exchange failed (flow_state_not_found).
sign-out: app answered 303 /login | cache-control: private, no-cache, no-store, must-revalidate, max-age=0
   | set-cookie: sb-127-auth-token-flow-<id>-code-verifier=<v>; Path=/; Max-Age=0; Secure; SameSite=lax
              + sb-127-auth-token-flows-code-verifier=<v>; Path=/; Max-Age=0; Secure; SameSite=lax
              + sb-127-auth-token-code-verifier=<v>; Path=/; Max-Age=0; Secure; SameSite=lax
              + sb-127-auth-token=<v>; Path=/; Max-Age=0; Secure; SameSite=lax
page now: https://kiganto.test/login | session cookie still in browser: false
```

On http (P1), the same verifier cookies are `secure=false`. `httpOnly` is never set; the review accepted this as L-4.

### b. `Cache-Control` on the callback and sign-out redirects: PASS

- Every callback answer in R2-3 now carries `cache-control: private, no-store`. The round-1 rows had none.
- A refused sign-out also carries `private, no-store`.
- When cookies are written, the 303 carries @supabase/ssr's stricter `private, no-cache, no-store, must-revalidate, max-age=0` plus `expires: 0` and `pragma: no-cache` (output above).

### c. Sign-out with each Origin × `Sec-Fetch-Site` combination: PASS

`signout-matrix.sh`: POST `/auth/signout` with the `c-nosession` cookie, 7 Origins × 5 `Sec-Fetch-Site` values, 35 rows. Plain http:

```
http://127.0.0.1:3100    same-origin  -> 303 loc=/login  cc="private, no-cache, no-store, must-revalidate, max-age=0" set-cookie=[sb-127-auth-token=<v>; Path=/; Max-Age=0; SameSite=lax]
http://127.0.0.1:3100    same-site    -> 403 loc=-       cc="private, no-store" set-cookie=[none] body="Sign-out was refused because the request did not come from a Kiganto OS page."
http://127.0.0.1:3100    cross-site   -> 403 … set-cookie=[none]
http://127.0.0.1:3100    none         -> 303 loc=/login  … set-cookie=[sb-127-auth-token=<v>; Path=/; Max-Age=0; SameSite=lax]
http://127.0.0.1:3100    <missing>    -> 303 loc=/login  … set-cookie=[sb-127-auth-token=<v>; Path=/; Max-Age=0; SameSite=lax]
https://evil.example     same-origin | same-site | cross-site | none | <missing>  -> 403, set-cookie=[none] (all five)
http://127.0.0.1:3999    same-origin | same-site | cross-site | none | <missing>  -> 403, set-cookie=[none] (all five)
http://localhost:3100    same-origin | same-site | cross-site | none | <missing>  -> 403, set-cookie=[none] (all five)
https://127.0.0.1:3100   same-origin | same-site | cross-site | none | <missing>  -> 403, set-cookie=[none] (all five; the scheme differs)
<missing>                same-origin  -> 303 loc=/login  … set-cookie=[sb-127-auth-token=<v>; Path=/; Max-Age=0; SameSite=lax]
<missing>                same-site | cross-site | none | <missing>               -> 403, set-cookie=[none]
null                     same-origin  -> 303 loc=/login  … set-cookie=[sb-127-auth-token=<v>; Path=/; Max-Age=0; SameSite=lax]
null                     same-site | cross-site | none | <missing>               -> 403, set-cookie=[none]
```

(The full 35-line output was captured; the condensed rows above are copied from it. Every 403 row has `cc="private, no-store"`, `loc=-`, `set-cookie=[none]` and the same body.)

The same matrix with `X-Forwarded-Proto: https`:

```
https://127.0.0.1:3100   same-origin  -> 303 loc=/login  … set-cookie=[sb-127-auth-token=<v>; Path=/; Max-Age=0; Secure; SameSite=lax]
https://127.0.0.1:3100   none         -> 303 …  Secure
https://127.0.0.1:3100   <missing>    -> 303 …  Secure
<missing>                same-origin  -> 303 …  Secure
null                     same-origin  -> 303 …  Secure
refused rows: 30 of 35; refused rows with a Set-Cookie: 0
http://127.0.0.1:3100    same-origin  -> 403 loc=-  cc="private, no-store" set-cookie=[none]   (an http Origin behind https is refused)
```

All 70 rows match the rules in `same-origin.ts:10-43` (doc comment and `checkSameOrigin`):

- `cross-site` and `same-site` are always refused;
- an Origin that is present must equal the app's own origin, including the scheme;
- a missing or `null` Origin passes only with `same-origin`.

Server log lines carry only the reason (`cross-site`, `foreign-origin`, `no-origin`). A grep of the log for `evil`, `127.0.0.1:3999`, `localhost:3100` and `qa-fake` → `0`.

Also checked:

```
OPTIONS /auth/signout (preflight from https://evil.example, asking for x-forwarded-host) -> HTTP/1.1 204, allow: OPTIONS, POST, no Access-Control-Allow-Origin
POST with forged X-Forwarded-Host: evil.example + Origin: http://evil.example (curl)     -> 303
```

The second line is a non-browser client faking both headers. It has no victim cookie, and a browser cannot send that combination: a form cannot set headers, and a fetch needs the CORS preflight, which is not granted. Not a defect (see N-9).

### d. The real button in Chromium still signs out: PASS

`SignOutButton` is not rendered on any page until P1-T08, so the e2e test and I add its exact markup (`<form action="/auth/signout" method="post">…Sign out…`) to `/login`. P2 of `r2-browser.cjs`, with a well-formed fake session cookie on 127.0.0.1:

```
sent origin: http://127.0.0.1:3100 | sec-fetch-site: same-origin | cookie sent: true
answer: 303 | location: /login | cache-control: private, no-cache, no-store, must-revalidate, max-age=0 | set-cookie: sb-127-auth-token=; … SameSite=lax
landed on: http://127.0.0.1:3100/login | session cookie still in browser: false
```

The https version (P4 above) also signs out and clears the cookies with `Secure`. e2e test 6 checks the same thing and passed in both runs.

Forms posted from other pages (P3, a repeat of round-1 N-1):

```
from http://localhost:3999: sent origin=http://localhost:3999 cookie sent=false -> 403 set-cookie=none | page text: "Sign-out was refused because the request did not come from a Kiganto OS page." | session cookie kept: true
from http://127.0.0.1:3999: sent origin=http://127.0.0.1:3999 cookie sent=true  -> 403 set-cookie=none | page text: "Sign-out was refused …" | session cookie kept: true
server log: [auth] sign-out refused (cross-site).  ×2
```

(`sec-fetch-site` reads `undefined` in Playwright's view of these two requests because a route was active on the page. The server log shows it received `cross-site` / `same-site`. e2e tests 7 and 8 read the real headers with routing switched off: `cross-site` and `same-site`.)

Round-1 N-1 is fixed: the same-site page on :3999 that signed the person out in round 1 is now refused, and the cookie is kept.

### e. Matcher: PASS

Signed out, with no cookie:

```
### must redirect
/brands/acme.png        307 location: /login?next=%2Fbrands%2Facme.png
/x/y.svg                307 location: /login?next=%2Fx%2Fy.svg
/icons/admin            307 location: /login?next=%2Ficons%2Fadmin
/icons/sub/icon.png     307 location: /login?next=%2Ficons%2Fsub%2Ficon.png
/favicon.ico.evil       307 location: /login?next=%2Ffavicon.ico.evil
/sw.jsx                 307 location: /login?next=%2Fsw.jsx
/robots.txt/x           307   /sitemap.xml.bak 307   /manifest.webmanifestx 307   /favicon.icox 307
/icons                  307   /brands/a.b.c.png 307   /x.png/y 307   /.png 307   /icons/.png 307
/_next/staticx, /_next/imagex, /_next/image/x   404 (the proxy runs; isPublicPath lets /_next/* through; App Router never routes /_next)
### must not redirect
/_next/static/chunks/0cz1d0mv5g_q7.js       200   (cache-control: public, max-age=31536000, immutable)
/_next/static/chunks/1f7sttuy59bv2.css      200
/_next/static/media/07a39a8a4660cc7c-s.p.0r6juujl39pe6.woff2  200
/favicon.ico                                200   /favicon.ico?favicon.117ezoe8m31dk.ico 200
/_next/image?url=%2Ffavicon.ico&w=64&q=75   200
/robots.txt /sitemap.xml /manifest.webmanifest /sw.js /logo.svg /acme.png /icons/icon-192.png /icons/x.ico   404, no redirect (no public/ folder yet)
```

Round-1 N-4 is fixed: an image name below the top level (`/brands/acme.png`) now goes through the proxy.

### f. No `Set-Cookie` on a refused sign-out: PASS

All 60 refused rows in §c have `set-cookie=[none]`, 30 on http and 30 behind https. The P3 browser runs and e2e tests 7, 8 and 9 show the cookie kept.

The proxy also no longer touches the session on auth paths. With the `c-nosession` cookie, which the proxy clears on a protected path:

```
c-nosession  plain-http                GET /inbox                 -> 307 location: /login?next=%2Finbox set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; SameSite=lax
c-nosession  plain-http                GET /login                 -> 200
c-nosession  plain-http                GET /auth/callback         -> 307 location: /login?error=missing_code
c-nosession  plain-http                GET /auth/callback?code=x  -> 307 location: /login?error=exchange_failed
c-nosession  X-Forwarded-Proto: https  GET /inbox                 -> 307 … set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; Secure; SameSite=lax
c-nosession  X-Forwarded-Proto: https  GET /login | /auth/callback | /auth/callback?code=x  -> no Set-Cookie
```

### g. The PKCE flow on `/auth/callback` still works with the proxy change: PASS

P1 of `r2-browser.cjs`. Chromium on http; `/auth/v1/settings` and `/auth/v1/authorize` were stubbed, and the callback was real.

```
redirect_to: http://127.0.0.1:3100/auth/callback?next=%2Fbrands%3Fthread%3D7f9c2b1e-4a3d-4c8e-9b21-0d5e6f7a8b9c | code_challenge present: true
cookies after click: [3 × sb-127-auth-token[-flow-<id>|-flows|]-code-verifier, domain=127.0.0.1 secure=false sameSite=Lax]
callback request carried a code-verifier cookie: true
callback answer: 307 | location: /login?next=%2Fbrands%3Fthread%3D7f9c…&error=exchange_failed | cache-control: private, no-store | set-cookie: none
landed on: http://127.0.0.1:3100/login?next=%2Fbrands%3Fthread%3D7f9c…&error=exchange_failed
alert: ["Sign-in did not finish. The sign-in link may have expired. Try again."]
server log: [auth] callback: code exchange failed (flow_state_not_found).
```

The reason changes from `pkce_code_verifier_not_found` (no verifier) to `flow_state_not_found`. So the verifier written in the browser survived the proxy, reached the handler, and was sent to the auth server, which rejected only the made-up code. The https run in §a shows the same (`flow_state_not_found`). A real Google round trip remains out of scope (N-7).

## R2-5. No secret key in `web/`: PASS

```
$ git grep -nE 'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' c03d00e -- web
exit=1
$ (same pattern, worktree)
exit=1
$ git grep -hoE 'eyJ[A-Za-z0-9_-]{10,}\.|sb_publishable_[A-Za-z0-9_-]{8,}' c03d00e -- web | sort | uniq -c
     14 sb_publishable_test-only-value                         (test fixture only)
== client bundle of the configured build (.next/static)
.next/static/chunks/0ikdugti3bv0c.js: sWith("sb_publishable_")||a.startsWith("sb_secret_"),eF=new Set,…   (supabase-js format check)
service_role (case-insensitive): 0 files; eyJ strings: 0
      2 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      2 NEXT_PUBLIC_SUPABASE_URL
placeholder value inlined in 1 client file(s)
```

## R2-6. The tests catch the new rules (mutations in the isolated copy)

Each mutation was restored from `git show c03d00e:<file>` and checked with `cmp`. Baseline: `Tests 233 passed (233)` for `src/lib/supabase`.

```
R1 same-origin.ts: stop refusing Sec-Fetch-Site same-site            -> 2 failed
   × refuses Sec-Fetch-Site: same-site, even with the app's Origin (same-origin.test + signout.test)
R2 same-origin.ts: accept a missing/null Origin with no Sec-Fetch-Site -> 4 failed
   × refuses no Origin and no Sec-Fetch-Site   × refuses Origin: null and no Sec-Fetch-Site   (+ the two signout cases)
R3 lib/supabase/proxy.ts: remove the isAuthPath early return          -> 3 failed
   × leaves the cookies alone on GET /auth/callback?code=abc / GET /login / POST /auth/signout
R4 cookies.ts: secure always false                                     -> 5 failed
   × marks the cookies Secure when the site is served over https   × writes Secure cookies behind Vercel (X-Forwarded-Proto: https)
   × writes Secure cookies on https   × writes Secure cookies when the request came over https   × writes the session cookies for an https page with Secure true
R5 src/proxy.ts: favicon\.ico no longer anchored ($ removed)         -> 2 failed
   × runs for /favicon.ico.evil   × runs for /favicon.ico/x
R6 src/proxy.ts: image rule back to any depth (.*\.(svg|…)$)         -> 6 failed
   × runs for /brands/acme.png   × /brands/x.png?thread=1   × /icons/sub/icon.png   × /kpis/roas.svg   × /people/a.jpg   × /x/y.svg
R7 routes.ts: STATIC_IMAGE public at any depth                         -> 3 failed
   × needs a session for /brands/acme.png   × /icons/sub/icon.png   × /x/y.svg
each: "restored <file>: byte-identical to c03d00e"
```

(My first tries at R5 and R7 used `sed` and did not apply, because the shell ate the backslashes. Those two empty runs are not counted. R5 to R7 were redone with an exact-string replacement script that checks it matched exactly once.)

## Round 2 defects

None.

## Round 2 notes (non-blocking)

- **Round-1 notes fixed:** N-1 (same-site sign-out, §c, §d), N-4 (image paths below the top level skipped the proxy, §e) and N-6 (shared `.next`: the builder and I both worked in our own copies).
- **Round-1 notes still open:** N-2 (focus ring contrast; the DECISION line moves it to P1-T08, and the computed style is unchanged), N-3 (431 above about 16 KB), N-5 (a refused key lands in the local `.next`) and N-7 (no real Google round trip).
- **N-8. The local gateway accepts any apikey.** `GET :54321/auth/v1/settings` answered 200 with no apikey, with a random `sb_publishable_…` and with `not-a-key`. `GET /rest/v1/` with a random publishable key also answered 200. That is why the made-up code reached the auth server (`flow_state_not_found`). This is local stack configuration, outside this task; noting it for whoever owns `supabase/config` and the security review. RLS still applies to such requests.
- **N-9. A non-browser client can fake its way past the origin check.** It can send `X-Forwarded-Host` together with a matching `Origin` and pass (`303`). This is not exploitable through a person's browser: a form cannot set those headers, and the CORS preflight is refused. On Vercel the platform sets `X-Forwarded-Host`. No change needed.
- **N-10. Verifier cookies linger.** The PKCE verifier cookies stay after a failed exchange, and each click on the Google button adds one flow cookie. This is supabase-js behaviour, and sign-out clears them all (§a).
- **N-11. The image rule is case-sensitive** in both the matcher and `STATIC_IMAGE`. A future `public/LOGO.PNG` would be redirected for signed-out visitors. Keep public file names lowercase.

Servers I started on :3100 were stopped with `taskkill`, and ports 3000 and 3100 are free. The scratch copy and the placeholder-key and cookie files were deleted afterwards. Nothing was committed or pushed.

PASS

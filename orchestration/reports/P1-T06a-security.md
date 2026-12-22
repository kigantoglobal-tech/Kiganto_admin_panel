# P1-T06a security review

Reviewer: security-reviewer (read-only). Date: 2026-12-22.
Scope: commit `11506ae` against `ff5a105`. I read every file under `web/` in the diff (17 source files, 10 test files and `e2e/smoke.spec.ts`), plus `.env.example`, `next.config.ts`, `src/app/layout.tsx` and `src/app/page.tsx`.
Inputs: `.claude/agents/security-reviewer.md`, CLAUDE.md (G-04, G-05, G-06), docs/07 §7, `orchestration/reports/P1-T06a-build.md`, and the LOG.md line `P1-T06a | - | DECISION`.
Versions: next 16.5.3, @supabase/ssr 0.12.7, @supabase/supabase-js and auth-js 2.120.1.

HEAD moved to `3f0a326` (P1-T02 and P1-T05) while I worked. Those commits change only `web/src/types/database.ts` under `web/`, so the auth files I built and probed are byte-identical to `11506ae`.

**Result: no High finding.** There is 1 Medium (the session cookies have no `Secure` flag) and 4 Low findings. Each one has a fix below.

## Findings

| ID | Rating | Title |
|---|---|---|
| M-1 | Medium | Auth cookies are written without `Secure`, also in production |
| L-1 | Low | The callback and sign-out responses carry no `Cache-Control`, because `server.ts` drops the cache headers that @supabase/ssr passes |
| L-2 | Low | Sign-out does not check `Origin`, so a same-site page can sign a user out (a cross-site page cannot) |
| L-3 | Low | The proxy matcher's exclusions are prefix and extension matches, so future pages under them would skip the proxy |
| L-4 | Low (accepted, library constraint) | Session cookies are not `HttpOnly` |

### M-1 (Medium): auth cookies have no `Secure` flag

**Evidence.**
- None of the three clients passes `cookieOptions`:
  - `web/src/lib/supabase/server.ts:14-30`;
  - `web/src/lib/supabase/proxy.ts:24-42`;
  - `web/src/lib/supabase/browser.ts:10`.
- So @supabase/ssr falls back to its defaults (`node_modules/@supabase/ssr/src/utils/constants.ts:3-10`): `path: "/"`, `sameSite: "lax"`, `httpOnly: false` and a 400-day `maxAge`, with **no `secure`**.
- Nothing in @supabase/ssr adds `Secure` on its own: a grep for `secure` or `location.protocol` in `src/` finds nothing.
- Next does not add it either. Request against `next start` (production mode):

  ```
  POST /auth/signout   Cookie: sb-127-auth-token=<forged test session>   Origin: https://evil.example
  HTTP/1.1 303 See Other
  location: /login
  set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; SameSite=lax
  ```

  The library writes a session cookie with the same option set (`cookies.ts:302-309`, `616-623`), only with the 400-day `maxAge`. So after `/auth/callback`, the access and refresh tokens sit in a cookie that the browser also sends over plain `http://`.

**Impact.**
- After the first HTTPS deployment, an attacker on the same network (for example hostile Wi-Fi) can make the browser send one plain-HTTP request to the app's host, such as an injected `<img src="http://<host>/">`. That request carries the refresh token in cleartext, before Vercel's redirect to https.
- HSTS (planned for P5) narrows this but does not close it: it does not protect a first visit or an expired HSTS entry unless the host is preloaded.
- Today nothing is deployed over HTTPS, so nothing is exploitable yet. That is why this is rated Medium, not High.

**Fix (before the first staging deployment that real people sign in to).**
- Pass one shared `cookieOptions` to `createServerClient` in `server.ts` and `proxy.ts`, and to `createBrowserClient` in `browser.ts`.
- Set `secure: true` whenever the site is served over https. Use an explicit build-time value, such as the scheme of a site URL. In the proxy, `request.nextUrl.protocol` is another option, and `location.protocol` in the browser. Keep it off for local `http://127.0.0.1`.
- Keep `sameSite: "lax"`. `strict` would break the PKCE verifier cookie on the redirect back from Google.
- Add a unit test that the production options include `secure: true`.
- Optional: a `__Host-` cookie name through `cookieOptions.name` would also pin the cookie to the host.

### L-1 (Low): callback and sign-out responses carry no `Cache-Control`

**Evidence.**
- `server.ts:19` defines `setAll(cookiesToSet)` and ignores the second argument, `headers`.
- @supabase/ssr 0.12 documents that argument as the headers to set "on the HTTP response alongside the cookies" (`Cache-Control: private, no-cache, no-store, must-revalidate, max-age=0`, `Expires: 0`, `Pragma: no-cache`), so that "one user's session token" is not served to another user (`types.ts:33-47`).
- `redirect.ts:18-21` sets only `Location`. Request and response:

  ```
  GET /auth/callback?code=bad
  HTTP/1.1 307 Temporary Redirect
  vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch
  location: /login?error=exchange_failed
  ```

  There is no `Cache-Control`. The successful exchange uses the same response shape, plus `Set-Cookie` with the tokens.

**Impact.** Low:
- the URL carries a one-time code, so a shared cache keyed by URL would not serve the response to someone else;
- Vercel does not CDN-cache function responses without `s-maxage`;
- sign-out is a POST.

It is still a deviation from the documented contract. The proxy follows that contract (`proxy.ts:37-39` and `75`).

**Fix.** Set `Cache-Control: private, no-store` in `redirectToPath` (`redirect.ts`), which covers both route handlers. Add an assertion to `callback.test.ts` and `signout.test.ts`.

### L-2 (Low): sign-out has no `Origin` check

**Evidence.** `signout.ts:15-31` signs out every POST that carries the auth cookies.

- **Cross-site page:** this does **not** work, which I verified.
  - The cookies are `SameSite=Lax` (see M-1), so a cross-site form POST arrives without them.
  - With no cookies, the response sets nothing:

    ```
    POST /auth/signout   (no cookies)   Origin: https://evil.example   Sec-Fetch-Site: cross-site
    HTTP/1.1 303 See Other
    location: /login
    ```

    There is no `Set-Cookie`, so the browser keeps the session.
  - The cookies carry an explicit `SameSite=lax` attribute, so Chrome's two-minute "Lax+POST" exception does not apply.
- **Same-site page** (another subdomain of the company domain): the cookies are sent, and the response clears them. That is the `set-cookie ... Max-Age=0` shown in M-1, even with `Origin: https://evil.example`.

**Impact.** Low. The only effect is a forced sign-out, and only from a same-site origin.

**Fix (optional).** In `handleSignOut`, refuse the request when the `Origin` header is present and is not the app's own origin. `Sec-Fetch-Site` other than `same-origin` or `none` is an alternative check. Answer such requests with a 303 to `/login` and do not clear any cookie.

Other methods on `/auth/signout`:

```
GET 405 · HEAD 405 · PUT 405 · DELETE 405 · PATCH 405 · OPTIONS 204 · POST /auth/callback 405
```

### L-3 (Low): the matcher's exclusions are prefixes and extensions, not exact files

**Evidence.** The matcher (`web/src/proxy.ts:14`):

```
/((?!_next/static|_next/image|favicon\.ico|robots\.txt|sitemap\.xml|manifest\.webmanifest|sw\.js|icons/|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)
```

The lookahead alternatives are not anchored at the end, and the extension rule applies at any depth. I ran Next's own `unstable_doesMiddlewareMatch` over the committed matcher. It **skips**:

- `/brands/acme.png` and `/brands/x.png?thread=1`;
- `/people/a.jpg`, `/kpis/roas.svg`, `/x.ico` and `/x.webp`;
- `/sw.jsx`, `/sw.js/x`, `/robots.txt.bak`, `/robots.txtx`, `/favicon.icon`, `/favicon.ico/x`, `/sitemap.xml/x` and `/manifest.webmanifestX`;
- `/icons/admin` and `/_next/staticx`.

It **runs** for `/`, `/api/x`, `/_next/data/b/x.json`, `/x.json`, `/x.js`, `/x.css` and `/x.PNG`. The extension rule is case-sensitive.

No current route falls under a skipped pattern. `/x.png` gives 404, and there is no `public/` folder yet. A future dynamic route would, though: a `[slug]` route opened with a dotted slug skips the proxy, which means:

- no session refresh;
- no redirect for signed-out visitors;
- Server Functions posted to that path skip the proxy too (`node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md:251-253`).

RLS still applies (G-04), so this weakens defence in depth only.

The pure backstop in `routes.ts:24-31` uses exact file names, so it is stricter than the matcher. The two lists disagree.

**Fix.**
- Anchor the file exclusions, for example `favicon\.ico$|robots\.txt$|sitemap\.xml$|manifest\.webmanifest$|sw\.js$`.
- Limit the extension rule to the static prefixes, for example `icons/.*` and top-level `[^/]+\.(?:svg|png|…)$`, instead of any depth.
- Add matcher tests for `/brands/acme.png` and `/sw.jsx` that expect the proxy to run.

### L-4 (Low, accepted): session cookies are not `HttpOnly`

**Evidence.** `constants.ts:6` sets `httpOnly: false`.

`createBrowserClient` reads the session through `document.cookie`, so `HttpOnly` is not possible while a browser client exists. That is the @supabase/ssr design. Any XSS can read the refresh token.

**Fix.** No code change in this task. CSP (P5) is the main mitigation, so it matters more here than usual (see "Notes for P5").

## Checks with no finding

### 1. Keys

- **No finding:** only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are read (`env.ts:28-30`). There is no other `process.env` read in the diff.
- **No finding:** no secret or service key in `web/`, the diff or the history of this commit (G-05):
  - `git grep -nE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|sb_secret_|SERVICE_ROLE" 11506ae -- web` exits 1;
  - the same pattern over the added lines of `git diff ff5a105 11506ae` exits 1. The only hits are the CI guard pattern quoted in the build report.
- **No finding:** test keys are placeholders. They are `sb_publishable_test-only-value` and unsigned `fakeJwt()` values built at test time (`env.test.ts:17-24`). No real-looking JWT is committed (0 `eyJ…` strings in the diff).
- **No finding:** the client bundle holds only public values. In a build with a placeholder publishable key, `.next/static` contains:
  - that key in 1 chunk (public by design);
  - `sb_secret_` only inside supabase-js's own prefix check (`startsWith("sb_publishable_")||startsWith("sb_secret_")`);
  - no `process.env.*` left over and no non-public env name.

  The prerendered `login.html` and `index.html` contain no key (`grep -c sb_publishable` gives 0 for each).
- **No finding:** env validation never prints values.
  - `SupabaseConfigError` messages are fixed text (`env.ts:38-46`), and `describeMissingEnv` prints names only.
  - `env.test.ts:77-86` asserts that a refused key is not echoed.
  - The allow-list accepts `sb_publishable_…` or a JWT whose role is `anon`, so `sb_secret_…` and a legacy `service_role` JWT are refused.
- **No finding:** logging. The route handlers log only `error.code` or `error.name` (`callback.ts:36-44`, `signout.ts:21-25`).
  - During my probes, the server log printed `AuthRetryableFetchError` stacks with no token.
  - `grep -c "forgedrefresh\|eyJ"` over the server log gives 0.

### 2. Session handling

- **No finding:** cookies are read and written the way @supabase/ssr 0.12 documents.
  - Each client uses `getAll` and `setAll`, never the deprecated `get`, `set` and `remove`.
  - A new client is made per request (`server.ts:10`, `proxy.ts:24`).
  - In the proxy, `setAll` copies the cookies onto the request and onto a fresh `NextResponse.next({ request })`, and applies the cache `headers` (`proxy.ts:29-40`).
  - The redirect branch copies the written cookies (`proxy.ts:72-74`).
  - The one deviation is L-1.
- **No finding:** the proxy uses `getClaims()` straight after `createServerClient` (`proxy.ts:47-52`), and `signedIn` requires `claims.sub` to be a string.
  - auth-js 2.120.1 `getClaims` (`GoTrueClient.ts:6752-6850`) verifies `exp`. It verifies the signature locally with JWKS when the token has a `kid`. For `alg` none, HS* or no `kid`, it falls back to `getUser()` on the auth server.
  - There is no `getSession()`, `getUser()`, `decodeJWT`, `user_metadata` or `app_metadata` anywhere in the non-test `web/src`. The only `atob` is the build-time key-role check in `env.ts:90`, which decodes the configured apikey, not a session.
- **No finding:** forged and expired sessions count as signed out, with no 500. Each request sent `Cookie: sb-127-auth-token=…` to `GET /brands`:

  ```
  none       307 → /login?next=%2Fbrands     (alg "none", sub set, far-future expires_at)
  hs256      307 → /login?next=%2Fbrands     (HS256, bogus signature)
  es256kid   307 → /login?next=%2Fbrands     (ES256 with an unknown kid)
  rs256kid   307 → /login?next=%2Fbrands
  expired    307 → /login?next=%2Fbrands     (expired, forged refresh token)
  garbage    307 → /login?next=%2Fbrands     (not base64)
  badjson    307 → /login?next=%2Fbrands     (base64 of invalid JSON)
  ```

  The local auth server at 127.0.0.1:54321 refused connections during my run (`curl` gives `000`, Node `fetch` gives `UND_ERR_SOCKET`). So these results show the fail-closed path. They do not show a live signature rejection, which the library logic above covers.
- **No finding:** no session data is cached across users.
  - Module state is limited to `warnedNotConfigured` (`proxy.ts:6`). There is no shared Supabase client on the server.
  - With `cacheComponents: true`, the build gives `○ /`, `◐ /login` and `ƒ /auth/callback` and `/auth/signout`.
  - `/` is the placeholder page with no user data.
  - The static shell of `/login` holds only build-time text. Its dynamic hole reads only `searchParams.error` (`login-error.tsx:14`), and no cookies.
  - `/login` is served with `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate` and `x-nextjs-postponed: 1`.
  - The proxy redirect has `cache-control: private, no-store`.
  - If a refresh runs on a static page, the library's `Cache-Control` set by the proxy wins. Next sets its own only `if (!res.getHeader('Cache-Control'))` (`next/dist/server/send-payload.js:60`).
- **Cookie flags:** `SameSite=Lax` is correct. See M-1 (`Secure`) and L-4 (`HttpOnly`).

### 3. Redirects

- **No finding:** `safeNextPath` (`routes.ts:62-80`). I ran the committed module under Node 26 with 48 inputs. Every result is a same-origin path, and each resolves against `https://os.example.test/auth/callback` to the same host:
  - encoded slashes: `/%2F%2Fevil.com` stays `/%2F%2Fevil.com`; `/%2E%2E%2F%2Fevil.com` stays as is;
  - dot segments that collapse to `//`: `/..//evil.com`, `/%2e/%2e//evil.com`, `/a/../..//evil.com`, `/.%2e//evil.com` and `/%2e.//evil.com` all give `/`;
  - backslashes: `/\evil` and `/\/evil.com` give `/`; `/%5Cevil.com` stays encoded;
  - `@` forms: `/@evil.com` and `/.@evil.com` stay on-site paths;
  - protocol-relative: `//evil.com` and `///evil.com` give `/`;
  - control characters: raw TAB, LF and NUL give `/`; encoded `%09`, `%0a` and `%0d%0a` stay encoded;
  - Unicode: fullwidth solidus U+FF0F, U+2215, U+2044, U+3000, U+200B, U+00A0, U+2028 and a lone surrogate all come out percent-encoded;
  - `/http://evil.com` and `/https:evil.com` stay on-site paths;
  - `/login/../brands` becomes `/brands`, and the auth pages themselves give `/`.
- **No finding:** Next's own trailing-slash and duplicate-slash redirects stay same-origin.
  - `/%2F%2Fevil.example/` gives `308 → /%2F%2Fevil.example`.
  - `//evil.example/` gives `308 → /evil.example/`.
  - `/\\evil.example/` gives `308 → /evil.example/`.
- **No finding:** callback code exchange and error mapping.
  - @supabase/ssr forces `flowType: "pkce"` (`createBrowserClient.ts:148`, `createServerClient.ts:170`). The verifier is a first-party cookie set by `signInWithOAuth`, and the server client reads it from the request (`callback.ts:33-34`).
  - Without the verifier, the exchange fails before any network call: the server log shows `[auth] callback: code exchange failed (pkce_code_verifier_not_found).`
  - Errors map to fixed codes (`callback.ts:25-46`, `routes.ts:15-20`). Any `?error=` or `?error_code=` becomes `provider`, and `error_description` is never passed on.
  - `/login?error=<img src=x onerror=alert(1)>EVILTEXT&next="><script>EVILNEXT` renders "Sign-in did not work. Try again.". The payloads appear only percent-encoded inside Next's RSC JSON. There is no raw `<img` or `<script>EVILNEXT` (both counts are 0).
- **No finding:** stolen or replayed code.
  - A stolen code alone cannot be exchanged, because the matching verifier lives only in the initiating browser.
  - The auth server consumes a code's flow state on its first exchange, so a replay fails and gives `exchange_failed`.
  - Login CSRF (pushing the attacker's code into a victim's browser) fails, because the victim holds no verifier for the attacker's challenge.
  - I could not run a live replay, since the local auth server was down (see section 2). This rests on the PKCE design and the library code.
  - Forward risk for P1-T06 is in "Notes for later tasks".
- **No finding:** Host-header handling.
  - The route handlers send a relative `Location` (`redirect.ts:12-22`), and only for paths that start with one `/` and contain no `\`.
  - The proxy's absolute URL is made relative by Next. Under spoofed headers, every response kept a relative `Location`:

  ```
  Host: evil.example                                  GET /brands        → 307 location: /login?next=%2Fbrands
  X-Forwarded-Host: evil.example, X-Forwarded-Proto   GET /brands        → 307 location: /login?next=%2Fbrands
  Host + X-Forwarded-Host + X-Forwarded-Port          GET /              → 307 location: /login
  Forwarded: host=evil.example;proto=https            GET /x             → 307 location: /login?next=%2Fx
  Host: evil.example                                  GET /auth/callback?next=/brands → 307 location: /login?next=%2Fbrands&error=missing_code
  ```

  - Information, not this task's code: an absolute-form request target (`GET http://evil.example/brands HTTP/1.1`) gets Next core's own `308 location: http://evil.example/brands`. Browsers never send absolute-form to an origin server, the response only reflects the sender's own request, and Vercel normalises it.

### 4. Sign-out CSRF and state-changing GETs

- **No finding** beyond L-2: sign-out is POST-only, with a 303 to `/login`.
- **No finding:** state-changing GETs.
  - `/auth/callback` signs in, which OAuth requires, and it is bound to PKCE.
  - The proxy's token refresh on any GET only rotates the same person's own session.
  - Nothing else in the diff changes state on GET.

### 5. Proxy matcher and bypasses

- **No finding** beyond L-3.
- Dot segments, including `--path-as-is`, are normalised before the proxy runs, so they reach `/login` and not the page:

  ```
  /auth/../ 307 · /login/../ 307 · /auth/%2e%2e/ 307 · /login/%2e%2e 307 · /_next/../ 307
  /_next/static/../../ 307 · /icons/../ 307 · /icons/%2e%2e/ 307 · /favicon.ico/../ 307
  /sw.js/../ 307 · /auth/callback/../../ 307 · /%2e 307
  ```

  Encoded slashes (`/auth/..%2f`, `/login/..%5c`) give 404. None returned the home page (I counted "being built" in each body: 0 every time).
- Header and RSC variants all redirect signed-out visitors (307 to `/login`):
  - `x-middleware-subrequest` set to `src/proxy`, `proxy` or `middleware` five times (CVE-2025-29927 shape, fixed in this Next version);
  - `x-invoke-path` and `x-matched-path`, `x-nextjs-data` and `x-now-route-matches`;
  - `RSC: 1`, with and without `Next-Router-Prefetch` and `Next-Router-Segment-Prefetch`;
  - `?_rsc=`, `/index.rsc` and `/index.segments/…segment.rsc`;
  - `HEAD /`, `OPTIONS /` and `Purpose: prefetch`.
- Server Functions: `POST /` with a `Next-Action` header gets a 307. On `/login`, a public path, the same request gets 400 because there is no such action.
- `_next/data` is not a bypass. The proxy runs on it (matcher test above), and App Router has no data routes.
- `/_next/image?url=/` and `?url=/brands` give `400 The requested resource isn't a valid image`, so the image optimiser does not return protected HTML.
- Public prefixes: unknown paths under `/auth/*` and `/login/*` give 404 (`/auth`, `/auth/x`, `/login/x`). Every future route under those prefixes will be public by rule (`routes.ts:37-44`). That is a note for later tasks, not a finding.

### 6. Fail-closed

- **No finding:** with the env unset, nothing is reachable that a signed-in person could reach. I rebuilt with both variables unset and ran `next start` on 127.0.0.1:3217:

  ```
  GET /                                    307 → /login
  GET / with a forged session cookie       307 → /login
  GET /brands?thread=1                     307 → /login?next=%2Fbrands%3Fthread%3D1
  GET /auth/callback?code=x                307 → /login?error=not_configured
  GET /auth/callback?error=access_denied&error_description=Call%20000   307 → /login?error=provider
  POST /auth/signout (with cookie)         303 → /login
  POST / with Next-Action                  307 → /login
  GET /login                               200, "Sign-in is not set up on this server yet. Contact IT.", button disabled
  ```

  The server logged one line, which names only the variables. A wrong key fails the build (build report) and would throw in the proxy at run time, which gives a 500, also closed.
- **No finding:** the "Google switched off" check (`browser.ts:20-43`).
  - `GET /auth/v1/settings` is a public auth-server endpoint. It returns provider on/off flags and signup settings, readable by anyone with the publishable key, which is itself public.
  - It sends only that key.
  - The result only picks a message. "off" stops this browser's own redirect, and anything unclear goes on to Supabase, which decides.
  - Nothing sensitive is exposed, and nothing is trusted for access.
  - The provider message shown after "Google sign-in could not start:" comes from supabase-js, not from the URL, and React escapes it.

### 7. Headers

There is **no finding against this task**: nothing in it makes the headers worse than before. What I observed on `/login`:

- no `Content-Security-Policy`, `X-Frame-Options`, `Strict-Transport-Security`, `Referrer-Policy` or `Permissions-Policy`;
- `X-Powered-By: Next.js`.

What P5-T01 needs is in the next section.

## Notes for later tasks (not findings against P1-T06a)

**P5-T01 (headers).**

- **frame-ancestors.** Set `frame-ancestors 'none'`, or `X-Frame-Options: DENY`, on every route. `/login` can be framed today. The impact is low, because Google refuses to be framed and the button only starts the sign-in. Once signed-in pages exist, it matters.
- **CSP.**
  - Nonce-based CSP is incompatible with partial prerendering: "PPR is incompatible with nonce-based CSP" (`node_modules/next/dist/docs/app/guides/content-security-policy.md:397`). With `cacheComponents` on and `/login` prerendered (`◐`), plan for the SRI or hash approach (lines 458-529), or accept dynamic rendering.
  - Needs: `connect-src` for the Supabase https and wss origins, because the button fetches `/auth/v1/settings`; `form-action 'self'` for the sign-out form; `script-src` without `unsafe-inline`.
  - Because of L-4, CSP is the main protection of the session tokens against XSS.
- **HSTS.** Use `includeSubDomains`, and preload if the domain allows it. It complements the M-1 fix but does not replace it.
- **Referrer-Policy.** Use `strict-origin-when-cross-origin` or stricter. The callback URL carries `?code=`. It is answered with a server 307, so no document keeps it, but a strict policy is still cheap.
- **Other.** Set `poweredByHeader: false` and a `Permissions-Policy`.

**P1-T06 and P1-T06g (Supabase config and Google).**

- **Redirect allow-list.** The LOG decision asks it to accept `/auth/callback?next=…`.
  - Pin scheme, host and path in every pattern, for example `https://<staging host>/auth/callback**`.
  - Never use a wildcard host such as `https://*.vercel.app/**`. An attacker can start a flow with their **own** verifier and a `redirect_to` on any allowed host they control. They then receive the victim's code and exchange it, and PKCE does not stop that.
- **Revocation window.** `getClaims` verifies tokens locally when asymmetric signing keys are used, so a revoked or exited person's access token is accepted by the proxy (and by PostgREST) until it expires (1 h, docs/07 §7). Revoke-sessions plus RLS on `people` status must carry the exit rule.
- **Session lifetime.** The cookies last 400 days. Consider the auth session time-box or inactivity timeout.
- **Providers.** Make sure email and phone sign-up are off. `/auth/v1/settings` shows them to anyone.

**P1-T08 and later (pages, actions, APIs).**

- Every Server Function and Route Handler must call `getClaims()` or `getUser()` itself. The proxy is not a control (G-04; `proxy.md:251-253`).
- Never call `createClient()` or `cookies()` inside `"use cache"`. Per-person data goes in dynamic holes, or in `"use cache: private"`.
- Future `/api/*` handlers should answer 401 themselves. A signed-out API call gets the proxy's 307 to the `/login` HTML today.

**Dependencies.** `pnpm audit` was not run.

- This commit changes no dependency: `git diff ff5a105 11506ae -- web/package.json` is empty.
- pnpm 12 re-links `node_modules` in this worktree when it runs (see the build report), and this review may not do that.

## Commands run

All from Git Bash or PowerShell, using `C:/Program Files/nodejs/node.exe` directly. I ran no pnpm, supabase or docker commands, and read no `.env` file. The probe scripts are in the session scratchpad, outside the repository.

```
git diff --stat ff5a105 11506ae                                  # 38 files, 2030+/4-
git grep -nE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|sb_secret_|SERVICE_ROLE" 11506ae -- web     # exit 1
git diff ff5a105 11506ae | grep -E "^\+" | grep -nE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN"     # exit 1
node next-probe.mjs        # imports web/src/lib/supabase/routes.ts; 48 safeNextPath inputs + isPublicPath (output summarised in section 3)
node matcher-probe.cjs     # unstable_doesMiddlewareMatch over the committed matcher (output in L-3)

# build 1: placeholder env (URL http://127.0.0.1:54321, key sb_publishable_<placeholder>)
node node_modules/next/dist/bin/next build      → ✓ Compiled; ○ /  ○ /_not-found  ƒ /auth/callback  ƒ /auth/signout  ◐ /login  ƒ Proxy
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3217
curl probes: routes, Host and forwarded headers, path normalisation (--path-as-is), header and RSC bypasses,
             Next-Action, image optimiser, sign-out CSRF, forged cookies, /login reflection   (results above)

# build 2: env unset (same shape as the CI web job)
node node_modules/next/dist/bin/next build      → ✓ Compiled; same route table
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3217    # fail-closed probes (section 6)
```

Both servers were stopped with `Stop-Process`. Afterwards there were 0 listeners on port 3217.

`web/.next` (gitignored) is left as the build with the env unset. `git status` shows no tracked change from this review; the only untracked file is the QA agent's `orchestration/reports/P1-T06a/qa-login.png`.

PASS

---

# Round 2

Scope: commit `c03d00e` diffed against `375f51b`, files under `web/` only. That is 20 files:

- new: `cookies.ts`, `same-origin.ts` and their tests, plus `server.test.ts`;
- changed: `proxy.ts`, `server.ts`, `browser.ts`, `redirect.ts`, `callback.ts`, `signout.ts`, `routes.ts`, `src/proxy.ts`, `app/auth/signout/route.ts` and `e2e/smoke.spec.ts`.

Inputs: the build report's "Round 2" section, and the LOG.md line `2026-12-22 | P1-T06a | - | DECISION | Round 2 accepted as built …`.

**Method.** I worked in an isolated copy and did not touch the shared `web/.next` or `web/node_modules`:

- extracted `git archive c03d00e web spec/schema.json` into `scratchpad/sec-r2/`;
- ran `pnpm install --offline --frozen-lockfile` there (601 packages reused, nothing downloaded);
- built with a placeholder `sb_publishable_` key and `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`;
- served it with `next start` on 127.0.0.1:3218, probed it with curl, then stopped it.

**Result: no High finding.**

- **Round 1 findings:** M-1, L-1, L-2 and L-3 are fixed (evidence below). L-4 stays accepted.
- **New in this round:** two Low findings.
  - R2-L1: Secure depends on `X-Forwarded-Proto`. This is hardening only; spoofing the header only affects the sender's own cookies.
  - R2-L2: the leftover public rule for top-level image names, which now also matches an encoded `%2F`. Nothing is exposed unless a top-level dynamic route is added.

## Round 2 findings

| ID | Rating | Title |
|---|---|---|
| R2-L1 | Low | `Secure` is decided per request from `X-Forwarded-Proto`. Spoofing it only strips `Secure` from the sender's own cookies, but deployed environments should not rely on the header |
| R2-L2 | Low | `isPublicPath` treats any single top-level segment ending in an image extension as public, including `/brands%2Facme.png`. It only matters if a top-level dynamic route is added |

### R2-L1 (Low): `Secure` relies on `X-Forwarded-Proto`

**What the code does.**
- `cookies.ts:33-51`: `isHttpsRequest` is true if any comma-separated entry of `X-Forwarded-Proto` is `https`, or if the URL is `https:`.
- The proxy passes the URL as well (`proxy.ts:41-43`). `server.ts:23-25` passes only the headers; `next start` sets `x-forwarded-proto` itself when it is missing.
- The browser uses `location.protocol` (`cookies.ts:54-56`, `browser.ts:12-14`), which no request header can change.

**Probes.** A cookie that holds JSON but no session, `GET /inbox`, so the proxy clears it:

```
no X-Forwarded-Proto            set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; SameSite=lax
X-Forwarded-Proto: https        set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; Secure; SameSite=lax
X-Forwarded-Proto: http         set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; SameSite=lax
X-Forwarded-Proto: http, https  set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; Secure; SameSite=lax
X-Forwarded-Proto: HTTPS        set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; Secure; SameSite=lax
```

The server client, on an allowed sign-out with `X-Forwarded-Proto: https`, also writes `…; Secure; SameSite=lax`.

**Can a spoofed `X-Forwarded-Proto: http` downgrade `Secure` over real https?** Only for the request that carries the header, so only for the sender's own cookies.

- **Browsers.** A browser never sends this header. A page on another site cannot add it to a form POST. A `fetch` that adds it is not a simple request, so the browser sends a preflight first. The app answers `OPTIONS /auth/signout` with `HTTP/1.1 204` and `allow: OPTIONS, POST`, with no `Access-Control-Allow-Origin`, so the real request never leaves the browser.
- **Network attackers.** They cannot change headers inside TLS.
- **Same-origin script.** That would be XSS, which can already read the cookies (L-4).
- **Behind Vercel.** Vercel documents `x-forwarded-proto` as "the protocol of the forwarded server, typically `https` in production". It promises to overwrite only `X-Forwarded-For`, so I do not assume a client value is replaced.
  - If Vercel appends its own `https`, the any-entry rule keeps `Secure` (the `http, https` row above).
  - If it passed a client value through unchanged, only that client's own cookies would lose `Secure`, and the next write would restore it.
  - So it does not matter behind Vercel.

**Residual (why it is still Low).** In deployed environments, `Secure` now depends on the platform supplying the header. A host or proxy that ends TLS without setting `X-Forwarded-Proto`, or that strips it, would quietly write cookies without `Secure`, and no test would fail.

**Fix (hardening, not blocking).**
- In the server and proxy clients, use `secure: isHttpsRequest(…) || process.env.VERCEL === "1"`. Vercel sets `VERCEL=1` at build and at run time, so every Vercel deployment always gets `Secure`.
- Keep `location.protocol` in the browser.
- I do not recommend "always Secure in production builds": `next start` over http://127.0.0.1 is a production build in CI e2e, and the tests assert no `Secure` there.

### R2-L2 (Low): the top-level image rule also matches encoded slashes

**Evidence.**
- `routes.ts:35`: `STATIC_IMAGE = /^\/(?:icons\/)?[^/]+\.(?:svg|png|jpg|jpeg|gif|webp|ico)$/`. `isPublicPath` tests it against the raw `nextUrl.pathname`, in which `%2F` stays encoded.
- Live, the proxy runs for `/brands%2Facme.png`: the response clears the test cookie. It then lets the request through as public, with no redirect:

  ```
  /brands%2Facme.png   404 Not Found  set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; SameSite=lax
  /a%2Fb.png           404 Not Found  set-cookie: sb-127-auth-token=; Path=/; Max-Age=0; SameSite=lax
  ```

**Impact.**
- Next routes the raw path and does not decode `%2F` into a separator. All of these give 404, and none reached the home page:
  - `/auth/x%2F..%2F..%2F`
  - `/login/..%2F..%2F`
  - `/auth/callback%2F..%2F..%2F`
  - `/auth/%2e%2e%2f`
  - `/login/x%5C..%5C..%5C`
  - `/%66avicon.ico`
- So such a path could only reach a **top-level** dynamic route (`app/[x]/page.tsx` or a root catch-all). Plain `/acme.png` already reaches one, as the leftover of round 1's L-3.
- No such route exists. The plan's routes are all under fixed first segments (`/brands`, `/inbox`, and so on).

**Fix (when convenient).** Either:
- keep the rule "no dynamic segment at the app root", stated next to `STATIC_IMAGE`; or
- make the backstop exact, by matching only names that exist in `public/` (or refusing any `%` in the `STATIC_IMAGE` branch). Then the matcher and the backstop cannot disagree on encoded paths.

## Round 1 findings re-checked

### M-1: fixed

- All three clients pass one shared `cookieOptions` (`cookies.ts:17-23`): `path: "/"`, `sameSite: "lax"`, `secure: https`, and no `httpOnly`.
- The server, proxy and browser clients each set it (`server.ts:23-25`, `proxy.ts:41-43`, `browser.ts:12-14`).
- The probes in R2-L1 show `Secure` on https and none on local http.
- The coordinator's choice to decide per request, instead of from a build-time site URL, is acceptable. Its only weakness is R2-L1.

### L-1: fixed

`redirect.ts:25-30` sets `Cache-Control: private, no-store` first. It then adds the library's headers, so the library's stricter value wins, and sets `Location` last, so those headers cannot replace it. `server.ts:30-33` now forwards the `headers` argument. Observed responses:

```
proxy redirect     GET /inbox                        307  cache-control: private, no-store
callback           GET /auth/callback                307  cache-control: private, no-store   location: /login?error=missing_code
callback           GET /auth/callback?code=x         307  cache-control: private, no-store   location: /login?error=exchange_failed
callback           GET /auth/callback?error=access_denied  307  cache-control: private, no-store   location: /login?error=provider
sign-out allowed   POST /auth/signout                303  cache-control: private, no-cache, no-store, must-revalidate, max-age=0
                                                          expires: 0 · pragma: no-cache · location: /login
sign-out refused   POST /auth/signout                403  cache-control: private, no-store   (no Location, no Set-Cookie)
```

The successful code exchange could not run live, because there is no Google flow. Its headers go through the same `setAll` → `responseHeaders` → `redirectToPath` path as the allowed sign-out above, and `callback.test.ts` and `server.test.ts` cover it.

### L-2: fixed

Each request below carries a test cookie that any session load would clear:

```
same-origin form (Origin = app, Sec-Fetch-Site same-origin)        303 + clears the cookie + library cache headers
same-origin over https (X-Forwarded-Proto https, Origin https://…)  303 + clears with Secure
Origin evil.example, Sec-Fetch-Site cross-site                     403, no Set-Cookie
Origin 127.0.0.1:3999 (same site, other port), same-site           403
Origin evil.example, no Sec-Fetch-Site (older browser)             403
Origin null, Sec-Fetch-Site cross-site (sandboxed frame/redirect)  403
Origin null, no Sec-Fetch-Site                                     403
Origin null, Sec-Fetch-Site same-origin (no-referrer policy)       303
Origin http://localhost:3218 against Host 127.0.0.1:3218           403
Origin with a trailing slash                                       403
X-Forwarded-Host with a path or userinfo                           403
```

The server log carries only the reason (`[auth] sign-out refused (cross-site|foreign-origin|no-origin).`), never the Origin.

**The 403 decision.** A plain-text 403 is fine. It has a fixed body, `text/plain`, `no-store`, no `Location`, and changes no cookie. It differs from my 303 suggestion only in what a person sees, and the build report notes that a browser user never gets it.

**Can a spoofed `Host` or `X-Forwarded-Host` make a cross-origin sign-out pass?** No.

- The check derives the app's origin from `X-Forwarded-Host`, or else `Host` (`same-origin.ts:46-62`). A request that sets both a foreign `Host` or `X-Forwarded-Host` **and** a matching foreign `Origin` does pass:

  ```
  Host: evil.example + Origin http://evil.example              303 (clears the sender's own cookie)
  X-Forwarded-Host: evil.example + Origin http://evil.example  303
  X-Forwarded-Host: "evil.example, 127.0.0.1:3218" + Origin evil  303 (first value is used)
  X-Forwarded-Host: "127.0.0.1:3218, evil.example" + Origin evil  403
  ```

- Only a client that writes its own headers can send these, so it can only sign out its own cookies:
  - in a browser, `Host` and `Sec-Fetch-*` are headers that pages cannot set;
  - `X-Forwarded-Host` forces a preflight, which fails (R2-L1);
  - browsers without `Sec-Fetch-Site` still send `Origin` on a cross-origin POST, and their `Host` is the app's own, so they get `foreign-origin`.
- DNS rebinding puts the attacker's name in `Host`. The session cookies are host-only for the app's own host, so they are not sent, and on Vercel an unknown `Host` does not reach the deployment.
- **No finding.**

### L-3: fixed, with the leftover in R2-L2

I ran Next's `unstable_doesMiddlewareMatch` over the committed matcher, then sent the same paths live with a test cookie:

- **The proxy runs for** (live result: 307 to `/login?next=…`, or 404 under `/_next/` after the proxy ran):
  - `/brands/acme.png`, `/brands/x.png?thread=1`, `/people/a.jpg`, `/kpis/roas.svg`, `/x/y/z.webp`;
  - `/icons/admin`, `/icons/x/y.png`, `/icons/x.png/y`;
  - `/sw.jsx`, `/sw.js/x`, `/sw.js.map`;
  - `/robots.txt.bak`, `/robots.txt/x`, `/favicon.ico.evil`, `/favicon.icon`, `/favicon.ico/x`, `/sitemap.xml/x`, `/manifest.webmanifestX`;
  - `/_next/staticx`, `/_next/imagex`, `/_next/image/x`, `/_next/data/…`;
  - `/x.PNG`, `/a.png/`, `/.png`.
- **It skips only:**
  - the exact files `/favicon.ico`, `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest` and `/sw.js`;
  - `/_next/static/…` and `/_next/image`;
  - top-level and `icons/` top-level image names (`/acme.png`, `/x.ico`, `/icons/x.png`).

  Live, those return 200 (favicon), 400 (`/_next/image`) or 404.

## Other changes in this round

- **The proxy does no session work on `/login` and `/auth/*`** (`proxy.ts:37`). This opens no protected path.
  - Those paths were already public in round 1, so the redirect decision is unchanged. Only the session refresh is skipped.
  - With the test cookie, no `Set-Cookie` came back on `/login`, `/login?error=provider`, `/auth/callback` (three variants), a refused sign-out, or RSC requests to `/login`. On those, Next's own `_rsc` cache-busting gives a 307 to `/login?_rsc=…`.
  - Dot segments are resolved before the proxy runs, so they reach the real path and get redirected. These all gave a 307 to `/login` or to `/login?next=%2Finbox`, with no home page:
    - `/auth/../`, `/auth/../inbox`, `/login/../inbox`, `/auth/./../inbox`;
    - `/auth/%2e%2e/inbox`, `/auth/%2E%2E/inbox`, `/auth/.%2e/inbox`, `/login/%2e%2e/`;
    - `/login;/../inbox`, `/auth/callback/../../`.
  - Encoded separators give 404: `/auth/..%2Finbox`, `/login/..%5C`, `/auth/..;/inbox`.
  - Other spellings count as protected paths and are redirected: `/LOGIN`, `/Auth/callback`, `/l%6Fgin`, `/%61uth/callback`.
  - The callback still maps errors to fixed codes; the server log shows `pkce_code_verifier_not_found` for a bad code. Sign-out still clears the session when allowed.
  - Round 1's note still holds: any future route under `/login/*` or `/auth/*` is public and now also gets no session refresh, so it must check the session itself.
- **Keys and secrets.** Both checks print nothing (exit 1):
  - `git grep -nE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|sb_secret_|SERVICE_ROLE" c03d00e -- web`;
  - the same pattern over the lines added by `375f51b..c03d00e` under `web/`, together with `eyJ…`.

  The client bundle of my build holds only the placeholder publishable key (1 chunk), plus supabase-js's own `sb_secret_` prefix check. The server log has no cookie or key value (0 matches).
- **Tests.**
  - The new e2e tests use only the reserved `.example` domain and loopback ports, so there is no live call (G-12).
  - No dependency was added: `web/package.json` is not in the diff.
  - In the scratch copy, this task's tests give 13 files and 248 tests passed; the whole web suite gives 17 files and 336 tests passed.

## Round 2 commands run

```
git diff --stat 375f51b c03d00e                       # web: 20 files
git archive c03d00e web spec/schema.json | tar -x -C scratchpad/sec-r2
pnpm install --offline --frozen-lockfile              # in sec-r2/web: lockfile up to date, 601 reused
node node_modules/vitest/vitest.mjs run src/lib/supabase src/app/auth "src/app/(auth)"   # Tests 248 passed (248)
node node_modules/vitest/vitest.mjs run                                                   # Test Files 17 passed, Tests 336 passed
node matcher-probe-r2.cjs sec-r2/web                  # unstable_doesMiddlewareMatch, 56 paths (L-3 above)
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_<placeholder> \
  node node_modules/next/dist/bin/next build          # ✓ Compiled; ○ /  ○ /_not-found  ƒ /auth/callback  ƒ /auth/signout  ◐ /login  ƒ Proxy
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3218
curl probes: X-Forwarded-Proto variants, sign-out origin matrix, Host and X-Forwarded-Host spoofing, CORS preflight,
             auth-path session skip, auth-prefixed and encoded bypasses, RSC variants, matcher paths  (results above)
git grep … c03d00e -- web ; git diff 375f51b c03d00e -- web | grep '^+' | grep …                                  # both exit 1
```

The server on 3218 was stopped with `Stop-Process`; afterwards there were 0 listeners. No supabase or docker command was run, no `.env` file was read, and nothing was committed or pushed. The scratch copy `scratchpad/sec-r2` (with its own `.next`) is outside the repository.

PASS

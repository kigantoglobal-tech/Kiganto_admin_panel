# P1-T08 security review

Reviewer: security-reviewer (read-only). Date: 2026-12-22.
Scope: branch `p1-t08`, commit `db643ec`, change `git diff 3b4723f db643ec`. Round 1b (`61b365b`, colour tokens and a contrast test) is out of scope. It changes nothing under `supabase/`, so the database I reset from this worktree had the same schema as `db643ec`.

Read first:
- `.claude/agents/security-reviewer.md` and CLAUDE.md;
- the P1-T08, P1-T06a and P1-T06 rows of BUILD_PLAN.md;
- `orchestration/reports/P1-T08-build.md`;
- the P1-T06a, P1-T06 and P1-T03 security reports;
- `web/node_modules/next/dist/docs` (Next 16.5.3): `io`, partial prefetching, the authentication guide and `error.js`.

## Verdict

**PASS. No High or Medium finding.**
- The search Server Function checks the session itself, and that check holds when the proxy is not in front of it.
- `public.search_records` is SECURITY INVOKER with a pinned `search_path`. It is callable by `authenticated` only, and through it I found no route to a row that RLS hides.
- No per-person data reaches a shared cache, and nothing renders data from the database as markup.

There are 3 Low findings, all of them forward-looking hardening, and a few notes.

| # | Severity | Finding |
|---|---|---|
| L-1 | Low | The `(app)` layout's "null `getMe()` → /no-access" stops the shell, but not the page under it: the page segment still renders and ships to a session with no person |
| L-2 | Low | Each search reads every row of four tables with a per-row RLS check: 1.6 s a call for an Account Manager with 4,000 brands. Any staff member can call it in a loop through PostgREST |
| L-3 | Low | The e2e checks that `E2E_DATABASE_URL` is local, but not `NEXT_PUBLIC_SUPABASE_URL`. `shell.spec.ts` signs up the five seeded test addresses at whatever Auth URL is configured |

## Findings

### L-1 (Low): the layout's no-access redirect does not gate the pages below it

**Steps.**
- `web/src/app/(app)/layout.tsx:35-51`: `SignedInShell` does `await io()`, then `getMe()`, then `if (me === null) redirect("/no-access")`.
- I ran my own build of `db643ec` with the local Supabase URL and publishable key. I sent `GET /` with a valid session cookie for an account that is not linked to a person: a real `auth.users` row, Google-shaped, with no `people.auth_user_id`.

**Result.**
- The response is 200 with `Cache-Control: private, no-cache, no-store`. It contains the redirect to `/no-access` and no shell.
- It also contains the home page segment: `"children":"Your home page is on its way"` is in the RSC payload (probe 40, `homepage=1 redirect=1`).
- The prerendered static shell (`.next/server/app/index.html`) does not contain that text (0 matches). So the page was rendered for this request, even though the layout refused the session.
- This is what Next documents (`docs/app/guides/authentication.md`, "Layouts and auth checks"): "A layout also does not control whether the rest of the route renders… a layout that hides or swaps them does not stop them from running or from appearing in the RSC Payload."

**Impact today.** None.
- The only page under `(app)` is the static placeholder home page.
- Every data read runs as the caller, so RLS returns nothing to a session with no person: `current_person_id()` is null. Probes 46-48 show this for an exited person, through PostgREST.

**Risk later.** P2 pages that put something not protected by RLS into their output would ship it to unlinked or exited sessions while the shell looks locked. Examples: a definer RPC that trusts the caller, data read with a cached client, or sensitive static text. The same goes for a page that assumes "the layout already checked".

**Fix.**
- Add a small data-access helper, for example `requireMe()` in `lib/auth`. It calls `getMe()`, which is already per-request cached, and calls `redirect("/no-access")` (or `notFound()`) on null.
- Every page and data loader under `(app)` calls it before rendering anything beyond static text. Keep the layout check for the shell.
- Add a unit test pattern that pages under `(app)` call it. Note the rule in the P2 page tasks next to "every Server Function and route handler checks the session itself".

### L-2 (Low): search cost and no rate limit

**Steps.** Inside a rolled-back transaction, I added 4,000 brands with the Founder as account manager, so they are hidden from the Account Manager (Harish). As Harish I timed `search_records(..., 10)` 40 times per needle and took the median.

**Result.**

| Needle | Median per call |
|---|---|
| `zzh hidden` (matches only hidden rows) | 1,577 ms, and 1,651 ms on the second run |
| `qqnomatchqq` (matches nothing) | 1,681 ms, and 1,583 ms on the second run |

- There is **no timing oracle**. The two needles are within noise of each other, in both orders.
- The plan shows why: `Filter: ((SubPlan 1) AND ((lower(name) ~~ …)))`. The RLS subplan runs first, on every row, because `lower` and `textlike` are not leakproof (S2, S7).
- The cost is that every call evaluates the brand policy for every row of the table, and does the same for people, opportunities and (after P1-T04) tasks.
- The palette waits 200 ms after typing and asks only after 2 characters. A staff member who calls `/rest/v1/rpc/search_records` directly has no such limit.

**Impact.** Availability only, and only for signed-in staff. No data is exposed.

**Fix.**
- When P1-T04 adds the task policies, time this function with realistic row counts. Prefer policies that evaluate once per statement, such as `id = any((select private.my_brand_ids()))` as an initPlan, over per-row helper calls.
- Keep the `authenticated` `statement_timeout`. Supabase's default is 8 s; pin it.
- Consider a per-user rate limit on the RPC (P5).

### L-3 (Low): the e2e checks the database URL, not the Auth URL

**Steps.**
- `web/e2e/shell.spec.ts:33-46`: `ready` requires `isLocalDatabase(DATABASE_URL)`, but takes `NEXT_PUBLIC_SUPABASE_URL` as is.
- `ensureTestAccount` (line 96) POSTs `/auth/v1/signup` for the five seeded `.test` addresses with `E2E_TEST_PASSWORD` to that URL. The app under test also signs in there.

**Result.** By code reading:
- if `NEXT_PUBLIC_SUPABASE_URL` points at staging while `E2E_DATABASE_URL` is local, the spec creates password test accounts on staging;
- it then fails at `link()`, because the local database has no such user;
- the staging accounts are left behind.

No database write can go remote: every SQL statement goes through `localSql`, which refuses unless `isLocalDatabase` passes. F1 (`f1-sign-in.spec.ts`) had the same pattern before this task.

**Fix.** Add `isLocalSupabaseUrl(SUPABASE_URL)` to `ready` in both specs: `http:` on `127.0.0.1` or `localhost`, no user info, no query. Alternatively, require both URLs to name the same host.

## Checks with no finding

### 1. Session checks

**Server Functions and route handlers in the change.**
- `searchRecords` (`web/src/components/layout/search-action.ts`) is the only new `"use server"` export. The other `"use server"` file, `(auth)/login/test/actions.ts`, is unchanged from P1-T06.
- No route handler was added. `web/src/lib/supabase/**`, `web/src/proxy.ts` and `web/src/app/auth/**` are unchanged (`git diff --stat` is empty).
- `searchRecords` validates the argument with zod (`safeParse(query)`, line 25), then calls `getMe()` (line 29). On null it returns `{status:"no_access"}` before making any database call. On `MeUnavailableError` it returns `{status:"error"}`. Otherwise it calls the RPC as the person.

**The action posted directly** (my build, `next start` on 127.0.0.1:3218, action id taken from `server-reference-manifest.json`):

| # | Request | Result |
|---|---|---|
| 1 | no cookie, `POST /` | 307 `/login` (proxy) |
| 2 | no cookie, `POST /login` (public path, no proxy redirect) | 200 `{}`: no data |
| 4 | no cookie, `POST /x.png` (skipped by the proxy matcher) | 404 |
| 6 | no cookie, `POST /no-access` | 307 `/login?next=%2Fno-access` |
| 7 | token with a forged signature | 307 `/login` |
| 8 | expired token and a bogus refresh token | 307 `/login` (refresh refused) |
| 9 | validly signed token, no `auth.users` row | 307 `/login` (GoTrue 403) |
| 10 | valid session, account not linked to a person | 200 `{"status":"no_access"}` |
| 11 | valid session, person whose `exit_on` has passed (status still active) | 200 `{"status":"no_access"}` |
| 12 | valid session, Account Manager (control) | 200 `{"status":"ok"…"label":"Mock Motors"}` |
| 13 | Account Manager, a brand outside scope | 200 `{"status":"ok"}`, no results |
| 14 | Account Manager, `Origin: https://evil.example` | 500 "Invalid Server Actions request" (Next's CSRF check; only a digest is logged) |
| 15 | Account Manager, `POST /login` | 200 with results: **the action also runs on public paths** |
| 16 | unlinked account, `POST /login` | 200 `{"status":"no_access"}` |

Rows 15 and 16 show why the action's own check matters: the action is reachable at a path the proxy treats as public, and there `getMe()` is the only gate. It holds. A person exited by status is banned by the P1-T06 trigger, so GoTrue refuses the token. Through PostgREST, such a person gets `[]` and `me` is null (REST 14 and 47). The unit tests also cover null `getMe()`.

**A null `getMe()` means no access, whatever `getClaims` says.**
- In rows 10 and 11, the token passes `getClaims` (the proxy let it through) and `getMe()` is null, so the answer is `no_access`.
- The layout redirects a null `getMe()` to `/no-access` (probe 20). `/no-access` shows "This account has no access yet" (probe 21).
- See L-1 for the page segment.

### 2. Caching

- No `"use cache"`, `unstable_cache`, `cacheLife`, `cacheTag` or `revalidate` exists in `web/src`, only comments.
- The session is read only after `await io()`, inside `<Suspense>`: `(app)/layout.tsx:35-38` and `no-access/page.tsx`. Next documents that code after `io()` "is excluded from every prerender, whether the prerender runs at build time or for a prefetch" (`docs/.../functions/io.md`). So the partial-prefetch App Shell carries no session data.

**The static shells**, from a CI-like build with the Supabase env unset and with it set:
- `index.html`: visible text "Kiganto OS Loading Kiganto OS";
- `no-access.html`: "No access · Kiganto OS Checking your access";
- in `index.html`, `no-access.html` and `login.html`: 0 matches for a person's name, an email, "Founder", "Main" (navigation) or the publishable key.
- `index.meta` and `no-access.meta` hold only build-time headers and the postponed state.

**Cross-person probes on one server:**
- `GET /` as the Account Manager gave Harish=2, Asha=0. As the Founder straight after, Harish=0, Asha=1. With no cookie after both, 307.
- The `Next-Router-Prefetch: 1` variants, Founder, then Account Manager, then Founder: each response carries only its own person, with `x-nextjs-cache: HIT` for the static shell part and `Cache-Control: private, no-cache, no-store` (probes 37-39).
- Server Action responses carry `Cache-Control: no-cache, no-store`.
- RSC requests without Next's matching `_rsc` value get a 307 to add it (probes 29-36). I did not follow those redirects. The RSC payload is the same request-time render as the HTML above.

**Other caches:**
- `getMe` is React `cache()`, which lives for one request. There is no module-level state in the new server code.
- supabase-js `fetch` is not cached under Cache Components unless it is inside `"use cache"`, and none is.
- The client router cache is per browser. Sign-out is a native form POST, with a 303 to `/login` and a full document load (`UserMenu.tsx`), so it does not carry one person's shell over to the next sign-in in the same tab.

### 3. `public.search_records`

**Definition** (live catalog, S1):
- `prosecdef = f` (invoker), `provolatile = s`, `proconfig = {search_path=public, pg_temp}`, owner postgres, language SQL;
- ACL `{postgres=X/postgres, authenticated=X/postgres}`: `has_function_privilege` is false for anon, service_role and authenticator;
- exactly one overload;
- no dynamic SQL. The query is a parameter of a SQL function, so it cannot be injected.

**Arguments, as the owner and as the Account Manager inside a rolled-back transaction** (S5 and S6). The Account Manager could see a brand named `ZZVisible 50%_x`.
- `%%`, `__`, `\\`, `\`, `zz%hidden`, `zz_hidden` and `ZZ%` found 0 rows. `%_`, `50%`, `0%` and `50%_` found only the literal `50%_x`, so the escaping is right.
- Regex text (`.*`, `[a-z]`, `(?i)z`, `$1`) and `'; select 1; --` found 0 rows.
- The query is trimmed: `'  zz  '` and `zz` followed by 200 spaces matched. A tab is not trimmed, and a zero-width space matched nothing.
- 101 characters found nothing. A NUL byte through REST gave `400 22P05`, with no data.
- `p_limit` values null, -2147483648, -1, 0, 1, 10, 11 and 2147483647 gave 5, 1, 1, 1, 1, 10, 10 and 10 people. 99999999999 gave `400 22003`.

**Routes to hidden rows:**
- **Scope.** A brand whose account manager is the Founder, named `ZZHidden 100%_off \x .* [a-z] <img src=x onerror=alert(1)> Ünïcødé`, with city `HiddenCity`:
  - the Account Manager finds it by none of `zzhidden`, `HiddenCity` or `onerror`;
  - the Founder finds it (control);
  - the Portal Admin finds no brands;
  - an exited person, an unknown sub and no sub find nothing.
- **Columns.** Every column the function reads has a column grant to `authenticated` (S3). The function reads neither `opportunities.contact_email` nor `people.auth_user_id`, which are not granted. Because the function is invoker, its output can never exceed what `GET /rest/v1/<table>` returns to the same person. REST 45 checks this for brands.
- **Order and timing.** The RLS subplan is evaluated before the `LIKE` (S2 and S7). Timing does not separate "matches hidden rows" from "matches nothing" (L-2 table).
- **Counts.** `Prefer: count=exact` on the hidden needle gives `Content-Range: */0` for the Account Manager. The counts follow the visible rows only: `0-10/11` for both the Account Manager and the Founder on "test" at a limit of 10, and `*/0` for the exited person.
- **Error text.** Errors never carry row values.

**Through the API** (57 REST probes, test JWTs minted with `sec-p1t03/mint.cjs`):

| # | Probe | Result |
|---|---|---|
| 1-4 | publishable key or anon apikey only, anon JWT, no apikey, GET form as anon | 401, `42501` permission denied |
| 5-7 | wrong signing key, `alg none`, expired token | 401 `PGRST301` / `PGRST301` / `PGRST303` |
| 8 | `service_role` claim | 403, `42501` (EXECUTE revoked) |
| 9 | `role=postgres` claim | 403, "permission denied to set role" |
| 11-13 | unknown sub; no sub; unknown sub with `founder` in app and user metadata | 200 `[]` |
| 14-15 | exited person; person whose `exit_on` has passed | 200 `[]` |
| 16, 19 | Account Manager "mock"; Founder "zzhidden" (controls) | rows in scope |
| 17-18, 20 | Account Manager hidden brand and hidden city; Portal Admin "mock" | `[]` |
| 34 | extra argument | 404 `PGRST202` |
| 35 | 200 kB query | 200 `[]` in 49 ms |
| 41 | `Accept: application/vnd.pgrst.plan+json` | 406 (plans off) |
| 44 | `Content-Profile: private` | 406 |

### 4. XSS and rendering

- The only `dangerouslySetInnerHTML` in `web/src` is the theme script (`app/layout.tsx:32`). There is no `innerHTML`, `eval`, `new Function`, `srcDoc` or `javascript:`.
- Search results render as text in JSX.
- Links from data use a fixed prefix plus `encodeURIComponent` (`search-results.ts:46-52`), opened with `router.push`. Person links use the id, which zod checks as a GUID.

**Hostile rows**, run in a scratch-only Vitest file in my copy, not in the repository. It pushed hostile rows through the real `searchRecords` (with the rpc mocked) and rendered the answer in the real `CommandPalette`:
- labels and details `<img src=x onerror=…><script>…</script>`;
- refs `javascript:window.__pwned=3`, `//evil.example/x`, `..`, `KG-1?thread=1#x` and `https://evil.example`;
- a status of `x"><svg onload=1>`;
- an RTL override in a label.

Results:
- hrefs: `/brands/javascript%3Awindow.__pwned%3D3`, `/brands/%2F%2Fevil.example%2Fx`, `/brands/..`, `/tasks/KG-1%3Fthread%3D1%23x`, `/people/<uuid>` and `/sales/https%3A%2F%2Fevil.example`. All are same-origin; `/brands/..` resolves to `/`.
- The DOM had 0 `img`, 0 `script`, 0 `svg[onload]` and 0 `a[href^=javascript]`. `&lt;img` appeared as text, and `window.__pwned` stayed undefined.
- A click pushed `/brands/javascript%3Awindow.__pwned%3D3`.
- A status that is not an enum value renders no chip.
- An RPC error with `SECRETDETAIL` in its message returned `{"status":"error"}` only.
- Live, the hostile brand came back from REST as plain JSON text (REST 19).

**THEME_SCRIPT** (`components/layout/theme.ts`):
- It is one string constant with no template, `${}`, `<` or `>`.
- It reads only `localStorage` (`kos-theme`, `kos-sidebar`) and `matchMedia`. It compares against fixed values, sets only the `dark` class and the fixed `data-sidebar="collapsed"`, and sits in try/catch.
- `theme.test.ts` pins `sha256-MCV0iKKeyOd3zdfskhxcOmU0a+pQ4Ia2q+8m8YHpgfE=` from the source string.
- I hashed the `<script>` text as rendered in `index.html`, `no-access.html`, `login.html` and `_not-found.html` of the build. All four equal the pinned hash, so a CSP hash taken from the test matches what browsers will hash.

### 5. Redirects

- The new code has one redirect: `redirect("/no-access")`, a fixed path (`(app)/layout.tsx:51`).
- There is no new handling of `next=`, `redirect=` or `?thread=`. `/no-access` reads no query and links only to `/`.
- Sign-out (`UserMenu`, `MobileNav`) posts the existing form to `/auth/signout`, which is unchanged. It answers 303 `/login`, and a cross-site POST is refused (P1-T06a).
- `safeNextPath` and the proxy are unchanged.
- **`isPublicPath`.** `STATIC_FILES` are exact names. `STATIC_IMAGE` is still a pattern for top-level image names (P1-T06a R2-L2, accepted on condition that there is no dynamic route at the root).
  - That condition holds: there are no dynamic segments under `src/app`.
  - It is now pinned by `app-routes.test.ts`, which walks route groups and slots and also refuses dotted folder names.
  - `POST /x.png` with the action header gives 404.

### 6. Information leaks

- **Errors.** `(app)/error.tsx` ignores `error` and renders `ErrorState`, which shows fixed text and Try again.
  - The layout and `/no-access` show their own fixed text for `MeUnavailableError`, whose message holds only a PostgREST code. They rethrow anything else to Next's production error page, which shows only a digest.
  - The rejected cross-site action produced a 500 and logged only the digest.
- **`/no-access`.** It needs a session; signed out, you get 307 to `/login`. It has no email input. For a session with no person it shows one message for both "not linked" and "access ended", so it says nothing about any other address.
- **Console.** The diff adds no `console.*` call.
  - My server log shows two `AuthApiError: Refresh token is not valid` stacks with no token in them. They come from P1-T06a's proxy refresh on my expired-token probe, and that code is unchanged.
  - The shell passes only name, role label, initials and the person's own email to the client (`shell-types.ts`).

### 7. e2e helpers

- `web/e2e/helpers/local-db.ts`: `isLocalDatabase` is identical, character for character, to the hardened guard in `p1-foundation`'s `f1-sign-in.spec.ts`. That includes the R2-L1 checks: `,`, `%`, more than one `@`, `?` and `#`, and `PGHOST`, `PGHOSTADDR` and `PGSERVICE`. Compared by script: 1,050 characters each, identical.
- `psqlCommand` is identical too. `localSql` differs only in reading `E2E_DATABASE_URL` when it is called instead of when the module loads, and it calls the same guard first.
- `local-db.spec.ts` holds the same 4 tests. Diffed against `p1-foundation`, only a trailing blank line differs.
- Every SQL statement in `shell.spec.ts` goes through `localSql`, with values passed as psql variables. For the Auth URL, see L-3.

### 8. Keys

- `git grep -nE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|sb_secret_[A-Za-z0-9]|SERVICE_ROLE|SUPABASE_SECRET|eyJhbGci" db643ec -- web`: no match.
- `git log -p db643ec -- web`, added lines matching key shapes: 0.
- In the added lines of the diff, the only matches are the migration's `revoke … service_role` and its pgTAP check, plus the build report quoting the CI guard.
- **CI-like build** (Supabase env unset), all of `.next`:
  - client chunks hold only supabase-js's prefix check `startsWith("sb_secret_")` and no `process.env.*`;
  - `service_role`, `SUPABASE_SECRET_KEY` and `JWT_SECRET` appear only in library doc comments inside server `.map` files.
- The build with env set has only the publishable key, which is public by design.
- **Dependencies.** No change: the `git diff` of `package.json`, `pnpm-lock.yaml` and `next.config.ts` is empty. I did not run `pnpm audit` (it is remote).

## Notes (no action needed for P1-T08)

- `searchQuerySchema` lets a NUL through; PostgREST answers `400 22P05` and the palette shows its error message. Stripping control characters in the schema would save the round trip.
- A slug of `..` gives `/brands/..`, which resolves to `/`. This is harmless, but brand slug validation (P2) should refuse dot segments.
- The palette's 200 ms wait and 2-character minimum are client-side only. See L-2.

## How I tested

- **Web.**
  - My own copy: `git archive db643ec web spec/schema.json supabase | tar -x` into `scratchpad/sec-p1t08`, then `pnpm install --offline --frozen-lockfile`. I never built in another worktree.
  - Build 1, CI-like: Supabase env unset, `CI=1`, `next build`, exit 0. The routes are `◐ /`, `◐ /login`, `○ /login/test`, `◐ /no-access` and `ƒ /auth/*`.
  - Build 2 had the local URL and publishable key; only their lengths were printed. Then `next start -p 3218 -H 127.0.0.1` with the test sign-in off.
  - Unit tests: `pnpm exec vitest run` on `search-action`, `app-layout`, `theme`, `no-access/page`, `app-routes`, `auth/me` and `supabase/routes`. 7 files, 139 tests passed.
  - Plus my scratch-only probe file, 3 tests passed.
- **Database lock.** "security-reviewer P1-T08", held from 19:06:23Z to 19:16:58Z, about 10.5 minutes: the timing benchmark took longer than planned. Every database and API command ran through `dblock.sh run <token>`. In that time I ran:
  - `supabase db reset` from this worktree, at HEAD `61b365b` (no `supabase/` change since `db643ec`);
  - the SQL probes, in one transaction, rolled back;
  - the committed probe setup: people linked to fake auth ids, one exited, one with `exit_on` passed, a hidden brand, four Google-shaped `auth.users` rows;
  - the REST and Server Action probes;
  - the same again after a second `db reset`, for the corrected SQL file and the extra probes;
  - a final `supabase db reset`. After it: `linked=0`, `probe_users=0`, `probe_brands=0`, `search_fn=1`.
  - The stack was never stopped or started, and the test sign-in hook config was not needed.
- **Tokens.**
  - Minted HS256 with the local JWT secret, held in shell variables only and never printed.
  - Session cookies were built in the `@supabase/ssr` format (`sb-127-auth-token=base64-…`).
  - GoTrue `/auth/v1/user` returned 200 for the probe accounts and 403 for a sub with no account.
- **Safety.** No key, token or `.env` content appears in any output or in this report. Nothing remote was touched. No commits, and no edits to code or tests. My only write in the repository is this file.

PASS

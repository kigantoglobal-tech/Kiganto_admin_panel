# P1-T27 security review (first review): staging on Netlify's free plan

Reviewer: security. Worktree `admin_panel-p1-t27`, branch p1-t27, head **9d8f945**, diff `origin/p1-foundation...HEAD`. I changed nothing in the tree except this report. No deploy, account, commit or `.env*` read. The only network reads were three public Netlify documentation pages. There is no SQL change, so no kdb.

## Verdict

No High findings. One Medium (an unrecognised host fails open), which nothing deployed today can reach. It should be fixed in this task because it is a few lines, and it must be fixed before the production host is chosen (P5-T06). Seven Lows. **PASS.**

## Findings

### M-1 (Medium): an unrecognised host is treated as a local machine
- **The problem.** `hosting.ts` says "Fail closed: anything that looks like a host counts as hosted". It knows only Vercel and Netlify. Anything else is `none`, which means local. My probe, with `KIGANTO_TEST_SIGN_IN=on` and the import override set:

```
cloudflare pages | host=none | testSignIn=true | import=http://127.0.0.1:9/import | secureWhenProtoSaysHttp=false
vps/container | host=none | testSignIn=true | import=http://127.0.0.1:9/import | secureWhenProtoSaysHttp=false
render | host=none | testSignIn=true | import=http://127.0.0.1:9/import | secureWhenProtoSaysHttp=false
cloud run | host=none | testSignIn=true | import=http://127.0.0.1:9/import | secureWhenProtoSaysHttp=false
netlify fn | host=netlify | testSignIn=false | import=https://abcdefghijklmnopqrst.supabase.co/functions/v1/import | secureWhenProtoSaysHttp=true
vercel prod | host=vercel | testSignIn=false | import=https://abcdefghijklmnopqrst.supabase.co/functions/v1/import | secureWhenProtoSaysHttp=true
```

- **Why it is not High.**
  - Someone must also set `KIGANTO_TEST_SIGN_IN=on` or the override on that host.
  - The override accepts only loopback http, so it cannot send a token off the machine.
  - Hosted staging pins the email provider off (`staging-settings.mjs`), and the database hook refuses test accounts in production.
  - Cookies are still Secure whenever the proxy reports https. A visitor who forges the header only downgrades their own cookie.
- **Client IP is safe there:** nothing is forwarded, so the audit log shows the server's address.
- **Fix.** Ask for proof of "local" instead of a list of hosts. `NEXT_PUBLIC_SUPABASE_URL` is fixed at build time: require its host to be `127.0.0.1` or `localhost` for both the test sign-in and the import override, and force Secure cookies when it is not. Keep the host checks as the second layer. This also closes the Vercel preview case, which the page text ("local development and CI only") already says is off. Add a test with no host signal and a `https://….supabase.co` URL. Correct the "fail closed" comment.

### L-1 (Low): giving up the `netlify.app` name lets someone else catch sign-ins
- `<name>.netlify.app` is first come, first served. If the project is renamed, deleted or moved while Supabase's site URL still names the old host, a stranger can claim it. Their page can start a Google sign-in that returns to their host, and a staff member who follows it hands over a staging session.
- docs/11 step 9.5 tells the reader to change the project name when addresses differ, and step 1.3 does not mention this.
- **Fix (doc):** before renaming or deleting the project, turn Google off in Supabase and change the site URL first. Say the same for retiring staging at P5-T06.

### L-2 (Low): Netlify's Next.js adapter is not pinned and runs beside the deploy token
- The CLI is pinned, but the adapter is not. Netlify's docs: "if you don't pin the version, we will automatically update the adapter to the latest version on each project build". It runs in the step that holds `NETLIFY_AUTH_TOKEN`.
- `env -u NETLIFY_AUTH_TOKEN` keeps the token out of `next build`'s environment, but it is not a boundary: the parent process on the same runner still holds it, and a hostile dependency could read it there (same class as P1-T23 R2-I2).
- The token reaches the whole Netlify account. docs/11 step 2.8 says so, and requires an account that holds staging only, with a 90-day expiry. That limits the damage to staging.
- **Fix:** pin `@netlify/plugin-nextjs` in `web/package.json` and `netlify.toml`, or record the choice. For production, build and publish in separate jobs.

### L-3 (Low): the repository is now public, and the texts still say private
- `deploy-staging.yml` lines 18-19, docs/11 step 4 and docs/07 say GitHub Free gives no environments or branch protection "for private repositories". On a public repository both are free.
- **Fix:** use them now. Protect `staging` (pull request plus green CI), and put the six secrets in a `staging` environment limited to that branch, with a required reviewer. Then a person with write access cannot read them from a workflow on another branch. In the Actions settings, require approval for workflows from outside contributors.
- Action logs are public too. I read what the deploy prints: setting names, "match" or "differs", and the staging address. No secret, email or digest. The Netlify CLI's own output cannot be checked before the first deploy; read that log once.

### L-4 (Low): on Netlify, the security headers do not cover every response
- `next.config.ts` says "every response Next.js serves". That holds for `next start`, where the headers rule matches `/:path*`, and the new e2e checks a page and a redirect there.
- On Netlify, the docs say "Headers and redirects are evaluated after middleware, differing from stand-alone Next.js behavior", and the proxy is an edge function. So the proxy's own redirects and its `/login/test` 404 may carry none of them. Files served straight from the CDN (`sw.js`, the manifest, `/_next/static`) may not either.
- The impact is small: a redirect or a plain-text 404 cannot usefully be framed. The smoke script checks only `/login`.
- **Fix:** set the headers in the proxy's own responses, or correct the comment. Have the smoke script print the headers of one redirect and of `/sw.js` as a WARN.

### L-5 (Low): the forged-address case on Netlify is unproven, and the live check skips it
- The code takes `x-nf-client-connection-ip` only on Netlify, only in serverless functions, as one address. No other header is read.
- That Netlify overwrites a browser-sent copy is not documented; the code comment says so honestly. docs/11 step 11.5 tests only the honest case.
- **What a wrong address affects:** the `sign_in` row's IP in the audit log, and which address Supabase Auth counts for its per-address limits. No ban, role or RLS decision uses an IP. A forger could only misstate their own sign-in or spread their own attempts, which they can already do by calling Auth directly with the public key.
- **Fix (doc):** in step 11.5, sign in once more with a browser extension sending `x-nf-client-connection-ip: 203.0.113.9`, and confirm the audit row does not show it.

### L-6 (Low): a public site can be exhausted by a stranger
- Anyone can spend the 300 monthly credits with traffic; staging then stops until the next month. docs/11 explains the pause, but not that a stranger can cause it.
- The shared Supabase Auth limits can also be used up by anyone with the publishable key. P1-T06 L-6 allowed either a login wall or no exposed test sign-in; the second now holds.
- On Netlify the proxy forwards no address, so all session refreshes reach Auth from Netlify's own addresses and share a limit. That is fine for a few staging users. Do not carry it to production without a check.

### L-7 (Low): old deploys may stay reachable
- Each publish also gets a permanent address (`<deploy id>--<name>.netlify.app`) whose content "never changes". Whether these are public once production deploys are public is not stated in the pages I read. If they are, a fixed web bug stays reachable in the old copy.
- Database access rules still apply, and sign-in does not return to those hosts: the allow-list names only the exact staging host.
- **Fix (doc):** after a security fix, delete older deploys. Check once in a private window whether a permalink opens.

### Info
- **I-1.** The Content-Security-Policy is only `frame-ancestors 'none'`. It stops framing and does nothing against injected scripts, form targets or `<base>` changes. The full policy is P5-T01's, as the comment says. `base-uri 'none'; object-src 'none'; form-action 'self'` could probably be added earlier, after testing the Google redirect.
- **I-2.** `docs/07` §5 still says staging may hold "an anonymised import". docs/11 says fictional data only. Now that the site is public, the second should win. The Founder's real work address is the one exception, entered by hand (step 11.1).
- **I-3.** Actions are pinned by tag, repository-wide and unchanged. `npm install --global netlify-cli@27.33.0` fixes the CLI but not its dependencies; the install step has no secret.

## What was checked and found sound

- **Test sign-in on Netlify and Vercel.** Off on every Netlify context (build, function, edge) and on Vercel production, a missing or unknown `VERCEL_ENV`, or mixed signals. It is checked in the proxy, in the page at build and per request, and in the Server Action. The smoke check fails the deploy if `/login/test` is not 404, and its old allow switch is gone.
- **Import override and cookies.** The override is ignored, and cookies are always Secure, on both hosts in any context.
- **Client IP.** `X-Forwarded-For`, `X-Real-IP`, `Client-IP` and the other host's header are never read. `parseIp` allows only address characters, so header injection is not possible.
- **Workflow triggers.** Only a push to `staging`, or a manual run by someone with write access; every job hangs off the `staging` branch check. There is no `pull_request` or `pull_request_target` trigger here. `ci.yml` runs on fork pull requests with a read-only token and uses no secret.
- **Secrets in the workflow.** All are step-level, none is on a command line, and no `${{ }}` sits inside a `run:` block. The dependency and CLI installs get none.
- **Supabase guards.** Unchanged: this diff touches neither the `ci` nor the `database` job, nor `staging-settings.mjs`. The order is still preflight (must say `staging`), link, dry run, push, functions, then `apply` with its own preflight.
- **docs/11 order.** Google stays off until the hooks exist, and the account count must be 0 first. The site made public in step 2.5 is a placeholder. The project is never connected to GitHub. Only publishable values go on Netlify, and leaving "Contains secret values" unticked is right for them. `env.ts` refuses a secret key at build.
- **What an anonymous visitor reaches:** `/login`, `/auth/callback`, `/auth/signout`, `/no-access` or a redirect to `/login`, static files, and the Supabase API with the public key, which RLS guards.
- **G-05:** CI's key pattern over `web/` finds nothing (exit 1). **G-06:** no token-shaped string in the added lines (exit 1).

## Commands and real output

Run on a scratch `git archive` of 9d8f945, so the worktree was not touched; only the affected folders.

- Vitest (hosting, `lib/supabase`, security headers, login/test, import-api): `Test Files 18 passed (18)`, `Tests 416 passed (416)`.
- `node --test scripts/`: `tests 39`, `pass 39`, `fail 0`.

| # | Mutant | Result |
|---|---|---|
| M1 | `SITE_ID` no longer marks Netlify | killed (cookie not Secure, function not seen as hosted) |
| M2 | the proxy trusts `x-nf-client-connection-ip` | killed, 3 tests failed |
| M3 | mixed host signals no longer "unclear" | killed |
| M4 | the gate removed from the Server Action | killed, 2 tests failed |

Not run: build, e2e and the full unit suite. The build report covers build and units; e2e is CI's. Header behaviour on Netlify (L-4), IP overwriting (L-5) and permalinks (L-7) can only be settled on the first live deploy.

PASS

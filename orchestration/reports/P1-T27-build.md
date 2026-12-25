# P1-T27 build report, round 1

Staging moves from Vercel to Netlify's free plan. First half: commit `a3bdafe`. Second half: uncommitted in this worktree, on top of `46e2243`. No database change. Nothing was deployed, and no Netlify, GitHub or Supabase account was touched.

## Changed files

- **Deploy:** `.github/workflows/deploy-staging.yml`, `web/netlify.toml`
- **Scripts:** `scripts/smoke-app.mjs`, `scripts/smoke-app.test.mjs`, `scripts/staging-settings.test.mjs`, `scripts/README.md`
- **Docs:** `docs/11-staging-setup.md`, `docs/07-architecture.md`, `README.md`, `FILE_STRUCTURE.md`, `QUESTIONS.md`, the redirect comment in `supabase/config.jsonc`
- **Web, comments, wording or test tidying only in this half:** `login/test/gate.ts`, `login/test/page.tsx`, and in `lib/supabase/`: `client-ip.ts`, `client-ip.test.ts`, `cookies.ts`, `proxy.ts`, `routes.ts`, `same-origin.ts`, `same-origin.test.ts`, `server.test.ts`
- **e2e:** `web/e2e/f1-sign-in.spec.ts` (new security headers test)

## What was done

1. **Workflow.** The `web` job installs, then runs `netlify deploy --prod --context production` from `web/` with `netlify-cli@27.33.0`. The `ci` and `database` jobs are byte-identical to before (compared by script).
   - `--build`, named in the handover, is left out: in this CLI version it is the default and prints "will be removed in future versions".
   - The Netlify token is on the check and deploy steps only. `@netlify/build` passes its whole environment to the build command, so `netlify.toml` runs `env -u NETLIFY_AUTH_TOKEN pnpm run build`. This is not a hard boundary: the CLI and Netlify's adapter, in the same step, still hold the token.
2. **Smoke check.** No secret needed. It requires: `/login` 200, that it is the Kiganto OS page, that it does not say sign-in is not set up, `/login/test` 404, five security headers, and no open redirect. The old `SMOKE_TEST_SIGN_IN=on` switch is gone, so nothing can accept a test sign-in on staging.
3. **docs/11** rewritten for Netlify, with a "The Netlify free plan" section. Step headings keep their numbers (a test pins the citations).
4. **same-origin.ts** makes no assumption about Vercel; only its comment changed.

## Found while checking the existing half and the handover

- **"No login wall on the free plan" is not quite right.** New Netlify teams (since 28 July 2026) start projects as **private**, visible to the account owner only on Free. Unless a person makes the project public, the Founder cannot open staging and the smoke check fails. docs/11 step 2.5 covers it.
- **The project is created by dropping a one-file folder, not by importing the repository.** This replaces "keep Git builds stopped": with no Git connection there are no builds to stop, Netlify gets no access to the repository, and **Make public** (offered only after a first production deploy) is available before the first real deploy.
- **300 credits a month, 15 per publish:** at most 20 publishes a month before traffic. The free plan cannot buy more.
- **The function region is confirmed** as Ohio, changeable only on Pro and above.
- **The existing half did not pass `format:check`** (`server.test.ts`) and had two lint warnings. Fixed.

## Netlify facts and sources (read 25 Dec 2026)

| Fact | Source |
|---|---|
| Company use allowed on Free | netlify.com/solutions/web-applications (Netlify's marketing FAQ; not found in the docs, and the legal terms were not successfully checked) |
| Credits, pause at zero | docs.netlify.com, how-credits-work and billing-faq-for-credit-based-plans |
| Private by default, owner only on Free | docs.netlify.com, project-visibility |
| Ohio default, region needs Pro | docs.netlify.com/build/functions/configuration |
| Run-time variables are only URL, SITE_NAME, SITE_ID | docs.netlify.com/build/functions/environment-variables |
| Header rules skip server-rendered pages | docs.netlify.com/manage/routing/headers |
| Edge functions get no Netlify headers | docs.netlify.com/build/edge-functions/api |
| Project ID, token steps, CLI flags | docs.netlify.com CLI guide; cli.netlify.com/commands/deploy; CLI 27.33.0 source |
| Badge cannot be turned off on new Free teams | docs.netlify.com, powered-by-netlify-badge |

## Commands run and real output

```
pnpm typecheck     rc 0
pnpm lint          rc 0, no warnings
pnpm format:check  All matched files use Prettier code style!
pnpm test          Test Files 92 passed (92)   Tests 1331 passed (1331)
pnpm build         build rc 0
node --test scripts/   tests 39  pass 39  fail 0
python spec/spec.py    ok: 113 tables, 1587 columns, ...; no generated file changed
```

The full `pnpm test` run overlapped the last comment, wording and formatting edits. The affected folders were run again on the final tree: 33 files, 735 tests, all passed.

**Mutants (4 of 4 caught)**, over the hosting, client-ip, gate and proxy-client-options tests (baseline 97 passed):

| Mutant | Result |
|---|---|
| Netlify is production only when `CONTEXT` says so | 8 failed |
| `SITE_ID` no longer marks a Netlify function | 11 failed |
| The proxy on Netlify trusts the IP header | 3 failed |
| Client IP falls back to `X-Forwarded-For` | 1 failed |

**Real server, `next start` with `KIGANTO_TEST_SIGN_IN=on`, checked with the smoke script's `checkApp`:**

- no host signal: `/login/test` answered 200 and the smoke check failed on that line only, as it should;
- same build with `SITE_ID` set, as in a Netlify function: `/login/test` answered 404 and every check passed.

**Netlify build with the pinned CLI, `netlify build --offline --context production`, no account:**

- Windows: `next build` passed, then the adapter failed with `EPERM ... symlink` (Windows does not let this user create symlinks). The deploy runs on Linux.
- Linux container (`node:26`): found `web/netlify.toml` and the Next.js adapter 5.16.13 by itself, `TOKEN_IN_BUILD=absent`, `next build` passed, the server function was packaged (`nodejs26.x`) and the edge function for the proxy was generated. It then **exited 2 at edge function bundling, on purpose**: that step needs Deno, which we do not download, so a stub stood in. **Edge bundling and upload are therefore untested** until the first deploy.

Not run: e2e (CI only; the changed spec is typechecked and linted) and pgTAP (no SQL change).

## Acceptance criteria

| Criterion | Evidence |
|---|---|
| Unit tests per host | `hosting`, `client-ip`, `cookies`, `gate`, `import-api`, `proxy`, `server` tests |
| Test sign-in can never run in production on either host | gate tests, mutants 1 and 2, the live server run |
| A forged `X-Forwarded-For` is never trusted | client-ip tests, mutant 4 |
| CI green | **Not yet:** needs the draft pull request |
| Checklist a person can follow | Written from Netlify's docs, not by clicking through the screens. Netlify is mid-redesign, so labels may differ; both sets are given |

## TODO(Q-xx) defaults used

None. Q-04 and Q-31 in QUESTIONS.md gained a note. Q-04's "Founder as second owner" is not possible on Netlify Free (one seat).

## Files outside the listed write paths, and why

- `web/next.config.ts`, `web/src/security-headers.test.ts`: headers must come from Next.js, because Netlify's rules miss server-rendered pages.
- `web/src/lib/hosting.ts` and its test: the one host-neutral flag the task asks for.
- `web/src/lib/supabase/proxy.ts`, `server.ts` and their tests: they call the client IP and cookie helpers.
- `web/src/lib/supabase/routes.ts`, `same-origin.ts` and its test: comments and one test title.
- `web/.gitignore`: ignores `.netlify`.
- `web/e2e/f1-sign-in.spec.ts`: a test, covering the new headers.

**Proposed for `CLAUDE.md`** (not edited), last sentence of the first paragraph: "It is built on Supabase (Postgres, Auth, Realtime, Edge Functions, Cron) and Next.js (staging on Netlify's free plan; the production host is chosen before go-live, P5-T06)."

## For the reviewers

- Netlify does not document that it overwrites a client-sent `x-nf-client-connection-ip`. Its own function runtime fills `context.ip` from that header, and staff call it the guaranteed one. If it could be forged, a person could misstate the address on their own sign-in; the value is advisory. docs/11 step 11.5 checks only the honest case.
- The Netlify token reaches the whole Netlify account, so that account must hold staging only. docs/11 step 2.8 says so.
- Staging being public exposes the sign-in page and the shared Supabase Auth rate limit to anyone (P1-T06 security L-6 relied on Vercel's login wall).

## Round 2 (fixes after the first security and QA reviews)

| Finding | What changed |
|---|---|
| Sec M-1 | `lib/hosting.ts`: new `runsLocally()`, true only when `NEXT_PUBLIC_SUPABASE_URL` is on `127.0.0.1` or `localhost` **and** no known host signal is set. The test sign-in, the import override and non-Secure cookies all need it. An unset or malformed URL is not local. It replaces `onHostedDeploy` and `mayBeHostedProduction`, which nothing uses now. The test sign-in is therefore off on Vercel preview too. Tests cover an unknown host, a container and a VPS |
| QA Q-1 | docs/11 step 9.5: a table of what is live after each job fails and what to do; workflow header |
| QA Q-2 | The `web` job checks `STAGING_SUPABASE_PUBLISHABLE_KEY` before publishing |
| QA Q-3, Q-4, Q-5 | docs/11 steps 9.5, 2.6 and 2.3 |
| Sec L-1 | docs/11 step 1.3: never rename or delete the project while Supabase points at it, with the order; repeated for retiring staging |
| Sec L-2 | Adapter pinned: `@netlify/plugin-nextjs` 5.16.13 (exact) in `web/package.json` and `[[plugins]]` in `netlify.toml`. **New dev dependency (G-18):** Netlify's documented way to pin it. It has no dependencies of its own. Netlify advises against pinning, so it must be updated together with Next.js |
| Sec L-3 | The three deploy jobs use a `staging` environment that holds the six secrets, open to the `staging` branch only. docs/11 steps 4 and 9.6 set it up, with branch rules for `main` and `staging` and approval for outside contributors. docs/07 and the workflow comments corrected, with what is lost if the repository goes private on Free |
| Sec L-4 | The smoke check looks for the headers on `/brands` (proxy redirect), `/auth/no-such-page` (404) and `/sw.js`: a WARN naming docs/11 step 9, never a failure. `next.config.ts` comment corrected |
| Sec L-5 | docs/11 step 11.5: the forged-header test |
| Sec L-6, L-7 | One line each in "The Netlify free plan" |
| Sec I-2 | docs/07 §5: staging holds fictional data only |

**`p1-foundation` is not protected, on purpose.** Reviewed merges and log entries are pushed straight to it, and a pull request rule would stop that. Nothing pushes to `main` now, and `staging` will change only by pull request.

**The `database` job** gained one line, `environment: staging`. Its steps and guards are unchanged.

**Effects to know:** a local web app pointed at a hosted Supabase, or opened by a LAN address, now gets Secure cookies and no test sign-in. Sign-in over plain http on a LAN address will not work.

### Checks

One after the other: typecheck rc 0; lint rc 0; format:check rc 0; `pnpm test` 92 files, 1361 passed; build rc 0. `node --test scripts/`: 40 pass, 0 fail. `spec.py`: ok, no generated file changed.

Mutants, all caught:

| Mutant | Failed tests |
|---|---|
| Supabase URL proof dropped | 33 |
| Known-host layer dropped | 48 |
| Gate ignores `runsLocally` | 24 |
| Import override ignores `runsLocally` | 15 |

Not run: e2e (CI only), pgTAP (no SQL change). The GitHub screens were described from GitHub's documentation, not clicked through.

**Netlify build with the pinned adapter** (`netlify build --offline --context production`, CLI 27.33.0, one Linux container, removed): the adapter came from our config (`origin: config`, one entry), `next build` and function packaging passed. As in round 1 it then exited 2 at edge function bundling, on purpose (Deno is stubbed). Edge bundling and upload stay untested until the first deploy.

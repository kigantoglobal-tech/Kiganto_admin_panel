# P1-T27 QA (first review): staging on Netlify's free plan

Reviewer: QA. Branch p1-t27, head 9d8f945, diffed against `origin/p1-foundation`. Nothing remote was run: no deploy, no account, no `.env*` file. There is no database change, so no kdb. The security review is separate.

## Verdict

The code, workflow order, names and Netlify facts check out, and no test was weakened. The verdict is **FAIL** because of the human-facing part. Q-1 is the reason: a failed web deploy leaves the staging database ahead of the app, and no page says so. Q-2 to Q-4 are small wording fixes for the same round. No server code change is needed.

## Findings

| # | Severity | Finding | Fix |
|---|---|---|---|
| Q-1 | Medium | **What a half-finished deploy leaves behind is not stated.** The order is `database`, `web`, `verify`. If `web` fails, the migrations, edge functions and Auth settings are already live and the old app keeps running against the new schema. `verify` is skipped, so the settings check does not run either. If `verify` fails, the new version is already public. The free plan makes this likelier: with no credits left, `database` still succeeds and only the publish fails. Neither docs/11 step 9.5 nor the workflow header mentions it. | In step 9.5 say: a failure in "Migrate..." means the app is unchanged, but some migrations may be applied; a failure in "Deploy web/" means the database is new and the app is old, so fix the cause and use **Re-run failed jobs**, and do not undo the database; a failure in "Smoke checks" means the new version is already live. Add one line to the workflow header. |
| Q-2 | Low | **A missing `STAGING_SUPABASE_PUBLISHABLE_KEY` is found only after publishing, under another name.** No "Every setting this job needs" step checks it. Both smoke scripts then stop with "set ... SMOKE_SUPABASE_ANON_KEY", a name that is not in docs/11, with no step number. Step 9.5 promises "Not set: ...". The gap is from P1-T23, but this person will meet it. | Check it in the `database` or `web` settings step (names only), citing step 4. |
| Q-3 | Low | **A wrong address is explained in the wrong bullet.** If `STAGING_APP_ORIGIN` names an address with no project, `/login` should answer 404 (inferred, not tested). Step 9.5 says any number but 200 means private or out of credits. The smoke message does name the third cause, but cites only step 2, not step 4.3 where the variable is set. | Add "or the address in `STAGING_APP_ORIGIN` is wrong (steps 1 and 4.3)" to that bullet. |
| Q-4 | Low | **The optional push key contradicts step 6.2.** Step 2.6 offers `NEXT_PUBLIC_VAPID_PUBLIC_KEY` "if push should work on staging". Step 6.2 forbids `LIVE_CALLS`, without which every push is off (`supabase/functions/_shared/config.ts`). The page also never says where the key comes from, or names the three function secrets push needs. The line is carried over from the Vercel version. | Remove the line, or say "leave it out: push is mocked on staging". |
| Q-5 | Info | In the new Netlify experience (most new accounts since 18 Nov 2026), files dropped into the home page's prompt box publish nothing. Step 2.3 links straight to `/drop`, which avoids this. | Optional: one warning sentence. |

## Acceptance criteria

| Criterion | Result |
|---|---|
| Unit tests per host (Netlify, Vercel, local) | Met: `hosting`, `client-ip`, `cookies`, `gate`, `import-api`, `proxy`, `server` tests |
| Test sign-in can never run in production on either host | Met in tests: refused on Vercel production or an unknown `VERCEL_ENV`, on every Netlify build, function and edge function, and when signals conflict. The smoke check requires 404, with no switch |
| Forged `X-Forwarded-For` never trusted | Met: tests on both hosts, server and proxy |
| CI green | Not seen; the verdict assumes it |
| Checklist a person can follow on the free plan | Not yet: Q-1 to Q-4 |

## Names traced (docs/11, workflow, scripts)

| Name | Source | Destination | Read by |
|---|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | 3.1 | GitHub secret | database, verify |
| `STAGING_DB_PASSWORD` | 3.2 | GitHub secret | database, as `SUPABASE_DB_PASSWORD` |
| `STAGING_PROJECT_REF` | 3.3 | GitHub secret | database, verify |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | 3.4 | GitHub secret | verify, as `SMOKE_SUPABASE_ANON_KEY` (Q-2) |
| `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID` | 2.8, 2.7 | GitHub secrets | web |
| `STAGING_APP_ORIGIN` | 1 | GitHub variable (4.3) | database, web, verify (also as `SMOKE_APP_ORIGIN`) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 3.3, 3.4 | Netlify (2.6) | the web build |
| `APP_URL`, `CRON_SECRET` | 1, 6 | Edge Function secrets | functions, settings check |
| `kiganto_functions_url`, `kiganto_cron_secret` | 3.3, 6 | Vault (7) | settings check |

Six secrets and one variable, as step 4 says. The order works: step 2.6 needs values from step 3, and the page says so twice. The docs/10 steps it cites (7.4, 7.5, 8.6, 8.8) exist.

## Workflow

- `needs` runs `ci`, `database`, `web`, `verify` in that order, so a failure stops the later jobs. Preflight refuses before any change. A deploy is never cancelled half way.
- Each smoke step runs even if an earlier one failed, so one run lists every problem.
- Not tested: that `netlify deploy` exits non-zero on failure, and Netlify's edge function bundling and upload (the builder says the same). The first deploy shows both.

## Netlify claims (read 25 Dec 2026)

| Claim | Result |
|---|---|
| New projects private; owner only on Free; no password option on Free | Confirmed |
| **Make public** needs a successful production deploy | Confirmed. That a dropped folder counts as one is **not confirmed**; the Drop pages do not say |
| 300 credits, 15 per publish, 20 per GB, 10 per GB-hour, 2 per 10,000 requests; failed deploys free; no top-up; pause at zero; emails at 50, 75, 90 and 100% | Confirmed |
| `--prod`, `--context`, `--message`; Project ID = App ID = `NETLIFY_SITE_ID`; token steps; password reset cancels tokens | Confirmed. The User settings menu path in the new experience is **not confirmed** |
| Build is the CLI's default, `--build` deprecated | Consistent with the docs (only `--no-build` is listed); the deprecation is **not confirmed** by me |
| Ohio by default; region needs Pro | Confirmed |
| Only `URL`, `SITE_NAME`, `SITE_ID` at run time | Confirmed |
| Badge locked on for Free teams made since 30 Oct 2026 | Confirmed |
| Company use allowed | Confirmed on Netlify's marketing FAQ only; I did not check the legal terms |
| "Who can see it", "Name and address", `Ctrl`+`K` in the new experience | Confirmed |

## Leftovers, links and tests

- No Vercel instruction is left in docs/11, docs/07, README or the scripts. What remains is Vercel as a possible production host and the clean-up note for old secrets. `web/vercel.json` is kept on purpose.
- For the coordinator (files the builder may not edit): `CLAUDE.md` line 3 still says "Next.js on Vercel", and the BUILD_PLAN rows P1-T23 and P5-T06 still name Vercel. P1-T23's "behind Vercel deployment protection" no longer holds.
- No broken relative links; the six Netlify links in docs/11 and docs/07 answer 200. Step citations are pinned by a test.
- Tests: the removed assertions were replaced by per-host versions at least as strict. The smoke "public app fails" test is gone because staging is now public by decision. The switch that allowed the test sign-in is gone too.

## Commands run

```
pnpm typecheck      rc 0
pnpm lint           rc 0, no warnings
pnpm format:check   rc 0
pnpm test           rc 0   Tests 1331 passed (1331)
pnpm build          rc 0
node --test scripts/   tests 39  pass 39  fail 0
python spec/spec.py    ok: 113 tables, 1587 columns, ...; no file changed
```

Mutants, on a scratch copy (baseline 39 pass), 4 of 4 caught, one failing test each: smoke accepts a 307 from `/login/test`; smoke accepts a redirect to another host; smoke accepts the "not set up" page; the workflow cites the wrong docs/11 step.

Not run: e2e (CI only) and pgTAP (no SQL change).

FAIL

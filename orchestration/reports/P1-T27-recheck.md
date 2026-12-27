# P1-T27 re-check (round 2): security and QA combined

Branch p1-t27, head 4e7f32d (round 2 commit c526ff3). I changed nothing except this report. No deploy, account, commit or `.env*` read. The only network read was one public GitHub documentation page. There is no database change, so no kdb.

## Verdict

All 13 findings from the first reviews are closed, and there is no security finding. The verdict is **FAIL** for one new documentation problem, R-1: the last step of docs/11 cannot be done as written. The fix is a few lines in docs/11, with no code change. A read of the changed lines is enough to close it.

## New finding

### R-1 (Medium, docs/11): the "Run workflow" button will not be there
- GitHub offers a manual run only for a workflow file on the default branch: "To trigger the `workflow_dispatch` event, your workflow must be in the default branch" ([source](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)).
- The default branch is `main` (`origin/HEAD`, as recorded in this clone). `origin/main` is ac15442, the design package only: `git ls-tree` finds no `.github/` and no docs/11 there. Nothing in docs/11 brings the workflow to `main`.
- **What breaks:**
  - Step 12, the ban check, cannot be started at all.
  - Step 9.5, "inserted before the last migration": the `include_all` run cannot be started, so that deploy stays stuck.
  - Step 1.3, "re-run the deploy" after a rename, relies on an old run. GitHub keeps re-runs for a limited time, and once `staging` is protected a manual run is the only other way without a new merge.
- The first deploy itself works: it starts from the push to `staging`.
- The gap dates from P1-T23, and the first reviews missed it.
- **Fix:** add a step before 9.2, after the `main` rule of step 4.5: open a pull request from `p1-foundation` into `main`, wait for the four checks, merge. A push to `main` runs CI only and deploys nothing. The coordinator should agree to it, because `main` has held only the design package until now. Changing the default branch to `p1-foundation` also works, but then the unprotected branch is the default one.

## First-review findings

| Finding | Result |
|---|---|
| Sec M-1 unknown host treated as local | Closed. `runsLocally()` needs a loopback Supabase address and no host signal; the test sign-in, the import override and the cookie flag all use it |
| Sec L-1 giving up the name | Closed: step 1.3, in the right order (Google off, Supabase address, then rename) |
| Sec L-2 adapter not pinned | Closed, see "Dependency" |
| Sec L-3 public repository | Closed, see "Environment" |
| Sec L-4 headers on other answers | Closed: three WARN probes, and the comment is corrected |
| Sec L-5 forged address | Closed: test added in step 11.5 |
| Sec L-6, L-7 credits, old deploys | Closed: both in "The Netlify free plan" |
| QA Q-1 half-finished deploy | Closed: the table in step 9.5 matches the job order, and the workflow header says it |
| QA Q-2 publishable key found late | Closed: checked in `web` before publishing, under its docs/11 name. The database is already migrated by then, which the table covers |
| QA Q-3, Q-4, Q-5 | Closed: steps 9.5, 2.6 and 2.3 |

## Security

**`runsLocally()`.** I ran 27 addresses through the real file.
- **Refused:** `[::1]`, `[::ffff:127.0.0.1]`, `localhost.evil.com`, `127.0.0.1.evil.com`, `localhost@evil.com`, `127.0.0.1:x@evil.com`, `evil.com\@localhost`, `evil.com#@localhost`, `0.0.0.0`, `127.0.0.2`, `localhost.` with a trailing dot, `ws://`, empty, blank and unset.
- **Accepted, and really this machine:** upper case, `127.1`, `2130706433`, `127.0.0.1.`, and `u:p@localhost`.
- IPv6 loopback and `localhost.` are refused although they are local. That is the safe side: Secure cookies and no test sign-in.
- **Build against run time.** The built-in value wins on the server. A build for a hosted Supabase cannot be made local by a later setting. A build for loopback that is then deployed talks to a loopback Supabase, so it is not usable by staff.
- **Wrongly true on a real host:** only on a server that runs its own Supabase on loopback and also has `KIGANTO_TEST_SIGN_IN=on`. The database hook still refuses test accounts in production. Accepted; keep it in mind if P5-T06 ever chooses self-hosting.
- **Wrongly false in CI:** no. CI passes the address from `supabase status`, which is the local API on 127.0.0.1, and sets no Vercel or Netlify variable. The e2e run itself is CI's to confirm.

**Environment.**
- `database`, `web` and `verify` each name `staging`, so each reads its secrets. `ci` names none and uses none.
- The six secrets and one variable have the same names in docs/11 step 4, the workflow and the scripts.
- **Pull requests from forks cannot reach them.** The deploy workflow has no pull request trigger, GitHub gives fork runs no secrets, and the environment accepts only the `staging` branch, so an edited workflow on another branch is refused too.
- Between steps 4 and 9.6, anyone with write access could push a `staging` branch. That window is short and closes at step 9.6.

**Dependency.** `@netlify/plugin-nextjs` is exactly `5.16.13` in `package.json` and the lockfile, with an integrity hash and no dependencies of its own. The lockfile diff holds only its three entries. `netlify.toml` names it.

## QA: docs/11 from start to end

- Apart from R-1, the order works: step 2.6 says it needs step 3, and Google stays off until step 10.
- **Branch rules do not block later steps.** The `main` rule covers `main` only. `staging` is created in step 9.2, before its rule in 9.6. After that, a pull request from `p1-foundation` into `staging` runs `ci.yml` (it has no branch filter), which reports the four required check names exactly as step 4.5 lists them. Zero required approvals means one person can merge.
- The GitHub and Netlify screens were not clicked through.

## Commands run

- `pnpm typecheck`: rc 0.
- Vitest (hosting, `lib/supabase`, security headers, login/test, imports `_lib`): 22 files, 570 passed.
- `node --test scripts/`: 40 pass, 0 fail.

| Mutant | Result |
|---|---|
| Host check loosened to `startsWith("localhost")` | killed, 1 test failed |
| A passed-in environment ignored in favour of `process.env` | killed, 6 tests failed |

`hosting.ts` was restored and compared equal. Not run: lint, format, build, the full unit suite and e2e (CI). CI on this head was not seen; the verdict assumes it is green.

FAIL

## R-1 closed (coordinator, 2026-12-25)

docs/11 step 9.1 now merges pull requests #2 and #1 into `main` before the first deploy, so **Run workflow** is available for steps 1.3, 9.5 and 12. Checked by reading the changed lines, as this report asked. The reviewer's verdict above is left as written.

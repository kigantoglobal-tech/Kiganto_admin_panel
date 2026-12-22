# P1-T08 build report, round 1

App shell. Built in the worktree `admin_panel-p1-t08` on branch `p1-t08`. The branch was fast-forwarded to p1-foundation `3b4723f` (P1-T03 merged) with `git merge --ff-only p1-foundation`, and `web/src/types/database.ts` was then regenerated. No commit, no push, nothing remote. LOG.md was not written; the coordinator keeps it.

## Changed files

**In the plan's write paths**

| File | What |
|---|---|
| `supabase/migrations/20261222171241_15_search_rpc.sql` | `public.search_records(p_query text, p_limit integer default 5)` returns `(kind, id, ref, label, detail, status)`. Written in SQL, `stable`, **security invoker**, `set search_path = public, pg_temp`. EXECUTE is revoked from public, anon, authenticated and service_role, then granted to `authenticated` only. Brands match on name or slug, tasks on key or title, people on full or display name, leads (opportunities) on code or company name. The query is trimmed and must be 2 to 100 characters. `\`, `%` and `_` are escaped. The per-kind limit is clamped to 1..10 (null gives 5). Results are ordered by kind, then rank (exact, prefix, word prefix, anywhere), then label. Only columns that P1-T03's column grants allow are selected. |
| `web/src/types/database.ts` | Regenerated with `supabase gen types typescript --local` after the T03 merge: +5 lines (`search_records`). |
| `web/src/lib/enums.ts` | Built from the generated `Constants.public.Enums`: `ENUM_VALUES`, `APP_ROLES`, `AppRole`, `isEnumValue`; role labels as in docs/04 §1; sentence-case labels with word and value overrides (for example "Done, to check", "Won't fix", "Meta Ads Manager"); `Tone` and `STATUS_TONES` for every status-like enum; `enumLabel`, `enumTone`, `roleLabel`. |
| `web/src/app/(app)/layout.tsx` | `<Suspense fallback={<ShellSkeleton/>}>` → `SignedInShell`. It calls `await io()`, then `getMe()`. A `null` result redirects to `/no-access`. `MeUnavailableError` shows ErrorState inside `<main>`. Any other error is rethrown to `error.tsx`. Otherwise it renders `navForRole(me.role, { department })` and `AppShell` with name, role label, initials and email only. |
| `web/src/app/no-access/page.tsx`, `page.test.tsx` | `/no-access`. `await io()`, then `getMe()`. Null gives "This account has no access yet" with Sign out. A person gives "You do not have access to that page" with their role, a "Go to home" link and Sign out. An error gives ErrorState. Marked `TODO(P1-T17)` for the request-access panel. |
| `web/src/components/layout/*` | `AppShell` (skip link, `<main id="main">`, Ctrl/⌘+K), `Sidebar` (groups from `nav.ts`, `aria-current`, collapse that is kept per device), `TopBar` (page title, Search button with `aria-keyshortcuts`, ThemeToggle, name and role, UserMenu), `MobileNav` (Home, Inbox, Tasks, Update and a "More" sheet with every page of the role, Settings, theme and Sign out), `CommandPalette` (combobox and listbox, pages filtered on the client, records from the Server Function after 2 letters and a 200 ms pause, stale replies ignored, role=status messages), `search-action.ts` (the `"use server"` Server Function), `search-results.ts` (zod schemas, hrefs, kind labels), `theme.ts` (`THEME_SCRIPT` and theme and sidebar helpers), `ThemeToggle`, `UserMenu`, `ShellSkeleton`, `nav-icons.tsx`, `shell-types.ts`, `testing.ts`. Tests: `Sidebar`, `MobileNav`, `CommandPalette`, `AppShell`, `ThemeToggle`, `theme`, `search-action`, `app-layout`, `app-routes`. |
| `web/src/components/data/*` | `StatusChip` (label and tone from enums.ts, on `bg-card`), `EmptyState`, `NoAccess`, `ErrorState` (role=alert, no technical detail, Try again), and `data-states.test.tsx`. |

**Outside the write paths (approved)**

The coordinator approved these. Items 1 to 6 were in message 1 and items 7 to 9 in message 2.

1. `web/src/app/(app)/page.tsx`: a minimal placeholder home, an h1 "Home" plus an EmptyState, marked "replaced by P1-T19".
2. Removed the P0-T04 placeholder `web/src/app/page.tsx` and `web/src/app/page.test.tsx` with `git rm`. The test moved to `web/src/app/(app)/page.test.tsx`.
3. `web/src/app/(app)/error.tsx`: `<ErrorState retry={retry} />`.
4. `web/e2e/shell.spec.ts`, `web/e2e/helpers/local-db.ts` and `web/e2e/helpers/local-db.spec.ts`.
   - The guard (`isLocalDatabase`) moved byte for byte, together with its 4 tests (the diffs are below).
   - `web/e2e/f1-sign-in.spec.ts` now imports `isLocalDatabase`, `localSql` and `Env` from the helper: +3 −124, no test changed.
5. `web/src/lib/enums.test.ts`.
6. `web/src/lib/nav.ts`: `import { APP_ROLES, type AppRole } from "./enums"; export { APP_ROLES, type AppRole };` replaces the local copy and resolves its TODO. `nav.test.ts` is unchanged and passes.
7. `web/src/app/globals.css`:
   - the docs/09 §1 tokens for day (`:root`) and night (`.dark`), mapped onto the shadcn variables;
   - the extra colours `surface-2`, `tertiary`, `link`, `selected` and `status-*`;
   - the `sidebar-collapsed` custom variant;
   - a reduced-motion rule and a global `:focus-visible` outline. Contrast is checked below.
8. `web/src/app/layout.tsx`: `<head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>` and `suppressHydrationWarning` on `<html>` only.
   - The script is one constant string. It reads only `localStorage` and `matchMedia`, sits in try/catch and interpolates nothing.
   - It is exported as `THEME_SCRIPT` from `web/src/components/layout/theme.ts` (see decision 4).
9. `web/src/app/(auth)/login/page.tsx`: one import and one element, `<ThemeToggle className="fixed top-4 right-4" />`. The P1-T06a and P1-T06 login tests pass (unit and e2e below).

The brief also named these, though they are not in the BUILD_PLAN row:
- `supabase/tests/search/search_rpc.test.sql`;
- this report;
- the screenshots in `orchestration/reports/P1-T08/`.

No new dependency. I used `@base-ui/react` (Dialog, Menu), `lucide-react`, `zod` and `next/cache` `io`, which are all already in the stack.

## What was done (short)

- **Shell.** The shell under `(app)` has:
  - a sidebar from `nav.ts` for the person's role and home department;
  - a top bar and a mobile bottom bar with a "More" sheet;
  - a ⌘K / Ctrl K command palette;
  - a day and night theme with no flash before first paint;
  - NoAccess, ErrorState, EmptyState and StatusChip.
- **Session check.** The session is read only in the layout, in `/no-access` and in the search Server Function. Each calls `getMe()` itself. A null `getMe()` is no access, whatever the token says.
- **Search.** One SECURITY INVOKER RPC, so RLS and P1-T03's column grants decide what each person finds. A pgTAP file pins the function's shape and limits (tests 1 to 32) and a 14-role scope matrix (tests 33 to 102).
- **First e2e run fixes.**
  - Next logged ``Next.js encountered the unstable value `Date.now()` while prerendering`` for `/` and `/no-access`: supabase-js reads the clock while checking the session. `await io()` (next/cache) at the top of both session readers fixes it. Runs 2 to 4 logged 0 such lines.
  - The palette e2e pressed Ctrl+K before hydration. The test now presses it again until the dialog opens.
  - The screenshot helper now waits for open transitions to finish.

## Commands run and real output

Bash PATH as in the brief. Commands run in `web/` unless the line says otherwise.

### Install

```
$ pnpm install --offline --frozen-lockfile
✓ Lockfile passes supply-chain policies
· Lockfile is up to date, resolution step is skipped

Packages awaiting approval:
  @tanstack/react-table  skills

Run "pnpm approve" to review the packages awaiting approval.
Done in 135ms using pnpm v12.30.1
exit=0
```

`package.json` and `pnpm-lock.yaml` are unchanged. The "awaiting approval" notice was already there before this task. I approved nothing.

### Lint, format, typecheck, unit tests, build (final code; build without Supabase env)

Run with `env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY -u KIGANTO_TEST_SIGN_IN NEXT_TELEMETRY_DISABLED=1`, `.next` deleted before and after:

```
$ pnpm lint
$ eslint
exit=0
$ pnpm format:check
$ prettier --check .
Checking formatting...
All matched files use Prettier code style!
exit=0
$ pnpm typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
exit=0
$ pnpm test
$ vitest run
 RUN  v5.1.2 C:/Users/ADMIN/Downloads/admin_panel-p1-t08/web
 Test Files  32 passed (32)
      Tests  506 passed (506)
exit=0
$ pnpm build
$ next build
▲ Next.js 16.5.3 (Turbopack)
- Cache Components enabled
- Partial Prefetching enabled
✓ Compiled successfully in 10.6s
  Finished TypeScript in 10.9s ...
✓ Generating static pages using 3 workers (9/9) in 659ms
Route (app)
┌ ◐ /
├ ○ /_not-found
├ ƒ /auth/callback
├ ƒ /auth/signout
├ ◐ /login
├ ○ /login/test
└ ◐ /no-access
ƒ Proxy (Middleware)
○  (Static)             prerendered as static content
◐  (Partial Prerender)  prerendered as static HTML with dynamic server-streamed content
ƒ  (Dynamic)            server-rendered on demand
exit=0
```

### Spec check (repository root)

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
exit=0
$ git status --porcelain -uall, compared before and after the spec run
diff exit=0 (0 = the spec run changed nothing)
$ git diff --exit-code -- spec supabase/tests/schema docs
exit=0
```

### supabase test db, after the final e2e on the same database (under the lock, from this worktree)

```
supabase/tests/auth/auth_hook.test.sql ............ ok
supabase/tests/helpers/00_search_path.test.sql .... ok
supabase/tests/helpers/01_identity.test.sql ....... ok
supabase/tests/helpers/02_working_time.test.sql ... ok
supabase/tests/helpers/qa_p1t02_probes.test.sql ... ok
supabase/tests/rls/00_rls_guard.test.sql .......... ok
supabase/tests/rls/01_grants.test.sql ............. ok
supabase/tests/rls/02_policy_shape.test.sql ....... ok
supabase/tests/rls/10_org.test.sql ................ ok
supabase/tests/rls/11_clients.test.sql ............ ok
supabase/tests/rls/12_catalogue.test.sql .......... ok
supabase/tests/rls/13_sales.test.sql .............. ok
supabase/tests/rls/14_billing.test.sql ............ ok
supabase/tests/schema/00_spec_columns.test.sql .... ok
supabase/tests/search/search_rpc.test.sql .........
# Failed test 61: "founder finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Failed test 62: "bh finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Failed test 65: "hos finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Failed test 68: "am finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Looks like you failed 4 tests of 102
supabase/tests/seed/seed_shape.test.sql ........... ok
supabase/tests/triggers/audit.test.sql ............ ok
supabase/tests/triggers/qa_p1t05_probes.test.sql .. ok
supabase/tests/search/search_rpc.test.sql       (Wstat: 0 Tests: 102 Failed: 4)
  Failed tests:  61-62, 65, 68
Files=18, Tests=3341, 24 wallclock secs ( 0.68 usr  0.14 sys +  0.52 cusr  0.57 csys =  1.91 CPU)
Result: FAIL
test db exit=1
```

**The search RPC shape and scope test on its own** (`supabase test db supabase/tests/search/search_rpc.test.sql`):

```
# Failed test 61: "founder finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
#         have: not found
#         want: found
# Failed test 62: "bh finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
#         have: not found
#         want: found
# Failed test 65: "hos finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
#         have: not found
#         want: found
# Failed test 68: "am finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
#         have: not found
#         want: found
# Looks like you failed 4 tests of 102
Failed 4/102 subtests
Files=1, Tests=102,  1 wallclock secs
Result: FAIL
```

**What these four failures are.** They are expected and were not weakened.
- `tasks` has RLS on but no policy until P1-T04, so no role can read KG-1017 through a SECURITY INVOKER function.
- Every "does not find" row for the task passes.
- All shape and limit tests (1 to 32) pass, and all brand, person and lead scope rows pass.
- History: on p1-t08 before the T03 merge, 38 of 102 failed (every "finds" row). After the merge only these 4 remain.
- Once P1-T04 is merged into p1-foundation and then into p1-t08, these 4 should pass with no change to the RPC.

### e2e, CI-like (final run, fresh `supabase db reset`)

**Environment.**
- The stack was started from this worktree for the test sign-in hook config (`stack-up.sh`: stop, `start -x studio,imgproxy`, db reset, auth health 200).
- Env names: `CI=1 KIGANTO_TEST_SIGN_IN=on NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY E2E_DATABASE_URL E2E_PSQL E2E_TEST_PASSWORD E2E_SHELL_SCREENSHOTS=orchestration/reports/P1-T08`.
- Values came from `supabase status -o json`. Only their lengths were printed.

```
$ pnpm e2e
  ✓   1 [chromium] › e2e\f1-sign-in.spec.ts:79:3 › the sign-in hook refuses › an unknown person on an allowed domain (119ms)
  ✓   2 [chromium] › e2e\f1-sign-in.spec.ts:73:3 › the sign-in hook refuses › a wrong domain, with the hook's refusal (125ms)
  ✓   3 [chromium] › e2e\f1-sign-in.spec.ts:89:3 › the sign-in hook refuses › an unknown person on the company domain (91ms)
  ✓   4 [chromium] › e2e\f1-sign-in.spec.ts:105:5 › the sign-in hook refuses › the domain edge case asha.test@sub.kigantoglobal.test (98ms)
  ✓   5 [chromium] › e2e\f1-sign-in.spec.ts:105:5 › the sign-in hook refuses › the domain edge case asha.test@kigantoglobal.test.example.com (98ms)
  ✓   6 [chromium] › e2e\f1-sign-in.spec.ts:105:5 › the sign-in hook refuses › the domain edge case asha.test@evilkigantoglobal.test (97ms)
  ✓   8 [chromium] › e2e\f1-sign-in.spec.ts:105:5 › the sign-in hook refuses › the domain edge case asha.test@kigantoglobal.test. (10ms)
  ✓   7 [chromium] › e2e\f1-sign-in.spec.ts:105:5 › the sign-in hook refuses › the domain edge case asha.test+e2e@kigantoglobal.test (137ms)
  -  10 [chromium] › e2e\f1-sign-in.spec.ts:144:3 › the test sign-in › is a 404 page where it is switched off
  ✓   9 [chromium] › e2e\f1-sign-in.spec.ts:118:1 › a refused Google sign-in shows the not-allowed message (712ms)
  ✓  12 [chromium] › e2e\f1-sign-in.spec.ts:174:5 › the test sign-in › where it is switched on › refuses an address that is not on the test domain (570ms)
  ✓  11 [chromium] › e2e\f1-sign-in.spec.ts:157:5 › the test sign-in › where it is switched on › signs a test account in and goes to the deep link (1.1s)
  ✓  13 [chromium] › e2e\f1-sign-in.spec.ts:193:5 › the test sign-in › where it is switched on › gives one plain answer for a wrong password (416ms)
  ✓  14 [chromium] › e2e\f1-sign-in.spec.ts:254:3 › an exited person › loses access within one minute (2.1s)
  ✓  16 [chromium] › e2e\helpers\local-db.spec.ts:8:3 › the local database guard › accepts a plain local URL (1ms)
  ✓  17 [chromium] › e2e\helpers\local-db.spec.ts:15:3 › the local database guard › refuses any query string or fragment (2ms)
  ✓  18 [chromium] › e2e\helpers\local-db.spec.ts:28:3 › the local database guard › refuses other hosts, schemes and connection strings (4ms)
  ✓  19 [chromium] › e2e\helpers\local-db.spec.ts:46:3 › the local database guard › refuses when PGHOST, PGHOSTADDR or PGSERVICE is set (10ms)
  ✓  15 [chromium] › e2e\f1-sign-in.spec.ts:363:3 › a person whose exit_on has passed › loses access after the last working day and gets it back when exit_on moves (4.3s)
  ✓  21 [chromium] › e2e\smoke.spec.ts:21:1 › a signed-out visit to / lands on the sign-in page (316ms)
  ✓  22 [chromium] › e2e\smoke.spec.ts:41:1 › /login is reachable signed out (215ms)
  ✓  23 [chromium] › e2e\smoke.spec.ts:47:1 › a signed-out deep link keeps its path for after sign-in (238ms)
  ✓  24 [chromium] › e2e\smoke.spec.ts:58:1 › the auth callback without a code shows a plain error (310ms)
  ✓  25 [chromium] › e2e\smoke.spec.ts:79:1 › the auth callback with a bad code shows a plain error (238ms)
  ✓  26 [chromium] › e2e\smoke.spec.ts:137:1 › the sign-out form works from a page of the app (503ms)
  ✓  27 [chromium] › e2e\smoke.spec.ts:176:3 › sign-out refuses a form posted from another site (550ms)
  ✓  28 [chromium] › e2e\smoke.spec.ts:176:3 › sign-out refuses a form posted from another port on the same host (275ms)
  ✓  29 [chromium] › e2e\smoke.spec.ts:204:1 › sign-out refuses a POST without Origin or Sec-Fetch-Site (93ms)
  ✓  20 [chromium] › e2e\shell.spec.ts:229:5 › the app shell › a founder sees only their modules (5.8s)
  ✓  30 [chromium] › e2e\shell.spec.ts:229:5 › the app shell › a account_manager sees only their modules (3.3s)
  ✓  31 [chromium] › e2e\shell.spec.ts:229:5 › the app shell › a team_lead sees only their modules (3.3s)
  ✓  32 [chromium] › e2e\shell.spec.ts:229:5 › the app shell › a finance sees only their modules (3.4s)
  ✓  33 [chromium] › e2e\shell.spec.ts:229:5 › the app shell › a portal_admin sees only their modules (3.5s)
  ✓  34 [chromium] › e2e\shell.spec.ts:276:3 › the app shell › the account menu signs out (2.6s)
  ✓  35 [chromium] › e2e\shell.spec.ts:291:5 › the app shell › the command palette › opens with Ctrl+K and lists only the person's pages (2.6s)
  ✓  36 [chromium] › e2e\shell.spec.ts:337:7 › the app shell › the command palette › finds the brands record "Mock Motors" within the Account Manager's scope (3.6s)
  -  37 [chromium] › e2e\shell.spec.ts:337:7 › the app shell › the command palette › finds the tasks record "KG-1017" within the Account Manager's scope
  ✓  38 [chromium] › e2e\shell.spec.ts:337:7 › the app shell › the command palette › finds the people record "Nikhil Test" within the Account Manager's scope (3.6s)
  ✓  39 [chromium] › e2e\shell.spec.ts:363:5 › the app shell › the command palette › does not find a brand outside the person's scope (3.3s)
  2 skipped
  37 passed (1.1m)
e2e exit=0
```

**About the two skipped tests.**
- F1 "is a 404 page where it is switched off" skips because the test sign-in is on.
- The KG-1017 task search skips itself while `pg_policies` has no SELECT or ALL policy on `public.tasks`. It runs, unchanged, once P1-T04 lands.

**Earlier runs, failures included (G-19).**

| Run | Result | Cause and fix |
|---|---|---|
| 1 | 2 failed, 2 flaky, 33 passed | The palette tests pressed Ctrl+K before hydration, so the dialog never opened. Fix: `openPalette()` in the test presses again until the dialog shows, then checks the combobox has focus. The server also logged the `Date.now()` prerender error; fixed with `io()`. |
| 2 | 1 failed, 36 passed | The F1 deep-link test said "That test account and password did not work." It reused the database from run 1, whose test account kept run 1's random `E2E_TEST_PASSWORD`. F1 does not delete its account, so this is not caused by the shell; CI always starts from a fresh database. After a `db reset`, run 3 passed. |
| 3 | 37 passed, 2 skipped | Exit 0. |
| 4 | 37 passed, 2 skipped (above) | Exit 0, after the screenshot helper started waiting for transitions. |

**Cleanup after the final run** (`docker exec … psql` under the lock):

```
linked people: 0
e2e08 identities: 0
shell test accounts: 0
sign_in audit rows: 0
```

### Key guard (repository root)

```
$ git grep --untracked -nE 'SERVICE_ROLE|SUPABASE_SECRET|SERVICE_KEY|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web
exit=1
```

A key-shape scan (`eyJhbGci|sb_publishable_[A-Za-z0-9]|sb_secret_[A-Za-z0-9]|sbp_[a-f0-9]`) over `web`, the migration and `supabase/tests/search` matched only the existing placeholder `"sb_publishable_test-only-value"` in older unit tests (16 lines in 8 files). None of them are in this task's files.

### The guard move is byte for byte (repository root)

```
$ diff <(guard in HEAD f1-sign-in.spec.ts) <(guard in helpers/local-db.ts, "export " removed)
exit=0
$ diff <(4 guard tests in HEAD f1-sign-in.spec.ts) <(helpers/local-db.spec.ts)
exit=0
```

### Contrast (WCAG 2.2 AA), docs/09 §1 tokens as mapped in globals.css

Computed with a small Python script using the WCAG relative-luminance formula.

| Pair | Against | Day | Night | Needs |
|---|---|---|---|---|
| Body text (ink) | bg | 16.69 | 18.03 | 4.5:1 pass |
| Body text (ink) | s1 | 18.19 | 17.03 | 4.5:1 pass |
| Sidebar links (ink2) | s1 | 11.19 | 11.89 | 4.5:1 pass |
| Sidebar links (ink2) | bg | 10.27 | 12.59 | 4.5:1 pass |
| Secondary text (sub, muted-foreground) | bg | 5.53 | 6.63 | 4.5:1 pass |
| Secondary text (sub, muted-foreground) | s1 | 6.02 | 6.27 | 4.5:1 pass |
| Secondary text (sub, muted-foreground) | s2 | 5.67 | 5.93 | 4.5:1 pass |
| Secondary text (sub, muted-foreground) | s3 | 5.28 | 5.55 | 4.5:1 pass |
| Group labels (ter, text-tertiary, 12 px) | bg | 4.57 | 5.53 | 4.5:1 pass |
| Group labels (ter, text-tertiary, 12 px) | s1 | 4.98 | 5.23 | 4.5:1 pass |
| Group labels (ter, text-tertiary, 12 px) | s3 | 4.37 | 4.63 | 4.5:1 FAIL (day) |
| Current nav item, links (acc2 on accs) | accs | 6.88 | 6.98 | 4.5:1 pass |
| Text on accent (white on acc) | acc | 5.88 | 4.97 | 4.5:1 pass |
| Status ok | bg | 4.98 | 7.29 | 4.5:1 pass |
| Status ok | s1 | 5.43 | 6.89 | 4.5:1 pass |
| Status attention | bg | 4.93 | 8.83 | 4.5:1 pass |
| Status attention | s1 | 5.38 | 8.34 | 4.5:1 pass |
| Status critical | bg | 4.39 | 6.13 | 4.5:1 FAIL (day) |
| Status critical | s1 | 4.79 | 5.79 | 4.5:1 pass |
| Status info | bg | 4.94 | 8.67 | 4.5:1 pass |
| Status info | s1 | 5.39 | 8.19 | 4.5:1 pass |
| Focus ring (acc, 2 px, non-text 3:1) | bg | 5.40 | 3.96 | 3:1 pass |
| Focus ring (acc, 2 px, non-text 3:1) | s1 | 5.88 | 3.74 | 3:1 pass |
| Focus ring (acc, 2 px, non-text 3:1) | s2 | 5.53 | 3.54 | 3:1 pass |
| Focus ring (acc, 2 px, non-text 3:1) | s3 | 5.15 | 3.31 | 3:1 pass |

**The two failures, and how the shell avoids them.**
- `ter` on `s3` (day) is 4.37:1. The shell never puts tertiary text on s3: group labels sit on s1 (sidebar) or the card.
- Critical red on the page canvas (day) is 4.39:1. StatusChip therefore has its own `bg-card` (s1) background, where red is 4.79:1.
- Both pairings fail in the docs/09 tokens themselves. See decision 5.

### Screenshots

These are in `orchestration/reports/P1-T08/`, taken by `shell.spec.ts` when `E2E_SHELL_SCREENSHOTS` is set:
- desktop 1280×720: `<role>-desktop.png`;
- mobile 390×844: `<role>-mobile.png`, and `<role>-mobile-more.png` with the More sheet open.

They cover 5 roles: founder, account_manager, team_lead, finance and portal_admin.

## Acceptance criteria: each one with evidence

**1. Each seeded role sees only its modules.**
- Unit, all 14 roles: `Sidebar.test.tsx` uses `it.each(APP_ROLES)`. It renders the sidebar for each role and expects exactly the `navForRole` hrefs, in order. Further tests cover a team lead or employee with a department, and "never shows a Portal Admin business modules".
- `MobileNav.test.tsx` checks that the quick links leave out what the role lacks, and that More lists every page of the role. `app-layout.test.tsx` checks the home department is passed through.
- e2e, 5 roles: founder, account_manager, team_lead, finance and portal_admin, each signed in through the test sign-in and linked to their seeded person.
  - The desktop sidebar hrefs equal `flattenNav(navForRole(role))`, and Home is `aria-current`.
  - The header shows the person's name and role label.
  - At 390×844 the sidebar is hidden, the quick links show, and the More sheet lists the same hrefs plus `/settings`.
  - The palette e2e lists exactly the Portal Admin's page labels and opens "Audit log".

**2. ⌘K finds a brand, a task and a person within scope.**
- pgTAP, scope rows for the 14 seeded roles:
  - brands: Mock Motors and Demo Foods;
  - person: Nikhil Test (all 14 find him);
  - lead: Trial Tea;
  - task: KG-1017, for 13 roles. The team lead is left out on purpose; see decision 2.
- A session with no person finds nothing.
- e2e as the Account Manager (Harish): "Mock Motors" opens `/brands/mock-motors` and "Nikhil Test" opens `/people/a0000000-0000-4000-8000-000000000014`. Both pass. Out of scope, the Portal Admin searching "Mock Motors" sees "Nothing found for “Mock Motors”."
- **Task part: not yet met, waiting on P1-T04.** The 4 pgTAP rows above fail, and the e2e task test skips itself until `public.tasks` has a SELECT policy. Neither needs changing.

**3. Every Server Function and route handler checks the session itself.**
- The only new Server Function is `searchRecords` (`web/src/components/layout/search-action.ts`, `"use server"`). It calls `getMe()` first:
  - `null` returns `{status: "no_access"}` without touching the database;
  - `MeUnavailableError` returns `error` with no detail;
  - otherwise it calls `rpc("search_records")` as the signed-in person.
- `search-action.test.ts` covers this: "checks the session itself: no person, no database call", "answers error, with no detail, when the person cannot be read", "answers error without the database message" and "answers error for rows of an unexpected shape".
- No route handler was added. `find src/app -maxdepth 3 ( -name "*[*" -o -name route.ts )` gives only `auth/callback/route.ts` and `auth/signout/route.ts`, from P1-T06.

**4. Cookies are never read inside "use cache".**
- `grep -rn '"use cache"' src` finds only two comments saying nothing is cached. No `"use cache"` directive exists in `web/src`.
- Session reads happen at request time, behind `<Suspense>` and `await io()`.

**5. A null `getMe()` means no access, whatever the token claims.**
- `app-layout.test.tsx` checks "sends a session without a person to /no-access, whatever the token says" and "shows the error state, not a guessed role, when the person cannot be read".
- `no-access/page.test.tsx` covers the null, person and error cases.
- e2e: every shell test first signs in with a valid token for an unlinked account. It expects `/no-access`, "This account has no access yet" and no Main nav. Only after linking does Home appear.

**6. Writes to tables with hidden columns use `Prefer: return=minimal` and read back through the `*_public` view.**
- The shell makes no writes: `grep -rnE "\.(insert|update|upsert|delete)\(" src/components/layout src/components/data "src/app/(app)" src/app/no-access src/lib/enums.ts` finds only a `Set.delete` in a test helper and a hash `.update` in a test.
- The search RPC selects only columns that `authenticated` may read under P1-T03's column grants. It never uses `select *` on people.

**7. No dynamic route at the app root unless isPublicPath matches exact public file names.**
- `app-routes.test.ts` walks `src/app`, including route groups. It checks "include no dynamic segment while top-level image names are public" and "include no folder named like a file, which the proxy would treat as public".
- The build lists no dynamic segment.

**Definition of done 4 (new UI).**
- Empty, error and no-access states exist: EmptyState, ErrorState and `error.tsx`, NoAccess and `/no-access`.
- Everything is reachable by keyboard: skip link, Ctrl/⌘+K, arrow keys in the palette, Escape, and focus-visible outlines.
- e2e added.
- Thread badges: the shell shows no records except palette results. `ThreadBadge` comes with P1-T10.

## TODO(Q-xx) defaults used

- **Q-22 (brand assets)**, safe default "a neutral palette with a blue accent and the Inter font":
  - the cobalt accent from docs/09 §1 and Inter;
  - a "K" tile with "Company OS" as the mark (prototype header);
  - marked `TODO(Q-22)` in `globals.css`. The Inter TODO in `layout.tsx` was already there.
- **`TODO(P1-T17)`** in `no-access/page.tsx`: the request-access panel (F17) joins that page.

## Notes

- **Missing local tools.**
  - jq is not installed. Keys were loaded from `supabase status -o json` with `python -I`, which exits non-zero when a value is missing or empty (the `jq -er` equivalent). No key was printed: only lengths, and status lines grepped without key text.
  - psql is not installed. `E2E_PSQL` is `docker exec -i supabase_db_kiganto-os psql …`, and `E2E_DATABASE_URL` is the status URL with port 54322 changed to 5432 (the port inside the container). The guard still requires a plain local URL.
- **Database lock.** Every database and stack command ran under the lock through `dblock.sh run`:
  - after taking the lock: stop and start from this worktree (hook config), then db reset;
  - before releasing it: stop, start, db reset and auth health 200 from `admin_panel-p1` (on `p1-foundation`).
  - The lock is released.
- **Shell scope.** The top bar shows `display_name` (for example "Asha T."), falling back to `full_name`. These are left to later tasks:
  - the remarks list button and the NotificationBell (P1-T10, P1-T11);
  - palette actions such as "New task";
  - the access request (P1-T17).
- **Ctrl+K before hydration.** A Ctrl+K pressed in the first moment after load, before hydration, goes to the browser's own shortcut. After hydration the palette takes it.

## Decisions or follow-ups for the coordinator

1. **P1-T04.** After it is merged into p1-foundation, merge p1-foundation into p1-t08 and run `supabase test db` again. Tests 61, 62, 65 and 68 should pass, and the e2e KG-1017 test will run instead of skipping.
2. **The team lead and KG-1017.** Left out of the matrix on purpose. Isha is a member of the brand but not of the account_management department, and docs/04 does not say whether brand membership shows a team lead other departments' tasks. Add the row once P1-T04 decides.
3. **F1 deep-link test.**
   - The test signs an unlinked test account in and expects `/brands?thread=42`. It passes today only because `/brands` has no route yet: its 404 keeps the URL.
   - Once P2-T01 adds `/brands` under `(app)`, the layout will send that unlinked account to `/no-access`, and the test will fail.
   - Fix by linking a person in that test, or by asserting on the redirect before the page renders.
   - Separately, F1 does not delete its test account, so rerunning it on the same database with a new `E2E_TEST_PASSWORD` fails.
4. **P5-T01 wording.**
   - BUILD_PLAN says the theme script is "exported from web/src/app/layout.tsx". A layout file may export only Next's own fields; `next build` refuses others, which I hit with a constant in `(app)/layout.tsx`.
   - The script is therefore `THEME_SCRIPT` in `web/src/components/layout/theme.ts`, used by `app/layout.tsx`.
   - Its CSP hash is `sha256-MCV0iKKeyOd3zdfskhxcOmU0a+pQ4Ia2q+8m8YHpgfE=`. `theme.test.ts` pins it, so a change to the script fails that test until the hash is updated.
5. **Contrast in docs/09 §1 (day theme).**
   - `ter` on `s3` is 4.37:1 and red on `bg` is 4.39:1, both under 4.5:1.
   - The shell avoids both pairings, but later pages could hit them.
   - Either darken the two day tokens slightly or note the forbidden pairings in docs/09.
6. **pnpm notice.** pnpm reports "Packages awaiting approval: @tanstack/react-table skills". This was there before the task, and I approved nothing.

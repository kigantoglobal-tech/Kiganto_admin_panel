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

## Round 1b: contrast (coordinator decision 5)

Round 1 was committed as `db643ec`. This round darkens the two failing day colours so that no colour pairing has to be avoided by hand. It also adds a unit test that measures every pairing from `globals.css`. No commit, no database work. This section replaces the round 1 contrast table and round 1 decision 5.

### What changed

| File | Change |
|---|---|
| `web/src/app/globals.css` | Day `--ter` `#68707f` → `#656d7c`; day `--red` `#d32535` (was `#d92d3a`); night `--ter` `#80889a` → `#81899b`. The comment above `:root` and the focus-ring comment now point to the test. |
| `docs/09-ui-ux-spec.md` (§1 only, approved for this edit) | Status row: day `--red` is now `#d32535`. `--ter` is now `#656d7c` / `#81899b`. The sentence on measured contrast is rewritten. Its old claim, "status colours 4.8 or more (day)", was false for red on the canvas (4.39). It now names the surfaces and gives the lowest ratios, and it points to the test. |
| `web/src/components/layout/theme-contrast.test.ts` (new, in the write paths) | The contrast test, described below. |
| `web/src/components/data/StatusChip.tsx` | Comment only: it no longer cites the 4.39:1 red. The chip keeps its card background so that it looks the same on any surface. |

The theme script did not change. `theme.ts` has no diff, and the hash pin test (`sha256-MCV0iKKeyOd3zdfskhxcOmU0a+pQ4Ia2q+8m8YHpgfE=`) passes.

### The new values

**Method.**
- In OKLCH, I kept chroma and hue and changed only lightness, in steps of 0.001.
- I took the first rounded hex at which every required pairing reaches 4.5:1.
- Ratios were computed from that rounded hex with the WCAG 2.2 formula.

| Token | Before | After | OKLCH before → after (L, C, h) | HSL hue | Lowest ratio before → after |
|---|---|---|---|---|---|
| Day `--ter` | `#68707f` | `#656d7c` | 0.5437, 0.0254, 263.1 → 0.5333, 0.0255, 263.1 | 219.1 → 219.1 | 4.37 → **4.57** (s3, accs) |
| Day `--red` | `#d92d3a` | `#d32535` | 0.5785, 0.2061, 23.2 → 0.5617, 0.2063, 23.2 | 355.5 → 354.5 | 4.20 → **4.50** (4.505, s3 and accs); bg 4.39 → **4.71** |
| Night `--ter` | `#80889a` | `#81899b` | 0.6263, 0.0287, 266.5 → 0.6296, 0.0286, 266.5 | 221.5 → 221.5 | 4.48 → **4.54** (accs) |

**Why night `--ter` changed too.**
- docs/09 §1 puts `--ter` text on `--accs`: the time on the open conversation row, and the count on a filter chip that is on.
- At night that pairing was 4.48:1.
- The coordinator's list of surfaces did not name `--accs`, but with a rule of "every surface it can sit on" the test fails without this change.
- The change is one step per channel (+1, +1, +1). Say if you would rather keep `#80889a` and drop `--accs` from tertiary's surfaces.

### The surfaces covered

| Surface | What sits there |
|---|---|
| `--bg` | Page canvas, and the sidebar at night |
| `--s1` | Cards, popovers, sheets, and the sidebar by day |
| `--s2` | Muted panels and the chat canvas |
| `--s3` | Hover and secondary fills (`bg-accent`, `bg-secondary`) |
| `--accs` | Selected rows, the current nav item, the open conversation row |

### Contrast after the change (from `globals.css`)

All text pairings need 4.5:1; the focus ring needs 3:1.

| Token | Theme | Value | bg | s1 | s2 | s3 | accs |
|---|---|---|---|---|---|---|---|
| Main text (`--ink`) | day | `#111522` | 16.69 | 18.19 | 17.12 | 15.95 | 15.95 |
| Main text (`--ink`) | night | `#f3f5fa` | 18.03 | 17.03 | 16.12 | 15.09 | 14.62 |
| Sidebar links (`--ink2`) | day | `#343b4c` | 10.27 | 11.19 | 10.53 | 9.81 | 9.81 |
| Sidebar links (`--ink2`) | night | `#c9cfdc` | 12.59 | 11.89 | 11.26 | 10.53 | 10.21 |
| Secondary text (`--sub`) | day | `#5b6375` | 5.53 | 6.02 | 5.67 | 5.28 | 5.28 |
| Secondary text (`--sub`) | night | `#8f96a6` | 6.63 | 6.27 | 5.93 | 5.55 | 5.38 |
| Tertiary text (`--ter`) | day | `#656d7c` | 4.78 | 5.21 | 4.90 | 4.57 | 4.57 |
| Tertiary text (`--ter`) | night | `#81899b` | 5.61 | 5.30 | 5.01 | 4.69 | 4.54 |
| Accent text, links (`--acc2`) | day | `#1a3fd1` | 7.20 | 7.85 | 7.39 | 6.88 | 6.88 |
| Accent text, links (`--acc2`) | night | `#8ea8ff` | 8.61 | 8.14 | 7.70 | 7.21 | 6.98 |
| Status ok (`--ok`) | day | `#137a36` | 4.98 | 5.43 | 5.11 | 4.76 | 4.76 |
| Status ok (`--ok`) | night | `#2fb457` | 7.29 | 6.89 | 6.52 | 6.10 | 5.91 |
| Status critical (`--red`) | day | `#d32535` | 4.71 | 5.14 | 4.84 | 4.50 | 4.50 |
| Status critical (`--red`) | night | `#f06060` | 6.13 | 5.79 | 5.48 | 5.13 | 4.97 |
| Status attention (`--orn`) | day | `#a8530a` | 4.93 | 5.38 | 5.06 | 4.71 | 4.71 |
| Status attention (`--orn`) | night | `#f2994a` | 8.83 | 8.34 | 7.90 | 7.39 | 7.16 |
| Status yellow (`--yel`) | day | `#8a6700` | 4.79 | 5.22 | 4.92 | 4.58 | 4.58 |
| Status yellow (`--yel`) | night | `#f2c94c` | 12.40 | 11.71 | 11.08 | 10.37 | 10.05 |
| Status info (`--blu`) | day | `#0a6fae` | 4.94 | 5.39 | 5.07 | 4.72 | 4.72 |
| Status info (`--blu`) | night | `#4eb4fc` | 8.67 | 8.19 | 7.75 | 7.26 | 7.03 |
| Focus ring, 3:1 (`--ring` = `--acc`) | day | `#2451f5` | 5.40 | 5.88 | 5.53 | 5.15 | 5.16 |
| Focus ring, 3:1 (`--ring` = `--acc`) | night | `#3d61f5` | 3.96 | 3.74 | 3.54 | 3.31 | 3.21 |

**Other pairings in the test.**
- White text on the accent: 5.88 (day) and 4.97 (night).
- The sign-in alert's red icon (non-text, 3:1) on its 5 % red tint over the card: 4.76 (day) and 5.51 (night).

### The test (`web/src/components/layout/theme-contrast.test.ts`)

**How it measures.**
- It reads `src/app/globals.css` itself: the custom properties of `:root` (day) and `.dark` (night), following `var(--x)` to the hex.
- It measures every text token (`ink`, `ink2`, `sub`, `ter`, `acc2`, `ok`, `red`, `orn`, `yel`, `blu`) against `bg`, `s1`, `s2`, `s3` and `accs` in both themes.
- It also covers white text on the accent, the focus ring (`--ring`, 3:1) and the alert icon on its tint (3:1). That is 57 pairings per theme, pinned.
- If any pairing is under its threshold, the failure lists every such pairing with its ratio.
- Large text would only need 3:1, but no token is reserved for large text, so all text is held to 4.5:1.

**What else it checks.**
- The contrast function gives the standard WCAG values: black on white is 21:1, and `#767676` on white is 4.54:1.
- docs/09 §1 lists the same day and night values as `globals.css` for every token it names: the table rows, plus the `--ter` sentence.
- The shadcn `destructive` Button variant is used nowhere in `src`, because its red-on-red tint is under 4.5:1 (see the decision below).

**Negative check.** I put the round 1 values back in `globals.css` for one run, then restored the file (sha256 matches):

```
$ (round 1 values put back) pnpm exec vitest run src/components/layout/theme-contrast.test.ts
 FAIL  … > day: every text token reaches 4.5:1, and the focus ring and icons 3:1, on every surface
+   "tertiary text: group labels, times, counts (--ter) on --s3: 4.37 < 4.5",
+   "tertiary text: group labels, times, counts (--ter) on --accs: 4.37 < 4.5",
+   "status text, critical (--red) on --bg: 4.39 < 4.5",
+   "status text, critical (--red) on --s3: 4.20 < 4.5",
+   "status text, critical (--red) on --accs: 4.20 < 4.5",
 FAIL  … > night: every text token reaches 4.5:1, and the focus ring and icons 3:1, on every surface
+   "tertiary text: group labels, times, counts (--ter) on --accs: 4.48 < 4.5",
 FAIL  … > match the docs/09 §1 token table
AssertionError: expected [ 'red', '#d32535', '#f06060' ] to deeply equal [ 'red', '#d92d3a', '#f06060' ]
      Tests  3 failed | 3 passed (6)
exit=1
$ sha256sum -c globals.sha
src/app/globals.css: OK
```

### Commands run and real output (round 1b)

Run in `web/` with `env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY -u KIGANTO_TEST_SIGN_IN NEXT_TELEMETRY_DISABLED=1`, `.next` deleted before and after:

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
 Test Files  33 passed (33)
      Tests  512 passed (512)
exit=0
$ pnpm build
$ next build
▲ Next.js 16.5.3 (Turbopack)
✓ Compiled successfully in 10.6s
Route (app)
┌ ◐ /
├ ○ /_not-found
├ ƒ /auth/callback
├ ƒ /auth/signout
├ ◐ /login
├ ○ /login/test
└ ◐ /no-access
ƒ Proxy (Middleware)
exit=0
```

The contrast test and the theme script test, verbose:

```
 ✓ src/components/layout/theme.test.ts > THEME_SCRIPT > is one fixed string that reads only localStorage and matchMedia (CSP hash, P5-T01) 8ms
 ✓ src/components/layout/theme-contrast.test.ts > theme contrast (WCAG 2.2 AA) > measures as WCAG does 2ms
 ✓ src/components/layout/theme-contrast.test.ts > theme contrast (WCAG 2.2 AA) > reads every token and surface from globals.css in both themes 3ms
 ✓ src/components/layout/theme-contrast.test.ts > theme contrast (WCAG 2.2 AA) > day: every text token reaches 4.5:1, and the focus ring and icons 3:1, on every surface 2ms
 ✓ src/components/layout/theme-contrast.test.ts > theme contrast (WCAG 2.2 AA) > night: every text token reaches 4.5:1, and the focus ring and icons 3:1, on every surface 1ms
 ✓ src/components/layout/theme-contrast.test.ts > theme contrast (WCAG 2.2 AA) > match the docs/09 §1 token table 2ms
 ✓ src/components/layout/theme-contrast.test.ts > theme contrast (WCAG 2.2 AA) > keep the destructive Button variant unused while its tint is under 4.5:1 13ms
```

Spec check, from the repository root:

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
exit=0
```

`git status --porcelain -uall` was the same before and after the spec run.

The four changed files have LF line endings.

### Notes and decisions (round 1b)

1. **The destructive Button variant is not covered by the token change.**
   - `components/ui/button.tsx` is the stock shadcn file, outside the write paths. Its `destructive` variant puts red text on a red tint: 10 % at rest and 20 % on hover by day, 20 % and 30 % at night.
   - With the new red, that text is 4.39:1 on a card and 4.05:1 on the canvas at rest, and 3.72 / 3.44 on hover.
   - No page uses the variant. Rather than leave a rule to remember, the test fails as soon as any file in `src` uses `variant="destructive"`.
   - The first task that needs a destructive button should change the variant, for example to solid red with white text or a lighter tint, and update that guard.
2. **`prototype/index.html` still has the old values.** It is a reference only and is not approved for edits, so I left it.
3. **The round 1 screenshots were not retaken.** This round has no database work. The only visible difference is the sidebar group labels, 3 RGB steps darker. No red appears in those shots.
4. **Write paths.**
   - `globals.css` was already approved (item 7).
   - docs/09 §1 was approved for this edit only: three values and the measurement sentence.
   - The test and the StatusChip comment are inside `web/src/components/{layout,data}/**`.
   - No new dependency.

## Round 2: QA D1, security L-1 and L-3

Round 1b was committed as `61b365b`. The QA and security reports are committed as `871ef43` and `431971f`. This round fixes the QA defect D1 (WCAG 2.5.3) and the security Lows L-1 and L-3. L-2 (search speed) goes to P1-T04p, as decided. No commit.

**Merge first.** As asked, `git merge p1-foundation` ran before any change. It made the merge commit `48d652a` ("Merge branch 'p1-foundation' into p1-t08", parents `431971f` and `d22dbcb`). It brought in P1-T05b: `supabase/migrations/20261222173754_05b_hardening.sql`, `supabase/tests/triggers/audit_hardening.test.sql`, its three reports, BUILD_PLAN.md and LOG.md. There were no conflicts. That merge commit is the only commit I made, and only because the requested command makes one.

### What changed

| File | Change |
|---|---|
| `web/src/components/layout/Sidebar.tsx` | D1. The brand link has no `aria-label` now. It is named by its own text, "Company OS home": the "K" tile stays `aria-hidden`, and the word "home" is `sr-only`. When the sidebar is folded, the words are `sidebar-collapsed:sr-only` instead of hidden, so the folded link keeps the same name. |
| `web/src/components/layout/UserMenu.tsx` | D1. The account button's name now starts with the initials it shows: `"HT, account menu for Harish Test"` (was `"Account menu for Harish Test"`). |
| `web/src/components/layout/TopBar.tsx` | D1. The search button has no `aria-label` now. It is named by its "Search" text, which stays for screen readers (`sr-only`) at mobile widths, where only the icon shows. `aria-keyshortcuts="Control+K Meta+K"` is unchanged. The mobile "K" home link is also named by its content now, "K, Kiganto OS home" (see "A fourth control" below). |
| `web/src/components/layout/CommandPalette.tsx` | D1. The `ShortcutHint` `<kbd>` is `aria-hidden`: the control that shows it carries `aria-keyshortcuts`. L-1: the "no access to records" message is removed, because the search can no longer answer that (see below). |
| `web/src/lib/auth/require-me.ts` (new, in `web/src/lib/auth/` as asked) | L-1. `requireMe()`, described below. |
| `web/src/lib/auth/require-me.test.ts` (new) | L-1. The unit tests and the source scan. |
| `web/src/app/(app)/layout.tsx` | L-1. The layout uses `requireMe()` too, so both share one rule. A `MeUnavailableError` still shows the "could not load your account" `ErrorState`; anything else, the redirect included, is rethrown. |
| `web/src/app/(app)/page.tsx`, `page.test.tsx` | L-1. The home page is `async` and calls `await requireMe()` first. The test mocks it and adds a case: when it redirects, the page renders nothing. |
| `web/src/components/layout/search-action.ts`, `search-results.ts` | L-1. `searchRecords` calls `requireMe()` first, before it even reads the query. The `{ status: "no_access" }` answer is gone from `SearchResponse`, because no caller without a person gets an answer now. |
| `web/src/components/layout/search-action.test.ts`, `CommandPalette.test.tsx`, `app-layout.test.tsx`, `AppShell.test.tsx` | The tests follow: the redirects are expected (`/no-access` with a session, `/login` without), the `no_access` palette case is removed, and AppShell has a new test for the three D1 names. |
| `web/e2e/helpers/local-db.ts`, `local-db.spec.ts` | L-3. `isLocalSupabaseUrl()` and `requireLocalSupabaseUrl()`, with their tests. |
| `web/e2e/shell.spec.ts`, `web/e2e/f1-sign-in.spec.ts` | L-3. Both call `requireLocalSupabaseUrl(SUPABASE_URL)` at load time, and their ready conditions use `isLocalSupabaseUrl`. `shell.spec.ts` also has the new axe test, and its account-menu locator uses the new name. |
| `web/e2e/helpers/axe.ts`, `axe.spec.ts` (new, in `web/e2e/helpers/` as approved) | The axe helper and its self-check. |
| `web/package.json`, `web/pnpm-lock.yaml` | `axe-core` 4.14.1 as a devDependency (Option A). |

### The new dependency: axe-core 4.14.1 (G-18)

**Why.**
- The coordinator asked for an axe check in `shell.spec.ts`.
- `@axe-core/playwright` is not installed. `axe-core` 4.14.1 was already in the lockfile and in `node_modules/.pnpm`, as a dependency of `eslint-plugin-jsx-a11y`, but it was not a direct dependency, so the e2e code could not rely on it.
- Option A was approved: add it at that exact version, offline.
- Nothing new was downloaded or resolved. The helper injects `node_modules/axe-core/axe.min.js` with `page.addScriptTag`.

```
$ pnpm add -D axe-core@4.14.1 --offline

devDependencies:
+ axe-core 4.14.1

✓ Lockfile passes supply-chain policies
· Lockfile is up to date, resolution step is skipped

Packages awaiting approval:
  @tanstack/react-table  skills

Run "pnpm approve" to review the packages awaiting approval.
Done in 17.6s using pnpm v12.30.1
exit=0
```

```
$ pnpm install --frozen-lockfile --offline

✓ Lockfile passes supply-chain policies
· Lockfile is up to date, resolution step is skipped

Packages awaiting approval:
  @tanstack/react-table  skills

Run "pnpm approve" to review the packages awaiting approval.
Done in 153ms using pnpm v12.30.1
exit=0
```

"Packages awaiting approval" is the same notice as in round 1. Nothing was approved, as decided.

The whole diff of the two files. Only the importer entry changed in the lockfile; there is no new `packages:` or `snapshots:` entry.

```
diff --git a/web/package.json b/web/package.json
@@ -41,6 +41,7 @@
     "@types/react": "^19",
     "@types/react-dom": "^19",
     "@vitejs/plugin-react": "^6.3.1",
+    "axe-core": "4.14.1",
     "eslint": "^10",
     "eslint-config-next": "16.5.3",
     "eslint-config-prettier": "^10.2.0",
diff --git a/web/pnpm-lock.yaml b/web/pnpm-lock.yaml
@@ -258,6 +258,9 @@ importers:
       '@vitejs/plugin-react':
         specifier: ^6.3.1
         version: 6.3.1(vite@8.4.5(@types/node@26.6.12)(jiti@2.7.0))
+      axe-core:
+        specifier: 4.14.1
+        version: 4.14.1
       eslint:
         specifier: ^10
         version: 10.17.0(jiti@2.7.0)
```

`git diff --stat` for the two files: `web/package.json | 1 +`, `web/pnpm-lock.yaml | 3 +++`.

### Fix 1: QA D1 (WCAG 2.5.3, Label in Name)

**What axe accepts.** Before changing the markup, I ran axe 4.14.1, with the six WCAG tags, on candidate markups in a scratch Playwright page. The finding that shaped the fix:

- **An `aria-label` does not hide the text inside the element from this rule.** A link with `aria-label="Kiganto OS home"` and `aria-hidden` "K" and "Company OS" spans still fails `label-content-name-mismatch`. axe compares the label with the text drawn on screen, `aria-hidden` or not.
- These pass:
  - a name taken from the content, with the decoration `aria-hidden`;
  - an `aria-label` that contains the visible text;
  - an icon-only button with an `aria-label`.

So each control is either named by its content or has a name that starts with what it shows:

| Control | Shows | Name before | Name now | How |
|---|---|---|---|---|
| Sidebar brand link | "K" tile, "Company OS" | "Kiganto OS home" (`aria-label`) | "Company OS home" | From its content. "K" is `aria-hidden` and " home" is `sr-only`. |
| Account menu button | "HT" | "Account menu for Harish Test" | "HT, account menu for Harish Test" | `aria-label` that starts with the initials. |
| Top-bar search button | "Search", "Ctrl K" | "Search" (`aria-label`) | "Search" | From its content. The hint `<kbd>` is `aria-hidden`; `aria-keyshortcuts` carries the shortcut. At mobile widths the word is `sr-only`, not `hidden`, so the icon-only button keeps the name. |
| Mobile top-bar home link (below `md`) | "K" | "Kiganto OS home" (`aria-label`) | "K, Kiganto OS home" | From its content: a visible "K", then `sr-only` ", Kiganto OS home". |

**A fourth control: the mobile "K" home link.** QA named three controls, and I first left this link as it was. The first e2e run below showed that axe, at 375 px, could not decide `label-content-name-mismatch` on it: "incomplete", "Unable to determine if the visible text is part of the accessible name". It shows a single "K" and was named "Kiganto OS home", which does not contain "K" as a word. Voice control matches words, so this carries the same risk as D1.

A scratch probe of five candidate markups, run with axe 4.14.1 and the six tags:

| Markup | Violations | Incomplete |
|---|---|---|
| `aria-label="Kiganto OS home"`, "K" `aria-hidden` (before) | none | `label-content-name-mismatch` |
| `aria-label="K, Kiganto OS home"`, "K" `aria-hidden` | none | `label-content-name-mismatch` |
| `aria-label="K home"`, "K" `aria-hidden` | none | `label-content-name-mismatch` |
| "K" `aria-hidden` and `sr-only` "Kiganto OS home" | none | none |
| visible "K" and `sr-only` ", Kiganto OS home" (chosen) | none | none |

The last markup is the only one that passes axe and also gives a name that starts with the visible "K" as a word. It matches the account button's "HT, account menu for …". Nothing looks different: the `sr-only` text is absolutely positioned.

**The unit test.** `AppShell.test.tsx` has a new test, "names each control starting with the text it shows (WCAG 2.5.3)". It checks:
- the brand link is named "Company OS home", has no `aria-label`, and its text is "KCompany OS home";
- the mobile home link is named "K, Kiganto OS home", has no `aria-label`, and its text is "K, Kiganto OS home";
- the account button is "HT, account menu for Harish Test" and shows "HT";
- the search button is named "Search", has no `aria-label`, keeps `aria-keyshortcuts="Control+K Meta+K"`, and its `<kbd>` is `aria-hidden`.

A first draft had the space inside the `sr-only` span (`Company OS<span class="sr-only"> home</span>`). The test failed: Testing Library computed "Company OShome". The space now sits before the span.

**The axe helper** (`web/e2e/helpers/axe.ts`):
- injects `axe.min.js` from `node_modules` (`require.resolve("axe-core/axe.min.js")`) with `page.addScriptTag`;
- runs `axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"] } })`;
- `expectNoAxeViolations(page, where)` fails on **any** violation, listing rule, impact, help and the elements;
- axe's "incomplete" results (what it cannot decide alone) do not fail. They are added to the test as an "axe incomplete" annotation and log line, with each element's selector and axe's reason, so they can be listed below;
- the script goes in as an inline `<script>`. Once P5-T01 adds a CSP, tests that run axe need `test.use({ bypassCSP: true })`, which the shell's axe test already sets.

**The self-check** (`web/e2e/helpers/axe.spec.ts`), so the check cannot pass by checking nothing:
- A page with four known violations must give at least `html-has-lang` and `image-alt` (WCAG 2.0 A), `color-contrast` (2.0 AA) and `label-content-name-mismatch` (2.1 A, the D1 rule, with the old brand markup). `expectNoAxeViolations` must reject on that page.
- A clean page must give no violation.

**The shell's axe test** (`shell.spec.ts`, "accessibility" group):
- signs Asha (founder) in, as the other shell tests do, and opens `/`;
- for 1280 × 720 and 375 × 812, by day and by night: sets `colorScheme` with `page.emulateMedia`, reloads, and checks that the `dark` class on `<html>` matches;
- waits for transitions to finish (the screenshot helper's wait, now `settle(page)`), then runs `expectNoAxeViolations`;
- unlinks Asha in `finally`, as every shell test does.

### Fix 2: security L-1, `requireMe()`

**Why.** The `(app)` layout's check does not stop the page under it from rendering. Next renders layouts and pages in parallel, and a page can still reach the RSC payload while the layout redirects. The Next docs say so in `node_modules/next/dist/docs/app/guides/authentication.md`, "Layouts and auth checks". So each page, Server Function and data loader has to check for itself.

**`web/src/lib/auth/require-me.ts`:**

```ts
export const NO_ACCESS_PATH = "/no-access";

export async function requireMe(options: { next?: string } = {}): Promise<Me> {
  await io();
  const me = await getMe();
  if (me !== null) return me;
  redirect(
    (await hasSession()) ? NO_ACCESS_PATH : loginPath({ next: options.next }),
  );
}
```

- It returns the person from `getMe()`, which is React-cached, so the layout and the page share one `public.me()` call.
- **No session** goes to `/login`: no claims, a claims error, claims with no `sub`, or Supabase not configured. A safe `next` is kept through `loginPath`, which already drops unsafe ones.
- **A session but no person** (not linked, or exited) goes to `/no-access`.
- A `MeUnavailableError` (the database could not answer) is not caught. The layout shows its `ErrorState`, a page goes to `error.tsx`, and `searchRecords` answers `{ status: "error" }` with no detail.
- `await io()` marks the call as request-time under `cacheComponents`. It must never run inside `"use cache"`.

**Where it is called now:**
- the `(app)` layout;
- `app/(app)/page.tsx`;
- `searchRecords`, the only Server Function. It runs first there, even before the query is parsed, so a caller with no person gets a redirect and never an answer.

`app/no-access/page.tsx` and `app/(auth)/**` are outside `(app)` and stay as they are.

**Every later page, Server Function and data loader under `(app)` must call `await requireMe()` first.** The scan below fails the unit tests when one does not.

**The tests** (`require-me.test.ts`):
- the person is returned;
- a session with no person goes to `/no-access`;
- no claims, a claims error, or claims without a subject each go to `/login`;
- a safe deep link is kept (`/login?next=%2Fbrands%3Ftab%3Dwork`) and an unsafe one (`//evil.example`) dropped;
- not configured goes to `/login` without asking Supabase;
- `MeUnavailableError` passes through.

**The scan** walks `web/src`:
- every `page.tsx` or `page.ts` under `app/(app)`;
- every file that starts with `"use server"`, outside `app/(auth)`.

Each must import from `@/lib/auth/require-me` and contain `await requireMe(`. A first test checks that the scan finds `app/(app)/page.tsx` and `components/layout/search-action.ts`, so it cannot pass on an empty list.

**A negative check.** I added a page without the call, `src/app/(app)/zz-probe/page.tsx`, and a `"use server"` file without it, `src/components/zz-probe-action.ts`. I ran the test, then deleted both; `git status` shows neither.

```
     × all call requireMe() 9ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
+   "app/(app)/zz-probe/page.tsx",
+   "components/zz-probe-action.ts",
      Tests  1 failed | 9 passed (10)
exit=1
```

**What the user sees.** Nothing changes for a person with access. In the palette, a session that loses its person in the middle (exited, say) now gets a redirect to `/no-access` instead of the "no access to records" line. Next follows a redirect thrown by a Server Function.

### Fix 3: security L-3, the Supabase URL guard

**`isLocalSupabaseUrl(url)`** in `web/e2e/helpers/local-db.ts` is as strict as `isLocalDatabase`. It is true only when all of these hold:
- the scheme is exactly `http://` (lower case);
- the host is `127.0.0.1` or `localhost`, on any port;
- there is no user info, no path other than `/`, no query string and no fragment;
- none of `?`, `#`, `@`, `,`, `%`, a backslash or whitespace appears anywhere. URL parsers disagree on these.

**`requireLocalSupabaseUrl(url)`** throws when the URL is set and not local. An unset URL is fine: the tests that need it skip, as before.

**Both specs** call it at the top level, so a remote URL fails the file before any test runs:
- `shell.spec.ts`;
- `f1-sign-in.spec.ts`.

Their ready and skip conditions also use `isLocalSupabaseUrl`, so they cannot run against anything else either.

**The tests** (`local-db.spec.ts`, "the local Supabase URL guard"):
- accepted: `http://127.0.0.1:54321`, the same with `/`, `http://localhost:54321`, `http://127.0.0.1`;
- refused: 25 URLs, among them:
  - the hosted `https://….supabase.co` and `http://….supabase.co`;
  - `https://127.0.0.1:54321`;
  - `127.0.0.1.remote.example` and `localhost.remote.example`;
  - `#@` and `?@` tricks, `user@`, `:54321@remote.example` and backslash `@`;
  - a path, a query, a fragment, a comma, `%2e`, a space or a newline;
  - a leading space, `HTTP://`, `[::1]`, `0.0.0.0` and `127.0.0.2`;
  - a scheme-relative URL, no scheme, and the empty string;
- `requireLocalSupabaseUrl` throws for the hosted URL and not for an unset one.

**Proof that a remote URL stops both specs at load time.** `--list` loads the specs but runs no test and starts no server. Nothing was contacted: `remote.example` is a reserved name.

```
$ NEXT_PUBLIC_SUPABASE_URL=https://remote.example pnpm exec playwright test e2e/shell.spec.ts e2e/f1-sign-in.spec.ts --list
Error: NEXT_PUBLIC_SUPABASE_URL must be the local Supabase (http://127.0.0.1 or http://localhost, any port, nothing else) for the e2e tests.
   at helpers\local-db.ts:90
    at requireLocalSupabaseUrl (…\web\e2e\helpers\local-db.ts:90:11)
    at Object.<anonymous> (…\web\e2e\f1-sign-in.spec.ts:37:1)
Error: NEXT_PUBLIC_SUPABASE_URL must be the local Supabase (http://127.0.0.1 or http://localhost, any port, nothing else) for the e2e tests.
   at helpers\local-db.ts:90
```

(The output repeats the code frame for each file. The second error comes from `shell.spec.ts:50`; the run ends with exit=1.)

### Checks (round 2)

All commands ran in `web/` of this worktree, against its own `node_modules` and `.next`, unless noted. The outputs below are from the **final tree**, run again after the last code change (the mobile home link) and after the e2e.

For these checks the shell had no `NEXT_PUBLIC_*`, `KIGANTO_*`, `E2E_*` or `CI` variables (`env | grep -c` printed `0`). Each command ran in turn after `rm -rf .next`. `.next` was deleted again at the end.

```
$ pnpm lint
$ eslint
lint exit=0
$ pnpm format:check
$ prettier --check .
Checking formatting...
All matched files use Prettier code style!
format:check exit=0
$ pnpm typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
typecheck exit=0
```

Unit tests: 34 files and 525 tests, up from 33 and 512 in round 1b.

| Change | Tests |
|---|---|
| `require-me.test.ts`, new | +10: 8 unit cases and 2 scan cases |
| `page.test.tsx` | +1 |
| `app-layout.test.tsx` | +1 |
| `search-action.test.ts` | +1 |
| `AppShell.test.tsx` | +1 |
| `CommandPalette.test.tsx` | -1: the `no_access` case is gone |

```
$ pnpm test
 Test Files  34 passed (34)
      Tests  525 passed (525)
   Duration  57.85s (environment 57%, setup 26%, import 12%, tests 4%, transform 1%)
test exit=0
```

Build without env:

```
$ pnpm build
▲ Next.js 16.5.3 (Turbopack)
✓ Running next.config.ts took 95ms
- Cache Components enabled
- Partial Prefetching enabled
  Creating an optimized production build ...
✓ Compiled successfully in 14.0s
  Running TypeScript ...
  Finished TypeScript in 13.0s ...
  Collecting page data using 3 workers ...
✓ Generating static pages using 3 workers (9/9) in 794ms
  Finalizing page optimization ...
Route (app)
┌ ◐ /
├ ○ /_not-found
├ ƒ /auth/callback
├ ƒ /auth/signout
├ ◐ /login
├ ○ /login/test
└ ◐ /no-access
ƒ Proxy (Middleware)
build exit=0
```

`/` is still Partial Prerender. Since `requireMe()` calls `await io()` itself, the home page's own call is request-time, inside the layout's Suspense boundary.

The helper specs (the axe self-check and the guard tests) ran once before the database run, with no Supabase settings. They ran again inside both full e2e runs below.

```
$ pnpm exec playwright test e2e/helpers
  ✓  1 [chromium] › e2e\helpers\axe.spec.ts:37:3 › the axe check › passes a page with none (3.7s)
  ✓  2 [chromium] › e2e\helpers\axe.spec.ts:7:3 › the axe check › finds known violations and fails on them (3.7s)
  ✓  3 [chromium] › e2e\helpers\local-db.spec.ts:12:3 › the local database guard › accepts a plain local URL (2ms)
  ✓  4 [chromium] › e2e\helpers\local-db.spec.ts:19:3 › the local database guard › refuses any query string or fragment (3ms)
  ✓  5 [chromium] › e2e\helpers\local-db.spec.ts:32:3 › the local database guard › refuses other hosts, schemes and connection strings (4ms)
  ✓  6 [chromium] › e2e\helpers\local-db.spec.ts:50:3 › the local database guard › refuses when PGHOST, PGHOSTADDR or PGSERVICE is set (5ms)
  ✓  7 [chromium] › e2e\helpers\local-db.spec.ts:62:3 › the local Supabase URL guard › accepts plain http on 127.0.0.1 or localhost, any port (5ms)
  ✓  9 [chromium] › e2e\helpers\local-db.spec.ts:106:3 › the local Supabase URL guard › fails a spec for a set URL that is not local, and lets an unset one skip (4ms)
  ✓  8 [chromium] › e2e\helpers\local-db.spec.ts:74:3 › the local Supabase URL guard › refuses other hosts, schemes, user info, paths, queries and fragments (17ms)
  9 passed (17.7s)
exit=0
```

Spec check, from the repository root. `git status --porcelain -uall` was the same before and after the run.

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
exit=0
```

Every changed and new file has LF line endings (`file` reports no CRLF).

### e2e, CI-like, under the database lock

**Lock.**
- The first try printed `HELD` (P1-T06r builder). A background loop retried every 30 s and got the lock at 20:13:34Z.
- Every stack and database command below went through `dblock.sh run <token>`.

**Stack.** From this worktree, `stack-up.sh` ran `supabase stop`, `supabase start -x studio,imgproxy`, `supabase db reset` (all migrations and seeds, P1-T05b's included), then the auth health check. Keys stayed in variables, as in round 1, and were never printed.

```
stop exit=0
{"project_id_filter":"kiganto-os","backup":true,"message":"Stopped supabase local development setup."}
start exit=0
reset exit=0
Finished supabase db reset on branch p1-t08.
auth health 200
```

**Environment.**
- The CI-like environment comes from `e2e-env.sh`, as in round 1: `CI=1`, `KIGANTO_TEST_SIGN_IN=on`, a fresh random `E2E_TEST_PASSWORD`, `E2E_PSQL` through `docker exec`, and the URL and publishable key from `supabase status` loaded with `python -I` (no `jq` on this machine).
- `NEXT_PUBLIC_SUPABASE_URL` is `http://127.0.0.1:54321`, which the new guard accepts.
- `E2E_SHELL_SCREENSHOTS` was not set, so the round 1 screenshots in `orchestration/reports/P1-T08/` are unchanged. Nothing visible moved this round.
- With `CI=1`, Playwright builds the app and runs `pnpm start`.

**Runs, failures included (G-19).**

| Run | Database | What ran | Result |
|---|---|---|---|
| 1 | Fresh reset | `pnpm e2e` (all specs) | 43 passed, 2 skipped, exit 0. axe: no violations. Incomplete: 15 sidebar nodes at 1280 px (both themes) and the mobile "K" link at 375 px (both themes). That led to the fourth D1 fix. |
| 2 | Same as run 1 | `pnpm e2e e2e/helpers/axe.spec.ts e2e/shell.spec.ts -g axe`, after the helper started naming each element and axe's reason | 3 passed, exit 0. Same incomplete items, now with selectors and reasons. |
| 3 (final) | **Reset again**, after the mobile link fix | `pnpm e2e` (all specs) | **43 passed, 2 skipped, exit 0.** axe: no violations. The 375 px incomplete item is gone. |

Run 3, the final run:

```
$ supabase db reset
reset exit=0
Finished supabase db reset on branch p1-t08.
$ pnpm e2e
  ✓   1 [chromium] › e2e\f1-sign-in.spec.ts:89:3 › the sign-in hook refuses › an unknown person on an allowed domain (146ms)
  ✓   2 [chromium] › e2e\f1-sign-in.spec.ts:83:3 › the sign-in hook refuses › a wrong domain, with the hook's refusal (137ms)
  ✓   3 [chromium] › e2e\f1-sign-in.spec.ts:99:3 › the sign-in hook refuses › an unknown person on the company domain (95ms)
  ✓   4 [chromium] › e2e\f1-sign-in.spec.ts:115:5 › the sign-in hook refuses › the domain edge case asha.test@sub.kigantoglobal.test (110ms)
  ✓   5 [chromium] › e2e\f1-sign-in.spec.ts:115:5 › the sign-in hook refuses › the domain edge case asha.test@kigantoglobal.test.example.com (108ms)
  ✓   6 [chromium] › e2e\f1-sign-in.spec.ts:115:5 › the sign-in hook refuses › the domain edge case asha.test@evilkigantoglobal.test (110ms)
  ✓   8 [chromium] › e2e\f1-sign-in.spec.ts:115:5 › the sign-in hook refuses › the domain edge case asha.test@kigantoglobal.test. (10ms)
  ✓   7 [chromium] › e2e\f1-sign-in.spec.ts:115:5 › the sign-in hook refuses › the domain edge case asha.test+e2e@kigantoglobal.test (101ms)
  -  10 [chromium] › e2e\f1-sign-in.spec.ts:154:3 › the test sign-in › is a 404 page where it is switched off
  ✓   9 [chromium] › e2e\f1-sign-in.spec.ts:128:1 › a refused Google sign-in shows the not-allowed message (2.1s)
  ✓  12 [chromium] › e2e\f1-sign-in.spec.ts:184:5 › the test sign-in › where it is switched on › refuses an address that is not on the test domain (401ms)
  ✓  11 [chromium] › e2e\f1-sign-in.spec.ts:167:5 › the test sign-in › where it is switched on › signs a test account in and goes to the deep link (1.5s)
  ✓  13 [chromium] › e2e\f1-sign-in.spec.ts:203:5 › the test sign-in › where it is switched on › gives one plain answer for a wrong password (489ms)
  ✓  14 [chromium] › e2e\f1-sign-in.spec.ts:264:3 › an exited person › loses access within one minute (2.0s)
  ✓  16 [chromium] › e2e\helpers\axe.spec.ts:7:3 › the axe check › finds known violations and fails on them (501ms)
  ✓  17 [chromium] › e2e\helpers\axe.spec.ts:37:3 › the axe check › passes a page with none (284ms)
  ✓  18 [chromium] › e2e\helpers\local-db.spec.ts:12:3 › the local database guard › accepts a plain local URL (1ms)
  ✓  19 [chromium] › e2e\helpers\local-db.spec.ts:19:3 › the local database guard › refuses any query string or fragment (2ms)
  ✓  20 [chromium] › e2e\helpers\local-db.spec.ts:32:3 › the local database guard › refuses other hosts, schemes and connection strings (3ms)
  ✓  21 [chromium] › e2e\helpers\local-db.spec.ts:50:3 › the local database guard › refuses when PGHOST, PGHOSTADDR or PGSERVICE is set (3ms)
  ✓  22 [chromium] › e2e\helpers\local-db.spec.ts:62:3 › the local Supabase URL guard › accepts plain http on 127.0.0.1 or localhost, any port (3ms)
  ✓  23 [chromium] › e2e\helpers\local-db.spec.ts:74:3 › the local Supabase URL guard › refuses other hosts, schemes, user info, paths, queries and fragments (10ms)
  ✓  24 [chromium] › e2e\helpers\local-db.spec.ts:106:3 › the local Supabase URL guard › fails a spec for a set URL that is not local, and lets an unset one skip (4ms)
  ✓  15 [chromium] › e2e\f1-sign-in.spec.ts:373:3 › a person whose exit_on has passed › loses access after the last working day and gets it back when exit_on moves (3.2s)
  ✓  26 [chromium] › e2e\smoke.spec.ts:21:1 › a signed-out visit to / lands on the sign-in page (455ms)
  ✓  27 [chromium] › e2e\smoke.spec.ts:41:1 › /login is reachable signed out (278ms)
  ✓  28 [chromium] › e2e\smoke.spec.ts:47:1 › a signed-out deep link keeps its path for after sign-in (402ms)
  ✓  29 [chromium] › e2e\smoke.spec.ts:58:1 › the auth callback without a code shows a plain error (314ms)
[WebServer] [auth] callback: code exchange failed (pkce_code_verifier_not_found).
  ✓  30 [chromium] › e2e\smoke.spec.ts:79:1 › the auth callback with a bad code shows a plain error (256ms)
  ✓  31 [chromium] › e2e\smoke.spec.ts:137:1 › the sign-out form works from a page of the app (459ms)
  ✓  32 [chromium] › e2e\smoke.spec.ts:176:3 › sign-out refuses a form posted from another site (334ms)
  ✓  33 [chromium] › e2e\smoke.spec.ts:176:3 › sign-out refuses a form posted from another port on the same host (262ms)
  ✓  34 [chromium] › e2e\smoke.spec.ts:204:1 › sign-out refuses a POST without Origin or Sec-Fetch-Site (149ms)
  ✓  25 [chromium] › e2e\shell.spec.ts:244:5 › the app shell › a founder sees only their modules (4.8s)
  ✓  35 [chromium] › e2e\shell.spec.ts:244:5 › the app shell › a account_manager sees only their modules (2.8s)
  ✓  36 [chromium] › e2e\shell.spec.ts:244:5 › the app shell › a team_lead sees only their modules (2.7s)
  ✓  37 [chromium] › e2e\shell.spec.ts:244:5 › the app shell › a finance sees only their modules (2.9s)
  ✓  38 [chromium] › e2e\shell.spec.ts:244:5 › the app shell › a portal_admin sees only their modules (3.3s)
axe incomplete, for a person to check: / at 1280 px by day: color-contrast (15: a[href$="studio"] > .sidebar-collapsed\:sr-only.truncate | … | #_R_1uabtb_ | … | a[href$="audit"] > .sidebar-collapsed\:sr-only.truncate; why: Element's background color could not be determined because it's partially obscured by another element)
axe incomplete, for a person to check: / at 1280 px by night: color-contrast (the same 15 nodes and reason)
  ✓  39 [chromium] › e2e\shell.spec.ts:295:5 › the app shell › accessibility › / passes axe (WCAG 2.0 to 2.2, A and AA) at desktop and 375 px, by day and by night (5.6s)
  ✓  40 [chromium] › e2e\shell.spec.ts:331:3 › the app shell › the account menu signs out (3.0s)
  ✓  41 [chromium] › e2e\shell.spec.ts:349:5 › the app shell › the command palette › opens with Ctrl+K and lists only the person's pages (2.5s)
  ✓  42 [chromium] › e2e\shell.spec.ts:395:7 › the app shell › the command palette › finds the brands record "Mock Motors" within the Account Manager's scope (3.3s)
  -  43 [chromium] › e2e\shell.spec.ts:395:7 › the app shell › the command palette › finds the tasks record "KG-1017" within the Account Manager's scope
  ✓  44 [chromium] › e2e\shell.spec.ts:395:7 › the app shell › the command palette › finds the people record "Nikhil Test" within the Account Manager's scope (4.7s)
  ✓  45 [chromium] › e2e\shell.spec.ts:421:5 › the app shell › the command palette › does not find a brand outside the person's scope (4.5s)
  2 skipped
  43 passed (1.2m)
exit=0
```

I shortened the two long axe lines here (`…`). The full lists of 15 selectors, in order:
- `a[href$="studio"]`, `tech`, `kpis`, `people`, `hiring`, `decisions`;
- `#_R_1uabtb_`, a sidebar group heading (its id comes from `useId`);
- `settings`, `alert-rules`, `role-profiles`, `people-roles`, `integrations`, `sync-runs`, `imports`, `audit`.

Each is the label `span.sidebar-collapsed:sr-only.truncate`, except `#_R_1uabtb_`. The full lines are in the run 2 and run 3 logs (note 7).

**Totals.** Round 1 had 37 passed and 2 skipped. Now 43 passed:
- +2 for the axe self-check;
- +3 for the Supabase URL guard;
- +1 for the shell's axe test.

The two skips are the same as round 1:
- F1's "404 where switched off" (the switch is on in this run);
- "KG-1017", which waits for P1-T04's task policies.

The `pkce_code_verifier_not_found` line is the smoke test's deliberate bad code, as in round 1.

**axe on `/`: the result.**
- **No violations** in any of the four combinations: 1280 × 720 and 375 × 812, by day and by night. QA D1 is fixed.
- **Incomplete** (axe could not decide; not a failure), final run: `color-contrast` on 15 nodes at 1280 px, in both themes. axe's reason: "background color could not be determined because it's partially obscured by another element".
  - They are the founder's lower sidebar items, from "Studio" down, and one group label.
  - At 720 px high they sit below the visible part of the sidebar's scrolling list, under the footer with the collapse toggle. The round 1 screenshot `founder-desktop.png` shows the list running past the footer.
  - They have the same classes as the sidebar items above them, which axe measured with no finding.
  - Their colours, sidebar text on the sidebar surface in both themes, are among the 57 pairings `theme-contrast.test.ts` checks.
  - None at 375 px, where the sidebar is not shown.

**Cleanup after the final run**, through `docker exec … psql` under the lock:

```
linked people: 0
e2e08 identities: 0
shell test accounts: 0
sign_in audit rows: 0
exit=0
```

The queries:
- `public.people` with `auth_user_id is not null`;
- `auth.identities` with `provider_id like 'e2e08-%'`;
- `auth.users` with the five shell addresses;
- `public.audit_log` with `action = 'sign_in'`.

**pgTAP on the same database after the e2e** (`supabase test db`, through the lock):

```
/Users/ADMIN/Downloads/admin_panel-p1-t08/supabase/tests/triggers/audit_hardening.test.sql .. ok
# Failed test 61: "founder finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Failed test 62: "bh finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Failed test 65: "hos finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Failed test 68: "am finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Looks like you failed 4 tests of 102
/Users/ADMIN/Downloads/admin_panel-p1-t08/supabase/tests/search/search_rpc.test.sql       (Wstat: 0 Tests: 102 Failed: 4)
  Failed tests:  61-62, 65, 68
Files=19, Tests=3396, 22 wallclock secs ( 0.65 usr  0.16 sys +  0.43 cusr  0.62 csys =  1.86 CPU)
Result: FAIL
exit=1
```

- P1-T05b's new `audit_hardening` test passes.
- The only failures are the same four KG-1017 cases as in round 1. They wait for P1-T04's task policies (round 1 decision 1).
- The merged `_stamp_actor` trigger did not affect the shell fixtures. They write as the database owner through psql, with no signed-in caller, and the cleanup above is complete.

**Restore and release.** `stack-restore.sh` ran from `C:\Users\ADMIN\Downloads\admin_panel-p1` (then at `6b87b13 LOG: P1-T06r built`): stop, start, `db reset`, then auth health. Then the lock was released.

```
6b87b13 LOG: P1-T06r built
stop exit=0
start exit=0
reset exit=0
Finished supabase db reset on branch p1-foundation.
auth health 200
released
release exit=0
```

### Notes and decisions (round 2)

1. **Every later page under `(app)` must call `await requireMe()` first.** This applies to every page, Server Function and data loader, before anything else, as `app/(app)/page.tsx` and `searchRecords` do now. The layout's check does not protect a page.
   - `require-me.test.ts` fails for any `page.tsx` under `app/(app)`, and any `"use server"` file outside `app/(auth)`, that does not import and call it.
   - **The scan does not see data loaders** that are neither pages nor `"use server"` files. A plain server module such as a future `lib/data/brands.ts` is not covered, because it cannot be told apart from helpers like `me.ts`. There are none yet. The task that adds the first loader should call `requireMe()` in it and add its folder to the scan.
2. **The palette's "no access to records" line is gone.** `searchRecords` now redirects instead of answering `no_access`, so that answer and its message were dead code. A person who loses access while the palette is open is sent to `/no-access`.
3. **The fourth D1 control** (the mobile "K" home link) was not in QA's list. I changed it because the first e2e run showed axe could not decide on it (above). Say if you would rather keep QA's three only.
4. **The axe incomplete items on the lower sidebar items** are explained above. I made no change for them. QA may want to look at the sidebar at 1280 × 720: the list scrolls under the footer.
5. **The merge.** `git merge p1-foundation` made `48d652a`, the only commit this round, as the command requires. `p1-foundation` has moved since then: `admin_panel-p1` is at `6b87b13`, with P1-T06r. That is not merged into `p1-t08`.
6. **Write paths.**
   - `web/src/lib/auth/` (`require-me.ts` and its test) and `web/e2e/helpers/` (`axe.ts`, `axe.spec.ts`) are where the coordinator asked for them.
   - `web/package.json` and `web/pnpm-lock.yaml` changed as Option A allows.
   - `f1-sign-in.spec.ts` was named in the brief.
   - Everything else is in round 1's write paths.
   - Scratch probes stayed in the scratchpad. The two temporary files for the scan's negative check were deleted.
7. **No secrets.** No key was printed or written.
   - The e2e, cleanup, pgTAP and restore logs contain no key-like string: a case-insensitive grep for `secret`, `sb_secret`, `service_role` and `eyJ` found 0 lines in each.
   - No `.env*` file was read.
   - Nothing remote was contacted: the guard proof uses `remote.example` with `--list`, which makes no request.
   - The logs are in `C:/Users/ADMIN/AppData/Local/Temp/claude/s/665062145251/scratchpad/p1t08c/`: `e2e-r2.log`, `e2e-r2-axe.log`, `e2e-r2-final.log`, `cleanup-r2.log`, `testdb-r2.log`, `restore-r2.log` and `final-*.log`.
8. **No commit.** All round 2 changes are uncommitted on `p1-t08`: 19 modified files and 4 new ones.

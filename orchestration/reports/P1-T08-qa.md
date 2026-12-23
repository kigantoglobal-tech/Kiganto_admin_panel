# P1-T08 QA report: app shell

- Task: P1-T08, the app shell (BUILD_PLAN.md line 67, LOG.md P1-T08 decisions and BUILT lines).
- Code checked: branch `p1-t08` at **61b365b** (round 1 db643ec, round 1b colour contrast 61b365b). The worktree HEAD is 871ef43, which adds only `orchestration/reports/P1-T08-security.md`; the code and `supabase/` are the same as 61b365b.
- Tester: qa-tester (independent). Date: 2026-12-23.
- Where I worked:
  - web gates and e2e in my own scratch copy (`git archive 61b365b web spec/schema.json supabase`, plus `docs/09-ui-ux-spec.md` and `.gitattributes`, then `pnpm install --offline --frozen-lockfile`);
  - the database and e2e from this worktree's `supabase/` config, under the shared database lock.
- Lock: held 19:22:16Z to 19:52:20Z.
  - Before release I restored the shared stack from `admin_panel-p1`: stop exit 0, start exit 0, reset exit 0 ("Finished supabase db reset on branch p1-foundation."), auth health 200.
  - After that, 0 linked people and 0 auth users were left.
- What I wrote:
  - this report;
  - 17 screenshots in `orchestration/reports/P1-T08/qa/`.
- What I did not do: edit code, tests, migrations, docs or the spec; commit; print keys; read .env files; contact anything remote.

My own Playwright specs, SQL probes and logs stay in the scratch folder (`qa-p1t08/`). They are not part of the repository.

## Verdict in one paragraph

Every acceptance criterion in BUILD_PLAN is met, and I reproduced each one myself:

- all 14 roles see exactly their modules;
- ⌘K stays in scope for all 14 roles;
- the Server Function checks the session itself;
- no cookies in `"use cache"`;
- a null `getMe()` means no access;
- no dynamic route at the app root.

The gates pass. The only failing database tests are the 4 accepted ones waiting for P1-T04, and they pass once P1-T04's migrations are applied.

**One defect remains: D1, Low.** axe reports a **serious** WCAG 2.5.3 "Label in Name" (Level A) violation on the shell, on every signed-in page, in both themes. docs/09 §7 and G-14 require WCAG 2.2 AA, so under the QA rules the verdict is FAIL. The fix is small: three `aria-label` values.

## 1. Gates (BUILD_PLAN rule 7), run by me

Scratch copy, with the Supabase env vars unset for the build:

```
lint exit=0                       ($ eslint, no output)
format:check exit=0               All matched files use Prettier code style!
typecheck exit=0
test                              Test Files  33 passed (33)
                                       Tests  512 passed (512)
build exit=0                      ✓ Compiled successfully in 11.4s
  Route (app)
  ┌ ◐ /
  ├ ○ /_not-found
  ├ ƒ /auth/callback
  ├ ƒ /auth/signout
  ├ ◐ /login
  ├ ○ /login/test
  └ ◐ /no-access
  ƒ Proxy (Middleware)
```

My first unit-test run showed `1 failed | 32 passed` (506 tests). The cause was my scratch copy: it lacked `docs/09-ui-ux-spec.md`, which `theme-contrast.test.ts` reads, so the test failed with ENOENT. With the file added, 512/512 pass.

Spec check (`python spec/spec.py`, then `git diff --exit-code` on the generated paths):

```
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
git diff --exit-code -> 0, untracked 0
```

`supabase test db`, from this worktree's config on a fresh `supabase db reset` ("Finished supabase db reset on branch p1-t08."):

```
# Failed test 61: "founder finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Failed test 62: "bh finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Failed test 65: "hos finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Failed test 68: "am finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))"
# Looks like you failed 4 tests of 102
  Failed tests:  61-62, 65, 68
Files=18, Tests=3341, 28 wallclock secs
Result: FAIL
```

These are only the 4 accepted tests that wait for P1-T04 (§6). Every other file passes.

CI-like e2e (`CI=1 pnpm e2e`, production build, fresh reset):

```
  2 skipped
  37 passed (1.2m)
```

- The 2 skips are the same as the builder's: F1 "404 where switched off", and the KG-1017 palette test, which skips while `public.tasks` has no SELECT policy.
- The server log has 0 "unstable value" lines. Its only warnings are the expected refused-sign-in lines, such as `callback: code exchange failed (pkce_code_verifier_not_found)` from the F1 negative test.

## 2. Write paths (G-01)

I compared `git diff --name-only 3b4723f..61b365b` with the BUILD_PLAN row and the LOG-approved widenings:

- the widenings are globals.css, the layout.tsx theme script, the login ThemeToggle, error.tsx, the e2e helpers, enums.test, the nav.ts imports and `supabase/tests/search`;
- docs/09 §1 was approved for round 1b.

Every changed file falls in one of those. The `f1-sign-in.spec.ts` change only changes imports; no test was removed or changed.

## 3. My expectations, written before I read the build report

**Sources:** docs/04 §1 and §3, docs/09 §2 to §4, and the accepted P1-T08a nav DECISION.

**Common to all roles:**
- all 14 roles: Home, Inbox, Calendar and People;
- all but portal_admin: Tasks, Updates and KPIs (the nav decision and docs/04 §3);
- Settings sits in the avatar menu and the More sheet.

| Role (seed person) | Modules beyond the common set |
|---|---|
| founder (Asha) | Brands, Sales, Billing, Client reports, Projects, Weekly summaries, Content, Ads, SEO, Influencers, Studio, Tech, Hiring, Decisions, Admin (8 pages incl. Audit log) |
| business_head (Bharat) | as founder, without Audit log |
| digital_marketing_head (Chitra) | Brands, Reports, Projects, Weekly, Content, Ads, SEO, Influencers, Decisions |
| operations_head (Dev) | Brands, Projects, Weekly, Content, Ads, SEO, Influencers, Studio, Tech, Decisions |
| sales_head (Esha) | Brands, Sales, Billing, Projects, Weekly, Content, Ads, SEO, Influencers, Studio, Decisions |
| sales_exec (Farhan) | Sales, Projects |
| sales_ops (Gauri) | Brands, Sales, Projects |
| account_manager (Harish) | Brands, Sales, Billing, Reports, Projects, Content, Ads, Decisions |
| team_lead (Isha) | Brands, Projects, Weekly, own department page, Hiring, Handover, Decisions |
| employee (Jai) | Brands, Projects, own department page |
| hr (Kavya) | Hiring, Handover, Admin (Role profiles, Imports) |
| talent (Lokesh) | Hiring |
| finance (Meera) | Brands, Sales, Billing, Admin (Imports) |
| portal_admin (Nikhil) | Admin (Settings, Alert rules, Role profiles, People and roles, Integrations, Sync runs, Imports, Audit log); no Tasks, Updates or KPIs |

What the palette should find, from the seed and docs/04 §3:
- Mock Motors (brand): founder, bh, hos, sales_ops, am, tl and finance only.
- Demo Foods: as Mock Motors, plus the employee (Jai is a member).
- Trial Tea Company (lead OPP-0001, no owner): founder, bh, hos, sales_ops and finance only.
- Nikhil Test (person): all 14 roles.
- Leads must never show for hr, talent, portal_admin, DMH, OH or the employee.
- The sales_exec sees only his own lead, OPP-0008.

`nav.ts` matches this table exactly for all 14 roles. The unit tests cover all 14.

## 4. Acceptance criteria

| # | Criterion (BUILD_PLAN) | Result | My evidence |
|---|---|---|---|
| 1 | Each seeded role sees only its modules | Met | My e2e signs in as each of the 14 roles. The sidebar hrefs equal the §3 sets, with no duplicates. At 375 px the More sheet equals the same set plus `/settings`. The bottom bar is Home/Inbox/Tasks/Update for 13 roles and Home/Inbox for portal_admin. 14 of 14 pass. Screenshots: business_head, digital_marketing_head, sales_exec, hr and employee (desktop and mobile-more), plus sales_head desktop, night and 768. |
| 2 | ⌘K finds a brand, task and person within scope | Met for brands, people and leads. Tasks wait for P1-T04 | See the per-role results after this table. |
| 3 | Every Server Function and route handler checks the session | Met | See the replay results after this table. |
| 4 | No cookies inside `"use cache"` | Met | There is no `"use cache"` directive anywhere in `web/src`; the phrase appears only in comments. |
| 5 | Null `getMe()` means no access | Met | An unlinked person goes to `/no-access`. An exited person who reloads goes to `/no-access` ("This account has no access yet"), with no Main nav rendered. |
| 6 | Hidden-column writes use `Prefer: return=minimal` | Not applicable | The shell makes no writes: there is no `.insert`, `.update` or `.upsert` in the P1-T08 code. |
| 7 | No dynamic route at the app root unless isPublicPath matches exact names | Met | There are no `[...]` folders under `app/`, and `app-routes.test.ts` guards this. The build lists only static or PPR routes plus the 2 existing handlers. |

**Criterion 2, palette results per role** (`found` for Mock Motors / Demo Foods / Trial Tea / Nikhil Test, then the groups for "te"):

```
founder                  T T T T   Pages Brands People Leads
business_head            T T T T   Pages Brands People Leads
digital_marketing_head   F F F T   Pages Brands People
operations_head          F F F T   Pages People
sales_head               T T T T   Pages Brands People Leads
sales_exec               F F F T   Pages People Leads     (his own OPP-0008 only)
sales_ops                T T T T   Pages Brands People Leads
account_manager          T T F T   Pages Brands People
team_lead                T T F T   Pages Brands People
employee                 F T F T   Pages Brands People
hr / talent / portal_admin  F F F T   Pages People
finance                  T T T T   Pages Brands People Leads
```

In the database (scope.sql), I compared `search_records` with what RLS shows each role directly: 14 roles × the queries 'te', 'mo' and 'kg-10' × 4 kinds. Every result equalled min(visible, 10), with 0 extra rows and 0 errors.
- The output reads "340 checks, 250 ok".
- The other 90 are the 1-letter queries 'a', 'e' and 'o'. They find nothing by design, because the minimum is 2 letters, so they are not real misses.

**Criterion 3, replaying the real `searchRecords` call** (its `next-action` id, captured and sent again):

| Who sends it | Result |
|---|---|
| founder | 200, `ok`, Mock Motors found |
| no cookie | 307 to `/login` |
| unlinked (Lokesh) | 200, body only `{"status":"no_access"}` |
| exited person | 200, `no_access`, no "Nikhil" in the body |

The route handlers are only the existing `/auth/callback` and `/auth/signout`; P1-T08 adds none.

## 5. Probes

### ⌘K palette (founder unless stated)

- **Opening and closing:**
  - Ctrl+K and Meta+K each open and close it, and so does the top-bar button.
  - Escape closes it and returns focus to the Search button.
- **Before typing:** the status reads "Type 2 or more letters to search brands, tasks, people and leads.", with 29 page options.
- **Debounce (200 ms):**
  - "Mock Motors" typed at 40 ms per key gives **1** server call;
  - "Demo" typed at 350 ms per key gives **3** calls ("De", "Dem", "Demo"; one letter is below the minimum).
  - The call body is `["De"]`, a single argument.
- **Limits:**
  - "test" gives People 5, Brands 1, Tasks 0 and Leads 0, with status "6 records found."
  - 14 people match, so the limit of 5 per kind holds. Tasks wait for P1-T04.
- **Wildcards:** `%%` gives "Nothing found for “%%”." and `__` gives "Nothing found for “__”.", so wildcards match only themselves.
- **Empty result:** `zzqqxx` gives "Nothing found for “zzqqxx”."
- **Too long:** more than 100 characters gives "Search uses up to 100 characters."
- **Keyboard:**
  - ArrowDown and ArrowUp move between the options and wrap at both ends; Home goes back to the first.
  - Exactly one option has `aria-selected`.
  - 10 Tab presses never leave the dialog (0 escapes).
  - Enter opens `/brands/mock-motors`.
- **Loading:** the status shows "Searching…" while the call is held for 2.5 s.
- **Error:** I tried a network abort, an HTTP 500, and a real database refusal (EXECUTE on `search_records` revoked from authenticated, then granted back). All three show "Search did not work this time. Pages are still listed. Try again in a moment." straight away, and the pages stay listed.
  - My first two runs reported "stuck on Searching…". That was **my test's race**, not the app.
  - The base-ui Dialog stays mounted during its 150 ms closing animation. My test pressed Escape, saw the closing dialog as still visible, and typed into it.
  - With `toBeHidden()` before reopening, the error shows at the first sample, 0 ms after the debounce.

### Session

- **Exited person:** a reload goes to `/no-access` with no shell, and the Server Function returns `no_access`.
- **Sign-out** (account menu, then "Sign out"):
  - it lands on `/login`, and no `sb-*-auth-token` cookies are left;
  - pressing Back twice shows `/login`, then `/login?next=%2Fno-access`; Forward shows `/login`; no data is shown at any step;
  - the server session row is deleted (`auth.sessions` went from 2 to 1; the 1 left belongs to the sign-up request, not the browser);
  - the old refresh token is refused (**400**).
- **Informational I3:** a saved copy of the cookies from before sign-out still opens the shell, with the person's name. The old access token also still works against PostgREST: `rpc/me` returns 200 with the person. Both last until the JWT expires (`expires_in` 3600 s). See §7.

### Error boundary and ErrorState

- **Layout ErrorState:**
  - I revoked EXECUTE on `public.me()` from authenticated (ACL before: `{postgres=X/postgres,authenticated=X/postgres}`; check: `f`).
  - Alert text: "Kiganto OS could not load your account. We could not check your access just now. Nothing was changed. Try again in a moment. Try again".
  - Nothing from the database error appears.
  - After the grant was restored (ACL the same as before), "Try again" recovered.
- **error.tsx**, using two throw pages I built only into my scratch copy and then deleted:
  - Server throw (`QA-SECRET permission denied for table people_private 42501`): the alert shows "Something went wrong. This part of Kiganto OS could not be loaded. Your work is safe. Try again in a moment." with a "Try again" button. The sidebar and top bar stay.
  - 0 leaks in the visible text (`QA-SECRET`, `42501`, `permission denied`, `people_private`), and 0 in the HTML.
  - Client throw: the same message, 0 leaks, the shell kept, and **Try again recovers** the page.
  - Screenshot: `qa/error-boundary-server.png`.
- **Note:** the error page answers HTTP 200, because with partial prerendering the status is sent before the error streams. This is expected with cacheComponents and is not a defect.

### Mobile at 375 and 768 px

- **No horizontal scroll** (`scrollWidth` equals `innerWidth`):
  - 375 px: all 14 roles, the More sheet, the palette, `/no-access` and `/login`;
  - 768 px: the shell.
- **768 px:** the sidebar is shown and the bottom bar is hidden. **375 px:** the sidebar is hidden and the bottom bar is shown.
- **More sheet:**
  - 30 Tab presses never leave it (0 escapes);
  - focus returns to "More" when it closes.
- **Palette at 375 px:** I checked only that it does not scroll sideways. Its focus trap was checked at desktop (see the palette section).
- **Not tested:** Shift+Tab in either dialog.

### Accessibility

- **Landmarks:** 1 `main`, 1 `banner`, the navs "Main" and "Quick links", and an h1 "Home".
- **Skip link:** "Skip to content" is the first Tab stop. Enter moves focus to `#main`.
- **Focus order:** skip link, home link, Home, Inbox, Brands, Sales, Billing, and so on.
- **Focus ring with the keyboard:**
  - day: `2px solid rgb(36, 81, 245) offset 2px`;
  - night: `2px solid rgb(61, 97, 245) offset 2px` (`:focus-visible` true).
  - My first night measurement read `3px none`. That was my probe's fault: it called `.focus()` from a script after a mouse click, so `:focus-visible` did not apply. Redone with Tab.
- **Reduced motion:** with `prefers-reduced-motion: reduce`, the dialog popup and backdrop transitions are 1e-05 s; without it they are 0.15 s.
- **Contrast:**
  - `theme-contrast.test.ts` passes (57 pairs per theme).
  - axe 4.14.1 (tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa) found **no colour-contrast violations** on 7 rendered states: login, shell day, palette open, shell night, mobile shell, More sheet and no-access.
- **Other axe violations:** none on login, the palette, the More sheet or no-access. The shell in day, in night and on mobile has `label-content-name-mismatch`, impact serious. That is **D1**.

### Theme toggle

- **No flash:** I blocked every `/_next/static` JS file so the page could not hydrate, then checked each case:

  | System preference | Stored choice | `.dark` | Body background |
  |---|---|---|---|
  | light | none | false | rgb(244, 245, 248) |
  | dark | none | true | rgb(10, 11, 15) |
  | light | dark | true | rgb(10, 11, 15) |
  | dark | light | false | rgb(244, 245, 248) |

  The inline script is in `<head>`.
- **Per device:** the choice persists after a reload (`localStorage kos-theme = dark`). A second browser context (another device) is not dark.
- **Console:** 0 errors, so no hydration mismatch.

### Build rules

- `enums.ts` comes from the generated types. I ran 3 mutations on a copy of `database.ts`:

  | Mutation | Typecheck result |
  |---|---|
  | add task_status `paused_qa` | TS2741 at `enums.ts:451` |
  | add app_role `qa_role` | TS2322 at `testing.ts:18`, TS2345 at `me.ts:34`, TS2741 at `enums.ts:47` |
  | drop task_status `cancelled` | TS2345 at `enums.test.ts:143`, TS2353 at `enums.ts:462` |

  With the copy restored, typecheck exits 0.
- The other build rules are covered under criteria 3, 4 and 7 in §4.

## 6. The waiting tests (P1-T04), confirmed right and not weakened

- **The 4 SQL tests (61, 62, 65, 68):** I applied P1-T04's 10 migrations (branch `p1-t04`, 20261222172907 to 20261222172926) and ran `search_rpc.test.sql` in one transaction, then rolled it back. Output: `1..102`, 0 `not ok`, including:
  ```
  ok 61 - founder finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))
  ok 62 - bh finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))
  ok 65 - hos finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))
  ok 68 - am finds the task "KG-1017" (docs/04 §3 Tasks and projects (P1-T04))
  ```
  Afterwards, 0 task policies and no pgtap extension were left.
- **The KG-1017 e2e:** it skips only while `public.tasks` has no SELECT policy. Its assertions are not weakened.
- **What I did not run:** that e2e in its e2e form with P1-T04 applied. The SQL evidence above covers the same scope.

## 7. Defects

### D1 (Low): accessible names do not contain the visible label text (WCAG 2.5.3 Label in Name, Level A)

**Rule:** docs/09 §7 (WCAG 2.2 AA) and G-14.

**Steps:**
1. Sign in as any role (I used sales_head, Esha).
2. On `/`, run axe 4.14.1 with the tags wcag2a, wcag2aa, wcag21a, wcag21aa and wcag22aa.
3. Repeat in the night theme and at 375 px.

**Expected:** no serious or critical violations. Every control's accessible name contains the text shown on it, so voice-control users can say what they see.

**Actual:** `label-content-name-mismatch`, impact **serious**, "Text inside the element is not included in the accessible name". 3 nodes at desktop (day and night), 1 node at 375 px.

| # | Element | Visible text | Accessible name | Source |
|---|---|---|---|---|
| 1 | Sidebar brand link | "K Company OS" | "Kiganto OS home" | `web/src/components/layout/Sidebar.tsx:23` (the `Brand` link; both spans are `aria-hidden`) |
| 2 | Account menu trigger, desktop and mobile | initials, e.g. "ET" | "Account menu for Esha T." | `web/src/components/layout/UserMenu.tsx:24` |
| 3 | Top-bar search button | "Search Ctrl K" | "Search" | `web/src/components/layout/TopBar.tsx:45` |

Item 3 is borderline, because the extra text is a shortcut hint and `aria-keyshortcuts` is already set. Items 1 and 2 are clear failures.

**Suggested fix (for the builder; I did not change it):**
- Make each name start with the visible text, e.g. "Company OS home" and "ET, account menu for Esha T.".
- Or drop `aria-label` where the visible text is enough.
- Mark the shortcut hint `aria-hidden`, then add an axe check to `shell.spec.ts`.

## 8. Informational (not defects for this task)

- **I1. Search cost under P1-T04 RLS** (for P1-T04 and the architect). With P1-T04 applied (and rolled back), in the database:

  | Who | Query | Time |
  |---|---|---|
  | founder | 'te' | 160 ms |
  | account_manager | 'kg-1017' | **1014 ms** |
  | team_lead | 'KG-1017' | 708 ms |

  With only 40 seeded tasks, that is about 25 ms per task row. The cost comes from `can_see_task` being checked on each row before the text filter. At real volumes the palette would feel slow, so it needs an index-friendly prefilter or a cheaper policy before tasks grow.
- **I2. Builder's open decision 2:** under P1-T04's policies, team lead Isha does find KG-1017 (the run above returned `task | KG-1017`).
- **I3. Sign-out and stolen cookies** (for security and P1-T06a). Sign-out revokes the refresh token, clears the cookies and deletes the session row. However:
  - `proxy.ts:83` and `me.ts:114` use `getClaims()`, which checks the JWT locally;
  - so a copy of the pre-sign-out cookies keeps working for up to 3600 s, and so does the bare access token against PostgREST.
  - This is how Supabase JWTs work and was decided in P1-T06; it is not P1-T08 code. A shorter JWT lifetime, or a `getUser()` check on sensitive paths, would narrow the window.
- **I4. Module pages are not built yet:** every module URL is 404 for every role, both forbidden ones (e.g. `/admin/audit`, `/handover`) and allowed ones (`/calendar`). So "a direct URL gives no-access" can only be proven now as "404 with no nav data". Each module's no-access state needs re-testing when its page lands (P2 and later).
- **I5. Palette highlight:** the active option's `bg-accent` on the popover is about 1.13:1. It meets AA (2.4.7), because the active option also gets a ↵ icon with at least 3:1 and `aria-selected`, but the highlight is faint. Worth a look in P5-T02.
- **I6. Error pages return HTTP 200**, because of partial prerendering (see §5).
- **I7. Errors in my own tests:** two failures in my runs were mine, fixed and rerun.
  - I first expected no Leads for the sales_exec, but Farhan owns OPP-0008, so seeing it is correct (docs/04).
  - The palette Escape race, explained in §5.
  - Final run: 19 of 20 passed. The 1 failure was the palette test, at the race step; I reran that step in a separate spec, where it passes.
  - The error-boundary spec: 1 passed after I scoped its alert locator. Next's route announcer also has `role="alert"`.

## 9. Screenshots (mine, `orchestration/reports/P1-T08/qa/`)

- **Per role:** `business_head-desktop.png`, `business_head-mobile-more.png`, `digital_marketing_head-desktop.png`, `digital_marketing_head-mobile-more.png`, `sales_exec-desktop.png`, `sales_exec-mobile-more.png`, `hr-desktop.png`, `hr-mobile-more.png`, `employee-desktop.png`, `employee-mobile-more.png`.
- **sales_head:** `sales_head-desktop.png`, `sales_head-desktop-night.png`, `sales_head-768.png`.
- **States:** `palette-results.png`, `error-state-layout.png`, `error-boundary-server.png`, `no-access-375.png`.

I looked at each one. The layouts match docs/09. For example, the hr More sheet shows exactly Home, Inbox, Tasks, Updates, Calendar, KPIs, People, Hiring, Handover, Role profiles, Imports, Settings and Sign out.

FAIL

# Round 2

- **Code checked:** branch `p1-t08` at **dc4b7cc**. It comes after merge commit 48d652a, which brought in p1-foundation with P1-T05b.
  - The round 2 change set is `git diff 431971f dc4b7cc`. It contains 24 files beyond the merge; all are named in the builder's "Round 2" section.
- **Write paths:**
  - `web/src/lib/auth/require-me.ts` and `web/e2e/helpers/axe.ts` lie outside the task's original paths.
  - The coordinator approved them; p1-foundation LOG.md lines 101 and 102 record that.
  - The axe-core dependency has its own DECISION (line 102).
  - The mobile "K" link rename was accepted (line 106).
- **Tester and date:** qa-tester (independent), 2026-12-23.
- **Where I worked:** a new scratch copy, `git archive dc4b7cc web spec supabase docs/09-ui-ux-spec.md .gitattributes`, then `pnpm install --frozen-lockfile --offline`. The database and e2e ran from this worktree's `supabase/` config, under the shared lock.
- **Lock:**
  - Held 21:17:29Z to 21:28:26Z, after waiting about 35 minutes while other agents held it.
  - Before release, the stack was restored from `admin_panel-p1`, which is at **10adf54**. That commit is 6b87b13 plus two lines of documentation only (`.claude/agents/frontend-engineer.md` and LOG.md); `supabase/` is the same.
  - Restore results: stop exit 0, start exit 0, reset exit 0 ("Finished supabase db reset on branch p1-foundation."), auth health 200.
  - Left afterwards: 0 linked people, 0 auth users.
  - My scratch Next server is stopped; port 3000 has 0 listeners.
- **What I wrote:**
  - this section;
  - 6 screenshots in `orchestration/reports/P1-T08/qa/r2/`.
- **What I did not do:** edit code, tests, docs or the spec; commit; print keys; read .env files; contact anything remote.

## R2 result in one paragraph

**D1 is fixed.** My own axe run gives **0 violations** on 40 page states (WCAG 2.0, 2.1 and 2.2, A and AA). The states are `/` and `/no-access` for 4 roles, plus an unlinked person, at desktop and 375 px, by day and by night. In Chromium's accessibility tree, the four renamed controls each have a name that starts with the text they show, and the shortcut hint is hidden. The 15 sidebar labels that axe leaves "incomplete" measure at least 5.21:1. The axe helper fails when I break it in 3 different ways. The builder's shell axe test fails when I put the round 1 markup back.

The other round 2 changes also hold:
- `requireMe()` runs first in the layout, the home page and `searchRecords`;
- its 8 unit cases and 2 scan cases pass, and the scan fails for a page, a `"use server"` module or an inline `"use server"` without the call;
- both e2e files refuse a non-local Supabase URL before any test runs;
- the dependency change is exactly the 4 lines described.

All gates pass. My full round 1 spec passes again (20 of 20), so nothing regressed. **No defects.**

## R2.1 Gates in my scratch copy

Run with no `NEXT_PUBLIC_*`, `KIGANTO_*`, `E2E_*` or `CI` variables (`env | grep -c` printed 0):

```
lint exit=0                       $ eslint
format:check exit=0               All matched files use Prettier code style!
typecheck exit=0                  ✓ Types generated successfully
test exit=0                       Test Files  34 passed (34)
                                       Tests  525 passed (525)
build exit=0                      ✓ Compiled successfully in 17.5s
                                  ✓ Generating static pages using 3 workers (9/9) in 1974ms
  Route (app)
  ┌ ◐ /
  ├ ○ /_not-found
  ├ ƒ /auth/callback
  ├ ƒ /auth/signout
  ├ ◐ /login
  ├ ○ /login/test
  └ ◐ /no-access
```

I copied my own QA specs into the scratch copy while these gates were running. To make sure they had no effect, I moved them out and ran lint, format:check and typecheck again: all three exit 0.

**`pnpm install --frozen-lockfile --offline`** (the dependency check, item 5): exit 0.
```
✓ Lockfile passes supply-chain policies
· Lockfile is up to date, resolution step is skipped
Packages awaiting approval:
  @tanstack/react-table  skills
```
The approval notice is the same as in round 1. I approved nothing.

**`supabase test db`**, from this worktree's config on a fresh reset ("Finished supabase db reset on branch p1-t08."):

```
/Users/ADMIN/Downloads/admin_panel-p1-t08/supabase/tests/search/search_rpc.test.sql       (Wstat: 0 Tests: 102 Failed: 4)
  Failed tests:  61-62, 65, 68
Files=19, Tests=3396, 20 wallclock secs
Result: FAIL
```

- 19 files and 3396 tests: P1-T05b's `audit_hardening.test.sql` is new since round 1, and it passes (`ok`).
- Only the 4 known KG-1017 cases fail, all in `search_rpc.test.sql`.
- `grep -c "^not ok"` counted 0, because the failing lines are inside the TAP subtest output.

**CI-like e2e** (`CI=1 pnpm e2e`, after `rm -rf .next`, on a second fresh reset; Playwright builds the app and runs `pnpm start`):

```
  2 skipped
  43 passed (1.2m)
e2e exit=0
```

- **Skips:** the same 2 as in round 1. F1's "is a 404 page where it is switched off" (the switch is on in this run), and `finds the tasks record "KG-1017"`, which waits for P1-T04.
- **Stability:** 0 retries, flaky or failed tests; 0 "unstable" lines.
- **Server log:** the only messages are the expected refusals:
  - `callback: code exchange failed (pkce_code_verifier_not_found)`;
  - `sign-out refused (cross-site)`, twice;
  - `sign-out refused (no-origin)`.
- **axe:** the builder's test (`/ passes axe … at desktop and 375 px, by day and by night`) passed, with the same "axe incomplete" lines as the builder reported (15 `color-contrast` nodes at 1280 px). The axe self-check passed too: `finds known violations and fails on them` and `passes a page with none`.

## R2.2 D1: my own axe run and the names by ear

**axe 4.14.1, my own spec** (`qa-r2.spec.ts`, scratch only). Tags: wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22a and wcag22aa.
- **Roles:** founder (Asha), hr (Kavya), employee (Jai) and portal_admin (Nikhil).
- **Each role:** a fresh browser context with `colorScheme` light or dark, at 1280 × 720 and 375 × 812, on `/` and then on `/no-access`.
- **Plus:** `/no-access` for a signed-in person with no person record (Lokesh, unlinked), in the same 4 views.
- **Theme:** the `dark` class matched the scheme on every `/` view and every unlinked `/no-access` view. I did not record it for the linked `/no-access` views.

| Page | Views checked | Violations | Incomplete |
|---|---|---|---|
| `/`, 4 roles | 16 | **0** | founder at 1280 px: `color-contrast` on 15 nodes (both themes; see below). None for the other 3 roles. |
| `/no-access`, the same 4 linked people ("You do not have access to that page") | 16 | **0** | 0 |
| `/no-access`, unlinked ("This account has no access yet") | 4 | **0** | 0 |
| `/` with the sidebar folded, 4 roles, day | 4 | **0** | 0 |

Total: 0 violation nodes in 40 page states. Screenshots: `qa/r2/r2-no-access-{1280,375}-{light,dark}.png`.

**By ear:** names as Chromium's accessibility tree gives them to a screen reader (CDP `Accessibility.getFullAXTree`, ignored nodes left out), with Playwright's `ariaSnapshot` as a cross-check.

| Control | Shows on screen | Name in Chromium's tree | Verdict |
|---|---|---|---|
| Sidebar brand link (desktop) | "K" tile, "Company OS" | `link: "Company OS home"` | Starts with the visible words. The "K" tile is `aria-hidden`. |
| Mobile home link (375 px) | "K" | `link: "K , Kiganto OS home"` | Starts with "K". See note (a). |
| Top-bar search button | "Search" and "Ctrl K" (desktop); icon only (375 px) | `button: "Search"` in every view | The `<kbd>` hint has `aria-hidden="true"` in every view. No node in the tree carries "Ctrl K" except the home page's own sentence ("…search with Ctrl K (⌘K on a Mac)…"). `aria-keyshortcuts="Control+K Meta+K"` is still set. |
| Account menu button | initials, e.g. "AT" | `button: "AT, account menu for Asha T."`; also "KT, … Kavya T.", "JT, … Jai T.", "NT, … Nikhil T." | Starts with the initials shown. |

- **Folded sidebar:** the brand link is still one link named "Company OS home". The words take a 1 × 1 px box (`sr-only`), and axe finds nothing.
- **Focus after closing the palette:** Escape returns focus to the Search button (`b === document.activeElement` is true). My round 1 probe read the button's `aria-label` and now prints null, only because that attribute was removed.

**Judging the mobile "K, Kiganto OS home" link: acceptable.**
- The link shows one letter, "K". Its name now starts with that letter as a word, so a voice-control user can say "click K" or "click Kiganto OS home". axe can now decide the rule (no longer "incomplete").
- (a) In a real browser the name is "K **,** Kiganto OS home", with a space before the comma. The `sr-only` span is positioned absolutely, so Chromium treats it as a separate block and adds a space. Screen readers read it the same way.
  - The unit test in `AppShell.test.tsx` checks "K, Kiganto OS home" in jsdom, which ignores CSS, so it checks a slightly different string from what browsers compute.
  - No user impact; noted only.
- (b) Two notes, not defects:
  - When folded, the sidebar brand link also shows only the "K" tile, but is named "Company OS home". By the builder's own reasoning for the mobile link, "click K" would not match it. axe passes it, because the name comes from the content and the "K" is `aria-hidden`.
  - The same "home" link is named "Company OS home" on desktop and "K, Kiganto OS home" on mobile. This is not a WCAG 3.2.4 failure: at each width it is consistent across pages. Aligning the product name in one place later would be tidier.

**The 15 nodes axe calls "incomplete" at 1280 × 720.**
- axe's reason: "Element's background color could not be determined because it's partially obscured by another element".
- They sit below the visible part of the sidebar's scrolling list, from "Studio" down to "Audit log", plus the "Admin" group heading.
- I measured them with a script, converting every CSS colour to sRGB through a canvas and blending each background layer up to the first solid one:

| Theme | 14 item labels (14 px) | "Admin" heading (12 px, `text-tertiary`) | Reference: "Inbox" (in view, axe measured it) |
|---|---|---|---|
| Day | rgb(52,59,76) on rgb(255,255,255): **11.19:1** | rgb(101,109,124) on white: **5.21:1** | 11.19:1 |
| Night | rgb(201,207,220) on rgb(10,11,15): **12.59:1** | rgb(129,137,155) on rgb(10,11,15): **5.61:1** | 12.59:1 |

- Every value is above 4.5:1.
- After scrolling the list to the bottom, axe again found 0 violations and 14 "incomplete" nodes. These are now the items scrolled off the top: the cause is the scroll area, not the colours.
- Screenshots: `qa/r2/r2-sidebar-scrolled-{light,dark}.png`.

## R2.3 The axe helper and its self-check (`web/e2e/helpers/axe.ts`, `axe.spec.ts`)

**How it works:**
- `expectNoAxeViolations` ends with `expect(violations).toEqual([])`, so any violation fails the test.
- axe's "incomplete" results are only noted, as an annotation and a log line.
- The runOnly tags are the six WCAG A and AA tags.

**Mutations,** each tried in my scratch copy, run with a config that has no web server, then reverted:

| Mutation | `axe.spec.ts` result |
|---|---|
| none (baseline) | 2 passed |
| `axeCheck` returns no violations (`findings([])`) | `✘ finds known violations and fails on them`, 1 failed, 1 passed |
| `expectNoAxeViolations` no longer asserts | `✘ finds known violations and fails on them`, 1 failed, 1 passed |
| runOnly tags cut to `wcag2a` only | `✘ finds known violations and fails on them`, 1 failed, 1 passed |

So the self-check cannot pass with a helper that checks nothing, asserts nothing, or runs the wrong rules.

**End to end:** I put the round 1 brand markup back (`aria-label="Kiganto OS home"` and an `aria-hidden` "Company OS"), rebuilt, and ran the builder's `shell.spec.ts -g "passes axe"`:

```
shell axe test exit=1
    Error: axe on / at 1280 px by day
    +     "rule": "label-content-name-mismatch",
    +       "a[aria-label=\"Kiganto OS home\"]",
  1 failed
```

The markup was then reverted: 0 changed files in `web/src`.

## R2.4 `requireMe()` (security L-1)

**Where it is called** (read in the diff): `(app)/layout.tsx` (`SignedInShell` calls `requireMe()` before anything else), `(app)/page.tsx` (`await requireMe()` on its first line) and `searchRecords` (`requireMe()` before the query is parsed). In each, only a `MeUnavailableError` is caught; the redirect is thrown on.

**Unit cases** (`vitest --reporter=verbose`): 8 `requireMe()` cases and 2 scan cases pass, among 14 in the two files:

```
✓ requireMe() > returns the person behind the session
✓ requireMe() > sends a session with no person (not linked, exited) to /no-access
✓ requireMe() > sends a request with no claims to /login
✓ requireMe() > sends a request with a claims error to /login
✓ requireMe() > sends a request with claims without a subject to /login
✓ requireMe() > keeps a safe deep link for after sign-in, and drops an unsafe one
✓ requireMe() > sends everyone to /login while sign-in is not set up
✓ requireMe() > lets 'the database could not answer' through to the error boundary
✓ pages and Server Functions under (app) > are found (the scan works)
✓ pages and Server Functions under (app) > all call requireMe()
✓ AppShell > names each control starting with the text it shows (WCAG 2.5.3)
      Tests  14 passed (14)
```

**The scan, tried with probe files** in my scratch copy. Each probe was removed again afterwards (`git status` on `web/src` shows 0 changes):

| Probe | Scan result |
|---|---|
| baseline | 10 passed |
| `app/(app)/qa-probe/page.tsx` without the call | **fails**: `expected [ 'app/(app)/qa-probe/page.tsx' ] to deeply equal []` |
| `components/qa-probe-action.ts` with `"use server"` and no call | **fails**: `[ 'components/qa-probe-action.ts' ]` |
| an inline `"use server"` inside a function in a component file | **fails**: `[ 'components/qa-inline-action.tsx' ]` |
| a second exported function added to `search-action.ts`, without the call | passes (limit) |
| `import { requireMe }` plus `// await requireMe()` in a comment only | passes (limit) |
| a plain data loader, `lib/data/qa-loader.ts` (no directive) | passes (limit, as the coordinator noted) |
| a route handler, `app/(app)/qa-api/route.ts` | passes (limit) |
| a nested `app/(app)/qa-nested/layout.tsx` | passes (limit) |
| a page in another route group, `app/(qa)/qa-outside/page.tsx` (no (app) layout at all) | passes (limit) |
| a `.jsx` page under (app) | passes (limit) |

**What the scan cannot see** (for the architect; not defects today, since the code has one page and one Server Function, and both call it):
- it matches text, file by file, so it cannot tell whether each exported Server Function calls `requireMe()` first, or calls it at all outside a comment;
- it does not look at plain-module data loaders, route handlers or nested layouts under (app);
- it does not look at pages outside `app/(app)`, or at `.js`/`.jsx` files.

A per-function wrapper, or a scan of `route.ts` and loader folders, would close most of this when P2 adds them.

**In the browser:**
- **A person who leaves mid-session:** sales_ops Gauri searched "Mock" ("2 records found."). She was then set to exited, and her next search went to **`/no-access`** ("This account has no access yet"), with no Main nav and no "Mock Motors" on the page.
- **Replaying the captured `searchRecords` call:**

  | Session | Result |
  |---|---|
  | none | 307 to `/login` (the proxy) |
  | unlinked | 200 with `x-action-redirect: /no-access;push` and no `"ok"` or "Mock Motors" in the body |
  | exited | 200 with `x-action-redirect: /no-access;push`, no `"ok"`, no "Nikhil" |

- **An exited person reloading `/`:** the HTML has neither the name nor `aria-label="Main"`, and the browser settles on `/no-access` ("This account has no access yet", 0 Main nav).

## R2.5 The Supabase URL guard (security L-3)

Both specs call `requireLocalSupabaseUrl(SUPABASE_URL)` at the top level, and their ready and skip conditions use `isLocalSupabaseUrl`. With `--list`, which loads the files but runs no test and starts no server (`remote.example` is a reserved name, so nothing was contacted):

```
e2e/shell.spec.ts | https://remote.example | exit=1 | 2 guard errors | Total: 0 tests in 0 files
e2e/shell.spec.ts | http://127.0.0.1:54321@remote.example | exit=1 | 2 guard errors | Total: 0 tests in 0 files
e2e/shell.spec.ts | http://127.0.0.1:54321 | exit=0 | 0 guard errors | Total: 12 tests in 1 file
e2e/f1-sign-in.spec.ts | https://remote.example | exit=1 | 2 guard errors | Total: 0 tests in 0 files
e2e/f1-sign-in.spec.ts | http://127.0.0.1:54321@remote.example | exit=1 | 2 guard errors | Total: 0 tests in 0 files
e2e/f1-sign-in.spec.ts | http://127.0.0.1:54321 | exit=0 | 0 guard errors | Total: 15 tests in 1 file
```

No other e2e file reads `NEXT_PUBLIC_SUPABASE_URL`. I also ran 21 tricky URLs through `isLocalSupabaseUrl` directly, with Node 26 importing `local-db.ts`.

**Accepted** (6 inputs), all of which a URL parser turns into 127.0.0.1 or localhost:
- `http://127.0.0.1:54321` and `http://localhost:54321/`;
- `http://127.1:54321` and `http://0x7f000001:54321`;
- `http://LOCALHOST:54321` and `http://localhost:54321/.`

**Refused** (15 inputs):
- lookalike hosts: `http://localhost.:54321` and `http://127.0.0.1.nip.io:54321`;
- a path: `…/rest/v1` and `/../x`;
- `@` tricks: `http://127.0.0.1:54321@remote.example` and `http://remote.example#@127.0.0.1`;
- IPv6 forms: `[::1]` and `[::ffff:127.0.0.1]`;
- the hosted form `https://abcd.supabase.co`;
- stray whitespace: a trailing tab and a leading space;
- the wrong scheme: `HTTP://`;
- port 65536;
- malformed URLs: `http:/127.0.0.1:54321` and `http:127.0.0.1`.

`requireLocalSupabaseUrl("")` passes, so the tests skip as before. `requireLocalSupabaseUrl("https://remote.example")` throws.

## R2.6 The dependency (G-18)

`git diff 431971f dc4b7cc -- web/package.json web/pnpm-lock.yaml` shows exactly 4 added lines:
- `"axe-core": "4.14.1",` in `devDependencies`;
- `axe-core: specifier: 4.14.1, version: 4.14.1` in the lockfile's importer entry.

There is no new `packages:` or `snapshots:` entry. `pnpm install --frozen-lockfile --offline` worked in my fresh scratch copy (R2.1).

## R2.7 No regressions from round 1

I ran my full round 1 spec again (`qa-p1t08.spec.ts`, 20 tests) against the production build of dc4b7cc on a fresh database. **20 passed (2.4m).** Four small changes, none weakening a check:
- the account-menu locator now uses the new name;
- the two Server Function expectations now look for the redirect instead of the removed `no_access` answer;
- the palette helper now waits for a closing animation (the round 1 race);
- the axe tags now include `wcag22a`.

| Area | Round 2 result |
|---|---|
| Menu for all 14 roles | Sidebar hrefs and the More sheet equal my §3 expectations. Bottom bar: Home/Inbox/Tasks/Update (13 roles), Home/Inbox (portal_admin). Forbidden URL 404. No sideways scroll at 375 px. |
| ⌘K scope, 14 roles | Same table as §4, identical letter for letter (e.g. founder TTTT with Pages/Brands/People/Leads, sales_exec FFFT with his own lead only, hr FFFT with Pages/People). |
| Palette behaviour | Ctrl+K and Meta+K open and close it. Debounce: 1 call (40 ms typing), 3 calls (350 ms). Limit: People 5. Wildcards: "Nothing found for “%%”.". Over 100 characters: "Search uses up to 100 characters.". `aria-selected` on 1 option. 0 focus escapes. Enter opens `/brands/mock-motors`. "Searching…". The error text shows for a network abort and for an HTTP 500. |
| Session | No cookie: 307 to `/login`. Unlinked or exited: redirect to `/no-access`. Sign-out leaves 0 auth cookies; Back shows `/login` then `/login?next=%2Fno-access`; Forward shows `/login`. |
| Error states | Layout ErrorState: 0 leaks, Try again recovers, ACL the same before and after. |
| Theme | All 4 no-JS combinations correct before hydration; the script is in `<head>`; persists per device; another device is not dark; 0 console errors. |
| Mobile and accessibility | 768 px: sidebar. 375 px: bottom bar. 0 sideways scroll (shell, sheet, palette, no-access, login). 0 focus escapes from the More sheet; focus returns to "More". Reduced motion 1e-05 s. Skip link to `#main`. Focus ring by keyboard: day 2px solid rgb(36,81,245), night 2px solid rgb(61,97,245) (`:focus-visible` true). **axe: 0 violations** on login, shell day, palette, shell night, mobile, sheet and no-access (round 1 had D1 on the shell). |

**Informational, unchanged since round 1 (I3):** a copied set of pre-sign-out cookies still renders the shell (`replayAfterSignOut: shell 1, name true`). P1-T06r on p1-foundation is recorded in LOG.md (line 105) as closing this gap once it merges. It is not P1-T08 code.

## R2.8 Defects

None.

## R2.9 Notes (not defects)

1. In the browser, the mobile home link's name is "K , Kiganto OS home", with a space before the comma, while the jsdom unit test expects "K, Kiganto OS home". No user impact (R2.2 a).
2. The folded sidebar's "K" brand link is named "Company OS home", and the product is named "Company OS" on desktop but "Kiganto OS" on mobile. Both are naming consistency only; axe passes both (R2.2 b).
3. The `requireMe` scan has limits: one Server Function per file, a call in a comment, route handlers, nested layouts, plain loaders, pages outside (app), and `.js` files (R2.4). Worth tightening before P2 adds pages, loaders or route handlers.
4. The "incomplete" sidebar contrast comes from the scrolling list. Every label measures 5.21:1 or more (R2.2).

PASS

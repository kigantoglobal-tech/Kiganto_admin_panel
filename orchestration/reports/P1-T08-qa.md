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

# P1-T08a build report, round 1

Builder: frontend-engineer. Date: 2026-12-22. Worktree `admin_panel-p1`, branch `p1-foundation`. Not committed.

## Changed files

All new, all inside the task's write paths:

- `web/src/lib/format.ts`
- `web/src/lib/format.test.ts` (25 tests)
- `web/src/lib/deeplink.ts`
- `web/src/lib/deeplink.test.ts` (17 tests)
- `web/src/lib/nav.ts`
- `web/src/lib/nav.test.ts` (40 tests)

Nothing else was written. `supabase/**` and `web/src/types/database.ts` (P1-T01) were not touched. `nav.test.ts` reads `spec/schema.json` and imports the `Database` type from `web/src/types/database.ts`; both are read-only uses. No dependency was added (G-18).

## What was done (short)

**`format.ts`: money, dates and times (G-08, G-09, G-10)**

- Money comes in as whole paise (`number | bigint`). Every step uses `bigint` or digit strings, never a float.
  - `formatRupees(paise, { paise: "auto" | "always" | "never", missing })` uses Indian grouping: ₹1,25,000 and ₹1,23,45,67,890.
  - The paise rule: `auto` (the default) shows paise only when there are some (₹1,25,000 or ₹1,25,000.50). `always` is for invoices (₹1,25,000.00). `never` rounds half away from zero to whole rupees, for tables and totals.
  - `formatRupeesCompact` is for KPI tiles: ₹1.25L, ₹2.5Cr, and the whole-rupee form below ₹1 lakh.
  - `parseRupees(text)` reads form and CSV text into paise using string and integer maths. It accepts "1,25,000.50", "125,000.5", "₹ 1,25,000" and "Rs. 500". It returns `null` for more than 2 decimals, misplaced commas, letters, exponents, or amounts above 2^53−1 paise.
  - `toRupeesString(paise)` writes plain rupee text ("125000.50") for form defaults and CSV files.
- Missing values (`null`/`undefined`) render as `MISSING` ("—") or a label the caller passes. `MISSING_LABEL` holds the G-10 phrases ("Update not submitted", "data incomplete", "not reviewed"). A missing value never renders as ₹0.
- Malformed input throws `RangeError` rather than showing a wrong value: a float or unsafe number for paise, a timestamp without a zone, or an impossible date.
- Dates and times are shown in Asia/Kolkata. `Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hourCycle: "h23" })` supplies only the numeric parts. Weekday and month names and am/pm come from fixed tables, so the output does not vary with the ICU version (recent ICU writes "Sept" for en-IN).
  - `formatDate` gives "Tue 5 Jan", and adds the year when it is not the current IST year.
  - `formatTime` gives "12:30 am", or "6:00 pm IST" with `zone`.
  - `formatDateTime` combines the two.
  - `istDateKey` gives "YYYY-MM-DD" in IST, for chat day separators.
  - `formatRelative(value, { now })` gives "just now", "5 min ago", "3 h ago", "in 2 days", and the date from 7 days away. `now` can be injected for tests.
- Timestamps are read without `Date.parse`. Accepted forms: `Z` or `±hh[:mm]` offsets, the Postgres text form "2027-01-04 19:00:00+00", and microseconds. A date-only string ("2027-01-05") is read as that calendar day in India (midnight IST).

**`deeplink.ts`: links into a remark or alert (docs/03 §2, docs/09 §3)**

- Builders: `withThread(href, id, { messageId })` (writes `?thread=` and `&msg=`), `withAlert`, `withTab(href, tab | null)` and `withoutOverlay`.
  - They keep every other query parameter and the `#anchor`, and work on "/paths" and absolute http(s) URLs.
  - A thread replaces an alert and the other way round, so only one window is ever asked for.
  - They throw `TypeError` on a non-UUID id (ids are `uuid` in the spec), a non-slug tab, or an href that is not "/..." or http(s). Protocol-relative `//host` and `/\host` are rejected.
- Parser: `parseDeepLink(input, { tabs })` never throws. It accepts a query string, an href, `URLSearchParams` (also Next's `useSearchParams()`) or a page's `searchParams` object.
  - A non-UUID id or a repeated parameter is ignored.
  - A link with both `thread` and `alert` opens nothing.
  - A bad `msg` drops only the message; the thread still opens.
  - `tab` must be a slug, and must be one of the page's tabs when the page passes them.
  - Ids are lower-cased. Whether the person may see the record stays with RLS (N3).

**`nav.ts`: sidebar items per role (docs/09 §2 and §4, docs/04 §3)**

- `APP_ROLES` and `AppRole` are a local copy of the `app_role` enum, marked `TODO(P1-T08)` to switch to the generated `Database` type. Tests check the copy against both `spec/schema.json` and the generated type.
- `navForRole(role, { department })` returns links and groups (Work, Agency, Admin) in the docs/09 §2 order. Each item has a sentence-case label, an href from the FILE_STRUCTURE route list and a lucide icon name. Groups with no links are dropped.
- Team leads and employees see their own department's delivery page when `department` (a `departments.code`) is passed.
- `flattenNav` is for the mobile "More" sheet and the command palette. `activeHref(pathname, entries)` returns the longest matching link, for the current-page highlight.
- The header comment says it is UI only and that access is enforced in Postgres (G-04).

Sidebar per role, printed from `nav.ts` with no department passed:

| Role | Sidebar |
|---|---|
| `founder` | Home, Inbox, Brands, Sales, Billing, Client reports, Work (Tasks, Projects, Updates, Weekly summaries, Calendar), Agency (Content calendar, Ads, SEO, Influencers), Studio, AI and Tech, KPIs, People, Hiring, Decisions, Admin (Settings, Alert rules, Role profiles, People and roles, Integrations, Sync runs, Imports, Audit log) |
| `business_head` | Home, Inbox, Brands, Sales, Billing, Client reports, Work (Tasks, Projects, Updates, Weekly summaries, Calendar), Agency (Content calendar, Ads, SEO, Influencers), Studio, AI and Tech, KPIs, People, Hiring, Decisions, Admin (Settings, Alert rules, Role profiles, People and roles, Integrations, Sync runs, Imports) |
| `digital_marketing_head` | Home, Inbox, Brands, Client reports, Work (Tasks, Projects, Updates, Weekly summaries, Calendar), Agency (Content calendar, Ads, SEO, Influencers), KPIs, People, Decisions |
| `operations_head` | Home, Inbox, Brands, Work (Tasks, Projects, Updates, Weekly summaries, Calendar), Agency (Content calendar, Ads, SEO, Influencers), Studio, AI and Tech, KPIs, People, Decisions |
| `sales_head` | Home, Inbox, Brands, Sales, Billing, Work (Tasks, Projects, Updates, Weekly summaries, Calendar), Agency (Content calendar, Ads, SEO, Influencers), Studio, KPIs, People, Decisions |
| `sales_exec` | Home, Inbox, Sales, Work (Tasks, Projects, Updates, Calendar), KPIs, People |
| `sales_ops` | Home, Inbox, Brands, Sales, Work (Tasks, Projects, Updates, Calendar), KPIs, People |
| `account_manager` | Home, Inbox, Brands, Sales, Billing, Client reports, Work (Tasks, Projects, Updates, Calendar), Agency (Content calendar, Ads), KPIs, People, Decisions |
| `team_lead` | Home, Inbox, Brands, Work (Tasks, Projects, Updates, Weekly summaries, Calendar), KPIs, People, Hiring, Handover, Decisions, plus their department's page |
| `employee` | Home, Inbox, Brands, Work (Tasks, Projects, Updates, Calendar), KPIs, People, plus their department's page |
| `hr` | Home, Inbox, Work (Tasks, Updates, Calendar), KPIs, People, Hiring, Handover, Admin (Role profiles, Imports) |
| `talent` | Home, Inbox, Work (Tasks, Updates, Calendar), KPIs, People, Hiring |
| `finance` | Home, Inbox, Brands, Sales, Billing, Work (Tasks, Updates, Calendar), KPIs, People, Admin (Imports) |
| `portal_admin` | Home, Inbox, Work (Calendar), People, Admin (Settings, Alert rules, Role profiles, People and roles, Integrations, Sync runs, Imports, Audit log) |

Department page for team leads and employees:

| Department | Page |
|---|---|
| `social_media` | Content calendar |
| `performance_ads` | Ads |
| `seo` | SEO |
| `influencer` | Influencers |
| `studio` | Studio and Content calendar |
| `ai`, `tech` | AI and Tech |
| any other, or none | no delivery page |

## Commands run and real output (lint, typecheck, unit, supabase test db, spec check, e2e)

```
$ pnpm -C web install --frozen-lockfile
Packages: +601 (100% reused)
✓ Lockfile passes supply-chain policies
· Lockfile is up to date, resolution step is skipped
Packages awaiting approval:
  @tanstack/react-table  skills
Run "pnpm approve" to review the packages awaiting approval.
Done in 48.1s using pnpm v12.30.1

$ pnpm -C web exec prettier --write src/lib/format.ts src/lib/format.test.ts src/lib/deeplink.ts src/lib/deeplink.test.ts src/lib/nav.ts src/lib/nav.test.ts
(all six formatted)

$ pnpm -C web lint
$ eslint
lint exit: 0

$ pnpm -C web format:check
$ prettier --check .
Checking formatting...
All matched files use Prettier code style!
format:check exit: 0

$ pnpm -C web typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
typecheck exit: 0

$ pnpm -C web test
$ vitest run
 RUN  v5.1.2 C:/Users/ADMIN/Downloads/admin_panel-p1/web
 Test Files  4 passed (4)
      Tests  83 passed (83)
   Start at  18:35:12
   Duration  11.89s (environment 69%, setup 25%, import 2%, transform 2%, tests 1%)
test exit: 0
```

83 tests = 82 new (format 25, deeplink 17, nav 40) + 1 existing (`src/app/page.test.tsx`). The verbose run (`pnpm -C web exec vitest run --reporter=verbose`) listed every test with ✓ and no failures.

**Mutation checks.** To show the tests catch real faults, each helper was broken on purpose. The files were restored from backups afterwards, and `diff` against the backups is identical.

| Mutation | Result |
|---|---|
| 1. Western grouping (`\d{3}`) instead of Indian | 4 format tests fail |
| 2. `timeZone: "UTC"` instead of IST | 5 format tests fail |
| 3. Missing money rendered as 0 | "shows missing money as missing, never as ₹0" fails |
| 4. `isUuid` accepts any string | 4 deeplink tests fail |
| 5. `portal_admin` added to Brands | 2 nav tests fail |
| 6. Float parsing, `Math.round(parseFloat(x) * 100)` | first run: **passed all tests** |
| 7. A role removed from the local `AppRole` union | `tsc` fails: `nav.test.ts(74,11): error TS2322: Type 'true' is not assignable to type 'false'` |

On mutation 6: float parsing with rounding is only wrong near 2^53 paise. I added the real counterexamples that a Node search found ("90071992547409.01" becomes …902 as a float, and three more) and a round-trip sweep near `Number.MAX_SAFE_INTEGER`. After that, mutation 6 makes 2 tests fail.

**Not run:**

- `supabase test db` and `python spec/spec.py`: this task changes no database or spec, and the brief said not to run Docker or Supabase.
- e2e: pure helpers with no UI, so no Playwright spec and no screenshots.

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| Paise round-trip without floats | `format.test.ts`: "round-trips paise through rupee text without floats" (about 2,000 values incl. ±`MAX_SAFE_INTEGER`, through `toRupeesString`, `formatRupees` auto and always) and "is exact where floats are not". The float mutation (6) fails these tests. `bigint` above 2^53 is formatted exactly ("formats bigint paise beyond the safe integer range exactly"). Floats and NaN are refused with `RangeError`. |
| Indian grouping | "uses Indian grouping": ₹1,25,000, ₹1,23,45,67,890. Compact ₹1.25L and ₹2.5Cr in "uses L and Cr for tiles". Mutation 1 fails these tests. |
| IST across UTC midnight | "moves to the next IST day across UTC midnight": `2027-01-04T19:00:00Z` gives "Tue 5 Jan", "12:30 am", `istDateKey` "2027-01-05"; 18:29:59Z stays 4 Jan at 11:59 pm. "changes year at IST midnight, not UTC midnight" also passes. Mutation 2 fails these tests. |
| Missing values never shown as 0 | "shows missing money as missing, never as ₹0" (also asserts the output has no "0"), "shows missing times as missing", plus caller labels "data incomplete", "not reviewed", "Update not submitted". Mutation 3 fails this test. |
| Deep links round-trip and reject bad input | `deeplink.test.ts`: "round-trips what the builders write" (thread + msg + tab, then alert, then cleared); 9 bad ids, repeated params, thread with alert, bad tabs, unsafe hrefs (`//evil.test/x`, `/\evil.test`, `javascript:`), all rejected. Mutation 4 fails these tests. |
| Every role has a nav list | `nav.test.ts`: `it.each(APP_ROLES)` "gives %s a nav list that starts with Home and Inbox" (14 passing tests); the role list equals `spec/schema.json` `app_role` and the generated `Database` enum; only known routes, no duplicates, no empty groups; sentence-case labels, no emoji, every icon exported by lucide-react 1.94.0; docs/04 §3 matrix checks. |

## TODO(Q-xx) defaults used

None. There is one `TODO(P1-T08)` in `nav.ts`: replace the local `APP_ROLES` copy with `Database["public"]["Enums"]["app_role"]`. The generated file now exists (P1-T01 commit `b43dfba`), and `nav.test.ts` already proves at compile time that the two are the same set.

## Anything outside the write paths that is needed

Nothing is needed outside the write paths. LOG.md was not written; it is not in this task's paths, and `/build-next` appends it on PASS.

### Decisions for the architect

**Nav: where docs/04 and docs/09 disagree, and what I chose.**

1. **Tasks and Updates.**
   - Conflict: docs/09 §4 lists `/tasks` and `/updates` for "all", but docs/04 §3 gives HR, Talent and Finance "—" on Tasks and projects, and Portal Admin "—" on both.
   - Chosen:
     - Tasks and Updates go to every role except Portal Admin. People in any role can be assignees and fill daily updates, and docs/04 §1 says Portal Admin sees no business records.
     - Projects go only to roles with docs/04 §3 reach.
     - Calendar goes to all roles (docs/09).
2. **Delivery pages.** docs/04 §3 lumps content, ads, SEO, influencer and studio into one row. Chosen:
   - For scoped roles, docs/09 §4 decides. The Account Manager gets Content calendar and Ads only, not SEO, Influencers or Studio, even though docs/04 gives AM "S" on the row.
   - The Head of Sales gets all five (docs/04 "R") but not AI and Tech.
   - The Operations Head gets all six. Granted units are data, and RLS scopes the rows.
3. **Department option.** Team leads and employees get their department's page through `navForRole(role, { department })`.
   - P1-T08 must pass the home `departments.code` from `getMe()`.
   - The codes are hard-coded from `reference.sql`: `social_media`, `performance_ads`, `seo`, `influencer`, `studio`, `ai`, `tech`.
   - The Studio department also gets Content calendar (docs/09 §4 "Social, Studio, AM").
4. **Sales and Client reports.**
   - Finance gets Sales (docs/04 "R"), although docs/09 §4 says "sales roles, AM". Team leads ("brief only") do not get it.
   - Founder and Business Head get Client reports (docs/04 §1 "everything"), although docs/09 §4 names only AM and DMH.
5. **Handover** goes only to team leads and HR (docs/09 §4, F24), not Founder or Business Head.
6. **Admin group.** docs/09 §4 says `/admin/*` is for Admin, Founder and BH. Chosen:
   - HR also gets Role profiles (spec: `role_profiles` is written by Founder, BH and HR) and Imports (docs/04 "import people").
   - Finance gets Imports (docs/04 "import billing").
   - Audit log goes to Founder and Portal Admin only (docs/04 §3).
7. **Personal settings.** `/settings` is not in the sidebar; I assumed it sits in the top-bar avatar menu. P1-T08 can add it.

**Formatting choices.**

8. **Missing marker.** The default is "—". Pages that need a word pass `MISSING_LABEL.*`.
9. **Malformed input throws.** A float for paise, a zone-less timestamp or an impossible date throws `RangeError`. The page's error boundary then shows ErrorState instead of a wrong value. If the architect prefers to render the missing marker in these cases, the change is one line per function.
10. **`parseRupees` returns `number | null`.** PostgREST and the generated types use `number` for `bigint`. Amounts above 2^53−1 paise (about ₹90 lakh crore) are rejected.
11. **Date format.** The year is added when it is not the current IST year. docs/09 shows "Wed 24 Dec" with no year, which would be ambiguous across a year end.
12. **Relative time** counts whole elapsed 24-hour periods ("1 day ago"), not IST calendar days ("yesterday").

**Deep links.**

13. **`msg` is supported.** docs/03 §2 shows `?thread=…&msg=…`, so `msg` is handled though the task row names only `thread`, `alert` and `tab`.
14. **`?joiner=` is not handled.** It is docs/09 §8's own parameter; it is kept as an "other" param.
15. **Tab slugs** must match `^[a-z][a-z0-9_-]{0,39}$`. A page can pass its own tab list to reject unknown tabs.

### Other notes

- `pnpm install` reports "Packages awaiting approval: @tanstack/react-table skills" (pnpm 12 build-script approval). This does not affect lint, typecheck or tests. Someone should run `pnpm approve` or decide.
- Vitest prints a hint that jsdom is created once per test file (4 times). These helpers would run fine in the `node` environment, but the shared `vitest.config.mts` is outside this task's paths, so I left it.

---

# P1-T08a build report, round 2

Builder: frontend-engineer. Date: 2026-12-22. Input: `orchestration/reports/P1-T08a-qa.md` (round 1 FAIL, Defect 1) and the coordinator's round 2 list. Round 1 is commit `16aba06`. I checked that the six files were unchanged between `16aba06` and `HEAD` (`1f46697`) before editing. Not committed.

## Changed files

The same six files, all inside the task's write paths (`git diff --stat HEAD`):

```
 web/src/lib/deeplink.test.ts | 12 ++++++++
 web/src/lib/deeplink.ts      | 15 +++++++---
 web/src/lib/format.test.ts   | 61 +++++++++++++++++++++++++++++++++-----
 web/src/lib/format.ts        | 31 +++++++++++---------
 web/src/lib/nav.test.ts      | 70 ++++++++++++++++++++++++++++++++++++++++----
 web/src/lib/nav.ts           |  9 ++++--
 6 files changed, 163 insertions(+), 35 deletions(-)
```

Other agents have untracked or modified files in this worktree. I did not touch them:

- `web/.env.example` and `web/e2e/smoke.spec.ts` (modified);
- `web/src/app/(auth)/`, `web/src/app/auth/`, `web/src/lib/supabase/` and `web/src/proxy.ts`;
- `supabase/tests/rls/` and `supabase/tests/seed/`.

No dependency was added.

## What was done (short)

1. **Defect 1: `parseDeepLink` threw on malformed hrefs.**
   - `toParams` now wraps `new URL(input, BASE)` in `try/catch`. A failure returns empty params, so the result is `{ overlay: null, tab: null }`.
   - The JSDoc now says "Never throws" and "an href that is not a valid URL opens nothing".
   - New test "never throws: a malformed href opens nothing" covers the five QA inputs: `//[`, `https://`, `http://[::1`, `//exa mple.com/?thread=<uuid>` and `http://exa mple.com/?thread=<uuid>`.
2. **Compact money at the unit boundaries.**
   - `formatRupeesCompact` now chooses the unit after rounding:
     - whole-rupee form only if the amount, rounded to whole rupees, is below ₹1 lakh;
     - crore once the amount, rounded to hundredths of a lakh, reaches 100 lakh.
   - Results: ₹99,999.49 → "₹99,999", ₹99,999.50 → "₹1L", ₹99,99,499.99 → "₹99.99L", ₹99,99,500 → "₹1Cr", and the same for negatives.
   - New tests: "moves to lakh when rupees round up to 1 lakh", the extended "moves to crore when lakhs round up to 100", and a sweep.
     - The sweep covers every paisa from ₹99,900 to ₹1,00,100, and the crore boundary in steps of 97 paise.
     - It asserts that "₹1,00,000" and "₹100L" never appear.
3. **Deprecated icon.**
   - Billing now uses `Receipt`. It means the same (invoices and billing), and it is not deprecated in lucide-react 1.94.0.
   - The package has no runtime deprecation flag. It marks deprecation only as `@deprecated` JSDoc on `declare const <Name>: LucideIcon;` in `dist/lucide-react.d.ts`: 19 of 2,199 icons, including `ReceiptIndianRupee` and `BadgeIndianRupee`.
   - New test "uses lucide icons that the installed package does not mark deprecated":
     - it finds the installed package through `createRequire(...).resolve("lucide-react")` and reads the typings named in its `package.json`;
     - it fails if any nav icon is undeclared or `@deprecated`;
     - it also asserts that the parse found more than 1,000 icons and at least one deprecated mark, so the check is known to work on this version.
   - The labels and icons test now covers every role × every delivery department and "no department" (`ALL_ENTRIES`).
4. **Relative time in full words (architect decision, G-14).**
   - The output is now "1 minute ago", "2 minutes ago", "1 hour ago", "3 hours ago", "1 day ago", "in 1 minute", "in 1 hour" and "in 2 days", with singular and plural. "just now" and "in under a minute" are unchanged.
   - The tests were updated, and a sweep checks every step of 7 min 13 s up to 7 days in both directions. In each, the wording must be exactly "N unit(s) ago" or "in N unit(s)", with no "min" or "h".

## Commands run and real output

```
$ pnpm -C web exec prettier --write src/lib/format.ts src/lib/format.test.ts src/lib/deeplink.ts src/lib/deeplink.test.ts src/lib/nav.ts src/lib/nav.test.ts
src/lib/format.ts 212ms (unchanged)
src/lib/format.test.ts 74ms
src/lib/deeplink.ts 27ms (unchanged)
src/lib/deeplink.test.ts 26ms (unchanged)
src/lib/nav.ts 33ms (unchanged)
src/lib/nav.test.ts 33ms

$ pnpm -C web lint
$ eslint
lint exit: 0

$ pnpm -C web format:check
$ prettier --check .
Checking formatting...
All matched files use Prettier code style!
format:check exit: 0

$ pnpm -C web typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
typecheck exit: 0

$ pnpm -C web test
$ vitest run
 RUN  v5.1.2 C:/Users/ADMIN/Downloads/admin_panel-p1/web
 Test Files  14 passed (14)
      Tests  232 passed (232)
   Start at  18:55:14
   Duration  22.80s (environment 60%, setup 26%, import 8%, tests 4%, transform 2%)
test exit: 0
```

The full run now has 14 files because the other agent's untracked test files under `web/` are included. To count this task's tests alone:

```
$ pnpm exec vitest run src/lib/format.test.ts src/lib/deeplink.test.ts src/lib/nav.test.ts src/app/page.test.tsx --reporter=verbose
 ✓ src/lib/format.test.ts > formatRupeesCompact > moves to lakh when rupees round up to 1 lakh
 ✓ src/lib/format.test.ts > formatRupeesCompact > moves to crore when lakhs round up to 100
 ✓ src/lib/format.test.ts > formatRupeesCompact > never shows a whole-rupee amount of 1 lakh or more, or 100L or more
 ✓ src/lib/format.test.ts > formatRelative > says how long ago in full words
 ✓ src/lib/format.test.ts > formatRelative > says how long until in full words
 ✓ src/lib/format.test.ts > formatRelative > never uses the short forms min or h, and agrees singular and plural
 ✓ src/lib/nav.test.ts > navForRole > uses lucide icons that the installed package does not mark deprecated
 ✓ src/lib/deeplink.test.ts > parseDeepLink > never throws: a malformed href opens nothing
 (… 80 more ✓, none failed)
 Test Files  4 passed (4)
      Tests  88 passed (88)
```

This task's tests: format 28 (was 25), deeplink 18 (was 17), nav 41 (was 40), so 87, plus the 1 existing home page test.

The QA inputs and the new boundaries, run directly in Node against the source:

```
"//[" -> {"overlay":null,"tab":null}
"https://" -> {"overlay":null,"tab":null}
"http://[::1" -> {"overlay":null,"tab":null}
"//exa mple.com/?thread=8f2c6a1e-3b4d-4c5e-9f60-7a8b9c0d1e2f" -> {"overlay":null,"tab":null}
"http://exa mple.com/?thread=8f2c6a1e-3b4d-4c5e-9f60-7a8b9c0d1e2f" -> {"overlay":null,"tab":null}
"?thread=8f2c6a1e-3b4d-4c5e-9f60-7a8b9c0d1e2f" -> {"overlay":{"kind":"thread","id":"8f2c6a1e-3b4d-4c5e-9f60-7a8b9c0d1e2f","messageId":null},"tab":null}
compact 9999949 -> ₹99,999
compact 9999950 -> ₹1L
compact 9999999 -> ₹1L
compact 10000000 -> ₹1L
compact 999949999 -> ₹99.99L
compact 999950000 -> ₹1Cr
compact 1000000000 -> ₹1Cr
relative -60000 -> 1 minute ago
relative -120000 -> 2 minutes ago
relative -3600000 -> 1 hour ago
relative -10800000 -> 3 hours ago
relative -86400000 -> 1 day ago
relative -172800000 -> 2 days ago
relative 60000 -> in 1 minute
relative 3600000 -> in 1 hour
relative 172800000 -> in 2 days
billing icon -> Receipt
```

**Mutation checks.** For each fix, I undid it on purpose, ran the tests, then restored the file from a backup; `diff` against the backups is identical.

| Mutation | Result |
|---|---|
| R2-M1. No `try/catch` around `new URL` | "never throws: a malformed href opens nothing" fails with `TypeError: Invalid URL` |
| R2-M2. Unit chosen before rounding (the round 1 code) | the lakh boundary test and the sweep fail |
| R2-M3. `ReceiptIndianRupee` back on Billing | `AssertionError: ReceiptIndianRupee is deprecated: expected true to be false` |
| R2-M4. "min" and "h" abbreviations | 3 relative-time tests fail |
| R2-M5. No plural "s" | 4 relative-time tests fail |

Not run, as in round 1: `supabase test db`, the spec check and e2e. There is no database, spec or UI change, and Docker and Supabase are not to be run.

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| Deep links round-trip and reject bad input | Round 1 tests pass, and the parser no longer throws: the five QA inputs give `{ overlay: null, tab: null }` (test, the Node run above, and mutation R2-M1) |
| Paise round-trip without floats; Indian grouping; IST across UTC midnight; missing never 0; every role has a nav list | Unchanged from round 1, and still green: 88 of 88 in these files, 232 of 232 in the full run |

## TODO(Q-xx) defaults used

None. `TODO(P1-T08)` in `nav.ts` stays: switch to the generated role type.

## Anything outside the write paths that is needed

Nothing.

Environment note: while I was working, `web/node_modules` in this worktree was briefly rewritten by another process. Around 18:51 its package links pointed into a scratchpad folder (`…/scratchpad/iso/web/node_modules/.pnpm`), and `lucide-react`'s typings were briefly missing. By 18:53 it had been reinstalled with links back to the worktree's own `.pnpm`. All the checks above ran after that and pass. I did not change `node_modules` myself in round 2.

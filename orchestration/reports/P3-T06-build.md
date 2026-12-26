# P3-T06 build report, round 1

SEO: `sync-seo` (Search Console and Google Analytics 4), `/agency/seo`, keywords and issues, and the brand's SEO tab. Worktree `wt/p3-t06`, branch p3-t06, from f0b7cf1. Nothing committed, nothing remote, no `.env*` read, no local e2e, no call to Google. The database results are from the private `kdb-t306` (removed), not the real stack.

**No recorded answers.** No Google account is connected. The fixtures were written by hand from Google's public reference; every website, number and keyword is made up, and the service account's key is made anew in every test run.

`alerts.run`, `alerts.targets`, `alerts.targets_known`, `private.call_edge_function`, `private.schedule_kiganto_jobs`, `audit.excluded_tables`, `private.column_guard_rules` and `private.can_read_record_content` are **not** touched. No function of an earlier migration is replaced.

## 1. What was built

| Scope | Where |
|---|---|
| Two connectors, service-account sign-in, fixtures, 14 tests | `supabase/functions/sync-seo/`, `_shared/google_sa.ts` |
| Columns, limits, three guards, `public.seo_overview`, three select policies made fast | `20261226170000_31_seo.sql` |
| `public.seo_sync_targets`, `seo_sync_write`, `seo_sync_done` (service_role only) | `20261226171000_32_seo_sync.sql` |
| `private.sync_registry_seo()`: `gsc.search.daily` at 20:33, 21:33, 22:33 UTC; `ga4.organic.daily` at 20:43, 21:43, 22:43 UTC | `20261226172000_14g_seo_cron.sql` |
| `/agency/seo` (websites, keywords, issues), a page for each website, keyword and issue, Add website | `web/src/app/(app)/agency/seo/` |
| The brand's SEO tab | `agency/seo/_components/BrandSeo.tsx`, `brands/_lib/brand.ts`, `brands/[slug]/page.tsx` |
| Setup steps in plain words; behaviour; who edits what | docs/08, docs/02 F13, docs/04 §3 note 9 |

**New columns** (spec first): `seo_sites.gsc_synced_at`, `gsc_error`, `ga4_synced_at`, `ga4_error`; `seo_keywords.active`; `seo_issues.due_on`. Unique: a website, a Search Console property and a GA4 property are each filed once.

**The sync.** Final days only from Search Console; Google Analytics without the running day, by the property's time zone. The last 14 days again on every run, back to the last read after an outage, 480 days for a new property. A day that is not in the answer is not written. One property without access is marked alone. An API that is off, or a removed key, stops the run and shows on the connection. When a website gets another property while a run reads the old one, that run writes nothing on it.

**One client's numbers on another client's brand.** One service account reads every client, so whoever types a property chooses whose numbers appear. The database therefore accepts only a Search Console property of the website itself, and each website and property once. For Google Analytics only "once" holds, because the number says nothing about the website.

**Alerts: no new rule.** docs/03 names no SEO rule, so none was invented and the pinned rule counts are unchanged. `integration_stale` covers both sources through the registry (tested).

## 2. Choices the user should know

1. **The spec's `@tl` columns are not the Employee's:** the website and its properties, a keyword's target, priority and tracking, an issue's severity, priority, month, owner and due date. The Employee adds keywords and issues and changes an issue's text, status and days.
2. **Due date:** the spec had none; `seo_issues.due_on` was added because the brief asks for it.
3. **A keyword can be taken off the list** (`active`), because nothing may be deleted and the list changes monthly. SEO-04 should count active keywords only when the KPIs are computed.
4. **A keyword's position is the average of 7 days,** not of one day. Typed by hand only on a website without Search Console.
5. **28 days against the 28 before.** No comparison until the history reaches back that far.
6. **Changing a property empties the last 16 months** of that source on that website; the sync reads them again. Older numbers stay.
7. **"Organic" is Google's channel "Organic Search".** Visits from ChatGPT, Gemini and the like are Google's channel "AI Assistant" and are not counted, although the department is "SEO and AI search". TODO(user question, 2026-12-26).
8. **An ended client's website is still read** until its properties are taken off or access ends.
9. **The Account Manager** reads SEO through the brand's tab (and the pages it links to); no menu entry was added.
10. **Remarks** on a website, keyword or issue sit on the brand, anchored to the row, as campaigns do: they are not remark record types.

## 3. Shared files touched

- `web/src/app/(app)/agency/influencers/_components/forms.tsx`, `_lib/save.ts`, `_lib/form-state.ts`, `_lib/start.ts`: the form that never saves over a newer row (P3-T07) moved, unchanged in behaviour, to `agency/_components/saved-form.tsx` and `agency/_lib/`, so that SEO uses the same one. `SaveFilled` is not on this branch. All influencer tests pass unchanged. Social (P3-T05) can use it too.
- `supabase/functions/_shared/gcal.ts`: its JWT signing moved to `_shared/google_sa.ts` (its 16 tests pass unchanged).
- `.github/workflows/ci.yml` (one step, one file name), `supabase/config.jsonc` (`sync-seo`, `verify_jwt` false), `spec/spec.py` and its generated files, docs/02, docs/04, docs/08.
- Pinned lists: `rls/02_policy_shape`, `rls/27_column_guards` (3 guard triggers), `rls/90_perf` (visible-id sets 4 to 5, child tables 21 to 24).
- `imports/brand_uploads.test.sql` #43: one missing `order by`. It failed in the second full run and passed in the first, because it compared triggers in the catalogue's own order. Not caused by this task.

**Types must be regenerated:** six columns and four public functions. The web code compiles without it.

**With P3-T02:** both change `.github/workflows/ci.yml`, `config.jsonc` and docs/08 next to each other: keep both sides. `10_integration_stale` needs nothing for SEO.

## 4. Gates

Database, fresh `up` of all migrations, then `kdb.sh all` once:

```
kdb kdb-t306 ready: 88 migrations
ok integrations/06_seo_sync.test.sql plan=27 ok=27 not_ok=0 errors=0
ok triggers/seo.test.sql plan=56 ok=56 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
FAIL imports/brand_uploads.test.sql plan=44 ok=43 not_ok=1 errors=0
kdb summary: files=122 tests=12779 failed_files=2
```

`session_check` #10 is the known stand-in gap. `brand_uploads` #43 is the missing `order by` above; after that one-line fix, on the same database: `ok imports/brand_uploads.test.sql plan=44 ok=44`. The full suite was not run a third time.

Functions (Node shim; Deno runs only in CI):

```
sync-seo/seo.test.ts    14 passed, 0 failed
_shared/gcal.test.ts    16 passed, 0 failed
_shared/runner.test.ts  33 passed, 0 failed
strict tsc              0
```

`sync-seo/index.ts` was not type-checked here (it needs Deno). The rows in `06_seo_sync.test.sql` are compared with what the connectors send, so the two halves are held together.

Web:

```
typecheck     exit 0
lint          exit 0, no warnings
format:check  All matched files use Prettier code style!
test          Test Files  127 passed (127)   Tests  1919 passed (1919)
build         exit 0
```

The first web run failed one test: three new Server Functions reached `requireMe()` only through a helper. Each now calls it itself.

`python spec/spec.py` run again changes nothing. `linkscan.py`: 0.

**Mutants** (4, all caught, none in the worktree):

| Mutant | Caught by |
|---|---|
| an Employee may set the Team Lead's columns of an issue | `triggers/seo`, 6 failures and an abort |
| another website's property is accepted | `triggers/seo`, 2 failures |
| the sync writes also when the property was changed meanwhile | `integrations/06_seo_sync`, 3 failures |
| Google Analytics' running day is stored | `seo.test.ts`, 2 failures |

**Speed:** the select policies of keywords and issues asked per row; 1,000 keywords took 15.9 s here. They now read the visible websites once (the pattern of 02d_rls_perf): 1.7 s with 150 websites. Who sees what is the same (`rls/16_agency`, all 14 roles). `seo_overview` for 150 websites with 480 days: 1.8 s, on this loaded PC.

## 5. Not done, or only provable with a real account

- **The e2e spec was not run** (`web/e2e/f13-seo.spec.ts`, label e2e56): written, typechecked, linted; its SQL ran once on the private database.
- Live: that both APIs answer the service account; that 28 days agree with Search Console and with "Traffic acquisition", row Organic Search; that a keyword's position matches; which error a property that is not shared gives (403 assumed); that `metadata.timeZone` is in the answer (else India's day is used).
- Keywords have no history of positions, so there is no arrow on a keyword, only on the website's average position. The spec has no place for it.
- Google sends top rows only for searches; a tracked keyword with very few impressions can be missing. It then says "No data yet" or keeps its last position with its date.
- KPIs SEO-01 to SEO-06 are not computed here (KPI task); their inputs are filled, except SEO-05 and SEO-06, which read tasks and reports.

Google pages read (26 December 2026): the five linked in docs/08 "GA4 and Search Console", plus the default channel group and data freshness pages of Analytics Help.

Open `TODO(Q-xx)`: none.

```
 M .github/workflows/ci.yml
 M docs/02-system-design-flows.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/08-integrations.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/config.jsonc
 M supabase/functions/_shared/gcal.ts
 M supabase/tests/imports/brand_uploads.test.sql
 M supabase/tests/rls/02_policy_shape.test.sql
 M supabase/tests/rls/27_column_guards.test.sql
 M supabase/tests/rls/90_perf.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/src/app/(app)/agency/influencers/_components/forms.tsx
 M web/src/app/(app)/agency/influencers/_lib/form-state.ts
 M web/src/app/(app)/agency/influencers/_lib/save.ts
 M web/src/app/(app)/agency/influencers/_lib/start.ts
 M web/src/app/(app)/brands/[slug]/page.test.tsx
 M web/src/app/(app)/brands/[slug]/page.tsx
 M web/src/app/(app)/brands/_lib/brand.test.ts
 M web/src/app/(app)/brands/_lib/brand.ts
?? orchestration/reports/P3-T06-build.md
?? supabase/functions/_shared/google_sa.ts
?? supabase/functions/sync-seo/
?? supabase/migrations/20261226170000_31_seo.sql
?? supabase/migrations/20261226171000_32_seo_sync.sql
?? supabase/migrations/20261226172000_14g_seo_cron.sql
?? supabase/tests/integrations/06_seo_sync.test.sql
?? supabase/tests/triggers/seo.test.sql
?? web/e2e/f13-seo.spec.ts
?? web/src/app/(app)/agency/_components/
?? web/src/app/(app)/agency/_lib/
?? web/src/app/(app)/agency/seo/
```

---

# Round 2: the combined review and the first CI run

Started from 120568a. Not committed, nothing remote, no call to Google, no `.env*` read. Migrations changed in place (unmerged). Where round 1 says something else (choices 6 and 4, cron times, "filed once"), this section replaces it.

## R2.1 Each point

| Point | What was done | Test that fails without it |
|---|---|---|
| **M-1** numbers stay when a property is taken off | `forget_seo_property`: taken off or changed, that source's numbers are emptied, all of them, not only 480 days. Search Console's keyword positions go too. The page asks first; the answer holds only for what was asked, and another change asks again. `seo_overview` gives no numbers for a source without a property, and the pages say "Not set up" | `triggers/seo` (taken off, other property, no property); `saves.test.ts`, `seo.test.tsx` (the question) |
| **M-2** lost keyword still "At target" | After a complete read, `seo_sync_done` empties a position last found more than a week before the last search day; `last_checked_on` keeps that day. So the count, the chip, the filters and any later SEO-04 are right without a rule of their own. The page says "Not found since 1 May". Also when the whole website is not found any more. A failed read changes nothing | `integrations/06` (10 and 11 days, whole website, failed read) |
| **M-3** false alerts while waiting for access | `awaited` from `seo_sync_targets` to the runner: the run closes as `no_accounts`, up to date | `seo.test.ts` (both sources) |
| **L-1** shared endings | A list of 59 endings (co.in, myshopify.com, ...) is refused as a website. Google Analytics is asked for visits to the website only (`hostName`), so another client's number gives no data; the website's page then says to check the ID. The website's address counts too: changing it empties and reads again | `triggers/seo`, `seo.test.ts` |
| **L-2** property changed while writing | The check holds the website's row (`for share`) until the writing is done, and compares the address too | `integrations/06` (lock) |
| **L-3** nights too short | Search Console at :09, :19 ... :59, Google Analytics at :03, :23, :43, 20 to 22 UTC. No SEO job shares a minute with another registered sync job | `seo.test.ts`: 60 websites, 50 keywords, 1.2 s a request: everyone is read within the first hour; `integrations/06` |
| **L-4** leftover positions | Positions are emptied when Search Console is added, changed or taken off | `triggers/seo` |
| **L-5** same position again | The box starts empty and says what the last one was. A typed position is dated today, also when it is the same number (`guard_seo_position`) | `triggers/seo`, `saves.test.ts` |
| **L-6** over 1,000 keywords | "Priority" and "No position" are filtered in the query; the note is always there and says what helps. "Below target" compares two columns, which the API cannot, so it looks at the first 1,000 | `seo.test.tsx` |
| **L-7** earlier days missing | Compared only when at least three quarters as many earlier days have data. After more than 90 days without a read, 480 days are read again | `triggers/seo`, `integrations/06` |
| **L-8** Google's own marks | A sentence on the page (last 2 days corrected, small numbers left out or estimated), and `metadata` in docs/08's list to check | - |
| **L-9** setup steps | `LIVE_CALLS` turns on everything else too; what to ask when Google forbids making keys (checked in Google's documentation: the default for organisations made since 3 May 2024) | - |
| **L-10** client comes back as a new brand | The website is unique only among those with a property, and once per brand. Take the properties off the old brand's website, then add it to the new brand. docs/02 says so | `triggers/seo` |
| **L-11** four untested rules | One assertion each: another GA4 property, history too short, keyword taken off, closed issues | `triggers/seo` |
| **CI:** two "2,800" at `f13-seo.spec.ts:453` | Next keeps the page one came from in the document, hidden, and `getByText` finds it there. The check now goes through the section by role, which leaves hidden ones out. The rest of the file was read for the same: everything after it already goes through a form, row, table or link by role, or follows a full page load | the spec itself, in CI |

Also: "Visits from ChatGPT, Gemini and the like" is unchanged; the TODO stays. The casts for missing types are gone where the generated types have the names now.

**New choices**

- Taking off or changing a property empties **all** numbers of that source, also those older than 16 months, which Google cannot give again. Otherwise another client's old numbers could stay. The question on the page says so.
- When a client leaves and their properties are taken off, their SEO numbers go with them. To keep them, leave the properties in; the sync then only shows that access was removed.
- A key event on another address (a shop or booking page elsewhere) is not counted any more, because of the `hostName` filter.

## R2.2 Gates

Database (fresh private `kdb-t306`, 107 migrations; removed at the end): `triggers/seo`, and all of `integrations/`, `alerts/`, `rls/`, `schema/`, `imports/`, `access/`. Not `all`, as asked.

```
ok alerts/10_integration_stale.test.sql plan=38 ok=38 not_ok=0 errors=0
ok integrations/06_seo_sync.test.sql plan=38 ok=38 not_ok=0 errors=0
ok triggers/seo.test.sql plan=77 ok=77 not_ok=0 errors=0
kdb summary: files=77 tests=10116 failed_files=0
```

Functions (Node shim): sync-seo 17, gcal 16, runner 35 passed, 0 failed; strict `tsc` 0. Deno only in CI.

Web: typecheck, lint (0 warnings), format:check: exit 0. Tests of agency, brands, sign-in, navigation and client-values: 33 files, 532 passed. `linkscan.py` 0. The full web suite and the build were not run in this round.

`spec/spec.py` run again changes nothing.

**Mutants** (2, both caught): the old condition of M-1 (only when another GA4 property comes): `triggers/seo`, 1 failure; positions never emptied (M-2): `integrations/06`, 2 failures.

## R2.3 For the merge

- **Types must be regenerated:** `seo_sync_targets`, `seo_sync_write`, `seo_sync_done` have other arguments or columns. The web does not call them.
- Pins: `rls/02` and `rls/27`, one more guard (`seo_keywords.guard_seo_position`).
- Shared files in this round: `spec/spec.py` and generated files, docs/02, docs/08, `agency/_lib/form-state.ts` (one optional field, `ask`).

## R2.4 Not done

- The e2e spec was not run; from line 453 on, and the new step that takes a property off, nothing has run yet.
- Google's marks are not read or stored (a note only, as agreed).
- That the `hostName` filter works together with sessions and key events as expected can only be seen on a real property (in docs/08's list).
- The list of shared endings is not complete, and cannot be.

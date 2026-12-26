# P5-loose-b build report (loose ends B; the accessibility half of P5-T02, the headers of P5-T01)

Branch p5-loose-b, from f9e1aaab. Nothing committed. No migration, no new dependency. The browser tests, the build and anything on a database **have not been run**: only GitHub can show those.

## Items

| # | Item | State |
|---|---|---|
| 1 | One frame for wide tables | Done: `components/data/ScrollRegion.tsx`, 41 uses in 37 files (30 of them had no name or no keyboard reach, or lacked `relative`). `src/scroll-region.test.ts` finds a bare one. The brand tabs stay a `<nav>` with a name: their links can be reached already |
| 2 | 375 px on the older pages | Done from the source, not measured |
| 3 | `web/e2e/a11y.spec.ts` | Written, not run |
| 4 | Security headers | Done, with one loose part that is written down: inline scripts |
| 5 | Smaller web items | Below |

### 2. What could not shrink

Four causes on nearly every page, so they are fixed once in `globals.css`: long names, codes and addresses break (a table keeps its words and scrolls), a list or field is never wider than its place (the week list on /updates/weekly has options of about 70 letters), a fieldset may shrink. Then page by page: 12 grids without columns for a phone, and 12 rows where a title shared one line with chips and got a few letters of room (billing, brands, handover, hiring, people, reports).

### 3. The browser test

- 86 routes from the file tree, 113 page openings, 10 roles and one signed-out visitor, each at 1280 and 375 px, one session per role.
- On each: axe, sideways scrolling (names the element), one level 1 heading, no error, no no-access panel, at most one badge call, nothing refused by the policy.
- A page never stops the test. A page with a fault is opened once more and only what stays counts; the tests themselves are not retried.
- Records the seed lacks (27, label e2e86) are made in `helpers/a11y-records.ts` on seeded brands and people, and removed again.
- Checked here by 142 web tests: a page without a visit, a parameter without a record, a role that may not open its page, columns, required columns and enum words against the spec, the order of removal, and what counts as a fault. They already found one wrong assumption of mine.
- **Time:** my estimate is about 4 minutes, not measured. Each role prints its pages and seconds. The CI job has a limit of 30 minutes for the database tests and all browser tests together: look at it on the first run.

### 4. The headers

`web/src/lib/security-headers.ts`. Only this site and the Supabase project of the build (https and wss) may be loaded or talked to. No frames, plugins, `eval` or `onclick=""`. New: Permissions-Policy, HSTS two years with subdomains. Push needs nothing: the browser itself talks to the push service. No outside image, font or script was found in the source.

- **Inline scripts are allowed.** Next.js writes page data as inline scripts whose text differs per person: no hash fits, and nonces do not work with prerendered shells. Its setting `experimental.externalBrowserRuntime` would close it, but moves the app to React's experimental release. The coordinator decided against it. Noted in docs/07 §7.
- **No report-only policy:** it would log every inline script on every page, and nothing collects reports.
- The hash of THEME_SCRIPT is therefore not in the policy (a hash there would switch the inline scripts off and break every page). `theme.test.ts` still ties it to the text. The hashes of the two styles in Next's own error pages are in it, and a test compares them with the installed version: it goes red on a Next update that changes them.
- zod tries `new Function` once in the browser, which the policy would report on every form. `instrumentation-client.ts` tells it not to.
- `scripts/smoke-app.mjs` checks the policy, and fails on eval, any other host, or a hash beside `'unsafe-inline'`.

### 5. Smaller items

| Item | State |
|---|---|
| Get started links | `/people?view=my-team`, `/people?unit=agency`, `/brands?view=mine`, `/sales?view=mine` now open that view. `/kpis?tab=targets` and `?view=` already did (P4-T04). `/sales?view=routing`: the queue is already first on that person's page |
| `/tasks?tab=templates` | New page to read the recurring work. **There is still no form to add any**, and the page says so |
| The tour | Opens the search window, which lists every page the person can open. The step now reads "See every page you can open, in the search window" (`spec.py`, `reference.sql`). Steps people already have keep the old words |
| Content form, SOW line | Already done (P3-T05 round 2) |
| Sync runs: operations | Done, as "Requests". "Not counted" for Google Ads without a number, "No daily limit" for the others |
| Ad to its Studio item | Done: form and link in the ads table, for who may write the account |
| "Ask Studio for a replacement" | Already fills Studio and the brand (P3-T04 round 2). The handoff has no field for the ad's name |
| Google link | **Not possible without the database.** Google links need a number of their own (`ocid`), which its API does not give; it would be typed in once per account, in a new column. The page now says which account number to choose there |
| KPI page, `split_only` | Already done (P4-T04) |

## Changed outside the list

`spec/spec.py` (one label) and the generated `supabase/seed/reference.sql`; docs/07 §7; docs/09 §4 and §7; `e2e/f24-handover.spec.ts` (two exact names, because the frame has a name now); `components/layout/AppShell.tsx` (the step above).

## Commands and results

```
pnpm typecheck      clean        pnpm lint  clean        pnpm format:check  clean
pnpm test (once)    213 files, 3305 tests: 3304 passed, 1 failed
                    content.test.tsx compared the order of class names; corrected, then content + frame tests 78 of 78
node --test scripts 41 of 41
spec.py ok, 122 tables       clientserver 0       clientconst 0
linkscan 15, the same 15 as before this branch: the tool does not follow a constant (all are underlined)
```

`pnpm build` was started once, before the decision on React: it compiled in 16 s and stopped at type checking, on a test of mine that still used an old name. No second one was run, so no built page has been looked at.

Four mutants, all caught: wide tables counted as faults (1 test fails), no wss address (4), the "my brands" filter dropped (1), the frame without `tabIndex` (1; my first try changed only a comment and had to be repeated).

## What only GitHub can show

- That `a11y.spec.ts` works at all, its real time, and the faults it finds. Expect a first list: nobody has run axe on every page before.
- That no page is refused anything by the new policy, in particular Realtime and uploads.
- That the older pages fit 375 px.
- That the two later branches (P4-T10, P2-T11) still give each role its page: a new page there needs a line in `helpers/routes.ts`.

## TODO(Q-xx)

None added.

## git status --short

```
 M docs/07-architecture.md
 M docs/09-ui-ux-spec.md
 M scripts/smoke-app.mjs
 M scripts/smoke-app.test.mjs
 M spec/spec.py
 M supabase/seed/reference.sql
 M web/e2e/f24-handover.spec.ts
 M web/e2e/helpers/axe.ts
 M web/next.config.ts
 M web/src/app/(app)/admin/imports/_components/ImportHistory.tsx
 M web/src/app/(app)/admin/imports/_components/ImportsWorkspace.tsx
 M web/src/app/(app)/admin/imports/_components/ProblemsTable.tsx
 M web/src/app/(app)/admin/people-roles/page.tsx
 M web/src/app/(app)/admin/sync-runs/_components/RunsTable.tsx
 M web/src/app/(app)/admin/sync-runs/_lib/runs.ts
 M web/src/app/(app)/admin/sync-runs/page.test.tsx
 M web/src/app/(app)/agency/ads/[id]/page.tsx
 M web/src/app/(app)/agency/ads/_components/forms.tsx
 M web/src/app/(app)/agency/ads/_components/tables.tsx
 M web/src/app/(app)/agency/ads/_lib/data.ts
 M web/src/app/(app)/agency/ads/_lib/model.ts
 M web/src/app/(app)/agency/ads/actions.test.ts
 M web/src/app/(app)/agency/ads/actions.ts
 M web/src/app/(app)/agency/ads/ads.test.tsx
 M web/src/app/(app)/agency/content/_components/parts.tsx
 M web/src/app/(app)/agency/content/content.test.tsx
 M web/src/app/(app)/agency/influencers/_components/parts.tsx
 M web/src/app/(app)/billing/[id]/page.tsx
 M web/src/app/(app)/billing/_components/InvoiceTable.tsx
 M web/src/app/(app)/billing/_components/PaymentTable.tsx
 M web/src/app/(app)/billing/_components/RenewalTable.tsx
 M web/src/app/(app)/billing/_components/ToSend.tsx
 M web/src/app/(app)/brands/[slug]/_components/Budget.tsx
 M web/src/app/(app)/brands/[slug]/_components/Competitors.tsx
 M web/src/app/(app)/brands/[slug]/_components/Deliverables.tsx
 M web/src/app/(app)/brands/_components/BrandHeader.tsx
 M web/src/app/(app)/brands/_components/BrandOverview.tsx
 M web/src/app/(app)/brands/_components/BrandWork.tsx
 M web/src/app/(app)/brands/_lib/brand-data.test.ts
 M web/src/app/(app)/brands/_lib/brand-data.ts
 M web/src/app/(app)/brands/page.test.tsx
 M web/src/app/(app)/brands/page.tsx
 M web/src/app/(app)/decisions/[id]/page.tsx
 M web/src/app/(app)/decisions/_components/DecisionTable.tsx
 M web/src/app/(app)/handover/_components/HandoverBoard.tsx
 M web/src/app/(app)/handover/page.tsx
 M web/src/app/(app)/hiring/[id]/page.tsx
 M web/src/app/(app)/hiring/_components/HiringParts.tsx
 M web/src/app/(app)/hiring/candidates/[id]/page.tsx
 M web/src/app/(app)/kpis/_components/KpiSections.tsx
 M web/src/app/(app)/kpis/_components/KpiTrend.tsx
 M web/src/app/(app)/people/[id]/_components/ReviewKpis.tsx
 M web/src/app/(app)/people/[id]/_components/ReviewParts.tsx
 M web/src/app/(app)/people/[id]/page.tsx
 M web/src/app/(app)/people/_components/JoinersTable.tsx
 M web/src/app/(app)/people/_components/PeopleParts.tsx
 M web/src/app/(app)/people/_components/PeopleTabs.tsx
 M web/src/app/(app)/people/_lib/model.ts
 M web/src/app/(app)/people/page.tsx
 M web/src/app/(app)/people/people-pages.test.tsx
 M web/src/app/(app)/projects/[code]/page.tsx
 M web/src/app/(app)/projects/page.tsx
 M web/src/app/(app)/reports/[id]/page.tsx
 M web/src/app/(app)/reports/_components/ReportTable.tsx
 M web/src/app/(app)/sales/_components/CallsBoard.tsx
 M web/src/app/(app)/sales/_components/Pipeline.tsx
 M web/src/app/(app)/sales/_lib/data.ts
 M web/src/app/(app)/sales/page.test.tsx
 M web/src/app/(app)/sales/page.tsx
 M web/src/app/(app)/studio/_components/Board.tsx
 M web/src/app/(app)/tasks/[key]/page.tsx
 M web/src/app/(app)/tasks/_components/BlockerList.tsx
 M web/src/app/(app)/tasks/_components/HandoffList.tsx
 M web/src/app/(app)/tasks/_components/NewTaskForm.tsx
 M web/src/app/(app)/tasks/_components/TaskList.tsx
 M web/src/app/(app)/tasks/page.test.tsx
 M web/src/app/(app)/tasks/page.tsx
 M web/src/app/(app)/tech/_components/parts.tsx
 M web/src/app/(app)/updates/_components/TeamBoard.tsx
 M web/src/app/(app)/updates/_components/UpdateView.tsx
 M web/src/app/(app)/updates/page.tsx
 M web/src/app/(app)/updates/weekly/page.tsx
 M web/src/app/globals.css
 M web/src/components/layout/AppShell.test.tsx
 M web/src/components/layout/AppShell.tsx
 M web/src/components/layout/app-layout.test.tsx
 M web/src/components/layout/theme.test.ts
 M web/src/components/layout/theme.ts
 M web/src/components/notifications/SettingsForm.tsx
 M web/src/security-headers.test.ts
?? orchestration/reports/P5-loose-b-build.md
?? web/e2e/a11y.spec.ts
?? web/e2e/helpers/a11y-records.ts
?? web/e2e/helpers/faults.ts
?? web/e2e/helpers/routes.ts
?? web/src/a11y-helpers.test.tsx
?? web/src/a11y-routes.test.ts
?? web/src/app/(app)/tasks/_components/RecurringWork.tsx
?? web/src/app/(app)/tasks/_lib/templates.ts
?? web/src/components/data/ScrollRegion.test.tsx
?? web/src/components/data/ScrollRegion.tsx
?? web/src/instrumentation-client.test.ts
?? web/src/instrumentation-client.ts
?? web/src/lib/security-headers.ts
?? web/src/narrow-screens.test.ts
?? web/src/scroll-region.test.ts
```

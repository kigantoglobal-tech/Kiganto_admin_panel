# P5-CI build report: the failures of GitHub run 52257656456

Branch p5-ci, on p5-design b132d9e9 (the run was at 6d98a7a6; p5-live, p5-brevo and p5-glue met only after it). Not committed. No browser and no web build ran here: what is said about browser tests comes from the log, the spec and the code, and from the database where it is named.

## 1. Each failure of the run

"How sure" is about the change, not about the whole test being green.

| Failure | Panel or test | Cause | Change | How sure |
|---|---|---|---|---|
| Database job, `not ok 31`: STU-07 | **panel** | New KPI of `20261228040000`. A scope loaded from a file in the course of a month opens its month with "0 delivered"; what was delivered before the load is not in the panel, so the KPI said 0 of 3 | `kpi.stu_07`: such a line is missing input until the Team Lead has corrected it (`sows.imported_on > month`). Changed in place, 2 new checks in `kpis/41` | Sure: failed here the same way, passes now |
| Same, ADM-02 and TEC-07 | **test** | New KPIs of the same migration. Their 0 is a true one: no request waits (they are made in the panel), and no contract line is for the SaaS product (all lines are loaded). The list of true zeros in the test is older than both | Added to that list in `rehearsal.mjs`, with the reason | Sure |
| f26: approval saved nothing | **panel, serious** | The window "Approve proposal" in the list of /ai and /tech sends no note; `decisionSchema` demanded one, so every approval from there ended in "Check the marked fields." The approval on the project's own page worked. The unit test did not see it because it replaces the action | `note` may be left out (`tech/_lib/schema.ts`), 2 new checks. Returning still needs words | Sure |
| f23 (flaky): December 2026 instead of January 2031 | **panel** | "Add a plan" now starts with this month. A month typed before the page was ready was put back to that start without a word, and the plan was saved for the wrong month | The month field keeps what the browser holds (`BudgetForms.tsx`), 1 new test | Cause: likely (fits the log exactly, not seen in a browser). Change: sure |
| f27-joiner-panel (flaky): no table "Joiners" | **panel** | The list behind the panel said "No joiners yet" although the first save had made one; it was read again only on closing. The retry passed because a joiner was left from the first try | The page is read again after the first save (`JoinerSetupPanel.tsx`), 1 new check | Sure of the cause, fairly sure of the change |
| f27-new-person: button not found | test | "Get started" is one closed line now; the test opened it once, then loaded the page again | Opens it again | Sure |
| f09-f22: decision text not found | test | The test now leaves the decision's page for the register and reloaded that; a decided one is not in the list of open ones | Opens the decision's page | Sure |
| f12: two links with one name | test | The button to Ads Manager carries the brand's name too | `exact: true` | Sure |
| f13-influencers: "Log outreach" not found | test | The button is there. A browser reads its name as "Log outreach : …", with a space before the colon | The name with or without the space | Sure |
| n-threads N15: two links | test | The brand is in the matrix and on its card | The one on the card | Sure |
| n-threads N20 | test | Follows from N15: after a failed test Playwright starts afresh, and N20 relied on the answer N6 gives | N20 gives the answer itself | Sure |
| f19-kpis (flaky): / instead of /no-access | test | Third test of the file: the person was linked by the first one. Failed on every first try, passed on every retry | The helper asks whether the person is linked and expects / or /no-access accordingly | Sure |
| a11y, business_head: /hiring?tab=candidates (2) | panel | Look, with p5-eyes (`FilterBar.tsx`) | None here | Their change fits |
| a11y, business_head: /admin/role-profiles, 382 px | panel | A grid without a column width on a phone. **Nobody had it**: not in the open files of p5-eyes, p5-sheets or p5-fix | `grid-cols-1` in `RoleProfileEditor.tsx` | Fairly sure |
| f03-sales, 375 px; f13-seo, 1280 px | panel | Look, with p5-eyes | None here | SEO: fits. **f03 may fail again**, see 3 |

## 2. What the run could not show yet, found by reading and corrected

- **Background jobs of p5-live without a time limit** (panel). `node --test scripts/` and `delivery/08_job_time_limit` fail on p5-design as it is: the two new jobs do not set their limit first, which p5-glue made a rule. On hosted Supabase they would be stopped after 2 minutes. Changed in place in `20261229010000_52_live.sql`; counts in `delivery/08` (20 to 22) and `alerts/15` follow.
- **`alerts/15_live` fails on p5-design as it is**: since p5-brevo two rules read `client_report_deliveries` and `notifications`. The rule about client reports now starts at once when a delivery changes; for "emails do not go out" both stand among the tables that wait for the regular run, with the reason. The line p5-sheets patches (`joiner_setup_stale`) is untouched.
- **live.spec.ts**, never run, had three faults: `[data-live]` also finds the bell (two elements); it left a second active Business Head behind, so `threads.page_owner` answers nobody and later specs of that part would fail (shown on the database); and its job would have worked off everything other specs had changed and raised alerts on the seeded people. Now `[data-live-read]`, the fixture leaves, and the job starts after the sign-ins with an empty list. Its SQL gives "1 1 1" and then "-1 0 0" as it expects.
- **Latest changes** on the Overview: a link inside a line of text without an underline, which axe refuses as soon as the place is longer than the name. Underlined.
- f12, f26, f13-influencers, f13-seo, f03, f09, f27, n-threads: read from the place of the failure to the end against the pages; nothing else found.
- `look.spec.ts` is skipped in CI on purpose; p5-eyes works on it.

## 3. What could still fail

1. **f03-sales at 375 px.** In p5-eyes' version of `Pipeline.tsx` the client and the deal code are two links in one line with nothing but spaces between them. axe (4.14.1, `isInTextBlock`) then does not count them as links in text, so each needs 24 px; if the code wraps under the name at 375 px it fails as before. A visible "·" between the two, outside both links, is enough.
2. The step "Rehearse the first install" of the database job did not run at all, because the step before it failed. Only its jobs were tried here: all 34, once each, on the seeded private database, none with an error. The dump, the restore and the production install were not.
3. f23 and the joiner list, if the cause is another one than I read from the log.
4. f26, f12 and f13-influencers have long parts no browser has been through with the new pages.

## 4. Checks that ran (private database `ci`, removed)

```
kdb all, fresh up of 199 migrations:  kdb summary: files=220 tests=19678 failed_files=1
  not ok 10 - sign-out: the session's refresh tokens went with it   (auth/session_check, the known gap)
node supabase/tests/imports/golive/rehearsal.mjs:  before: not ok 31 [ADM-02, STU-07, TEC-07]; now 1..52, no failure
node --test scripts/:  before: 104 pass, 1 fail; now 105 pass, 0 fail, 1 skipped
pnpm typecheck: no error.  eslint and prettier: on the changed files only, clean
vitest run --maxWorkers=1:  Test Files 293 passed (293), Tests 4568 passed (4568)
```

Without the change the new checks fail (4 tried): STU-07 (`not ok 26`), the proposal without a note, the month in the field, the reload after the first save.

Not run: browser tests, `pnpm build`, eslint over the whole project, `python spec/spec.py` (no change in spec/).

## 5. Files changed

Migrations, in place: `20261228040000_50_kpi_catalogue.sql`, `20261229010000_52_live.sql`. pgTAP: `kpis/41`, `alerts/15`, `delivery/08`; `imports/golive/rehearsal.mjs`.
Panel: `tech/_lib/schema.ts`, `brands/[slug]/_components/BudgetForms.tsx`, `people/_components/JoinerSetupPanel.tsx`, `admin/role-profiles/_components/RoleProfileEditor.tsx`, `components/live/LatestChanges.tsx`; tests `tech-lib`, `CompetitorsBudgetPages`, `JoinerSetupPanel`.
Specs: f09-f22, f12, f13-influencers, f19-kpis, f27-new-person, live, n-threads.

When p5-sheets is merged: `delivery/08` counts the jobs that work in the database (22 now); if it adds one, the count goes up.

# P5 round 4 build report: the four branches

Branch p5-round4 on 20104268, 28 December 2026. Not committed. One new migration, `20261228010000_49_branches.sql`. No table, column, type or policy changed; the generated types stay as they are.

User decision: the branches are only Kiganto Agency (Social media, Performance ads, SEO, Influencers), Kiganto Studio, Kiganto AI and Kiganto Tech, with these names and in this order. Biganto goes.

## 1. Papers

- Biganto is out of docs/00, docs/01, `spec/spec.py` (note of `brand_kind`), Q-01 and Q-14, and what is generated from the spec. The word stands in the answer to Q-14 (that it was never decided), in two reports of December, and in the word list of `seed_shape.test.sql`, which stays.
- Q-14 is answered (2026-12-28), in the list at the top too. Kind `internal` stays.
- docs/00 has a section "The branches". docs/02 F26, 03, 04, 08, 09, 12, the runbook and the training pages say the new names and menu words.

## 2. The menu

| | |
|---|---|
| Entries | Kiganto Agency (opens and closes; Social media, Performance ads, SEO, Influencers), Kiganto Studio, Kiganto AI (`/ai`), Kiganto Tech (`/tech`), each with its coloured square and icon, in the sidebar and in the phone's list |
| Numbers | Kiganto Agency shows the sum of its four parts, which keep their own; the others show their own. Closed, or folded to icons, the sum stays |
| Who sees what | As before. "AI and Tech" became both entries for the Founder, the Business Head and the Operations Head; a Team Lead or employee of AI has Kiganto AI, one of Tech has Kiganto Tech |
| Colours | New tokens `--agency`, `--studio`, `--ai`, `--tech`, day and night. Icon and square are 3:1 or more on every surface; lowest measured 3.55 (icon on its tint) and 4.43 (filled square). The name always stands beside the square |
| Home grid | The four cards have the same square, name and order |

- `/ai` and `/tech` are one component (`tech/_components/BranchLists.tsx`) with the branch as filter: lists, project filter, empty states and "New ..." belong to that branch.
- **Projects and records keep their addresses under `/tech` for both**, so alerts, notifications and bookmarks go on working. The page tells the menu which branch the record is of (`components/layout/branch-page.tsx`), and "Back to ..." leads there. On a full page load the menu marks Kiganto Tech until the page has started, then the right one.
- `public.menu_counts()` says `ai` or `tech` for a remark or alert on a project, by the project's unit: the path alone does not tell. It still runs as the caller.
- Found on the way: remarks written on a task's or a project's own page (`task:KG-1`, `project:PRJ-1`) were counted under no entry. They now count under Tasks and Projects.

## 3. Names

- Units, departments, sheet templates: `spec/spec.py` and `reference.sql`. Codes and services are unchanged ("SEO and AI search" stays as the name of a service).
- **An existing database needs the migration for the sheet templates**: `reference.sql` adds only missing ones and never renames. The migration also renames the unit and the three departments. It changes a name only while it still is the old one. Tried on a database set back to the old names, with one template renamed by hand:

```
before  Employee · AI Studio; Employee · Influencer and PR; Employee · SEO and AI search; Our own SEO sheet; Team Lead · AI Studio; Team Lead · Influencer and PR
after   Employee · Influencers; Employee · Kiganto AI; Employee · SEO; Our own SEO sheet; Team Lead · Influencers; Team Lead · Kiganto AI
```

- **Imports match codes, never names** (`supabase/functions/import`, the import functions): files with old names load. A `departments.csv` or `business_units.csv` that carries an old name would write that name back, as any import does.
- Texts of the past are not rewritten: sent notifications, alert texts, and the label a remark took when it was written.

## 4. One order

`private.menu_order(code)` in the database, `inMenuOrder` / `menuOrder` in `web/src/lib/units.ts`; `units.test.ts` holds the two lists and `reference.sql` together. The other departments follow by name.

- Database: new project, home departments, who leads what, scorecards (departments and units), weekly summaries, capacity gaps, the setting "Who gets a remark on a page".
- Web: tasks, recurring work, Studio handover, client issues, hiring, people directory, new joiner, people and roles, deals (SOW), updates filter, KPI targets, My access.

## 5. Decisions taken

- Page titles: the pages of the branches are called as the branch (Kiganto Studio, Kiganto AI, Kiganto Tech). The content calendar and Ads keep their titles; the search window finds Social media by "content calendar" too.
- The department `tech` is still "Tech" and `studio` "Studio": the task names only the other three.
- "AI and Tech" stays where a rule means both together (docs/02 F26, messages of the database).
- A new project opened from Kiganto AI has that team chosen; opened from nowhere in particular, the person chooses.

## 6. Checks

Database, fresh `kdb up` of the final tree, then every file:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0      (test 10, the known gap of the stand-in)
kdb summary: files=209 tests=19242 failed_files=1
```

Web: typecheck and format clean; lint 0 errors, 6 warnings, all in files this round does not touch. Full `pnpm test --maxWorkers=2`, once:

```
 Test Files  1 failed | 254 passed (255)
      Tests  1 failed | 4032 passed (4033)
```

The one failure was `home/tiles.test.ts`, which held "Agency, not reviewed" for what is now "Kiganto Agency, not reviewed". Corrected, 25 of 25 pass; the full run was not repeated.

New: `rls/94_branches.test.sql` (19), `units.test.ts`, the menu of all 14 roles against what they saw before (`nav.test.ts`), sidebar, phone list, numbers, search window, contrast (44 more pairs), `/ai` and `/tech`. Tests that held old names have the new ones; no assertion was taken out.

Mutants, each caught: an employee of Tech also gets the Kiganto AI entry (2 tests fail); the project filter of `/ai` lists Tech projects (1); the number of Kiganto Agency is its last part only (2); `menu_counts` puts Kiganto AI under Tech (`94_branches`).

e2e, written, linted and type-checked, not run here: `shell` (a new test: the four branches, opening and closing, each page, the home cards), `f26-tech`, `f13-studio`, `a11y` through `routes.ts` (`/ai`).

## 7. Left or uncertain

- Nobody has looked at the menu in a browser yet: no build and no browser here. The colours are measured, not seen.
- Edits outside the menu are small and many (one line in most loaders), because every list of departments was sorted by name.
- LOG.md is not touched.

## 8. Files

```
 M FILE_STRUCTURE.md
 M QUESTIONS.md
 M README.md
 M docs/00-company-profile.md
 M docs/01-review-and-benchmark.md
 M docs/02-system-design-flows.md
 M docs/03-remarks-alerts-notifications.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/08-integrations.md
 M docs/09-ui-ux-spec.md
 M docs/12-production-setup.md
 M docs/runbook.md
 M docs/training/digital_marketing_head.md
 M docs/training/employee.md
 M docs/training/everyone.md
 M docs/training/operations_head.md
 M docs/training/team_lead.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/functions/sync-seo/seo.ts
 M supabase/seed/reference.sql
 M supabase/tests/triggers/onboarding.test.sql
 M supabase/tests/triggers/tech_detour.test.sql
 M web/e2e/f13-studio.spec.ts
 M web/e2e/f26-tech.spec.ts
 M web/e2e/helpers/routes.ts
 M web/e2e/shell.spec.ts
 M web/src/a11y-routes.test.ts
 M web/src/app/(app)/admin/people-roles/_lib/data.ts
 M web/src/app/(app)/admin/settings/_lib/settings.ts
 M web/src/app/(app)/brands/[slug]/_components/IssuesData.ts
 M web/src/app/(app)/brands/_components/BrandParts.tsx
 M web/src/app/(app)/brands/_lib/brand.ts
 M web/src/app/(app)/hiring/_lib/data.ts
 M web/src/app/(app)/kpis/_components/targets-data.ts
 M web/src/app/(app)/people/_components/JoinerSetupPanel.data.ts
 M web/src/app/(app)/people/_lib/data.ts
 M web/src/app/(app)/projects/[code]/page.test.tsx
 M web/src/app/(app)/projects/[code]/page.tsx
 M web/src/app/(app)/projects/_lib/data.ts
 M web/src/app/(app)/sales/_lib/data.ts
 M web/src/app/(app)/settings/access/page.tsx
 M web/src/app/(app)/studio/[id]/page.tsx
 M web/src/app/(app)/studio/_components/Board.tsx
 M web/src/app/(app)/studio/_lib/data.ts
 M web/src/app/(app)/studio/page.tsx
 M web/src/app/(app)/tasks/_lib/data.ts
 M web/src/app/(app)/tasks/_lib/templates.ts
 M web/src/app/(app)/tech/[kind]/[id]/page.tsx
 M web/src/app/(app)/tech/[kind]/new/page.tsx
 M web/src/app/(app)/tech/_components/parts.tsx
 M web/src/app/(app)/tech/_components/tables.tsx
 M web/src/app/(app)/tech/_lib/data.ts
 M web/src/app/(app)/tech/_lib/model.ts
 M web/src/app/(app)/tech/_lib/tech-lib.test.ts
 M web/src/app/(app)/tech/actions.ts
 M web/src/app/(app)/tech/page.tsx
 M web/src/app/(app)/tech/pages.test.tsx
 M web/src/app/(app)/tech/projects/[code]/page.tsx
 M web/src/app/(app)/tech/projects/new/page.tsx
 M web/src/app/(app)/updates/_lib/data.ts
 M web/src/app/globals.css
 M web/src/components/home/TileSection.test.tsx
 M web/src/components/home/UnitGrid.tsx
 M web/src/components/home/model.ts
 M web/src/components/home/tiles.test.ts
 M web/src/components/home/tiles.ts
 M web/src/components/layout/CommandPalette.test.tsx
 M web/src/components/layout/CommandPalette.tsx
 M web/src/components/layout/MobileNav.test.tsx
 M web/src/components/layout/MobileNav.tsx
 M web/src/components/layout/Sidebar.test.tsx
 M web/src/components/layout/Sidebar.tsx
 M web/src/components/layout/TopBar.tsx
 M web/src/components/layout/menu-counts.test.tsx
 M web/src/components/layout/menu-counts.ts
 M web/src/components/layout/nav-icons.tsx
 M web/src/components/layout/theme-contrast.test.ts
 M web/src/components/threads/model.ts
 M web/src/lib/nav.test.ts
 M web/src/lib/nav.ts
 M web/src/lib/units.ts
?? orchestration/reports/P5-ROUND4-build.md
?? supabase/migrations/20261228010000_49_branches.sql
?? supabase/tests/rls/94_branches.test.sql
?? web/src/app/(app)/ai/
?? web/src/app/(app)/tech/_components/BranchLists.tsx
?? web/src/components/layout/BranchMark.tsx
?? web/src/components/layout/branch-page.tsx
?? web/src/lib/units.test.ts
```

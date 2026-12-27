# P5-SHELL build: shortcuts, saved views, counts in the menu, alert strips, sorting and filters, app icons, breadcrumbs

Branch p5-shell, 27 Dec 2026. Findings S-10, S-11, S-16, S-17, S-19, S-22. Each was checked in the code first; all were true.

## What was built

**S-10 Shortcuts** (`components/layout/Shortcuts.tsx`, `lib/shortcuts.ts`)
- `?`, `G I`, `G H`, `G B`, `N`, `C` in one key handler of the shell; the `?` window lists only what works for the person's role.
- They do not fire while somebody types, with a window or menu open, with Ctrl, Alt or Meta, or held down. A switch in the `?` window and in Settings turns them off for the device; the Inbox keys (J, K, U, E, H, /) follow it too.
- `C` opens the remarks of the row in focus, else of the page, else of the record. When the record already has a remark, the chat opens on it and **New remark** is one press away.
- `P` pins the open chat. It is a key of the remark window itself, so it is the one that works with a window open, and only when nobody is typing.
- Search window, by role: New task, Write daily update, New remark on this page, Go to inbox, New joiner, Keyboard shortcuts.
- `NewTaskShortcut.tsx` of `/tasks` is gone: N works on every page.

**S-11 Saved views** (`components/views/`, `20261227140000_46_menu_and_views.sql`)
- A button on Tasks, Sales, Studio, Content calendar and Ads: save, open, rename, share or stop sharing, take away. Nothing is read until it is opened.
- New column `saved_views.removed_at` (spec first). A view that was taken away is kept, shows to nobody but its owner, and its name is free again: the unique constraint became a unique index over the views still there.
- Sharing is offered to a Team Lead, the Business Head and the Founder, as the guard already says. Nobody got a new right.
- Only the filter names of that page are stored and read back, so a row in the table cannot lead to another address.

**S-16 Counts in the menu** (`public.menu_counts()`, `components/layout/MenuCounts.tsx`)
- One call for the whole menu: remarks "Waiting for me" (the Inbox's meaning) and the open alerts of the Alerts tab. It runs as the caller, so the policies leave out what the person cannot open.
- Read again when the Inbox count is, and after the person's own remark or alert action; not in a hidden tab. No number while unknown or when nothing waits.
- The link keeps its plain name; the number is its description for a screen reader. Entries that p5-tasks adds get their number without a change here.

**S-17**
- `AlertStrip` on task, project, deal, Studio item, post, client report and meeting, asked for only when the alert badge counted something. The brand and ad account strips use the same component now: three alerts, the rest behind "2 more alerts".
- `/tasks` filters by brand and assignee and sorts by key, title, status, due and priority, in the database. `/projects` filters by brand and owner and sorts by code, name, status, health and target end, over the list it reads anyway.

**S-19** PNG icons of 192 and 512 px and a maskable one, a plain K drawn with Windows' own System.Drawing; the manifest, the push message and the Apple icon use them. `TODO(Q-22)`.

**S-22** The top bar shows breadcrumbs (docs/09 §2 asks for them): the menu entry as a link, then the code of the record or what it is. Settings, Handoffs, Blockers and the home lists have their names.

## Decisions
- Left simple, and docs/09 says so now: list pages have no strip (their rows have badges), columns cannot be hidden, and only the lists of tasks and projects sort by column head. The sales list keeps its order by days in the stage, which its text explains; p5-sales works in that file.
- A saved view of the content calendar opens on today, not on the day it was saved.
- The breadcrumb comes from the address, so a brand or a person reads "Details"; the page itself has the name as its heading.

## Shared files touched
`spec/spec.py` (one column, one unique rule), `lib/nav.ts` (only `breadcrumbs`, at the end), `threads/Conversation.tsx` (P), `threads/PageRemarksBar.tsx` (one attribute), `InboxLayout.tsx` (the switch), `tasks/page.tsx`, `TaskList.tsx`, `tasks/_lib/data.ts`, `projects/page.tsx`, `projects/_lib/data.ts` (`owner_id`), one block each in seven record pages, `rls/90_perf` (a comment).

## For the coordinator
- The migration drops one unique constraint (`saved_views_person_id_page_key_name_key`) to make it a partial index. No row changes, but G-17 asks for a line in LOG.md.
- Run `supabase gen types`: `saved_views.removed_at` and `menu_counts` are not in `database.ts` yet; the code works round it (`components/views/data.ts`, `MenuCounts.tsx`).
- Not tried in a browser: the shortcuts, the install offer of Chrome and the look at 375 px. The e2e steps are written and linted, and run in CI.
- `menu_counts()` as the Founder with 1,000 open alerts took 327 ms on the test database, nearly all of it `my_alerts()`, which the Alerts tab uses too. It is read about once a minute for each open tab.

## Tests

New: `rls/93_menu_and_views` (17), `Shortcuts.test.tsx`, `menu-counts.test.tsx`, `views.test.tsx`, `AlertStrip.test.tsx`, `sort.test.ts`, `shortcuts.test.ts`, `app-icons.test.ts`; more in `nav`, `CommandPalette` and `tasks/page` tests. Pins updated: `schema/00` (generated), `rls/90_perf` (the reason), `rls/qa_p1t04b_probes` (the new column: only the owner changes it). `internal-links.test.ts` knows `/icons`. e2e, for CI: `shell.spec.ts` (shortcuts and their switch, breadcrumb, a saved view kept, opened, taken away; the search window's list), `n-alerts.spec.ts` (the strip on a task, the number beside Tasks).

**Database**, all 194 files once on a fresh `kdb.sh up`, in three parts at the same time:
```
kdb summary: files=65 tests=4949 failed_files=2
kdb summary: files=65 tests=7762 failed_files=2
kdb summary: files=64 tests=5576 failed_files=2
```
| File | Why | Alone |
|---|---|---|
| alerts/qa_r3_recheck, kpis/06_home, triggers/person_setup | "deadlock detected" between the parts | ok 66, 59, 139 |
| rls/qa_p1t04b_probes | the pin of saved_views, updated | ok 36 |
| auth/session_check #10 | the known gap of kdb | not run again |
| imports/golive #47, #49 | **not of this branch:** the test loads a client issue raised "today 09:00", which is in the future between midnight and 09:00 India time. It ran at 00:10. | still 2 failures; with `{today} 00:01` in a copy, 75 of 75 |

The last one will also fail in CI between 18:30 and 03:30 UTC. I left the file alone.

**Web**
```
 Test Files  241 passed (241)
      Tests  3747 passed (3747)
```
An earlier full run found 15 failures (13 in `sales/page.test.tsx`, 1 in `app-layout`, 1 in `internal-links`: mocks without the new hooks, and `/icons` and `/home` taken for pages); they were fixed and that run was stopped. `pnpm typecheck`, `pnpm lint`: no error, no warning. `pnpm format:check`: "All matched files use Prettier code style!". `python spec/spec.py` leaves nothing new to write. No build and no browser here (the rules of this round).

**Mutants** (4, all caught)
| Change | Caught by |
|---|---|
| `saved_views_select` without `removed_at is null` | rls/93 #15 |
| `menu_counts` security definer | rls/93 #6, #10 |
| shortcuts do not look for an open window | Shortcuts.test "nothing fires while that window is open" |
| a view keeps the whole address | views.test, 3 tests |

## git status --short
```
 M docs/03-remarks-alerts-notifications.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/09-ui-ux-spec.md
 M docs/training/everyone.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/rls/90_perf.test.sql
 M supabase/tests/rls/qa_p1t04b_probes.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/e2e/n-alerts.spec.ts
 M web/e2e/shell.spec.ts
 M web/public/manifest.webmanifest
 M web/public/sw.js
 M web/src/app/(app)/agency/ads/[id]/page.tsx
 M web/src/app/(app)/agency/ads/page.tsx
 M web/src/app/(app)/agency/content/[id]/page.tsx
 M web/src/app/(app)/agency/content/page.tsx
 M web/src/app/(app)/brands/_components/BrandHeader.tsx
 M web/src/app/(app)/calendar/[id]/page.tsx
 M web/src/app/(app)/projects/[code]/page.tsx
 M web/src/app/(app)/projects/_lib/data.ts
 M web/src/app/(app)/projects/page.tsx
 M web/src/app/(app)/reports/[id]/page.tsx
 M web/src/app/(app)/sales/[code]/page.tsx
 M web/src/app/(app)/sales/page.test.tsx
 M web/src/app/(app)/sales/page.tsx
 M web/src/app/(app)/settings/page.tsx
 M web/src/app/(app)/studio/[id]/page.tsx
 M web/src/app/(app)/studio/page.tsx
 M web/src/app/(app)/tasks/[key]/page.tsx
 D web/src/app/(app)/tasks/_components/NewTaskShortcut.tsx
 M web/src/app/(app)/tasks/_components/TaskList.tsx
 M web/src/app/(app)/tasks/_lib/data.ts
 M web/src/app/(app)/tasks/_lib/tasks-lib.test.ts
 M web/src/app/(app)/tasks/page.test.tsx
 M web/src/app/(app)/tasks/page.tsx
 M web/src/app/layout.tsx
 M web/src/components/data/ScrollRegion.test.tsx
 M web/src/components/layout/AppShell.tsx
 M web/src/components/layout/CommandPalette.test.tsx
 M web/src/components/layout/CommandPalette.tsx
 M web/src/components/layout/MobileNav.tsx
 M web/src/components/layout/Sidebar.tsx
 M web/src/components/layout/TopBar.tsx
 M web/src/components/layout/app-layout.test.tsx
 M web/src/components/notifications/InboxLayout.tsx
 M web/src/components/threads/Conversation.tsx
 M web/src/components/threads/PageRemarksBar.tsx
 M web/src/internal-links.test.ts
 M web/src/lib/nav.test.ts
 M web/src/lib/nav.ts
?? orchestration/reports/P5-SHELL-build.md
?? supabase/migrations/20261227140000_46_menu_and_views.sql
?? supabase/tests/rls/93_menu_and_views.test.sql
?? web/public/icons/
?? web/src/app-icons.test.ts
?? web/src/components/alerts/AlertStrip.test.tsx
?? web/src/components/alerts/AlertStrip.tsx
?? web/src/components/alerts/RecordAlerts.tsx
?? web/src/components/data/FilterSelect.tsx
?? web/src/components/data/SortHead.tsx
?? web/src/components/layout/MenuCounts.tsx
?? web/src/components/layout/Shortcuts.test.tsx
?? web/src/components/layout/Shortcuts.tsx
?? web/src/components/layout/menu-counts.test.tsx
?? web/src/components/layout/menu-counts.ts
?? web/src/components/views/
?? web/src/lib/shortcuts.test.ts
?? web/src/lib/shortcuts.ts
?? web/src/lib/sort.test.ts
?? web/src/lib/sort.ts
```

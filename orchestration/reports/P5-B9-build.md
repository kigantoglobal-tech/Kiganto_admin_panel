# P5-B9 build report: daily update, calendar, Inbox, admin and the Roles page

Branch p5-b9, from p5-design 7ebf60a4, 2026-12-28. Package B9 of look-pages.md (sections 11, 12, 13, 17, 18, 19). Not committed. **No database change**, no migration, no new dependency.

## What changed

**/updates, "Daily update"** (P:1452-1465)
- One update with two times: the line under the title says when the reminder comes and by when it is due. Both are read from `settings` (12:30 and 18:30 today). "Submitted today." in green, also while another day is open.
- The form on a white card on the left. On the right my open tasks (key, status, due), my last 7 days, and for a Team Lead **Team freshness**: who is in today, else the last day somebody sent one.
- Team view, HR's Submitted or missing, the day picker and `/updates/weekly`: the new look only.

**/calendar** (P:1483)
- A card for each day with a meeting or somebody away; the other days in one line ("Nothing on Thu 7 Jan, Sat 9 Jan").
- In a card: time and title, until when, kind, brand, four names (organiser first) and "+3 more", Google Meet, Remark, the alert badge.
- **Clash** chip and a sentence: "Dev S. also in “Proposal follow-up” at 3:30 pm". It asks `public.meeting_conflicts()`, one question for each day from today on. If that fails, the page says so.
- `/calendar/new` and one meeting: cards, two columns.

**Inbox** (P:853-926): title, counts and Mark all read in the left column; underlined tabs with a blue number; round search; chips 32 px, light blue when on; icon on light blue; Details button in the head of the chat; the empty pane says "Show the 2 waiting for you".

**/admin/roles, "Roles and visibility"** (P:1486), new, for the Founder and the Business Head, only read
- The table of docs/04 §3: 14 roles, 26 rows, in plain words, own column marked, with the exceptions of the notes under the name of a row.
- "The same for everybody": six rules. A card for each role: what they do, see and may do, their overview, their pages (from `lib/nav.ts`) and KPIs (from `role_profiles`).
- `matrix.test.ts` reads docs/04 and fails when a cell differs. It also compares ten rows with the menu, and three with the rules of the pages. All agreed at the first run.
- Its line is out of `STILL_TO_COME`, which is empty now.

**/admin/people-roles, "Access mapping"** (P:1491): **Not signed in yet** (who, role, since when), **Rules the panel applies**, then everybody with Email first and a FilterBar. **Add a person** leads to the joiner sheet. `DirectoryFilterForm` is deleted; nothing used it any more.

**/admin/audit** (P:1498): a table When, Who, What. What is the sentence with its first change; the other fields open under it. One search field, the rest behind "Filters (n)".

**/access-requests, /settings/access**: the new look only.

## Different from the prototype on purpose

1. **The Roles table is docs/04, not the prototype's cells** (several are out of date), and there is no "Preview as".
2. **Of a clash with something the reader may not open** the card says "also busy with something else at this time". The brief says "another meeting", but it can also be an entry of somebody's Google Calendar.
3. **No list of refused sign-ins**: they are not stored (Q-C). "Not signed in yet" stands in its place.
4. **Role and department are not changed in the row**: the person's page has the checks (open work, the Founder's approval for HR).
5. **Joining is one path**: a button, no second form.
6. **The Inbox keeps three tabs** (docs/03).
7. **Before the time it is due, a missing update is "Due today"**, not red.
8. **The audit search has a Search button**: it has dates, which FilterBar cannot do.

## New for people who know the panel

- The Founder and the Business Head start the calendar on **Every meeting** (before: their own), as in the prototype. "My meetings" is one press away.
- An audit row shows one changed field at once (before: four). The hidden and unrecorded columns are inside the opened part.
- On the week's cards "No Meet link: Google Calendar is not connected" is no longer repeated; the page says it once.

## Files outside the package's list (small)

- `components/threads/Conversation.tsx` (new prop `headActions`), `components/alerts/MyAlerts.tsx` (one class), `people/_components/PeopleParts.tsx` (the deleted form), `lib/nav.ts`, `lib/nav.test.ts`, `a11y-routes.test.ts`, `narrow-screens.test.ts`.
- e2e: `f10`, `f16`, `f24`, `f28`, `look`, `helpers/routes.ts`. Docs: 03, 04, 09, `FILE_STRUCTURE.md`, `training/founder.md`.

## At the merge

- **p5-sheets, `admin/audit/_components/EntryItem.tsx`: a conflict is certain.** Its line `entry.source ? " · in the …"` stood after the time, which is a column of its own now. Put it in the grey line of the What cell, beside the address. If it is lost, nothing says that a change came from a Google Sheet.
- p5-sheets also changes `lib/nav.ts`, `nav.test.ts`, `routes.ts`, `a11y-routes.test.ts` and `FILE_STRUCTURE.md`, a line or two beside mine. Whoever sees `/admin/google-sheets` is not in the Roles table; that needs a word in the row of connections, and in docs/04.
- p5-live changes docs/03, 04, 09 and `training/founder.md` in other places. It touches no file of the Inbox.

## Checks

`pnpm test --maxWorkers=2`, every file, once:

```
 Test Files  1 failed | 280 passed (281)
      Tests  1 failed | 4406 passed (4407)
```

The failure was mine: I had changed the name of the Google Meet link, which the deal page shows too. The old name is back. Small changes came in while that run went (that link, the calendar's first view with its test, two lint findings), so the folders they touch ran again. The full run was not repeated:

```
calendar, updates, admin/people-roles, sales page, people pages
 Test Files  20 passed (20)
      Tests  337 passed (337)
lint            ✖ 6 problems (0 errors, 6 warnings)     (none in a file of this package)
typecheck       ✓ Types generated successfully
format:check    All matched files use Prettier code style!
```

Mutants, 4 of 4 found: a meeting clashes with itself; a cell of the Roles table differs from docs/04; the Portal Admin opens the Roles page; "Submitted today" follows the opened day.

axe on the rendered markup of Roles, Access mapping, Audit log, a calendar card and the daily update: nothing found.

## Not checked

- **Nobody has seen these pages in a browser.** Look first at: the Roles table while it scrolls sideways (the first column stays from 768 px on), the calendar cards at 375 px, the head of the Inbox column at 340 px, the audit filters on a phone.
- The e2e steps are written, linted and type-checked, not run.
- **Speed**: the calendar asks up to 7 questions more, all at once; `/updates` up to 3 more. Not measured.
- The words of the role cards are mine, from docs/04 §1 to §3 and §7. Only the table is tied to the document by a test.

## Left

- The Roles page, Access mapping and the audit log have no "Remarks on this page": there is no page key for them. That needs a row in `threads.pages()` and in `settings.page_owners`, so a migration.

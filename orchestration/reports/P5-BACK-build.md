# P5-BACK: back and forward, and nothing lies over something else

Branch p5-eyes on p5-design 88053c76. No database change, nothing pushed. Tried in the real browser (Edge, headless) against the trial database: first the trial panel on port 3000 and an unchanged build of this branch, then my build on port 3001. Nothing was saved; words typed into a remark and two forms were never sent. My server is stopped.

## 1. Overlap

**The picture:** the live line was placed absolutely, 5.5 px into "Remarks on this page" (line 62 to 81.5 px, button from 76 px), on every page with a page bar at 1024 px and wider. It now has a row of its own in the frame (`data-page-top` in `AppShell`), shared with the path of a record. The row is always kept, so nothing moves when the line comes.

**All pages, by measurement:** a script compares the boxes of all visible words, buttons and fields, and finds what is cut off, sticks out or makes the page wider than the screen. It was checked against the old panel (finds the live line) and with planted faults (finds them).

| Who | Pages | Widths | Left over |
|---|---|---|---|
| Founder | 110 | 375, 1024, 1440 | nothing |
| Team Lead, performance ads | 110 | same | only the remark button in the corner of KPI tiles, on purpose; it covers no words |
| Account Manager | 110 | same | nothing |
| Employee, performance ads | 101 | same | as the Team Lead |
| Founder, 11 pages, by night | 11 | 375, 768, 1024, 1280, 1440 | nothing |
| Founder, 30 pages with very long names | 30 | the same five | nothing |
| Windows, menus, filter boxes (14 on a phone, 13 at 1024) | | 375, 1024 | nothing but menus and filter boxes over the page, on purpose |

110 is where the script stops; the pages are different ones (address without its id), and it did not see every page of the Founder. The other widths of the windows were not finished: the browser ran out of memory.

**Found on the way, fixed at the shared cause:**
- "₹17.65L" broke into "₹17.65" and "L" on the home at 1024 px: a long figure is now smaller in a narrow cell and stays on one line (`Figures.tsx`).
- Client names broke inside the word at 768 px ("Meridi / an") on /sales: names in a table keep 104 px, the table scrolls instead (`globals.css`).
- Deal codes broke at the hyphen on /sales.
- On a phone "changes show when you are done" would have made the live line two lines while somebody types: there it now stands alone.

Broken words were looked for on 18 pages of the Founder at the five widths, not on all.

Left: an account or invoice number may break at its hyphen in a narrow column.

## 2. Back and forward

"Before" is the trial panel or the unchanged build. "Now" is my build.

| Tried | Before | Now |
|---|---|---|
| 18 lists (Brands, Tasks twice, Sales, Ads, Social media, SEO, Influencers, Studio, AI, Tech, People, Hiring, Client reports, Performance, Decisions, Projects, Overview), scrolled: open a record, back, forward, back | right page, filters and height; **the focus was lost on every one but two** | same, and the focus is on the row |
| The same as Account Manager, Team Lead, Employee (4, 4 and 4 lists) | not tried | right |
| Two brands with tabs, one opened by the search; four steps back and forward | the right brand and tab each time; **the new brand opened 67 px down; the list was at its top when gone forward to** | right |
| Ten different pages, ten steps back, ten forward | right pages; **the focus on a menu entry of another page; every height lost on the way forward** | right |
| Reload on a list; reload on a record, then back | **the list started at its top** | right place, focus on the row |
| Back after somebody else may have changed something | **the copy of before, nothing read again, and the live line said it was read just now** | copy shown at once with its true time, read again a few seconds later; place and focus stay |
| Typed text in a form, away, a page read again, back | kept | kept |
| Back with a window open (remark, alert, search, keys, bell, account menu) | **the page behind changed and the window stayed: the chat of KG-904 over the task list** | the window closes, the page stays, a draft is kept, focus back on its button |
| Search over a remark, Back three times | not tried | closes the search, then the remark, then leaves |
| KPI window; on a phone More and a chat of the Inbox | not tried in the old one | close first |
| The path "Tasks / KG-618" on a filtered, sorted list | **the plain list, at its top** | the list as it was left |
| Go to from a remark and from an alert, then back | not tried | right |
| New task with N on a brand, then leave without saving | **"Back to tasks" led to the tasks** | Cancel leads to the brand and its tab |
| Cancel in New task on the list | one more step in the history | back |
| "Older entries" of the audit log, back | right | right |
| Search typed in Tasks, open, back | right | right |
| Two quick Backs | right | right; with a window open they only close the window |
| Row opened in place, record in another row, back, reload | not tried | right |
| Enter on a focused row, Tab after coming back | Tab began at the top of the page | goes on from the row |
| Backspace, Escape, arrows, Home, Page Down, Alt+arrows, Ctrl+R, Ctrl+C | nothing taken by the page | same |
| A brand's address with an id instead of its name | sends on, Back works | same |

**Never seen:** a page of another brand. What looked like it was the window that stayed.

**Not tried:** the keys Alt+← and Alt+→ themselves. A headless browser does not have them. The page does not take them, and the browser's own Back was used instead. Billing has no link to a record for the Founder and the Account Manager in the made-up data. Alerts as a page does not exist (Alerts is a tab of the Inbox). Nothing was saved, so "after saving" is checked by unit tests only.

## How it is built

- `lib/places.ts`, `layout/WayBack.tsx`: every entry of the browser's history has its place (address, height, the link pressed last), kept for the tab, gone at sign-out. Built on the Navigation API; a browser without it keeps Next's own behaviour.
- `layout/BackLink.tsx`: `BackLink` for all "Back to ..." links and the path, `CancelLink` for pages that are only a form.
- `lib/open-made.ts`: 22 `redirect` calls of actions that make a record. From a page that is only a form the record takes its place in the history; a form on a list leaves the list there.
- `LiveUpdates`: knows whether Back brought a copy. People, Hiring and Admin have no live line, but are read again after Back too.

## Chosen where the wish was open

- Back closes an open window first, like Escape. docs/09 said nothing.
- "Back to tasks" on a page that is only a form is now "Cancel": it leads to where it was opened from, which need not be the tasks.
- Filters still replace the address (Back does not go through each letter); tabs, order and open rows are steps.
- A field does not get the focus back (keyboard of a phone).
- Closing the New joiner panel replaces its address: Back does not open it again.

## Tests and docs

- New: `WayBack.test.tsx` (12), `open-made.test.ts` (11), `e2e/back-and-forth.spec.ts` (5 tests) with `e2e/helpers/overlap.ts`. The e2e spec was **not run** (GitHub does); its measuring helper was run on 9 pages of the trial data at five widths and found nothing.
- 4 mutants, each found: Back taken for a new page (2 tests fail), a window that does not stop Back (1), places kept after sign-out (1), a list with a form replaced (1).
- docs/09 (§1, §2, §3), `docs/training/keys.md` (new), `everyone.md`, `README.md`. The `?` window has Alt ←, Alt → and Esc.

## Checks

```
pnpm test --maxWorkers=1 (all, once)   Test Files  3 failed | 301 passed (304)
                                       Tests       3 failed | 4687 passed (4690)
```
The three: two tests pinned what was changed on purpose ("Back to defects" is Cancel; the joiner panel replaces its address), and the check of internal links read a piece of `open-made.ts` as a page. All corrected; those files and the new ones run again: 5 files, 120 passed. The full run was not repeated.

typecheck: no error. lint: 0 errors, 6 warnings (none new). format:check: all files. `pnpm build`: compiled.

Shared files touched: `AppShell`, `Crumbs`, `PageBar`, `LiveUpdates`, `globals.css`, `Figures`, the action files (one line each) and 33 pages (the link back). Not touched: admin/google-sheets. In tasks: the two actions, `RecurringWork`, `NewTaskForm`, two pages.

# Round 2: the findings of P5-BACK-review.md

On p5-design 42853555. Tried on my own build on port 3001 (stopped again); port 3000 was not touched, nothing was saved.

| | What was done | Seen in the browser |
|---|---|---|
| B-1 | After Back the engine asks for a connection and a session first (`catchUp`) | Offline, Back twice, 12 s each: the pages stay, "Not live" with the old time; connected again: read once by itself. Session gone: the page stays, the banner offers the sign-in |
| B-1, more | **Found on the way:** once a page has been read again, Next has no copy of the others. Offline Back then went to the browser's error page all the same. Back now stays on the page when there is no copy and no connection or session | Before: error page. Now: the page stays |
| B-2 | Places stand under the person's id; anybody else's are dropped, with or without a reload. Of a pressed link only a number made from its words and address is kept. Addresses keep their search, because that is the place | Founder searches "Meridian", session ends, Employee signs in: the path leads to `/tasks`, "Meridian" is nowhere in the tab's storage |
| B-3 | Lists are read from storage once. When popstate comes after the page, the live line is told that it was a copy | `window.navigation` taken away: plain list, the true time after Back, read again once |
| B-4 | The second step takes the place of the first (`FirstStep`), for all four kinds of records | Cancel in step 2 leads to the defects |
| B-5 | Decided: only forms that are shown hold a reading up. | Text in 6 forms, away, Back (the page is read), Back: all 6 texts are there |
| B-6 | After a sign-out in another tab places are kept again once `checkSession` says that the person is signed in | by unit test only |

**Left:** a link pressed without a connection still leads to the browser's error page if its page was not loaded before. That was so before this work. A person whose session ends without a sign-out leaves their addresses in the tab's storage until the next person signs in there.

e2e, **not run**: `back-and-forth.spec.ts` has two more tests, Back without a connection and the next person in the same tab.

```
pnpm test --maxWorkers=1 (all, once, on the final code)   Test Files  305 passed (305)
                                                          Tests       4705 passed (4705)
```
typecheck: no error. lint: 0 errors, 6 warnings (old). format:check: all files. No mutants were made in this round.

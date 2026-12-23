# P1-T10 build report, round 1

Threads UI (remarks). Built in the worktree `admin_panel-p1-t10` on branch `p1-t10` (from p1-t09 at 734940a). No commit, no push, nothing remote. LOG.md and BUILD_PLAN.md were not edited by me (see "Outside the write paths", item 1: they show as modified only because of the p1-foundation merge).

Built to the P1-T09 **round 2** rules, so nothing needs rework when round 2 lands:

- the opening message is the remark's first message (start_thread);
- Reopen on a resolved remark shows only to its raiser, owner, people mentioned in it and people who posted in it, as long as `thread_rights.can_reopen` also allows it. The raiser's move from reopened to resolved follows `can_resolve`;
- the UI has no edit or remove control for messages, so there is nothing to hide after resolve;
- the UI never updates `notifications` directly. Read state goes only through `mark_threads_read`;
- page remarks are shown only where `can_see_page` says the role's docs/04 §3 modules include the page (see Decision 7).

## Result

All 13 N-cases named in the row (N1, N2, N3, N6, N13, N14, N15, N17, N18, N19, N20, N21, N22), plus the axe check, pass in Playwright on the shared stack: **14 passed, 0 failed**. Typecheck, lint, format, `pnpm test` (569 tests) and `pnpm build` pass. No new dependency, SQL or migration.

## Gates (real output, last run after the final edit)

```
$ pnpm typecheck
✓ Types generated successfully
typecheck=0
$ pnpm lint
$ eslint
lint=0
$ pnpm exec prettier --check .
All matched files use Prettier code style!
fmt=0
$ pnpm test
 Test Files  41 passed (41)
      Tests  569 passed (569)
test=0
$ pnpm build
✓ Compiled successfully in 9.7s
├ ◐ /brands
├   /brands/[slug]
│ └ ◐ /brands/[slug]
├ ◐ /kpis
├   /kpis/[code]
│ └ ◐ /kpis/[code]
build=0
```

The threads unit tests alone: `vitest run src/components/threads`: 7 files, 44 tests passed.

`supabase gen types typescript --local`, run after a reset from this worktree, matches `web/src/types/database.ts` exactly (5427 lines, no diff), so the resolved merge conflict in that file is correct.


## Changed files

### In the plan's write paths: `web/src/components/threads/**`, `web/e2e/n-threads.spec.ts`

| File | What |
|---|---|
| `model.ts` | Pure logic, no I/O. Types and the columns selected for each table. `thread_participants` is read as `thread_id, person_id, role` only, never `last_read_at` or `muted`, so other people's read receipts and mute state never reach the browser. It also holds conversation keys (one chat per record; a KPI chat per tile, `kpi:<code>`; one chat per page), Go to hrefs and labels, badge tone and accessible name, the timeline (time order, day separators, own messages, each remark's opening bubble, a quote when the reply switches remark), the default reply target, who is told, the notification preview (worded as the DB titles), button rights from `thread_rights` narrowed to round 2, @mention parsing, the Remarks list grouping and filters, and the dock limit of 3. |
| `mime.ts` | The upload type is read from the file's first bytes (`sniffMime`), not from its name or its declared type: PDF, PNG, JPEG, WebP, GIF, text and CSV (strict UTF-8, no HTML, SVG or XML), and Office files (a ZIP plus the docx, xlsx or pptx extension). Other ZIPs and anything unknown are refused. It also caps size at 25 MB and builds the bucket path `thread/<thread>/<uuid>/<safe name>`. |
| `signing.ts`, `attachment-action.ts` | `signAttachment(path)` is the only Server Function. It calls `requireMe()` first, checks the path against the bucket's exact name pattern (zod), then runs `createSignedUrl(path, 60, { download: true })` as the signed-in person (the server client, publishable key and RLS). The link is made when the file is clicked, opened at once, and never stored, cached or logged. Storage refusals come back as `denied` with no detail. |
| `realtime.ts` | Private channels only, `thread:<uuid>` (the only topic the DB opens). `await realtime.setAuth(token)` runs before the first subscribe, so a channel never joins with the anon key. Channels are refcounted because the client dedupes by topic. Postgres Changes on `thread_messages` (INSERT, UPDATE) and `threads` (UPDATE) only trigger a re-read through REST and RLS: payloads are never used as content. Typing goes through Presence on the same private channel, `{person_id, typing}`; a typing id is shown only for people the chat already read from the DB, by that name. `teardownRealtime()` runs `removeAllChannels()` then `realtime.disconnect()`. |
| `data.ts` | Every browser read and write, as the person (RLS). DB messages are shown only when they are our own guard texts ending in "(docs/0x …)"; anything else gets a plain fallback (G-06). |
| `drafts.ts` | Drafts kept per conversation in localStorage (N17), cleared on send and on sign-out. |
| `BadgeProvider.tsx` | Badges register their keys; one debounced `thread_badges_for` call per page (N14). It refreshes after the person's own actions, on tab focus and every 60 s, and keeps the last counts on error. |
| `ThreadBadge.tsx`, `KpiRemarkButton.tsx` | The badge: count, red when unread, "!" when overdue or an escalation, shown on hover or focus when empty. It opens the chat and never navigates. `data-badge`, `data-tone` and `data-open-count` are there for tests. KpiRemarkButton is a ThreadBadge on `record_type 'kpi'`, the scorecard owner and `kpi:<code>`. |
| `PopoverProvider.tsx` | The remarks layer in the shell: openChat, openThread (deep links, list), openList, pin, unpin and fold, Go to (docks the chat folded, navigates, scrolls to the anchor and outlines it for 2 s), and the dock kept in sessionStorage. On sign-out (the SIGNOUT_PATH form submit, capture phase) and on unmount it tears down Realtime and clears drafts and the dock. |
| `RemarkWindow.tsx` | Base UI Dialog, `modal="trap-focus"`: focus is trapped but the page's scroll is not locked or moved. 540 px wide, up to 700 px tall, light backdrop; a 90% sheet on a phone. Esc, the backdrop or Close shut it, and `finalFocus` returns focus to the opener. Views: chat, list and no-access ("You don't have access to this remark", with Request access). |
| `Conversation.tsx` | One chat, used by the window and the dock (the Inbox pane later). Loads under RLS, listens on up to 10 remarks' channels, marks itself read when opened (a folded dock chat counts new messages instead), sends optimistically (a pending bubble; Retry on failure), and has status actions from `thread_rights`. Attachments get a Download button. |
| `Composer.tsx` | A textarea: Enter sends, Shift+Enter adds a line, Ctrl+Enter sends and marks done. A reply-to bar sits above it, and a "who is told" line below. @mentions search the directory, each name is checked with `thread_mention_check`, a refused one shows "X can't see this record", and every mention is checked again just before sending (N13). New remark has type chips; only Note is enabled for roles that cannot raise typed remarks (N22). It shows To (prefilled from `thread_defaults`), Reply by, High priority, the "is told" note (escalations also name the manager) and the live notification preview (N21). |
| `RemarksList.tsx` | The list: unread first, then newest, with filters All, Waiting for me, I raised, KPIs and Open (N20). Also `RemarksButton` for the top bar, with the unread count from `notifications.read_at` (select only). |
| `MiniWindowDock.tsx` | Up to 3 pinned chats, which stay open and live across pages (N15). A 4th shows "The dock holds 3 chats. Close one to pin another." with a Close button for each chat. Fold, count of new messages, Go to and Close. |
| `PageRemarksBar.tsx` | The page threads rail: "Remarks on this page" with its count. For people who may start typed remarks it adds "Remarks here go to X unless you pick someone else", with X from `thread_defaults` (settings.page_owners). |
| `DeepLinkOpener.tsx` | Reads `?thread=` and `&msg=` through `lib/deeplink.ts` and opens the remark over any page (N2, N3). |
| `index.ts` | Exports. |
| Tests | `model.test.ts`, `mime.test.ts`, `attachment-action.test.ts`, `drafts.test.ts`, `BadgeProvider.test.tsx` (50 badges, 1 call), `PopoverProvider.test.tsx` (sign-out teardown, dock of 3, no-access link), `composer-dates.test.ts`. |
| `web/e2e/n-threads.spec.ts` | The N-cases and axe. See "e2e" below. |

### Outside the write paths (please confirm)

1. **The p1-foundation merge.** The worktree had no P1-T08 shell (p1-t09 branches off before it). I ran `git merge --no-commit --no-ff p1-foundation`. It is staged and uncommitted (MERGE_HEAD present). Its only conflict was `web/src/types/database.ts` (the `search_records` block next to the thread RPCs), which I resolved by keeping both blocks. Everything staged with status `A`, `M` or `D` in `git status` comes from that merge, including the p1-foundation versions of `LOG.md`, `BUILD_PLAN.md` and `docs/09`. I did not edit those three.
2. `web/src/app/(app)/layout.tsx`: passes `viewer={{ personId, name, role }}` to AppShell (1 line).
3. `web/src/components/layout/AppShell.tsx`: an optional `viewer` prop. With it, the shell is wrapped in `<PopoverProvider>`; without it (unit tests) nothing changes.
4. `web/src/components/layout/TopBar.tsx`: an optional `remarks` prop that renders `<RemarksButton/>` before the theme toggle.
5. `web/src/components/layout/app-layout.test.tsx`: mocks the remarks layer, which reads the DB from the browser and has its own tests.
6. Thin pages, so the badges, KPI tiles, deep links and Go to have somewhere to live. Each calls `await requireMe()` first and reads as the person:
   - `web/src/app/(app)/brands/page.tsx` and `_components/BrandList.tsx`: the brands RLS returns, a filter, a badge per row and the page rail (pageKey `brands`);
   - `web/src/app/(app)/brands/[slug]/page.tsx`: the header is the record's anchor and carries its badge; NoAccess when RLS returns no brand;
   - `web/src/app/(app)/kpis/page.tsx`: the scorecard of `?person=` or the viewer's own (Performance), with the rail (pageKey `performance`);
   - `web/src/app/(app)/kpis/[code]/page.tsx`: one KPI. This is the link_path `/kpis/<code>` that KPI notifications open;
   - `web/src/app/(app)/kpis/_components/scorecard-data.ts` and `ScorecardTiles.tsx`: `can_see_kpi_scope`, the role's definitions and the latest measurement; "data incomplete" when there is none (G-10). The tile opens How it is measured, and the corner button opens the KPI's chat.

   The full brand and Performance pages come in later tasks, which may replace these.
7. `web/src/app/(app)/page.tsx` and `page.test.tsx`: the home placeholder (P1-T19's) gains a "Your KPIs" Overview of the viewer's tiles, so N19's "same chat on the Overview and on the scorecard" can be shown. The test mocks the loader.

No new dependency (G-18). No change to `components/ui`. No SQL and no migration.

## Decisions

1. **Data stays in the browser, under RLS.** Every chat read and write goes from the browser with the publishable key and the session (G-04, G-05). The only server code is the signing action, which acts as the person.
2. **Live updates.** Postgres Changes and Presence run only on `thread:<id>` (private), because that is the only topic `can_use_realtime_topic` opens. "Typing via private broadcast" is done with Presence on the private channel: it has the same policy (`thread_topics_select` and `thread_topics_insert` allow `broadcast` and `presence`), and Presence clears itself when someone leaves.
3. **Optimistic send** shows a pending bubble at 60% opacity, which is replaced by the real row after a re-read. On failure it shows "Not sent. Retry", and the text is kept.
4. **Default owner.** When To is left at the default, `p_assignee_id` is not sent and the DB picks the owner (page_owners or the record owner). A changed Reply by day is sent as 6:30 pm IST on that day; an unchanged one is left to the DB.
5. **The KPI Go to** leads to `/kpis?person=<id>`. A KPI remark's notification link_path is `/kpis/<code>`, which does not say whose scorecard it is: `/kpis/[code]` shows the viewer's tile, and the window opens on top from `?thread=`.
6. **Escape inside the @mention list** closes only the list, not the window.

7. **Page remarks follow docs/04, not nav.ts** (P1-T09 round 2). PageRemarksBar asks `public.can_see_page(page_key)` and shows nothing when the answer is false. The page's badge key is still registered, so the page keeps one `thread_badges_for` call; the database counts nothing for a page the person cannot see. Note: `web/src/lib/nav.ts` shows **Tasks** and **Updates** to HR, Talent and Finance (`roles: NOT_ADMIN`), but docs/04 §3 gives them no module for those pages. The rail will be hidden there once those pages exist. The nav itself is P1-T08's, so I left it unchanged.

## Database gaps (nothing worked around)

- **No private Realtime topic for a record or a person** (for example `record:<type>:<id>` or `person:<id>`), and none for `notifications`. Badges on records with no open chat, and the Remarks count, therefore refresh on the person's own actions, on tab focus and every 60 s, not live. `notifications` is in the publication, but no `realtime.messages` policy lets a private channel receive it. This is relevant to P1-T11 (bell): it needs a topic such as `person:<uuid>` opened for `auth.uid()`'s person.
- **`threads.record_facts` link_path for KPI remarks** is `/kpis/<code>`, without the scorecard owner. Adding `?person=<record_id>`, or using `/kpis?person=`, would let the link open the right scorecard. It does not block any N-case (the window opens from `?thread=`).

## e2e

Following the process change, I ran only my own spec locally: **`web/e2e/n-threads.spec.ts`**, and no other e2e file. The full suite runs in CI at merge. Each run was in its own lock period that started with `supabase db reset` from this worktree, and the lock was released straight after. Command: `CI=1 pnpm e2e e2e/n-threads.spec.ts --retries=0`.

Last run (period c):

```
✓   1 [chromium] › e2e\n-threads.spec.ts:441:3 › remarks (P1-T10) › N1: a row's badge opens the chat in the middle; path, scroll and typed input stay; Esc and the backdrop close it; focus returns (3.7s)
✓   2 [chromium] › e2e\n-threads.spec.ts:487:3 › remarks (P1-T10) › N14: every brand row has a badge with the right count, from one thread_badges_for call (2.2s)
✓   3 [chromium] › e2e\n-threads.spec.ts:525:3 › remarks (P1-T10) › N17: a half-written reply survives closing the chat (3.1s)
✓   4 [chromium] › e2e\n-threads.spec.ts:552:3 › remarks (P1-T10) › N18: two remarks from three people show as one chat in time order, with day separators, own messages on the right (1.5s)
✓   5 [chromium] › e2e\n-threads.spec.ts:581:3 › remarks (P1-T10) › N2: /brands/<slug>?thread=<id> outlines the record and opens its chat (697ms)
✓   6 [chromium] › e2e\n-threads.spec.ts:603:3 › remarks (P1-T10) › N3: from a deep link, someone who cannot see the record gets the no-access panel and never the text (1.9s)
✓   7 [chromium] › e2e\n-threads.spec.ts:647:3 › remarks (P1-T10) › N6: an overdue remark has a red badge; a reply moves it to answered and clears overdue (2.4s)
✓   8 [chromium] › e2e\n-threads.spec.ts:682:3 › remarks (P1-T10) › N13: mentioning someone who cannot see the record is blocked with the reason (2.7s)
✓   9 [chromium] › e2e\n-threads.spec.ts:714:3 › remarks (P1-T10) › N15: pinned chats stay open and live on another page; 3 fit, a 4th asks to close one (6.5s)
✓  10 [chromium] › e2e\n-threads.spec.ts:777:3 › remarks (P1-T10) › N19: a KPI tile's speech bubble opens that KPI's chat, the same on the scorecard and the Overview; the tile opens How it is measured (3.0s)
✓  11 [chromium] › e2e\n-threads.spec.ts:822:3 › remarks (P1-T10) › N21: a page remark with no chosen person goes to the page owner, named with their notification preview; they get one notification and see it first (4.1s)
✓  12 [chromium] › e2e\n-threads.spec.ts:893:3 › remarks (P1-T10) › N20: the Remarks list shows every conversation the person can see and no others, its filters work, and Go to KPI docks the chat and outlines the tile (2.6
✓  13 [chromium] › e2e\n-threads.spec.ts:978:3 › remarks (P1-T10) › N22: a role that cannot raise typed remarks replies and becomes a watcher, but cannot start one with an owner (1.9s)
✓  14 [chromium] › e2e\n-threads.spec.ts:1033:5 › remarks (P1-T10) › accessibility › the brands, brand and scorecard pages and the open window pass axe at desktop and 375 px, by day and by night (15.4s)
14 passed (2.8m)
```

The cleanup check after the run (as postgres): `linked people: 0`, `e2e10 identities: 0`, `test users of shell and n-threads: 0`, `sign_in audit rows: 0`. The spec unlinks and removes its own sign-ins.

Earlier runs, for honesty:
- **Run a:** 8 passed, 6 failed.
  - N3 assumed Gauri cannot see Demo Foods, but sales_ops sees every brand. N3 now uses Lokesh (talent), who cannot.
  - A worker restart after a failure ran `beforeAll` again and seeded duplicate remarks, so N6 and N22 found the same text two to five times. Seeding now reuses existing remarks.
  - N20 assumed Esha cannot see Demo Foods, which was wrong. It now checks that Bharat's own KPI chat is absent.
  - N15: the open dock covered the brand rows' badges. The test now folds each pinned chat.
  - axe found `label-content-name-mismatch` on "Remarks on this page". Fixed: the accessible name now begins with the visible text.
- **Run b:** 12 passed, 2 failed.
  - N3 looked for the page's no-access heading while the modal window hid the page from assistive tech. The test now closes the window first.
  - axe found `color-contrast` 4.04:1 on the own-bubble time (`text-white/85` on the dark-mode primary). Fixed: own-bubble text uses `text-primary-foreground` (4.98:1).
- **Run c:** 14 passed.

The probe of the seed (read-only, inside a rolled-back transaction) was used to choose the people:
- Bharat (business_head) sees all 6 brands.
- Chitra sees demo-internal-lab, and the brands page owner shown to her is Bharat.
- Esha, Gauri and Bharat see all brands.
- Lokesh, Dev and Farhan see none.
- Farhan has `thread_defaults.can_start = false` on the sales page.

**axe notes for a person to check** (incomplete results, not violations):
- `color-contrast` on the collapsed sidebar labels, where axe cannot find the background. This comes from P1-T08's shell.
- `aria-hidden-focus` on Base UI's focus guards while the window is open. This is how the trap-focus dialog works.

**Screenshots** are in `orchestration/reports/P1-T10/`: `n1-window.png`, `n3-no-access.png`, `n15-dock.png`, `n18-one-chat.png`, `n20-go-to-kpi.png`, `n21-new-remark.png`, `n21-remarks-list.png` and `kpis-375.png`.

## Process notes

- No scratch container was started, and none is left running.
- The lock was taken three times (runs a, b and c). Each period began with a reset, and the lock was released as soon as the run ended. While waiting I polled every 60 s.
- The report's `git status` (below) lists only what is not plain staged-from-merge: **94 other entries are staged from the p1-foundation merge** (status `A`, `M` or `D` with a clean worktree).

## Open points for the coordinator

1. **Please confirm the files outside the write paths** (see "Outside the write paths"), and the uncommitted p1-foundation merge in the worktree.
2. **Database gaps** (above): a private `person:<uuid>` or record Realtime topic, and the KPI link_path missing the person. Neither blocks P1-T10.
3. **nav.ts against docs/04:** nav.ts shows Tasks and Updates to HR, Talent and Finance. The remarks rail already follows docs/04, but nav.ts belongs to P1-T08.

## `git status --short` (excluding the 94 entries staged by the merge)

```
AM web/src/app/(app)/layout.tsx
AM web/src/app/(app)/page.test.tsx
AM web/src/app/(app)/page.tsx
AM web/src/components/layout/AppShell.tsx
AM web/src/components/layout/TopBar.tsx
AM web/src/components/layout/app-layout.test.tsx
?? orchestration/reports/P1-T10-build.md
?? orchestration/reports/P1-T10/
?? web/e2e/n-threads.spec.ts
?? web/src/app/(app)/brands/
?? web/src/app/(app)/kpis/
?? web/src/components/threads/
```


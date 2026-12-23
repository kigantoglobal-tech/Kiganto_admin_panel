# P1-T10 review: QA and security (combined)

This review covers worktree `admin_panel-p1-t10`, branch `p1-t10`, head `39a121b`. P1-T10 is a frontend task with no new SQL, so under the 2026-12-23 process change it gets one combined review.

The reviewer wrote one file, `web/e2e/q-threads-review.spec.ts`, plus this report. No production code was edited, nothing was committed and no scratch container was started.

Sources read:
- AGENT_RULES.md;
- `.claude/agents/qa-tester.md` and `.claude/agents/security-reviewer.md`;
- CLAUDE.md (G-05, G-14, G-15);
- docs/03 §1 and §2 and docs/09 §5 (RemarkWindow, ThreadBadge, KpiRemarkButton, RemarksList, deep links);
- the BUILD_PLAN row for P1-T10, in this worktree and in `p1-t09r2`, which adds the UI notes;
- `orchestration/reports/P1-T10-build.md`;
- the P1-T09 round 2 commit `8b85fe9` and its report sections addressed to P1-T10.

## What was run

| Gate | Result |
|---|---|
| `pnpm typecheck` | `typecheck=0` |
| `pnpm lint` | `lint=0` |
| `pnpm exec prettier --check .` | "All matched files use Prettier code style!" `fmt=0` (the reviewer's spec was formatted with prettier and passes eslint and tsc) |
| `pnpm test` (vitest) | `Test Files 41 passed (41)`, `Tests 569 passed (569)` |
| `pnpm build` | ran as the Playwright webServer (`CI=1`: `pnpm build && pnpm start`) in each lock period; the app served every test |
| `git grep -nE "service_role\|SERVICE_ROLE\|sk_live\|EAAG\|ya29\.\|AIza\|-----BEGIN" -- web/` (excluding the generated `database.ts`) | no hits (G-05) |
| Files changed against the merge base 18fa796 | `web/src/components/threads/**` and `web/e2e/n-threads.spec.ts` are in the write paths. The 13 files under `web/src/app/(app)/{brands,kpis}`, home, layout, AppShell and TopBar are outside them. The build report declares them, and the coordinator should confirm them. |

**e2e.** Each lock period started with `supabase db reset` from this worktree. The command was `CI=1 pnpm e2e <files> --retries=0 --workers=1`; with one worker, `n-threads` runs before the review spec.

| Period | Files | Result |
|---|---|---|
| a, 12:37Z to 12:44Z | `e2e/n-threads.spec.ts` and `e2e/q-threads-review.spec.ts` | n-threads **14/14**; review spec 8/12 passed (some first-draft test mistakes, fixed before period b) |
| b, 12:46Z to 12:51Z | the same two files | **23 passed, 3 failed** (Q1, Q3, Q8), 3.3 min; n-threads 14/14 again |
| c, 12:53Z to 12:55Z | review spec, `--grep "Q1 \|Q3 "` | Q1 passed; Q3 failed again |

The cleanup check after every period printed: `linked people: 0`, `e2e10/e2eq10 identities: 0`, `test users: 0`, `sign_in audit rows: 0`. No other e2e file and no pgTAP file were run.

### The review spec, case by case

| Case | Checks | Result |
|---|---|---|
| Q1 | At 1280 px the window is 540 px wide, centred horizontally and vertically (±1 px), at most 700 px tall, over a translucent backdrop. At 375 px it is a full-width sheet at 90% of the height, at the bottom. The page's scroll, path and typed filter text stay through open, backdrop close, reopen and Esc. A half-typed message survives a backdrop close. | **pass** (period c) |
| Q2 | Own message `data-own=true`, its bubble against the right edge and with no author line; another person's bubble on the left, with their name | pass |
| Q3 | Go to closes the window, docks the chat folded, navigates, and outlines the record on the destination page for about 2 s | **fail, D-1** |
| Q4 | `?thread=` with `&msg=` opens the chat and outlines the row, and closing it removes the link from the URL. Upper-case ids work. `javascript:alert(1)`, a repeated `thread`, `thread` together with `alert`, `%2F%2Fevil.example` and `../../etc` open nothing and stay on the app's host. An unknown UUID opens the no-access panel. `?alert=` opens nothing today, because the alert window is P1-T13's. | pass |
| Q5 | A person who cannot read Mock Motors or the Sales page (chosen at run time: Nikhil, portal admin) gets the no-access window with "Request access" → `/no-access` from links to a brand remark and to a page remark. They also get NoAccess on `/brands/mock-motors`, on `/kpis?person=<Harish>` and on `/kpis?person=not-a-uuid`. **No response** (JSON, text or RSC) contains either remark text, the XSS body or `"name":"Mock Motors"`. | pass |
| Q6 | Every brand row has exactly one brand badge, and the brand header has one. Every KPI tile has one `kpi\|<owner>\|\|kpi:<code>` badge, on `/kpis` and on the Overview (`/`); the tile count equals the role's `kpi_definitions` | pass |
| Q7 | Empty state: "No remarks here yet". Error states: "The conversation could not be loaded" when thread_messages fails, with no text shown; "Your remarks could not be loaded" when the threads list fails. When `thread_badges_for` fails, the page still renders with its badges. | pass |
| Q8 | Keyboard only. Tab reaches the badge and Enter opens the chat. Over 30 Tab and 15 Shift+Tab presses, focus never leaves `[data-remark-window]` (focus trap holds). The keyboard sends a reply; Esc closes; focus returns to the badge. | **fail, D-2**: focus does not start in the composer; everything else passed |
| Q9 | Message bodies and file names render as text. The database refuses a `javascript:` attachment link and a file path from another remark. | pass (see Security) |
| Q10 | Realtime join frames, read receipts in REST traffic, and sign-out teardown | pass (see Security) |
| Q11 | axe (WCAG 2.0 to 2.2, A and AA) on the no-access window, an empty chat and the dock, at 1280 and 375 px, light and dark | pass, 0 violations |
| Q12 | `/brands/%25E0%25A4`, `/brands/%25`, `/kpis/%25` and `/kpis/%25E0` all answer below 500 | pass |

Together with the builder's spec, which covers N1 to N22 and axe on the brands, brand and scorecard pages and on the open window, list and new-remark form, every criterion in the brief was exercised.

---

## QA

### Defects

**D-1 (Medium, G-15): Go to outlines the old page's row, not the record on the page it opens.**
- **Steps:**
  1. Sign in as Harish and go to `/brands`.
  2. Click the Mock Motors badge.
  3. In the window, click **Go to brand**.
- **Expected:** `/brands/mock-motors` opens, and its header (`header[data-remark-anchor="brand|…0004||"]`) is outlined for 2 seconds.
- **Actual:**
  - The URL changes and the chat docks folded, but the header never gets `data-outlined`. This failed in all 3 periods.
  - In period a, the strict-mode error showed the list row `<li data-outlined="true" data-brand-row="mock-motors">` still in the DOM after the URL had already changed. So the outline went to the element of the page being left.
- **Cause:** `PopoverProvider.goTo` (PopoverProvider.tsx, around line 395) calls `router.push(target)` and then `outlineOnPage(targets)` straight away. `outlineOnPage` takes the first `[data-remark-anchor]` it finds, and that is still the old page's row.
- **Why the builder's tests miss it:** N20 (Go to KPI from the list) passes because the KPI tile is not on the departing page, so the retry loop only finds it after navigation. Any Go to from a page that also shows the record (a list to its record page, or a dashboard to a detail page) is affected. The deep-link path (`?thread=`) is not affected.
- **Fix:** keep the pending targets and outline them after the navigation settles, for example in an effect keyed on `usePathname()` and the search params, or with a check that the found element belongs to the new route's tree.

**D-2 (Low, docs/03 §2 Accessibility, WCAG 2.4.3): focus does not start in the composer.**
- **Steps:** on `/brands`, Tab to the Mock Motors badge and press Enter.
- **Expected:** the "Message" textarea has focus.
- **Actual:**
  - Focus is on a header `BUTTON` (the console line `Q8 focus after opening with Enter: BUTTON`), and the textarea is inactive.
  - The call log shows the textarea is still `disabled` while the chat loads. So Composer's focus effect (Composer.tsx line 147, `textarea.focus()`) runs on a disabled element, and Base UI's default `initialFocus` (the first tabbable element) takes focus instead. RemarkWindow passes `initialFocus={undefined}` for chats.
  - The same thing happens on a mouse open (Q1 trail: `reopened … active=BUTTON`).
- **Fix:** pass a composer ref as `initialFocus`, or focus the textarea when it becomes enabled.

### Observations (not defects)

1. **Q1 in period b (test artefact).** The page scroll went from 60 to 0 when the badge was clicked again right after a backdrop close. Period c clicked through the DOM (`el.click()`) after the close animation settled, and the scroll stayed at 60 at every step. The jump was Playwright's scroll-into-view during the closing animation, not the app. G-15 "page never moves" holds.
2. **Focus right after a backdrop close** is on `BODY` until the close animation ends, then moves to the badge (Q1 trail). This is acceptable.
3. **`?alert=`** opens nothing yet. `DeepLinkOpener` handles only `thread` by design; the AlertPopover is P1-T13's. P1-T13 must wire `alert` into the same window (G-15).
4. **KPI pages** (`scorecard-data.ts`) ignore errors from the `kpi_definitions` and `kpi_measurements` reads. A failed read shows an empty scorecard, or every tile as "data incomplete", instead of an ErrorState. Low; the thin page will be replaced later.
5. **Opening bubble.** `buildTimeline` treats the first message of any author as the remark's opening bubble (type, status and "to" chips). See round 2 below.
6. **Not done from the round 2 UI notes** in the `p1-t09r2` BUILD_PLAN row:
   - the steer from `/updates` page remarks to each update's own remark (there is no `/updates` page yet);
   - aligning `nav.ts` with docs/04 §3 (P1-T08's file, outside the write paths; the builder left it unchanged);
   - an optional reason when reopening.

   The coordinator needs to assign these (see Decisions).

### P1-T09 round 2 against the UI's assumptions

The branch's database is round 1. Each round 2 change was checked against the code.

| Round 2 change | UI dependency | Effect |
|---|---|---|
| The opening message comes only from the raiser (L-1) | The UI starts remarks only through `start_thread`, which writes the raiser's message first. `buildTimeline` marks the first `kind='message'` of any author as the opening. | Does not break. Only a remark inserted without its opening message (possible through `threads_insert`, not from this UI) and then answered by a reader would show that reply with the opening chips, although round 2 treats it as a reply. Low: compare `author_id` with the raiser participant. |
| reopened → resolved (L-2) | `actionsFor().resolve = rights.can_resolve`, and round 2's `thread_rights` adds `reopened` to `can_resolve`. | Works when round 2 lands: the Resolve button appears on reopened remarks. |
| Who may reopen | `actionsFor().reopen` narrows `can_reopen` to the raiser, the owner, people mentioned and people who posted, so a watch-only person sees no Reopen. Round 2 kept the DB at "anyone in the thread" (docs/03 §1; round 2 report R2.10 item 2). | Not a break, because the UI is narrower than the DB, but the UI and DB rules differ. **Decision needed.** |
| No edits after resolve (I-5) | The UI has no edit or remove control. | No effect. |
| Notification column grants (I-3) | The UI only selects `notifications.thread_id` where `read_at is null`, and marks read through `mark_threads_read`. | No effect. |
| Page reach follows docs/04 | `PageRemarksBar` asks `can_see_page(page_key)` at run time; `PAGES` in model.ts holds labels and hrefs only. | It picks up the narrower tasks and updates lists automatically. |
| audit_log policy (H-1, 07c) | The UI does not read audit_log. | No effect. |
| `database.ts` (+ `can_see_thread_audit_row`) | not used | When p1-t09r2 merges, the generated types must be regenerated once; no UI code changes. |

### QA verdict

FAIL

---

## Security

No High or Medium findings.

### Low

**L-1: drafts and the dock outlive a session that ends without the sign-out form.**
- **What:**
  - Drafts are kept in `localStorage` under `kiganto.remarks.draft.<conversation key>`, keyed by conversation and not by person.
  - The dock, which holds record labels, is kept in `sessionStorage`.
  - Both are cleared only by the capture-phase `submit` listener for `SIGNOUT_PATH` inside the signed-in shell (verified in Q10: no draft keys remain after the account-menu sign-out).
  - Nothing clears them when the session ends in another way: token expiry or revocation, or the sign-out button on `/no-access`, which sits outside the shell where `PopoverProvider` is not mounted.
- **Impact:** on a shared browser, the next person who opens the same record sees the previous person's half-typed text. The dock restores only labels the previous person could read, and only in the same tab.
- **Fix:**
  - prefix draft and dock keys with the person id and drop other people's keys on mount;
  - also clear on `onAuthStateChange('SIGNED_OUT')`.

**L-2: the MIME type is sniffed only in the browser.**
- **What:**
  - `mime.ts` sniffs the first bytes before upload, which is good.
  - The server side checks only the declared `Content-Type` against the bucket allowlist (07_threads §K), and the attachments row takes `mime` from the stored metadata. A direct Storage API call can store HTML or SVG declared as `image/png`.
- **Mitigation:**
  - the bucket is private;
  - links are signed per click, for 60 s, with `download: true` (Content-Disposition attachment);
  - Storage is served from a different origin than the app.
- **Fix:** route a server-side check (for example an edge function or a storage hook that sniffs the bytes and refuses mismatches) to the P1-T09 follow-up or P5.

**L-3: presence can name another participant as typing.**
- **What:**
  - `typingIds` trusts the presence meta `person_id`, filtered to UUIDs and to people the chat already read from the DB, and shows their DB name.
  - Anyone already on the private channel, which means a reader of the remark, can `track({person_id: <another reader>, typing: true})`.
- **Impact:** cosmetic only, with no content and no access gained.
- **Fix (optional):** use the presence key, which the joining client also chooses, and prefer server-side presence tied to the JWT when available.

### Info: verified, nothing to fix

- **Server and RLS are the source of truth.** Every chat read goes from the browser with the publishable key under RLS. The one Server Function, `signAttachment`, calls `requireMe()` and signs as the person.
  - Q5: someone refused gets no remark text, label or brand name in any response, from a link or on the brand and KPI pages.
  - The thin pages (`/brands`, `/brands/[slug]`, `/kpis`, `/kpis/[code]`, and home) each call `await requireMe()` first and read with the server client, which acts as the user.
  - `loadScorecard` checks `can_see_kpi_scope` and validates the UUID.
  - The brand page returns NoAccess when RLS returns no brand.
  - Malformed slugs and codes never cause a 500 (Q12).
- **XSS.**
  - Bodies are React text nodes (`whitespace-pre-wrap`). There is no markdown, no HTML, no `dangerouslySetInnerHTML` (grep), and links are not turned into anchors.
  - Q9: `<img onerror>`, `<script>`, `[x](javascript:…)` and a bare `javascript:` URL render as text, with no `img` or `script` element and `window.__qaXss` undefined.
  - Attachment links are https only, both in `attachmentsOf()` and in the DB guard: a `javascript:` URL and another remark's file path are both refused (Q9). Links open with `target=_blank rel="noopener noreferrer nofollow"`.
  - File names render as text.
- **Deep links and open redirects.**
  - `parseDeepLink` accepts only canonical UUIDs and ignores repeated or combined parameters.
  - The opener never navigates; it only fetches the remark under RLS.
  - Go to hrefs are built from fixed internal paths (the brand slug is URI-encoded; the KPI owner id is a DB UUID; page keys map through the fixed `PAGES` table).
  - "Request access" is the constant `/no-access`.
  - Q4 confirmed that nothing leaves the app's host.
  - `?msg=` is used only through `CSS.escape` inside the chat's own scroller.
- **Signed downloads.**
  - `pathSchema` takes the exact bucket name pattern, and `createSignedUrl(path, 60, {download: true})` runs as the person.
  - Refusals come back as `denied` with no detail.
  - The URL is opened once and never stored or logged.
  - Storage's select policy (`can_read_thread_file`) was reviewed, and unit tests cover the action.
- **Realtime** (Q10, from the WebSocket frames):
  - every `phx_join` topic matches `realtime:thread:<uuid>`;
  - `config.private` is `true`;
  - `access_token` is a JWT with `role: authenticated` and is not the publishable key, already on the first join;
  - on sign-out the socket closes or leaves (verified).
  - Postgres Changes payloads only trigger a REST re-read.

  Still routed elsewhere: the hosted `private_only` setting (P1-T23) and `jwt_expiry` (P5-T03).
- **Read receipts.**
  - Every `thread_participants` request selects `thread_id, person_id, role` (or `thread_id, role` for one's own rows), never `last_read_at`, `muted` or `*`.
  - No response contained those keys (Q10).
  - The DB still lets readers select them; that is P1-T09's routed note, and the P1-T10 criterion (not shown in the UI) is met.
- **G-05.** There is no `service_role` key in `web/`; the browser client is `createBrowserClient` with the publishable key.

### Security verdict

PASS

---

## Decisions needed

1. **Reopen rule.** The UI shows Reopen only to the raiser, the owner, people mentioned and people who posted. The DB (round 1 and round 2) and docs/03 allow anyone in the thread. Choose one rule and make the other side match.
2. **Round 2 UI notes:**
   - Who aligns `web/src/lib/nav.ts` with docs/04 §3? It is outside P1-T10's write paths.
   - Should the `/updates` steering note and the optional reopen reason move to the task that builds `/updates`?
3. **Confirm the 13 files outside the write paths** (the thin brands and KPI pages, home, layout, AppShell, TopBar and their tests).

Fix D-1 (and preferably D-2) for re-review. The review spec `web/e2e/q-threads-review.spec.ts` keeps Q3 and Q8 as regression tests.

FAIL

---

## Round 2

Scope: branch `p1-t10` at `62bfb65`. That is the merge `eaa6d8e` of p1-foundation `0a5843c`, which brings in P1-T09 round 2, P1-T04p and P1-T18, plus the round 2 commit `62bfb65`. I reviewed `git diff 18fa796..62bfb65 -- web` with `62bfb65` as the main change: 17 files, in threads, `nav.ts` and their tests. The other web changes in the merge (P1-T18 imports) are outside this review.

### What was run

- **Before the lock** (no database needed), at 62bfb65 plus my spec edits:
  - `pnpm typecheck`: `typecheck=0`
  - `pnpm lint`: `lint=0`
  - `prettier --check .`: `fmt=0`
  - `pnpm test`: 49 files, 755 tests passed
- **Lock period r2, 13:38Z to 13:48Z,** in this order:
  1. `supabase db reset` from this worktree: "Finished supabase db reset on branch p1-t10."
  2. `pnpm test`: `vitest exit=0`, **49 files, 755 tests passed**.
  3. `CI=1 pnpm e2e e2e/n-threads.spec.ts e2e/q-threads-review.spec.ts --retries=0 --workers=1`: **27 passed, 1 failed** (4.6 min).
     - n-threads: **14/14**.
     - q-threads-review: 13/14. The one failure was Q14, from my own seeding: I made Bharat the owner, and the start was refused with "Bharat T. can't see this record (docs/03 §1)". I fixed the test (Asha owns her own question).
- **Lock period q14, 13:54Z to 13:59Z:** reset, then Q14 only: **1 passed**.
- **Cleanup check after both periods:** 0 linked people, 0 test identities, 0 test users, 0 sign_in audit rows.
- **No scratch container** was used.
- **CI on PR #9:** run 51343724414, head `62bfb65`, **success**. All four jobs passed: spec check and key guard; database tests and e2e; web; edge functions.

### New cases in `web/e2e/q-threads-review.spec.ts` (uncommitted edit; the coordinator commits it)

**Q13 (L-1): one browser, two people.**
1. Asha signs in by cookies and types a draft on Mock Motors.
2. A pre-round-2 draft key with no person in it is planted.
3. The cookies are cleared, so the session ends without the sign-out form.
4. Harish's cookies are added and `/brands` is opened.

Expected: no draft key except Harish's is left, neither draft's text is anywhere in `localStorage`, Harish's composer on Mock Motors is empty, and no other person's dock key is in `sessionStorage`. **pass**

**Q14 (Reopen).**
1. Asha raises a question on Mock Motors, owned by herself.
2. She resolves it.
3. Harish only watches it.

`thread_rights` for Harish returns `is_raiser=false`, `is_assignee=false`, `can_reopen=true`, and `?thread=` shows him **Reopen**. **pass**

Q3 (Go to) and Q8 (focus), which failed in round 1, are unchanged and now pass.

### Round 1 items

| Item | Fix in 62bfb65 | Verified | Result |
|---|---|---|---|
| D-1 Go to outlines the old page | `goTo` keeps `pendingOutline` and polls every 50 ms. It outlines only when `window.location` matches the target (without thread, msg or alert) and the shell's rendered pathname (`usePathname`, committed in an effect) is the target's path. It gives up after `GO_TO_WAIT_MS = 5_000`. On the same page it outlines at once. | Q3: `/brands` → Go to brand → `header[data-remark-anchor]` on `/brands/mock-motors` gets `data-outlined`, the outline clears within 4 s, and the chat is docked folded. N20 (Go to KPI) still passes. The unit tests cover "never the row on the page being left" and "gives up quietly". | **closed** |
| D-2 focus not in the composer | RemarkWindow's `initialFocus` callback returns the composer textarea when it is enabled, else the popup. Composer focuses the textarea once per mode, as soon as it is enabled (`preventScroll`). | Q8: after Tab to the badge and Enter, the "Message" textarea has focus. The focus trap held for 45 Tab and Shift+Tab presses, and Esc returned focus to the badge. Q1 and N1 (page never moves) still pass. | **closed** |
| L-1 drafts and dock outlive the session | Drafts are keyed `kiganto.remarks.draft.<person>:<conversation>`, and the dock `kiganto.remarks.dock.<person>`. On mount and on any person change, the shell keeps only the viewer's drafts (unkeyed legacy drafts go too) and drops other docks. `onAuthStateChange('SIGNED_OUT')` clears all drafts and docks and tears down Realtime; the sign-out form does the same. | Q13 (above). Q10: no draft keys after the account-menu sign-out. The `SIGNED_OUT` path itself is covered by `PopoverProvider.test.tsx` ("clears drafts, the dock and Realtime when the session ends without the sign-out form"), not by e2e. | **closed** |
| Reopen narrowing (decision 1) | `actionsFor(thread, rights)`: `reopen = status === 'resolved' && can_reopen`. The extra participant and poster narrowing is gone, matching docs/03 §1 and the database. | Q14; `model.test.ts`. | **done** |
| nav.ts against docs/04 §3 (decision 2) | Tasks: `WORK_ROLES` (Founder, BH, DMH, Ops, Sales head, Sales, Sales ops, AM, TL, Emp), with no HR, Talent, Finance or Admin. Updates: every role except Portal Admin and HR (HR sees only "submitted or missing"). | Checked by hand against the docs/04 §3 rows "Tasks and projects" and "Daily updates", and against `threads.pages()` after round 2 (tasks and updates: the same role sets). `nav.test.ts` adds "follows the docs/04 §3 module matrix" and "keeps Tasks and Updates to the roles docs/04 §3 gives them". | **done** |
| The opening bubble comes only from the raiser | `buildTimeline(…, raiserOf)` takes the first `kind='message'` by the remark's raiser participant. A remark with no raiser (a job's) uses its first message, matching round 2's `v_first` in the database. Conversation passes the raiser map from the participants it already reads. | `model.test.ts` "takes the opening only from the raiser's message when the raiser is known"; N18 and Q2 still pass. | **done** |

### Security, round 2

- **No new finding.** The round 2 code adds:
  - an auth listener on the existing browser client (publishable key);
  - per-person storage keys, which hold person ids only and no names or text beyond the existing draft;
  - a same-origin URL comparison (`new URL(href, window.location.origin)`) for Go to.

  There is no new sink, request or dependency. The G-05 grep of `web/` is still clean.
- **Round 1 findings:**
  - L-1 is **closed** (above).
  - L-2 is open and routed as before: browser-only file-type sniffing, mitigated by a private bucket and 60 s signed links with `download: true`.
  - L-3 is open: presence can name another reader as typing, with no content. Cosmetic.
  - The Info items still hold. Q4, Q5, Q9 and Q10 passed again: deep links, no text for a refused person, XSS, Realtime joins private with the user's token, and read receipts never selected.
- **P1-T09 round 2 is now in the branch,** and the UI works on it. n-threads and the review spec pass on the round 2 database: the raiser resolves a reopened remark through `can_resolve`, page reach follows `can_see_page`, and the UI reads notifications only.

### Open, not blocking

- The `/updates` steer (talk about one person's update goes on that update's own remark) and the optional reason when reopening belong to the task that builds `/updates`.
- `?alert=` belongs to P1-T13.

QA verdict, round 2: PASS
Security verdict, round 2: PASS

PASS

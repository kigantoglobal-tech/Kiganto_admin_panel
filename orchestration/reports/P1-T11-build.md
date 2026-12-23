# P1-T11 build report, round 1

Notifications UI: the bell, toasts, the Inbox as a messenger, Settings, web push (service worker, manifest, prompt and `/api/push/subscribe`), and the per-person Realtime channel that was appended to this task by P1-T10.

The worktree is `admin_panel-p1-t11` on branch `p1-t11`, from p1-foundation b5f9c92. Local `p1-t12` (76b9a47) was merged with `git merge --no-commit`; it merged cleanly and is still staged. Nothing is committed.

## Changed files

### In the write paths

**Database (the one migration this task may add)**
- `supabase/migrations/20261223170200_11b_realtime_person.sql` (new).
  - `public.can_join_person_topic(text)`.
  - The `person_topic_select` policy on `realtime.messages`.
  - `private.person_hint(uuid[], text)`.
  - Four statement-level hint triggers.
- `supabase/tests/notifications/01_person_channel.test.sql` (new, 28 tests).

**Web**
- `web/src/components/notifications/` (new):
  - `kinds.ts`, `model.ts`, `inbox-model.ts`, `data.ts`, `realtime.ts` and `push.ts`;
  - `NotificationsProvider.tsx`, `NotificationBell.tsx`, `Toaster.tsx`, `UpdateWindow.tsx` and `PushPrompt.tsx`;
  - `InboxLayout.tsx`, `ConversationList.tsx`, `ConversationDetails.tsx` and `UpdatesList.tsx`;
  - `SettingsForm.tsx` and `index.ts`;
  - tests: `kinds.test.ts`, `model.test.ts` and `inbox-model.test.ts`.
- `web/src/app/(app)/inbox/page.tsx` and `web/src/app/(app)/settings/page.tsx` (new). Both call `await requireMe(`.
- `web/src/app/api/push/subscribe/route.ts` and `route.test.ts` (new).
- `web/public/sw.js` and `web/public/manifest.webmanifest` (new).

**Tests and report**
- `web/e2e/n-inbox.spec.ts` (new).
- This report, plus screenshots in `orchestration/reports/P1-T11/`.

**Regenerated, not hand-edited**
- `web/src/types/database.ts`: `supabase gen types typescript --local` after a reset. It differs only by `can_join_person_topic`.

### Outside the write paths (small, needed)

| File | Change | Why |
|---|---|---|
| `web/src/components/layout/AppShell.tsx` | Wraps the frame in `<NotificationsProvider>` inside `PopoverProvider`. On `/inbox`, `<main>` has no padding or max-width. | The provider must sit in the shell. docs/03 §4 says the Inbox "uses the whole content area". |
| `web/src/components/layout/TopBar.tsx` | `<NotificationBell />` after the Remarks button. | The bell lives in the top bar. |
| `web/src/components/layout/app-layout.test.tsx` | Two `vi.mock`s for the provider and the bell, like the existing PopoverProvider and RemarksButton mocks. | The layout test renders the shell without a database. |
| `web/src/app/layout.tsx` | `manifest: "/manifest.webmanifest"` in metadata. | It links the PWA manifest. |
| `web/.env.example` | `NEXT_PUBLIC_VAPID_PUBLIC_KEY=`, a name only, with a comment. | The VAPID public key comes from a public env var (G-05). |

## What was done (short)

**Per-person Realtime channel (the criterion added from P1-T10)**
- One migration, `20261223170200_11b_realtime_person.sql`.
- The private topic is `person:<uuid>`.
- RLS on `realtime.messages`: only the select policy `person_topic_select` exists. It allows `extension = 'broadcast'`, and only when `can_join_person_topic(realtime.topic())` holds, meaning the topic matches `^person:<uuid>$` and the uuid is the caller's `current_person_id()`. There is no insert policy, so clients cannot broadcast (42501 is tested), and there is no delete policy (G-02).
- Statement-level triggers send hints from the database:
  - on `notifications` insert, and on update when a read-state column changes;
  - on `thread_messages`, to the thread's participants;
  - on `threads`.
- A hint is `{what: "notifications" | "remarks"}` and carries no content.
- The client (`realtime.ts`) calls `ensureRealtimeAuth()` (setAuth) before `subscribe()` and reads only `what`. It then refetches through RLS.
- `person_hint` does nothing if `realtime.send` is absent, as in kdb.

**Bell (`NotificationBell`)**
- It shows the unseen count, with the accessible name "Notifications, N new".
- Lines are grouped: "X and N others" by `group_key`, within 10 minutes.
- It has reason chips, per-line done (✓), "Mark all seen" and "Open the Inbox".
- A remark line opens the chat inside the popover, with a "Back to remarks" arrow; the page does not move.
- An update line opens the update view, with Go to and Mark done.
- It has a no-access view.
- It reads only through RLS and writes only read_at, seen_at, done_at and snoozed_until.

**Toasts**
- They appear for rows newer than 2 minutes and outside quiet hours (person_settings).
- Each has Open, Done and Dismiss.
- They use role=status and last 6 s.

**`/inbox` (a messenger, G-15)**
- The Chats tab:
  - `ConversationList`: search, which also matches message bodies through `ilike` under RLS, and filters for All, Unread, Waiting for you, Raised by me, Overdue and KPIs, with counts;
  - the same `Conversation`/RemarkWindow chat as a pane;
  - `ConversationDetails`: the record, Go to, its remarks and its people. It can be toggled at 1200 px or wider and the choice is remembered.
- The Updates tab: grouped updates, Snooze (1 hour, tomorrow 9:00 am, next Monday 9:00 am, or a custom IST time) and Mark done.
- Keys: `/` goes to search; J and K move; Enter opens; E marks done; H snoozes; U marks unread. Keys do nothing inside inputs, textareas, selects or contenteditable.
- Opening a conversation marks it read and highlights the row (`aria-current`).
- On a phone, the list and the chat take turns.
- Empty, loading, error and no-access states are present.

**`/settings`**
- A per-kind channel grid that writes `notification_preferences` (PK person_id and kind).
- Quiet hours and the digest time, written to `person_settings`.
- A device list from `push_subscriptions`, where expired devices are shown as "Expired". This device has Turn on and Turn off. There is no "Forget" control for other devices (corrected in round 2; QA D6).

**Web push**
- `public/sw.js` handles only push and notificationclick, and opens only same-origin paths.
- `public/manifest.webmanifest`.
- `PushPrompt` is offered after the first `remark_assigned`.
- `POST /api/push/subscribe`:
  - checks the same origin, then the session (401 or 503), then a body of at most 4 KiB validated with zod;
  - subscribe updates the person's own row by endpoint or inserts one; an endpoint stored for someone else returns 409;
  - unsubscribe sets `expired_at`. Nothing is deleted.
- The VAPID public key comes from `NEXT_PUBLIC_VAPID_PUBLIC_KEY`. There are no secrets in web/.

No new dependencies (G-18).

## Commands run and real output

Where each result came from:
- **kdb**: my private Postgres (`kdb.sh`, container `kdb-t11`). `kdb.sh down t11` printed "removed kdb-t11".
- **stack**: the shared Supabase stack under `dblock.sh`, with `supabase db reset` at the start of every period.
- **local**: the web toolchain in the worktree.

### pgTAP

**kdb, final tree, fresh `up`, then `kdb.sh all t11 <worktree>`.** Summary line:
```
kdb summary: files=55 tests=4883 failed_files=1
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
ok notifications/01_person_channel.test.sql plan=28 ok=28 not_ok=0 errors=0
```
- The only failure is the known stand-in gap, auth/session_check #10.
- On a fresh kdb, `realtime.send` is absent, so section C of my file (the hints) is skipped there.
- Earlier, I ran section C on kdb against a temporary stand-in `realtime.send`, installed in kdb only and not in the repo. It passed 28/28.
- Mutation check (kdb): with the topic check removed from the policy, tests 5 and 23 failed. The policy was then restored.

**stack, periods a, b, c and d: the same 4 files each time.**
```
notifications/01_person_channel.test.sql .. ok
rls/01_grants.test.sql .................... ok
rls/02_policy_shape.test.sql .............. ok
threads/06_attachments_realtime.test.sql .. ok
Files=4, Tests=94
Result: PASS
```
- Every period's reset exited 0.
- The full `supabase test db` runs in CI.

### Types and spec
- **stack:** `supabase gen types typescript --local`. Period a reported "types: differ, replaced" (+`can_join_person_topic`). Periods b, c and d reported "types: same".
- `python spec/spec.py` gave no diff. I made no spec change.

### Web (local, final tree)
```
pnpm typecheck                 -> ✓ Types generated successfully / exit 0
pnpm lint                      -> eslint, exit 0, no warnings
pnpm exec prettier --check .   -> All matched files use Prettier code style!
pnpm test                      -> Test Files 53 passed (53) / Tests 799 passed (799) / exit 0 (final tree; an earlier run under machine load hit vitest worker-start timeouts, 49/50 files, and was rerun)
pnpm build                     -> exit 0 earlier (routes /inbox, /settings, /api/push/subscribe); the e2e periods run with CI=1, which does `pnpm build && pnpm start`, so every passing period also rebuilt
```

### e2e (stack, under the lock)
- Command: `CI=1 playwright test e2e/n-inbox.spec.ts e2e/n-threads.spec.ts --retries=0 --workers=1`. Only these two files ran; the full e2e runs in CI.
- Screenshots are in `orchestration/reports/P1-T11/`.

Honest history:

| Period | Result | What failed and the fix |
|---|---|---|
| a | 15 passed, 5 failed (n-threads 14/14) | N16 strict mode (2 tiles): selector narrowed. N5 stuck on "Loading": InboxLayout's load scheduler fixed (a burst of hints starved the load). N23 axe `label-content-name-mismatch`: rows now take their name from their content plus sr-only text. Keys: H stale closure, so the handler now reads current functions. Settings: axe contrast on a hovered button, so the mouse is moved away before axe. |
| b | 16 passed, 4 failed | Test regexes did not allow for the spaces Chrome puts between flex spans. N23 phone: the list correctly stays hidden while C1 is open, so the test now clicks back first. |
| c | 19 passed, 1 failed | Keys: Enter re-sorted the list (the unread row moved), so the test now follows the row by id. |
| d | 19 passed, 1 failed (13.8 min against 4.1 min, under heavy machine load). Keys, N5, N16, N23, Settings and all 14 n-threads passed. | N4: the bell updated within the window, but the 6 s toast had come and gone while the blocking psql calls ran. The test now records toasts with a MutationObserver and asserts the toast appeared. It clicks Open only if the toast is still visible, otherwise it adds a note (N16 covers opening from the bell). |
| e | not run | The coordinator's new rule says no local e2e. The N4 fix in the spec (after d) has been typechecked, linted and prettier-checked, but **not run in a browser**. CI will run both spec files. |

Cleanup check after each period: linked people 0, e2e10/e2e11 identities 0, test users 0, auth users 0, sign_in audit rows 0.

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| N4 (an assigned remark makes exactly one notification, for the assignee only; the bell and a toast update live) | e2e N4: the count of `remark_assigned` rows is assignee 1 and others 0, and the bell's accessible name changes within 2 s of the commit ("[N4] bell updated after 7 ms" in c; "15 ms" in d). The toast is checked as described in period d above. |
| N5 (five replies in 10 minutes are one grouped line) | e2e N5: the database holds 5 notifications in 1 group (`"1/5"`); the bell has one grouped line showing "(5)"; the Inbox row's name has ", 5 unread" and its unread count is 5. |
| N16 (a bell line opens the chat on the current page, with a back arrow; Go to outlines the item) | e2e N16: the URL is unchanged, "Back to remarks" works, and Go to leads to `[data-kpi-tile][data-outlined="true"]`. |
| N23 (the Inbox is a messenger: list beside chat; opening marks read; phone layout) | e2e N23: axe passes at desktop and at 390 px; read_at is set; `aria-current`; the phone layout takes turns. |
| Inbox keyboard flow | e2e "Inbox keys": `/`, J, K, Enter, E, H and U; keys do nothing in the search box. |
| Push subscription stored | `route.test.ts` (unit): insert, renew, 409 and unsubscribe setting expired_at. e2e "Settings": a subscription row is stored and shown, and an expired device is shown as "Expired". |
| Private per-person channel: setAuth before subscribe, RLS, hints with no content | pgTAP `01_person_channel` (28): the join matrix (own topic yes; other person, anon, malformed and upper-case topics no), insert refused, the shape of the hint payload (`what` only). `realtime.ts` calls `ensureRealtimeAuth()` before `subscribe()`. Live behaviour: N4's bell update. |
| Reads only through RLS; the person updates only the 4 read-state columns | `data.ts` uses the signed-in client only. The column grant is checked in rls/01_grants. pgTAP and e2e pass. |
| Sentence case, lucide, accessible names, empty/error/no-access states | `kinds.test.ts` checks sentence case on every label. axe runs in N23 and Settings, and n-threads' accessibility test passes. |

## TODO(Q-xx) defaults used
- **TODO(Q-40):** quiet hours default to 21:00-08:00 IST (`model.ts` `DEFAULT_QUIET` and `SettingsForm.tsx`). When start equals end, there are no quiet hours.

## Anything outside the write paths that is needed
- See the table under "Changed files": AppShell, TopBar, app-layout.test, the root layout manifest link and `.env.example`.
- `web/src/types/database.ts` was regenerated.
- **Not done (outside my paths):** an unread dot on the sidebar's Inbox entry.

## Decisions for the architect
1. Turn off (unsubscribe) sets `expired_at` and never deletes (G-02). Devices stay listed as expired. (Round 1 said "Unsubscribe and Forget"; there is no Forget control. Corrected in round 2, QA D6.)
2. A subscribe for an endpoint already stored for another person returns 409. It is not taken over.
3. Remark hints go to the thread's participants only. Others see changes on their next refetch: every 60 s, or on focus.
4. The bell closes when the dock or the path changes. That is how Go to is detected.
5. Clicking a remark in Details remounts the chat pane on that thread.
6. The manifest icon is `/favicon.ico`, because no PNG app icons exist yet.
7. e2e uses its own fixture people (`e2e11.*@kigantoglobal.test`) and removes them afterwards.

## git status --short
```
M  .github/workflows/ci.yml
M  docs/03-remarks-alerts-notifications.md
M  docs/05-data-model.generated.md
M  docs/06-role-data-sheets-and-kpis.generated.md
A  orchestration/reports/P1-T12-build.md
A  orchestration/reports/P1-T12-qa.md
A  orchestration/reports/P1-T12-security.md
A  spec/notification_kinds.sql
M  spec/schema.json
M  spec/schema.sql
M  spec/spec.py
M  supabase/config.jsonc
A  supabase/functions/_shared/auth.ts
A  supabase/functions/_shared/base64url.ts
A  supabase/functions/_shared/config.ts
A  supabase/functions/_shared/deno.json
A  supabase/functions/_shared/email.test.ts
A  supabase/functions/_shared/email.ts
A  supabase/functions/_shared/gmail.test.ts
A  supabase/functions/_shared/gmail.ts
A  supabase/functions/_shared/http.ts
A  supabase/functions/_shared/kinds.test.ts
A  supabase/functions/_shared/render.test.ts
A  supabase/functions/_shared/render.ts
A  supabase/functions/_shared/retry.ts
A  supabase/functions/_shared/webpush.test.ts
A  supabase/functions/_shared/webpush.ts
A  supabase/functions/_shared/whatsapp.ts
A  supabase/functions/digest/deno.json
A  supabase/functions/digest/handler.test.ts
A  supabase/functions/digest/handler.ts
A  supabase/functions/digest/index.ts
A  supabase/functions/dispatch/deno.json
A  supabase/functions/dispatch/handler.test.ts
A  supabase/functions/dispatch/handler.ts
A  supabase/functions/dispatch/index.ts
A  supabase/migrations/20261223130000_14_cron.sql
A  supabase/migrations/20261223161000_14b_send_caps.sql
A  supabase/tests/delivery/01_cron.test.sql
A  supabase/tests/delivery/02_dispatch.test.sql
A  supabase/tests/delivery/03_digest.test.sql
A  supabase/tests/delivery/04_caps_and_providers.test.sql
A  supabase/tests/delivery/qa_p1t12_probes.test.sql
M  supabase/tests/schema/00_spec_columns.test.sql
A  supabase/tests/schema/01_notification_kinds.test.sql
 M web/.env.example
 M web/src/app/layout.tsx
 M web/src/components/layout/AppShell.tsx
 M web/src/components/layout/TopBar.tsx
 M web/src/components/layout/app-layout.test.tsx
M  web/src/lib/enums.ts
MM web/src/types/database.ts
?? orchestration/reports/P1-T11-build.md
?? orchestration/reports/P1-T11/
?? supabase/migrations/20261223170200_11b_realtime_person.sql
?? supabase/tests/notifications/
?? web/e2e/n-inbox.spec.ts
?? web/public/
?? web/src/app/(app)/inbox/
?? web/src/app/(app)/settings/
?? web/src/app/api/
?? web/src/components/notifications/
```

## Coordinator note

The migration was renamed from 20261223170000 to **20261223170200** before commit: P1-T14 (06_triggers_work) and P1-T04q (02d_rls_perf) also used 20261223170000. No content changed.

## Round 2

Fix round for QA round 1 (FAIL: D1 to D6) and security round 1 (PASS with M1, M2 and L2). The worktree is `admin_panel-p1-t11`, branch p1-t11, from head 7fb577b (p1-foundation merged in: P1-T04b, P1-T12, P1-T13, alerts cron). Nothing is committed.

### What changed

**Security M1: push never outlives the session** (`push.ts`, new `PushSessionGuard.tsx`, `NotificationsProvider.tsx`, root `layout.tsx`)
- The browser remembers whose subscription it holds (`localStorage` `kiganto.push.owner` = person id and endpoint), written only after the server stored the row.
- `reconcilePush(me)` runs on every load of the signed-in shell, and `reconcilePush(null)` on every visit to `/login` (full load or client navigation):
  - same person: kept;
  - no owner kept (a subscription from before this round): adopted only when the server lists that endpoint as the person's own active row, else dropped; if the server cannot be asked, nothing is decided that time;
  - another person, or nobody signed in: `unsubscribe()` in the browser and the owner is forgotten.
- `turnOnPush(personId)` never reuses a subscription this browser holds for someone else. A 409 means: unsubscribe, subscribe again (a new endpoint), store that; a second 409 gives up as "taken".
- Sign-out, on every path: `PushSessionGuard` sits in the root layout, so it covers the shell's menus and `/no-access` (outside the shell). When this browser holds a subscription, it holds the Sign out form, posts `unsubscribe` (keepalive) while the session still exists, stops the browser subscription, then sends the form with `form.submit()`. It never waits more than 2 s. With no subscription, the form goes at once, untouched. The old capture listener in the provider is removed.
- What this cannot do: when person B (or nobody) is signed in, B's session cannot mark A's row expired, because `push_subscriptions` is owner-only under RLS (and it must not be able to). Stopping the browser subscription makes the push service answer 404 or 410 to dispatch on A's next push, and dispatch then marks the row expired. A security-definer "expire by endpoint" RPC would close that gap at once; I did not add one (decision 9 below).

**Security M2: the endpoint host is checked by the database** (G-03, spec first)
- `spec/spec.py`: new `PUSH_HOSTS` (the 5 hosts of dispatch's `webpush.ts`, same order) and `PUSH_ENDPOINT_MAX = 1000`; the `push_subscriptions.endpoint` description says it is checked. `python spec/spec.py` now also writes:
  - `spec/push_endpoint.sql`: the constraint `push_subscriptions_endpoint_allowed`;
  - `spec/push_hosts.json`: the list, for the web pin test;
  - `supabase/tests/schema/02_push_endpoint.test.sql` (35 tests): the database constraint is exactly the spec's (`pg_get_constraintdef` against the same check on a temp table), it is validated, 15 allowed and 16 refused endpoints, and the expired-row rule.
- New migration `supabase/migrations/20261224003000_11c_push_endpoint.sql`:
  1. marks expired any active row that would fail (an update, nothing deleted; expected to touch no row, push is not live);
  2. adds the constraint, copied verbatim from `spec/push_endpoint.sql`;
  3. sets the column comment to the spec text.
- The rule: `expired_at is not null or (length(endpoint) <= 1000 and endpoint ~* '^https://([a-z0-9-]+\.)*(<hosts>)(:443)?/[^[:space:][:cntrl:]\x5c]*$')`. So https only, a listed host or a subdomain of one, port 443 or none, no user name or password (an `@` cannot be in the host part), then a path with no space, control character or backslash. Expired rows are exempt so dispatch can always expire an old row; such a row cannot become active again unless its endpoint passes. (`\x5c` is the backslash: Postgres refuses `\\` inside a bracket expression, which my first draft used and kdb caught.)
- One list: `web/src/components/notifications/push-endpoint.ts` holds the web copy (`PUSH_HOSTS`, `pushEndpointAllowed`). `push-endpoint.test.ts` fails when it differs from `spec/push_hosts.json` or from the `PUSH_HOSTS` array in `supabase/functions/_shared/webpush.ts` (read from the file), and it runs every endpoint of the generated pgTAP file through `pushEndpointAllowed`, expecting the database's answer.
- `/api/push/subscribe` checks the same list (zod refine with `pushEndpointAllowed`) for subscribe and unsubscribe. The browser also checks before sending ("This browser uses a push service Kiganto OS does not support.").

**Security L2: body size before reading it all** (`route.ts`)
- A `content-length` over 4 KiB gets 413 right after the origin check, before the session is read.
- The body is then read through a capped stream reader that stops and cancels after 4 KiB (413), so a chunked body is never buffered whole.

**QA D1: push state is the stored row** (`push.ts`, `SettingsForm.tsx`, `PushPrompt.tsx`, `data.ts activeDeviceFor`)
- `pushState(devices?)` says "on" only when the person has an active `push_subscriptions` row for this browser's endpoint (Settings passes its device list; otherwise one RLS read).
- A failed store (409 after the retry, 503, 401, 400, or a redirect to /login) unsubscribes the browser and keeps no owner, so the state stays "off", the button stays "Turn on push on this device", and the message says why: "This browser's push address is in use by another account. Try again." / "Kiganto OS could not save this device just now. Try again in a moment." / "Your session has ended. Sign in again, then turn on push." / "That did not work. Try again." PushPrompt shows the same texts.
- Turn off posts `unsubscribe`, then stops the browser subscription either way; if the row could not be marked, it says "Push is off on this device, but the device list could not be updated. It updates by itself later."

**QA D2: no zero counts while loading or after a failed load** (`InboxLayout.tsx`)
- The header reads "Loading counts…" until both the conversations and the notifications are loaded, "Counts could not be loaded" after a failed first load, and only then "N unread · N waiting for you" (G-10). `data-inbox-summary` is `loading`, `failed` or `ready`. "Mark all read" stays disabled until the counts are known.

**QA D3: every failed read-state write shows an error and restores the row** (`NotificationsProvider.tsx`, `Toaster.tsx`, `model.ts restoreRows`)
- `patch()` never throws. It shows the change at once; when the write fails, it puts the changed rows back as they were (`restoreRows`, newest first) and shows an error toast, "That did not work. Nothing was changed.", with Retry (role=alert, 12 s, at most 3). New `markAll("seen" | "read")` does the same for the bell's "Mark all seen" and the Inbox's "Mark all read" (the count comes back too). New `reportError()` for other failures.
- The 8 places from the QA report, and the mark-unread paths, now go through these: bell line open (seen and read), bell "Mark all seen", bell ✓, Inbox update open (the other rows of a group), Updates ✓ and E, Inbox "Mark all read", Snooze, `UpdateView` mark read on open (now through the provider), plus U on an update, U on a conversation (its `newestForThreads` lookup now throws instead of returning null; on failure the conversation stays open), and toast Done. No `.catch(() => {})` is left on a read-state write.
- `markAllRead()` no longer ignores the error of its second (`seen_at`) update (QA N-3).

**QA D4: a failed chat load** (`InboxLayout.tsx`)
- "This conversation could not be opened" (ErrorState with Retry) instead of an endless "Opening the conversation…". Only the newest open request decides what the pane shows.

**QA D5: focus when the focused control goes away**
- Bell ✓: the focus moves to the next line's ✓, else the previous one's, else the window's heading (`tabIndex=-1`). "Mark all seen" (which disappears with the count) moves the focus to the heading.
- Toast Open: the focus goes to the bell button first, so the update window or the RemarkWindow returns it there. Toast Done, Dismiss and Retry: the focus goes to the next toast's first button, else the bell. A toast that holds the focus does not time out.
- Snooze: the dialog's `finalFocus` goes to the next update row, else the previous one, else the Updates tab; when cancelled, back where it was. Updates ✓ or E on the last row moves the focus to the Updates tab. "Mark all read" moves the focus to the Inbox heading.

**QA D6: report wording.** Round 1's "Turn on, Turn off and Forget" and decision 1 are corrected above: there is no Forget control.

**Alert lines.** P1-T13's web side (`web/src/components/alerts/**`, `AlertPopover`) is not on p1-foundation, only its SQL engine. So alert lines still open the update view (Go to opens the page with `?alert=`), with `TODO(P1-T13)` in `NotificationBell.openLine` and `InboxLayout.openUpdate` naming the alert window.

**For P1-T19.** `useUnreadCount(): number | null`, exported from `@/components/notifications` (built on `useNotificationsOptional()`): the person's unread notifications (`read_at` null) among the active rows the bell holds (at most 100). It is null while loading, after a failed first load and outside the signed-in shell, so the sidebar shows nothing then, never 0 (G-10).

**Also fixed (found by the gates).** `kinds.ts` lacked P1-T13's new kind `alert_auto_resolved`, so `kinds.test.ts` failed on the merged head; added with the label "Alert cleared itself".

### Files

New: `spec/push_endpoint.sql`, `spec/push_hosts.json` (generated), `supabase/migrations/20261224003000_11c_push_endpoint.sql`, `supabase/tests/schema/02_push_endpoint.test.sql` (generated), `web/src/components/notifications/{push-endpoint.ts, push-endpoint.test.ts, push.test.ts, PushSessionGuard.tsx, PushSessionGuard.test.tsx}`.

Changed in my paths: `web/src/components/notifications/{InboxLayout, NotificationBell, NotificationsProvider, PushPrompt, SettingsForm, Toaster, UpdateWindow, UpdatesList}.tsx`, `{data, index, kinds, model, model.test, push}.ts`, `web/src/app/api/push/subscribe/{route, route.test}.ts`, `web/e2e/n-inbox.spec.ts`, this report.

Outside the write paths (needed, small):
| File | Change | Why |
|---|---|---|
| `spec/spec.py`, `spec/schema.json`, `spec/schema.sql`, `docs/05-data-model.generated.md` | `PUSH_HOSTS`, the generator, the column description (the last three regenerated) | G-03: the CHECK goes through the spec |
| `web/src/app/layout.tsx` | `<Suspense><PushSessionGuard /></Suspense>` in the body | sign-out on every path, `/no-access` and `/login` included, are outside the app shell |
| `supabase/tests/rls/22_collab.test.sql`, `supabase/tests/triggers/audit.test.sql`, `supabase/tests/triggers/qa_p1t05_probes.test.sql` | fixture endpoints `push.example(.test)` → `https://fcm.googleapis.com/fcm/send/...` | the new CHECK refuses the old fixture hosts; nothing else in those tests changed |

The 11b migration (`20261223170200_11b_realtime_person.sql`) did not need a change. `web/src/types/database.ts` is unchanged: a CHECK does not change the generated types (see below).

### e2e (updated, not run, per the speed rules)
- `n-inbox.spec.ts` Settings: the stored endpoint is now `https://fcm.googleapis.com/fcm/send/e2e11-<time>`; a subscribe on `https://push.e2e11.test/...` must get 400; an update of the stored row to a non-push host must raise `check_violation` in the database.
- N23 list test: `data-inbox-summary` must become `ready` and read `N unread · N waiting for you`.
- Typechecked, linted and prettier-checked. CI runs it.

### Decisions for the architect
8. Expired `push_subscriptions` rows are exempt from the endpoint CHECK, so a row stored before the check can always be marked expired (by dispatch or the person). An active row must pass it.
9. When another person (or nobody) is signed in, the previous person's row is not expired by this browser: owner-only RLS does not allow it. The browser subscription is stopped, and dispatch expires the row on the push service's 404 or 410. A security-definer `expire_push_endpoint(endpoint)` (possession of the endpoint as proof) would expire it at once; not added, as it would let anyone who knows an endpoint retire it.
10. The owner is kept in `localStorage`, not IndexedDB: only the page reads it, not the service worker.
11. Sign-out waits at most 2 s for the expiry POST (keepalive), and only when this browser holds a subscription.
12. Error toasts last 12 s and are announced at once (role=alert); notification toasts stay 6 s and polite.
13. The route answers 413 for a body over 4 KiB (it was 400).

### Commands run and real output (round 2)

Where each result came from: **kdb** = my private database `kdb-t11b` (removed at the end: `kdb.sh down t11b` printed "removed kdb-t11b"); **stack** = the shared stack under `dblock.sh`; **local** = the web toolchain in the worktree.

**Spec (local).** `python spec/spec.py` → `ok: 113 tables, 1577 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2497 schema tests`. A second run changes nothing (md5 of every generated file the same before and after). The generated files are part of this change (listed above), so they show in `git status` until committed.

**pgTAP (kdb), fresh `up` of the final tree, then `kdb.sh all` (timeout 2700 s):**
- The first `up` failed: `MIGRATION FAIL 20261224003000_11c_push_endpoint.sql / ERROR: invalid regular expression: brackets [] not balanced` (`\` in a bracket expression). Fixed in the spec generator (`\x5c`), regenerated, migration recopied.
- Final run:
```
UP_EXIT=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
ok delivery/02_dispatch.test.sql plan=48 ok=48 not_ok=0 errors=0
ok notifications/01_person_channel.test.sql plan=28 ok=28 not_ok=0 errors=0
ok rls/22_collab.test.sql plan=53 ok=53 not_ok=0 errors=0
ok schema/02_push_endpoint.test.sql plan=35 ok=35 not_ok=0 errors=0
ok triggers/audit.test.sql plan=90 ok=90 not_ok=0 errors=0
ok triggers/qa_p1t05_probes.test.sql plan=32 ok=32 not_ok=0 errors=0
kdb summary: files=76 tests=5960 failed_files=1
```
  The only failure is the known stand-in gap `auth/session_check.test.sql` #10.

**Types (stack, one lock period).** `dblock take` → `supabase db reset` from this worktree (exit 0, "Applying migration 20261224003000_11c_push_endpoint.sql...", "Finished supabase db reset on branch p1-t11") → `supabase gen types typescript --local` (exit 0) → released. The output differs from `web/src/types/database.ts` only in the indentation of one line (`"approve_contract":`, as prettier writes it), so the file is left as it is: a CHECK does not change the types.

**Web (local, final tree):**
```
pnpm typecheck     -> ✓ Types generated successfully, exit 0
pnpm lint          -> eslint, no output, exit 0
pnpm format:check  -> All matched files use Prettier code style!
pnpm test          -> Test Files 56 passed (56) / Tests 840 passed (840)
pnpm build         -> exit 0 (├ ƒ /api/push/subscribe, ├ ◐ /inbox, └ ◐ /settings)
```
Two earlier build attempts failed and were fixed: `usePathname()` in the root layout outside `<Suspense>` ("Route /brands/[slug]: Next.js encountered URL data usePathname() in a Client Component outside of <Suspense>"), now wrapped in `<Suspense fallback={null}>`.

New unit tests: `push.test.ts` (16: D1 states, 503/401/400 undo, 409 resubscribe, two 409s, someone else's subscription, unknown push service, reconcile for another person / nobody / same person / adoption, sign-out keepalive expiry, turn off), `push-endpoint.test.ts` (11: the three copies of the list and the database's answers), `PushSessionGuard.test.tsx` (5), `restoreRows` (3 in `model.test.ts`), route (+5: three refused hosts, 413 by content-length, 413 on a streamed body).

**Mutants (4, each killed, each restored):**
| # | Mutant | Result |
|---|---|---|
| 1 | (kdb, rolled back) the constraint replaced by `expired_at is not null or endpoint ~* '^https://'` | killed: `not ok 1 - push_subscriptions_endpoint_allowed is exactly the spec check (PUSH_HOSTS)` (1 of 35) |
| 2 | `push.ts`: no browser unsubscribe after a failed store | killed: 5 failed in `push.test.ts` ("a 503 / 401 / 400 undoes the browser subscription and keeps no owner", ...) |
| 3 | `route.ts`: content-length precheck removed | killed: "refuses a declared body over 4 KiB before reading the session (L2)" |
| 4 | `reconcilePush`: keep the subscription for any owner (`personId && owner`) | killed: "another person signed in: the browser subscription is stopped" |

**e2e:** not run locally (speed rules); `n-inbox.spec.ts` updated as above, CI runs it.

### git status --short (round 2)
```
 M docs/05-data-model.generated.md
 M orchestration/reports/P1-T11-build.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/rls/22_collab.test.sql
 M supabase/tests/triggers/audit.test.sql
 M supabase/tests/triggers/qa_p1t05_probes.test.sql
 M web/e2e/n-inbox.spec.ts
 M web/src/app/api/push/subscribe/route.test.ts
 M web/src/app/api/push/subscribe/route.ts
 M web/src/app/layout.tsx
 M web/src/components/notifications/InboxLayout.tsx
 M web/src/components/notifications/NotificationBell.tsx
 M web/src/components/notifications/NotificationsProvider.tsx
 M web/src/components/notifications/PushPrompt.tsx
 M web/src/components/notifications/SettingsForm.tsx
 M web/src/components/notifications/Toaster.tsx
 M web/src/components/notifications/UpdateWindow.tsx
 M web/src/components/notifications/UpdatesList.tsx
 M web/src/components/notifications/data.ts
 M web/src/components/notifications/index.ts
 M web/src/components/notifications/kinds.ts
 M web/src/components/notifications/model.test.ts
 M web/src/components/notifications/model.ts
 M web/src/components/notifications/push.ts
?? spec/push_endpoint.sql
?? spec/push_hosts.json
?? supabase/migrations/20261224003000_11c_push_endpoint.sql
?? supabase/tests/schema/02_push_endpoint.test.sql
?? web/src/components/notifications/PushSessionGuard.test.tsx
?? web/src/components/notifications/PushSessionGuard.tsx
?? web/src/components/notifications/push-endpoint.test.ts
?? web/src/components/notifications/push-endpoint.ts
?? web/src/components/notifications/push.test.ts
```

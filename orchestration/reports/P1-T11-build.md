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
- A device list from `push_subscriptions`, where expired devices are shown as "Expired". It has Turn on, Turn off and Forget.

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
1. Unsubscribe and "Forget" set `expired_at` and never delete (G-02). Devices stay listed as expired.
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

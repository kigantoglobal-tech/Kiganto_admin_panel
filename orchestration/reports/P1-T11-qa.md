# P1-T11 QA review, round 1

Scope: the notifications UI (bell, toasts, `/inbox`, `/settings`), web push (`sw.js`, `PushPrompt`, `/api/push/subscribe`) and the per-person Realtime channel (`20261223170200_11b_realtime_person.sql`).

- Worktree `admin_panel-p1-t11`, branch `p1-t11`.
- Code reviewed at f76606b. The head is now 6aab9ea, which adds only `orchestration/reports/P1-T11-security.md` (checked with `git diff --name-only f76606b 6aab9ea`).
- Draft PR #15.
- A separate security review ran in parallel, so security probes are not repeated here.

## Where each result came from

| Source | What |
|---|---|
| **CI** | Run 51401308477 on f76606b, all 4 jobs green. In the job "Database tests and e2e against local Supabase", `supabase test db` gave `Files=58, Tests=5013, Result: PASS` and e2e gave `81 passed, 1 skipped` (the skip is f1-sign-in "404 where it is switched off", by design). All 6 `n-inbox.spec.ts` tests passed, and N4 logged `[N4] bell updated after 89 ms`. The N4 "toast gone before Open" note does not appear in the log, so the Open-from-toast branch ran. |
| **kdb** (`kdb-t11q`, mine; removed with `kdb.sh down t11q`) | A fresh `up`, then `kdb.sh all`: `kdb summary: files=58 tests=5013 failed_files=1`. The only failure is the known stand-in gap `auth/session_check.test.sql` #10. `notifications/01_person_channel` passed 28/28, with section C skipped because kdb has no `realtime.send`. I then added a kdb-only stand-in `realtime.send` (Supabase shape: it adds `id`, runs `SET LOCAL realtime.topic` and turns errors into warnings) and reran the file with section C live: 28/28, no skips. The mutants and probes below ran on that database. |
| **local** | `pnpm typecheck` exit 0. `pnpm lint` clean. `prettier --check .`: "All matched files use Prettier code style!". `pnpm test`: `Test Files 53 passed (53) / Tests 800 passed (800)`. `python spec/spec.py`: ok, no diff (`git status --short` empty). No local e2e, per the speed rules. |

## 1. Acceptance criteria

| Criterion | Evidence | Result |
|---|---|---|
| N4: one notification for the assignee, none for the actor; the bell updates within 2 s without a reload | CI e2e N4: the DB count is `1/0` and the actor has 0; the bell's accessible name changed 89 ms after the commit; the toast was recorded and Open showed the chat on the same page (`e2eMarker` kept). Probe P1 (kdb): `start_thread` gives Esha 1 notification hint and Bharat (the actor) 0. | Pass |
| N5: five replies in 10 minutes are one grouped line | CI e2e N5: 5 rows in 1 `group_key`; one bell line "(5)"; the Inbox row has ", 5 unread". The group is decided by `notify()` in the database (same thread, 10 minutes); the client groups by `group_key` only (`model.ts groupNotifications`), which matches docs/03 §4 and §6. | Pass |
| N16: a bell line or toast Open opens the chat on the current page with a back arrow; Go to opens the exact item | CI e2e N16 and N4. | Pass |
| N23: the Inbox is a messenger | CI e2e N23: list beside chat; opening sets `read_at` and `aria-current`; a reply updates the preview and tells Aarav; search and every filter narrow the list; 390 px layout takes turns; axe clean. | Pass |
| Inbox keyboard flow | CI e2e "Inbox keys": `/`, J, K, Enter and U; E and H in Updates; no shortcuts fire in the search box. Unit tests cover `isShortcutTarget` and `step`. | Pass |
| Push subscription stored | CI e2e "Settings": store → row active → shown; a second person gets 409; cross-site gets 403; unsubscribe gives a `1/1` row count (expired, not deleted) → "Expired". `route.test.ts` covers 8 cases. Probe P5 (kdb): own insert 1; insert for another person 42501; renew own 1; expire own 1; another person's expire 0 rows; same endpoint by another person 23505; delete 42501; changing `person_id` 42501. | Pass for the server. The client has a defect, see D1. |
| From P1-T10: a private channel `person:<uuid>`, `setAuth` before subscribe, RLS on `realtime.messages` | `realtime.ts`: `subscribe()` only after `ensureRealtimeAuth()` resolves true, with `private: true`. pgTAP sections A and B (CI and kdb). Section C runs live on kdb with the stand-in. Probe P4: Esha reads her topic, Isha asking for Esha's topic reads 0. Probe P3: payload keys are `{id,what}` only. | Pass |

## 2. Notification list behaviour

- **Read and unread.** The bell count is unseen, not done and not snoozed (`unseenCount`). Lines show an unread dot, and screen readers hear "unread" (`lineExtra`).
  - In Chats, the Inbox counts unread per thread from `notifications.read_at`.
  - Opening a line or a conversation marks it read.
  - Probe P6: own "mark all seen" and "mark all read" set both columns to 0 unread. Editing `title` gives 42501. Another person's update touches 0 rows. Pass.
- **Mark one and mark all.**
  - Mark one: ✓ in the bell, ✓ or E in Updates, and opening a line (read).
  - Mark all: "Mark all seen" (bell) and "Mark all read" (Inbox header).
  - They work, but failures are silent (D3).
- **Grouping.** By `group_key` as docs/03 says. "X and N others" is used only when the title starts with the newest actor's name. Pass.
- **Priority ordering.** No doc asks for priority ordering. Lines run newest first, and the Inbox runs unread first, then open, then newest (docs/03 §4). Priority affects only toasts: high and critical only, "Urgent ·" for critical, none in quiet hours, none for my own actions. `model.test.ts` pins this. Pass.
- **`link_path`/`link_query` (G-15).**
  - Probe P7: `remark_assigned` has priority high, `link_path=/brands/placeholder-fitness` and `link_query=thread=<id>&msg=<id>`.
  - Inside the panel, a remark line opens the RemarkWindow chat in place. Update lines use `notificationHref`, which allows only same-site paths, for Go to. `sw.js` opens only same-origin paths (push from outside → `?thread=`).
  - Pass, with one note (N-1).
- **Empty, error and no-access states.**
  - Present:
    - bell: "You're all caught up", a "could not be loaded" state with Try again, and a no-access view;
    - Inbox: "No conversations yet", an ErrorState with retry, "Pick a conversation", "No updates";
    - Settings: ErrorState for preferences and for devices.
  - Gaps: D2 (zeros while loading or failed) and D4 (stuck "Opening…").
- **Keyboard, focus return, accessible names, live regions.**
  - The bell has `finalFocus` on its button. UpdateWindow returns focus to the opener. E moves focus to the next row. Escape on a phone goes back to the list and focus returns to the row.
  - Names:
    - the bell is "Notifications, N new";
    - rows take their name from their content plus sr-only text;
    - icon buttons have sr-only names ("Mark done: …", "Snooze: …", "Dismiss").
  - The toasts region is `aria-live=polite` with `role=status`. Settings saves are announced with `role=status`.
  - Gaps: D5 (focus lost when the focused control is removed) and D3 (failures not announced).
- **G-10 wording.** "Update not submitted" style rules don't apply here. Breach: D2.

## 3. Push subscribe and unsubscribe flows

| Flow | Finding |
|---|---|
| Permission denied | `turnOnPush` returns "denied". `loadDeviceList` → `pushState()` gives "denied" → "Notifications are blocked for this site in your browser settings." PushPrompt shows the same text and dismisses itself after 4 s. Pass, by code reading; no test exercises it (in CI there is no VAPID key, so the UI shows `not_set_up`). |
| Already subscribed | The existing browser subscription is reused and posted as subscribe → server renew. Pass on the server (route.test "renews", probe P5). |
| Unsubscribe sets `expired_at` | e2e and probe P5. The device shows "Expired" and nothing is deleted (G-02). Pass. |
| 409 path | The server answers 409 and does not take the endpoint over (e2e and probe). **The client is wrong after a 409 or any failed store: D1.** |

## 4. Remark hints over the person channel

- **Participants only.** Probes P1 and P2 (kdb, live stand-in send):
  - starting a remark gives `remarks` hints to Bharat (raiser) and Esha (assignee), and 0 to Isha and Lokesh, who have no part;
  - Esha's reply gives participants `remarks` hints, Bharat 1 `notifications` hint, and 0 to non-participants.
  - pgTAP C3 pins this, and mutant M1 is killed.
- **Delivery columns.** Updates of dispatch's delivery columns send no hint; read-state changes do (C2, mutant M2 killed).
- **UI without a reload.** The listener calls `refresh()` and `bump()`, so the bell, toasts, Inbox and badges refetch through RLS. CI N4 shows the bell updated in 89 ms with no reload.

## 5. The builder's decisions

The build report lists **7** decisions, not 8.

| # | Decision | QA view |
|---|---|---|
| 1 | Unsubscribe and "Forget" set `expired_at`, never delete | Fine for G-02. But **there is no "Forget" control** in `SettingsForm.tsx`, although the report says the device list has "Turn on, Turn off and Forget". Other devices, such as a lost phone, cannot be retired from Settings. That is a report inaccuracy (D6), not a doc breach. |
| 2 | 409 for an endpoint stored for another person | Fine on the server. Its client handling is D1. |
| 3 | Remark hints go to participants only; others refresh in 60 s or on focus | Within the criterion, which names the bell, badges and page remarks count for the person. People who can see a page but are not in a thread see its badge change late. Acceptable; it is the security review's L4. |
| 4 | The bell closes when the dock or path changes (how Go to is detected) | Fine. |
| 5 | Clicking a remark in Details remounts the chat on that thread | Fine; matches docs/03 §4 Details. |
| 6 | Manifest icon is `/favicon.ico` | Fine for now; PWA install prompts may want PNG icons later. |
| 7 | e2e uses its own `e2e11.*` fixtures and cleans up | Fine. |

None of them breaks a criterion.

## 6. Unread count for P1-T19 (sidebar dot)

**There is no RPC or view for the person's unread count.** P1-T11 exposes it only on the client:

- `useNotifications()` / `useNotificationsOptional()` from `@/components/notifications`. The provider sits in `AppShell` and gives:
  - `unseen`: the bell count (`seen_at`, `done_at` and `snoozed_until` are all null or due);
  - `rows`: active rows with `read_at`, so `rows.some(r => !r.read_at)` gives an unread flag;
  - `version`, bumped on every reload, including Realtime hints.
- `unseenCount()` in `web/src/components/notifications/data.ts`, a PostgREST head count on `notifications` under RLS.
- `thread_badges_for(jsonb)` (P1-T10) gives per-record thread badges, not a per-person total.

If P1-T19 wants a server-side number, such as a module count by `page_key` (docs/03 §4 "Unread counts in the sidebar"), it needs a new RPC. Nothing in P1-T11 provides one.

## 7. Mutants (4, kdb, each in a rolled-back transaction with the stand-in `realtime.send`)

| # | Mutant | Result |
|---|---|---|
| M1 | `hint_thread_messages_insert` hints every person, not the participants | Killed: `not ok 28 - Esha (a participant) gets a remarks hint; Lokesh (not in it) gets none` |
| M2 | `hint_notifications_update` drops the read-state column filter | Killed: `not ok 24` (delivery columns send no hint) and `not ok 26` |
| M3 | `person_hint` no longer restores the caller's `realtime.topic` | Killed: `not ok 19 - the caller's realtime.topic is put back after the hint` |
| M4 | `can_join_person_topic` regex made case-insensitive (`!~*`) | Killed: `not ok 11 - only the exact lower-case topic …` |

Note: without `realtime.send`, M1 to M3 survive on a bare kdb, because section C skips itself. CI's real stack has `realtime.send`. The CI log shows only `01_person_channel .. ok`, so it does not prove section C ran rather than skipped. The live N4 bell update (89 ms) is the CI evidence that hints are sent.

## 8. Defects

### D1 (Medium): after a 409, or any failed store, Settings says the device gets push
- **Steps:**
  1. In a browser whose push endpoint is stored for another person (or when `/api/push/subscribe` answers 409, 503 or 401), open `/settings` and click "Turn on push on this device".
  2. `turnOnPush` has already created the browser subscription (`pushManager.subscribe`). The POST fails, so it returns "failed".
  3. `loadDeviceList` → `pushState()` returns "on", because it checks only the browser subscription (`push.ts:59`).
- **Expected:** the state says this device does not get push, and Turn on can be retried. Either undo the browser subscription on failure, or derive "on" from a stored row for this endpoint, and give the 409 its own message.
- **Actual:**
  - the page reads "This device gets push notifications." with only "Turn off push on this device", next to "That did not work. Try again.";
  - no row is stored, so nothing is pushed;
  - PushPrompt also says "Try again from Settings", where Turn on is then missing.
- **Where:** `web/src/components/notifications/push.ts` lines 56-60 and 87-117; `SettingsForm.tsx` lines 342-356.
- **Tests:** no unit test covers the client push states.

### D2 (Medium, G-10): the Inbox header shows zeros while loading and after a failed load
- **Steps:** open `/inbox` on a slow connection, or with the remarks read failing.
- **Expected:** no counts, or "Loading…" or "Counts not available", until the data is there (G-10: missing data is never shown as zero).
- **Actual:** "0 unread · 0 waiting for you" is rendered unconditionally (`InboxLayout.tsx:481-483`), next to the ErrorState "Your conversations could not be loaded".

### D3 (Medium, docs/09 §3 "Toasts: … errors (with Retry)", §5 errors in plain words): failed read-state writes are silent
- **Steps:** make a write fail (offline, or the session expired), then use bell ✓, "Mark all seen", Inbox "Mark all read", Updates ✓ or E, Snooze, U, or open a line.
- **Expected:** a plain-words error with Retry, announced to screen readers.
- **Actual:**
  - the row vanishes at once (optimistic), then comes back on the next refresh with no message;
  - the errors are swallowed by `.catch(() => {})` at `NotificationBell.tsx:87`, `214` and `345`, `InboxLayout.tsx:455`, `469`, `491` and `687`, and `UpdateWindow.tsx:36`;
  - `data.ts` already makes plain-words errors ("That did not work. Nothing was changed."), but nothing shows them.

### D4 (Low): the chat pane can hang on "Opening the conversation…"
- **Where:** `InboxLayout.openConversation` catches a `chatForThread` failure (the brand slug lookup) with `setChat(null)`, while `openRow` stays set. The pane then shows "Opening the conversation…" (`InboxLayout.tsx:635`) forever.
- **Expected:** an ErrorState with retry.

### D5 (Low, a11y): focus is lost when the focused control is removed
- Bell ✓ removes its own line, and focus falls to the popup or body.
- Toast **Open** on an update passes the toast's button as the UpdateWindow opener, but the toast is removed first, so focus goes to `<body>` on close.
- Snooze removes the row, so focus is lost when the dialog closes.
- **Expected:** focus moves to the next line or the list, as E already does.

### D6 (Low, report accuracy): there is no "Forget" device action
- The build report ("Turn on, Turn off and Forget") and decision 1 name a Forget control that does not exist.
- Either add it (expire a chosen device row) or correct the report.

## 9. Notes (not defects)
- **N-1.** An alert line in the bell or Updates opens the generic update view (body plus Go to → `?alert=`), not the alert window itself. docs/03 §4 says a line opens "the thread, alert or approval right there". The alert window is P1-T13's `AlertPopover`; wire it in when P1-T13 lands.
- **N-2.** The bell's no-access view is custom text, not the shared `NoAccess` "request it" panel (F17). docs/03 asks for that panel on deep links; the bell is not a deep link, so this is left as a note.
- **N-3.** `markAllRead` ignores the error of its second (`seen_at`) update.
- **N-4.** In N4, the live assertions sit inside `if (!already)`: on a rerun against a database that already has C1, they are skipped silently. It ran in CI.
- **Paths.** The files outside the write paths are those the build report lists, plus `web/e2e/q-threads-review.spec.ts` (f76606b, Q10 now allows the person's own `person:` topic). Both are needed and small.

## Verdict

Every acceptance criterion is met with CI, kdb or unit evidence, and the 4 mutants were all killed. Three defects need a fix round:
- D1: the push client misreports state after a 409 or failed store, on a flow this review was asked to check.
- D2: a G-10 breach.
- D3: silent failures against docs/09.

D4 to D6 are low and can be fixed in the same round.

FAIL

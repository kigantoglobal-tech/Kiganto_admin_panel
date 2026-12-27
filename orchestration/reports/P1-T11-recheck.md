# P1-T11 re-check, round 2 (QA and security combined)

Scope: the round 2 fixes for QA round 1 (D1 to D6) and security round 1 (M1, M2, L2), plus `useUnreadCount` and the `kinds.ts` fix for `alert_auto_resolved`.

- Worktree `admin_panel-p1-t11`, branch `p1-t11`, head 09c0476 (PR #15). It merges p1-foundation (P1-T04b, P1-T12, P1-T13, the alerts cron) at 7fb577b.
- Rules followed: no local e2e, 4 mutants, my own kdb (`kdb-t11r`, removed at the end with `kdb.sh down t11r`). Nothing committed, nothing pushed. The only file I added to the worktree is this report. By the end of my review, `git status` also showed the round 2 builder's edits in progress to `n-inbox.spec.ts`, `NotificationBell.tsx`, `model.ts` and `model.test.ts`. Those edits are not mine and are not reviewed here. This verdict is on 09c0476.

## Where each result came from

| Source | What |
|---|---|
| **CI** | Run 51436999356 on 09c0476: **failure**. Web (lint, format, typecheck, unit tests, build), Spec check and key guard, and Edge functions are green. The job "Database tests and e2e against local Supabase" passed `supabase test db` (`Files=76, Tests=5960`, `Result: PASS`), then failed in its step "End-to-end tests (production build)": `2 failed`, `79 passed (3.5m)`. Both failures are in this task's own `n-inbox.spec.ts`: N5 (line 564) and N23 (line 607), each on all 3 attempts. See R1. |
| **kdb** (`kdb-t11r`) | Fresh `up` of 09c0476 (`kdb kdb-t11r ready: 42 migrations`), then `kdb.sh all`: `kdb summary: files=76 tests=5960 failed_files=1`. The only failure is the known stand-in gap `auth/session_check.test.sql` #10. `schema/02_push_endpoint` passed 35/35, and `notifications/01_person_channel` (28), `delivery/02_dispatch` (48), `rls/22_collab` (53), `triggers/audit` (90) and `triggers/qa_p1t05_probes` (32) all passed. The probes and mutant 1 below ran on this database, each inside a rolled-back transaction. |
| **local** | `pnpm typecheck` exit 0, `pnpm lint` exit 0, `pnpm format:check` "All matched files use Prettier code style!", `pnpm test` `Tests 840 passed (840)` (56 files). `python spec/spec.py`: `ok: 113 tables, 1577 columns, … 2497 schema tests`, with no diff in the generated files. Unit-level M1 scenarios (7 tests, below) ran from a scratch copy of `push.test.ts` that I removed from the worktree afterwards. |

# QA

## Fixes

| Item | What I checked | Result |
|---|---|---|
| D1 push state after a failed store | `pushState(devices?)` is "on" only when the person's own active row for this browser's endpoint exists (`activeDeviceFor`, RLS read, or the Settings device list). `turnOnPush` undoes the browser subscription on every failure (409 twice, 503, 401, 400, redirect, throw) and keeps no owner, so the state stays "off" and the Turn on button stays. Settings and PushPrompt show the per-cause text from `PUSH_FAILURE_TEXT`. `push.test.ts` (16) covers it, and mutant 2 of the build (no unsubscribe after a failed store) was killed. | Fixed |
| D2 zero counts while loading or failed | `InboxLayout` shows "Loading counts…" until conversations and notifications are both loaded, "Counts could not be loaded" after a failed first load (`role=status`), and only then the numbers. "Mark all read" is disabled until the counts are known. In CI, N23 got past its new `data-inbox-summary="ready"` and text assertions (lines 617 to 620) before it failed at line 705. | Fixed |
| D3 silent failed writes | `patch()` and `markAll()` never throw. On failure they put the rows back (`restoreRows`, 3 unit tests) and raise the error toast "That did not work. Nothing was changed." with Retry (`role=alert`, 12 s). All 8 places from round 1 now go through the provider, and so do U (mark unread) and toast Done. `grep "catch(() => {})"` in `components/notifications` finds no read-state write; the 5 that are left are the push reconcile and release calls and the Realtime teardown, which are best effort by design. `markAllRead()` now throws on the `seen_at` update error (N-3). | Fixed |
| D4 endless "Opening the conversation…" | A failed `chatForThread` shows ErrorState "This conversation could not be opened" with Retry. A request counter means only the newest open decides what the pane shows. | Fixed |
| D5 focus lost | Bell ✓ moves the focus to the next line's ✓, then the previous one, then the heading (`tabIndex=-1`). "Mark all seen" moves it to the heading. The toast's Open focuses the bell before it opens the window. Snooze uses `finalFocus` (next row, then previous, then the Updates tab; back where it was when cancelled). Updates ✓ or E on the last row goes to the tab, and "Mark all read" goes to the heading. I checked this by reading the code. No test covers it (no local e2e). | Fixed (code read) |
| D6 "Forget" wording | The build report lines 89, 188 and 320 now say there is no Forget control. | Fixed |
| `useUnreadCount()` | It returns null outside the provider, while loading, and after a failed first load (`loaded` is set only on success), so the sidebar never shows 0 for missing data (G-10). Otherwise it counts `read_at` null among the active rows the bell holds (at most 100; documented as "100 or more"). It is exported from `@/components/notifications`. | Correct. No unit test covers it (Low gap, see N-1). |
| `kinds.ts` `alert_auto_resolved` | The entry matches `spec/notification_kinds.json` in every field: normal, push true, email if_unread, whatsapp false, can_mute true, and the same text. `kinds.test.ts` pins the whole list in order and passes. | Fixed |

## R1 (blocking): CI e2e is red on 09c0476, N5 and N23 in `n-inbox.spec.ts`

- **Attempt 0 of N5** (`error-context` c0059c25…): after `page.goto("/")` and `bell(page).click()`, the page shows the bell button `"Notifications, 8 new" [active]` but no bell dialog, so `/, 5 updates, unread/` finds 0 elements. The focus is on the button and the window never opened. That fits a click that landed before hydration, or a window that opened and closed straight away. I could not tell which: there is no trace for attempt 0, and local e2e is not allowed. N16 runs the same `goto("/")` and bell click and passed in the same run.
- **Attempts 1 and 2 of N5 are lost by design.** Each attempt starts with `mark_threads_read(c3)` as Bina, and that function marks the thread's notifications read too (`07_threads.sql`). The `if count(N5 replies) = 0` guard then adds no new replies. On retry the dialog opens (snapshot 5a3785dd…), but the grouped line reads "(5) , 5 updates" with no ", unread". A retry can never pass.
- **N23 then fails** because it expects "Work quality · Bina E." (C3) under the Unread filter, and the N5 retries have marked C3 read. On its retries it also trips over its own earlier reply: there is a strict-mode violation, because "N23 reply from the Inbox…" matches 2 and then 3 elements.
- Run 51401308477 on round 1 passed these tests. So the trigger came with round 2 or with the p1-foundation merge. I have not identified it.
- **What needs to be done (builder):**
  1. Make N5 safe to retry: give each attempt its own replies, or reset the notifications it checks.
  2. Make N23 independent of N5's state, or at least robust to it.
  3. Before clicking the bell in N5, wait until the shell is interactive, for example by waiting for the bell's loaded accessible name, as N16 does by waiting for the heading.
  4. Then find out why attempt 0's click did not open the window. One CI debug period on the shared stack is allowed for a failure CI reported.

## Notes (not blocking)

- **N-1.** `useUnreadCount` has no unit test (null outside the provider, null before load, the count). P1-T19 will depend on it, so a 3-case test would pin the G-10 rule.
- **N-2.** The D5 focus moves have no automated test. The e2e specs do not assert them.

# Security

## M1: the subscription follows the signed-in person

What I read: `push.ts` (`reconcilePush`, `turnOnPush`, `releaseBrowserPush`), `PushSessionGuard.tsx` (root layout, inside `<Suspense>`), the shell's `reconcilePush(me)` in `NotificationsProvider`, the sign-out paths, and the route.
- Sign-out is a POST form to `/auth/signout`. It is used by `UserMenu` (`requestSubmit()`, which fires `submit`), `SignOutButton` (`MobileNav` and `/no-access`), and nothing else. `handleSignOut` answers 303 to `/login`, so every sign-out ends on the page where `reconcilePush(null)` runs.
- The guard holds the form only when an owner is remembered. It posts `unsubscribe` with keepalive while the session exists, stops the browser subscription, and sends the form with `form.submit()` within 2 s. The P1-T06 Realtime teardown listener still runs on the first `submit` event.

Shared-browser sequences, run as unit scenarios against a fake browser and a fake server that behaves like the route under owner-only RLS (my scratch file, 7 tests, `Tests 7 passed (7)`):

| # | Sequence | Result |
|---|---|---|
| 1 | A signs in and turns push on. The session expires. B goes to `/login` and signs in. | `/login` drops A's browser subscription. B's state is "off". B's turn-on stores a new endpoint for B. A's row stays active (decision 9). |
| 1b | Same, but B lands in the shell directly (a magic link, no `/login`) | `reconcilePush(B)` sees owner A, so it drops the subscription and clears the owner. |
| 1c | Owner forgotten (storage cleared), B in the shell | The server is asked (B's RLS), the endpoint is not B's, so it is dropped. |
| 1d | Owner forgotten and the server cannot be asked | Kept for that load ("decide on the next load"). If B turns push on, A's endpoint gets 409, a new endpoint is stored for B, and A's row is never taken. This is a residual, see S-1. |
| 2 | A signs out from `/no-access` | `releaseBrowserPush` marks A's row expired while the session exists, then `/login` finds nothing left. |
| 3 | A, then B, then A again on one browser, each signing out | Three distinct endpoints. A1 and B1 are expired and owned by their own person. A2 is active for A, and the owner is A. |
| 3b | B turns push on while A's subscription is still held (no reconcile yet) | A's subscription is unsubscribed first. A's row stays A's, and B gets a new endpoint. |

The route never takes over another person's endpoint: the update is RLS-scoped to the caller's own rows, and a foreign endpoint makes the insert fail with 23505, which the route returns as 409. That held in round 1, probe P5.

**M1: closed.** Residuals (Low, not blocking):
- **S-1.** In the private-mode or lost-owner case, sign-out does not hold the form (`hasKnownSubscription()` reads only the remembered owner), so A's row is not marked expired at sign-out. `/login` still stops the browser subscription, and dispatch then expires the row on 404 or 410. The same goes for 1d, where the server is unreachable during one load.
- **S-2.** This is inherent to web push. When A's session ends and nobody loads Kiganto OS again on that browser, the service worker keeps showing A's push titles until the next page load reconciles. Two possible server-side fixes, if wanted later: dispatch could skip people with no live auth session, or the service worker could show a generic title when it cannot confirm a session.

**Decision 9 (no expire-by-endpoint RPC): I agree. It leaves no real exposure beyond S-2.**
- For a benign next user, the browser unsubscribe already stops delivery to this device. A's stale active row then costs one push, which gets 404 or 410, and dispatch expires the row (`14_cron.sql` updates `expired_at` for the gone endpoints).
- Against a malicious next user who controls the shared browser profile, the RPC would not help. That person would simply not call it, or would keep the subscription by blocking the reconcile.
- The RPC would also add a way to retire anyone's endpoint by knowing it.
- The only visible effect is cosmetic: A's Settings device list shows the device as active until that push fails.

## M2: the 11c CHECK

- The constraint `push_subscriptions_endpoint_allowed` is on kdb, validated (`convalidated = t`), and textually equal to `spec/push_endpoint.sql`. It is generated by `spec.py` from `PUSH_HOSTS`, and the migration copies it verbatim.
- Pattern: `expired_at is not null or (length(endpoint) <= 1000 and endpoint ~* '^https://([a-z0-9-]+\.)*(<5 hosts>)(:443)?/[^[:space:][:cntrl:]\x5c]*$')`.
- The host part is ASCII-only and anchored: the host alternatives must be followed by `:443` or `/`.

Probes (kdb, as the table owner, because a CHECK binds every role; database `en_US.UTF-8`). Each was an insert of an active row.

| Refused (23514) | Accepted |
|---|---|
| `user@fcm…`; `fcm…@evil.test`; `fcm…\@evil.test`; `:8443`; `:443:443`; `fcm.googleapis.com.evil.test`; `evilfcm.googleapis.com`; `fcm.googleapis.com.` (trailing dot); `fcm.googleapis.com%2eevil.test`; `fcm…#@evil.test`; `fcm…?@evil.test` (no `/` after the host); `127.0.0.1`; `[::1]`; `2130706433`; punycode `xn--fcm-0na.googleapis.com` and `xn--80ak6aa92e.com`; fullwidth `ｆcm.googleapis.com`; `a..push.apple.com`; a newline in the host; NEL, NBSP, U+2028 or a tab in the path | `:443`; `x.fcm.googleapis.com`; uppercase `HTTPS://FCM.GOOGLEAPIS.COM/…` (`~*`; the URL parser lowercases it to the same host); `0x7f000001.fcm.googleapis.com` (a DNS label under the listed host, not an IP); `fcm…/@evil.test/x` (the `@` is in the path, the host is fcm); `-.push.apple.com` (still under the listed host) |

Every accepted endpoint resolves to a listed push host or one of its subdomains. No crafted endpoint passed to another host.

**Expired, then made active (decision 8).** All are re-checked on update:
- inserting an expired row on `https://evil.test/x` was allowed (the exemption);
- `update … set expired_at = null` was refused with 23514;
- changing an active row's endpoint to `evil.test` was refused with 23514;
- `set expired_at = now(), endpoint = 'https://evil.test/z'` in one update was allowed, but re-activating that row was refused with 23514;
- an `insert … on conflict (endpoint) do update set expired_at = null` was refused with 23514.

A CHECK binds every writer, so no other path can re-activate the row: security-definer functions and dispatch are bound too. Dispatch only reads `expired_at is null` rows (`14_cron.sql` lines 420 and 716), so an exempt expired row is never called. **Decision 8 holds.**

**Web, dispatch and spec agree.**
- The three host lists are identical. `push-endpoint.test.ts` pins `web` against `spec/push_hosts.json` and against `webpush.ts` (read from the file), and replays every pgTAP endpoint through `pushEndpointAllowed`.
- I also ran my 29 probes through the web `pushEndpointAllowed` and dispatch's `endpointAllowed` under Node. On the host, the database is the strictest, then the web, then dispatch. Dispatch is looser only where the URL parser normalises to the same listed host (fullwidth `ｆ`, `a..`, `#@`, `?@`, whitespace in the path). No layer accepts a host outside the list.
- **S-3 (Info).** The web check accepts a C1 control in the path (U+0085), which the database refuses (`[:cntrl:]`). The route would then get 23514 and answer 503 instead of 400. No push service issues such an endpoint, so this is not worth a change.

## L2: the size cap

- A `content-length` over 4096 gets 413 straight after the origin check, before `getMe()`.
- The body is then read through a capped reader that cancels and gets 413 once it passes 4 KiB. A body that is not UTF-8 gets 400.
- A missing or non-numeric header falls through to the capped reader.
- `route.test.ts` covers both paths, and mutant 3 of the build was killed. **Closed.**

L1 and L3 to L5 are unchanged; they were accepted as Low in round 1.

## Mutants (4, all killed, all restored; `git status --short` was empty afterwards)

| # | Mutant | Result |
|---|---|---|
| 1 | `spec.py` generator: drop the `/` after `(:443)?`, regenerate, run `schema/02_push_endpoint.test.sql` on kdb | Killed. `not ok 1` (the database differs from the spec), and the behaviour tests `not ok 20 - refused: https://fcm.googleapis.com.evil.test/send/b3` and `not ok 24 - refused: https://fcm.googleapis.com@evil.test/send/b7` failed. Restored with `git checkout -- spec supabase/tests/schema/02_push_endpoint.test.sql docs`. |
| 2 | `route.ts`: `endpoint = z.string().url()` (no host refine) | Killed. 5 failed in `route.test.ts`, among them "refuses a host that is not a push service (M2) with 400" and "refuses a look-alike host with 400". |
| 3 | `PushSessionGuard.tsx`: no `event.preventDefault()` | Killed. 1 of 5 failed: "any Sign out form: the row is expired first, then the form is sent". |
| 4 | `reconcilePush`: adopt an ownerless subscription without asking the server (`if (true)`) | Killed. 1 of 16 failed: "no owner kept: adopted only when the server lists it as the person's". |

## Security verdict

- M1 and M2 are closed, and L2 is closed. No High or Medium findings are left.
- S-1 and S-2 are Low, and S-3 is Info.
- On its own, security passes.

# Verdict

The code fixes hold: D1 to D6, M1, M2, L2, `useUnreadCount` and `kinds.ts`. The merge gate does not: CI e2e fails on N5 and N23 in this task's own spec (R1), and a retry of N5 can never pass as the test is written. R1 needs a builder fix and a green CI run.

FAIL

## Round 2b

Delta checked: 09c0476 → ead154e (`git diff --stat`). It changes `NotificationBell.tsx`, `model.ts` and `model.test.ts`, `NotificationsProvider.tsx` (it exports its context), the new `useUnreadCount.test.tsx`, `n-inbox.spec.ts` and 4 e2e screenshots. No SQL or spec changed, so I did not rerun kdb `all`, as agreed.

**Local results**
- `pnpm typecheck` passes ("Types generated successfully").
- `pnpm lint` is clean.
- `pnpm format:check` gives "All matched files use Prettier code style!".
- `vitest run model.test.ts useUnreadCount.test.tsx` gives `Test Files 2 passed (2)`, `Tests 27 passed (27)`.
- No local e2e, per the speed rules.

**The fix (R1)**
- The bell now follows the dock by `dockSignature(dock)`: the chats it holds and whether each is folded. It no longer follows the array reference.
- That explains attempt 0. PopoverProvider's first `setDock(readDock(...))` after hydration makes a new, equal `[]`, and the old effect read that as a dock change and closed a window that had just opened. The snapshot matches: a focused bell button and no window.
- `data-live` is set in the bell's mount effect. That runs in the same passive-effect phase as the provider's dock read, so both land in one render, and e2e waits for it before clicking once.
- N5 now marks C3 read only when it creates its replies. N23 adds its own unread C3 reply when nothing is unread and matches its reply with `.last()`.
- These fix both causes I named.

**`useUnreadCount`:** 3 unit cases now cover it: the count, 0 only when all rows are read, and null while loading, after a failed load and outside the shell. This closes N-1.

**New finding: N-3 (Low, UX).** Go to from a chat inside the bell no longer closes the bell in two cases.
- **Why:** `Conversation`'s Go to calls the threads context's `goTo()` and never calls the bell's `onClose`. The bell closes only on a change of the dock or of the pathname. `addToDock` returns an equal list when the chat is already in the dock, or when the dock is full (`DOCK_LIMIT = 3`).
- **Case 1:** the chat is already folded in the dock and the Go to target is the current page (`sameLocation`, outline only).
- **Case 2:** the dock is full and the pathname does not change.
- **What happens:** before 2b, the new array reference closed the bell. Now it stays open over the item it should be outlining.
- **Fix (one line):** give the bell's `Conversation` a Go to callback that calls `close()`, or close the bell when `goTo` runs.
- No test covers either case, and N16 navigates to another pathname, so it still passes.

**Note: N5 is only partly retry-safe.** If an attempt gets past the bell and opens the Inbox (which marks C3 read) and then fails later, a retry finds the replies read. Attempt 0 now passes, so this matters only on a later flake.

**CI run 51447787730 on ead154e: success, all 4 jobs green.**
- `supabase test db`: `Files=76, Tests=5960`, `Result: PASS`.
- e2e: `81 passed (3.4m)` and `1 skipped`. The skip is the by-design f1-sign-in one. N5 and N23 passed with no retries.
- Edge functions, Spec check and key guard, and Web (lint, format, typecheck, unit tests, build) are green.

**Verdict, round 2b:** R1 is fixed and CI is green. Every round 1 and round 2 item holds, and security is unchanged (PASS; S-1 and S-2 Low, S-3 Info). N-3 is Low and does not block; it should be fixed as a one-line follow-up. Note that this report's earlier `# Verdict` line reads FAIL for 09c0476. The verdict for ead154e is the line below.

PASS

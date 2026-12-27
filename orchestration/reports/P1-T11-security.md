# P1-T11 security review, round 1

- **Reviewer:** security-reviewer. This is the first review; QA follows separately.
- **Head:** `p1-t11` at f76606b (worktree `admin_panel-p1-t11`, draft PR #15). I changed no code. One web mutant edited `model.ts` and I restored it with `git checkout`; `git status` is clean apart from this report.
- **Scope:**
  - migration `20261223170200_11b_realtime_person.sql` and `supabase/tests/notifications/01_person_channel.test.sql`;
  - `web/src/components/notifications/**` and `web/src/app/api/push/subscribe/route.ts`;
  - `web/public/sw.js` and `web/public/manifest.webmanifest`;
  - the Q10 change in `web/e2e/q-threads-review.spec.ts`;
  - the shell hooks in AppShell and TopBar.
- **Background read, not re-reviewed:** the P1-T12 code merged in (dispatch, webpush, 14_cron), because it already passed its own QA and security review and is now on p1-foundation.

## Verdict summary

There are no High findings. There are 2 Medium and 5 Low findings, and every focus area was checked.

| # | Grade | Finding |
|---|---|---|
| M1 | Medium | A push subscription outlives the session unless the person presses Sign out. The browser then keeps showing the previous person's pushes, and the next person gets 409. |
| M2 | Medium | `/api/push/subscribe` is the only place endpoints are checked. The table accepts any endpoint through PostgREST, so the SSRF defence rests on one check, dispatch's `PUSH_HOSTS`. |
| L1 | Low | The 409 answer confirms that an endpoint is stored for someone else (an existence oracle). |
| L2 | Low | The route reads the whole body before it checks the 4 KiB limit. |
| L3 | Low | No live e2e attempts a forged `person:<other>` join against the real Realtime server. Q10 pins the client and pgTAP pins the policy. |
| L4 | Low | Remark hints go to every row in `thread_participants`, including people who can no longer read the remark. Hints carry no content. |
| L5 | Low | Lock-screen pushes show the notification title, which contains the record label. This is by design: the recipient can see the record. |

The details of each are under "Findings".

## 1. The Realtime topic `person:<uuid>`

**Who may join.**
- `person_topic_select` on `realtime.messages`:
  - it applies `for select to authenticated`;
  - it requires `extension = 'broadcast'`;
  - it requires `can_join_person_topic(realtime.topic())`.
- `can_join_person_topic`:
  - it is security definer, stable, and has `search_path = public, pg_temp`;
  - anon may not execute it;
  - the regex is strict and anchored: lower-case `^person:<uuid>$`;
  - it returns true only when `substr(topic, 8)::uuid = current_person_id()`.
- `current_person_id()` is `people.auth_user_id = auth.uid()` and not exited. The uuid that matters therefore comes from the verified JWT `sub`, never from anything the client sends. `realtime.topic()` is set by the Realtime server from the channel name.
- A forged join with another uuid therefore fails the policy. This is pinned by pgTAP B:
  - Esha cannot join Isha's topic;
  - the Business Head cannot join Esha's topic;
  - upper case, suffixes, a leading space, empty, null and `thread:` spellings are refused;
  - signed out and exited are refused;
  - Isha reads 0 rows of Esha's hints in C.
- Presence is not authorised on person topics: no policy lets `extension = 'presence'` through for them.

**Sending.**
- There is no insert policy for person topics.
- The only insert policy, `thread_topics_insert`, uses `can_use_realtime_topic`, which accepts only `^thread:<uuid>$`; pgTAP B checks that it refuses person topics.
- A browser insert on `person:<own>` and on `person:<other>` gives 42501 (tested).
- There are no update or delete policies (G-02).

**The client.**
- `realtime.ts` builds the topic from `me`. The server is the authority either way.
- It joins with `private: true` only after `ensureRealtimeAuth()` (setAuth), and never joins with the anon key.
- It reads only `payload.what` and then refetches through RLS.

**Q10 e2e (f76606b).**
- It asserts that every `phx_join` is either `realtime:thread:<uuid>` or exactly `realtime:person:<HARISH.id>` (the signed-in person), that it is private, and that it carries a token.
- So it pins that the app joins only its own person topic. It does not try a forged join on the live server; see L3.

**The payload.**
- `private.person_hint` sends `jsonb_build_object('what', p_what)`. `p_what` is checked against `notifications` and `remarks`, and `realtime.send` adds `id`.
- pgTAP C checks that the keys are exactly `{id, what}` and that the fixture title and body never reach `realtime.messages`.
- No title, body, record id, person or count is sent.
- `person_hint` and the trigger functions are owner-only, security definer, with `search_path` set (tested). The caller's `realtime.topic` is restored after `realtime.send` (tested).

## 2. Push subscriptions

**Theft or overwrite across people.**
- RLS on `push_subscriptions` is owner-only for select, insert and update, with `with check person_id = current_person_id()` (P1-T04). There is no delete policy.
- The renew step (`update … eq endpoint`) can only touch the person's own rows.
- When the endpoint belongs to someone else, renew updates 0 rows and the insert fails on the unique key (23505). The route returns 409 and nothing is taken over (`route.test.ts` "never takes over another person's endpoint").
- The person cannot move a row to someone else, because the update's with check pins `person_id`.

**The 409 oracle.** This is L1. The oracle only answers for an endpoint the caller already has. Push endpoints are long random capability URLs issued by the push service, so the oracle reveals almost nothing.

**Endpoint validation and SSRF.**
- The route requires https, no username or password, at most 1000 characters, and base64url keys.
- The route does not check the push-service host. The table has no check either, and a signed-in person can insert or update their own row with any endpoint directly through PostgREST, bypassing the route.
- The real control is in the sender. `_shared/webpush.ts` `endpointAllowed` requires https, port 443 or none, no credentials, and a host in `PUSH_HOSTS` (FCM, Mozilla, Apple, WNS) or a subdomain of one. Any other endpoint is treated as gone and expired and is never fetched.
- So there is no SSRF today. The defence has one layer; see M2.

**Keys.**
- `p256dh` and `auth` are stored as given.
- They are masked in audit images (`audit.secret_columns()`, 05_audit and 03_rls_platform).
- The route never logs, and answers carry no database text.
- The VAPID public key comes from `NEXT_PUBLIC_VAPID_PUBLIC_KEY`. No private key is in `web/`.
- `git grep` for `service_role`, `sk_live`, `EAAG`, `ya29.`, `AIza` and `-----BEGIN` in `web/` finds only the existing guard test in imports.

## 3. Notification reads and writes

**Writes go only to the person's own rows, through the user's client.**
- `data.ts` uses the browser client only.
- There is no service_role and no `createAdminClient` anywhere in `web/src/components/notifications` or `api/push` (G-05).
- RLS: `notifications_select` and `notifications_update` require `recipient_id = current_person_id()`, and `notifications_insert` is `with check (false)`.
- The column grant allows only `read_at`, `seen_at`, `done_at` and `snoozed_until` to be updated (07_threads and 14_cron, pinned in rls/01_grants).
- `markAllSeen` and `markAllRead` have no recipient filter and rely on RLS for their scope. That is correct, and the policy holds.

**link_path and link_query.**
- These rows are written only by `threads.notify` and the 14_cron digest, never by a browser.
- `threads.notify` drops recipients who cannot read the record (`person_sees`).
- On top of that, `notificationHref`:
  - keeps a path only if it starts with `/` and not `//`, with no backslash or control characters;
  - drops a query that has `#` or control characters.
- Because an accepted value always starts with `/`, `javascript:` and `https:` cannot get through.
- The only sink is a Next `<Link href>` in UpdateWindow. Mutant 1 shows the unit test guards the `//` rule.
- The bell takes `msg=` out of link_query with a uuid-shaped regex and passes it on only as a scroll target.

## 4. Service worker and web push handler

**Scope and handlers.**
- `/sw.js` is registered with scope `/`.
- It has no fetch handler and no cache, so it cannot serve stale or poisoned pages.
- It handles only `push` and `notificationclick`.

**What the lock screen shows.**
- It shows `data.title`, cut to 120 characters, or "Kiganto OS". It never shows a body.
- The title is the notification title from `threads.notify`, which only goes to people who can read the record.
- So nothing restricted from the recipient is shown. The record label is still visible on a lock screen; see L5.

**What a click opens.**
- `safePath` accepts only a same-origin path: a leading `/`, not `//`, no backslash or control characters, parsed against `self.location.origin`, with the origin compared.
- Anything else becomes `/`.
- The click focuses or navigates a same-origin window, or opens one.
- Dispatch also passes the URL through its own `safePath`.

## 5. XSS in the bell, Inbox, toasts, hints and settings

- All text (titles, bodies, names, user agents) is rendered as React text.
- There is no `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `window.open`, `_blank` or `srcDoc` in `components/notifications`.
- Hints are never rendered.
- Message search uses `ilikePattern`, which escapes `%`, `_` and `\` and is passed to `.ilike()`, not into an `.or()` string.
- The only `.or()` strings use a server-side ISO timestamp.

## Builder decisions

| # | Decision | Security view |
|---|---|---|
| 1 | Unsubscribe and forget set only `expired_at` | Agree. It follows G-02, and dispatch skips expired rows. Rows keep their keys, which are masked in audit. |
| 2 | An endpoint of another person returns 409 | Agree. Taking it over would let one person redirect another's pushes. The oracle is L1. |
| 3 | Remark hints go to participants only | Agree. This is the least exposure. See L4 for participants who lost access. |
| 4 | The bell closes on a path change | No security impact. |
| 5 | Details remounts the chat pane | No security impact. Each mount reads through RLS. |
| 6 | `favicon.ico` is the icon | No security impact. |
| 7 | The e2e uses `e2e11.*` people | Agree. The builder reports cleanup to 0 rows. The spec uses no service key. |
| 8 | No sidebar unread dot (moved to P1-T19) | No security impact. |

## Findings

### M1 (Medium): the push subscription can outlive the person's session on a shared browser

**Where.**
- `NotificationsProvider.tsx` calls `forgetBrowserPush()` only from a capture listener on `submit` of a form whose action is `SIGNOUT_PATH`.
- This covers the UserMenu, MobileNav and SignOutButton forms.

**Not covered.**
- A session that ends without that click: idle or refresh-token expiry, a session revoked by the session check or ban check, the browser closed and reopened later, or sign-out from `/no-access`, which is outside AppShell and so has no provider.
- The call also races the navigation. It awaits `getRegistration` and `getSubscription` before the keepalive POST. When the POST lands after the sign-out cookie is cleared, it gets 401. Only `subscription.unsubscribe()` then saves the case, through dispatch's 404 or 410.

**Effect on a shared browser.**
- When person A's subscription survives and person B signs in on the same browser:
  - the browser keeps showing A's push titles, which include record labels A may see and B may not;
  - B's Settings says "This device gets push notifications", because `getSubscription()` finds A's subscription;
  - B pressing Turn on reuses that subscription and gets 409, so B never gets pushes on that device.
- This weakens a defence; it is not a direct exploit. It needs a shared device, and push is off until a VAPID key is set.

**Fix (any one of these closes it).**
- (a) Store `person_id` with the subscription in the browser, in IndexedDB or as a query or `data` field the SW sees. On each app load, if the signed-in person differs from the stored owner, run `unsubscribe()` and subscribe again.
- (b) In `/auth/signout` on the server, mark expired every row whose endpoint the client sent in the same POST, before clearing the cookie.
- (c) At minimum, in `pushState()` treat "a subscription exists but the server does not list it for me" as `off`, and on Turn on run `unsubscribe()` and subscribe again when the server answers 409. The unsubscribe also kills A's endpoint at the push service.

### M2 (Medium): push endpoints are validated in only one layer

**Where.**
- Table `push_subscriptions` has no check on `endpoint` (00_core_schema).
- Owner insert and update are allowed through PostgREST, so a person can store `https://anything/…` without the route.
- The route itself checks only https.

**Today.**
- Dispatch's `endpointAllowed` (host allowlist, https, port 443, no credentials) refuses such rows before any fetch, so there is no SSRF.
- But that is the only barrier. If the allowlist is ever loosened, or another sender reads `push_subscriptions`, the function would POST to internal or arbitrary https hosts with a VAPID JWT.

**Fix.**
- Add a CHECK on `push_subscriptions.endpoint`: https, a length limit, and ideally the same host suffix list.
- Mirror `PUSH_HOSTS` in the route's zod refine.
- Optionally make the endpoint column read-only after insert.
- A CHECK is a schema change, so it goes through `spec/spec.py` and a new migration.

### L1 (Low): the 409 answer is an endpoint existence oracle
- It confirms only an endpoint the caller already knows, and push endpoints are unguessable.
- Accept it, or answer 200 `off` without saying why, if a uniform answer is preferred.

### L2 (Low): the body is read before the size check
- `await request.text()` buffers the whole body, and only then is it compared with 4 KiB.
- Only signed-in, same-origin callers get this far.
- Fix: reject on `content-length > 4096` first, or read the stream with a cap.

### L3 (Low): no live forged-join e2e
- pgTAP pins the policy, and Q10 pins that the app joins only its own person topic.
- Neither shows the real Realtime server refusing `person:<other>`.
- Fix: in `n-inbox.spec.ts`, join `person:<another fixture id>` with the signed-in token and expect a channel error, or no `phx_reply` ok, and no delivery after a notification is inserted for that person.

### L4 (Low): remark hints reach participants who lost access
- `hint_thread_messages_insert` and `hint_threads_update` send to every `thread_participants` row.
- A person moved off a brand still gets "remarks changed" pings, which leak only timing.
- Fix (optional): filter with `threads.person_sees`, or accept it as content-free.

### L5 (Low, by design): lock-screen titles
- The push shows the notification title, for example a record label.
- The recipient may read the record, but a locked phone shows the title to anyone nearby.
- Fix (optional, a product decision): a "hide details on lock screen" setting that sends a generic title for chosen kinds, such as HR.

## Mutants (4)

| # | Mutant (one line, applied inside a rolled-back transaction or restored file) | Result |
|---|---|---|
| 1 | `notificationHref`: drop `\|\| path.startsWith("//")` | Killed. `model.test.ts` "keeps paths on this site only" failed: `expected '//evil.test' to be '/'`. Restored with `git checkout`. |
| 2 | `can_join_person_topic`: `return v_me is not null` (no uuid comparison) | Killed. 2 of 28 failed: #9 "Esha may not join person:<Isha>" and #10 "the Business Head may not join person:<Esha>". |
| 3 | Add `person_topic_insert` on `realtime.messages`, an insert policy with `can_join_person_topic(realtime.topic())` | Killed. 2 of 28 failed: #4 (policy shape) and #15 "Esha cannot send on her own channel". |
| 4 | `hint_thread_messages_insert`: hint every person, not only participants (with a stand-in `realtime.send` so section C runs on kdb) | Killed. 1 of 28 failed: #28 "Esha (a participant) gets a remarks hint; Lokesh (not in it) gets none". |

**Control.** The same test file with only the stand-in `realtime.send` (inserting into kdb's `realtime.messages`, run as supabase_admin because only it may create in schema `realtime`) passed 28/28. Section C really ran, so the hint checks (payload keys `{id, what}`, no fixture text, the right recipients, the restored topic) pass on kdb as well as in CI. Mutants 2 to 4 each ran in one transaction that was rolled back.

## Gates run (where each result came from)

- **kdb** (`kdb-t11s`, fresh `up` of f76606b, 34 migrations), `kdb.sh all` (timeout 2400 s):
  ```
  FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
  not ok 10 - sign-out: the session's refresh tokens went with it
  kdb summary: files=58 tests=5013 failed_files=1
  ```
  The only failure is the known stand-in gap, session_check #10. `notifications/01_person_channel.test.sql` passed 28/28. After the run: `kdb.sh down t11s` printed "removed kdb-t11s", and the mutant scratch files were deleted.
- **local web:** `vitest run src/components/notifications/model.test.ts`, used for mutant 1 only. The full web gates are QA's.
- No local e2e, per the speed rules. CI on f76606b is green, per the coordinator.

**Result.** There are no High findings. M1 and M2 should be fixed before push goes live, which is when a VAPID key is set: M1 in this task or in a short follow-up, and M2 with a spec and migration change. The Low findings are optional.

PASS

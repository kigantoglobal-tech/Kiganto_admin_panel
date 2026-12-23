# P1-T12 security review (dispatch, digest, cron, email, push, WhatsApp mock)

Reviewer: security-reviewer. Worktree `admin_panel-p1-t12`, branch p1-t12, head a8cfbd0. I made no commits and changed no code; this file is the only one I wrote.

Scope: `git diff 734940a 9bcc73b` (round 1) plus 537eeb7 (round 1b). That covers `supabase/functions/{_shared,dispatch,digest}`, `supabase/migrations/20261223130000_14_cron.sql`, `supabase/config.jsonc` (verify_jwt), `supabase/tests/delivery/*` and the CI steps. I also read: AGENT_RULES.md, `.claude/agents/security-reviewer.md`, CLAUDE.md, `P1-T12-build.md` (including Round 1b), docs/03 §6 and docs/08 (Email and WhatsApp), and `threads.notify` and `threads.record_facts` in 07_threads, which produce the titles and links.

## Result

No High findings. There is 1 Medium, 5 Low and several Info items.

## How I probed

I used the shared DB under the lock, from 12:11:36Z to 12:14:32Z:
- `supabase db reset` from this worktree (head a8cfbd0), exit 0, "Finished supabase db reset on branch p1-t12";
- then one probe script, run as postgres with `set local role` per probe. Every write was rolled back.

After the run there were 0 `kiganto-*` jobs, 0 `kiganto_*` Vault secrets and 0 pg_net queue rows. The probe file was removed from the container and the lock was released. I used no scratch container. I ran no Deno and no live calls.

Key probe output (real):

```
P1  public.dispatch_claim / dispatch_report / digest_claim: anon=false authenticated=false service_role=true
    delivery.* (19 functions): anon=false authenticated=false service_role=false
    private.call_edge_function: proacl {postgres=X/postgres}
    private.schedule_kiganto_jobs: proacl {postgres=X/postgres,service_role=X/postgres}
P2  schema usage: delivery none; vault service_role only; cron none; net anon/authenticated/service_role = t
P3  vault.decrypted_secrets select: anon=false authenticated=false service_role=true
    net.http_request_queue select:  anon=true authenticated=true service_role=true
P4  notifications: table UPDATE for authenticated = f; updatable cols = seen_at,read_at,done_at,snoozed_until
    (table INSERT = t, but the policy notifications_insert is WITH CHECK (false), so RLS refuses it; this predates the task)
P5  push_subscriptions.expired_at updatable by authenticated (own rows) = t
P7  as authenticated: dispatch_claim, dispatch_report, digest_claim, schedule_kiganto_jobs,
    call_edge_function, delivery.claim -> all refused 42501
P8  as service_role: schedule_kiganto_jobs() -> refused 55000; after set_config('app.environment','staging',true)
    -> "scheduled 4 jobs"; commands: select private.call_edge_function('dispatch'|'digest'),
    select threads.auto_resolve(), select count(*) from public.revoke_exited_sessions() (no secret, no URL); rolled back
P9  with fixture Vault secrets: call_edge_function queues POST https://example.invalid/functions/v1/dispatch,
    headers contain x-cron-secret, timeout 60000; "authenticated CAN read net.http_request_queue";
    "authenticated cannot read vault.decrypted_secrets"; service_role can read both; rolled back
P10 every new security definer function has a search_path ending in pg_temp (0 rows missing)
P11 owner of all new functions: postgres
```

I also checked how URLs resolve, under Node:

```
"/\t/evil.example" -> new URL(p, origin) = https://evil.example/   | deepLink (origin + p) = https://os.kigantoglobal.test//evil.example
```

## Findings

### Medium

**M-1. Users can make the system send a large volume of email and push to other people.** Nothing in dispatch, or in the notify paths it amplifies, caps volume per recipient or per actor.

Any signed-in user who can see a record can:
- **Mention many people in one message.** Each mention creates a `remark_mention` (high, `if_unread`), which is emailed after 30 clock minutes.
- **Raise escalations again and again.** Each one creates a `remark_escalation`, which is critical:
  - email at once;
  - push that ignores quiet hours;
  - WhatsApp once P3 turns it on.

  No `group_key` is set, so each escalation is a separate notification.

The consequences:
- With Gmail (Q-03 option B), the mailbox allows about 2,000 messages a day. A few such messages could use up the quota, and then every email fails for the rest of the day, critical ones included (`http_403_rate` or 429, retried, then `failed`).
- Escalations can be used to push people at night.

The rows are audited (actor_id), so this is an insider defence gap, not an external exploit.

Fix: in `delivery.plan`, cap outward sends per recipient per hour, for example 20 emails. Beyond the cap, mark the channel `rate_limited` or fold it into the digest. Also give escalations a per-thread `group_key`, and add a per-message mention cap in threads (a P1-T09 follow-up).

### Low

**L-1. The cron secret passes through `net.http_request_queue`, which anon and authenticated can SELECT** (P2, P3, P9).
- pg_net stores the `x-cron-secret` header in the queue row until its worker sends the request, usually under a second.
- The grants are Supabase's pg_net defaults.
- The `net` schema is not exposed through PostgREST (`api.schemas` is public and graphql_public), so no API path reaches it today.
- `vault.decrypted_secrets` itself is correctly closed to anon and authenticated.

Fix: in a migration, `revoke select on net.http_request_queue, net._http_response from anon, authenticated;` (or revoke usage on schema net), and pin it in `rls/01_grants`.

**L-2. The 55000 refusal in `private.schedule_kiganto_jobs()` is a safety guard, not a security boundary** (P8).
- Anyone who may execute the function can run `set_config('app.environment','staging',true)` first and schedule the jobs.
- Only postgres and service_role can execute it, and `private` is not exposed through the API, so the impact is nil today.

Fix: drop the `grant execute ... to service_role`, so only postgres can run it. Describe the environment check as a guard in the comment.

**L-3. The send-time recheck only tests `auth_hooks.person_has_access`, that is, exited or `exit_on` passed.**
- The build report says "exited or locked-out", but an auth-banned person who has not exited still gets push and email.
- Record visibility is not rechecked at send time. For push and email titles this costs nothing new: the recipient keeps the in-app row, and notify checked `person_sees`.
- `delivery.digest_items` is different. It lists the `record_label` of every open thread assigned to the person, every day, with no visibility check. On restricted record types (`person`, `leave_requests`, `hr_requests`, `performance_reviews`), being a participant does not widen visibility (docs/03 §2). So a person who has lost access to such a record keeps receiving its label in the digest.

Fix: treat `auth.users.banned_until > now()` as `no_access` in `delivery.plan` and `digest_claim`. In `digest_items`, filter thread rows with `threads.person_sees(p_person, t.record_type, t.record_id, t.page_key)`.

**L-4. The push URL guard `safePath` lets control characters through.**
- `"/\t/evil.example"` passes `safePath`, but resolves to `https://evil.example/` once a service worker does `new URL(url, origin)` (node check above).
- The email `deepLink` is safe: it prepends the APP_URL origin, so the host stays.
- Today every `link_path` starts with a fixed system prefix (`/brands/`, `/tasks/`, `/sales/`, page links), so this cannot be exploited now. It would matter if a path ever became free text, such as alert `link_path` from a later rule.

Fix: reject `/[\u0000- \\]/` and a leading `//` in `safePath` and `deepLink`. The future service worker should also check `url.origin === self.location.origin`.

**L-5. `private.call_edge_function` accepts an `http://` functions URL.** A misconfigured Vault value would send the cron secret in clear text.

Fix: require `^https://`, allowing http only for a local host such as `kong` or `127.0.0.1` if tests need it.

### Info (checked, no action needed)

- **verify_jwt = false and the cron check (`_shared/auth.ts`).**
  - The request is refused unless it is a POST (405) carrying the header (401).
  - An unset secret, or one under 32 characters, refuses every caller (fails closed).
  - The compare is constant-time: SHA-256 of both values, then an XOR over 32 bytes.
  - The secret is never logged; the logs hold counts only.
  - The request body is never read. A caller holding the secret can only run early what SQL already considers due, and cannot change the recipient, channel, provider or content.
  - Nit: `index.ts` returns 500 `not_configured` before the auth check when SUPABASE_URL or the service key is missing. That reveals nothing sensitive.
- **Vault and cron.**
  - `kiganto_functions_url` and `kiganto_cron_secret` are read inside the owner-only `call_edge_function` at run time.
  - The `cron.job.command` values hold no secret or URL (P8, and `01_cron` checks the regex).
  - Vault is readable only by postgres and service_role (Supabase default), not by anon or authenticated (P3, P9).
  - The `cron` schema has no usage for API roles.
- **Service role inside the functions.** It is used only for the three RPCs: `dispatch_claim`, `dispatch_report` and `digest_claim`.
  - `dispatch_report` is safe against bad input. A report changes nothing unless the channel is still `sending` with the same attempt and no `*_sent_at`. `detail` is limited to `[a-z0-9_:.-]` and 60 characters.
  - `gone` expiry is limited to the recipient's own subscriptions.
  - The `delivery` schema has no usage for any API role (P2).
- **Header and body injection.**
  - Gmail: the To header must be one plain address (no display name) matching the regex. CR, LF or NUL is refused (`bad_address`). The Subject is RFC 2047 base64 words, and both bodies are base64, so no boundary can be injected. The Message-ID and boundary are built from a key sanitised to `[A-Za-z0-9._-]`. From comes from the operator's secret.
  - Resend: the request is JSON (`to: [addr]`).
  - The titles carry the actor name and the record label only. The `body` preview (message text) is never placed in an email or push.
  - HTML: `escapeHtml` is applied to the greeting, the title, the digest labels and every href. Text parts go through `oneLine`.
  - Links are always the APP_URL origin plus a path, falling back to `/inbox`.
- **Push payload.** It is `{title, url}` only, encrypted with RFC 8291.
  - Endpoints must be https on an allowlisted push-service host (an SSRF guard).
  - The VAPID private key is imported non-extractable.
  - Subscriptions are taken only from the recipient's own unexpired rows.
  - A user can clear `expired_at` on their own subscription (P5). That is harmless: the next push 410s and expires it again.
- **Gmail OAuth.** The refresh token and access token are kept in memory only.
  - The token-call error code is echoed only if it matches `^[a-z_]{1,40}$` (`token_invalid_grant`).
  - Response bodies are never logged or stored.
  - The scope is `gmail.send` only, and the build does not ask for `gmail.readonly`.
  - The Resend key appears only in the Authorization header.
- **WhatsApp and LIVE_CALLS.**
  - WhatsApp is always `createMockWhatsAppSender()`; no input reaches a live sender.
  - Live adapters need `LIVE_CALLS=1` from the environment plus every secret of the channel.
  - The CI `deno test` runs without `--allow-net`.
  - Operational note: a mock send stamps the channel `sent` (`mock`), so a staging environment without LIVE_CALLS marks everything delivered.
- **Grants on notifications.** Authenticated can update only `read_at`, `seen_at`, `done_at` and `snoozed_until` (P4), so a recipient cannot forge delivery state. There are no new grants to anon. The only new grants to authenticated are those column grants. The new grants to service_role are the three RPCs and `schedule_kiganto_jobs` (L-2).
- **search_path.** Every new security definer function sets one that ends in `pg_temp`, and all are owned by postgres (P10, P11).
- **Secret scan of the diff.** `git diff 734940a 537eeb7 -- supabase spec .github` grepped for `service_role_key|sk_live|re_...|EAAG|ya29.|AIza|-----BEGIN|1//0...`: no matches.

## One-line fixes

| ID | Fix |
|---|---|
| M-1 | Cap outward sends per recipient per hour in `delivery.plan` (over the cap: `rate_limited` or the digest); give escalations a per-thread group_key; cap mentions per message |
| L-1 | `revoke select on net.http_request_queue, net._http_response from anon, authenticated;` and pin it in 01_grants |
| L-2 | Drop service_role execute on `private.schedule_kiganto_jobs()`, so only postgres can run it |
| L-3 | Treat banned auth users as `no_access`; filter digest thread items with `threads.person_sees` |
| L-4 | Reject control characters and backslashes in `safePath` and `deepLink`; the service worker checks the origin |
| L-5 | Require `https://` for `kiganto_functions_url` |

PASS

## Round 2

Scope: `git diff 5cba01f 76b9a47` and the "## Round 2" section of P1-T12-build.md. The diff covers:
- 14_cron: provider_off, the send caps, `can_receive`, the person_sees filters in the digest, the digest mute, the https functions URL, and `schedule_kiganto_jobs` limited to postgres;
- the new `14b_send_caps` (the mention cap trigger and escalation grouping);
- config.ts, render.ts (`isPlainPath`), and the dispatch and digest handlers.

I made no commits and changed no code. I appended this section only.

### How I probed

I took one lock period on the shared DB, from 14:03:33Z to 14:06:30Z:
- `supabase db reset` from this worktree at head 76b9a47: exit 0, "Finished supabase db reset on branch p1-t12";
- then one probe script, run as postgres with `set local role` per probe.

The fixtures were 14 fictional people, `b7000000-...`, each with a push device. Everything ran in one transaction that was rolled back. After the run there were 0 `kiganto-*` jobs. The probe file was removed from the container and the lock was released.

The probes call `delivery.claim(<fixed IST time>, 500, array['push','email'])` the way dispatch does, then report every claimed send as a mock success. Real output:

```
S1 one actor (p12) raises 10 critical escalations on 10 distinct threads (distinct groups) to p01
   claimed: email 5, push 5; the other 5: rate_limited/rate_limited
S2 10 minutes later, a system critical (alert_raised, actor null) to p01
   claimed: 0 rows; alert_raised push skipped/rate_limited, email skipped/rate_limited
S2b p12 sends 25 high remark_mention to p02; another actor (p11) sends 1; claim at +31.5 min
   p12: email 20, push 25; p11: push 1, email rate_limited
S3 p14 sends 6 critical to each of 11 people (66 items)
   claimed: email 55, push 55 (5 per recipient); 11 rate_limited
S4 trigger thread_messages_mention_cap enabled (O); notifications_10_group_escalations present;
   authenticated UPDATE on thread_messages.mentions = f (INSERT = t, through the guard and the cap)
   (the seed has no thread_messages, so the 21-mention update itself was not exercised here;
    04_caps_and_providers covers it, and its mutant fails)
S5 execute: dispatch_claim(text[],int), dispatch_report, digest_claim -> service_role only;
   delivery.* (new caps, can_receive, digest_muted, claim, report), private.call_edge_function,
   schedule_kiganto_jobs, cap_message_mentions, group_escalations -> anon, authenticated and service_role all false
S6 as authenticated: dispatch_claim and dispatch_report refused 42501; public.dispatch_claim(integer) no longer exists
S7 strict delivery.report on 3 claimed emails, with providers mock, web_push and gmail:
   sent/gmail stamped 1; provider_off/provider_off unstamped 2; 0 sync_runs rows
S8 call_edge_function: http:// refused (null), https:/// refused (null), https://host queued
S9 service_role with set_config('app.environment','staging') -> schedule_kiganto_jobs refused 42501
```

### Previous findings

| ID | Status | Evidence |
|---|---|---|
| M-1 send volume | **Fixed** (with residuals, see M-2 and L-6) | S1 to S3; mutants in the build report |
| L-1 secret in the pg_net queue | **Accepted as Low** (see below) | Builder: the PUBLIC grant is supabase_admin's, so a migration cannot revoke it |
| L-2 schedule guard | **Fixed** | S5, S9: postgres only |
| L-3 send-time recheck | **Fixed** | `can_receive` (access rule plus Auth ban) in plan and in digest_claim, for new digests and retries; `person_sees` on both digest thread sections and on held_back; tests and the ban mutant |
| L-4 link guard | **Fixed** | `isPlainPath` rejects a leading `//`, backslashes, `\u0000-\u001f` and `\u007f`. The URL parser strips only ASCII tab and newline inside a string (and C0 or space at the ends, which the leading `/` excludes), so no remaining character can leave the origin. Used by both `safePath` and `deepLink` |
| L-5 https functions URL | **Fixed** | S8 |

### Can the M-1 caps be got around?

- **Many short threads: no.** Each thread gets its own `escalation:<thread>` group, so the group rule does not stop them, but the per-recipient caps do: 5 critical, or 20 email and 30 push, per hour (S1, S3). The per-actor cap (60 email, 120 push, 10 WhatsApp an hour) bounds the total.
- **Edits that add mentions: no.**
  - Authenticated users can update only `body` and `removed_at` on thread_messages (S4).
  - The after-update trigger fires only on `removed_at` and never notifies.
  - The 14b trigger also caps `update of mentions` for every role.
- **Another role: no.**
  - The caps are in `delivery.plan`, whatever role caused the notification.
  - The mention trigger fires for every role, including the owner and the service role. Only `session_replication_role = replica` would skip it, and that needs a superuser.
  - The actor is the message author, which P1-T09's guard enforces.
  - Today `threads.notify` is the only writer of notifications.
- **Two runs at once:** the caps count `sending` rows, which are visible once the other run commits its claim. Overlapping runs (skip locked) could each claim up to the cap, so at worst twice the cap for a single minute. Negligible.

### New and residual findings

#### Medium

**M-2. One user can use up the shared critical allowance, which suppresses genuine critical alerts to the same person.**
- The critical allowance (5 an hour) and the normal recipient cap (20 email an hour) count everything a person received, whoever caused it.
- S2 shows the effect. A user who raises 5 escalations to the founder within an hour turns the next real critical item off for push and email: here a system `alert_raised` with no actor, `rate_limited` on both. Other people's escalations to that person are suppressed too.
- The items stay in-app and in the next digest. But the outward delivery of critical alerts, which docs/03 §6 promises ("push, ignores quiet hours; email at once"), can be switched off for a chosen target, hour after hour, by one insider.
- The caps introduced this in round 2: in round 1, critical items always went out.
- It is not High: it exposes no data, the actor is recorded on every row, and the in-app alert, bell and toast still arrive.
- S2b shows the same effect for normal items: p11's one mention email was `rate_limited` because p12 had filled p02's hour.

Fix:
- Count the critical allowance and the recipient cap per (recipient, actor) for items with an actor. That is `recent_to(..., p_actor)`, adding `and m.actor_id is not distinct from p_actor` when the row has an actor.
- Exempt items with no actor (the alert engine and system kinds) from the user-caused counts, or give them a separate, higher ceiling.
- Keep the per-actor cap as it is.

#### Low

**L-6. One actor can still use a large share of the Gmail daily quota.**
- The per-actor cap is hourly only: 60 emails an hour, so in theory 1,440 a day, against a Workspace limit of about 2,000 a day per mailbox. The critical allowance does not lower this, because one actor can spread items across many recipients.
- Two users acting together, or one actor plus normal traffic, could use up the mailbox. It is slow and leaves a trail on every row (actor_id), so it is Low.

Fix: add a daily per-actor email cap (for example 200 a day), or a mailbox budget that keeps room for critical items. Revisit when Q-03 is answered: Resend's limits differ.

**L-7. A configuration gap stops sends for good, critical ones included, and the function stays quiet about it.**
- If production runs dispatch while LIVE_CALLS, an https APP_URL or a channel's secrets are missing (a cold start during secret rotation, a typo), every send due on that channel becomes `provider_off` permanently. That includes critical escalations and alerts. That day's digest is also not written.
- The design is intentional (no late bursts), and only someone with the service role or the deploy can cause it. But today nothing warns: the function logs only counts.
- On the question you asked: only service_role can execute `dispatch_claim(p_channels, ...)` (S5, S6), so no user can mark rows `provider_off` to suppress someone's email. The edge function is the only caller, and with the service key it could already change anything.

Fix:
- Make dispatch and digest log a warning, and write one `sync_runs` row, when a run has fewer live channels than expected. For example, compare against an `EXPECTED_CHANNELS` secret, or treat an empty list on production as an error.
- Optionally leave critical items `waiting` instead of `provider_off`, for a short grace period.

#### Info

- **The strict `dispatch_report` is correct (S7).**
  - A success is stamped only when `provider` names a live provider of the channel: push `web_push`, email `gmail` or `resend`. WhatsApp has none until P3.
  - A mock success, or a provider from the wrong channel, becomes `provider_off`, unstamped and with no sync_runs row.
  - The provider string must match `^[a-z_]{1,20}$` before it is used as the detail.
  - The value is self-reported by a service-role caller, which is the trust boundary in any case.
  - The provider is now also the detail on success, which shows who sent it.
- **The digest's new `held_back` section** lists notification titles the recipient can already read in-app. Thread items are filtered by `person_sees`.
- **TypeScript:**
  - config.ts no longer imports the mocks; a channel without a live provider is null.
  - APP_URL must be https with no user or password.
  - `EMAIL_PROVIDER=mock` now means off.
  - WhatsApp is always null, so no input can make it live.

### L-1: do I agree?

Yes, keep it Low and accept it.
- Schema `net` is not in `api.schemas` (public and graphql_public).
- pg_graphql only reflects schemas on the request's search_path.
- A queued row lives for under a second.
- `vault.decrypted_secrets` stays closed to anon and authenticated.
- The signed, short-lived token (`x-cron-ts` plus an HMAC) moving to P1-T07 is the right long-term fix. It also removes the long-lived secret from the queue, from `net._http_response` timing, and from any future log of that table.

### Hosted-side steps that need the user (staging, then production)

1. **Dashboard → Settings → API → Exposed schemas:** confirm the list is exactly `public` and `graphql_public`. L-1 depends on `net`, `vault`, `cron`, `private` and `delivery` never being exposed.
2. **Set every function secret before scheduling the jobs:** `LIVE_CALLS=1`, an https `APP_URL`, `EMAIL_PROVIDER` with its secrets, `VAPID_*`, `CRON_SECRET`. Then set the Vault values `kiganto_functions_url` (https) and `kiganto_cron_secret`. Only then run `select private.schedule_kiganto_jobs();` as postgres. Anything that falls due before the secrets exist becomes `provider_off` for good (L-7).
3. **Rotate `CRON_SECRET` and Vault `kiganto_cron_secret` together.** The same value is also used by revoke-sessions. In between, calls get 401 and nothing is sent; nothing is lost, because 401 happens before any claim.
4. **Check that `alter database postgres set app.environment = 'staging'` works for the hosted `postgres` role (P1-T23).** If it does not, the jobs cannot be scheduled through the guard.
5. **Gmail (if Q-03 is B):** the mailbox, a Workspace-internal consent screen, the scope `gmail.send` only, SPF, DKIM and DMARC, as in the build report. Also watch the mailbox's daily sending total in its first week (L-6).

### One-line fixes (round 2)

| ID | Fix |
|---|---|
| M-2 | Count the critical allowance and the recipient cap per (recipient, actor); exempt items with no actor from user-caused counts |
| L-6 | Add a daily per-actor email cap, or a mailbox budget that keeps room for critical items |
| L-7 | Warn and write a sync_runs row when a production run has fewer live channels than expected; consider a grace period for critical items |

No High findings.

PASS

## Round 3

This round was a combined QA and security re-check. The QA side is in P1-T12-qa.md "## Round 3".

**Scope:**
- `git diff a180f5f 65f9db9`: 14_cron's plan, claim, report, held_back, mark_held_back, note_provider_off and digest_claim; the new column `held_back_digest_id`; the dispatch and digest handlers.
- Head db7d862, which is that commit merged with p1-foundation. The merge touches nothing in this task.

I changed no code. I appended this section only.

**Environment:**
- every database result is from my private kdb (`kdb-t12qa3`), probe file `delivery/qa_p1t12_r3_probes.test.sql`, 67/67;
- `kdb.sh all` on a fresh up: `kdb summary: files=58 tests=5052 failed_files=1` (17:58:46Z-18:19:38Z); the one failure is `auth/session_check` #10 only, the known stand-in gap (40/41).

### Previous findings

| ID | Status | Evidence |
|---|---|---|
| M-2: one user starves another's critical alerts | **Fixed** | See below |
| L-6: no daily actor cap | **Fixed** | `actor_daily_cap` 600/300/30 over a rolling 24 h. Boundary probes: push 600th sent, 601st actor_limited; WhatsApp 30th claimed, 31st actor_limited. 300 emails a day per actor is 15% of a ~2,000/day Workspace mailbox |
| L-7: a configuration gap is silent | **Fixed** | See below |
| L-1: pg_net queue | Unchanged, accepted, routed to P1-T07 | - |

**M-2 in detail:**
- The recipient cap and the critical allowance are counted per (recipient, actor).
- Every recipient also has a ceiling over everything (60/40/10).
- Items with no actor that are critical return `send` before every cap.
- Re-running the round 2 probes:
  - S1/S2: 5 escalations from one user, then a system `alert_raised`. It is now sent on push and email; in round 2 it was rate_limited on both.
  - S2b: another user's email gets through.
  - S3: 5 per (recipient, actor).
- Mutants M1 (every critical exempt) and M2 (no actor filter) are both killed.

**L-7 in detail:**
- One `sync_runs` row (status failed) per (channel, job) per hour; later runs in the hour update it.
- A WARNING goes to the database log on the first row of the hour.
- The handlers log a warning when push or email is off.
- Critical items wait 30 minutes (in practice up to 31, with the one-minute recheck) before provider_off.
- The note carries no ids, titles or addresses (probe).

### Can a user forge a "system" item to skip the caps? No.

The exemption keys on `actor_id is null and priority = 'critical'`, so I checked every way such a row can come to exist:
- **Direct insert** by an authenticated user is refused (42501). The policy `notifications_insert` is `with check (false)`.
  - (Info) Authenticated still holds a table-level INSERT privilege from before this task. Revoking it would make RLS the second layer instead of the only one.
- **Update.** Only `read_at`, `seen_at`, `done_at` and `snoozed_until` are granted (column privileges checked). Clearing `actor_id`, raising `priority`, or writing `held_back_digest_id` or any delivery column is refused (42501).
- **Functions that insert.** `pg_proc` has exactly two: `threads.notify` and `delivery.digest_claim`. Both are owner only (`has_function_privilege` false for anon, authenticated and service_role), and a call from an authenticated user is refused (42501).
- **Callers of `threads.notify`** (07_threads):
  - Message-trigger notifications pass `new.author_id`, and return early unless `current_person_id()` is the author.
  - Thread-update notifications pass `current_person_id()`, which is the signed-in person.
  - A null actor therefore comes only from system paths: `auto_resolve`, which sends `remark_resolved`, a low-priority kind; future callers such as the P1-T13 alert engine; and the service role.
  - `remark_escalation`, the only critical kind a user can cause today, always carries the user.

**`digest_claim(p_email_live)`:**
- Execute is held by service_role only (anon and authenticated false, and an authenticated call is refused with 42501). `delivery.digest_claim` is owner only. A null is treated as false.
- With `false`, the digests due now are written in-app as `provider_off`, so that day's emails are not sent. Their held-back items are not marked, so they wait for the next sent digest.
- Only the edge function's service key can do this, and that key can already change any row. Nothing new is exposed.
- The realistic risk is a misconfigured deploy, which is the L-7 case. It now leaves a sync_runs row and a warning.

**`held_back_digest_id`:**
- It is written only by `delivery.mark_held_back` (owner, inside `digest_claim`). It is a self foreign key to the recipient's own digest.
- The recipient can read it through their own notifications (select policy and Realtime). It is an id of their own digest, so nothing leaks.
- Even if a user could write it, the only effect would be hiding their own held-back items from their own digest.

**Report path (D4):**
- The strict report counts a success only for push with `web_push`, or email with `gmail` or `resend`, using exact, null-safe comparisons.
- A JSON array provider, a padded value, a wrong case, an empty value, a missing channel, a padded channel or `ok: null` never stamps.
- The trust boundary is unchanged: the result is self-reported by the service-role caller.

### New and residual findings

#### Low

**L-8. The ceiling also counts criticals that come from users, so two users together can delay a third person's escalation for an hour.**
- The order in `delivery.plan` is: system critical exempt, then the group rule, then the recipient ceiling (everything), then the per-pair allowance.
- So when two users each send 30 pushes to a recipient within an hour (each within their own pair cap), every other user's critical escalation push to that recipient is `rate_limited` for the rest of the hour.
- Probe: at the push ceiling, a user's critical escalation push was rate_limited while a system critical went out.
- The email goes unless the email ceiling (20 + 20 from the same two users) is also full.
- Mitigations:
  - it needs two cooperating insiders;
  - every row carries `actor_id`;
  - the escalation is still in-app and goes in the next digest;
  - system alerts are unaffected, which was the M-2 concern.
- Fix (optional): leave criticals that have an actor out of the ceiling check, since they already have their own allowance of 5 per pair. Alternatively, count the ceiling only for non-critical items.

#### Info

- **System critical items are uncapped by design.** The only bound is the caller: the P1-T13 alert engine should keep one open episode per `dedupe_key` (G-16), so a user who enters data that trips a rule cannot fan out unbounded critical pushes. I recommend checking this in the P1-T13 review. Any future caller of `threads.notify` with a null actor and a critical priority inherits the exemption.
- **Concurrent runs.** Two runs at once could each insert a `provider_off` sync_runs row in the same hour, because `for update` on no row locks nothing. This is cosmetic.
- **WhatsApp.** As the builder notes, once WhatsApp opt-ins exist before a provider does, every opted-in critical writes a whatsapp provider_off note each hour. That is expected noise until P3.

### Hosted-side steps (unchanged from round 2, plus one)

- As in round 2: confirm the exposed schemas, set all function secrets before scheduling, rotate CRON_SECRET together with Vault, check `app.environment`, and set up Gmail if Q-03 is B.
- New: after a deploy or a secret rotation, check the Admin `sync_runs` list for `provider_off:` rows. Critical items wait 30 minutes; everything else due in the gap is recorded provider_off and is not sent later, by design.

No High or Medium findings.

PASS

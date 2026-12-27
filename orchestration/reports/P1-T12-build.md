# P1-T12 build report, round 1

Worktree `admin_panel-p1-t12`, branch p1-t12 from p1-t09 at 734940a. No commit made.

## Changed files

| Path | Status | Notes |
|---|---|---|
| `supabase/migrations/20261223130000_14_cron.sql` | new (902 lines) | Sections A to F, described below |
| `supabase/functions/_shared/{auth,retry,http,base64url,webpush,email,gmail,whatsapp,render,config}.ts`, `deno.json` | new | Code shared by dispatch and digest |
| `supabase/functions/_shared/{webpush,email,gmail,render,kinds}.test.ts` | new | 26 tests (8 of them Gmail) |
| `supabase/functions/dispatch/{index,handler,handler.test}.ts`, `deno.json` | new | 11 tests |
| `supabase/functions/digest/{index,handler,handler.test}.ts`, `deno.json` | new | 5 tests |
| `supabase/tests/delivery/01_cron.test.sql` (23), `02_dispatch.test.sql` (48), `03_digest.test.sql` (24) | new | pgTAP |
| `spec/spec.py` | modified, **outside the write paths** (G-03 route) | Enum `delivery_state`; provider value `web_push`; 12 notification delivery columns; `push_subscriptions.expired_at`; the digest unique index; the notification-kinds SQL generator |
| `spec/notification_kinds.sql`, `supabase/tests/schema/01_notification_kinds.test.sql` | new, generated | The kinds list as SQL, plus its pin test |
| `spec/schema.json`, `spec/schema.sql`, `docs/05-data-model.generated.md`, `docs/06-role-data-sheets-and-kpis.generated.md`, `supabase/tests/schema/00_spec_columns.test.sql` | regenerated | `python spec/spec.py` |
| `supabase/config.jsonc` | modified, **outside the write paths** | `dispatch` and `digest` set to `verify_jwt: false`, like revoke-sessions |
| `.github/workflows/ci.yml` | modified, **outside the write paths** (the brief asked for it) | 3 steps in the `functions` job: `_shared`, dispatch, digest |
| `orchestration/reports/P1-T12-build.md` | new | This file |

## What was done (short)

**The split.** SQL decides and the edge functions only send. `delivery.claim` picks which channel of which notification goes now, holds it, or skips it, and leases what it hands out. The function formats the message, sends it through an adapter, and reports the result. `delivery.report` stamps the result or schedules a retry. All three of the function's RPCs are service_role only.

**The migration, `20261223130000_14_cron.sql`:**

- **A.** `create extension if not exists pg_cron` and `pg_net`.

- **B. Schema**, all through spec.py:
  - enum `delivery_state` (waiting, sending, sent, skipped, failed);
  - `provider` gains the value `web_push`;
  - `notifications.{push,email,whatsapp}_{state,attempts,next_at,detail}`;
  - `push_subscriptions.expired_at`;
  - a unique `(recipient_id, group_key) where kind = 'digest'` index, so there is only one digest a day;
  - a partial index on the open rows;
  - `revoke update on notifications from authenticated; grant update (read_at, seen_at, done_at, snoozed_until)`.

  The last two statements are the same ones P1-T09 round 2 has in 07_threads. My base (round 1) still had table-level UPDATE, so a recipient could have set their own `email_sent_at`. I repeat the statements so this branch is safe on its own; they are idempotent after the merge.

- **C. Schema `delivery`**, executable by the owner only:
  - `threads.notification_kinds()` and `delivery.kind_channels()`, inserted verbatim from the generated `spec/notification_kinds.sql`;
  - constants: 4 tries, backoff 1, 4 and 16 minutes, a 5-minute lease, a 24-hour horizon, a 3-hour digest window;
  - settings readers: quiet hours, email delay and digest time, each taken from person_settings, else settings, else the default;
  - `plan`, `claim`, `report`, `log_failure`;
  - `digest_items`, `digest_title`, `digest_claim`.

- **D. Public RPCs** for service_role: `dispatch_claim(limit)`, `dispatch_report(results, job)` and `digest_claim(limit)`. They are security definer, with `search_path` ending in `pg_temp`.

- **E. `private.call_edge_function(name)`.**
  - It accepts only `dispatch` and `digest`.
  - It reads the Vault secrets `kiganto_functions_url` and `kiganto_cron_secret` when it runs, and posts with `net.http_post` and the `x-cron-secret` header.
  - With no secrets, or with a secret under 32 characters or a URL that is not http(s), it raises a notice and sends nothing. That is the case locally and in CI.
  - It is executable by the owner only.

- **F. pg_cron jobs.** No secret or URL appears in the migration text.

  | Job | Schedule | Command |
  |---|---|---|
  | `kiganto-dispatch` | `* * * * *` | `select private.call_edge_function('dispatch')` |
  | `kiganto-digest` | `*/15 * * * *` | `select private.call_edge_function('digest')`. Per-person digest time, 09:00 by default |
  | `kiganto-threads-auto-resolve` | `7 * * * *` | `select threads.auto_resolve()` (P1-T09) |
  | `kiganto-revoke-exited-sessions` | `32 * * * *` | `select count(*) from public.revoke_exited_sessions()` (P1-T06; :32 UTC is 00:02 IST at midnight) |

  The alert engine and the other scheduled jobs (P1-T13 and later) add their own jobs.

**Dispatch rules (docs/03 §6, docs/02 N11 and N12).**

- **Channels.** Per kind, from `kind_channels()`, generated from the spec's notification kinds. Preferences can switch a channel off (`muted`), but critical kinds ignore preferences and quiet hours.
- **Push.** Skipped if no active subscription (`no_device`).
- **Email.**

  | Mode | What happens |
  |---|---|
  | `now` | Sent at once |
  | `if_unread` | Waits 30 minutes, then sent only if still unread. The 30 minutes are working minutes through `work.add_working_hours` for normal priority, and clock minutes for high (N12) |
  | `digest` | Left to the morning digest (`digest_only`) |
  | `none` | Not emailed |
  | `by_severity` | Treated as critical |

  The email delay comes from person_settings, else settings, else 30, clamped to 0..1440.
- **WhatsApp.** Critical only, and only for people who opted in with a work phone. It is a mock until P3.
- **Quiet hours** (21:00 to 08:00 IST, TODO(Q-40)) hold normal and high push and WhatsApp until they end (N11).
- **Other holds and skips:**
  - a snoozed notification is held until the snooze ends;
  - a read one is skipped (`read`);
  - an older one in a group is replaced (`grouped`);
  - one more than 24 hours past its due time expires (`expired`);
  - an exited or locked-out person gets nothing (`no_access`);
  - the digest notification's email belongs to `digest`.

**Idempotency, retries and the cap.**

- A claim sets `*_state = 'sending'`, adds 1 to `*_attempts`, and leases the channel for 5 minutes (`for update skip locked`).
- A report is applied only if the state is still `sending`, the attempt matches and `*_sent_at` is null. A stamped channel can never be claimed or stamped again.
- A retryable failure waits 1, 4 and then 16 minutes. After 4 tries the channel is `failed` and gets one `sync_runs` row with a short code and no personal data. A lease that runs out on the last try also fails (`no_result`), rather than risking a second send.
- Email also carries the key `notification-<id>-email` (or `digest-<id>-email`):
  - Resend gets it as `Idempotency-Key`;
  - Gmail has no such key, so it becomes the `Message-ID` `<notification-<id>-email@<sender domain>>`.
- Push carries a `Topic` header, so a repeated push replaces the earlier one on the device.

**Adapters.**

- **Web push.** RFC 8291 aes128gcm with a VAPID ES256 JWT (RFC 8292). It uses WebCrypto only, so there is no new dependency.
  - The test checks the RFC 8291 Appendix A vector byte for byte.
  - The payload is `{title, url}` only.
  - Endpoints must be https on a known push-service host (an SSRF guard).
  - When the push service answers 404 or 410, the subscription gets `expired_at` and is never used again. It is not deleted (G-17).
- **Email.** An `EmailProvider` interface with three adapters, chosen by the function secret `EMAIL_PROVIDER=gmail|resend|mock`. If it is unset or holds anything else, the mock is used.
  - **Gmail** (`_shared/gmail.ts`, Q-03 option B, the one the user leans towards). It sends from one dedicated Workspace mailbox with that mailbox's OAuth refresh token, with no domain-wide delegation and the scope `gmail.send` only.
    - It exchanges the refresh token at `https://oauth2.googleapis.com/token` and keeps the access token in memory until 60 s before it expires. Parallel sends share a single refresh. The provider is built once per isolate, so the token is reused across cron runs.
    - It sends with `POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send` and `{raw}`. `raw` is a base64url RFC 2822 message:
      - From, To, a Subject in RFC 2047 UTF-8 words, Date, Message-ID, `Auto-Submitted: auto-generated`;
      - a multipart/alternative body with the text and HTML parts, both holding the deep link.

      The sender and recipient must each be one plain address, and a CR/LF anywhere is refused (`bad_address`), so no header can be injected.
    - A 401 on send drops the cached token and tries once more with a fresh one; a second 401 fails.
    - These outcomes are retried through the same SQL backoff and cap (1, 4, 16 minutes; 4 tries): 429, 5xx, Gmail's 403 rate-limit reasons (`http_403_rate`), timeouts and network errors.
    - If Google refuses the refresh token, the send fails at once (`token_invalid_grant`); Google's 5xx and 429 on the token call retry.
    - Tokens and response bodies are never logged or returned; details are short codes only.
    - **Bounces:** TODO(Q-03). The hook is `BounceReader` and `notificationIdFromMessageId()` in gmail.ts. A later reader with the extra scope `gmail.readonly` would map mailer-daemon reports back to notifications through the deterministic Message-ID. Nothing asks for that scope now.
  - **Resend** (`POST https://api.resend.com/emails`, Q-03 option A).
  - **A mock**, which records and sends nothing.

  The function reports which provider answered (`provider` in the report entry). `delivery.log_failure` uses it for `sync_runs.provider` (`gmail` or `resend`). A lease that runs out with no report has no provider and is logged as `resend` (TODO(Q-03)).

  The message holds the title, a deep link and the footer "Replying to this email is not supported. Open Kiganto OS to reply." It has no message preview, fee or personal data (docs/08).
- **WhatsApp.** A mock only (TODO(Q-27), P3-T09).
- **Choosing real or mock** (`config.ts`). The real adapters are used only when `LIVE_CALLS=1` **and** all of that channel's secrets are set. For email, `EMAIL_PROVIDER` must also name the adapter. Otherwise the mocks are used; a mock send is stamped `sent` with detail `mock`.
- **Outside calls.** Every one has a 15 s timeout. A failed send is retried by the next cron run, up to the cap. The report RPC is retried in-process, 3 retries with backoff.
- **Caller check.** Callers without the cron secret get 401 (constant-time compare), and anything that is not a POST gets 405.

**The digest (docs/03 §6).**

- **When:** at the person's `digest_time` (person_settings, else settings, else 09:00), on a working day (`work.is_working_day`), within 3 hours of that time, at most once a day.
- **To whom:** only people with access and a work email who have something waiting.
- **Contents:**
  - remarks waiting for them, overdue ones flagged;
  - remarks they raised that are waiting for their check;
  - their overdue tasks;
  - their open alerts, shown as rule name and record title, never the alert detail;
  - work waiting for their review.

  Each section lists up to 10 items plus a count.
- **Output:** one `digest` notification (the in-app record) and one email. The email uses the same claim, report, retry and cap rules.

## Commands run and real output

SQL drafts and full-suite runs were done in a private scratch container: postgres:17.12.0.009, `--rm`, no published port, random password never printed. All migrations and seeds were applied, using the same stubs as the P1-T09 scratch.

```
$ ./rebuild.sh
migrations ok
seeds ok

$ ./t.sh supabase/tests/delivery/*.sql supabase/tests/schema/01_notification_kinds.test.sql
== 01_cron.test.sql: plan 1..23, 23 run, 0 failed
== 02_dispatch.test.sql: plan 1..47, 47 run, 0 failed   (before the Gmail change; 48 now, see the shared run)
== 03_digest.test.sql: plan 1..24, 24 run, 0 failed
== 01_notification_kinds.test.sql: plan 1..3, 3 run, 0 failed
```

The first runs failed, and every failure was fixed before the results above:

- `only` was used as a parameter name; it is reserved.
- The order of two blocks let a lease run out before the idempotency checks.
- The digest check at 09:15 came after its 5-minute lease had expired.
- The column-privilege check failed on the base's table-level UPDATE, which led to the grant described in section B.

Existing suites on the same scratch DB with my migration applied. The machine was shared with about ten other scratch containers. One unbounded run was cut by my 1500 s timeout, so it was resumed per folder.

```
auth:     auth_hook 172/172, ban_check 29/29, session_check 40/41
helpers:  00_search_path 9/9, 01_identity 45/45, 02_working_time 39/39, qa_p1t02_probes 46/46
rls:      00_rls_guard 2/2, 01_grants 30/30, 02_policy_shape 16/16, 03_policy_shape_t04 42/42, 10_org 98/98,
          11_clients 31/31, 12_catalogue 54/54, 13_sales 60/60, 14_billing 15/15, 15_work 78/78, 16_agency 78/78,
          17_studio 13/13, 18_tech 22/22, 19_insight 22/22, 20_management 30/30, 21_people 83/83,
          22_collab 52/52, 23_platform 49/49
schema:   00_spec_columns 2492/2492, 01_notification_kinds 3/3
seed:     seed_shape 24/24
triggers: audit 90/90, audit_hardening 55/55, qa_p1t05_probes 32/32
threads:  01_shape 27/27, 03_policies 32/32, 04_notify 32/32, 05_status 29/29, 06_attachments_realtime 20/20,
          08_claims 15/15, 09_sessions 9/9
```

- **The one scratch failure is in the stub, not my migration.** It is `session_check` #10, "sign-out: the session's refresh tokens went with it" (have 1, want 0). The scratch stand-in for `auth.refresh_tokens` has no foreign key at all (`pg_constraint` shows none), while real GoTrue has `refresh_tokens_session_id_fkey ... on delete cascade`.
- **Not run on scratch:** `threads/02_visibility` and `07_badges`. Under the machine's load, one matrix query in 02_visibility ran for 18 minutes before I cancelled it.
- The scratch container `p1t12-scratch` was removed afterwards (`docker rm -f p1t12-scratch`).

Edge functions. Deno is not installed (AGENT_RULES), so the tests ran under Node 26 with the Deno shim (`Deno.test`, `readTextFile`, `readDir`; `@std/assert` mapped to node:assert). CI runs real `deno check` and `deno test`.

```
$ (supabase/functions/_shared) node deno-shim/run.mjs . email.test.ts gmail.test.ts kinds.test.ts render.test.ts webpush.test.ts
26 passed, 0 failed (26 tests)
$ (supabase/functions/dispatch) node deno-shim/run.mjs . handler.test.ts
11 passed, 0 failed (11 tests)
$ (supabase/functions/digest) node deno-shim/run.mjs . handler.test.ts
5 passed, 0 failed (5 tests)
$ tsc -p tsconfig.json   # strict, noUnusedLocals/Parameters, Deno declarations, supabase-js types, 21 files
tsc exit 0
```

Spec check:

```
$ python spec/spec.py
ok: 113 tables, 1573 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2492 schema tests
```

A second run leaves no further diff: the git status below is the same before and after it.

Web gates. `web/` is unchanged; `pnpm install --frozen-lockfile` was run in this worktree first.

```
== typecheck exit 0
== lint exit 0
== format:check exit 0
== test exit 0
 Test Files  20 passed (20)
      Tests  411 passed (411)
```

Shared local stack (`supabase_db_kiganto-os`), under the DB lock. The coordinator's process change of 2026-12-23 moved the full suite to GitHub CI, so this run covers the files my change affects plus the shape-pinning files. It ran after the Gmail change.

```
lock taken 11:26:40Z
reset start 11:26:41Z head 734940a
reset exit 0 11:27:44Z
{"version":"","message":"Reset local database.","target":{"kind":"local","host":"127.0.0.1","port":54322}}
test start 11:27:44Z
$ supabase test db supabase/tests/delivery supabase/tests/schema/00_spec_columns.test.sql supabase/tests/schema/01_notification_kinds.test.sql supabase/tests/rls/01_grants.test.sql supabase/tests/rls/02_policy_shape.test.sql supabase/tests/rls/03_policy_shape_t04.test.sql supabase/tests/rls/22_collab.test.sql supabase/tests/helpers/00_search_path.test.sql supabase/tests/threads/01_shape.test.sql supabase/tests/threads/04_notify.test.sql
psql:.../delivery/01_cron.test.sql:31: NOTICE:  call_edge_function(dispatch): Vault secrets kiganto_functions_url and kiganto_cron_secret are not set; nothing sent
psql:.../delivery/01_cron.test.sql:50: NOTICE:  call_edge_function(dispatch): Vault secrets kiganto_functions_url and kiganto_cron_secret are not set; nothing sent
psql:.../delivery/01_cron.test.sql:53: NOTICE:  call_edge_function(dispatch): Vault secrets kiganto_functions_url and kiganto_cron_secret are not set; nothing sent
.../supabase/tests/delivery/01_cron.test.sql .............. ok
.../supabase/tests/delivery/02_dispatch.test.sql .......... ok
.../supabase/tests/delivery/03_digest.test.sql ............ ok
.../supabase/tests/schema/00_spec_columns.test.sql ........ ok
.../supabase/tests/schema/01_notification_kinds.test.sql .. ok
.../supabase/tests/rls/01_grants.test.sql ................. ok
.../supabase/tests/rls/02_policy_shape.test.sql ........... ok
.../supabase/tests/rls/03_policy_shape_t04.test.sql ....... ok
.../supabase/tests/rls/22_collab.test.sql ................. ok
.../supabase/tests/helpers/00_search_path.test.sql ........ ok
.../supabase/tests/threads/01_shape.test.sql .............. ok
.../supabase/tests/threads/04_notify.test.sql ............. ok
All tests successful.
Files=12, Tests=2798, 14 wallclock secs ( 0.70 usr  0.16 sys +  0.41 cusr  0.42 csys =  1.69 CPU)
Result: PASS
test exit 0 11:28:02Z
released
```

The notices on lines 50 and 53 come from the short-secret and bad-URL cases, where the secret fails its check. The wording "not set" covers every case where nothing is sent.

Why these files:

| Files | Reason |
|---|---|
| delivery/* | The new tests |
| schema/00_spec_columns, schema/01_notification_kinds | Spec columns, and the kinds pin |
| rls/01_grants, 02_policy_shape, 03_policy_shape_t04 | Shape pins |
| rls/22_collab | The notifications update matrix (the column grant) |
| helpers/00_search_path | New definer functions |
| threads/01_shape | `threads.notification_kinds()` is redefined |
| threads/04_notify | Notifications |

After this reset, the shared local stack has the 4 `kiganto-*` pg_cron jobs active. dispatch and digest send nothing there: there are no Vault secrets, and the jobs only post a notice. The hourly auto-resolve and the exit sweep do run against the seed. The next `supabase db reset` from another worktree without this migration removes them.

`git status --short`:

```
 M .github/workflows/ci.yml
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/config.jsonc
 M supabase/tests/schema/00_spec_columns.test.sql
?? orchestration/reports/P1-T12-build.md
?? spec/notification_kinds.sql
?? supabase/functions/_shared/
?? supabase/functions/digest/
?? supabase/functions/dispatch/
?? supabase/migrations/20261223130000_14_cron.sql
?? supabase/tests/delivery/
?? supabase/tests/schema/01_notification_kinds.test.sql
```

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| N11: quiet hours hold a normal push; critical goes at once | `02_dispatch` 1 to 7. At 22:31 IST only the critical escalation is claimed (push and email). The normal push gets `push_next_at` 08:00 IST and is claimed at 08:00, not at 07:59 |
| N12: email only if unread after the delay | `02_dispatch` 8 to 12 and 19 to 20. Email is due 10:30 for a 10:00 notification. At 10:30 the unread one is claimed; the one read at 10:15 is skipped (`read`). A normal one at 18:20 is due at 09:50 the next working day; a high one is due at 18:50 (clock minutes) |
| A stamped notification is never sent twice (dispatch twice) | SQL: `02_dispatch` 13 to 18. The report applies once, a repeated report changes nothing, the stamp keeps its first time, and claims run again then and a day later return nothing. Also test 7 (the next run claims nothing) and 33 to 35 (lease). TS: `dispatch twice: …` in `dispatch/handler.test.ts` (one push, one email; the second run claims 0, sends 0). Digest: `03_digest` 7 to 14 and `digest twice` in `digest/handler.test.ts` |
| Retries with backoff and a cap | `02_dispatch` 21 to 35. Waits of 1, 4 and 16 minutes, a late report of an old try is ignored, `failed` after 4 tries with one `sync_runs` row, never claimed again. On the last try, a lease that runs out gives `failed/no_result` |
| Cron migration covered by db tests | `01_cron`: both extensions; the 4 jobs (name, schedule, command, active, owner); no secret or URL in any command; the job commands run; no Vault secret means no request; with fixture secrets (rolled back), a pg_net request to `<url>/digest` with the secret header and a 60 s timeout; a short secret or a non-http URL is refused; only `dispatch` and `digest` can be called; the grants; `search_path` |
| spec.py generates the kinds list; the pin test reads it | `spec.py` writes `spec/notification_kinds.sql` and `supabase/tests/schema/01_notification_kinds.test.sql` from the same `NOTIFICATION_KINDS`. The migration holds that text verbatim between BEGIN and END markers. `_shared/kinds.test.ts` reads the generated file and the migrations, and checks that the newest migration defining each kind function contains it exactly (28 kinds). The pgTAP pin test compares both SQL functions with the list as generated |
| No real email or push from tests or locally; no network in tests | Tests inject fake `fetch` and mocks. `config.ts` uses the real adapters only with `LIVE_CALLS=1` and all secrets set. `call_edge_function` sends nothing without Vault secrets, and the 01_cron fixture request is rolled back before pg_net's worker can see it |
| Full `supabase test db` on a fresh reset is green | Changed by the coordinator's process change of 2026-12-23: the full suite now runs in GitHub CI at merge. Locally: a fresh `supabase db reset` from this worktree, then the affected and shape-pinning files (shared run above). Every other file also ran on scratch (above), apart from threads 02_visibility and 07_badges |
| Spec check shows no diff | See above |
| Web gates unaffected | See above |

## TODO(Q-xx) defaults used

- **Q-03 (email provider).** Both options are built behind `EmailProvider`, and `EMAIL_PROVIDER` picks one. The default is the mock.
  - When Q-03 is answered, drop the adapter that is not chosen and set the SQL fallback provider to match.
  - Gmail bounce reading (`gmail.readonly`) is left for later, as a TODO(Q-03) hook.
- **Q-40 (quiet hours).** 21:00 to 08:00 IST when neither person_settings nor settings has a value.
- **Q-27 (WhatsApp).** A mock sender only, until P3-T09.

## What the human must configure (staging, then production)

No real secret is in the repository, this report or the chat. Values below are placeholders.

1. **Email provider (Q-03).** All values below are **Supabase Edge Function secrets** (Dashboard → Edge Functions → Secrets, or `supabase secrets set`), not Vault and not `web/`.
   - **Gmail (option B, leaning):**
     - Create the Workspace mailbox `notifications@kigantoglobal.com`, used only for this.
     - In a Google Cloud project, enable the Gmail API and create an OAuth client (type Web application). If the consent screen is Internal, the token does not expire after 7 days.
     - Sign in once as the mailbox and grant only `https://www.googleapis.com/auth/gmail.send` (offline access) to get a refresh token. The OAuth Playground with your own client works.
     - Check SPF, DKIM and DMARC for kigantoglobal.com in the Workspace admin console.
     - Secrets:
       - `EMAIL_PROVIDER=gmail`;
       - `EMAIL_FROM=Kiganto OS <notifications@kigantoglobal.com>` (it must be that mailbox);
       - `GMAIL_CLIENT_ID`;
       - `GMAIL_CLIENT_SECRET`;
       - `GMAIL_REFRESH_TOKEN`.
     - If the mailbox password changes or the grant is revoked, sends fail with `token_invalid_grant` in `notifications.email_detail` and `sync_runs`; issue a new refresh token.
   - **Resend (option A):**
     - Verify the sending domain in Resend (SPF, DKIM, DMARC).
     - Secrets: `EMAIL_PROVIDER=resend`, `EMAIL_FROM`, `RESEND_API_KEY`.
   - Replies to the sending address are not read (the footer says so).
2. **Web push (VAPID).** Generate one P-256 key pair per environment; never share one between staging and production.
   - Set these function secrets:
     - `VAPID_PUBLIC_KEY` (base64url, 65-byte uncompressed point);
     - `VAPID_PRIVATE_KEY` (base64url, 32-byte scalar);
     - `VAPID_SUBJECT` (`mailto:` an admin address, or an https URL).
   - The public key is also needed by the web app's subscribe flow (a later frontend task).
3. **Other function secrets:**
   - `APP_URL`, the web app origin, for example `https://os.kigantoglobal.com`; it is used for the links in emails and pushes;
   - `CRON_SECRET`, a random value of at least 32 characters;
   - `LIVE_CALLS=1`, only where real sends are wanted. Without it, everything is mocked and stamped `mock`.
4. **Vault secrets** (SQL editor, or Dashboard → Vault):
   - `kiganto_functions_url` = `https://<project-ref>.supabase.co/functions/v1`;
   - `kiganto_cron_secret` = the same value as `CRON_SECRET`.

   Until both exist, the dispatch and digest jobs run every minute and every 15 minutes but send nothing. A notice is logged.
5. **Deploy the functions** `dispatch` and `digest` with `verify_jwt = false`. `supabase/config.jsonc` already says so; the functions check the cron header themselves.
6. **Schedule the cron jobs** (round 1b). Do this once per environment, after `alter database postgres set app.environment = 'staging'` (P1-T23) or `'production'`: `select private.schedule_kiganto_jobs();`. It returns 4 and is safe to repeat. If app.environment was already set when the migration ran, the migration has done it.

## Decisions and notes for review

1. **Gone push subscriptions are expired, not deleted.** docs/03 says "deleted", but G-17 forbids deletes, so the row gets `expired_at` and is never used again. docs/03 could be reworded.
2. **At-least-once delivery.** A run that dies after sending but before reporting may send again once the 5-minute lease runs out (tries 2 to 4).
   - Resend drops the duplicate email (Idempotency-Key, 24 h).
   - **Gmail cannot drop it.** A Gmail send that times out after Google accepted it, or a run that dies before reporting, can deliver the email twice. The two copies have the same Message-ID, so mail clients show them as one thread, but they are still two emails. This is the main trade-off of option B.
   - A repeated push replaces the first on the device (Topic). WhatsApp will need the same care in P3.
   - On the last try, an expired lease fails rather than resends.
3. **The digest does not re-run record visibility.** It lists only items assigned to, owned by, raised by or to be reviewed by the person. It does not add a `threads.person_sees` call site.
4. **Preferences.** `pref.email = true` on a kind whose email mode is `none` or `digest` turns it into `if_unread`. `false` mutes the channel. Critical kinds ignore preferences.
5. **Delivery column writes are visible over Realtime.** The UPDATEs reach the recipient through the existing `supabase_realtime` publication (11_realtime); this is harmless (their own rows). notifications has no audit trigger, only `_stamp_actor`, so claims and reports add no audit_log rows.
6. **The column grant repeats P1-T09 round 2** (section B). The merge needs no change; both are idempotent.
7. **`web/src/types/database.ts` is not regenerated.** It is a P1-T08 path. The new columns and RPCs are server-only, and the web gates pass without them. Regenerate when P1-T08 or the next frontend task touches the file.
8. **New dependencies:** none. Web push uses WebCrypto, the Gmail adapter uses plain fetch with no Google client library, and `@supabase/supabase-js` 2.120.1 is the version web/ uses.
9. **Gmail rate limits.** The Workspace sending limit is about 2,000 messages a day per mailbox. Dispatch sends at most 100 a minute with 8 in parallel. If Gmail answers 429 or a 403 rate-limit reason, the send waits through the normal backoff.

## Anything outside the write paths that is needed

- `spec/spec.py` and its generated files: schema changes must go through spec.py (G-03), and the brief asked for the kinds generator.
- `supabase/config.jsonc`: `verify_jwt: false` for the two cron-called functions.
- `.github/workflows/ci.yml`: the brief asked for the CI steps.
- `web/src/types/database.ts`: not touched; see note 7.

## Round 1b

The coordinator committed round 1 as 9bcc73b. This round's changes are not committed.

### 1. Cron jobs only on staging and production

The hourly auto-resolve and the exited-sessions sweep change seed data, so they must not run on the shared local stack or in CI.

- **The migration.** `14_cron` section F now creates `private.schedule_kiganto_jobs()` and schedules the 4 `kiganto-*` jobs only when `current_setting('app.environment', true)` is `staging` or `production`. Anywhere else, it schedules nothing and raises this NOTICE:

  `kiganto cron jobs not scheduled: app.environment is <value> (only staging or production run them). On staging: select private.schedule_kiganto_jobs();`

  It also unschedules any `kiganto-*` jobs that the round-1 migration left on a stack.
- **`private.schedule_kiganto_jobs()`** is idempotent: `cron.schedule` with a name replaces that job and keeps its id. It returns the number of `kiganto-*` jobs, and it refuses with SQLSTATE 55000 unless app.environment is staging or production. It is security definer with `search_path = pg_catalog, public, pg_temp`, and only postgres and service_role can execute it. The staging deploy step is in "What the human must configure", item 6.
- **`01_cron` now has 31 assertions.**
  - On the local stack, nothing is scheduled, and the function is refused (55000) and schedules nothing.
  - With `set_config('app.environment', 'staging', true)` inside the test transaction:
    - the first call returns 4;
    - the second call also returns 4, with the same job ids, so there are no duplicates;
    - the names, schedules, commands and owner are as before, and no command contains a secret or URL.
  - The setting is cleared again, and everything is rolled back.
  - The grants assertion covers `schedule_kiganto_jobs`: anon false, authenticated false, service_role true. It is also covered by the `search_path` check.
- **The shared stack.** When I took the lock, `cron.job` did not exist: a reset from another worktree had already dropped pg_cron, and with it the round-1 jobs. I reset again from this worktree anyway, and the count of `kiganto-*` jobs afterwards is in the run below.

Shared stack, under the DB lock:

```
lock taken 12:00:30Z
reset start 12:00:31Z head 9bcc73b
reset exit 0 12:01:16Z
Resetting local database...
Finished supabase db reset on branch p1-t12.
test start 12:01:16Z
$ supabase test db supabase/tests/delivery supabase/tests/schema/01_notification_kinds.test.sql supabase/tests/rls/01_grants.test.sql supabase/tests/helpers/00_search_path.test.sql
psql:.../delivery/01_cron.test.sql:51: NOTICE:  call_edge_function(dispatch): Vault secrets kiganto_functions_url and kiganto_cron_secret are not set; nothing sent
psql:.../delivery/01_cron.test.sql:70: NOTICE:  call_edge_function(dispatch): Vault secrets kiganto_functions_url and kiganto_cron_secret are not set; nothing sent
psql:.../delivery/01_cron.test.sql:73: NOTICE:  call_edge_function(dispatch): Vault secrets kiganto_functions_url and kiganto_cron_secret are not set; nothing sent
.../supabase/tests/delivery/01_cron.test.sql .............. ok
.../supabase/tests/delivery/02_dispatch.test.sql .......... ok
.../supabase/tests/delivery/03_digest.test.sql ............ ok
.../supabase/tests/schema/01_notification_kinds.test.sql .. ok
.../supabase/tests/rls/01_grants.test.sql ................. ok
.../supabase/tests/helpers/00_search_path.test.sql ........ ok
All tests successful.
Files=6, Tests=145,  1 wallclock secs ( 0.09 usr  0.02 sys +  0.12 cusr  0.09 csys =  0.32 CPU)
Result: PASS
test exit 0 12:01:22Z
kiganto jobs after reset: 0
released
```

- `kiganto jobs after reset: 0` is `select count(*) from cron.job where jobname like 'kiganto-%'`, run after the tests; the tests roll back the jobs they schedule.
- The CLI does not print migration NOTICEs, so the migration's "not scheduled" notice is not in the reset log. The job count of 0 is the evidence for the local branch.
- The lock was released, and the shared stack now has no `kiganto-*` jobs.

`git status --short` (round 1b; round 1 is in 9bcc73b):

```
 M orchestration/reports/P1-T12-build.md
 M supabase/migrations/20261223130000_14_cron.sql
 M supabase/tests/delivery/01_cron.test.sql
```

### 2. Q-03: can a fixed Message-ID plus an `email_sent_at` check reduce Gmail duplicates?

**The `email_sent_at` check: no, it adds nothing.** The duplicate risk is the ambiguous case: Gmail accepted the message, but the answer never reached us (a timeout or network error after the request went out), or the run died before it reported.
- In that case `email_sent_at` is still null, exactly as when Gmail never got the message. Checking it before a retry cannot tell the two apart.
- The case it could catch, a send that was confirmed and stamped, is already safe. `delivery.claim` never claims a stamped channel, and `delivery.report` applies only while `email_sent_at is null` and the attempt matches (`02_dispatch` tests 13 to 18).

**The fixed Message-ID: it is already in place, but its effect cannot be proven here, so I added no code.**
- Every try of one notification carries the same `Message-ID: <notification-<id>-email@<sender domain>>`; digests use `digest-<id>-email`.
- Gmail mailboxes are commonly reported to collapse messages that share a Message-ID, and every recipient here is a Workspace mailbox. But neither of these is documented API behaviour that I can test offline (G-12):
  - that Gmail keeps a Message-ID supplied through `users.messages.send`;
  - that the receiving mailbox drops the second copy.

  Treat it as best effort; a staging check could confirm it (send the same notification twice and look at the recipient's inbox).

**What would actually remove the ambiguity.**
- Before a retry, look the Message-ID up in the sender's Sent mail: `users.messages.list` with `q=rfc822msgid:<id>`. If it is found, report the send as sent without sending again.
- That lookup needs `gmail.readonly` (the `gmail.metadata` scope does not allow `q`), which is the scope the user put off for bounce reading. So it belongs with the same TODO(Q-03): the `BounceReader` hook and `notificationIdFromMessageId()` in gmail.ts are the place for it.
- I did not implement it, because it would ask for a scope the user has not agreed to.
- Until then the duplicate window is small: only a Gmail send that times out after acceptance, or a run that dies within the 5-minute lease, can cause one, and on the last try a lost result fails rather than resending.

### Commands (round 1b)

TS (unchanged by this round), spec and web: unchanged since round 1. The migration and `01_cron` are the only files that changed, plus this report.


## Round 2

Inputs: `orchestration/reports/P1-T12-qa.md` (FAIL: D1-D3 and two test gaps) and `P1-T12-security.md` (PASS with M-1 and L-1 to L-5). QA's probe file `supabase/tests/delivery/qa_p1t12_probes.test.sql` is unchanged, and all 71 of its assertions pass. Nothing is committed.

### What changed

**D1: a channel with no live provider is never stamped.**
- New `delivery_state` value **`provider_off`**. It was added through `spec/spec.py` and `python spec/spec.py` (schema.json, schema.sql and docs/05 regenerated) and is in the `create type` of 14_cron. 14_cron is not on p1-foundation, so editing it is allowed.
- `delivery.claim(p_now, p_limit, p_live text[] default all channels)`.
  - When the plan says "send" on a channel that is not in `p_live`, the channel becomes `provider_off` with detail `provider_off` and `next_at` null.
  - It is never claimed and never stamped.
  - `provider_off` is final (claim skips it), so switching a provider on later never sends old items.
- `public.dispatch_claim(p_channels text[], p_limit int default 100)`.
  - The functions must say which channels are live. There is no default, and unknown names are dropped.
  - `dispatch_claim(int)` is gone.
- `delivery.report(..., p_strict boolean default false)`.
  - `public.dispatch_report`, the functions' only way in, calls it with strict on.
  - In strict mode a success counts only when the report names a live provider for its channel: push needs `web_push`; email needs `gmail` or `resend`; WhatsApp has none until P3 (TODO(Q-27)).
  - Any other success, a mock's included, becomes `provider_off`: no `*_sent_at` and no sync_runs row.
  - On success the provider becomes the detail (`sent/web_push`, `sent/resend`, `sent/gmail`), so a screen that says "emailed" can show who sent it.
  - No web screen reads the delivery columns yet (`grep` over web/src found none). Authenticated users can update only `read_at`, `seen_at`, `done_at` and `snoozed_until`, so a stamp can only come from a live provider's report.
- TypeScript:
  - `config.ts` no longer imports any mock. `channelsFromEnv` returns `null` for each channel without a live adapter. Live needs LIVE_CALLS=1, an **https** APP_URL and every secret of the channel; `EMAIL_PROVIDER=mock` now means off. WhatsApp is always null. `liveChannels()` lists the live channels.
  - The dispatch handler claims with those channels. With none, it still claims with `[]`, so whatever falls due is recorded as provider_off.
  - Every report carries `provider` (the adapter's name, `mock` in tests).
  - The digest handler claims nothing when email is off: no digest row and no send for that day.
  - The mocks remain, used only by tests that inject them.

**D2: digest preference.** `delivery.digest_muted(person)` checks `notification_preferences(kind 'digest').email is false`.
- `digest_claim` skips muted people for new digests.
- A retry of a muted person's digest is skipped with detail `muted`.
- QA's probe (Esha) passes.

**D3: types.** `web/src/types/database.ts` was regenerated with `supabase gen types typescript --local` after a reset from this worktree, and `pnpm test` was run in web (output below).

**M-1: send volume.** All caps are in `delivery.plan` (14_cron C2/C4) and count a rolling hour (sent in the last hour, or sending now).

| Cap | Push | Email | WhatsApp | Over the cap |
|---|---|---|---|---|
| Per recipient per hour | 30 | 20 | 5 | skipped, detail `rate_limited` |
| Critical items, per recipient per hour (instead of the cap above) | 5 | 5 | 5 | skipped, `rate_limited` |
| Per actor per hour, across all recipients | 120 | 60 | 10 | skipped, `actor_limited` |
| Per group (an escalation thread, a 10-minute reply group) | 1 | 1 | 1 | skipped, `grouped` |

- Capped items are skipped, not held, so they never go out later in a burst. They stay in-app.
- The next digest lists the unread ones from the last day in a new section, "Notifications held back (too many in an hour)" (`held_back`, at most 10 items).
- Critical items use only their own allowance, so a person over the normal cap still gets up to 5 critical items an hour.
- New migration **`20261223161000_14b_send_caps.sql`** sorts after `20261223150000_07c`:
  - **Mention cap:** the trigger `thread_messages_mention_cap` (BEFORE INSERT OR UPDATE OF mentions, every role, including the owner and imports). It counts distinct non-null mentions and raises 22023 "A message can mention up to 20 people" above 20. P1-T09's guard already limits signed-in inserts; this also covers other roles and updates.
    - The name is deliberately not numbered. `threads/01_shape` pins P1-T09's `_NN_` triggers, and a `_25_` name broke that pin on the first try, so I did not edit P1-T09's test.
    - Before-triggers fire in name order, so it still runs after `thread_messages_20_guard`.
    - It is pinned in my own test instead.
  - **Escalations grouped per thread:** the trigger `notifications_10_group_escalations` (BEFORE INSERT on notifications) gives `remark_escalation` rows without a group the key `escalation:<thread id>`.
    - The plan then lets only the newest of a run go out, and at most one per thread per channel per hour.
    - A second real escalation on the same thread within the hour is therefore in-app only. That is a deliberate trade: critical items still show in-app and in the inbox.
- New index `notifications_actor_created_idx (actor_id, created_at desc) where actor_id is not null`, for the actor count.

**Lows.**
- **L-1, blocked, not done.**
  - pg_net's tables carry `=arwdm/supabase_admin`, a grant to PUBLIC made by supabase_admin. Migrations run as `postgres`, which is neither a superuser nor the grantor.
  - So `revoke ... from anon, authenticated` and `revoke ... from public` change nothing. Postgres only warns "no privileges could be revoked".
  - Revoking postgres-granted usage on schema net from anon and authenticated would not help either, because PUBLIC keeps usage.
  - Hosted Supabase has the same roles, so no migration can make this fix. I removed the no-op revoke and did not pin it in 01_grants, because the pin would fail; 01_grants is unchanged. 14_cron section A explains why.
  - Two options for the coordinator and security. (a) Accept it: schema net is not exposed through the API, and a row stays in the queue for under a second. (b) Stop sending the long-lived secret: pg_cron sends `x-cron-ts` plus `x-cron-sig = HMAC-SHA256(secret, ts)`, and the function accepts it only within about 2 minutes. A replay can then only run early what is already due, which the security review rated harmless.
  - Not implemented: it changes the caller protocol, and the decision named the revoke.
- **L-2:** `private.schedule_kiganto_jobs()` is revoked from service_role, so only postgres can run it. The comment now calls the environment check a guard, not a boundary. 01_cron asserts `service_role=false`.
- **L-3:** `delivery.can_receive(person, now)` is the access rule plus "no Auth ban in force" (`auth.users.banned_until > now`). Plan and digest_claim use it, for new digests and retries. `digest_items` filters both thread sections with `threads.person_sees`, and the new held_back section checks it for thread items.
- **L-4:** the new `isPlainPath()` in render.ts is used by both `deepLink` and dispatch's `safePath`. It rejects a leading `//`, any backslash and any character in `\u0000-\u001f` or `\u007f`.
- **L-5:** `call_edge_function` requires `^https://<host>`. An `http://` URL or `https:///` sends nothing (a notice, then null). QA's `https://qa.functions.test` still passes.

**QA test gaps.**
- `sameSecret`: a new test searches for wrong secrets whose SHA-256 shares the first byte, and the first two bytes, with the right one's. Both are refused, so a first-byte-only compare fails the test.
- Push host suffix: `xfcm.googleapis.com`, `evilpush.apple.com`, `xnotify.windows.com` and `evil-push.services.mozilla.com` are refused, and a real subdomain is allowed.

**Docs:** docs/03 §6 "Delivery guarantees" now says push subscriptions that return 404 or 410 are marked expired (`expired_at`) and never deleted.

### Files (round 2)

```
 M docs/03-remarks-alerts-notifications.md
MM docs/05-data-model.generated.md
MM spec/schema.json
MM spec/schema.sql
MM spec/spec.py
 M supabase/functions/_shared/config.ts
 M supabase/functions/_shared/email.test.ts
 M supabase/functions/_shared/gmail.test.ts
 M supabase/functions/_shared/render.test.ts
 M supabase/functions/_shared/render.ts
 M supabase/functions/_shared/webpush.test.ts
 M supabase/functions/_shared/whatsapp.ts
 M supabase/functions/digest/handler.test.ts
 M supabase/functions/digest/handler.ts
 M supabase/functions/digest/index.ts
 M supabase/functions/dispatch/handler.test.ts
 M supabase/functions/dispatch/handler.ts
 M supabase/functions/dispatch/index.ts
 M supabase/migrations/20261223130000_14_cron.sql
 M supabase/tests/delivery/01_cron.test.sql
 M web/src/lib/enums.ts
MM web/src/types/database.ts
?? orchestration/reports/P1-T12-qa.md
?? supabase/migrations/20261223161000_14b_send_caps.sql
?? supabase/tests/delivery/04_caps_and_providers.test.sql
?? supabase/tests/delivery/qa_p1t12_probes.test.sql
(plus the staged merge of p1-foundation: `git diff --cached --stat` = 87 files changed, 12359 insertions(+), 131 deletions(-))
```

Changed outside the earlier write paths:
- `web/src/types/database.ts`, now in my write paths per the coordinator.
- `docs/03` (decision 7).
- **`web/src/lib/enums.ts`**, not in my write paths. `enums.test.ts` "cover every status-like enum" requires a tone for each value of every `*_state` enum, so I added `delivery_state` (waiting and sending: info; sent: ok; skipped and provider_off: neutral; failed: critical). Without it the web gate stays red, which is QA's D3.

`rls/01_grants.test.sql` is not changed (L-1 above). I did not edit `threads/01_shape` (see the trigger name above).

**Merge of p1-foundation (coordinator, mid-round).**
- `git merge --no-commit p1-foundation` was run and left staged. p1-foundation was b4b0886, which is 0a5843c plus one LOG.md line.
- Before merging I saved my changes as a patch. I restored spec.py and its three generated files to HEAD, because the merge touches them.
- Conflicts and how I resolved them:
  - `.github/workflows/ci.yml`: kept both sides, my dispatch, digest and _shared steps and foundation's import step.
  - `supabase/tests/schema/00_spec_columns.test.sql` and `docs/06-...generated.md` (both generated): resolved by running `python spec/spec.py` on the merged spec.
- The index holds the pure merge: merged spec, regenerated, without round 2. My round-2 spec patch was then reapplied in the working tree and regenerated: `ok: 113 tables, 1574 columns, 74 enums, ..., 2493 schema tests`.
- `web/src/types/database.ts` was regenerated after a reset of the merged tree, not hand-merged. Its diff from foundation's file is only the delivery columns, `expired_at` and the three RPCs.
- Migration order after the merge: `..._14_cron` (20261223130000) < `..._07c` (20261223150000) < **`..._14b_send_caps` (20261223161000)**.

### Commands and real output (round 2)

Scratch container `p1t12-scratch` (Supabase Postgres 17.12.0.009 with auth stubs; one container, removed with `docker rm -f` after use), used while the shared lock was held by another task:

```
== 04_caps_and_providers.test.sql: plan 1..39, 39 run, 0 failed
== 01_cron.test.sql: plan 1..33, 33 run, 0 failed
== qa_p1t12_probes.test.sql: plan 1..71, 71 run, 0 failed
threads/01_shape 27/0 failed, 02..09 all 0 failed; schema/00_spec_columns 2492/0; 01_notification_kinds 3/0;
rls/02 16/0, 03 42/0, 22 52/0, 23 49/0, 25 159/0, 01_grants 30/0; helpers/00_search_path 9/0;
triggers/audit 90/0, audit_hardening 55/0; delivery/02_dispatch 48/0, 03_digest 24/0
```

On the first scratch run:
- QA probes #18 and #21 failed, because the cap block cleared `o_due` on a send. Fixed: it no longer touches `o_due`.
- `threads/01_shape` #14 failed on the trigger name `_25_`. Fixed by the rename above.
- The L-1 pins failed (`anon net.http_request_queue SELECT`, and others), which is how I found the PUBLIC grant.

Mutation check of `04_caps_and_providers` in scratch (each mutant applied, the file run, then the original restored):

```
recipient cap off (1000)     -> 5 failed
critical allowance off       -> 3 failed
actor cap off                -> 4 failed
escalation group trigger off -> 4 failed
mention trigger disabled     -> 2 failed
ban check off                -> 4 failed
dispatch_report not strict   -> 1 failed
original                     -> 0 failed
```

I did not mutation-test the `person_sees` filter in digest_items. Its test asserts that the fixture person cannot see the record, and that the digest is then empty.

Shared stack under the lock (fresh `supabase db reset` from this worktree, then the affected and shape-pinning files only, as AGENT_RULES asks):

```
$ supabase db reset          (from this worktree, merge of p1-foundation applied, lock taken 13:36:36Z)
reset exit 0 13:37:33Z
Finished supabase db reset on branch p1-t12.
$ supabase test db supabase/tests/delivery schema/00_spec_columns schema/01_notification_kinds rls/01_grants
    rls/02_policy_shape rls/03_policy_shape_t04 rls/22_collab helpers/00_search_path threads/01_shape
    threads/03_policies threads/04_notify
delivery/01_cron ok, 02_dispatch ok, 03_digest ok, 04_caps_and_providers ok, qa_p1t12_probes ok,
schema/00_spec_columns ok, 01_notification_kinds ok, rls/01_grants ok, 02_policy_shape ok,
03_policy_shape_t04 ok, 22_collab ok, helpers/00_search_path ok, threads/01_shape ok, 03_policies ok, 04_notify ok
All tests successful.
Files=15, Tests=2951, 20 wallclock secs
Result: PASS
$ supabase gen types typescript --local > (scratch)/database.ts; copied to web/src/types/database.ts
gen exit 0 lines 5452
released
```

Process notes. I am reporting these myself; please judge them:
- The first runner I started, before the coordinator's merge message, was stopped with TaskStop. Its loop kept waiting anyway and took the lock at 13:33:48Z. It ran the same reset, tests and type generation on the already-merged tree and gave the same PASS (15 files, 2951 tests), released, and then my second runner took the lock at 13:36:36Z. Both runs used this worktree and released the lock. The run quoted above is the second one.
- Afterwards I ran one read-only check (kiganto job count, enum values, trigger and last migration) through `dblock.sh take`. The take answered HELD, because QA and security for P1-T10 held the lock from 13:38:14Z, and my script ran its `select`s anyway, without the lock. They were read-only, and my `release` was refused ("NOT YOURS"), so their lock stayed in place. I do not count those values as evidence. The kiganto job count of 0 after a reset is in 01_cron (test 3), which passed above.

```

Function tests under the Node shim, and tsc (strict, noUnused) over the 21 function files (rerun after the merge, same result):

```
_shared: 27 passed, 0 failed (27 tests)     (was 26: +sameSecret)
dispatch: 13 passed, 0 failed (13 tests)    (+provider off, +strict report)
digest: 6 passed, 0 failed (6 tests)        (+email off)
tsc exit 0
```

Spec:

```
$ python spec/spec.py
ok: 113 tables, 1574 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2493 schema tests   (after the merge)
```

The diff in schema.json, schema.sql and docs/05 is the regenerated output for `provider_off` and the new column texts, and it is included.

Web:

```
$ pnpm test            (first run, before enums.ts)
 FAIL  src/lib/enums.test.ts > status colours > cover every status-like enum, value by value
AssertionError: delivery_state: expected undefined to be defined
 Test Files  1 failed | 41 passed (42)
      Tests  1 failed | 703 passed (704)
$ pnpm test            (after adding delivery_state to STATUS_TONES)
 Test Files  42 passed (42)
      Tests  704 passed (704)
$ pnpm lint            -> exit 0
$ pnpm typecheck       -> exit 0
$ prettier --check src/lib/enums.ts -> All matched files use Prettier code style!
```

Coordinator note (2026-12-23): renamed to `20261223161000_14b_send_caps.sql` because P1-T04b's `20261223160000_05d_audit_policy.sql` has the same version; the two do not touch the same objects, so the order between them does not matter.

## Round 3

Inputs:
- QA round 2 FAIL (D4, D5).
- Security round 2 PASS with M-2, L-6 and L-7.
- The coordinator's decisions 1-6.

Worktree `admin_panel-p1-t12`, branch p1-t12, head a180f5f. Nothing is committed. Migrations from other tasks are untouched. The order is unchanged: `14_cron` (20261223130000) < `07c` (20261223150000) < `14b_send_caps` (20261223161000). 14b is not changed this round.

### What changed

**D4: the report path is null-safe** (`delivery.report`, 14_cron C7).
- The email check is now `coalesce(v_provider in ('gmail', 'resend'), false)`.
- The push check is `coalesce(v_provider = 'web_push', false)`.
- Any other channel is `false`, in one `case`.
- The provider regex test is wrapped in `coalesce(..., false)`.

I audited every other `in (...)` and `=` test in the report path and found one more hole:
- `continue when ... or v_channel not in (...)` was null when `channel` was missing.
- The `if push / elsif email / else` then sent such a result to the **WhatsApp** branch.
- So a success with no channel, whose attempt matched a WhatsApp claim, was stamped `whatsapp_sent_at`, and that included strict mode.
- Now `v_channel is null` skips the entry, the branch is `elsif v_channel = 'whatsapp'`, and any other value hits `else continue`.

The remaining tests are already safe:
- `v_detail = 'provider_off'` and the retry test sit inside a `case` that falls through on null.
- `log_failure`'s `p_provider in (...)` falls back to resend.
- `dispatch_report`'s `p_job = 'digest'` falls back to dispatch.

On the claim side, `c = any(p_live)` is now `coalesce(..., false)`, so a null element in `p_live` can no longer make a channel live.

**D5: held back until a sent digest lists it, whatever its age.** This is the marker option.
- New column `notifications.held_back_digest_id` (fk notifications).
  - It went through spec.py, then `python spec/spec.py`, then the 14_cron `add column`.
  - Two new partial indexes: the fk one, and `(recipient_id, created_at desc)` over unread capped rows.
- New function `delivery.held_back(person, now)`. It returns unread, not-done items that a cap skipped (`rate_limited` / `actor_limited` on any channel) and that no sent digest has listed. "Listed" means the marked digest has `email_sent_at <= now`. There is no age window.
- `digest_items` uses it. `digest_claim` (new digests and retries) marks the listed items with the digest through `delivery.mark_held_back`.
- These are the same 10 items the email shows, newest first. The count still covers all of them, and the rest come in the next sent digest.
- A digest that fails or is never sent lists its items again next time.

**M-2: caps per (recipient, actor)** (`delivery.plan`, C2/C4).

| Cap | Push | Email | WhatsApp | Counts | Over it |
|---|---|---|---|---|---|
| `recipient_cap`, per (recipient, actor), per hour | 30 | 20 | 5 | items from that actor | rate_limited |
| `critical_allowance`, per (recipient, actor), per hour, instead of the cap above | 5 | 5 | 5 | that actor's critical items | rate_limited |
| `recipient_ceiling` (new), per recipient, per hour | 60 | 40 | 10 | everything, from all actors and the system | rate_limited |
| `actor_cap`, per actor, per hour | 120 | 60 | 10 | across recipients | actor_limited |
| `actor_daily_cap` (new, **L-6**), per actor, rolling 24 h | 600 | 300 | 30 | across recipients | actor_limited |

- Items with no actor count only toward the ceiling.
- **System critical items** (no actor, critical) return `send` before every cap, so they are never rate-limited. That also covers the hourly group limit; the "a newer one in the same group replaces it" rule still applies.
- The WhatsApp ceiling of 10 is my choice, because the decision did not name one.
- `recent_to` gained `p_actor`, and `recent_by` gained `p_window`. Both are delivery-only, owner only.
- docs/03 §6 "Delivery guarantees" had no cap lines yet. I added lines for:
  - the caps;
  - "held back in the digest";
  - provider off.

**L-7: provider off is reported, and critical items wait.**
- New function `delivery.note_provider_off(channel, job, off, waiting, now)`.
  - It writes one `sync_runs` row per (channel, job) per hour: provider web_push, whatsapp or resend (TODO(Q-03) for email), status `failed`, error `provider_off: ...`, with what to check.
  - Later runs in the same hour add to `rows_in`.
  - The first row of the hour also raises a WARNING in the database log.
  - The note has no notification ids, titles or addresses.
- `delivery.claim` calls it per channel at the end of the run.
- Critical items:
  - A critical send due on a channel that is not live is held, not marked `provider_off`. Its detail becomes `provider_wait` and it is looked at again a minute later.
  - The hold lasts until `provider_grace()`, 30 minutes from when the item fell due. After that it becomes `provider_off`.
  - A provider switched on inside the 30 minutes sends it.
- Digest:
  - `public.digest_claim(p_limit int default 50, p_email_live boolean default true)`. This signature changed, so I regenerated the types.
  - With `p_email_live` false it claims nothing.
  - Due retries become provider_off.
  - Due new digests are written in-app with email `provider_off`, so each person is counted once a day and their held-back items wait for the next sent digest.
  - It writes the sync_runs row.
- TypeScript:
  - `dispatch` logs `[dispatch] warning: no live <push|email> provider; ... see sync_runs` for each expected channel that is off. WhatsApp is off by design until P3, TODO(Q-27); its due sends are still recorded and noted in SQL.
  - `digest` with email off logs a warning, then calls `digest_claim(batch, false)` once.
  - The function cannot see how many items were due without changing dispatch_claim's return type, so the warning is per run while a channel is off. The count is in sync_runs.
- One thing to know: once P3 or Q-27 lets people opt in to WhatsApp, every critical item with a WhatsApp opt-in will write a whatsapp provider_off note until a WhatsApp provider exists.

**L-1:** nothing, as decided (routed to P1-T07).

**Tests changed where the decided behaviour changed:**
- `delivery/01_cron`: the pin `public.digest_claim(int)` became `(int, boolean)`.
- `delivery/04_caps_and_providers`:
  - The recipient-cap, critical and escalation-group fixtures now have an actor (14). With no actor they would now be system items: uncapped below the ceiling, and never limited when critical.
  - The `b6200000` critical push with push off now waits (`waiting/provider_wait`) instead of `provider_off`.
  - The expected counts are otherwise unchanged.
- **QA probe `qa_p1t12_r2_probes`** (QA path, changed by me):
  - Section B and section C's Friday case: the recipient-cap fixtures for 05, 06 and 10 now pass actor `pg_temp.p('04')`. The reason is the same as for 04.
  - A comment in the file says so.
  - Expected values are unchanged. Probes 9-12 (D4) and 40 (D5) now pass.
- **`qa_p1t12_probes`** (round 1) is not changed.
- New: `delivery/05_round3.test.sql`, 59 tests:
  - D4: no provider, `'Resend'`, `''`, no channel, and a no-channel success against a WhatsApp claim.
  - M-2: the security probe (5 escalations from one user, then a system critical alert goes out by push and email); another user's allowance; the S2b normal case; the ceiling with three actors plus a system push; system critical over the ceiling; system normal under it.
  - L-6: 600 pushes and 300 emails in 24 h, then actor_limited, then free again a day later.
  - D5:
    - A Mon-Fri person: Friday 5 Feb 15:00 burst, no Saturday digest, listed on Monday 8 Feb and marked, not listed on Tuesday.
    - A Mon-Fri person with Monday 15 Feb a holiday: Friday burst, no digest on the holiday, listed on Tuesday (that email fails), listed again on Wednesday, gone on Thursday.
    - 13 held back: 10 listed and marked, then the other 3, and nothing once read.
  - L-7: sync_runs row and hourly roll-up; critical wait, then sent when the provider comes on, or provider_off after 30 minutes; digest with email off.
- Functions:
  - `dispatch/handler.test.ts` asserts the warnings.
  - `digest/handler.test.ts`: "email off" now expects one claim with `emailLive=false`, the digest recorded provider_off, and the warning. A live run logs no warning.

### Commands and real output (round 3)

**kdb** (`kdb-t12b3`, a fresh `up` of this tree: "kdb kdb-t12b3 ready: 33 migrations"). These are the affected files and the files that pin shapes I touched:

```
ok delivery/01_cron.test.sql plan=33 ok=33 not_ok=0 errors=0
ok delivery/02_dispatch.test.sql plan=48 ok=48 not_ok=0 errors=0
ok delivery/03_digest.test.sql plan=24 ok=24 not_ok=0 errors=0
ok delivery/04_caps_and_providers.test.sql plan=39 ok=39 not_ok=0 errors=0
ok delivery/05_round3.test.sql plan=59 ok=59 not_ok=0 errors=0
ok delivery/qa_p1t12_probes.test.sql plan=71 ok=71 not_ok=0 errors=0
ok delivery/qa_p1t12_r2_probes.test.sql plan=46 ok=46 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=30 ok=30 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2494 ok=2494 not_ok=0 errors=0
ok threads/04_notify.test.sql plan=32 ok=32 not_ok=0 errors=0
kdb summary: files=11 tests=2892 failed_files=0
```

First run, before the probe updates: 05_round3 failed test 11 (leftover claims from the D4 section; I added a lease-expiry step) and qa_p1t12_r2_probes failed 12 (the actorless recipient-cap fixtures, fixed as above).

**Mutation check.** Each mutant was put at the top of a copy of the test file, inside its transaction, so it was rolled back. The copies have been deleted.

```
d4_email_null   (email check without coalesce)          05_round3 1 failed, qa r2 4 failed
d5_one_day      (held_back back to a 1-day window)      05_round3 6 failed, qa r2 1 failed
d5_marker_any   (any marker counts as listed)           05_round3 2 failed
m2_pair_any     (recipient cap not per actor)           05_round3 8 failed
m2_sys_crit     (system critical not exempt)            05_round3 4 failed
m2_ceiling_off  (ceiling 6000)                          05_round3 6 failed
l6_daily_off    (daily cap 60000)                       05_round3 3 failed
l7_grace_off    (no 30-minute wait)                     05_round3 5 failed, 04 1 failed
l7_note_off     (no sync_runs note)                     05_round3 6 failed
l7_digest_live  (digest ignores p_email_live)           05_round3 4 failed
d4_channel_null (no null-channel skip)                  survived alone: the else-continue branch also stops it
d4_wa_else      (no else-continue)                      survived alone: the null-channel skip also stops it
both removed, WhatsApp fall-through restored            05_round3 3 failed (8, 9, 11)
the round-2 delivery.report as a whole                  05_round3 4 failed (5, 8, 9 ...)
```

The two single D4 survivors are two layers of the same guard. Each layer alone is enough, and the test kills the code once both are gone.

**Functions** (Node shim, `node deno-shim/run.mjs`), plus tsc over the 21 files (strict, noUnused):

```
_shared: 27 passed, 0 failed (27 tests)
dispatch: 13 passed, 0 failed (13 tests)
digest: 6 passed, 0 failed (6 tests)
tsc exit 0
```

**Types** (shared stack, under the lock).
- The first two attempts did not produce types:
  - 14:45Z: `supabase db reset` failed on `HealthCheckTimeoutError` (machine load; the container was not ready in time), and gen produced 1 line.
  - 15:08Z: the reset failed the same way, and gen ran against the part-built database and produced 158 lines.
- Each time I released the lock straight away and did not copy anything.
- Third attempt:

```
lock taken 16:00:30Z
reset start 16:00:33Z branch p1-t12 head a180f5f
reset exit 0 16:03:29Z
Finished supabase db reset on branch p1-t12.
gen exit 0 lines 5458
released 16:03:38Z
```

The diff from the previous `web/src/types/database.ts` is only `held_back_digest_id` (Row, Insert, Update), its fk `notifications_held_back_digest_id_fkey`, and `digest_claim` Args `p_email_live?: boolean`.

**Web and spec:**

```
$ pnpm typecheck      -> next typegen && tsc --noEmit ... typecheck exit 0
$ pnpm test           -> Test Files 41 passed (41) / Tests 702 passed (702)
$ python spec/spec.py -> ok: 113 tables, 1575 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2494 schema tests
  (a second run leaves the same git diff --stat: no further diff)
```

Round 2 reported 42 files and 704 tests. This tree has 41 and 702 with no web change except database.ts. I did not trace the difference; it comes from the tree at a180f5f, not from this round.

**Full pgTAP suite** (`kdb.sh all`, coordinator rule). Run on a fresh `up` of the final tree: "16:52:54Z kdb kdb-t12b3 ready: 33 migrations".
- Under the machine's load, `all` hit my 25-minute `timeout` (exit 124) after 37 of the 56 files, before it printed its summary line.
- Those 37: 36 ok, and `auth/session_check.test.sql` FAIL with the known stand-in gap only (`not ok 10 - sign-out: the session's refresh tokens went with it`, have 1, want 0; 40/41).
- I then ran the 19 files it had not reached, on the same database, with `kdb.sh test`:

```
ok rls/qa_p1t04p_probes 14/14, schema/00_spec_columns 2494/2494, schema/01_notification_kinds 3/3, search/search_rpc 103/103,
seed/seed_shape 24/24, threads/01_shape 27, 02_visibility 26, 03_policies 32, 04_notify 32, 05_status 29,
06_attachments_realtime 20, 07_badges 14, 08_claims 15, 09_sessions 9, 10_security_r2 31, 11_qa_r2 15,
triggers/audit 90, audit_hardening 55, qa_p1t05_probes 32 (all ok)
kdb summary: files=19 tests=3065 failed_files=0
```

Together: all 56 files ran. 55 pass, and auth/session_check fails only on #10, the known stand-in gap. There is no single `all` summary line because of the timeout. All database results in this round come from kdb, not the shared stack; the shared stack was used only for gen types. kdb-t12b3 has been brought down.

### Files (round 3)

```
 M docs/03-remarks-alerts-notifications.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/functions/digest/handler.test.ts
 M supabase/functions/digest/handler.ts
 M supabase/functions/digest/index.ts
 M supabase/functions/dispatch/handler.test.ts
 M supabase/functions/dispatch/handler.ts
 M supabase/migrations/20261223130000_14_cron.sql
 M supabase/tests/delivery/01_cron.test.sql
 M supabase/tests/delivery/04_caps_and_providers.test.sql
 M supabase/tests/delivery/qa_p1t12_r2_probes.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/src/types/database.ts
 M orchestration/reports/P1-T12-build.md (this section)
?? supabase/tests/delivery/05_round3.test.sql
```

Outside the earlier write paths:
- `qa_p1t12_r2_probes` (QA's file; fixtures only, as described).
- `docs/05` and `docs/06` (generated).

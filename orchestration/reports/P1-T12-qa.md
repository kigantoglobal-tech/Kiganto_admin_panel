# P1-T12 QA report (dispatch and the 09:00 digest)

Worktree `admin_panel-p1-t12`, branch p1-t12, head a8cfbd0 (round 1 9bcc73b, round 1b 537eeb7, then the merge of p1-foundation). The task diff is `git diff 734940a 537eeb7`: 39 files. The paths outside the Writes column (`spec/spec.py` and its generated files, `supabase/config.jsonc`, `.github/workflows/ci.yml`) are declared in the build report. QA did not edit production code and made no commit.

QA files:

- `supabase/tests/delivery/qa_p1t12_probes.test.sql`: 71 pgTAP assertions, my own cases.
- Scratch only, outside the repository, under `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t12qa\`:
  - `fn\qa.test.ts`: 11 function tests under the Node shim;
  - `conc_run.sh`, `conc2.sh`: the concurrency runs;
  - `mut.sh`, `mut_ts*.sh`: the mutation harnesses.

## Verdict summary

The timing, retry, idempotency, concurrency, push-expiry, cron and secret rules hold, under my own tests and under mutation. Three defects, listed at the end, make this a FAIL:

- **D1:** with the provider off, every message is marked sent.
- **D2:** muting the digest does not stop it.
- **D3:** CI on PR #8 is red because `web/src/types/database.ts` lacks the new enums.

## 1. Gates run

| Gate | Result |
|---|---|
| `python spec/spec.py` | `ok: 113 tables, 1573 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2492 schema tests`; `git status --short` then shows only my probe file, so the spec has no diff |
| Builder function tests (Node shim, `_shared`, dispatch, digest) | 26 + 11 + 5 = **42 passed, 0 failed** |
| QA function tests `qa.test.ts` (Node shim) | **10 passed, 1 failed**. The failure is D1 |
| Builder pgTAP, scratch DB (postgres 17.12.0.009, all migrations and seeds) | 01_cron 31/31, 02_dispatch 48/48, 03_digest 24/24, 01_notification_kinds 3/3 |
| QA probes, scratch DB | **70/71**. #63 fails: D2 |
| Web: typecheck, lint, format:check | exit 0, exit 0, exit 0 |
| Web: `pnpm test` | **1 failed, 524 passed (525)**: `src/lib/enums.test.ts > match spec/schema.json exactly` (D3) |
| CI on PR #8 (`gh run list --branch p1-t12`, run 51327391841, head a8cfbd0) | **failure**: "Web (lint, format, typecheck, unit tests, build)" failed on the same enums test. "Edge functions (deno check and test)" success (real deno), "Database tests and e2e" success, "Spec check and key guard" success |
| Shared stack under the lock, fresh reset | see section 9 |

## 2. Timing rules (own cases, `qa_p1t12_probes` §1-§2, all pass)

**Quiet hours, boundaries in IST**

- Default hours: 20:59:59 is not quiet; 21:00, 00:00 and 07:59:59 are quiet; 08:00 is not.
- A normal push created at 20:59:59 goes at once.
- One created at exactly 21:00 is held, with `push_next_at` 08:00 IST. Nothing is sent at 07:59:59, and it goes at 08:00:00.
- `person_settings` quiet hours of 22:00-07:00 are used for that person:
  - 21:59 is not quiet and 22:00 is;
  - a push at 21:30 goes;
  - a push at 06:59 is held to 07:00.
- `quiet_release`:
  - an evening time moves to 08:00 the next day;
  - 03:00 moves to 08:00 the same day;
  - a daytime time is unchanged.

**Critical bypass**

- A `remark_escalation` at 02:00 IST goes at once on push, email and WhatsApp.
- It is sent even though the person had muted push and email for that kind: critical kinds cannot be muted.
- WhatsApp went through the mock (`sent/mock`), because that person opted in for the kind and has a work phone.
- `alert_raised` with critical priority:
  - email goes at 23:30, inside quiet hours;
  - WhatsApp is `not_opted_in` without the per-kind opt-in.

**Working minutes, through `work.add_working_hours`, with holidays**

| Case | Email due |
|---|---|
| Bala (Mon-Fri), normal notification, Friday 18:15 | Monday 09:45 (15 minutes on Friday, 15 on Monday) |
| Asha (Mon-Sat), the same notification | Saturday 09:45 |
| Asha, after a holiday row is added for that Saturday | Monday 09:45 |
| Chitra, `email_unread_delay_min` 10 | 11:10 for 11:00 |
| High priority, if_unread, 20:45 | due 21:15 by clock minutes, which is inside quiet hours, so 08:00 |
| High priority, "now" kind, 23:00 | held to 08:00 (docs/03: push and email are held, except critical) |
| `alert_raised` low | `digest_only`, no WhatsApp |

## 3. Exactly once, including two concurrent dispatch runs

**SQL (`qa_p1t12_probes` §5)**

- The first report applies.
- A repeated report, whether ok or a failure, changes nothing, and the first stamp time is kept.
- A report for a channel that was never claimed, or for attempt 0, is ignored.
- A stamped channel is never claimed again. That holds the same day and the next day.
- An unreported push is claimed again only after its 5-minute lease.
- A late ok after a retry was scheduled is ignored (state `waiting`, not marked sent).

**Concurrency** (scratch DB, committed fixtures: 30 people, 60 high notifications, so 120 channel sends; two real psql sessions):

```
Round 1: A claims and holds its transaction 4 s; B claims 1 s later
A claimed 120 / B claimed 0 / overlap 0 / union 120 / sending rows push/email 60/60 attempts>1: 0
Round 2: A and B at the same instant, limit 25 rows each (x3 runs)
conc a=50 b=50 overlap=0 max_attempts=1   (identical on 3 repeats)
Round 3: two digest_claim runs at once (Fri 09:00)
digest a=30 b=0 overlap recipients=0 digest rows=30
```

With mutant S06 (`for update of x skip locked` removed), round 2 gives `overlap=50`, both at attempt 1: every send would go twice. The concurrency check kills that mutant. No pgTAP file can, because they run in one session.

## 4. Retries: 1, 4 and 16 minutes, then failed (`qa_p1t12_probes` §3)

- A retryable failure on try 1 makes the channel `waiting`, due 10:01.
  - Nothing is claimed at 10:00:59; try 2 is claimed at 10:01.
  - Try 3 is claimed at 10:05, not at 10:04:59.
  - Try 4 is claimed at 10:21, not at 10:20:59.
- Try 4 fails with `retry: true`, and the channel becomes `failed/http_503/4` anyway (the cap holds).
- It gets exactly one `sync_runs` row: `('gmail', 'dispatch', 'failed', 'email notification <id>: http_503')`. That is the provider the function reported, a short code, and no address or title.
- The failed channel is never claimed again, and `email_sent_at` stays null.
- A permanent failure (`http_400`) on try 1 fails at once, with one `sync_runs` row.
  - With no provider reported, that row falls back to `resend` (TODO(Q-03), as the build report says).
- A later report carrying HTML and an address in `detail` is ignored on a failed channel.
- The detail sanitiser (`[^a-z0-9_:.-]` stripped, 60 characters) also applies to reports that are accepted.

## 5. Expired push subscriptions (`qa_p1t12_probes` §4, function tests)

**SQL**

- A push report with `gone: [own device, another person's endpoint]` marks only the recipient's own device `expired_at`.
- The other person's endpoint is untouched; the scope is `s.person_id = v_recipient`.
- Mutant S08, which drops that scope, is killed only by this probe.
- Both of the person's rows still exist (G-17: expired, not deleted).
- The next claim carries only the remaining device.
- A `gone` list on a report for another attempt expires nothing.
- When every device has expired, push is skipped as `no_device`.

**Web push adapter**

The VAPID keys and the subscription keys are generated in the test with WebCrypto; fetch is a fake.

- 410 and 404 endpoints are reported gone, and one 201 makes the send ok.
- Endpoints off the push-service list are never fetched and are marked gone: http, the 169.254.169.254 metadata address, `fcm.googleapis.com.evil.test`, and others.
- One device answering 503 while another answers 201 is ok.
- A 503 on the only device is retryable.

## 6. Digest content and who gets it (`qa_p1t12_probes` §6, function tests)

**Content and timing**

- 11 overdue tasks: count 11, 10 items listed, and the closed task is left out.
- A resolved alert is not listed.
- The title reads "Your morning digest: 11 overdue tasks".
- Saturday 9 January, a holiday, is skipped for everyone.
- On Saturday 16 January, Asha (Mon-Sat) gets a digest and Bala (Mon-Fri, `people.working_days`) does not.
  - That probe also kills mutant S10, `is_working_day(v_day, null)`, which the builder's suite missed.

**Who gets it**

- On Friday 09:00, Asha and Bala get one.
- Dev gets none: he is active but has no auth user.
- **Esha also gets one, though she muted the `digest` kind**, which is marked "Can mute: yes" (D2).

**Rendering**

- Sections show counts, links and "and N more".
- The name and labels are HTML-escaped.
- The idempotency key is `digest-<id>-email`.
- The retry attempt number is passed through.

**Concurrency:** two runs at once still write one digest per person (section 3).

## 7. Provider off, WhatsApp mock, caller check, secrets

**Provider off** (`qa.test.ts`)

- With no environment, push, email and WhatsApp are all the mock, and fetch is never called.
- These cases also stay on the mock:
  - LIVE_CALLS=1 with no provider, an unknown provider, a missing key or a missing APP_URL;
  - LIVE_CALLS=`true`.

  So nothing is sent.
- **But every mock "send" is reported as `ok: true, detail: 'mock'`, and `delivery.report` stamps that as `*_sent_at` with state `sent`** (D1). The SQL side shows this too: `03 → sent/mock` for WhatsApp in my probes, and `sent/mock` throughout the builder's 02_dispatch.

**WhatsApp mock**

- It is used only for critical items with a per-kind opt-in and a work phone.
- It never calls the network.
- It is stamped sent, which is part of D1.

**CRON_SECRET, on both dispatch and digest** (`qa.test.ts`)

Each of these gets 401 and never reaches the database (0 claims):

- no header;
- a wrong secret, the secret plus a character, or a truncated secret;
- an empty header;
- a configured secret of 31 characters, even when the caller sends it;
- no configured secret;
- the secret sent as `Authorization: Bearer`.

Also:

- GET and PUT get 405.
- The right secret with a mixed-case header name gets 200.
- No response body contains the secret.
- `MIN_SECRET_LENGTH` is 32, and a 32-character secret is accepted.

`supabase/config.jsonc` has `verify_jwt: false` for `dispatch` and `digest`, so this check is the only gate.

**SQL side** (`qa_p1t12_probes` §8)

- In Vault, a 31-character `kiganto_cron_secret` is refused (null) and a 32-character one queues a request (rolled back).

**No secret logged or returned**

- Live Resend, with a fake fetch whose body echoes the key: the Idempotency-Key is `notification-<id>-email`, and the email carries the deep link and the "Replying to this email is not supported" note.
  - The report and log lines contain no API key, address or title.
  - 429 and 5xx retry, 422 fails, 409 retries.
- Live Gmail: the access token, refresh token and client secret never appear in the report, the log lines or the response, even when Google's error body echoes the token. The provider is reported as `gmail`.
- An adapter exception is reported as a retryable `adapter_error`; its message, which held an address, is not reported.
- A non-path link falls back to `/inbox`, so `evil.test` never reaches the email.
- Code review:
  - the functions log only counts and fixed strings;
  - `call_edge_function`'s notice holds no value;
  - cron commands hold no URL or secret (01_cron, and my §8 with app.environment `production`).

**Cron only on staging and production**

- On the local stack after a reset, no `kiganto-*` job exists (section 9).
- `app.environment = 'Production'` (capitalised) is refused with 55000; `production` schedules 4 jobs.
- The builder's 01_cron covers staging, idempotency, grants and search_path; it passes.

**Grants** (`qa_p1t12_probes` §7)

A signed-in recipient gets 42501 for each of these:

- `update ... set email_sent_at`;
- `update ... set push_state, push_attempts`;
- `public.digest_claim()`.

## 8. Mutation testing: 22 one-line mutants, 20 killed

**SQL** (`14_cron` sections C-F re-applied with one change on the scratch DB, then restored; columns are failures per file):

| # | Mutant | 01_cron | 02_dispatch | 03_digest | QA probes | Killed |
|---|---|---|---|---|---|---|
| S01 | backoff power 4 → 2 | 0 | 1 | 0 | 3 (base 1) | yes |
| S02 | max_attempts 4 → 5 | 0 | 4 | 0 | 3 | yes |
| S03 | quiet `t >= q_start` → `t > q_start` | 0 | 0 | 0 | 7 | yes, by QA only |
| S04 | critical held by quiet_release | 0 | 3 | 0 | 5 | yes |
| S05 | working minutes for low instead of normal | 0 | 2 | 0 | 5 | yes |
| S06 | `for update ... skip locked` removed | 0 | 0 | 0 | 1 | yes, by the concurrency run only (overlap 50) |
| S07 | report without the `email_attempts = v_attempt` check | 0 | 2 | 0 | 1 | yes, by the builder only |
| S08 | gone endpoints not scoped to the recipient | 0 | 0 | 0 | 5 | yes, by QA only |
| S09 | critical push obeys the mute | 0 | 2 | 0 | 2 | yes |
| S10 | digest working day ignores the person | 0 | 0 | 0 | 2 | yes, by QA only (the probe added for it) |
| S11 | critical held by quiet hours at send time | 0 | 3 | 0 | 5 | yes |
| S12 | retry allowed at attempt = max | 0 | 3 | 0 | 3 | yes |

The baseline after restoring was 0/0/0/1 (D2), with a clean concurrency run.

**TS** (on a scratch copy of `supabase/functions`; failures; the baseline is `_shared` 2, which is the kinds test's relative paths in the copy, and QA 1, which is D1):

| # | Mutant | _shared | dispatch | digest | QA | Killed |
|---|---|---|---|---|---|---|
| T01 | `sameSecret` compares only the first byte | 2 | 0 | 0 | 1 | **no** |
| T02 | no minimum length for CRON_SECRET | 3 | 0 | 0 | 3 | yes |
| T03 | only 410 counts as gone (404 not) | 3 | 0 | 0 | 2 | yes |
| T04 | push host suffix without the dot | 2 | 0 | 0 | 1 | **no** |
| T05 | `LIVE_CALLS` any value counts as live | 4 | 0 | 0 | 2 | yes |
| T06 | adapter exception not retried | 2 | 1 | 0 | 2 | yes |
| T07 | email provider not reported | 2 | 2 | 0 | 2 | yes |
| T08 | method check removed | 3 | 1 | 0 | 3 | yes |
| T09 | empty digest sections sent | 2 | 0 | 1 | 1 | yes |
| T10 | `<` not escaped in emails | 3 | 0 | 0 | 1 | yes |

The two survivors are test gaps, not defects in the code as written:

- **T01:** no test uses a wrong secret whose SHA-256 starts with the same byte.
- **T04:** no test uses an endpoint like `xfcm.googleapis.com`. The hosts this mutant would wrongly allow still belong to the push vendors' domains, so the risk is low.

Both are worth one added test each in a later round.

## 9. Shared stack, fresh reset under the lock

HEAD was e5add6d when the lock was taken. It differs from a8cfbd0 only by `orchestration/reports/P1-T12-security.md`, so the code is the same.

```
lock taken 12:32:37Z
reset start 12:32:37Z head e5add6d
reset exit 0 12:33:41Z
Finished supabase db reset on branch p1-t12.
$ supabase test db supabase/tests/delivery supabase/tests/schema/01_notification_kinds.test.sql supabase/tests/rls/01_grants.test.sql supabase/tests/rls/02_policy_shape.test.sql supabase/tests/schema/00_spec_columns.test.sql
supabase/tests/delivery/01_cron.test.sql .............. ok
supabase/tests/delivery/02_dispatch.test.sql .......... ok
supabase/tests/delivery/03_digest.test.sql ............ ok
supabase/tests/delivery/qa_p1t12_probes.test.sql ......
# Failed test 63: "Friday 09:00: Asha and Bala; not Dev (never signed in), not Esha (muted the digest kind, which can be muted)"
#         have: Asha Q.:1 Bala Q.:1 Esha Q.:1
#         want: Asha Q.:1 Bala Q.:1
Failed 1/71 subtests
supabase/tests/schema/01_notification_kinds.test.sql .. ok
supabase/tests/rls/01_grants.test.sql ................. ok
supabase/tests/rls/02_policy_shape.test.sql ........... ok
supabase/tests/schema/00_spec_columns.test.sql ........ ok
Files=8, Tests=2715, 4 wallclock secs
Result: FAIL   (only qa_p1t12_probes #63 = D2)
kiganto jobs after: 0
released
```

Files run: `delivery/01_cron`, `02_dispatch`, `03_digest`, `qa_p1t12_probes`, `schema/01_notification_kinds`, `rls/01_grants`, `rls/02_policy_shape` and `schema/00_spec_columns`. The full suite runs in CI.

After the reset, the local stack has no `kiganto-*` cron job.

There was one scratch container, `t12qa-scratch`. It was removed with `docker rm -f` after the mutant and concurrency runs, and its password file was deleted.

## 10. Other observations (not defects; for the coordinator)

1. **Replies never reach email.** `remark_reply` has email mode `digest`, but the digest lists only assigned, raised-for-check, overdue, alert and review items. A reply on a thread I am in, but do not own, therefore never reaches email. docs/03's digest list does not include replies either; one of the two should change.
2. **No preview in the email.** docs/08 says "a short preview"; the builder sends the title and the link only, and the render.ts comment says so. It is safer, but it deviates from docs/08.
3. **A push whose devices are all gone** ends `failed` with a `sync_runs` row. `skipped/no_device` would keep the Admin page's failure list for real failures.
4. **The digest ignores quiet hours.** A person can set a digest time inside their own quiet hours, and it is still sent. This is minor.
5. **docs/03 still says push subscriptions are "deleted".** The builder marks them `expired_at` instead, under G-17. docs/03 should be reworded.

## Defects

**D1. With the email provider off (and always for WhatsApp), nothing is sent, but every message is marked sent.**

- Steps: run dispatch or digest with no live configuration: `LIVE_CALLS` unset, or `EMAIL_PROVIDER` unset, unknown or missing its key. That is the default on staging until Q-03 is configured, and always for WhatsApp until P3.
- Expected: nothing is sent and nothing is marked sent. `email_sent_at` and `whatsapp_sent_at` stay null, and the state is not `sent`, so the item can still go once a provider is switched on, and no screen can claim it was emailed.
- Actual: the mock adapters return `{ok: true, detail: 'mock'}` (`_shared/email.ts` `createMockEmailProvider`, `_shared/whatsapp.ts`, `_shared/webpush.ts` `createMockPushSender`), chosen by `_shared/config.ts` `channelsFromEnv`. `delivery.report` (`14_cron` C7) then stamps `*_sent_at` and `*_state = 'sent'` for them.
- Evidence: `qa.test.ts` "provider off" fails with `true !== false`; SQL `sent/mock` in 02_dispatch and in my probe #8.
- Decision needed on the fix. Either:
  - (a) when a channel has no live provider, dispatch does not claim it, and leaves it as it is or skips it with `provider_off`, never stamped; or
  - (b) the mock is used only when a test injects it, and a "provider off" result is reported as not ok and not retryable, with a detail that does not raise `sync_runs` failures.

**D2. Muting the digest has no effect.**

- Steps: set `notification_preferences (person, 'digest', email = false)` for a person with overdue work, then run `delivery.digest_claim` at their digest time.
- Expected: no digest, because the kind is mutable: spec "Can mute: yes", docs/03 §6 Muting.
- Actual: the digest is written and its email claimed (`qa_p1t12_probes` #63: have `Asha Q.:1 Bala Q.:1 Esha Q.:1`, want `Asha Q.:1 Bala Q.:1`).
- Location: `delivery.digest_claim` (`20261223130000_14_cron.sql` C8) never reads `notification_preferences`.

**D3. CI on PR #8 is red: `web/src/types/database.ts` was not regenerated.**

- `spec/schema.json` now has 74 enums: the new `delivery_state`, and the `web_push` value added to `provider`.
- `web/src/lib/enums.test.ts` came in with the p1-foundation merge. It requires the web enums (from `database.ts`) to equal the spec. It fails both in CI (run 51327391841, the "Web" job) and locally (`pnpm test`: 1 failed, 524 passed).
- The build report's note 7 deferred this regeneration; after the merge it blocks.
- Fix: `supabase gen types typescript --local > web/src/types/database.ts` after a reset from this branch. That is a P1-T08 path, so the coordinator must widen the write paths.

FAIL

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

## Round 2

Head 76b9a47, retested at fb8937f. fb8937f only adds `orchestration/reports/P1-T12-security.md`, so the code is the same. I reviewed `git diff 5cba01f 76b9a47` and the build report's "## Round 2". My new probe file is `supabase/tests/delivery/qa_p1t12_r2_probes.test.sql` (46 assertions, uncommitted, QA path).

**Where the results come from.**
- Database results come from my private scratch container and then from **kdb** (`kdb-t12qa`: 33 migrations, seeds, pgTAP), following the new per-agent database rule.
- I queued once for the shared lock before that rule arrived. My script took it at 14:12:18Z, then I stopped it during the reset. The lock is now held by P1-T14 and is not mine. No shared-stack results are reported here.
- Function results come from the Node Deno shim. CI runs real Deno.

### Gates

| Check | Result |
|---|---|
| kdb: 01_cron 33, 02_dispatch 48, 03_digest 24, 04_caps_and_providers 39, qa_p1t12_probes 71, notification_kinds 3, 01_grants 30, 02_policy_shape 16, 00_spec_columns 2493 | all pass (`kdb summary: files=10 tests=2802 failed_files=1`; the failed file is the one below) |
| kdb: qa_p1t12_r2_probes | **41/46** (5 failures, 2 defects: D4, D5) |
| Builder function tests (shim) | _shared 27/27, dispatch 13/13, digest 6/6 |
| My `qa.test.ts`, updated for the null-channel API | 12/12 |
| Web `pnpm test` / typecheck (local) | 42 files, 704 passed / exit 0 (D3 fixed) |
| `python spec/spec.py` | ok, no diff |
| CI run 51348440345 (PR #8, 76b9a47) | all 4 jobs success: Web, Edge functions, Database tests and e2e, Spec check |

### Round 1 defects

- **D1 fixed.**
  - A due send on a channel that is not live becomes `provider_off`. It is not claimed and nothing is stamped.
  - Turning the channel on later never sends it (probes 1-5). With no live channel, nothing is claimed.
  - A mock success becomes `provider_off`, both through `delivery.report(..., strict)` and through `public.dispatch_report` as service_role (probe 15).
  - A WhatsApp success is never stamped. `dispatch_claim(int)` is gone.
  - In TS:
    - with no env, or with mock, a missing key, an http APP_URL or `LIVE_CALLS=true`, the channel is null;
    - dispatch claims with `[]` and makes no fetch;
    - digest with email off never claims.
  - **Remaining hole: D4, below.**
- **D2 fixed.** Round 1 #63 passes. New case: the digest is claimed, try 1 fails, then the person mutes. The retry is not claimed and becomes `skipped/muted`.
- **D3 fixed.** The web enums test is green locally and in CI.

### Send caps (all confirmed by my own cases)

- **Per recipient:**
  - 32 pushes in a burst: 30 sent, 2 `rate_limited`;
  - their if_unread emails: 20 sent, 12 `rate_limited`;
  - within the rolling hour the next one is capped; an hour later one more goes.
- **Never in a later burst.** Capped items are never claimed again: 31 pushes total after later runs.
- **Critical allowance of 5:** 5 sent and the 6th skipped, while that person is at the push cap.
- **Per actor, push:** 5 recipients × 25 = 125 from one actor gives 120 sent and 5 `actor_limited`.
- **Per actor, email:** 4 × 16 = 64 gives 60 sent and 4 `actor_limited`, while all 64 pushes go.
- **Per group:** a second item with the same group_key within the hour is `grouped` and never sent later. After the hour the group sends again.
- **Mentions:**
  - 21 are refused (22023) also as service_role;
  - 20 distinct plus nulls and duplicates are accepted;
  - the builder's file covers the update path and the escalation group trigger.
- **held_back:**
  - the next morning's digest lists capped unread items (13, 10 shown);
  - an item read since then drops out;
  - the title names the count.

### New tests for round 1 survivors

- **T01** (secret compared on the first byte only): now killed by `_shared` (3 failures against the baseline of 2).
- **T04** (push host suffix without the dot): now killed by `_shared` (3 against 2).

The baseline of 2 is `kinds.test.ts` reading `spec/` relative to the copy: a harness artefact, not a defect.

### Mutants (caps and provider_off), 8 of 8 killed

| # | Change | Killed by (failures) |
|---|---|---|
| R01 | `recipient_cap` push 30 → 31 | 04 (4), r2 probes (8) |
| R02 | `critical_allowance` 5 → 6 | 04 (3), r2 (5) |
| R03 | actor cap `>=` → `>` | 04 (3), r2 (6) |
| R04 | claim's provider_off branch disabled (`if false`) | 04 (5), r2 (9) |
| R05 | strict push check `= 'web_push'` → `is not null` | 04 (1), r2 (5) |
| R06 | held_back window `1 day` → `1 hour` | 04 (1), r2 (7) |
| R07 | TS: `LIVE_CALLS !== "1"` check removed | _shared (+2), qa (1) |
| R08 | TS: dispatch email report provider → undefined | dispatch (3), qa (2) |

### Defects

**D4: a strict report on the email channel counts a success with no provider, or a malformed one, as sent.**
- Where: `delivery.report`, lines 685-687 of `20261223130000_14_cron.sql`.
- Cause:
  - `v_provider` is set to null unless it matches `^[a-z_]{1,20}$`;
  - the email branch is `v_provider in ('gmail', 'resend')`;
  - with a null provider that is null, so `not (false or null)` is null and the provider_off branch is skipped. The push branch uses `is not distinct from` and is safe.
- Evidence (kdb, r2 probes):
  ```
  not ok 12 - strict: an email success with no provider is provider_off, never stamped
  #         have: sent/-=1
  #         want: provider_off/provider_off=1
  not ok 9 - ... a provider name in the wrong case ('Resend'), is not a live provider
  #         have: provider_off/provider_off=1 | sent/-=1
  ```
  Probes 10 and 11 fail from the same row (cumulative counts).
- Impact:
  - The shipped handlers always send `gmail` or `resend` when email is live, so this is a hole in the SQL backstop rather than a live path.
  - However, `public.dispatch_report` (service_role) and the digest report stamp `email_sent_at` with no provider.
  - D1's guarantee, "no success without a live provider is stamped", does not hold in SQL.
- Fix: one line, for example `coalesce(v_provider in ('gmail', 'resend'), false)`, plus a test with no provider.

**D5: items capped on the day before a non-working day never appear in any digest.**
- `held_back` covers only the last **1 day** before the digest. Digests go out on the person's working days.
- Evidence:
  - for a Mon-Fri person, a push capped on Friday 15 Jan 15:00 is missing from Monday 18 Jan 09:00's digest;
  - it is not sent later either, by design;
  - the same applies after holidays and leave.
  ```
  not ok 40 - Monday 09:00, the next digest of a Mon-Fri person: Friday's capped push is held back
  #         have: none
  #         want: 1/1
  ```
- This breaks "capped items appear in the next digest". Each Friday-afternoon burst is lost for anyone who does not work Saturday.
- Fix options:
  - a window from the person's previous digest, or from their last working day's 09:00;
  - or `held_back` as "unread capped items not yet listed in a digest".

### Notes

- **L-1** (PUBLIC execute on pg_net) is still open. The builder says a migration cannot revoke it. That is a coordinator or security decision, outside this QA scope.
- **Cleanup:**
  - scratch container `t12qa-scratch` removed, password file deleted;
  - `kdb-t12qa` brought down;
  - nothing committed or pushed.

FAIL

## Round 3

This round was a combined QA and security re-check (speed rule 2). Head db7d862 is the merge of p1-foundation into 65f9db9. I reviewed `git diff a180f5f 65f9db9` and the build report's "## Round 3".

The merge adds no migration and touches no file in this task. 14_cron is not on p1-foundation, so editing it in place is allowed.

My new probe file is `supabase/tests/delivery/qa_p1t12_r3_probes.test.sql`: 67 assertions, uncommitted, in the QA path.

**Where the results come from:**
- every database result: my private kdb, `kdb-t12qa3`;
- function results: the Node Deno shim (CI runs real Deno);
- nothing from the shared stack, and no local e2e (speed rule 1).

### Gates

| Check | Result |
|---|---|
| `kdb.sh all` on a fresh `up` (33 migrations), timeout 2700 s | `kdb summary: files=58 tests=5052 failed_files=1` (17:58:46Z-18:19:38Z); the one failure is `auth/session_check` #10 only, the known stand-in gap (40/41) |
| My probes `qa_p1t12_r3_probes` | 67/67 |
| Builder `05_round3`, my `qa_p1t12_r2_probes` and `qa_p1t12_probes`, `04_caps_and_providers` | 59/59, 46/46, 71/71, 39/39 (inside the `all` run) |
| Functions (shim): `_shared`, `dispatch`, `digest` | 27/27, 13/13, 6/6 |
| Web `pnpm typecheck`, `pnpm lint`, `prettier --check .` | exit 0, no findings, "All matched files use Prettier code style!" |
| Web `pnpm test` (db7d862) | Test Files 49 passed (49), Tests 756 passed (756) |
| `python spec/spec.py` | ok (113 tables, 1575 columns, 74 enums ...), no git diff |

### D4: null-safe report and claim paths. Fixed.

What my probes cover:
- **Claim:**
  - `p_live = {null, push}` makes only push live, and the email goes provider_off.
  - `p_live = null`, or `{PUSH, Email, ' push'}`, makes nothing live.
- **Report, non-strict:** an entry with channel `'Push'`, `'email '` or no channel is not applied (0 rows). This includes the case where the attempt matches a WhatsApp claim, which is the builder's null-channel hole.
- **Report, strict:**
  - a provider sent as a JSON array (`["web_push"]`), or `gmail ` with a trailing space, is provider_off;
  - push's provider on a WhatsApp claim is provider_off;
  - none of them is stamped.
- **`ok: null`** is treated as not a success, and nothing is stamped.
- **The digest:** `delivery.digest_claim` coalesces `p_email_live` to false, and the public wrapper does the same.
- **Mutant M4** (`v_live := (c = any (p_live)) is not false`, so a null counts as live) is killed only by my probes, 3 failures. 05_round3, 04 and r2 all stay green. The builder's file has no null in `p_live`.

### D5: the held_back_digest_id marker. Fixed.

| Case | Result |
|---|---|
| Mon-Fri person, Thursday 11 Mar 16:00 cap, **Friday 12 a holiday**, then the weekend | no digest on Friday or Saturday |
| Monday 15, **email off** (`digest_claim(..., false)`) | nothing claimed, nothing marked, still `1/1` held back afterwards |
| Tuesday 16, email on | listed `1/1`, marked with `digest:2027-03-16/sent`; Wednesday not listed |
| Friday 5 Mar cap, Monday 8 digest **fails once (retryable)**, the retry at 09:02 is sent | listed both times; marked with Monday's sent digest; Tuesday not listed |
| Digest claimed and **never reported** | listed again the next day |
| Capped item **20 days old**, never in a sent digest | listed (no age window) |
| Builder's file: Friday to Monday, Monday holiday to Tuesday (failed) to Wednesday, 13 → 10 + 3 | pass |

**Can a user write `held_back_digest_id`? No.**
- Authenticated users have UPDATE only on `read_at`, `seen_at`, `done_at` and `snoozed_until`, checked through `information_schema.column_privileges`.
- `update ... set held_back_digest_id` is refused with 42501.
- Writing `actor_id`, `priority` or any `*_state` / `*_detail` column is also refused with 42501.
- `delivery.mark_held_back` and `delivery.held_back` are owner only.

**Mutant M3** (a failed or provider_off digest counts as listed: `d.email_state is not null`) is killed: 05_round3 2, mine 2.

### M-2: caps per (recipient, actor), the ceiling and the system critical exemption. Fixed.

The round 2 starvation probes, repeated with my own fixtures (Wednesday 3 Mar):

| Probe | Result |
|---|---|
| S1: 12 sends 5 critical escalations to 01, then a 6th | 5 go out on push and email; the 6th is rate_limited |
| S2: a system `alert_raised` critical (no actor) 10 minutes later | goes out on push and email (round 2: rate_limited on both) |
| S2: a second system critical in the same group 2 minutes later | also goes (system criticals skip the group rule, by design) |
| Another user's (11) escalation to 01 | goes |
| S2b: 12 sends 25 to 02, then 11 sends 1 | 25 push and 20 email for 12; 11's push and email both go (round 2: email rate_limited) |
| S3: 15 sends 6 critical to each of 11 people | 55 push and 55 email sent, 11 rate_limited (5 per recipient and actor) |
| Email ceiling: 07 and 08 send 20 each to 09, then 10 sends 1 | 40 and 40 go; 10's email is rate_limited, its push goes |
| Push ceiling: 60 pushes to 10, then a user critical and a system critical | the system critical push goes; the user's critical push is rate_limited (the ceiling counts it); both emails go |
| Numbers | 30/20/5 per pair, 5 critical, ceiling 60/40/10, actor 120/60/10 an hour, 600/300/30 a day (builder's assertion, confirmed in the source) |

**Can a user forge a "system" item (no actor)? No.** All of these were refused as an authenticated user (01):
- inserting a notification, for someone else or for themself: 42501, from the RLS insert policy `with check (false)`;
- `threads.notify(..., p_actor => null, ...)`: 42501;
- clearing `actor_id`, or raising `priority`, on their own row: 42501.

All insert paths:
- `pg_proc` has exactly two functions that insert into `public.notifications`: `threads.notify` and `delivery.digest_claim`. A grep of the migrations finds the same two.
- `threads.notify` is owner only.
- Its callers pass the actor as either `new.author_id` (the message triggers, which return early unless `current_person_id()` is the author) or `current_person_id()` (thread updates).
- A null actor therefore arises only from system paths: `auto_resolve`, the future alert engine, or a service-role change. No user request can produce it.
- `remark_escalation` is the only critical kind with a user-caused path, and it always carries the user.

The mutants:
- **M1** (`if v_critical then return` exempts all criticals) is killed: 04 3, 05_round3 2, r2 1, mine 4.
- **M2** (`recent_to` drops its actor filter, so the caps are per recipient again) is killed: 05_round3 8, mine 6.

### L-6: daily actor caps. Fixed.

| Case | Result |
|---|---|
| Push, boundary | actor 13 with 599 pushes 2 to 22 hours ago: the 600th is sent, the 601st is `actor_limited` |
| WhatsApp, boundary | actor 14 with 29 WhatsApp sends: the 30th is claimed, the 31st is `actor_limited` |
| Builder's file | 600 push and 300 email, then actor_limited, then free again once the oldest leave the 24 hours: pass |

### L-7: provider off. Fixed.

**Critical email with email off:**
- It is `provider_wait` at 14:00, and still waiting at 14:29:59.
- At 14:30 it is not looked at yet: the 14:29:59 run set `next_at` one minute later. So the real wait is 30 to 31 minutes, a one-minute granularity and not a defect.
- At 14:31 it becomes `provider_off` and is never sent.

**Other cases:**
- An opted-in critical WhatsApp also waits, and a provider set at 15:20, inside the 30 minutes, gets it claimed.
- A normal push with push off becomes provider_off at once.

**`sync_runs`, one row per (channel, job) per hour:**
- The day's rows are exactly: `dispatch:resend 14:00-14:31`, `dispatch:web_push 16:00-16:00` and `dispatch:whatsapp 15:00-15:00`.
- The runs at 14:29:59, 14:30 and 14:31 updated the 14:00 row and did not add new ones.
- No note contains an id, a title or an address.
- The builder's file covers the hourly roll-up, the new row after an hour, and the digest's own row (`job = digest`).

**`digest_claim(p_email_live)`:**
- `has_function_privilege` gives: anon false, authenticated false, service_role true.
- As an authenticated user, `public.digest_claim(10, false)`, `delivery.digest_claim`, `delivery.claim` and `delivery.note_provider_off` are each refused with 42501.
- Only the service role, which already holds every write, can pass `false`. See security, below.

### The builder's change to `qa_p1t12_r2_probes`

It is fixtures only, and the intent is kept:
- the recipient-cap items for 05, 06 and 10 now come from actor 04;
- the expected values are unchanged;
- under the decided M-2 rule, actorless items are capped only by the ceiling, so without an actor those assertions would test the ceiling instead of the pair cap.

I checked that actor 04's own hourly and daily totals in that file stay under 120/60 and 600/300, so no assertion passes for the wrong reason. The ceiling and actorless cases that the old fixtures used to cover now sit in 05_round3 and in my file.

### Web test count (41 vs 42)

It is not a real problem:
- At 65f9db9, `git ls-tree` has 42 test files (the same 42 as round 2).
- A copy of that tree's `web/`, with this worktree's `node_modules`, collected all 42 files. Four failed only because my copy had no `spec/`, `docs/` or `supabase/` beside it.
- So vitest at 65f9db9 does not skip a file, and the builder's "41 (41)" cannot be reproduced from the tree. It came from that run's environment; I could not trace it further.
- On db7d862 I ran 49/49 files and 756 tests, and CI ran all 49 green.

### Mutants: 4 (speed rule 3), all killed

| # | Change | Killed by (failures) |
|---|---|---|
| M1 | `plan`: `if v_critical then return` (every critical exempt, not only system ones) | 04 (3), 05_round3 (2), r2 (1), r3 (4) |
| M2 | `recent_to`: actor filter replaced by `true` (caps per recipient again) | 05_round3 (8), r3 (6) |
| M3 | `held_back`: `d.email_sent_at <= p_now` becomes `d.email_state is not null` (a failed digest counts as listed) | 05_round3 (2), r3 (2) |
| M4 | `claim`: `v_live := (c = any (p_live)) is not false` (null counts as live) | r3 (3) only |

Each mutant was put inside the test file's own transaction, so it was rolled back.

### Defects

None.

### Notes (not defects)

- **The ceiling also counts criticals that come from users.** Two users who together fill a recipient's hourly push ceiling (30 + 30) can delay a third user's escalation push. That escalation's email still goes while the email ceiling has room. See security L-8.
- **Authenticated users have a table-level INSERT grant on notifications.** It dates from before this task, and the RLS policy `with check (false)` refuses every insert. Revoking it would be cleaner (security Info).
- **Cleanup:**
  - `kdb-t12qa3` brought down;
  - the scratch copy and mutant files deleted; the node_modules junction removed with `rmdir`, not followed;
  - nothing committed or pushed.

PASS

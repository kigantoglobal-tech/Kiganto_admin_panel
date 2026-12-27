# P3-T02 build report, round 1

`sync-meta`: ad accounts, campaigns, ads, daily insights with a 7-day backfill, intraday spend, connection status. Branch p3-t02 from 8e329b3, nothing committed.

**No recorded answers.** No Meta account is connected (Q-24). The fixtures were written by hand from Meta's public reference; every name, id and number is made up. The first real connection has to confirm them (list below).

## Changed files

New:
- `supabase/functions/sync-meta/`: `index.ts`, `meta.ts` (connector and mapping), `fixtures.ts` (a made-up Graph API), `meta.test.ts`, `deno.json`
- `supabase/migrations/20261226020000_30_ads_sync.sql`: `public.ads_sync_targets`, `ads_sync_write`, `ads_sync_done`, `ads_sync_token_refused` (service_role only)
- `supabase/migrations/20261226021000_14f_meta_cron.sql`: `private.sync_registry_meta()`, the two jobs
- `supabase/tests/integrations/03_ads_sync.test.sql`

Shared files, small edits:
- `.github/workflows/ci.yml`: one step for sync-meta
- `supabase/config.jsonc`: `sync-meta`, `verify_jwt` false
- `docs/08-integrations.md`: what was built, setup, what to check
- `supabase/tests/alerts/10_integration_stale.test.sql`: the test's made-up Meta jobs now replace the real ones inside its transaction. Without that, 7 of its 38 tests failed, because Meta has real jobs now.

`_shared/` is unchanged. No table, column, policy, table grant or spec change.

## What was done

- **`meta.spend.hourly`** (:07 and :37): account health, today's spend snapshot, and the metrics of each day since the last read, for the account and per campaign. 3 requests per account.
- **`meta.insights.daily`** (:17 and :47 from 20:00 to 23:59 UTC, 01:47 to 05:17 in India): the last 7 days again (back to the last read after an outage, 90 days at most), campaigns, ads with fatigue inputs, ads that are gone. At least 7 requests per account.
- **An account with no history** gets 35 days on its first nightly reads, so month-to-date pacing is not wrong in its first month. My choice, beyond the brief.
- **Attribution:** `7d_click` and `1d_view` asked for by name in every insights request, and added together. Meta's own `value` is never used: since 10 June 2025 it follows each ad set's setting. No such window in an answer: the number is empty, not 0.
- **Leads, purchases, results:** the first of a fixed list of action types, never a sum of overlapping ones. Results follow the campaign's objective; for the account's total, the objective the team entered. Awareness: empty.
- **Not in INR:** currency stored, `last_error` = `currency_not_inr`, money columns empty, counts kept, no spend snapshot (that column cannot be empty), so no cap alert for such an account.
- **Status:** a refused token (190, 102, HTTP 401) stops the run and marks every Meta account that worked `token_expired`. No access marks that account only. An account that was never read stays `request_sent` with the error code, so no "disconnected" alert fires while partner access is still awaited. Payment states give `payment_issue`; other disabled or closed states give `disconnected`. Both are still read.
- **Unknown accounts:** never created and never asked for.
- **Token:** Authorization header only. Meta's "next" links contain it, so only their cursor is used.
- **Audit log:** accounts, campaigns and ads are audited, so unchanged rows are not written. An ad that delivers still writes one audit row a night.
- `ads_sync_*` takes the same rows for Google Ads (`p_provider` `google_ads`), so P3-T03 may reuse it.

## Commands run and real output

**Function tests** (Node shim; Deno runs only in CI):

```
v26.15.1
ok   money: rupees as text to whole paise, half up, never through a float; anything else is refused
ok   conversions: 7-day click plus 1-day view of the first type in the list, never Meta's own value
ok   account_status and disable_reason to the panel's status
ok   creative formats: only what Meta says for certain
ok   days: the account's today, on both sides of India's
ok   hourly: health, today's spend, and today for the account and each campaign, over pages
ok   daily: 7 days again, campaigns, ads with their fatigue inputs, and ads that are gone
ok   every request: one API version, the token in the header only, and Q-26's windows on every insights request
ok   after an outage the window starts at the last good read; the same window twice is the same rows
ok   an account in dollars: marked, not converted; its day edge is its own
ok   error 190: the run stops, every account is marked together, and no text of Meta's is kept
ok   one account without access is marked alone; a missing permission further on is not a lost account
ok   rate limits: waits as long as Meta says, slows down past 75%, and leaves an account that has to wait too long
ok   a stopped backfill goes on where it was, with its own window and its stage
ok   an answer that is not what was asked for fails or is counted; it is never stored as something else
ok   a full page of ads fits one second request
ok   the database calls: names, arguments, and no text of an error
ok   only the signed cron call gets in, and LIVE_CALLS off calls nothing
ok   the rows that the database test writes are what the connector sends
19 passed, 0 failed (19 tests)
```

`_shared/runner.test.ts`: `33 passed, 0 failed (33 tests)`. Strict `tsc` on `meta.test.ts` and what it imports: exit 0. `index.ts` was not type-checked here (it needs Deno and the npm import); the CI step does it.

**Database**, fresh `kdb.sh up t302`, then `kdb.sh all` once:

```
kdb kdb-t302 ready: 86 migrations
ok alerts/10_integration_stale.test.sql plan=38 ok=38 not_ok=0 errors=0
ok integrations/01_framework.test.sql plan=118 ok=118 not_ok=0 errors=0
ok integrations/02_slow_account.test.sql plan=9 ok=9 not_ok=0 errors=0
ok integrations/03_ads_sync.test.sql plan=42 ok=42 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=120 tests=12634 failed_files=1
```

The one failure is the known stand-in gap. After that run only `docs/08` and one literal in `meta.test.ts` changed; the function tests were run again.

**Runner and SQL in one flow** (scratch script, not in the repository): the real runner and connector over the made-up Graph API, writing through the real SQL as service_role. Three accounts: rupees, dollars, one without access.

```
[sync] meta.insights.daily partial in=19 written=17 unusable=0 targets=3 failed=1 more=1 error=graph.100
[sync] meta.spend.hourly partial in=8 written=6 unusable=0 targets=3 failed=1 more=1 error=graph.100
-- accounts 
900000000000002|Example Export Co|USD|payment_issue|currency_not_inr|t
act_900000000000001|Example Tea Store|INR|connected||t
act_900000000000003||INR|request_sent|graph.100|f
-- days, spend, campaigns, ads, snapshots 
10|760132|3|2|1
[sync] meta.insights.daily partial in=18 written=9 unusable=0 targets=3 failed=1 more=1 error=graph.100
-- the nightly job again 
10|760132|3|2|1
-- launch days 
91001|ACTIVE|2026-12-23
91002|PAUSED|
91005|ACTIVE|2026-12-24
[sync] meta.spend.hourly failed in=0 written=0 unusable=0 targets=3 failed=0 more=1 error=graph.190
-- error 190 
900000000000002|Example Export Co|USD|token_expired|graph.190|t
act_900000000000001|Example Tea Store|INR|token_expired|graph.190|t
act_900000000000003||INR|request_sent|graph.100|f
token_expired|graph.190
[sync] meta.spend.hourly partial in=15 written=14 unusable=0 targets=3 failed=1 more=1 error=graph.100
-- a new token 
900000000000002|Example Export Co|USD|payment_issue|currency_not_inr|t
act_900000000000001|Example Tea Store|INR|connected||t
act_900000000000003||INR|request_sent|graph.100|f
-- runs 
meta.insights.daily|partial|graph.100|19|17|3|1|t
meta.spend.hourly|partial|graph.100|8|6|3|1|f
meta.insights.daily|partial|graph.100|18|9|3|1|t
meta.spend.hourly|failed|graph.190|0|0|3|0|
meta.spend.hourly|partial|graph.100|15|14|3|1|t
-- token anywhere 
0
```

The first hourly run has `up_to_date` f and 8 of its 9 rows: only the dollar account's campaign page is missing. The script starts a new psql for every call, so I read this as the 40 seconds running out (the run then shows its first error, `graph.100`). The next good run read it. I did not inspect the saved place to prove it.

In CI the two halves are tied together: `meta.test.ts` compares the rows in `03_ads_sync.test.sql` with what the connector sends.

**Mutants** (4, all caught, all undone):

| Mutant | Caught by |
|---|---|
| Meta's `value` instead of our windows | 4 function tests |
| dollars stored as paise | 1 function test |
| the day of the last read outside India not read again | 2 function tests |
| a refusal overwrites an awaited account (SQL) | 2 pgTAP tests |

**Spec:** `python spec/spec.py` leaves no diff. Web gates were not run: nothing under `web/` changed.

## Acceptance criteria

| Criterion | Evidence |
|---|---|
| Fixture tests for mapping | money, conversions, statuses, formats, hourly and daily rows; pgTAP B to D |
| Pagination | hourly over pages; a stopped backfill goes on at its page |
| Rate limit backoff | waits what Meta says, slows down past 75%, leaves an account that has to wait too long |
| Error 190 sets `token_expired` | function test, pgTAP E, and the flow above |

Also tested: the outage window, one account without access, another currency, a day edge in another time zone, the same window twice.

## TODO(Q-xx) defaults used

- **Q-26:** 7-day click, 1-day view (`ATTRIBUTION` in `meta.ts`).
- **Q-24:** one read-only system user, "Kiganto OS". Setup steps are in `docs/08`.

## Needed later or outside the write paths

- **Types:** four new public functions, so `web/src/types/database.ts` must be regenerated.
- **P3-T04:** the rules `ad_spend_cap` and `ad_account_disconnected` are already named in the connector and run after a sync once they exist. Its pages should know that:
  - a day without delivery has no row;
  - `launched_on` is empty for a campaign that began before we read it;
  - a reel shows as `video`;
  - picture links expire;
  - an account of a client who left is still read;
  - the fatigue limits (3.5 and 30%) are fixed in `ads_sync_write`, because no setting for them exists.
- **Same account twice:** `act_123` and `123` count as two different accounts for the unique key, so the team could enter one account twice. Not changed here.
- **P3-T05** shares this connection. Free minutes: :00, :27, :57.

## What only a real connection can prove

1. The token works in the `Authorization` header. Meta's Marketing API pages show it as a parameter; the header is documented for WhatsApp on the same host.
2. Actions carry `7d_click` and `1d_view` numbers, and their sum matches Ads Manager. Compare 7 days of one account.
3. `time_ranges` answers name exactly the ranges asked for, and the `ad.id` filter works. If not, ads are counted as unusable or the account shows an error; nothing wrong is stored.
4. The error subcode 33 for "no such account", and which error a missing partner access really gives.
5. Page sizes and the 40 seconds for the biggest account, and the lower limits before Full access.
6. Format detection, and whether archived ads are listed as asked.

## Meta pages read (26 December 2026)

- [Versions](https://developers.facebook.com/docs/graph-api/changelog/versions/) and [v26.0](https://developers.facebook.com/docs/graph-api/changelog/version26.0): v26.0 is current, since 29 July 2026. The versions page still lists v25.0 as the newest Marketing API; Meta's v26 announcement covers both.
- [Insights](https://developers.facebook.com/docs/marketing-api/reference/ad-account/insights/), [insights limits](https://developers.facebook.com/docs/marketing-api/insights/best-practices/), [action stats](https://developers.facebook.com/docs/marketing-api/reference/ads-action-stats/), [2025 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2025)
- [Rate limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/), [errors](https://developers.facebook.com/docs/graph-api/guides/error-handling/), [paging](https://developers.facebook.com/docs/graph-api/results/)
- [Ad account](https://developers.facebook.com/docs/marketing-api/reference/ad-account/), [campaign](https://developers.facebook.com/docs/marketing-api/reference/ad-campaign-group/), [campaign list](https://developers.facebook.com/docs/marketing-api/reference/ad-account/campaigns/), [ad](https://developers.facebook.com/docs/marketing-api/reference/adgroup/), [ad list](https://developers.facebook.com/docs/marketing-api/reference/ad-account/ads/), [creative](https://developers.facebook.com/docs/marketing-api/reference/ad-creative/), [currencies](https://developers.facebook.com/docs/marketing-api/currencies)
- [Authorization](https://developers.facebook.com/docs/marketing-api/get-started/authorization/), [system user tokens](https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens)

Not found on these pages, taken from general knowledge: subcode 33, error 803, `collection_thumbnails`, the `ad.id` filter, that budgets are in paise, and that spend is in rupees.

# Round 2

Answers `P3-T02-review.md` (FAIL: 4 Medium, 5 Low). Started from df87fad. The two unmerged migrations were changed in place. Nothing committed. Where round 1 above says something else (times, 7 days, `act_123`, the open point "same account twice"), this part holds.

## What was fixed

| Point | Fix | Test that holds it |
|---|---|---|
| **M-1** 35 days lost | New column `ad_accounts.history_read_at` (spec). Set when a nightly read of the account ends; `is_new` now means it is empty. Both providers | `meta.test.ts` "35 days until a nightly read was finished" (access after 10 days; campaigns refused half way). `03_ads_sync`: the same in SQL, and for a Google account |
| **M-2** entered twice | Check `ad_accounts_external_id_digits`: digits only, no leading zero, 3 to 24 digits, for **both** platforms. `act_123` is refused, and a second `123` by the unique key | `03_ads_sync`: 7 spellings |
| **M-3** late with 10 accounts | `openFirst` in the runner, set by both Meta jobs: a run goes on with what the last one left open before it asks the others. Times: hourly at :07, :27, :47; nightly every 10 minutes from 20:02 to 23:52 UTC | `meta.test.ts` runs the real runner with 30 accounts of 60 ads at the times read from the migration. `runner.test.ts` "openFirst" |
| **M-4** false alert | The runner knows `Target.awaited` (never read, access not given yet). When there are no others the run closes as `no_accounts` | `runner.test.ts`, `meta.test.ts`; `03_ads_sync`: a late source is no longer late after such a run |
| **L-1** | 8 days: today and the 7 whole days before it | "daily: today and 7 whole days again" |
| **L-2** | `docs/08` setup: app given to the system user, under 15% errors, `LIVE_CALLS` reminder (one switch for email, push, WhatsApp and Calendar too), and that the page to enter accounts comes with P3-T04, so steps 4 to 6 wait for it | |
| **L-3** | A 403 without Meta's body on a later request: `http_403`, health unchanged. On the account's own request it still means no access | "one account without access is marked alone" |
| **L-4** | Zero characters and half surrogate pairs are taken out of texts | "an answer that is not what was asked for" |
| **L-5** | Three tests: more pages without a cursor; the same campaign number in two accounts; a refused token leaves a **connected** Google account alone | `meta.test.ts`, `03_ads_sync` |

**M-3, what I tried.** I first also blocked a new round while anything was open. The simulation showed that this changes nothing, and a mutant without it passed every test, so I took it out. Going on with the open ones first is what helps. A slow account still gets half of the time at most, and the 33 old runner tests are unchanged.

## The review's simulation again

1.2 s a request, 0.05 s a database call, 60 ads each, 8 days, the real runner and connector. "Good up to": the oldest value just before a run.

| Accounts | Hourly (limit 3 h) | Nightly (limit 30 h) |
|---|---|---|
| 10 | 0.3 h | 21.2 h |
| 20 | 1.3 h | 22.0 h |
| **30** | **2.0 h** | **23.0 h** |
| 40 | 2.7 h | 23.8 h |
| 30, new times but the old runner | 2.7 h | 46.7 h, late |
| 30, old nightly times but the new runner | | 69.0 h, late |
| 30, at 2 s a request and 0.2 s a database call | 3.7 h, late | 45.5 h, late |

**The last line is the limit of this fix:** if Meta answers much slower than assumed, 30 accounts need more times in `private.sync_registry_meta()`. The page and the alert will say so. Real speed can only be measured on a real connection.

## Commands run and real output

```
function tests (Node shim)
  sync-meta/meta.test.ts      22 passed, 0 failed (22 tests)
  _shared/runner.test.ts      35 passed, 0 failed (35 tests)     33 old ones, 2 new
strict tsc on both test files and what they import: exit 0

kdb.sh up t302: 87 migrations; integrations/, alerts/, rls/, schema/, threads/02, triggers/audit*
kdb summary: files=69 tests=9665 failed_files=0
  integrations/01 118, 02 9, 03 51; alerts/10 38; rls/27 103; schema/00_spec_columns 2564
python spec/spec.py twice: no further diff (1633 columns, 2564 schema tests)
```

After that run one test in `03_ads_sync` was made stronger (M-4) and the file run again: 51 of 51. One comment line of `20261226021000` also changed. Not run: `kdb.sh all` (as told), Deno, web. `kdb-t302` is removed.

**Mutants** (2, both caught, undone):
- the runner ignores `openFirst`: 1 runner test and the test with 30 accounts fail;
- a campaign looked up without its account (survived in the review): 1 pgTAP test fails.

A third change, dropping the extra rule on new rounds, is the one described under M-3. The review's other two survivors now have tests, but I did not run those mutants again.

## Changed files in this round

- `supabase/functions/_shared/connector.ts` (`openFirst`, `Target.awaited`), `runner.ts`, `runner.test.ts`
- `supabase/functions/sync-meta/` (`meta.ts`, `fixtures.ts`, `meta.test.ts`), both `20261226020000` and `20261226021000`, `03_ads_sync.test.sql`
- `spec/spec.py` (one column, one description) and its generated files, `docs/08-integrations.md`, `ci.yml` (sync-meta's test may read the migrations)
- `rls/27`: the guard list names `history_read_at`. `alerts/10`, `rls/16`, `rls/24`, `rls/29`, `threads/02`: made-up account numbers are digits now

The guard list (`private.column_guard_rules`) is changed in place, one line, as P3-T01 did, so other branches' lines stay.

## For P3-T03

- `ads_sync_targets(p_provider)` returns one more column: `awaited boolean`. Put it on the target.
- `ads_sync_done(p_ad_account_id, p_read_to, p_error, p_status, p_history_read boolean default false)`. The nightly job must send `true`, or `is_new` never ends.
- `is_new` means `ad_accounts.history_read_at is null`.
- Google customer ids: digits only, checked by the database.
- Set `openFirst: true` when the accounts need more than one run.
- `ads_sync_write` is unchanged. Names with a zero character must be cleaned in TypeScript, as `text()` in `meta.ts` does.

## Open

- **Types must be regenerated:** `ad_accounts.history_read_at`, `ads_sync_targets.awaited`, `ads_sync_done.p_history_read`.
- Free minutes for P3-T05 on this connection: :17, :37, :57.
- More than about 33 awaited accounts and none working: one run cannot ask them all, so it can still end as `failed`. Not handled.
- The button names for giving an app to a system user are from general knowledge; the review could not open Meta's help page either.

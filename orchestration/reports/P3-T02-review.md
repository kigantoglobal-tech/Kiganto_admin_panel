# P3-T02 review: security and QA, round 1

Independent review of commit 6b5ae72, on the merged head df87fad (87 migrations). Nothing in the code was changed. Private database `kdb-t302r`, removed at the end. No call to Meta, no account, no `.env*` file. Probes ran the real connector and runner over the real SQL as `service_role`, with a made-up Graph API.

**Result: FAIL.** Access and token handling are sound. Two Medium faults leave wrong or missing money figures without saying so (M-1, M-2). Two more Medium faults give false or missing alerts (M-3, M-4).

## 1. Security

No High and no Medium finding.

| Checked | Result |
|---|---|
| Token in addresses, logs, `sync_runs`, audit log, account and connection rows, the function's answer | Not found, over 22 kinds of failure in 2 places each. Meta's text with the token in it, a token in the body of a 502, and a token in a network error were all tried |
| Meta's `next` link | Never followed. A `next` to another host was given: only `graph.facebook.com` was asked. A cursor holding a link and the token: refused, `unsafe_cursor`, token in no address |
| `ads_sync_*` (4), `ads_platform`, `sync_registry_meta`, `call_sync_job` | anon, authenticated and authenticator: 42501 on each. service_role: the four public ones only. `search_path` fixed on all |
| Wrong provider, brand or account | An unknown provider or null: no account, nothing changed. An unknown account, null or an object instead of rows: 22023. `ad_account_id` or `brand_id` inside a row is ignored: the row went to the account of the argument |
| `LIVE_CALLS` off | 0 requests |
| Cron | On a staging setting two jobs exist, each calling `private.call_sync_job`. Scheduling twice leaves two. The function answers 401 without the signature |
| Who reads the money | Policies unchanged. Of the 14 seeded people, the finance, HR, talent, operations head, sales executive, sales operations and Portal Admin ones see 0 rows of the brand's accounts, days and snapshots; anon 42501 |
| Names from Meta | Stored as text (`<script>`, `=HYPERLINK(...)`). No page shows them yet. P3-T04 must keep React's escaping, and any CSV export must guard cells that start with `=` |

`ads_sync_write` does not check that the account is of the caller's platform. Only `service_role` can call it and the ids come from `ads_sync_targets`, so this is a note, not a finding.

## 2. QA

### Medium

**M-1. The 35-day first read can be lost for good, and nothing says so.** `20261226020000_30_ads_sync.sql:26-28`, `supabase/functions/sync-meta/meta.ts:157-161`.
`is_new` turns false as soon as one account total older than a week is stored, not when the first read is finished. After that only 7 days, or the days since the last try, are read. Both ways were reproduced:

- *Access given more than a week after the account was entered.* Meta sync running, account entered 10 days ago, access given today. The hourly run reads those 10 days and writes a total older than a week; that night the account is not new any more. Stored: 11 days (16 to 26 December) instead of 35, for the account and its campaigns. Still so after the next night. With access after 5 days: 35 days, right.
- *One failure during the first nightly read.* The totals are written first, then Meta fails on the campaign page (code 2 four times, or `100/1487534`, "too much data"). The next run is `ok`. Stored: 35 days for the account, **7 days for its campaigns**.

In both cases the account says `connected`, no error, up to date. Effect: month-to-date spend is too low, so budget pacing (ADS-02) reads about 42% for an account that spends evenly, and P3-T04's pacing alert would fire. CPL, CPA and ROAS of the month miss days. This also contradicts the comment at the top of `meta.ts` ("so that month to date is whole").
*Fix:* decide "new" by whether a nightly read of this account was ever finished (a column through the spec), not by the rows. Add both cases as tests.

**M-2. One account entered as `act_123` and as `123` is read twice, and a brand's spend doubles.** `meta.ts:560`, `docs/08-integrations.md:50`.
Entered both ways: both rows accepted, both `connected`, today's spend of the brand 20,000 paise where Meta says 10,000. The unique key does not see it. The builder reported this as open. The sync now treats the two as the same account and docs/08 tells the team that both forms are right, so it belongs here.
*Fix:* store one form (a trigger or check on `ad_accounts` for Meta), refuse the second. The spec's text says `act_...`.

**M-3. From about 10 accounts the nightly job is late, which also silences the ads alerts.** `20261226021000_14f_meta_cron.sql:11-12`.
Simulated with the real runner, 6 days, 1.2 s for each request to Meta and 0.05 s for each database call (my assumption):

| Accounts | Nightly: oldest "last good sync" | Hourly: oldest "last good sync" |
|---|---|---|
| 5 (60 ads each) | 22 h | |
| 10 (60 ads each) | 48 h, stale alert | 0.5 h |
| 10 (60 ads each, 0.6 s a request) | 22 h | |
| 15 (10 ads each) | 48 h, stale alert | 1.5 h |
| 20 (10 ads each) | 49.5 h, stale alert | 2.5 h |
| 30 | 98.5 h (60 ads each), stale alert | 4 h, stale alert |

The limits are 30 and 3 hours. 10 accounts need about 115 s of work and the night has 320 s, but each run begins a new round over all accounts before the unfinished ones are done, so most of a night is spent on reading again. With 10 accounts each one was still read within 23.5 hours; the "good up to" time was not. `alerts.source_stale('meta')` is then true, and docs/08 tells P3-T04's rules to stay silent while it is: a late nightly job would also switch off the hourly cap alert.
*Fix:* more nightly times (for example every 10 minutes, on minutes the hourly job does not use) and a third hourly time, as docs/08 "How to add a connector" already asks; or let the runner finish what is open before it begins a new round (P3-T01 code). Then repeat this table.

**M-4. A false "Data out of date: Meta" (high) while access is awaited.** `_shared/runner.ts` `complete()`, seen first with this connector.
Connection set up, the only account entered, partner access not given yet: every run is `failed`, `graph.100`. After 3 hours `integration_stale` opened: "No sync has read every account since ... Figures from it may be old." No figures exist. This is the normal first step of the setup in docs/08. With one working account beside the awaited one there is no alert (checked), and with no account at all the run counts as good (read in the code, not tried).
*Fix:* when every account is only "no access" and none was ever read, close the run as `no_accounts` is closed.

### Low

- **L-1. The night re-reads 6 whole days, not 7.** The first run at 01:47 counts the new day, 2 hours old, as one of the 7: on 26 December it asks for 20 to 26. A conversion that Meta adds to the 19th that night is never read, though the click window is 7 days. Meta's page says figures can change for 28 days. Suggested: 8 days or more, or 28 days once a week. `meta.ts:557`.
- **L-2. Setup steps, `docs/08-integrations.md:56-61`.** (a) Step 4 says to enter the accounts in the panel or import `ad_accounts.csv`. No page for it exists before P3-T04, and `templates/import/README.md` says no uploader may load that file. (b) Assigning the app to the system user is missing: Meta says the system user must install the app before a token can be made, and step 3 would stop there. (c) Full access also needs an error rate under 15%. (d) Step 5 should repeat that `LIVE_CALLS` turns on email, push and WhatsApp too. The rest agrees with Meta's pages, and the order is understandable.
- **L-3. An HTTP 403 without Meta's error body marks the account `access_removed` even when it comes from a later request** (tried on the campaign days), against the rule at `meta.ts:403`. It mends itself with the next good run, but would raise a disconnected alert.
- **L-4. A zero character in one name stops the whole account:** Postgres refuses the page, `connector_error`, every run. Unlikely from Meta.
- **L-5. Tests do not hold three rules** (see mutants): "more pages but no cursor" fails (`meta.ts:446`); the same campaign id in two accounts; a refused token leaves the other platform alone (the Google account in the test is `request_sent`, so it could not change anyway).

### The first hourly run "not up to date"

Cause proven: the 40 seconds ran out. In 60 runs over the builder's fixtures, with a random 1.2 to 4.5 s for each database call (one `kdb.sh psql` call took 1.4 to 1.5 s here with the PC quiet), 27 were not up to date, and none of them had ended before 40 s. Four gave exactly the builder's result (8 read, 6 written, 1 failed, `graph.100`), with the dollar account's campaign page left. In all four the next run was up to date. At no delay it does not happen.
In real use it happens when there is more work than 40 seconds, not with 3 accounts. It loses nothing: the place is saved. When it happens every time, it is M-3.

### Acceptance

| Criterion | Own probe | Result |
|---|---|---|
| Mapping | Whole flow into the tables; money as text into paise, half up (950.505 is 95051); dollars: by the builder's tests | Met |
| Pagination | Same cursor again: `page_repeats`, the other account read. Always new cursors: ended after 999 pages over 28 runs, `too_many_pages`. Empty page with a next: goes on | Met |
| Rate limit backoff | 4, 17, 80004: waits 1, 2, 4, 8 s, then leaves the account for the next run and reads the other | Met |
| 190 sets `token_expired` | 190 with 460, 463, 467 and 492, 102, and 401: run stops, connection and every working account marked. A new token: all back to connected | Met |

### Other checks

- **Errors:** 10, 200, 803 and `100/33` on the account itself: only that account, `access_removed`. On later requests: health stays, the code is shown. 2, 500, 502, timeout, dropped line, broken JSON: tried 4 times, 7 s, account keeps its health, the other is read. An empty body or an error inside a 200: failed, nothing wrong stored.
- **Days:** the run at 00:07 reads yesterday again and closes it (90,010 to 95,051 paise). For Los Angeles, Auckland and Dubai every day was read again after it had ended there.
- **Outage of 100 days:** 90 days read, 28 September on, account and campaigns. Older days stay missing (documented). An account not in rupees and a second run without doubling: as in the builder's tests, which passed here.
- **Locks:** two runs at once: one `ok`, one `busy`. A crashed run: `busy` until its lease ends, then closed as `lease_expired` and the next one runs.
- **Conversions:** one action type is taken, never a sum of types. Click and view numbers are added. Meta's reference has them as separate windows and does not say how they add up, so the 7-day comparison with Ads Manager has to stay on the checklist. Messaging campaigns get 0 or few results; the first comparison should look at one.
- **Campaigns and ads:** renamed and paused: changed. Archived ad: `archived`. A campaign Meta no longer lists at all keeps its last status.
- **Alerts:** `integration_stale` raises and clears. `ad_creatives.fatigued` was set (3.6 and -40%) and cleared (-20%). The rules for spend cap, disconnected account and fatigue **do not exist yet** (P3-T04), so raising and clearing them could not be tested; only their input rows were.
- **`alerts/10`:** the change is right and not weaker. It replaces the real Meta jobs inside a rolled-back transaction, and all 38 checks stand.

### Numbers

- Function tests, Node shim: sync-meta 19 passed, 0 failed; `_shared/runner` 33 passed, 0 failed.
- pgTAP: `integrations/01` 118, `02` 9, `03` 42, `alerts/10` 38, `alerts/01` 27, `rls/01` 35, `rls/02` 16: 285 tests, 0 failed.
- Mutants, 4, none in the worktree: a missing permission further on counts as lost access: caught. More pages without a cursor taken as the end: **survived**. Campaign looked up without its account: **survived**. Refused token marks every platform: **survived**. The code is right in all three; the tests do not hold it (L-5).

### Not checked

- Anything against the real Meta: header token, shapes, page sizes, speed. M-3's table rests on assumed speeds.
- Deno's type check and tests (CI only), the full pgTAP suite (coordinator), web and e2e.
- Meta's help page for system users could not be read, so L-2 (b) rests on Meta's developer page about the same steps.

FAIL

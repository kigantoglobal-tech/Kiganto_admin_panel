# P3-T03 build report, round 1

`sync-google-ads`: client accounts and their health, today's spend, daily metrics per account and campaign with search impression share, campaigns. Branch p3-t03, on top of p3-t02 with its round 2 (caa466f). Nothing committed.

**No recorded answers.** No Google Ads account is connected (Q-23). The fixtures were written by hand from Google's v26 reference; every name, id and number is made up.

## Changed files

New:
- `supabase/functions/sync-google-ads/`: `index.ts`, `google.ts` (connector and mapping), `errors.ts` (Google's errors), `fixtures.ts` (a made-up Google Ads API), `google.test.ts`, `deno.json`
- `supabase/migrations/20261226160000_30b_google_ads.sql`: two columns, `public.ads_sync_write_google`, `public.sync_run_operations` (both service_role only)
- `supabase/migrations/20261226161000_14g_google_ads_cron.sql`: `private.sync_registry_google_ads()`, the two jobs
- `supabase/tests/integrations/04_google_ads.test.sql`

Shared files, small edits:
- `spec/spec.py`: `ad_metrics_daily.search_impression_share`, `sync_runs.operations`; the generated files follow (`docs/05`, `docs/06`, `spec/schema.json`, `spec/schema.sql`, `schema/00_spec_columns.test.sql`)
- `.github/workflows/ci.yml`: one step
- `supabase/config.jsonc`: `sync-google-ads`, `verify_jwt` false
- `docs/08-integrations.md`: the Google Ads section, one row of the summary table, one line in "How to add a connector"

`_shared/`, `sync-meta`, the `ads_sync_*` functions and `alerts/10` are as in p3-t02.

I had edited `_shared/runner.ts`, `_shared/connector.ts` and `alerts/10` before the message that the Meta round was changing them. I took those edits back before joining its round. The operations count now goes through a function of its own.

## What was done

- **`google_ads.spend.hourly`** (:14 and :44): account health, today's spend snapshot, and the metrics of each day since the last read. 4 queries per account.
- **`google_ads.metrics.daily`** (:04, :24, :34, :54 from 20:00 to 23:59 UTC; 01:34 to 05:24 in India): the last 7 full days again and today, then every campaign. After an outage back to the last read, 90 days at most; 35 days until a nightly read of the account was finished once. 5 queries per account.
- **From the Meta round:** `awaited` on the target, `p_history_read` true from the nightly job, `openFirst`.

## The API today, and where the brief and docs/08 differed

- **No developer token.** Google ended it on 9 September 2026. Access belongs to the Google Cloud project of the key; the header is ignored now and will be refused in a later version. So none is sent, and there is no developer token to apply for. The application is for the access level: Explorer, then Basic.
- **v26** is current (14 October 2026) and ends in November 2027.
- **One `searchStream` query is one operation**, also one that Google refuses. In 24 hours: Explorer 2,880, Basic 15,000, Standard unlimited.
- **Campaigns:** the start date is `start_date_time` since v23.
- **Impression share** cannot be asked for together with the conversion category, so conversions by category are a query of their own.

## Decisions (defaults instead of questions)

- **Key, TODO(Q-23):** a service account (default, because it does not stop when a person leaves) or a person's refresh token. Both work; the Vault secret `integ_google_ads` is one JSON object.
- **Results** are `metrics.conversions`, the actions the account optimises for. **Leads:** the categories lead form, phone call, message, imported lead, contact, quote, appointment. Qualified and converted leads are later stages of the same lead and are not added. Sign-ups are not counted as leads. **Purchases:** purchase and store sale. **Revenue** is the value of those only: docs/08 named `conversions_value`, but that includes values people put on leads.
- **Money:** added up in micros, rounded once, half up.
- **Not in INR:** as for Meta.
- **Search impression share** had no column, so I added one. It is stored per day and must not be averaged.
- **Campaign words:** status as Meta's (`ACTIVE`, `PAUSED`, `DELETED`). A budget shared by several campaigns stays empty. A campaign that was removed before we knew it is not brought in.
- **Not read:** single ads (`ad_creatives`), because docs/08 names customers, campaigns and metrics for Google, and Google has no frequency for the fatigue rule. The spec does say that Google fills `ad_creatives` too. Change history is not read, because docs/08 does not ask for it.
- **Errors:** Google names its errors and the framework stores numbers, so a code is Google's error group times 100 plus its value (`google.902`). The table is in docs/08. A fault of our own project (not approved, terms not signed) marks no account as lost.
- **Daily limit reached:** the run stops after two accounts and the next one goes on, because every try counts too.
- **Three small helpers** (`scaled`, `dayIn`, `accountWindow`) are imported from `sync-meta/meta.ts`. A shared file `_shared/ads.ts` would be better; I did not move them, because that file was being changed.

## Commands run and real output

**Function tests** (Node v26.15.1 with a shim; Deno runs only in CI):

```
ok   money: micros to paise in whole numbers, half up, once; anything else is refused
ok   customer status to the panel's status
ok   hourly: health, today's spend, and today for the account and each campaign; its operations are counted
ok   daily: the last 7 full days again and today, then every campaign
ok   every request: one version, the manager in its header, the token in a header only
ok   a service account signs its own request; its key goes nowhere
ok   after an outage every day since the last read, 90 at most; the same window twice is the same rows
ok   an account in dollars: marked, not converted; its days are its own
ok   a refused key: the run stops, every account is marked together, and no text of Google's is kept
ok   one account without access is marked alone; the others are read
ok   Google's errors: what is the account's fault, ours, and nobody's
ok   limits: a named wait is waited out; the daily limit ends the run and is not hammered
ok   a stopped backfill goes on where it was; campaigns come in pages by id
ok   an answer that is not what was asked for fails or is counted; it is never stored as something else
ok   the database calls: names, arguments, and no text of an error
ok   only the signed cron call gets in, and LIVE_CALLS off calls nothing
ok   the rows that the database test writes are what the connector sends
17 passed, 0 failed (17 tests)
```

`_shared/runner.test.ts`: 35 passed, 0 failed. `sync-meta/meta.test.ts`: 22 passed, 0 failed. Strict `tsc` on `google.test.ts` and what it imports: exit 0. `index.ts` was not type-checked here (it needs Deno and the npm import); the CI step does it.

**Database**, fresh `kdb.sh up t303` on the joined tree. Files: integrations/, alerts/, schema/ and rls/. Not `kdb.sh all`, as the brief says.

```
ok integrations/04_google_ads.test.sql plan=26 ok=26 not_ok=0 errors=0
ok alerts/10_integration_stale.test.sql plan=38 ok=38 not_ok=0 errors=0
ok integrations/01_framework.test.sql plan=118 ok=118 not_ok=0 errors=0
ok integrations/02_slow_account.test.sql plan=9 ok=9 not_ok=0 errors=0
ok integrations/03_ads_sync.test.sql plan=51 ok=51 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2589 ok=2589 not_ok=0 errors=0
kdb summary: files=70 tests=9657 failed_files=0
```

**The whole flow once** (scratch script, not in the repository): the real runner and connector over the made-up API, writing through the real SQL as service_role. Three accounts: rupees, dollars, one not linked.

```
[sync] google_ads.metrics.daily partial in=17 written=16 unusable=0 targets=3 failed=1 more=1 error=google.902
[sync] google_ads.spend.hourly partial in=9 written=7 unusable=0 targets=3 failed=1 more=1 error=google.902
-- accounts
9000000011|Example Tea Store|INR|connected||t
9000000012|Example Export Co|USD|connected|currency_not_inr|t
9000000013||INR|request_sent|google.902|f
-- days, spend, shares, campaigns, snapshots
11|801142|4|3|1
[sync] google_ads.metrics.daily partial in=15 written=9 unusable=0 targets=3 failed=1 more=1 error=google.902
-- the nightly job again
11|801142|4|3|1
-- first nightly read finished
9000000011|t
9000000012|t
9000000013|f
-- campaigns
70001|Campaign 1|ACTIVE|SEARCH|250000
70002|Campaign 2|PAUSED|PERFORMANCE_MAX|
70005|Campaign 5|ACTIVE|VIDEO|
[sync] google_ads.spend.hourly failed in=0 written=0 unusable=0 targets=3 failed=0 more=1 error=google.1718
-- a revoked key
9000000011|Example Tea Store|INR|token_expired|google.1718|t
9000000012|Example Export Co|USD|token_expired|google.1718|t
9000000013||INR|request_sent|google.902|f
token_expired|google.1718
[sync] google_ads.spend.hourly partial in=18 written=15 unusable=0 targets=3 failed=1 more=1 error=google.902
-- a new key
9000000011|Example Tea Store|INR|connected||t
9000000012|Example Export Co|USD|connected|currency_not_inr|t
9000000013||INR|request_sent|google.902|f
-- runs: job, status, error, in, written, accounts, failed, operations, up to date
google_ads.metrics.daily|partial|google.902|17|16|3|1|29|t
google_ads.spend.hourly|partial|google.902|9|7|3|1|9|t
google_ads.metrics.daily|partial|google.902|15|9|3|1|11|t
google_ads.spend.hourly|failed|google.1718|0|0|3|0|4|
google_ads.spend.hourly|partial|google.902|18|15|3|1|18|t
-- a secret anywhere
0
```

**How many accounts fit** (scratch script: the real runner and connector on a virtual clock, 6 days of the real cron times, 0.05 s for a database call; the speed of Google is my assumption):

```
10 accounts, 0.6 s a request: hourly at worst 0.5 h old, nightly 20.2 h, operations 2720 a day
30 accounts, 0.6 s a request: hourly at worst 1.5 h old, nightly 21.0 h, operations 6896 a day
60 accounts, 0.6 s a request: hourly at worst 2.5 h old, nightly 21.8 h, operations 6896 a day
10 accounts, 1.2 s a request: hourly at worst 0.5 h old, nightly 20.2 h, operations 2720 a day
30 accounts, 1.2 s a request: hourly at worst 1.5 h old, nightly 21.8 h, operations 3680 a day
40 accounts, 1.2 s a request: hourly at worst 2.5 h old, nightly 22.2 h, operations 3680 a day
60 accounts, 1.2 s a request: hourly at worst 3.5 h old, nightly 23.2 h, operations 3680 a day
```

The stale limits are 3 and 30 hours. So about 40 accounts fit at the slower speed and 60 at the faster one. Explorer is enough for about 10 accounts; Basic for all of these.

**Mutants** (4, none in the worktree, all caught):

| Mutant | Caught by |
|---|---|
| pages of a long window overlap by a day | 1 function test |
| an error in the middle of a good answer is ignored | 1 function test |
| the impression share is written to every campaign of the day (SQL) | 2 pgTAP checks |
| the operations of a closed run can still change (SQL) | 1 pgTAP check |

**Spec:** `python spec/spec.py` was run after the last change to the spec: 114 tables, 1657 columns. Web gates were not run: nothing under `web/` changed.

## Acceptance criteria

| Criterion | Evidence |
|---|---|
| Fixture tests | 17 function tests, 26 pgTAP checks, the flow above |
| Operation count per run logged | `sync_runs.operations`: function test, pgTAP B, and the runs in the flow |

## Needed later or outside the write paths

- **Types must be regenerated:** two columns, two functions.
- **Sync runs page:** does not show `operations` yet. The integrations page shows `google.*` codes as "The provider refused the request".
- **P3-T04:** a page to enter the accounts; the points under "For the Ads pages" in docs/08; the rules `ad_spend_cap` and `ad_account_disconnected` are already named in the connector and run once they exist.
- **docs/02 line 450** still says the ads syncs run hourly at :00 and nightly at 03:00. Not changed.

## What only a real account can prove

1. That a number that is 0 is sent as 0 and not left out. If Google leaves it out, a day without cost is counted as unusable: visible, and nothing wrong is stored.
2. The error shape inside a `searchStream` list, and what Google says for an account whose link is not accepted yet.
3. Cost, conversions and value of 7 days against the Google Ads page, and which categories the clients' conversion actions have.
4. That Read only access is enough for the service account.
5. The seconds a run takes, and that 9 days of the biggest account stay under 5 MB.

## Google pages read (26 December 2026)

- [Versions and end dates](https://developers.google.com/google-ads/api/docs/sunset-dates), [release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- [Developer tokens](https://developers.google.com/google-ads/api/docs/get-started/dev-token), [access levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels), [quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- [REST sign-in](https://developers.google.com/google-ads/api/rest/auth), [REST search](https://developers.google.com/google-ads/api/rest/common/search), [call structure](https://developers.google.com/google-ads/api/docs/concepts/call-structure), [service accounts](https://developers.google.com/google-ads/api/docs/oauth/service-accounts)
- [Error types](https://developers.google.com/google-ads/api/docs/best-practices/error-types), [common errors](https://developers.google.com/google-ads/api/docs/common-errors), [zero metrics](https://developers.google.com/google-ads/api/docs/reporting/zero-metrics), [date ranges](https://developers.google.com/google-ads/api/docs/query/date-ranges)
- The v26 field reference and Google's published [v26 definitions](https://github.com/googleapis/googleapis/tree/master/google/ads/googleads/v26) (metrics, segments, campaign, customer, error lists)
- [Linking accounts to a manager account](https://support.google.com/google-ads/answer/7459601)

Not found on these pages, taken from general knowledge: that a `searchStream` error comes inside a list, and that JSON sends whole numbers as text.

---

# Round 2 (after P3-T03-review.md)

On 54e14db. Nothing committed. Where round 1 says something else (last 7 days, 4 and 5 queries, "leads", `http_400`), this round replaces it.

| Point | Done | Test that fails without it |
|---|---|---|
| **M-1** late conversions | Every night reads today and the last **31** full days of every account. Google's usual window is 30 days after the click, so a month is final **31 days after its end** (`CHANGES_FOR_DAYS`). It fits inside Basic, so no weekly read is needed. | 2 purchases added later to the clicks of 3, 7, 8, 12, 30 and 31 days ago are all read |
| **M-2** "leads" | Decided for the account, from the conversion actions it counts (one more query, `conversion_action`). One stage only: got in touch, else imported, else qualified, else converted. The first stage used in the last 90 days wins, so an old form does not hide the qualified leads. No lead action: empty. The same for purchases and revenue. | the reviewer's case: 3 qualified leads on one day give 3, and 0 on the other days; an account that counts neither is empty on all days |
| **M-3** setup | docs/08 rewritten: a project of its own for the Ads API (External, In production), the sign-in project stays Internal, publish the brand verification within 7 days, an exception to the key rule for that one project only (or a person's sign-in). docs/10 step 8.4 says why it stays Internal. | documentation |
| **L-1** closed account | When the account's own status is closed, a "not enabled" on its figures or campaigns counts as lost, so it does not hold the others back. | hourly and nightly, and the opposite for an open account |
| **L-2** imported leads | Solved by the stages: an imported lead is only counted where no "got in touch" action is. | in the M-2 test |
| **L-3** `http_400` | A refused key is now always stored as `http_401`, which the Integrations page already calls "The token was refused". `http_400` is only a query that Google did not understand; docs/08 says: tell the developer. | both cases |
| **L-4** rules without a test | Purchase without a value: revenue empty. Budget that is not per day: empty. `ORGANIZATION_NOT_APPROVED`: our project, not the key. | three checks |
| **L-5** server error | The queries that were answered are kept while the page is asked again: 8 operations instead of 20 when one query fails three times. | counted |

**Also new, because 32 days are one page now:** a page holds 36 days, so a normal night still takes one page. When an answer is over 5 MB the page is halved until it fits. Tested: 32, 16, 8, 8, 8, 8 days, every day once.

**Not changed:** the migrations, the runner, sync-meta. The spec has one other sentence about when `ad_metrics_daily` is updated.

**For P4-T03 (KPI formulas):** Google rows can still change for **31 days**, Meta rows for 7. docs/07 section 6 has the table. `leads`, `purchases` and `revenue` can be empty for a whole Google account; then CPL, CPA or ROAS is not known, not 0.

## Operations and run times, measured again

Real runner and connector on a virtual clock, 6 days of the real cron times, 30 campaigns an account with figures on every day, 0.05 s a database call. The speed of Google is assumed. An account takes 5 operations in an hourly run and 6 in a nightly one.

```
8 accounts, 1.2 s a request: hourly at worst 0.5 h old, nightly 20.2 h, operations 2688 a day
9 accounts, 1.2 s a request: hourly at worst 0.5 h old, nightly 20.2 h, operations 3024 a day
30 accounts, 1.2 s a request: hourly at worst 1.5 h old, nightly 21.8 h, operations 4560 a day
40 accounts, 1.2 s a request: hourly at worst 2.5 h old, nightly 22.2 h, operations 4560 a day
40 accounts, 0.6 s a request: hourly at worst 1.5 h old, nightly 21.3 h, operations 8496 a day
40 accounts, 0.3 s a request: hourly at worst 0.5 h old, nightly 20.8 h, operations 12672 a day
20 accounts, 2.5 s a request: hourly at worst 2.5 h old, nightly 22.2 h, operations 2400 a day
25 accounts, 2.5 s a request: hourly at worst 3.5 h old, nightly 22.8 h, operations 2400 a day
30 accounts, 2.5 s a request: hourly at worst 4.0 h old, nightly 23.2 h, operations 2400 a day
40 accounts, 2.5 s a request: hourly at worst 4.5 h old, nightly 44.2 h, operations 2400 a day
```

- **At 1.2 s** 30 and 40 accounts stay inside the limits (3 and 30 hours) and take 4,560 of Basic's 15,000 operations. The number is the same for both because the 40 seconds of a run are full.
- **At 2.5 s** the hourly data is over 3 hours old from 25 accounts on: "Data out of date: Google Ads" opens, and the cap alert stays silent with it. With 40 accounts the nightly job is late too (44 hours). No figure is lost, it only comes later.
- **More cron times would help at 2.5 s, but not safely today:** when Google is fast, every run reads everyone again, and 40 accounts at 0.3 s already take 12,672. A runner option "do not begin a new round within N minutes" would allow a third hourly time. Not built.
- **Explorer** (2,880) is enough for 8 accounts.

## Commands run

```
sync-google-ads/google.test.ts  21 passed, 0 failed (21 tests)
_shared/runner.test.ts          35 passed, 0 failed (35 tests)
sync-meta/meta.test.ts          22 passed, 0 failed (22 tests)
tsc --strict on google.test.ts and its imports: exit 0
```

Database, fresh `kdb.sh up t303`: integrations/, schema/, alerts/, rls/.

```
ok integrations/04_google_ads.test.sql plan=26 ok=26 not_ok=0 errors=0
ok alerts/10_integration_stale.test.sql plan=38 ok=38 not_ok=0 errors=0
ok integrations/01_framework.test.sql plan=118 ok=118 not_ok=0 errors=0
ok integrations/02_slow_account.test.sql plan=9 ok=9 not_ok=0 errors=0
ok integrations/03_ads_sync.test.sql plan=51 ok=51 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2589 ok=2589 not_ok=0 errors=0
kdb summary: files=71 tests=9680 failed_files=0
```

Mutants (2, not in the worktree, both caught): 8 days instead of 32 (7 function tests fail, the late conversions among them); the account's closed status ignored (1 fails).

`python spec/spec.py` was run after the last spec change. Web gates were not run: nothing under `web/` changed.

## Still open

- **Types:** need no regeneration in this round (no table, column or function changed).
- **Only a real account can prove, new:** that `metrics.all_conversions` may be asked per conversion action with a date range, and that `include_in_conversions_metric` matches the "Conversions" column of the clients' accounts. The first comparison should be over 35 days, and again a week later.
- **A window longer than 30 days** in a client's account is not covered, and nothing shows it in the panel. docs/08 says so.
- **Shared conversion actions:** a client whose conversions are managed in the MCC also lists the MCC's other actions. The "used in the last 90 days" rule is meant to pick the right stage there; look at the first such account.

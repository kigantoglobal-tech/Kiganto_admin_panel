# P3-T04 review: security and QA, round 1

Independent review of commit f343115, on the merged head 4c20fda (106 migrations). Nothing in the code was changed. Private database `kdb-t304r`, removed at the end. No ad platform, no account, no `.env*` file. Probes ran in transactions that were rolled back.

**Result: FAIL.** Access is sound, and every figure of a normal account agrees with my own calculation: 8,365 comparisons, none wrong. Three Medium faults remain. In each the panel says something about a client's money that is not so, and does not say that it may be wrong: an alert is cleared while the spend passes the cap (M-1), an account that comes back from the archive has a gap that counts as nothing spent (M-2), and a wrong time zone makes half a day look whole (M-3).

## 1. Security

No High. One Medium finding touches access as well as figures: M-3, second part.

| Checked | Result |
|---|---|
| Who reads, 14 seeded roles and three Performance Ads and Studio people | `ad_accounts`, `ad_metrics_daily`, `ad_spend_intraday`, alerts, `ads_accounts()`, `ads_totals()`: the same people everywhere. Founder, Business Head, Digital Marketing Head, Head of Sales, the brand's Account Manager, Team Lead and Employee on the brand. Operations Head (not Agency), sales, HR, talent, finance and Portal Admin: 0 rows |
| Notifications, audit log | Only the owner and the Digital Marketing Head had the 100% notification. The audit log shows these rows to the Founder only |
| Search, exports | No search or export in the code covers ad accounts |
| Who sets cap, budget, targets, objective, owner, archive | Team Lead and Digital Marketing Head in reach. An Employee: 42501 by update, insert and upsert. Agrees with docs/04 note 11. "Team Lead" is any Team Lead who works on the brand, also of Social Media: the row's old W, not widened. The affected test files pass |
| Employee, directly | `connection_status`, `last_synced_at`, `history_read_at`, `currency`, `archived_at`, metrics and snapshots: refused. A change in someone else's name, or with a campaign of another account: refused |
| Account moved to another brand | Old brand's Team Lead and Employees lose account, campaigns and alerts at once; its figures leave the old brand's functions. An ads owner who is not on the new brand still sees the alert's text (no brand, no amount) until the next run hands it to the Team Lead |
| Security definer functions | `search_path` fixed on all. `private.ads_state` and everything in `alerts`: nobody but the owner. `ads_sync_targets`: `service_role` only. The four public ones: not anon |
| Shared functions changed in place | `column_guard_rules` 53 lines on 24 tables (pinned test passes), `stale_sources`, `param_spec` (46 of 46) and `ads_sync_targets`: everything others had is still there |
| Names and links | React text everywhere; no typed links on these pages. The link to Meta encodes the number; hosts are fixed |
| `requireMe()` | On all 3 pages, all 8 actions and every read |

## 2. QA

### Medium

**M-1. The 85% alert is cleared while the spend passes 100%, and nothing takes its place.** `20261226191000_09_alert_rules_ads.sql:110, 125`.
Each step has its own key. When the newest snapshot is at 100% or more, the rule returns only the `:over` hit. If the source is late, that hit is dropped (`t.fresh or is_open`), and the open `:near` alert is no longer returned either, so the engine clears it.
*Reproduced:* account at 90%, alert open. The Meta job then reports that some account is unread (`up_to_date` false), as one failing account of any client is enough to do. This account itself is read again: 150%. Result: the alert is `auto_resolved`, "Cleared: a new day began, the cap was raised, or the spend reached the next step", no alert at 100%, neither owner nor Digital Marketing Head told. The page shows "150% of the cap: reached" at the same moment.
This is against the rule the task itself wrote into docs/03: an open alert stays while the last figures still say so. The builder's test shows it (`alerts/09`, "late source: open alerts stay, the new step is not raised": account 06 loses its alert there) and pins it as right.
*Fix:* while the 100% hit may not be raised, go on returning the open `:near` hit. Correct that test. Better still for this one rule: judge lateness by the account's own `last_synced_at` (3 hours) and not by the whole source, so that one broken account of one client does not switch off the cap alert of all the others. The figure used is fresh either way; docs/03 would need one sentence.

**M-2. After "Bring back" the days in the archive count as nothing spent.** `20261226190000_32_ads_pages.sql:104-122` (`set_ad_account_archived`) with `ads_sync_targets` (same file).
An archived account is not read. When it comes back, `history_read_at` is still set, so it is not "new", and the runner no longer has its place (`_shared/runner.ts:368` drops accounts that are not targets; `:423` then takes the time of the last round). The hourly run reads today, the nightly one 8 days. Everything between stays missing, and the first hourly run already sets `last_synced_at` to now.
*Reproduced in SQL* (what the runner writes was taken from its code): archived for 25 days, brought back, one nightly read, an account that spends 10,000 rupees every day. The page then says: last 30 days ₹1,20,000 and "complete"; this month ₹70,000 for 25 days. The day list says "Did not run". Pace 28%, and the alert "Spending too slowly: Meta" is raised. ADS-02 will read the same rows.
*Fix:* when an account is brought back, set `history_read_at` to null. The next night then reads 35 days, and until then the pages already say "The first 35 days are still being read". Add it as a test.

**M-3. A wrong time zone is never noticed, and an Employee can change it to end a cap alert.** `forms.tsx` (default Asia/Kolkata), `20261226190000_32_ads_pages.sql:56-87`, `supabase/functions/sync-meta/meta.ts:464-466`.
(a) The connector asks Meta for `timezone_name` on every read and uses it, but does not store or compare it. The panel works with what somebody typed, or with the default. *Reproduced:* an account of Los Angeles left on the default, 26 December, 09:00 in India. Yesterday, the 25th, counts as whole and up to date, while the 25th still has 4½ hours to run there. Yesterday, 7 and 30 days, the month, the pace and the morning's ROAS alert all take the part for the whole. Nothing on the page says so. The builder names the risk; it needs no real account to close it, because the answer is in the connector's hand.
(b) An Employee may change the zone of an account that was read. *Reproduced:* at 12:00 in India, cap reached, both alerts open. The Employee chooses America/Denver, where midnight has just passed: "today" has no snapshot and both alerts clear at the next run, until the next read. That is what decision 3 of the build wanted to prevent for the cap.
*Fix:* let the sync write the platform's zone, as it does the currency (the `account` row, both connectors), and treat it like the platform's number: typed only until the first read. If the coordinator wants no change in the connectors now: refuse the change after the first read to anyone but a Team Lead or the Digital Marketing Head, and store the platform's zone in `last_error` style so that the page can say "differs from Ads Manager".

### Low

- **L-1. No link to a campaign.** `[id]/page.tsx:163`. docs/02 F12 asks for "a direct link to the campaign in Ads Manager". `platformLink` can make one and its test covers it, but no page passes a campaign: only the account's link is there. The build report speaks of it as built.
- **L-2. Two alerts at 100%: the title.** Judged as asked. The extra alert is needed, because the engine has no ladder by severity, and only its receiver is told. The title is not wrong, but everyone who reads the account sees two alerts for one fact, and "for the Digital Marketing Head" says who and not what. The badge on the account counts both (read in the code). Acceptable for now; put the receiver into the detail and leave one title, or let the ladder know a severity when `alerts.run` is next opened.
- **L-3. ROAS "after 2 days in a row" also counts a day nobody read.** `..._ads.sql:34, 137`. One bad day, the next day not read: on the second morning the Digital Marketing Head is told, on the first day's figure (tried). Escalate only when `last_day` moved on.
- **L-4. The Studio Team Lead cannot open what the fatigue alert sends them to.** They get "It needs a replacement from Studio" after a working day; the alert names no brand and no ad, and its link answers "This ad account is not available" (they read 0 rows of the account and the ad, tried). Give them the brand and a link they can open, or send the task through the handoff.
- **L-5. A figure on the wrong side is marked by colour and weight only.** `_components/tables.tsx`, `Against` (ROAS under the floor, cost over the target) and the bar at 85 to 99% of the cap, where only "100%: reached" has a word. Add "under the floor", "over the target" and "near the cap".
- **L-6. A never-read account is called up to date inside the database.** `..._32_ads_pages.sql:211`: `least()` ignores the empty value, so `last_day` is yesterday and `up_to_date` true. No false figure and no alert come of it today, because other conditions catch it; the page offers "Spend day by day" with 30 rows "Not read". Make `read_to` empty when `last_synced_at` is.
- **L-7. Results of the last days look final.** Both platforms add conversions later (7 days for Meta, 30 or more for Google, P3-T03 review M-1), so yesterday's ROAS is nearly always too low, on the page and in the 08:00 alert. One sentence on the page and in the alert's detail would stop somebody from cutting a good campaign too early.
- **L-8. Budget plan: only the channel names "Meta", "Google", "Meta ads" and "Google ads" count** (tried: a second line "Meta ads prospecting" is left out, "Facebook and Instagram" gives no budget). The names are free text. Say on the budget form or in the note which names are used.
- **L-9. Four rules no test holds** (mutants below).
- **L-10. Words.** Comments in the first migration say "docs/04 note 9"; it is note 11 since the merge. The refusal in `archive_columns` names three other functions, not this one. "Launch plan" is the name of up to 200 buttons on one page: add the campaign for screen readers.

### Numbers against my own calculation

14 accounts, 4 brands, both platforms, INR and USD, India, Los Angeles, Auckland and Dubai, 4 months of days with 12% of them missing, campaigns that do not add up to the account, empty lead counts, an account read 2 days ago, one read last before midnight, one awaited, one archived, one without its first read, plans for one and for two accounts. Six moments: 26 December, 31 December 23:50, 1 January 00:20, 6 January, 28 February, 1 March. Worked out apart in Python with whole numbers.

| | Result |
|---|---|
| Spend today, cap %, month, days, pace %, budget and its source, last day | All equal, to the paisa and to four decimals. The only differences are the awaited account's `last_day` and days (L-6) |
| Four periods, 7 sums, per account and per campaign, complete or not | All equal |
| 85% and 100%, cap of ₹7,777.77 | 661,110 paise: nothing. 661,111: raised. 777,776: still "99%" and no alert at 100%. 777,777: raised |
| Ratios | Divided from the sums in whole paise; ROAS is cut, never rounded up to the floor. Platforms and currencies are never added |

### The six rules

Raise, dedupe, escalate, clear and stay silent as written, except M-1 and L-3. Awaited, archived, left and non-rupee accounts raise nothing they should not. When the Digital Marketing Head owns the account there is one alert, not two.
- **An open alert stays while the source is late:** right choice, and docs/03 and docs/08 say so. M-1 is where it is not kept.
- **`ad_account_disconnected` not silenced by a late source:** right; otherwise it would never come when the token is refused.
- **docs/03, spec, seed, pins:** 46 rules in the spec, `docs/03a`, `alert_rules` and `param_spec`; 39 run after the merge. Spec regeneration on a copy leaves no difference. The changed pins are counts, the two new guard lines and one test row that now needs a finding; none is weaker.

### Pages

Read, and by the web tests. Refused saves keep what was typed; an old form is compared field by field and refused only for the same fields; the button is off while saving; empty, error and no access are three different things; missing and hidden accounts look the same. Chart rows carry their number. Frames are `relative` with `overflow-x-auto`, long names may break.
Brand tab, account page and alert use the same function, so they agree, except in M-1.
**F12 e2e, line by line:** every selector, text and number has its counterpart in the pages and in its own seed; I found nothing that should fail. It does not cover M-1 to M-3 or L-1. It has not run in a browser.
**docs/08 steps 6 to 8** are understandable for somebody who is not a developer. After M-3 the time zone can go.

### Speed

40 accounts, 307,440 daily rows (a year, 20 campaigns each), 346,680 snapshots, memory limit 600 MB: `ads_accounts` 0.16 to 0.24 s, `ads_totals` 0.11 to 0.24 s, one account's campaigns 0.03 s, days 0.2 s. Each rule 0.6 to 1.7 s for all accounts. Fine.

### Numbers

- pgTAP, 17 files, 3,517 tests, 0 failed: `alerts/01` 27, `07` 44, `qa_p1t13_probes` 199, `09_ads_rules` 57, `10` 38, `90` 9; `rls/00` 2, `01` 35, `02` 16, `16` 81, `22` 53, `27` 99; `schema/00` 2,614; `triggers/ads` 65; `integrations/01` 118, `02` 9, `03` 51.
- Web: 8 files, 92 tests passed (Ads pages, brand helpers, client values). Typecheck and lint of the Ads folder and the e2e file: clean. `clientconst.py`: 0. `linkscan.py`: 2 links, both underlined.
- Mutants, 4, none in the worktree, all **survived**: the second alert also when the Digital Marketing Head owns the account; an empty number of leads summed as if known; pacing raised although yesterday was not read; a rupee cap on a new dollar account. The code is right in all four (L-9).

### Not checked

- `kdb.sh all`, `pnpm build`, the browser tests and axe (GitHub CI). 375 px only from the code.
- Anything on a real account: Ads Manager links, zones, statuses.
- M-2 with the real runner: the gap was shown in SQL and read in the runner's code.
- Google's connector (P3-T03) is not on this branch; its zone handling was not read.
- The six alert e-mails and pushes as sent.

FAIL

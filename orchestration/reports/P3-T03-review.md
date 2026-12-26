# P3-T03 review: security and QA, round 1

Independent review of commit 89883b1, on the merged tree af53f4f (99 migrations; e9009e1, "Regenerate database types", arrived meanwhile and changes no code here). Nothing in the code was changed. Private database `kdb-t303r`, removed at the end. No call to the Google Ads API, no account, no `.env*` file. Probes ran the real connector and runner over the real SQL as `service_role`, each in a transaction that was rolled back, with a made-up Google Ads API.

**Result: FAIL.** Access and key handling are sound, and the claim about the developer token is right. Two Medium faults store figures that are wrong or incomplete without saying so (M-1, M-2). A third Medium stops the setup (M-3).

## 0. The claim about the developer token: right

| Point | What Google says (read 26 December 2026) | Code and docs/08 |
|---|---|---|
| Developer token | "Developer tokens were sunset on September 9, 2026." Sending one "is optional and ignored by the API servers"; "We will start rejecting developer tokens in API calls in a future major version" ([developer tokens](https://developers.google.com/google-ads/api/docs/get-started/dev-token)) | None sent: right |
| Who holds the access level | "granted to your Google Cloud Console project instead of your developer token"; the project of the OAuth credentials counts | Right |
| Levels | Explorer 2,880 a day on production accounts, Basic 15,000, Standard unlimited. Basic needs brand verification and Explorer first ([access levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels)) | Right |
| Counting | One `SearchStream` request is one operation; one refused with a `GoogleAdsFailure` counts too ([quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)) | Right |
| Version | v26 of 14 October 2026 is the latest major version, sunset November 2027. v27 is due in January 2027 ([versions](https://developers.google.com/google-ads/api/docs/sunset-dates)) | Right |
| Headers | `Authorization: Bearer`; `login-customer-id` without dashes, required when access goes through a manager account ([call structure](https://developers.google.com/google-ads/api/docs/concepts/call-structure)). The REST page names no developer token header | Right |
| Scope | `https://www.googleapis.com/auth/adwords`, for both kinds of key ([REST sign-in](https://developers.google.com/google-ads/api/rest/auth)) | Right |

All 38 error numbers in `errors.ts`, the conversion categories, the customer statuses and `start_date_time` agree with Google's published v26 definitions. The metrics are declared `optional` there, so a 0 should be sent as 0 and not left out; the first real answer has to confirm it.

## 1. Security

No High, Medium or Low finding.

| Checked | Result |
|---|---|
| Key and tokens in addresses, logs, `sync_runs`, audit log, accounts, campaigns, connections, alerts, notifications | Not found: 17 kinds of failure in 3 places each (51 runs), and 8 with a service-account key. Tried: the token in Google's error text, in a 502 page, in a network error; part of the private key in the token endpoint's answer |
| Signature | RS256 from the stored key; audience is Google's token address, never the `token_uri` of the key file; valid one hour. A broken key: `token_missing`, nothing asked, no text of it kept |
| Token between runs | Not kept. In memory, one sign-in a run, a new one before it expires |
| Hosts and redirects | Two hosts only. Redirects are refused before the token could follow |
| `ads_sync_write_google`, `sync_run_operations` | Only `service_role` may execute them; the registry and `call_sync_job` nobody of the API roles. All 14 seeded roles and anon: 42501, also on `update sync_runs`. `search_path` fixed |
| What they accept | Unknown or Meta account, null, no list, 501 rows: 22023. A share of 12: 22003. An `ad_account_id` inside a row is ignored. A null or negative count: nothing changes |
| Who reads the money | Policies unchanged: finance, HR, talent, operations head, sales executive, sales operations and Portal Admin see 0 days of the brand |
| `LIVE_CALLS` off | 0 requests, 0 runs recorded |
| Cron | Two jobs, each `private.call_sync_job`; no other sync at their minutes. The function answers 401 without the signature |
| Names from Google | `<script>`-like text, `=HYPERLINK(...)`, 20,000 characters, a zero character, half a surrogate pair: stored as text, the account goes on. As for Meta: P3-T04 keeps React's escaping, and a CSV export must guard cells that start with `=` |
| An answer for another account | Refused (`bad_json`), nothing stored |

Note: `sync_run_operations` finds the run by its provider. A dead run that comes back after its lease could raise the count of its successor. Only a count; not a finding.

## 2. QA

### Medium

**M-1. Conversions that arrive more than 7 days after the click are never read.** `google.ts:56` (`DAYS = 8`), `docs/08-integrations.md` row of the summary table and the "Built" paragraph.
Google puts a conversion on the day of the **click** ([help](https://support.google.com/google-ads/answer/6270625)), its conversion window is **30 days** unless changed, 90 at most ([help](https://support.google.com/google-ads/answer/3123169)), and it says that a period is only complete when it ended at least 30 days ago ([help](https://support.google.com/google-ads/answer/6239119)). Meta's window is 7 days, so 8 days are right there and not here.
*Reproduced:* one nightly read; then Google adds 2 purchases worth 1,000 rupees to the clicks of 3, 7, 8 and 12 days ago; a second nightly read. Days 3 and 7 are right; days 8 and 12 stay at 0 purchases and 0 revenue, and no later run asks for them again.
*Effect:* results, leads, purchases and revenue of every past week stay below Google Ads for good, CPL and CPA too high, ROAS too low, most for accounts that import their leads or sales offline. Nothing on the account or the run says so. The check in docs/08, "7 days against the Google Ads page", cannot show it.
The builder followed docs/08 and docs/05 ("7-day backfill"). The plan was written for Meta's window; the fault is in the rule, but the figures are wrong all the same.
*Fix:* read 31 days (4 pages, 9 more operations) for each account once a night or once a week, and the 8 days otherwise. Say in docs/08 that a window longer than that is not covered, and compare a period of 35 days on the first real connection. Add the four days above as a test. Check the daily limit again (Explorer).

**M-2. An account that counts only qualified or converted leads shows 0 leads.** `google.ts:249`, `docs/08-integrations.md:75`.
docs/08 says such an account "shows no number of leads". The code decides it for each day: empty on a day with such a conversion, **0** on every other day.
*Reproduced:* an account whose only conversion action is a qualified lead, 35 days, 3 of them on one day. Stored: leads empty on that day, 0 on the others; the sum of the month is **0 leads** beside **3 results**. ADS-03 (CPL) then has spend over 0 leads. G-10: missing data is never shown as zero.
*Fix:* decide it for the account, not for the day. For example, at night ask once for the primary conversion actions and their categories (1 operation): with none of `LEADS` among them, leads stay empty on every day. The same question answers whether purchases and revenue are known.

**M-3. The setup stops at the Basic access level.** `docs/08-integrations.md:94-95`, `docs/10-phase-0-setup.md:77`.
- Google's page for this application says: "you must set your application's User type to External and its Publishing status to In production" ([brand verification](https://developers.google.com/google-ads/api/docs/api-policy/brand-verification)). docs/08 does not mention it for the service account, and docs/10 step 8.4 makes Kiganto's project **Internal**. The button for the verification does not appear. Somebody who then switches the sign-in project to External opens the panel's Google sign-in screen to every Google account; only the hook would still refuse them.
- The verification expires after 7 days, so the application has to follow within that time. Not mentioned.
- In a Google Cloud organisation made since 3 May 2024, making a service-account key is **off by default** ([baseline constraints](https://docs.cloud.google.com/resource-manager/docs/manage-baseline-constraints)). Step 3 "Keys, Add key, JSON" would fail there without an exemption by an organisation admin.
*Fix:* a project of its own for the Ads API ("kiganto-os-ads": External, In production, only the Ads API, only this service account); the sign-in project stays Internal. Add the 7 days and the key exemption.
This one gives no wrong access or data by itself.

### Low

- **L-1. A closed account can silence the whole platform.** `errors.ts:102`, `google.ts:228`. Tried: the question about the account answers with `CANCELED`, the figures are refused with `CUSTOMER_NOT_ENABLED`. Then the account stays `connected` with `google.924`, it never counts as "no access", and after some hours "Data out of date: Google Ads" opens and `alerts.source_stale('google_ads')` is true for as long as the account is entered. Whether Google really answers in this way is not known; when it refuses the first question, or answers both, all is right (tried, suspended accounts too). Fix: when the account's own status is closed, let a `CLOSED` error on the figures count as lost.
- **L-2. A lead that is imported again counts twice.** `google.ts:172`. `IMPORTED_LEAD` is, in Google's words, "a lead conversion imported from an external source": often the lead of the form, sent back from the CRM. With both actions primary the lead is in `leads` two times, against "a qualified or converted lead is ... not added" and the rule "never twice". Fix: decide with the user, or say it in docs/08 and look at the first account's actions.
- **L-3. `http_400` is explained wrongly.** `docs/08-integrations.md:83` and the Integrations page say "make a new key". On an account it is a query that Google refused, a developer's matter (tried: `http_400` on the account, connection fine). Only on the connection is it the key.
- **L-4. Three rules without a test** (mutants below): a purchase without its value makes the revenue empty; a budget that is not per day is not a daily budget; `ORGANIZATION_NOT_APPROVED` is our project's fault and not a refused key.
- **L-5. A server error costs four times the operations.** One of the three figure queries fails with 500: the page is asked 4 times whole, 16 operations instead of 4 for that account (20 in all for two accounts). On Explorer a bad hour at Google can use up the day. Note for the choice of the access level.

### The faults of P3-T02: none of the four Mediums is here

| Fault there | Here |
|---|---|
| M-1, first read lost | Access given 10 days after entry: after the night 35 days, account and campaigns. First nightly read broken at the campaign list: the next one reads all 35 days again |
| M-2, one account twice | Dashes refused by the database and by the connector; the same number a second time refused (`integrations/03`) |
| M-3, nightly job late | Builder's simulation repeated: the same figures at 1.2 s a request (40 accounts: hourly 2.5 h, nightly 22.2 h). At 2.5 s: 30 accounts 4.0 h, over the 3-hour limit. So 40 accounts hold only while Google answers in about a second |
| M-4, false alert while awaiting access | `no_accounts`, up to date, no alert (builder's test) |
| L-1, L-3, L-4 | 8 days asked; a 403 without a name marks no account; a zero character is removed |

### Other checks

- **Money:** micros added as whole numbers, rounded once, half up; the account's total from its own row, not from rounded campaigns. No float in a sum. Dollars: money empty, counts kept, no snapshot.
- **Days:** hourly runs over 3.5 days in Los Angeles, Auckland, Dubai and India: every day read again after it had ended there, 0 wrong snapshots of today.
- **Rerun, corrections inside the 7 days:** same rows; a conversion taken back goes to 0.
- **Outage of 100 days:** 90 read, 10 missing, as documented.
- **Failures**, 17 kinds on the account, its days and the categories, one of two accounts: the other account is read each time, the broken one stores no row, keeps its health and shows the code. Server errors are tried 4 times in 7 s; an answer of the wrong kind once. An error in the middle of a stream: nothing stored.
- **Daily limit:** the account is left for the next run, not marked as failed.
- **Two runs at once:** one `ok`, one `busy`. A dead run: `busy`, then `lease_expired` and the next one runs.
- **Large accounts:** 358 to 440 bytes a campaign and day, so 9 days stay under 5 MB up to about 1,300 campaigns that all have figures. Beyond that: `too_large`, shown.
- **Against Meta's rows:** same keys, columns and status words. Differences that P3-T04 has to know: Google's `results` is filled for every campaign, awareness included, where Meta's is empty; `leads` can be empty; `objective` is the campaign's type.

### Acceptance

| Criterion | Result |
|---|---|
| Fixture tests | Met: 17 function tests and 26 database checks pass here |
| Operation count per run logged | Met: failed tries counted, the sign-in not; a closed run does not change |

### Numbers

- Function tests, Node shim: sync-google-ads 17 passed, 0 failed; `_shared/runner` 35 and 0; sync-meta 22 and 0.
- pgTAP: `integrations/01` 118, `02` 9, `03` 51, `04` 26, `alerts/10` 38, `schema/00` 2589, `rls/01` 35, `rls/02` 16, `rls/03` 42: 9 files, 2924 tests, 0 failed files.
- Mutants, 4, none in the worktree: today's spend taken from the last row instead of today's: caught. A purchase without a value counted as 0: **survived**. A budget of any period taken as daily: **survived**. `ORGANIZATION_NOT_APPROVED` not known: **survived**. The code is right in all three (L-4).

### Not checked

- Anything against the real Google Ads API: shapes, speed, what it says for a closed or unlinked account, whether Read only access is enough.
- Deno's type check and tests (CI only), the full pgTAP suite, web and e2e.
- The whole flow with 1,300 campaigns through the database: my run did not end in the time I gave it. Only the size of the answer was worked out.
- That `metrics.search_impression_share` may be asked `FROM customer`: Google's page lists it beside that resource, but not whether it is refused there. The first real call shows it.
- The Google Cloud and Google Ads screens named in the setup steps; only Google's pages about them.

FAIL

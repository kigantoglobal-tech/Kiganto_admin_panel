# P3-T06 review: security and QA, round 1

Independent review of commit 1f92a82, on the merged head 1286530 (107 migrations). Nothing in the code was changed. Private database `kdb-t306r`, removed at the end. No call to Google, no account, no `.env*` file. The connector probes ran the real connectors and runner over the real SQL as `service_role`, with a made-up Google.

**Result: FAIL.** Key handling, access and the numbers of a normal day are sound. Three Medium faults: another client's visits can stay on a brand (M-1), a keyword that fell out of the results still counts as "At target" (M-2), and waiting for a client's access raises false high alerts (M-3). Each has a small fix.

## 1. Security

### Medium

**M-1. Taking a wrong Google Analytics property off leaves the other client's numbers on the brand.** `20261226170000_31_seo.sql:156` (`forget_seo_property`: `and new.ga4_property_id is not null`).
Steps: brand A gets client B's property number by mistake, and the night's sync reads it. The Team Lead sees it and wants to enter the number at B. The database allows a property only once, so it has to be taken off A first. Reproduced: afterwards all 60,000 sessions are still on A's website. `seo_overview` counts back from the last day with numbers, whether or not there is a property (`:286`, `:302`). So A's page and brand tab go on showing B's visits as "Last 28 days", with an old date and "Not set up", and SEO-02 would read them. They go only when A gets another property. If A has no Google Analytics, they cannot be removed at all. The form warns about "another property" only (`forms.tsx:43`).
*Fix:* keeping the numbers is right for a client who left, and wrong for a wrong number. Either empty them on taking off as well (the sync reads 480 days again if the property comes back), or offer the choice in the form. In both cases do not show a source's numbers as current when its property is off.

### Low

- **L-1. The property check can be passed with a shared ending.** `:57`. Website `co.in` with `sc-domain:other-client.co.in` was accepted, and so was `myshopify.com` with `https://other-client.myshopify.com/`. The real client's website is then refused as a duplicate. Google Analytics has no check at all, as the builder reports. It takes a Team Lead who does it on purpose, for a client not yet in the panel, so Low. *Fix:* refuse a short list of shared endings. For Analytics, add `hostName` ends with the website to the request's filter; then a wrong number gives no data, which also prevents M-1 at the source.
- **L-2. Changing a property while the sync writes.** `20261226171000_32_seo_sync.sql`, `seo_sync_write`. The property is checked without a lock. Reproduced with two sessions: the site has property 300000002 and the 777 sessions of 300000001. The window is milliseconds at night, and the next read overwrites every day that the new property has. *Fix:* read the site row `for share` in the check.

### Checked and in order

| Checked | Result |
|---|---|
| The three rewritten select policies | Old and new row sets compared for 34 callers and 3 tables: **102 compared, 0 different**. All 14 roles; people who left, exit day passed, on notice, on leave; brand and department grants, running and expired; delegates with approvals, remarks only and ended; Finance and Sales Ops with a grant; signed in without a person; anon (42501). Brands of every status. `seo_overview` gives the same sites as the table |
| Key and access token | 12 kinds of failure of one site (400, 401, 404, 429, 500, 502, both 403s, broken, wrong and empty answers, network error with the key in its text): nothing in `sync_runs`, sites, connections, audit log, log lines or addresses |
| Scopes | `webmasters.readonly` and `analytics.readonly`, one signed request per run |
| `google_sa.ts` | Same claims, `sub` only for the calendar. The calendar's 16 tests pass unchanged. A bad key still gives `token_bad_key` |
| `LIVE_CALLS` off | 0 requests, no run recorded |
| New functions | `seo_sync_*`: anon and signed-in 42501. `private.*`: 42501. `search_path` fixed on all. The edge function answers 401 without the signature |
| Writes by the wrong role | `insert ... on conflict do update` by the Employee on a target or a property: 42501. Numbers, sync columns, `last_checked_on`, delete: 42501. A typed `connection_status` has no effect |
| Odd properties | `good.test.evil.test`, `evil-good.test`, a user name in the address, the name in the path, a line break: refused |
| Links and texts | `javascript:`, `data:`, `//host`, user names in links: refused by the database and not a link on the page. Keywords with HTML are text |

## 2. QA

### Medium

**M-2. A keyword that is no longer found still counts as "At target".** `20261226170000_31_seo.sql:312` (`at_target`), `web/.../agency/seo/_lib/model.ts:117` (`atTarget`).
Google sends no row for a search in which the website was not shown, and the last position then stays for good. Reproduced: position 3 of 200 days ago, search data up to 23 December: "1 of 1" at target, 0 without a position. The list shows 3.0 and the green "At target"; only the date column tells that it is old, and the website's count tells nothing. Losing a ranking completely is the worst case, and it is shown as the best. docs/02 F13 says that the position is the average of the last 7 days that have data, and G-10 wants missing data shown as missing. SEO-04 will read the same column.
*Fix:* on a website with Search Console, a position whose `last_checked_on` is older than, say, 7 days before the website's last search day counts as unknown, in `seo_overview`, the chip and the filters: "Not seen since 1 May".

**M-3. Waiting for a client's access raises false alerts.** `supabase/functions/sync-seo/seo.ts:89-94`.
This is fault M-4 of P3-T02. The merged runner already has the answer (`Target.awaited`); the SEO connectors do not set it, because it was made later. Reproduced on the merged head: connections set up, one website entered, Google gives 403 on both. Every run is `failed`. After 31 hours there are two high alerts, "Data out of date: Search Console" and "Data out of date: Google Analytics", "Figures from it may be old". There are no figures. This is the normal first step of the setup in docs/08. With another website that is read, the runs are good.
*Fix:* `awaited: s.is_new === true` in `targets()`. Tried from outside: the run closes as `no_accounts`, up to date, no alert. Add the test.

### Low

- **L-3. From about 40 websites the nights are too short.** `20261226172000_14g_seo_cron.sql:11`. Simulated with the real runner, 50 keywords a website. My assumptions: 1.2 s a request, 0.05 s a database call. Age of "everyone was read up to" at the start of a night: 15 websites 22 h, 30 websites 24 h, 40 websites 46 to 47 h, 60 websites 46 to 70 h. The limit is 30 h, so the stale alert opens although each website is read. Analytics: 90 websites, 24 h. `openFirst` alone does not help with three runs. *Fix:* more times a night, as P3-T02 now does.
- **L-4. Leftover positions.** (a) Search Console property taken off, then another entered: the numbers are emptied, the old keyword position stays (2.00, reproduced), because `:151` looks only at the step before. (b) A position typed by hand stays when Search Console is added, and the page then calls it "the average of the 7 days to ..." (`keywords/[id]/page.tsx:91`).
- **L-5. A position that did not change cannot be dated again.** Websites without Search Console: typing the same 4 a month later answers "Nothing was changed", and the database keeps the old date too (30 days ago, reproduced). A stable keyword looks unchecked for ever; with the fix of M-2 this would matter more.
- **L-6. More than 1,000 keywords.** `_lib/data.ts:160`, `lists.tsx:49-63`. The first 1,000 from A to Z are read and filtered afterwards. The note says "Use the filters to see the rest", which they cannot do. When none of the 1,000 matches, the page says "No keywords match this filter" and shows no note (tried). *Fix:* filter priority and "no position" in the query, and show the note always.
- **L-7. The earlier 28 days can be mostly missing without a word.** With 2 of them stored: "Better, was 20" beside 280 (reproduced in `seo_overview`). It takes an outage or lost access of more than 90 days; the days before the 90 are then never read again, although Search Console keeps 16 months. *Fix:* return the earlier days' count and compare only when most are there; read 480 days again when the last read is over 90 days old.
- **L-8. Google Analytics' last day.** It is read about 2 to 4 hours after it ended, while docs/08 says that Google changes sessions for 2 days. The note on the page speaks only of Search Console. Google's marks for thresholding, sampling and "(other)" rows in the answer's `metadata` are not read, and docs/08 does not mention them. *Fix:* one sentence on the page, one in "To check on the first real connection".
- **L-9. Setup steps in docs/08.** They are in the right order and in plain words, and the panel's fields match them. Missing: (a) step 6 does not repeat that `LIVE_CALLS` turns on email, push, WhatsApp and the calendar too; the Meta steps say it. (b) New Google Cloud organisations may forbid making service-account keys, and step 3 then stops with an error. This is from memory, not looked up. One sentence with what to ask the Google administrator would help.
- **L-10. A client who comes back as a new brand** cannot get their website filed: it is on the old brand, and a website stays on its brand. The way round is to change the old one's address. Read in the code, not tried.
- **L-11. Tests do not hold four rules.** All 4 mutants survived `triggers/seo` and `integrations/06`: another Analytics property keeps the old one's sessions; a comparison before the search history reaches back; keywords taken off are counted; closed issues are counted as open. The code is right in all four. The first matters most, because it is the client separation.

### Acceptance: F13 (SEO) e2e

The spec was read line by line against the pages, the labels, `seo_sync_*` and the seed. No mismatch found: 28 x 100 clicks gives "2,800" once, the position 3.0 "Better, was 8.0", "No data yet" three times, "Not read yet" twice. The fixture brand is referenced only by `brand_members` on the merged head, so the clean-up can work. **It was not run;** CI has to.

### Numbers, checked with my own data

- **Position:** 4.8 by impressions, equal to my own sum over sum; the plain average would be 5.0. The other source's columns stay empty, not 0.
- **480 days:** 477 search days (to 23 December) and 479 visit days, 3 September 2025 on, in one run. When the keyword request failed after the days, the website stayed new and was read again: P3-T02's M-1 is not here.
- **Rerun:** 0 written. A corrected day was replaced. A day that Google takes back altogether keeps its old value.
- **Lost access for 40 days, then back:** read from 15 November on, no gap.
- **One of three failing, 12 ways:** the others are read whenever the failure is that website's own. 401 and "API is off" stop the run and mark the connection.
- **Running day:** Los Angeles, Auckland and India: the last stored day had ended there each time.
- **Speed:** 1,000 keywords 0.1 s (Founder), 0.9 to 2.3 s (Digital Marketing Head, Account Manager); overview of 150 websites with 480 days 0.3 to 2.0 s, while other tests ran.
- **The moved form code:** compared line by line with the old one: only the tables, pages and words became parameters. Influencer tests pass unchanged.
- **Pages:** requireMe() in all 6 actions and all 7 reads; a refused website keeps every value; the button is off while saving; empty, error, no-access and "rights not known" states are there; long keywords break inside a scrolling frame (read, not measured). `linkscan.py` 0, `clientconst.py` 0.
- **Changed pins:** intended and not weaker (3 guards, 1 visible-id set, 3 child tables, an `order by`).

### Gate output

- Functions, Node shim: sync-seo 14, gcal 16, runner 35 passed, 0 failed.
- pgTAP, 12 files, 3,235 tests, 0 failed: triggers/seo 56, integrations/06 27, 01 118, 03 51, alerts/10 38, rls/01 35, 02 16, 16 81, 27 99, 90 53, schema/00 2617, imports/brand_uploads 44.
- Web: agency, brands, navigation and client-values tests: 31 files, 465 passed. Typecheck 0.
- Mutants: 4, 0 caught (L-11), none in the worktree.

### Not checked

- Anything against the real Google: error of a property that is not shared, an end date in the future for American properties, speed. L-3 rests on assumed speeds.
- Deno's type check, the full pgTAP suite, the whole web suite, lint, format and build, e2e and axe, the real width at 375 px. CI runs them.
- The merge of the other tasks into this branch, beyond the files above.

FAIL

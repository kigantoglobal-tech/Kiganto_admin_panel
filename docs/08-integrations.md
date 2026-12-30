# Integrations

## Rules for every integration

1. **Company-level access only.** Meta and Google client accounts are reached through Kiganto's Business Manager (partner access) and Google Ads manager account (MCC). **We never ask a client for a password and never store one.**
2. **Tokens live in Supabase Vault.** `integration_connections.secret_ref` holds the Vault secret name. Edge functions read secrets at run time.
3. **Read first.** Phases 1 to 5 only read from ad platforms. Writing (pausing a campaign, changing a budget) is a phase 6 option behind a feature flag and a confirmation step (Q-25).
4. **Every run is logged** in `sync_runs`. Every sync is idempotent (upsert on the natural key), and failures retry with backoff.
5. **Freshness is visible.** Each synced value shows "as of", and `integration_stale` fires when a source is late.
6. **Tests never call live APIs.** Every connector has recorded fixtures (`supabase/functions/_shared/fixtures/`) and a mock mode.

## Summary

| Provider | Auth | Reads | Writes | Frequency | Tables | Phase |
|---|---|---|---|---|---|---|
| Google Workspace sign-in | OAuth (Supabase Auth Google provider) | profile, email | — | on sign-in | `people` | 1 |
| Google Calendar and Meet | OAuth per user (calendar scope), or domain-wide delegation (Q-20) | events, free/busy | create events with Meet link | 15 min plus push channel | `meetings`, `meeting_participants` | 2 |
| Website form (`lead-intake`) | shared secret, HMAC over time and body | leads | — | on event | `opportunities` | 2 |
| Meta lead ads (`lead-intake`, optional) | app secret signature; page token with `leads_retrieval` | leads | — | on event | `opportunities` | 2 |
| Kiganto CRM and Finance Invoice | API key or OAuth (Q-07, Q-08) | leads, invoices, payments | lead stage (optional) | 15 min | `opportunities`, `invoices`, `payments` | 2 |
| Meta Marketing API | Business Manager **system user** token, partner access to client ad accounts | ad accounts, campaigns, ads, insights | — (phase 6: pause) | hourly; 7-day backfill nightly | `ad_accounts`, `ad_campaigns`, `ad_creatives`, `ad_metrics_daily`, `ad_spend_intraday` | 3 |
| Google Ads API | service account (or refresh token of a Kiganto user) with MCC access; `login-customer-id` = MCC id | customers, campaigns, metrics, conversion actions | — (phase 6: pause) | hourly; the last 31 days again nightly | same as Meta | 3 |
| Instagram and Facebook Pages (Graph API) | system user with page access | profile insights, media insights | — | daily | `social_accounts`, `social_metrics_daily`, `content_items` | 3 |
| GA4 Data API | service account added as Viewer to each property | sessions, key events (organic) | — | daily | `seo_metrics_daily` | 3 |
| Search Console API | service account added as user to each property | clicks, impressions, position, queries | — | daily (lags about 2 days) | `seo_metrics_daily`, `seo_keywords` | 3 |
| YouTube Data and Analytics API | OAuth of the channel owner or manager | views, subscribers | — | daily | `social_metrics_daily` | 3 |
| LinkedIn Community Management API | OAuth, app approval needed | page followers, post stats | — | daily | `social_metrics_daily` | 3 (if approved) |
| WhatsApp Cloud API | System user token, WhatsApp Business Account, approved templates | delivery status and STOP, by webhook | template messages | on event | `client_report_deliveries`, `brand_contacts` (later `notifications`) | 3 |
| Email (Brevo; also Gmail API or Resend) | API key | with Brevo: emails that came back, by webhook | emails | on event | `notifications`, `client_report_deliveries` | 1 |
| Web Push | VAPID keys | — | push messages | on event | `push_subscriptions` | 1 |
| Google Drive | links only (phase 1); optional Picker later | — | — | — | `brand_links`, `*_url` columns | 1 |
| Google Sheets and Drive (F28) | Service account; each sheet is shared with its address (no domain-wide delegation) | the rows of connected sheets, who can open them | state column, row ids, the panel's changes, new tabs on request | notice + every minute | `sheet_files`, `sheet_tabs`, `sheet_rows` | 5 |
| Meta Ad Library, Google Ads Transparency Center | see note | see note | — | weekly | `competitor_snapshots` | 3 |

## Notes per provider

### Meta Marketing API

- **Access:**
  - create a **system user** in Kiganto's Business Manager and give it the ad accounts that clients shared through **partner access**;
  - generate a long-lived system user token with `ads_read` (plus `ads_management` only if phase 6 write is approved), `business_management`, `pages_read_engagement` and `instagram_basic`, and store it in Vault.
- **Insights:**
  - level `account` and `campaign`, `time_increment=1`;
  - fields: spend, impressions, clicks, actions, action_values, purchase_roas, frequency;
  - pull today hourly, plus a nightly 7-day backfill because conversions are attributed late.
- **Attribution:**
  - since **12 January 2026** Meta no longer returns the 7-day-view and 28-day-view windows;
  - the panel uses **7-day click, 1-day view** for every account, and the report says so (Q-26).
- **Rate limits:** Meta uses business-use-case limits per ad account. The connector reads the `x-business-use-case-usage` header and backs off when usage passes 75%.
- **Connection status:** errors code 190 (expired token), 200 or 10 (permission removed), and account `disable_reason` or a payment issue are mapped to `ad_accounts.connection_status`. These raise `ad_account_disconnected`.
- **Built (P3-T02, TODO(Q-24), TODO(Q-26)):** edge function `sync-meta` with two jobs on the one Meta connection: `meta.spend.hourly` (:07, :27 and :47; health, today's spend, today's metrics) and `meta.insights.daily` (every 10 minutes from 01:32 to 05:22 India time; today and the last 7 whole days again, campaigns, ads; 35 days back until a nightly read of the account was finished once, `ad_accounts.history_read_at`). The mapping rules are at the top of `sync-meta/meta.ts`; the SQL (`public.ads_sync_*`) is written for Google Ads too.
  - **Accounts:** only those the team entered in `ad_accounts`, by their number, **digits only** (without `act_`; for Google without dashes): the database refuses any other spelling, and the same number a second time. Others the token can reach are never created. An account that was never read stays `request_sent`, with the error code, until Meta gives us access. While every account is still waiting, the Integrations page says there is nothing to read yet; that is no alert.
  - **Results:** 7-day click plus 1-day view, never Meta's own `value` (it follows each ad set's setting). Leads are `lead`, purchases `omni_purchase`; results follow the campaign's objective, and for the account's total the objective entered in the panel. Awareness has no result number.
  - **Not in INR:** not converted. The account shows its currency and `currency_not_inr`; money columns are empty, counts are kept, and there is no snapshot for the cap alert.
  - **Days** are the ad account's own. For an account in another time zone "today" starts and ends at another hour than in India.
  - **Status:** 3, 7, 8, 9 or a payment `disable_reason`: `payment_issue`. Otherwise disabled or closed: `disconnected`. Both are still read.
  - **For the Ads pages:** a day without delivery has no row; `launched_on` is empty for a campaign that began before we read it; a reel shows as `video`; picture links expire, so the page needs a stand-in; the campaigns' sum can be under the account's total, because Meta may leave out deleted ones; an account of a client who left is still read until its access is removed.
- **Setting it up** (production; needs an admin of Kiganto's Business Manager, Q-24):
  1. Clients share their ad accounts through **partner access**. In **Business settings**, **System users**, add "Kiganto OS" and assign it those ad accounts with **View performance** only.
  2. A Meta app of type Business in the same Business Manager, with the **Marketing API**. In **App Review**, ask for **Advanced access** to `ads_read` and for **Full access** to the Marketing API: Meta asks for both before an app may read other companies' accounts in production. For Full access it wants 500 calls in the last 15 days with fewer than 15% errors, so the first weeks run on the lower limits. Leave **Require app secret** off: the panel stores no app secret.
  3. Give the system user the app as well (**Assign assets**, **Apps**), or no token can be made for it. Then, on the system user, **Generate new token** for that app with `ads_read` (`business_management`, `pages_read_engagement` and `instagram_basic` only when Social needs them), without an expiry if Meta offers it. Some businesses only get 60-day tokens: then enter the expiry date in the panel and replace the token in time. Put it straight into Supabase Vault as `integ_meta`; never into a chat, a file or the panel.
  4. Panel, **Integrations**, Meta, **Set up**: the Business Manager id and the name `integ_meta`.
  5. `CRON_SECRET` and the two `kiganto_*` Vault secrets as for the other syncs (docs/11), and `LIVE_CALLS` = `1`. **`LIVE_CALLS` is one switch for everything:** from then on email, push, WhatsApp and Google Calendar are live too, wherever their own keys are set. Check those keys first.
  6. Enter each ad account in the panel: **Performance ads**, **Add an ad account**, or the brand's **Ads** tab. Choose the brand and the platform, type the number with only its digits (without `act_`), and the currency. The time zone can stay as it is: the sync replaces it, like the name and the currency, by the platform's own at the first read. The Digital Marketing Head, a Team Lead or an Employee who works on the brand can do this; the cap, budget and targets are set by the first two.
  7. The account shows **Request sent** and "Waiting for access" until the sync has read it: within 20 minutes when step 1 is done. The first night then reads 35 days back; until that is finished the figures of yesterday, 7 days, 30 days and the month stay empty. The same happens when an archived account is brought back.
  8. On the account's page choose the **ads owner** (somebody on the brand; without one the Performance Ads Team Lead gets the alerts), the objective, the daily cap and, if there is no approved budget plan, the monthly budget. A Team Lead marks the priority campaigns under **Launch plan**.
- **To check on the first real connection** (the tests use hand-written answers, not recordings): that the token works in the `Authorization` header; that every action has the `7d_click` and `1d_view` numbers; compare one account's spend, leads and purchases of 7 days with Ads Manager (7-day click, 1-day view); the size of a page for the biggest account.

### Google Ads API

- **Access:**
  - the developer token model ended on **9 September 2026**. API access belongs to the **Google Cloud project** of the key, with access levels **Explorer** (2,880 operations in 24 hours), **Basic** (15,000, needs brand verification first) and **Standard** (unlimited). No developer token is needed or sent;
  - each query is one operation. Explorer is enough for about 8 accounts, Basic for 40 and more. Apply for Basic (Q-23);
  - sources: [access levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels), [developer tokens](https://developers.google.com/google-ads/api/docs/get-started/dev-token), [quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas).
- **Auth:** a service account that is a user of the **MCC**, or the refresh token of a Kiganto Google user who has access to it. Every request sends `login-customer-id` = MCC id. Client accounts are linked under the MCC (the client accepts the link request).
- **Built (P3-T03, TODO(Q-23)):** edge function `sync-google-ads`, API **v26** (current; Google ends it in November 2027: change `API_VERSION` in `google.ts` before that), with two jobs on the one Google Ads connection: `google_ads.spend.hourly` (:14 and :44; health, today's spend, today's metrics) and `google_ads.metrics.daily` (01:34 to 05:24 India time; today and the last **31 full days** again, then the campaigns; 35 days back until a nightly read of the account was finished once). The mapping rules are at the top of `sync-google-ads/google.ts`.
  - **Accounts:** only those the team entered in `ad_accounts`, by the customer id, **digits only** (`1234567890`; the database refuses dashes). An account that was never read stays `request_sent`, with the error code, until its link is accepted.
  - **Money:** added up in micros, then rounded once to paise (10,000 micros = 1 paisa, half up). An account not in INR is not converted: it shows its currency and `currency_not_inr`, its money columns are empty, counts are kept, and there is no snapshot for the cap alert.
  - **How long the numbers can still change: 31 days.** Google puts a conversion on the day of its **click**, and its usual window is 30 days. So the results, leads, purchases and revenue of a day can rise until 31 days later, and those of a month are final 31 days after its end (spend, impressions and clicks settle much sooner). Every night reads all 31 days again. An account that set a longer window (90 days at most) keeps its later conversions out of the panel: compare it with Google Ads and set the window back to 30 days, or tell the developer.
  - **Results** are Google's `metrics.conversions`: the actions the account optimises for ("primary"). **Leads** are one stage of a lead, decided for the whole account from the conversion actions it counts (every run asks for them), never day by day: (1) somebody got in touch (lead form, phone call, message, contact, quote, appointment); without such an action (2) leads imported from a CRM; without those (3) qualified, (4) converted leads. The stages are never added together, because they are the same lead again. An action without a conversion in 90 days steps back behind one that has some, so an old form does not hide the qualified leads. If an account changes its actions, days older than 31 keep what "leads" meant before. **Purchases** are the categories purchase and store sale, and **revenue** is the value of those only, never a value put on a lead. An account that counts no lead action has no number of leads, and one that counts no purchase has no purchases and no revenue: empty, not 0. Sign-ups, page views and the like are in the results only.
  - **Search impression share** is stored per day, for the account and per campaign, as Google gives it (0.0999 means "under 10%"). Show it per day; never average it. Empty where there is no Search campaign.
  - **For the Ads pages:** a day on which nothing happened has no row; the campaign's "objective" is its type (`SEARCH`, `PERFORMANCE_MAX`); its status is in Meta's words (`ACTIVE`, `PAUSED`, `DELETED`); a budget shared by several campaigns is left empty; `launched_on` is empty for a campaign that began before we read it; frequency and single ads (`ad_creatives`) are not read. Google's change history is not read: the change log is written by the team.
  - **Operations:** an account takes 5 in an hourly run and 6 in a nightly one; a query that fails is asked again alone. `sync_runs.operations` has the number of each run (`public.sync_run_operations`). In a simulation with 40 accounts a day took 4,560 at 1.2 seconds a request and 12,672 at 0.3.
  - **How many accounts fit:** 40, while Google answers in about a second. At 2.5 seconds from 25 accounts on the hourly data is more than 3 hours old and "Data out of date" opens, and with 40 the nightly data is up to 44 hours old. Then the jobs need more times a day.
- **What an error code means** (`last_error`, `sync_runs.error`). Google names its errors; the number is made from Google's own list, the error's group times 100 plus its value:

| Code | Google's name | What to do |
|---|---|---|
| `google.1702` to `google.1725` (not 1708), `http_401`, `token_missing` | `OAUTH_TOKEN_REVOKED`, `NOT_ADS_USER` and the like; the key is refused or not one we know | make a new key and put it into Vault |
| `google.902`, `google.911`, `google.1708` | `USER_PERMISSION_DENIED`, not linked under the MCC, customer not found | the client accepts the link request; check the customer id |
| `google.924`, `google.908`, `google.928` | `CUSTOMER_NOT_ENABLED`, sign-up not finished, suspended | the client opens the account in Google Ads |
| `google.116`, `google.559` | not Google's 10 digits; a manager account | enter the client account's own 10 digits |
| `google.932`, `google.905`, `google.909`, `google.912`, `google.927`, `google.1726`, `google.1727`, `http_403` | the Google Cloud project has no approved access, its terms are not signed, or the API is off | Google Cloud console, Google Ads API, Overview |
| `google.6603` | `INVALID_LOGIN_CUSTOMER_ID` | the MCC id on the connection is missing or wrong |
| `google.1102` to `google.1106`, `rate_limited` | the daily limit or too many queries at once | nothing, or apply for the next access level |
| `google.138` | this API version has ended | the developer changes the version |
| `http_400` | a query that Google did not understand | nothing on the key or the account: tell the developer |

- **Setting it up** (production; TODO(Q-23): the MCC id, whether all client accounts are linked, and who makes the key). Steps 1 to 4 can start now; Google's checks can take weeks:
  1. **Manager account.** Kiganto's Google Ads manager account (MCC) has a 10-digit id at the top of ads.google.com. In it: **Accounts**, **Sub-account settings**, plus, **Link existing account**, and enter each client's customer id. The client accepts in its own account: **Admin**, **Access and security**, **Managers**. We never ask for a client's password.
  2. **A Google Cloud project of its own**, for example `kiganto-os-ads`, for nothing but the Google Ads API. Never use the project of the Google sign-in (docs/10 step 8): Basic access needs a project that is **External** and **In production**, and the sign-in project must stay **Internal**, or its sign-in screen opens to every Google account.
     In the new project: enable the **Google Ads API**; then **Google Auth Platform**, **Get started** (app name, a company group email); then **Audience**: User type **External**, Publishing status **In production**.
  3. **Access level.** On the Google Ads API's Overview page, **Upgrade access level**: first **Explorer** (reviewed automatically). Then the **brand verification** that Basic needs: **Google Auth Platform**, **Branding**, fill in and save the company's details, **Verify branding** (the button is only there when step 2 is done). When it passes, click **Publish branding within 7 days**: after that the result expires and the verification has to be done again. Then apply for **Basic** straight away. Standard is not needed. No developer token is needed any more.
  4. **Key.** TODO(Q-23), default: a **service account**, because it does not stop when a person leaves or changes a password. In the same project: **IAM and admin**, **Service accounts**, make "Kiganto OS ads", then **Keys**, **Add key**, JSON.
     - *If Google refuses to make a key:* organisations made since 3 May 2024 have the rule "Disable service account key creation" (`iam.managed.disableServiceAccountKeyCreation`) on from the start. Somebody with the role **Organization policy administrator** makes an exception for this **one project**: project `kiganto-os-ads`, **IAM and admin**, **Organization policies**, that rule, **Manage policy**, override the parent's policy, not enforced. After the key is made, set it back to inherit: a key that exists goes on working. Never switch the rule off for the whole organisation. Without an exception, use a person's sign-in (below).
     - In the MCC: **Admin**, **Access and security**, plus, enter the service account's address with **Read only** access; a second administrator may have to approve it.
     - The whole key file goes into Supabase Vault as `integ_google_ads`, then the file is deleted; never into a chat, a mail or the panel.
     - Or a person's sign-in: an OAuth client in the same project and a refresh token with the scope `https://www.googleapis.com/auth/adwords`, stored under the same name as `{"client_id": "...", "client_secret": "...", "refresh_token": "..."}`. The project must be "In production" as in step 2, or the token ends after 7 days.
  5. Panel, **Integrations**, Google Ads, **Set up**: the MCC id and the name `integ_google_ads`.
  6. `CRON_SECRET` and the two `kiganto_*` Vault secrets as for the other syncs (docs/11), and `LIVE_CALLS` = `1`. This one switch also turns on email, push, WhatsApp, Google Calendar and Meta wherever their own keys are set: check those first.
  7. Enter each client account on its brand, platform Google, the customer id without dashes. The page for this comes with P3-T04.
- **To check on the first real connection** (the tests use hand-written answers, not recordings): that a number that is 0 is sent as 0 and not left out; one account's cost, conversions and value of the last **35 days** against the Google Ads page, and the same days again a week later; its conversion actions, their categories and windows, and whether "leads" is the stage the team means; what Google says for an account whose link is not accepted; the size of an answer for the biggest account (a page is halved until it is under 5 MB); the seconds a run takes.

### GA4 and Search Console

- **Built (P3-T06):** edge function `sync-seo`, two jobs on two connections: `gsc.search.daily` (every 10 minutes from 01:39 to 04:29 in India) and `ga4.organic.daily` (every 20 minutes from 01:33 to 04:13). A run has 40 seconds and goes on where the last one stopped; with 60 websites of 50 keywords and 1.2 seconds a request, everyone is read within an hour. The mapping rules are at the top of `sync-seo/seo.ts`; the SQL is `public.seo_sync_*`.
  - **Websites:** only those the team entered in `seo_sites` with a property. Others the service account can reach are never asked for.
  - **Search Console** (API v3, `searchAnalytics.query`): clicks, impressions and average position per day, then the position of each tracked keyword over the last 7 days that have data. Only final days are asked for (`dataState: final`), which are 2 to 3 days old. Days are Pacific time.
  - **Google Analytics** (Data API v1beta, `runReport`): `sessions` and `keyEvents` per day where the default channel group is "Organic Search" and the visit was to the website entered in the panel or a part of it (`hostName`). A property ID of another website therefore gives no data instead of another client's, and a key event on another address (a shop or booking page elsewhere) is not counted. That includes Google's AI Overviews and AI Mode; visits from ChatGPT, Gemini and the like are Google's channel "AI Assistant" and are not counted. The running day is left out. Days are in the property's time zone.
  - **Window:** the last 14 days again on every run, because Google still changes sessions for 2 days and key events for up to 12; back to the last read after an outage (90 days at most); 480 days for a property that was never read, or not for 90 days (Search Console keeps 16 months).
  - **Missing stays missing:** neither source sends a row for a day with nothing in it. None is stored.
  - **Access:** a property that is not shared marks that website only. While no website was ever read, waiting for access is not a fault: no failed run, no alert. An API that is not switched on, or a removed key, stops the run and the connection shows it. `integration_stale` tells the Portal Admin after 30 hours without a good read; there is no alert rule of its own for SEO, as docs/03 names none.
  - **Limits:** far below Google's (Search Console 1,200 requests a minute; Google Analytics 200,000 tokens a day per property). Sources: [search analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query), [its limits](https://developers.google.com/webmaster-tools/limits), [runReport](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport), [its quotas](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas), [service accounts](https://developers.google.com/identity/protocols/oauth2/service-account).
- **Setting it up** (once, about half an hour; then two steps per client):
  1. Open [console.cloud.google.com](https://console.cloud.google.com) with the company account and choose the Kiganto project. Menu, **APIs & Services**, **Library**: search for **Google Search Console API** and press **Enable**; do the same for **Google Analytics Data API**.
  2. Menu, **IAM & Admin**, **Service Accounts**, **Create service account**: name it `seo-reader`, press **Done**. It needs no role. Copy its address (it ends with `.iam.gserviceaccount.com`).
  3. Open the service account, tab **Keys**, **Add key**, **Create new key**, **JSON**. A file is downloaded. Whoever has this file can read every client's numbers: do not mail it or put it in a chat. If Google says that key creation is disabled by an organisation policy (the default for companies that joined Google Cloud since May 2024), ask someone with the role Organization Policy Administrator to switch off the rule "Disable service account key creation" (`iam.disableServiceAccountKeyCreation`) for this project, make the key, and switch it on again.
  4. Supabase, **Integrations**, **Vault**, **Add new secret**: name `integ_search_console`, secret: the whole text of that file. Once more with the name `integ_ga4` and the same text. Then delete the file from the computer and from its bin.
  5. Panel, **Integrations**, **Search Console**, **Set up**: the service account's address and the name `integ_search_console`. The same for **Google Analytics** with `integ_ga4`.
  6. `LIVE_CALLS` = `1`, `CRON_SECRET` and the two `kiganto_*` Vault secrets as for the other syncs (docs/11). `LIVE_CALLS` is one switch for everything: it also turns on email, push, WhatsApp, the calendar and the other syncs, wherever their own keys are set.
  - **For each client, Search Console:** [search.google.com/search-console](https://search.google.com/search-console), choose the property, **Settings**, **Users and permissions**, **Add user**: the service account's address, permission **Restricted**. If the client owns the property, they do this.
  - **For each client, Google Analytics:** [analytics.google.com](https://analytics.google.com), **Admin**, **Property access management**, **+**, **Add users**: the same address, role **Viewer**, without the notice by email. The property ID is under **Admin**, **Property details**, top right: a number, not the ID that starts with G-.
  - **Panel, SEO, Add website:** the brand, the website, the property as Search Console writes it (`sc-domain:example.com`, or the full address with its closing `/`) and the property ID. The numbers are there the next morning; until then the page says "Not read yet", or "Google gives no access yet" when the address was not added.
- **To check on the first real connection** (the tests use hand-written answers, not recordings): that both APIs answer the service account; 28 days of one website against Search Console (search type Web) and against the Google Analytics report "Traffic acquisition", row Organic Search; that a keyword's position matches Search Console with the filter "Query, exact"; which error a property that is not shared really gives; that the `hostName` filter gives the same sessions as the report with that hostname; whether the answer's `metadata` says `subjectToThresholding`, `samplingMetadatas` or `dataLossFromOtherRow`: Google then leaves out, estimates or groups small numbers. The sync does not read these marks; the page says that it can happen.

### Google Calendar and Meet

- **Creating a meeting:** `events.insert` with `conferenceData.createRequest` (type `hangoutsMeet`) and `conferenceDataVersion=1`. The returned `hangoutLink` goes into `meetings.meet_url`.
- **Conflicts:**
  - before saving, `meeting_conflicts()` checks the required participants' meetings in the panel and their Google busy times (`calendar_busy`);
  - a sync every 15 minutes reads those busy times: `events.list` with a `fields` mask, so times only and never a title or a guest. They can be up to 15 minutes old and reach 14 days ahead: a meeting further ahead is checked against the panel's meetings only (the page says so). `events.watch` push channels are not built;
  - for a meeting the person may not see, and for every Google time, the check says only "busy": inside the window asked about, nothing before now, no single appointments, one row for a window over 24 hours, and nothing for a window that starts more than 90 days ahead. The person double-booked and the organisers hear of any clash within 15 minutes through the alert.
- **Option (Q-20):**
  - **domain-wide delegation** (one service account acting for each user; simplest, needs a Workspace admin); or
  - **per-user OAuth consent** (each person connects their calendar once).
- **Built (P2-T08, TODO(Q-20): option A):** edge function `sync-calendar`. Until it is set up, meetings are saved in the panel, `/calendar` says that Google Calendar is not connected, and there is no Meet link.
- **What is sent:** every event is `visibility: private`, because no meeting in the panel is open to the whole company; guests cannot invite others, and with an outside guest the guest list is hidden. The event is read before it is changed: answers given in Google since the last sync are kept, and guests are emailed only when something they would notice changes.
- **Limits:**
  - an answer given in the panel reaches Google with the next change to that meeting;
  - Google gives one change time for a whole event, so when a person answered in both places between two syncs, the later one is a best guess;
  - changes saved within 5 seconds of another one may wait for the next 15-minute run;
  - an event deleted in Google for good (404) is marked on the meeting and not read again until the meeting changes;
  - the Google answers in the tests follow the API reference and are not recorded. To check on the first real connection: cancelling by `status: cancelled`, whether Google resets answers sent with a new event, and whether an unchanged event reads back as it was sent.
- **What the key can reach (choose with Q-20):**
  - **A, domain-wide delegation (built):** whoever holds the key can read and change **every** calendar in the company, titles and guests included, also of people who are not in the panel. The panel asks for times only and opens only the calendars of people who have signed in with a company address, but Google does not enforce that. If chosen: one service account used for nothing else, a new key every year, and someone who watches the Admin console log. Staff should be told that the panel reads their busy times.
  - **B, each person connects their own calendar:** a leaked token reaches one person's calendar, and each person can disconnect. It needs a consent screen, a stored token per person (Vault) and a reminder to those who have not connected; until then their Google times are not checked. In the code only `accessToken()` in `_shared/gcal.ts` and the connect page change.
- **Setting it up** (needs a Workspace super admin; production first, as staging has only fictional people):
  1. Google Cloud project: enable the **Google Calendar API**; create a service account; create one JSON key for it.
  2. Google Admin console, **Security**, **API controls**, **Domain-wide delegation**: add the service account's client ID with the one scope `https://www.googleapis.com/auth/calendar.events`.
  3. Supabase, **Edge Functions**, **Secrets**: `GOOGLE_CALENDAR_SA_EMAIL` (the key file's `client_email`), `GOOGLE_CALENDAR_SA_KEY` (its `private_key`) and `LIVE_CALLS` = `1`. `LIVE_CALLS` also turns on email and push where their own secrets are set. Then delete the key file.
  4. `CRON_SECRET` and the Vault secrets `kiganto_functions_url` and `kiganto_cron_secret` as in docs/11 steps 6 and 7. The page shows "connected" after the first good run.

### Google Sheets (F28, Q-49)

- **Access:** one Google Cloud service account. Its key file, whole, is the Vault secret `integ_google_sheets`; the connection is **Google Sheets** under Admin, Integrations. Scopes: `spreadsheets` and `drive.metadata.readonly`. It reaches only the sheets that are shared with its address. Set-up: docs/12 part 11.
- **How a change arrives.** Three ways were compared in Google's documentation:

  | Way | For | Against |
  | --- | --- | --- |
  | `files.watch` (a notice from Google Drive) | nothing to set up in a sheet | a channel lasts a day at most and must be made again; Google promises no time and no delivery |
  | an Apps Script trigger in each sheet | quick | somebody has to paste and allow a script in every sheet, and it runs under their account |
  | reading the sheet again and again | always works, nothing to set up | up to a minute late; 60 readings a minute |

  Used: the notice, with reading every minute under it. The panel is right without the notice; the notice makes it quicker. Google's push guide names no domain to verify; whether Google takes an address at `supabase.co` shows only with the real account. If it does not, the log says "no notice" and the sheets are read every minute.
- **`sheets-webhook`** takes the notice. It reads no data from it. Google gives back the token of the channel, which the database works out again from `kiganto_cron_secret`; it is stored nowhere. A wrong one gets the same answer and does nothing.
- **`sync-sheets`** runs up to 45 seconds. One reading for a whole file (`values:batchGetByDataFilter`, tabs by their number, so a renamed tab stays the same), dates as numbers of days, never as they are shown. The same content as last time: nothing more. Else only the rows that changed go to `sheet_rows_take`, at most 200 at a time.
- **Writing:** `spreadsheets.batchUpdate` with typed cells, so a text that begins with `=` is never a formula. Just before writing, the tab is read again, because somebody may have moved rows or columns (next point). Notes and colours are set on the headings we know, the lists again when a brand, a person or a code was added. The two columns of the panel are not protected. Requests that delete are refused in our own code.
- **Before anything is taken,** `sheet_rows_here` gets every row that changed, in one call: which rows are gone, and which have the cells of another one. After every writing the tab is read once more.
- **Limits:** 60 readings and 60 writings a minute for one service account; a "slow down" ends the run and all wait a minute. 5,000 rows for a tab.
- **Lines that move while the panel writes** (`land.ts`). Google takes a cell by the number of its line, and people insert, delete, sort and cut lines at the same moment. So before every writing the whole tab is read once more, and only a line whose own cells still say what they said at the first reading gets anything; the rest stays owed until the next look. The database is told what is about to be written and what every line said in those columns (`sheet_writing`; a table in `private`, emptied afterwards). The same writing asks Google for the lines as they stand then (`includeSpreadsheetInResponse`, `responseRanges`). If a cell is not where it belongs, the tab is read again, and every line that has a value of ours, neither had it before nor was to get it, gets back what it said, until a reading finds none; the value stays owed. When a run breaks off, the next one does the same by the note before it takes anything, so a value of the panel is never taken for something a person typed. This holds for every cell written by the number of its line: values, ids and the words in the last column.
- **Which row is it still?** When the other cells of our line changed in the moment of our writing: one other cell is a correction, and both count. If the line says now what another line of the sheet said, or if two or more other cells are different, somebody pasted or typed something else over it. Then our value is taken out (or the cell gets what that other line said), and the row asks. Only the headings we know are compared: a column of one's own may change by itself (`=NOW()`).
- **A tab from which nothing is taken,** look after look, for more than 5 minutes says so on the page **Google Sheets**, and what to check. It goes on trying, and the words go away by themselves.
- **Known limit:** Google has no "write only if unchanged", and what stays is this. (1) What somebody types in the moment between our last reading and our writing, into the very cell that our value hits, is lost: in the right line the panel's value stands, in another one the cell goes back to what it said at that reading; in a line that is so new that no reading knows it, the cell is emptied, and the row says "Not complete yet". If somebody types another payment over the very line in that moment and only one cell besides the amount is different (the date, say), it cannot be told from a corrected date: the line keeps the panel's amount. (2) A formula in such a cell comes back as its value. (3) For a second or so another line can show the wrong value. (4) After a writing whose answer never came, a value that somebody typed is put back once if it is exactly one of those that were on their way and lines have moved: until the next look, and in a tab that was stopped until it is started again, for a day at most. After a day the note is thrown away. Taking a file off empties it at once; if a value of ours stood in a wrong line just then and the same file is connected again, it counts as typed. (5) A column inserted in the very moment of a writing whose answer never comes is not recognised. (6) A writing that hung at Google and is carried out only after a later look has finished can leave a value in another line, and that is then taken for typed. How Google itself orders its editors' changes and ours was not tried yet: no account is connected.
- **Never:** daily updates (only their author hands them in, in the panel), delegations, sign-in domains. A service account has no space of its own in Google Drive, so the panel does not make files. "Make tabs for me" adds tabs to a sheet of yours.
- **Failures:** a tab that cannot be written in (`write_refused`) does not stop the others, and "slow down" is no failure of a sheet. Else a short code on the file, longer pauses (1 to 15 minutes), after 3 in a row the alert `work_sheet_sync_failed`. `sync_runs` has a line when rows were read, when something failed, and at least every hour.
- **Tests:** a made-up Google (`sync-sheets/fixtures.ts`) after the public reference; nothing was recorded, because no account is connected yet (G-12).

### Kiganto CRM and Finance Invoice

- The API is unknown today (Q-07, Q-08). The panel needs:
  - **read invoices and payments by client**, with number, dates, amounts, GST, status and PDF link;
  - **read leads** (if the CRM stays the lead system);
  - a stable client id to map to `brands.crm_account_id`.
- **If there is no API yet:** a scheduled CSV export to a Drive folder, imported nightly, as a stopgap; or the panel becomes the invoice record (option B in F20).

### Lead intake: website form and Meta lead ads

Built in P2-T09: edge function `lead-intake`. Leads live in the panel; `crm_lead_id` links one to Kiganto CRM later, and nothing is read from the CRM (TODO(Q-07): option A). Setting it up: [docs/11, Lead intake](11-staging-setup.md#lead-intake-optional).

**Website form.** `POST https://<project reference>.supabase.co/functions/v1/lead-intake/website`, sent by the website's **server**, never from the visitor's browser, because the secret would be readable there.

| Field | Rule |
|---|---|
| `delivery_id` | Required. A new UUID for each form that is sent |
| `company_name` | Required, up to 200 characters, no web address |
| `email`, `phone` | At least one. Phone: digits, spaces and `+ ( ) - . /` |
| `contact_name`, `city`, `page` | Up to 200, 120 and 200 characters. `page` is where the form was filled in |
| `services` | Service codes, for example `["social_media"]`. A code the panel does not know is left out |
| `message` | Up to 2,000 characters |

- **Signature:** the header `x-kiganto-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>` over the exact body that is sent. It is good for 5 minutes, so sign again when you send again.

  ```js
  import { createHmac, randomUUID } from "node:crypto";

  const body = JSON.stringify({ delivery_id: randomUUID(), company_name: "Demo Foods", email: "riya@demo-foods.test" });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", process.env.WEBSITE_LEAD_SECRET).update(`${t}.${body}`).digest("hex");
  await fetch(`${functionsUrl}/lead-intake/website`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-kiganto-signature": `t=${t},v1=${v1}` },
    body,
  });
  ```

  To check your own code: secret `0123456789abcdef0123456789abcdef`, `t` 1798000000 and the body `{"company_name":"Demo Foods"}` give `baa8285fbf2d985b5c030a12a4062d7d1943c1759e7b6ee770ce05bd8897c1d5`.

| Answer | What the website does |
|---|---|
| 202 | Taken. A delivery sent twice gives 202 again and makes one lead |
| 400 `invalid` | `fields` names the fields that are wrong |
| 401 | Signature, time or secret is wrong. The function's log says which |
| 409 | This `delivery_id` was used for another form. Use a new one |
| 413 | Larger than 16 KB |
| 429, 503, no answer | Keep the form and send it again later with the same `delivery_id`. 30 forms in 10 minutes are taken |

No answer says whether a lead like it exists. The website should have its own protection against bots: a flood of false forms would use up the 30.

**Meta lead ads (optional).** Callback address `.../functions/v1/lead-intake/meta`. Meta sends only an id, signed with the app secret; the panel keeps it. The lead itself is read from the Graph API only with `LIVE_CALLS=1` and `META_LEADS_ACCESS_TOKEN`.

- **Pages:** only leads of the pages in `META_LEADS_PAGE_IDS` are taken, so a client's page connected to the same app does not fill Kiganto's sales. Without the list the route is off. A log line "0 announced" means that a page's id is missing in it.
- **A lead that cannot be read:** an outage, an expired token or a rate limit answers 503, so Meta sends again. After ten refusals of the lead itself, or after 90 days (Meta deletes it then), it is final. `/sales` shows Sales Operations how many wait and how many will not come. They add them by hand from Meta's Leads Centre and click "They are all added".
- **To check on the first real connection:** the Graph version, field names and error codes (`lead-intake/meta.ts`). The tests follow the API reference and are not recorded.

**Text** from both is made plain: no invisible characters, no half emoji. A company name needs a letter or a digit. A Meta form without a company gives "Company not given (contact name)".

**Duplicates** are found by email, phone (an Indian number in any spelling) and company name (without Pvt Ltd, LLP and the like). A lead shows the three most alike, with the reason, and how many more there are. They are never merged.

### WhatsApp Cloud API

- **Setup:** a WhatsApp Business Account, a phone number registered on the Cloud API, and **utility** templates approved for:
  - `critical_alert` (staff);
  - `daily_report` (clients);
  - `remark_escalation` (staff).
- **Who receives messages:** only numbers with recorded opt-in (`brand_contacts.whatsapp_opt_in` with its date, and staff opt-in in settings).
- **Pricing** is per message by category and country. Check Meta's current rate card for India.
- **Built (P3-T09, TODO(Q-27)):** the client's daily report (`daily-client-report`) and the webhook (`whatsapp-webhook`). **Not built:** WhatsApp alerts to staff. `dispatch` has no WhatsApp sender, so those stay "provider off".
- **Webhook:** checks Meta's signature over the raw body, then takes two things: *delivered*, *read* and *failed* of our own messages (`client_report_deliveries`; we keep a hash of the message id, because the id holds the number), and STOP or START (`whatsapp_stops`, by a hash of the number). Numbers we do not know are ignored. The text of a reply is never stored, logged or shown: the message tells the client to write to the Account Manager.
- **Setting it up** (production; the Founder or IT, Q-27). Until all of it is done, clients get the report by email only:
  1. **Number.** Choose a phone number that is not used in the WhatsApp app today. In [business.facebook.com](https://business.facebook.com), **WhatsApp accounts**, add a WhatsApp Business Account and register that number. Meta checks the business and the name people will see; this can take days. Then add a **payment method** to the WhatsApp account (**Billing**): templates cost money, and without one Meta stops sending after a few.
  2. **App.** In the Meta app of the ads sync, add the product **WhatsApp**. Give the system user "Kiganto OS" the WhatsApp Business Account and the app, then **Generate new token** with `whatsapp_business_messaging` only.
  3. **Token.** Supabase, **Integrations**, **Vault**, **Add new secret**: name `integ_whatsapp`, secret: the token. Never into a chat, a file or the panel.
  4. **Panel,** **Integrations**, WhatsApp, **Set up**: the **Phone number ID** (WhatsApp, **API setup**; it is not the phone number) and the name `integ_whatsapp`.
  5. **Template.** WhatsApp Manager, **Message templates**, **Create template**: category **Utility**, name `daily_report`, language **English**, and this body, word for word. Wait until it says **Active**.

     > Hello {{1}}, here is the ads report of {{2}} for {{3}}. {{4}} Questions? Write to your Account Manager, {{5}}. Reply STOP to stop these messages.

     The five blanks are the contact's name, the brand, the day, the results and the Account Manager's name. Samples for Meta's check: `Asha`, `Demo Foods`, `Tuesday, 9 March 2027`, `Meta Ads: Spend ₹12,500, Leads 14, Cost per lead ₹893.`, `Ravi`.
  6. **Webhook.** Supabase, **Edge Functions**, **Secrets**: `WHATSAPP_APP_SECRET` (the Meta app, **App settings**, **Basic**, **App secret**) and `WHATSAPP_VERIFY_TOKEN` (make up a random text of 32 characters or more). In the Meta app, WhatsApp, **Configuration**, **Webhook**: callback URL `https://<project reference>.supabase.co/functions/v1/whatsapp-webhook`, the same verify token, then subscribe to the field **messages**. The app also has to be connected to **our** WhatsApp Business Account, or the webhook is not called for our number: in **API setup** choose our account and number, not Meta's test ones. Without the webhook a STOP does not reach us, so do this before the first message to a client.
  7. `LIVE_CALLS` = `1`. It is one switch for email, push, WhatsApp and every sync (see Email below).
- **To check on the first real connection** (the tests use hand-written answers): one report to a phone of our own (a contact on a brand of our own made for this); that it shows as arrived and read; STOP from that phone, and that the contact then says "Said STOP on WhatsApp"; START, and that it is on again. If STOP does not show within a minute, the app is not connected to the WhatsApp Business Account: a developer connects it once (Meta calls it `subscribed_apps`). Also that a template that is not active gives an error and no message.

### Email

**Brevo** sends our email (Q-03, decided 28 Dec 2026). `EMAIL_PROVIDER` = `brevo`, `EMAIL_FROM`, `BREVO_API_KEY`; the steps, one by one, are in [docs/12](12-production-setup.md), part 11. `gmail` and `resend` still work (the end of that part). Code: `supabase/functions/_shared/brevo.ts`, chosen in `config.ts`. Nothing is sent without `LIVE_CALLS` = `1`, so staging never calls Brevo.

What we rely on in Brevo's documentation, read on 28 Dec 2026:

| What | Where |
|---|---|
| `POST https://api.brevo.com/v3/smtp/email`, header `api-key`; 201 with a `messageId` | [Send a transactional email](https://developers.brevo.com/reference/send-transac-email) |
| `headers.idempotencyKey` in the body, a UUID, kept 30 minutes; a repeat is answered `duplicate_parameter` and not sent | [Idempotency](https://developers.brevo.com/docs/heterogenous-versions-batch-emails) |
| 401 key, 402 no credits, 403 not allowed, 429 too many calls; error codes | [How it works](https://developers.brevo.com/docs/how-it-works) |
| 1,000 calls a second on every plan | [Rate limits](https://developers.brevo.com/docs/api-limits) |
| Free plan: 300 emails a day; up to 1,000 more wait at Brevo, the rest are **not delivered**; "Sent with Brevo" under each | [Limits of the free plan](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan) |
| Unknown IP addresses can be refused, also with a good key; Brevo switches this on by itself after 30 days without a new address | [IP security](https://developers.brevo.com/docs/ip-security), [help page](https://help.brevo.com/hc/en-us/articles/5740111683858-Authorize-and-block-IP-addresses-for-API-and-SMTP-security) |
| Brevo code, DKIM, DMARC | [Authenticate your domain](https://help.brevo.com/hc/en-us/articles/12163873383186-Authenticate-your-domain-with-Brevo-Brevo-code-DKIM-DMARC) |
| Events, and the token of a webhook; after a 4xx or 5xx other than 429 an event is thrown away | [Events](https://developers.brevo.com/docs/transactional-webhooks), [Token](https://developers.brevo.com/docs/secured-webhooks), [Retries](https://developers.brevo.com/docs/retry-mechanism) |
| `removeTrackingPixel` works on the Enterprise plan only; links are always rewritten | [Change of 29 Oct 2026](https://developers.brevo.com/changelog/2026/10/29) |

The help pages (help.brevo.com) refuse automatic reading; what stands here about them comes from a search engine's extract. Whoever sets it up reads them once.

- **No email twice.** Each email has a key made from our own id and the address. When Brevo does not answer, the panel asks once more at once with the same key: the answer says whether the first one had arrived. A client's report without an answer after that is "no answer", for a person to decide. A staff message is tried again, at most four times in all.
- **What ends a try.** Tried again: 429, 5xx, no answer. Final, and a person has to act: `key_refused`, `ip_refused`, `sender_refused`, `account_refused`. Each writes a failed row on **Admin**, **Sync runs**, and the Portal Admin gets the alert "Email is not going out" (`integration_stale`) until an email goes out again.
- **The daily limit.** `EMAIL_DAILY_LIMIT` is what the plan allows (without it: 300 with Brevo, no limit with the others). The database counts what went out in the last 24 hours. Notifications and digests stop at 80% of it, client reports at 90%, critical messages at 100%. What is over it waits and is looked at every 15 minutes: a notification up to 48 hours (then it is in the next digest), a digest three hours, a daily report until 9:00 pm. The Portal Admin gets the alert "The daily email limit is used up".
- **Emails that come back** (edge function `email-webhook`; secret `BREVO_WEBHOOK_SECRET`, 32 characters or more). Hard bounce, blocked and invalid address: the email counts as not delivered. For a colleague, the Portal Admin gets the alert "Emails do not reach ...". For a client's contact, the report says so beside the name and the Account Manager gets an alert. Opens and clicks are never read or stored. With Gmail and Resend nothing comes back: an email to a dead address counts as sent.
- **Privacy.** Every email asks Brevo not to track it, but Brevo follows that only on its Enterprise plan. So **Anonymous email tracking** has to be on in the account. Links in emails still go through an address of Brevo. Brevo keeps a log with addresses and subjects.
- **No unsubscribe link:** these are messages about work and reports a client asked for. A colleague switches kinds off under **Settings**; a client's contact is unticked on the brand. None of our emails has an attachment.
- **To check on the first real email** (the tests use answers written from the documentation): that a wrong key, a blocked address and an unknown sender give the codes above; that the webhook's token arrives as `Authorization`; and that `X-Mailin-custom` comes back with an event.
- **Content:** every email has the title, record, a short preview and a button to the deep link. No sensitive figures (fees, personal data) in email bodies; they say "Open in Kiganto OS".
- **Client reports (P3-T09)** go out through the same provider and the same address (`EMAIL_FROM`), but read differently: the whole report is in the email, with no link and no word about the panel. Before the first one: the address has to be one a client may see (for example `Kiganto <reports@…>`, Q-03; TODO(user question, 2026-12-26): one address for both, or its own for clients), and its domain needs SPF, DKIM and DMARC, or clients' mail servers put it in spam. Replies are not read; the email names the Account Manager and their address.

### Instagram, Facebook Pages, YouTube and LinkedIn (P3-T05)

Edge function `sync-social`, read-only, once a night in several short runs. Until a platform is connected nothing is called, and `/agency/content/accounts` says "Not read yet".

| | Instagram and Facebook Pages | YouTube | LinkedIn company pages |
|---|---|---|---|
| Job | `meta.social.daily`, on the Meta connection | `youtube.social.daily` | `linkedin.social.daily` |
| API | Graph API v26.0 (the same as `sync-meta`) | Data API v3, Analytics API v2 | Community Management API, version 202611 |
| Followers | now | now, public to three digits; none when the channel hides them | now |
| Per day | reach, views, interactions; Instagram also saves, shares and website clicks | views, likes + comments + shares, only for channels the connected Google user owns | reach, impressions, interactions, shares, clicks |
| Per post, for 28 days | views, reach, interactions | views, likes + comments | impressions, reach, interactions |
| A day is | Pacific time | Pacific time | UTC |

- **Which accounts:** the handles entered at `/agency/content/accounts`. The platform's id is found from the handle and kept. Accounts of a client who left are not read.
- **Which posts:** those whose live link was recorded on the calendar. For LinkedIn the link must have `urn:li:share` or `urn:li:ugcPost` in it; the short "activity" link names a different number and is not matched.
- **Missing is not 0:** a figure the platform does not send stays empty. A sum is empty when a part of it is. Instagram stories are not read.
- **First read:** 30 days back. After that the last 3 finished days every night, because Meta's figures can be 48 hours late, and further back after an outage.
- **A figure that Meta retires** is left out, and the other figures are still read. The sync run says `unusable_rows` and the account says that one figure is missing: read Meta's changelog, then change the list in `sync-social/meta_social.ts`.
- **Failures:** each account fails on its own and says so. A refused token marks every account of that connection; a refused Page token only that Page.

**Setting up Instagram and Facebook** (after the Meta connection of the ads stands):

1. In Meta Business settings, ask each client to share their Facebook Page, with the Instagram account linked to it, with Kiganto's Business Manager as a partner. The Instagram account must be a business or creator account. Never take a password.
2. Give the system user "Kiganto OS" those Pages, with insights.
3. Assign the Kiganto app to the system user (Business settings, **Users**, **System users**, the user, **Assign assets**, **Apps**). Without it no token can be made. Then make its token again (**Generate new token**) with these permissions beside the ones for ads: `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`, `read_insights`, `instagram_basic`, `instagram_manage_insights`. For Pages of other businesses the Meta app needs advanced access for them (App Review).
4. Put the new token into the same Vault secret (`integ_meta`).
5. Supabase, **Edge Functions**, **Secrets**: `LIVE_CALLS` = `1`, if it is not set yet. It is one switch: it turns on email, push and every sync that has its own secrets.
6. In the panel, `/agency/content/accounts`: enter each handle; the address of the profile works too. The next morning the account says "Read every night" and shows its followers.

**Setting up YouTube:**

1. In a Google Cloud project, **APIs and services**, **Library**: enable the YouTube Data API v3 and the YouTube Analytics API.
2. **OAuth consent screen**: fill it in and press **Publish app**. While it is in testing, Google ends the token after 7 days.
3. **Credentials**, **Create credentials**, **OAuth client ID**, type **Web application**. Under **Authorised redirect URIs** add `https://developers.google.com/oauthplayground`. Note the client ID and the client secret.
4. Make the refresh token, once, in Google's own tool:
   1. open `https://developers.google.com/oauthplayground`, press the gear, tick **Use your own OAuth credentials** and enter the client ID and secret;
   2. in the box **Input your own scopes** enter `https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly` and press **Authorize APIs**;
   3. sign in with one Kiganto Google user and allow it, then press **Exchange authorization code for tokens**;
   4. copy the **Refresh token**.
5. Vault secret `integ_youtube`, one line: `{"client_id": "...", "client_secret": "...", "refresh_token": "..."}`. Afterwards remove the address of step 3 from the client again.
6. In the panel, **Integrations**, **Set up** YouTube with that name; `LIVE_CALLS` as for Instagram. Subscribers and video figures are public, so they work for every channel at once. The figures per day need the channel's owner: for a client's channel they stay empty.

**Setting up LinkedIn** needs LinkedIn's approval first, so it is built and tested against made-up answers only:

1. Make an app at the LinkedIn developer site, for Kiganto's own company page, and let a page admin verify it.
2. Ask for the product "Community Management API". LinkedIn checks the business email, the company, its website and privacy policy. First comes the Development tier; for daily use ask for the Standard tier, which needs a screen recording.
3. A Kiganto member must be administrator of every client page.
4. Make the access token in LinkedIn's own [token generator](https://www.linkedin.com/developers/tools/oauth/token-generator) (developer site, **Docs and tools**). Choose the app, tick `rw_organization_admin` and `r_organization_social`, sign in as that member and copy the token.
5. Vault secret `integ_linkedin`: the token. In the panel, **Integrations**, **Set up** LinkedIn with that name and the day it ends, about 60 days later; `LIVE_CALLS` as for Instagram. Before that day do steps 4 and 5 again: edit the secret in Vault and enter the new day.
6. LinkedIn ends each API version after about a year. A refused version shows as `http_426`: change `VERSION` in `sync-social/linkedin.ts`.

**To check on the first real connection** (nothing below was recorded; the fixtures follow the references):

- the token works in the header, and `me/accounts` gives the system user's Pages with their tokens;
- which day Meta puts a figure under when one Pacific day is asked for: compare three days with Instagram's own insights;
- `insights.metric(...)` inside the lists of posts; if Meta refuses it, posts are asked one by one (Instagram) or the account shows an error (Facebook);
- the Page metrics `page_follows`, `page_media_view`, `page_total_media_view_unique` and `page_post_engagements` still answer;
- LinkedIn's lists in an address (`List(...)`, `timeIntervals=(...)`).

Pages read on 26 December 2026: [Instagram account insights](https://developers.facebook.com/docs/instagram-platform/api-reference/instagram-user/insights/), [media insights](https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights/), [media list](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media), [Page insights](https://developers.facebook.com/docs/graph-api/reference/insights/), [Page posts](https://developers.facebook.com/docs/graph-api/reference/page/published_posts/), [YouTube channels](https://developers.google.com/youtube/v3/docs/channels), [YouTube Analytics](https://developers.google.com/youtube/analytics/reference/reports/query), [LinkedIn share statistics](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/share-statistics), [organizations](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-lookup-api), [posts](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api), [app review](https://learn.microsoft.com/en-us/linkedin/marketing/community-management-app-review).

### Competitor ads

- The **Meta Ad Library API** returns ads about social issues, elections or politics, and ads delivered in the EU. It does **not** return ordinary commercial ads shown only in India.
- The **Google Ads Transparency Center** has no official API.
- **So weekly competitor snapshots:**
  1. the job prepares a row per competitor with direct links to their Ad Library and Transparency Center pages;
  2. a team member fills the counts and formats.
- The rule "do not scrape sites against their terms" applies (CLAUDE.md G-12). Revisit if Meta extends the API.
- **Where a connector would go:** the job is SQL only (`private.open_competitor_snapshots()`, P3-T10), so there is no edge function. A later `sync-*` connector (contract below, nothing called without `LIVE_CALLS=1`) reads this week's `competitor_snapshots` rows whose `active_ads_meta` is empty and whose competitor has a `meta_page_id`, and fills only that column, only while it is still empty. A number a person typed is never replaced.

## Connector contract (every edge function `sync-*`)

Built in P3-T01: `supabase/functions/_shared/connector.ts` (the interface), `runner.ts` (the runner), `vault.ts` (the token). `sync-calendar` (P2-T08) has its own handler; it shares the registry, `sync_runs` and the stale rule.

```ts
interface Connector<T extends Target, Raw, Row> {
  provider: Provider;                                   // enum provider
  job: string;                                          // e.g. 'meta.insights.hourly'
  hosts: readonly string[];                             // the only hosts it may call, e.g. ['graph.facebook.com']
  alertRules?: string[];                                // rules to run when the run ends
  openFirst?: boolean;                                  // more work than one run: finish what is open first
  window(now, lastRead): Window;                        // the days to read of one account, e.g. lastDays(now, 7, lastRead)
  listTargets(ctx): Promise<T[]>;                       // e.g. connected ad_accounts
  fetchPage(ctx, target, window, cursor): Promise<Page<Raw>>;  // one page and the next cursor
  map(raw, target): Row | null;                         // pure; unit-tested against fixtures
  upsert(rows, target): Promise<number>;                // on the natural key, at most 500 rows
  targetDone?(target, outcome): Promise<void>;          // its own last_synced_at (outcome.readTo) and status
}
```

What the runner does for every connector:

- **One run per connection.** The lock is the running `sync_runs` row, on a 5-minute lease. A run that died is closed as `failed`, `lease_expired`, by the next one.
- **Records the run:** records read, written and unusable, accounts read and failed, a short error code. One account that fails does not stop the others; the run is then `partial`.
- **Waits and retries:** a server error or timeout is tried 4 times in all; a rate limit is waited out when there is time. When there is not, that account is left for the next run and the others go on; refused again there, with no page in between, it counts as failed. Two accounts limited in a row stop the run: the limit is then the whole connection's.
- **Asks every account in every run:** an account that needs more than one turn stays open, with its own window and page, and goes on after the others with the time that is left, in this run and the next ones. While others wait, one account takes at most half of the time that is left. When one run is too short to ask everyone, the next one asks the rest first.
- **`openFirst`, for more work than one run:** a connector that sets it goes on with what the last run left open before it asks those who were not asked yet. Without it every run opens more accounts than it ends, and with many accounts the time to which everyone was read falls behind although each one is read.
- **Awaited accounts:** a target the connector marks `awaited` was never read and may have no access yet. When there are no others, the run closes as `no_accounts`: nothing to read, not a failed sync.
- **Ends every account:** a next page that repeats, more than 1,000 pages in one window, or an answer over 5 MB fails that account only. An empty next page is the end. A failed account is read again in the next round, from where it was last read to.
- **Stops at 40 seconds** and saves its place after every page.
- **Says how good the data is:** up to the time to which **every** account was read, not up to the last run. One slow or failing account holds that time back: the page says "Not every account is read yet", `integration_stale` opens when that time is more than 3 hours (hourly) or 30 hours (daily) ago, and `alerts.source_stale()` is true from the first run until everyone was read once, for the provider and for that job. Only an account we have no access to does not hold it back.
- **Token:** read from Vault by the run that holds the lock, never logged or stored, and sent only to the connector's `hosts`: https, no user name in the address, no other port, no redirect. A run stops at its next page when the connection is disconnected or given another Vault name. Errors are codes from a fixed list (`http_403`, `graph.190`), never a provider's text, link, account or name.
- **`LIVE_CALLS`** unset: nothing is called and no run is recorded.

### How to add a connector

1. **Connector:** copy the shape of `_shared/fixtures/fixture_connector.ts`. Record the provider's answers as fixtures, without tokens or real names, and test with `runConnector` as `_shared/runner.test.ts` does. Put the token in a header, not in the URL. Return the cursor value only, never the provider's "next" link, and put a cursor or an account id into the address with `URLSearchParams` or `encodeURIComponent` only.
   - `hosts`: every host it calls, the token endpoint too. Use `ctx.call` for every request, never `fetch`.
   - `window(now, lastRead)`: called for each account when it is begun. Start at `lastRead` or earlier, or days are lost after an outage longer than the window (`lastDays` does it, up to 90 days).
   - `targetDone`: write `outcome.readTo` into `last_synced_at`, never `now()`.
   - An account we have no access to (removed, closed, unpaid): give the `SyncError` a `status`. Without one, the sync keeps saying that not every account is read. HTTP 403 has one already.
   - Rate limits: throw kind `rate_limit` with the provider's wait. Meta's are per ad account, and the runner then goes on with the others. When one account must be given up at once, throw kind `target`.
   - A refused token stops the run without `targetDone`: accounts that show their own `connection_status` have to be marked by the connector.
   - A new error code goes into `CODES` in `runner.ts` and into `private.sync_error_code`, in a new migration (`runner.test.ts` compares the two: point it at that migration). Provider error numbers need no entry: `graph.`, `google.`, `youtube.` or `linkedin.` and up to 6 digits.
   - A provider with a daily limit on requests: count them and pass the run's total to `public.sync_run_operations(provider, total)`, as `sync-google-ads` does. `sync_runs.operations` keeps it.
2. **Function `sync-<name>`:** `Deno.serve((req) => handleSync(req, "sync-<name>", [connectors], { store: createSyncStore(db), fetch, live: liveFromEnv(env), log, cronSecret }))`, with `verify_jwt = false` in `config.jsonc` as `dispatch` has.
3. **Migration:** a function `private.sync_registry_<name>()` returning `(job, function_name, provider, cadence, cron, token)`: cadence `hourly` or `daily`, cron in UTC, token `vault`. Revoke execute on it from `public, anon, authenticated, service_role`. End with `select private.schedule_sync_jobs(true);`. Nothing else is needed for the schedule or for `integration_stale`.
   - **Two jobs on one connection** never run together: the second answers `busy` and does nothing until its next time. Give them different minutes (Meta ads and social share the Meta connection).
   - **More than 40 seconds of work** needs more than one cron time: a daily job that needs 3 runs gets 3 or more times a night, an hourly one runs every 20 minutes. Set `openFirst` as well. Otherwise the data is late by design, and the page and the alert say so.
4. **CI:** a step for the new function in `.github/workflows/ci.yml`.
5. **Alert rules on the data:** raise nothing new while the account (site, profile) itself was not read; go by `alerts.source_stale('<job>', p_now)`, with the job the rule reads from (a provider's name asks for all its jobs, so a late social job would silence a rule on ads), only when a row does not say when it was read, because one broken account makes the whole source late. Go on returning a hit whose alert is open (`alerts.is_open(key)`), or the engine clears it as solved. Name the rule in the connector's `alertRules`, so that it runs when the sync ends.

### How to connect a provider (Portal Admin, Founder or Business Head)

1. Supabase, **Integrations**, **Vault**, **Add new secret**: name `integ_<provider>`, for example `integ_meta`, or `integ_<provider>_<something>`; secret: the token. A connection can only name a token of its own provider.
2. In the panel, **Integrations**, **Set up**: the account id, that Vault name, and the expiry date if the token has one. The panel has no field for the token itself.
3. To replace a token, edit the secret in Vault. To stop, **Disconnect** in the panel and remove the secret from Vault.

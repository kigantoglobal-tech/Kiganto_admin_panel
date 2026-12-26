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
| Google Ads API | OAuth refresh token of a Kiganto user with MCC access; `login-customer-id` = MCC id | customers, campaigns, metrics | — (phase 6: pause) | hourly; 7-day backfill nightly | same as Meta | 3 |
| Instagram and Facebook Pages (Graph API) | system user with page access | profile insights, media insights | — | daily | `social_accounts`, `social_metrics_daily`, `content_items` | 3 |
| GA4 Data API | service account added as Viewer to each property | sessions, key events (organic) | — | daily | `seo_metrics_daily` | 3 |
| Search Console API | service account added as user to each property | clicks, impressions, position, queries | — | daily (lags about 2 days) | `seo_metrics_daily`, `seo_keywords` | 3 |
| YouTube Data and Analytics API | OAuth of the channel owner or manager | views, subscribers | — | daily | `social_metrics_daily` | 3 |
| LinkedIn Community Management API | OAuth, app approval needed | page followers, post stats | — | daily | `social_metrics_daily` | 3 (if approved) |
| WhatsApp Cloud API | System user token, WhatsApp Business Account, approved templates | delivery status webhooks | template messages | on event | `notifications`, `client_reports` | 3 |
| Email (Resend or Gmail API) | API key, or a Workspace service account sending as the sender | bounces (webhook) | emails | on event | `notifications` | 1 |
| Web Push | VAPID keys | — | push messages | on event | `push_subscriptions` | 1 |
| Google Drive | links only (phase 1); optional Picker later | — | — | — | `brand_links`, `*_url` columns | 1 |
| Google Sheets and Drive (people sheets), **parked: panel only (F28)** | Service account, a member of the shared drive "People sheets" (no domain-wide delegation needed) | changed rows of each person's sheet | make the sheet, header row, protection, validation, sharing; add columns | 15 min; on Create | `work_sheets`, `work_sheet_columns`, `work_sheet_rows` | 1 |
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

### Google Ads API

- **Access:**
  - the developer token model ended on **9 September 2026**, and API access now belongs to the **Google Cloud project**, with access levels **Explorer** (2,880 operations a day), **Basic** (15,000 a day, needs an application including brand verification) and **Standard** (unlimited);
  - for about 30 client accounts with hourly syncs, Explorer is too small. Apply for Basic (Q-23);
  - sources: [access levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels), [developer update, Feb 2026](https://developers.google.com/ads/blog/posts/2026/02/an-update-on-google-ads-api-developer), [Explorer access](https://developers.google.com/ads/blog/posts/2025/10/explorer-access-is-now-available-for).
- **Auth:**
  - an OAuth refresh token of a Kiganto Google user who has access to the **MCC**;
  - every request sends `login-customer-id` = MCC id;
  - client accounts are linked under the MCC (the client accepts the link request).
- **Queries:**
  - GAQL `SELECT campaign.id, campaign.name, campaign.status, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value FROM campaign WHERE segments.date DURING TODAY`;
  - micros ÷ 10,000 = paise.
- **Budget:** the operation count per sync is roughly accounts × queries. Batch with `SearchStream`, one query per account per hour.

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

### Google Sheets: one sheet per person (F28, parked)

> **Parked.** Panel only (user decision 2026-12-24): daily work is entered in the panel; no per-person Google Sheets; the P1-T22 design is parked on branch p1-t22. The design below is kept for reference only.

- **Where:** a shared drive owned by the company, folder `settings.people_sheets_folder` (Q-42). Sheets in a shared drive stay with the company when someone leaves.
- **Access:** one Google Cloud service account, added to that shared drive as Content manager. It needs the Sheets API and Drive API scopes `spreadsheets` and `drive.file`. Its key is in Vault and is never in `web/`.
- **Make:** `files.copy` of a blank template into the folder, then `spreadsheets.batchUpdate` to write the header, add a protected range on row 1 (editors: the service account only), data validation per column, and a hidden column `_row_id`. Then `permissions.create`: writer for the person, reader for their manager and HR. Notification emails from Drive are turned off; our own welcome email carries the link.
- **Read:** `spreadsheets.values.get` on the used range every 15 minutes, compared against `work_sheet_rows` by `_row_id`. New rows get an id written back in one `values.batchUpdate`. Quota: about 2 read calls per sheet per run; 200 people is well inside the default 300 reads per minute per project.
- **Never:** the system never deletes a row, a column or a sheet. A header row that was changed by hand is put back at the next run and logged.
- **Failures:** a sheet that cannot be opened (moved out of the drive, unshared) sets `work_sheets.status = 'sync_error'` and, after 3 runs, fires `work_sheet_sync_failed` to Portal Admin.
- **Tests:** recorded fixtures for make, read and write-back; `LIVE_CALLS=1` only in staging.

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
- **Who receives messages:** only numbers with recorded opt-in (`brand_contacts.whatsapp_opt_in`, and staff opt-in in settings).
- **Webhook** for delivery status updates `notifications.whatsapp_sent_at` and failures.
- **Pricing** is per message by category and country. Check Meta's current rate card for India.

### Email

- **Option A (Resend):**
  - verify the sending domain (SPF, DKIM, DMARC);
  - from address per Q-03, e.g. `notifications@kiganto.com`.
- **Option B (Gmail API):**
  - a Workspace service account with domain-wide delegation sends as a group address;
  - the Workspace sending limits apply.
- **Content:** every email has the title, record, a short preview and a button to the deep link. No sensitive figures (fees, personal data) in email bodies; they say "Open in Kiganto OS".

### Competitor ads

- The **Meta Ad Library API** returns ads about social issues, elections or politics, and ads delivered in the EU. It does **not** return ordinary commercial ads shown only in India.
- The **Google Ads Transparency Center** has no official API.
- **So weekly competitor snapshots:**
  1. the job prepares a row per competitor with direct links to their Ad Library and Transparency Center pages;
  2. a team member fills the counts and formats.
- The rule "do not scrape sites against their terms" applies (CLAUDE.md G-12). Revisit if Meta extends the API.

## Connector contract (every edge function `sync-*`)

```ts
// supabase/functions/_shared/connector.ts
export interface Connector<Row> {
  provider: Provider;                       // enum provider
  job: string;                              // e.g. 'meta.insights.hourly'
  listTargets(db): Promise<Target[]>;       // e.g. connected ad_accounts
  fetch(target, window, secrets): AsyncIterable<RawRecord>;  // paginated, rate-limit aware
  map(raw): Row;                            // pure; unit-tested against fixtures
  upsert(db, rows: Row[]): Promise<number>; // on natural key, in batches of 500
}
// runner: opens sync_runs row → for each target: fetch→map→upsert, catches per target,
// updates connection_status on auth errors → closes sync_runs with counts → triggers dependent alerts
```

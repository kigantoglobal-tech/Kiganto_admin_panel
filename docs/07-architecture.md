# Architecture

## 1. Stack at a glance

| Layer | Choice | Why |
|---|---|---|
| Database | **Supabase Postgres** (region ap-south-1, Mumbai) | One relational source of truth. RLS enforces access in the database, and SQL computes the KPIs and alert rules close to the data |
| Auth | **Supabase Auth**, Google sign-in only, plus a **Before User Created** hook | Company Google accounts; the hook rejects other domains and people not in `people` before an account exists |
| Realtime | **Supabase Realtime**: Postgres Changes (RLS-aware) and private Broadcast channels | Live bell, badges, thread messages, typing |
| Jobs | **pg_cron** (Supabase Cron), with **pg_net** to call edge functions | Alert engine, KPI compute, syncs and digests, without a separate worker server |
| Server functions | **Supabase Edge Functions** (Deno, TypeScript) | Integrations (Meta, Google, WhatsApp, email), dispatch, imports |
| Secrets | **Supabase Vault** for integration tokens; the web host's and Supabase's environment variables for app keys | Tokens never sit in tables or code |
| Files | **Supabase Storage**, private buckets with RLS | SOWs, proposals, attachments. Large media stays in Google Drive and is linked |
| Web app | **Next.js** (App Router, TypeScript, React Server Components) on **Netlify's free plan** for staging (P1-T27); the production host is chosen before go-live (P5-T06) | Server rendering with the user's session. The server code names no single host (`web/src/lib/hosting.ts`), so either Netlify or Vercel can run it |
| UI | Tailwind CSS, **shadcn/ui** (Radix primitives), zod, lucide icons, Recharts | Accessible components we own the code of; dense tables |
| Data access | `@supabase/ssr` (cookie sessions), generated TypeScript types (`supabase gen types`) | Type-safe queries; RLS applies because every query runs as the user |
| PWA and push | Web App Manifest, service worker, Web Push (VAPID) | Install on phones, push notifications |
| Email | **Brevo** (Q-03); Gmail API or Resend stay possible | Transactional emails and digest |
| WhatsApp | WhatsApp Business **Cloud API** (Meta), utility templates | Critical alerts to staff and daily reports to opted-in client contacts |
| Monitoring | Sentry (web and edge), Supabase logs, a `sync_runs` dashboard in the panel | Errors and failed syncs visible to Portal Admin |
| Tests | Vitest (units), **pgTAP** (RLS, rules, KPIs), Playwright (end-to-end) | RLS and alerts are where bugs hurt most |
| CI/CD | GitHub, GitHub Actions, Supabase CLI migrations, Netlify CLI (staging) | Every change tested; migrations applied by CI only |

## 2. Diagram

```mermaid
flowchart TB
  subgraph Users
    B[Browser / installed PWA]
  end
  subgraph Web [Web host: Netlify for staging]
    N[Next.js App Router<br/>Server Components + Server Actions<br/>runs as the signed-in user]
  end
  subgraph Supabase [Supabase ap-south-1]
    AU[Auth + Google<br/>Before User Created hook]
    DB[(Postgres<br/>RLS on every table<br/>audit triggers)]
    RT[Realtime<br/>Postgres Changes + private Broadcast]
    CR[pg_cron jobs<br/>alerts.run / kpi.compute / housekeeping]
    EF[Edge Functions<br/>sync-* / dispatch / digest / import / reports]
    ST[Storage<br/>private buckets]
    VA[Vault<br/>integration secrets]
  end
  subgraph External
    META[Meta Marketing + Graph API<br/>Ad Library]
    GADS[Google Ads API via MCC]
    GA[GA4 Data API, Search Console]
    GC[Google Calendar / Meet, Drive]
    WA[WhatsApp Cloud API]
    MAIL[Brevo]
    CRM[Kiganto CRM + Finance Invoice]
    YT[YouTube, LinkedIn]
  end
  B <-->|HTTPS, cookies| N
  B <-->|WebSocket, user JWT| RT
  N -->|user session| DB
  N --> AU
  B -->|upload with signed URL| ST
  CR --> DB
  CR -->|pg_net| EF
  EF --> DB
  EF --> VA
  EF <--> META & GADS & GA & GC & WA & MAIL & CRM & YT
  DB --> RT
```

## 3. Request paths

| Action | Path |
|---|---|
| Page load | Next.js server component reads with the user's session (`createServerClient`). RLS filters the rows. Badge counts come in one RPC |
| Form save | A Server Action validates with zod, then inserts or updates as the user. Triggers write the audit log and notifications. `revalidatePath` refreshes the page |
| Remark send | Insert into `thread_messages` from the browser (RLS allows it). Trigger runs `notify()`. Realtime pushes the new row to open remark windows, docked mini windows, the Remarks list and bells |
| Record changed | A trigger notes the table; `private.live_tick()` (pg_cron, every 5 seconds) runs the alert rules that read it and sends an empty hint on `live:<page>`; open pages of that kind read themselves again (`web/src/components/live`) |
| Alert raised | `private.live_tick()` or the regular pg_cron runs call `alerts.run()`, which inserts `alerts` and calls `notify()`. Realtime updates bells. `dispatch` sends push, email and WhatsApp |
| Sync | pg_cron calls `pg_net.http_post` to the edge function with a shared secret. The function reads its token from Vault, calls the API, upserts rows and writes `sync_runs`. Dependent alert rules run afterwards |
| File upload | The server issues a signed upload URL for the private bucket. The browser uploads directly. An `attachments` row is written with the path |
| Import | Upload the CSV, then the `import` edge function validates every row and stores the errors. The user clicks Apply and the function applies everything in one transaction |

## 4. Repository layout

Defined in [`FILE_STRUCTURE.md`](../FILE_STRUCTURE.md): one repository with `app/` (Next.js), `supabase/` (migrations, functions, tests, seed), `spec/` (the generator) and `e2e/`.

## 5. Environments

| Env | Supabase | Web | Data | Who deploys |
|---|---|---|---|---|
| local | `supabase start` (Docker) | `next dev` | `seed.sql` (fictional) | developer or agent |
| staging | project `kiganto-os-staging` (Free plan until real data needs backups, §12) | Netlify project for staging only (free plan), `https://<site>.netlify.app` | fictional data only (the seed and made-up imports) | CI on merge to `staging` (Netlify's own Git builds are not used) |
| production | project `kiganto-os-prod` (Pro plan, its own organisation) | not chosen yet (P5-T06): Vercel Pro or a paid Netlify plan | real | CI on merge to `main`, after a manual approval in GitHub |

- Migrations reach staging and production only through `supabase db push` in CI. Nobody edits the production schema in the dashboard.
- **Two tables are outside the spec.** `kiganto_environment.mark` holds one row that says `staging` or `production`; a local database has none. A person writes it before the first deploy (docs/11 step 5, docs/12 part 2) and nobody changes it on production. `private.environment()` reads it for the background jobs, the test sign-in and the guard in front of the made-up data; the deploy and the backup read the row itself and refuse a wrong or missing one. No API role can see it and no backup copies it. It is a row and not a database setting, because Supabase does not let its role `postgres` store a setting of our own (found on 27 December 2026). The other one is `kpi.runs`, the log of the nightly KPI runs and their errors (P4-T01, accepted in its review). It holds no business data, is not reachable through the API and refuses every role. Everything else starts in `spec/spec.py`.
- Each environment has its own Google OAuth client, VAPID keys, email sender and integration tokens.
- **Staging on Netlify's free plan** (P1-T27, checked 25 Dec 2026; sources in docs/11, "The Netlify free plan"):
  - The site is **public**. A private project on the free plan opens for the account owner only. So the test sign-in (`/login/test`) is refused on every Netlify deploy, staging included, and the deploy's smoke check fails if it answers.
  - Server functions run in the **United States** (Ohio); choosing a region needs a paid plan. The database stays in Mumbai, so staging is slower than production should be. The §10 targets are not measured on staging.
  - The security headers come from `web/next.config.ts`, because Netlify's own header rules do not reach server-rendered pages.
  - The proxy (`web/src/proxy.ts`) runs as a Netlify edge function; everything else runs as a serverless function.
- **Production** (P5-T06): `.github/workflows/deploy-prod.yml`, off until the variable `PROD_DEPLOY` is `on`. The steps for a person are in docs/12. It runs on Vercel or Netlify (variable `PROD_WEB_HOST`); docs/12 uses Vercel Pro as the default, because it can run in Mumbai.
- **Choosing the production host** (P5-T06): it must allow company use, run near Mumbai if possible, and serve production from its own account, so that the staging deploy token cannot reach it.

## 6. Computation in the database

| Thing | Where | Why there |
|---|---|---|
| Alert rules | SQL functions `alerts.rule_<code>()` | Read many tables at once; the same result for everyone; testable with pgTAP |
| KPIs | SQL functions `kpi.<code>(period)` writing `kpi_measurements` | Traceable (`source_record_ids`); one definition |
| Status rules (QC before schedule, SOW before onboarding, required reasons) | `before update` triggers | Cannot be bypassed by a different client |
| Derived fields (`is_late`, `first_pass`, `due_at` from SLA, `renewal_on`) | Triggers or generated columns | Always consistent |
| Working-day maths | `work.add_working_hours(ts, hours, person)`, `work.working_days_between()` | Holidays and per-person working days in one place |

**Ads figures that can still change.** A KPI or report on `ad_metrics_daily` must not treat a period as final too early, because platforms add conversions to past days:

| Platform | A conversion belongs to the day of | Days that are read again every night | A month is final |
|---|---|---|---|
| Google Ads | the click | today and the last **31** full days | 31 days after its end |
| Meta | the click or view | today and the last **7** full days | 7 days after its end |

This holds for results, leads, purchases and revenue; spend settles within days. `leads`, `purchases` and `revenue` are empty, not 0, where the account does not count them: then CPL, CPA or ROAS is "not known".

Business logic in TypeScript is limited to formatting, forms and integration mapping.

## 7. Security

- **Authentication:**
  - Google only, restricted to company domains plus the `people` allowlist, through the Before User Created hook;
  - session cookies through `@supabase/ssr`;
  - JWT expiry 1 hour with refresh.
- **Authorisation:** RLS everywhere, with no delete policies and column rules enforced by triggers (04).
- **Keys:**
  - the browser has only the anon or publishable key;
  - the `service_role` key exists only in edge functions and CI secrets;
  - integration tokens are in Vault, and `integration_connections.secret_ref` holds the name, not the value.
- **Client platforms:**
  - partner or manager access only (Meta Business Manager system user, Google Ads MCC);
  - **no client passwords are ever requested or stored.**
- **Audit:** an append-only `audit_log` trigger on every table, with restricted columns masked. Exports are logged too.
- **Headers** (`web/src/lib/security-headers.ts`, P5-T01): a content security policy, HSTS, Permissions-Policy, Referrer-Policy, X-Frame-Options, nosniff and Cross-Origin-Opener-Policy `same-origin` (Google sign-in is a redirect in the same window, so it needs no other window).
  - The policy lets a page load only from this site and talk only to this site and its Supabase project (https, and wss for Realtime). No frames, no plugins, no `eval`, no `onclick=""`. A new outside address (Sentry in P5-T06) is added there.
  - **Inline scripts are allowed (`'unsafe-inline'`), and it is the one loose part.** Next.js writes each page's data as inline scripts; their text differs per person, so hashes cannot name them, and nonces do not work with the prerendered shells of `cacheComponents`.
  - Next.js 16.5 has a setting that would close it, `experimental.externalBrowserRuntime`: page data goes into inert `<template>` elements and only our theme script stays inline, allowed by its hash. It moves the app to React's experimental release, so it is not used. Look again when it is stable.
  - No report-only policy is sent meanwhile: it would log every inline script on every page and show nothing new.
- **Uploads:** private buckets, signed URLs that expire after 10 minutes, a 25 MB limit and a MIME allowlist.
- **Rate limits:** the Supabase Auth defaults, plus per-user limits on import and send endpoints.
- **Dependencies:** Dependabot (`.github/dependabot.yml`: `web/` and the GitHub Actions, weekly, in groups) and `pnpm audit --prod` in CI, which fails on high and critical holes. Actions are pinned by commit and the CLIs by version.

## 8. Privacy (India DPDP Act 2023)

- **Purpose and minimisation:**
  - employee data is used for work management only;
  - salary, bank and ID numbers are kept out of the panel;
  - personal fields live in `people_private` (HR only).
- **Consent:** WhatsApp messages to client contacts only with a recorded opt-in (`whatsapp_opt_in`, `whatsapp_opt_in_at`).
- **Retention** (proposed, Q-30; nightly jobs, docs/02):
  - notifications for 12 months, read or not;
  - `audit_log` for 7 years (finance overlap);
  - `ad_spend_intraday` for 90 days;
  - candidates not hired, 12 months after closing.
- **Rights:**
  - HR can export a person's data;
  - deletion requests anonymise personal columns and keep work records.
- **Breach:** Sentry and Supabase alerts go to Portal Admin. The incident steps are in `docs/runbook.md` (P5).
- Confirm the obligations and timelines that apply to Kiganto with a legal adviser. This section is a design aid, not legal advice.

## 9. Backups and recovery

- **Supabase Pro** has daily backups. Point-in-time recovery is a paid add-on (Q-29).
- **A second copy every night** (P5-T03, `.github/workflows/backup.yml`): the database is dumped, read from start to end, encrypted for a key that is not in GitHub, stored in a private bucket outside Supabase, downloaded again and compared. Copies are kept for 8 weeks, and always the newest 7. Off until docs/12 part 7 is done.
- **Not in any backup:** files uploaded to Supabase Storage, sign-in accounts (they are made again at the next sign-in) and keys.
- **Restore drill** before go-live with a copy of staging, then once a quarter with a copy of production, always into a new project that is deleted afterwards. Steps in `docs/runbook.md`, recorded in `LOG.md`.

## 10. Performance targets

| Measure | Target |
|---|---|
| Page first load (India, 4G) | under 2.5 s LCP |
| Remark window open | under 300 ms (data prefetched on hover) |
| Remark delivered to an open bell | under 2 s |
| Alert raised after somebody wrote what causes it | under 10 s |
| Change of somebody else on an open page | under 10 s; under 20 s on a list that changes all the time |
| Alert raised after time made it true | under 15 min (under 1 h for ads) |
| Badges per page | 1 RPC call |
| Each statement of a page, for each role, after some months of data (`supabase/perf/93_volume.sql`) | under 300 ms, none over 1 s |
| KPI compute nightly | under 10 min |

**What live pages cost (Q-49).** Supabase counts a hint as one message, and one more for each open page that gets it. The Pro plan includes 5 million a month, then US$2.50 for each further million (docs read 28 Dec 2026). A visible page gets at most one hint in 15 seconds (the overview of the heads one in 5), half as many after 1,500 in a day; a tab that is hidden for a minute gets none. An estimate: with 2.5 hours of visible panel a day for each person and a change in 6 of 10 intervals, about 0.4 million a month for 50 people and 1.6 million for 200, before the bell's own messages. The most it can be, with 200 pages open in front of somebody 10 hours a day and changes without a pause: about 8.6 million, US$10 more. `private.live_sent` counts the hints of the day. Each hint also makes each open page load once more on the web host; on Netlify's free plan (staging) that uses credits, so close tabs there.

## 11. Expected running costs

Prices change. Check each vendor's page before committing (Q-31).

| Item | Plan | Monthly (approx.) | Note |
|---|---|---|---|
| Supabase production | Pro | US$25, plus usage | Includes daily backups. Usage quotas (Realtime connections and messages, edge invocations) per [Supabase billing docs](https://supabase.com/docs/guides/platform/billing-on-supabase): check the current figures on [pricing](https://supabase.com/pricing) |
| Supabase staging | Free; Pro only if real data must be kept there (§12) | 0 to 25 | Free projects pause after about 7 days idle and have no backups. In the production organisation it would cost about US$10 more, so it stays in its own |
| GitHub | Free now; Team before go-live | 0, then per user | Branch rules and environments are free while the repository is public; on a private one they need Team. **The approval before a production deploy (required reviewers) works on a private repository only on the Enterprise plan** (checked 26 Dec 2026, [GitHub's page](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)); the deploy stops if it is missing |
| Docker Desktop | Personal (free) | 0 | Free under 250 employees and US$10 million revenue; above either, a paid plan |
| Web host, staging | Netlify Free | 0 | Company use allowed. 300 credits a month, 15 per publish; the site pauses when they run out, until the next month (docs/11) |
| Web host, production | not chosen (P5-T06) | paid | Vercel Pro (per seat; Vercel Hobby is not for commercial use) or a paid Netlify plan (Pro is US$20 a month, 25 Dec 2026). Check both price pages then |
| Email | Brevo: free up to 300 a day, with its name under each email; paid before clients get reports | see Brevo's price page | Depends on volume (digest × people per day) |
| WhatsApp Cloud API | per message | variable | Utility template rates for India on Meta's rate card |
| Sentry | Team, or the free Developer plan | 0 to 26 | |
| Google Ads API, Meta API, GA4, GSC, Calendar | free | 0 | Google Ads access level on the Cloud project; Basic needs an application (Q-23) |
| Domain | existing | 0 | e.g. `os.kiganto.com` (Q-05) |

## 12. Accounts: now and later

Only the free accounts in the first three rows are needed to start (gate G-0). The steps are in `docs/10-phase-0-setup.md`.

| Account | Owner (Q-04) | Used for | When |
|---|---|---|---|
| GitHub organisation and repository | Founder or IT | Code, CI | **P0**, Free. Public for now. GitHub Team only if it becomes private; it then loses the approval before a deploy (§11) |
| Supabase organisation, project `kiganto-os-staging` | Founder or IT | Database, auth, functions | **P0**, Free plan (below) |
| Google Cloud project, Internal consent screen, sign-in clients for local and staging | Workspace super admin (Q-02) | Google sign-in; later Ads API access, Calendar, GA4, GSC | **P0** |
| Brevo account, sender and DNS records of the domain | IT | Notification email, client reports | before go-live (Q-03, docs/12 part 11) |
| Netlify account and staging project | Founder or IT | Hosting staging | P1-T27, Free plan (docs/11 step 2) |
| Production web host account | Founder or IT | Hosting production | P5-T06, before go-live; separate from the staging account |
| Google Ads manager account (MCC), API Basic access | Ads lead | Client account access | Apply by week 4; used in P3 (Q-23) |
| Meta Business Manager system user | Ads lead plus IT | Marketing API, Instagram Graph | Set up by week 4; used in P3 (Q-24) |
| WhatsApp Business Account and number | Founder | Alerts, client reports | P3 (Q-27) |
| Supabase organisation on Pro, project `kiganto-os-prod` | Founder or IT | Production | P5-T06, before go-live |
| Sentry | IT | Error monitoring | P5-T06 |

Developer machine: Git, Node.js 26 LTS, pnpm, WSL 2, Docker Desktop (for `supabase start`) and the Supabase CLI. **As of 22 Dec 2026, this Windows machine has Git, the GitHub CLI and Python only** (16 GB of memory, virtualisation on). The rest is installed in P0-T01 (docs/10 steps 1 to 5).

**Supabase Free until go-live.** Staging runs on the Free plan through P4. Free has everything the panel uses: RLS, Google sign-in, the Before User Created hook, Realtime, Edge Functions, Cron, Vault, Storage and the Mumbai region.
- **Limits:** 500 MB database, 1 GB storage, 5 GB egress, 50,000 monthly users. If the database passes 400 MB once ad data flows in (P3), upgrade staging.
- **Pausing:** a Free project pauses after about 7 days with no activity. It is restored from the dashboard with no data lost; daily CI keeps it awake.
- **No backups:** real company data never goes on a Free project.
- **Production** is `kiganto-os-prod` in its own organisation on Pro (P5-T06): US$25 a month, one small project covered, daily backups. Staging stays Free in its own organisation; both projects in one Pro organisation would cost about US$35.
- **Gates G-2 and G-3** put a real deal and two test client ad accounts on staging. If that data must be kept, upgrade staging to Pro then (Billing, Change plan; it upgrades in place).

**GitHub Free** gives branch rules and environments to public repositories only. The repository is public for now, so `main` and `staging` are protected and the deploy secrets sit in a `staging` environment (docs/11 steps 4 and 9). `p1-foundation` is not protected: reviewed work is merged there by direct push. If the repository goes private on Free, all of that stops working until GitHub Team (P5-T06).

**Local Google sign-in.** The local client's ID and secret go in `supabase/.env`, copied from `supabase/.env.example` (P0-T03) by a person. Agents never open it (G-06).

Plans checked 22 Dec 2026: [Supabase pricing](https://supabase.com/pricing), [billing FAQ](https://supabase.com/docs/guides/platform/billing-faq), [auth hooks](https://supabase.com/docs/guides/auth/auth-hooks), [GitHub rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets), [Vercel fair use](https://vercel.com/docs/limits/fair-use-guidelines), [Netlify credits](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/) (25 Dec), [Docker Desktop licence](https://docs.docker.com/subscription/desktop-license/).

# Questions for the Founder

Answer under **Answer:** for each question. A short line is enough. Where a question has a default, the build uses it until you answer. Code that relies on a default is marked `TODO(Q-xx)`, so it can be found and changed later.

**Priority**

- 🔴 **Needed before the build starts.** Q-01, Q-04 and Q-06 open gate G-0 (BUILD_PLAN P0); Q-02 is needed before P1-T06 (Google sign-in). The other four can follow in the first weeks: Q-03 by week 2 (email, P1-T12), Q-23 and Q-24 by week 4 because their approvals take weeks, and Q-05 before go-live.
- 🟠 **Needed during the phase listed.**
- 🟢 **Can wait.**

## Summary

| ID | Topic | Priority | Blocks |
|---|---|---|---|
| Q-01 | Sign-in email domain(s) | 🔴 G-0 | P1-T06 consent screen and sign-in |
| Q-02 | Google Workspace admin | 🔴 before P1-T06 | docs/10 step 8, P1-T06, Q-20 |
| Q-03 | Notification sender address and email service | 🔴 by week 2 | P1-T12 |
| Q-04 | Who owns the GitHub, Supabase, Vercel and Google Cloud accounts | 🔴 G-0 | P0-T02, P0-T06 |
| Q-05 | Panel web address | 🔴 before go-live | P5-T06 |
| Q-06 | Who signs off phase gates and production deploys | 🔴 G-0 | every gate |
| Q-07 | Kiganto CRM: API, and where leads live | 🟠 P2 | P2-T09 |
| Q-08 | Finance Invoice: source of invoices and payments | 🟠 P2 | P2-T06 |
| Q-09 | HRMS overlap: leave and attendance | 🟠 P4 | P4-T06 |
| Q-10 | Client daily report: 7:30 AM or PM, and contents | 🟠 P3 | P3-T09 |
| Q-11 | Daily update cut-off time | 🟠 P1 | P1-T13, P1-T15 |
| Q-12 | Working days, office hours, who skips daily updates | 🟠 P1 | P1-T02 |
| Q-13 | Client issue response times | 🟠 P2 | P2-T07 |
| Q-14 | Internal brands list | ✅ answered 28 Dec 2026 | — |
| Q-15 | Billing minimums and who approves exceptions | 🟠 P2 | P2-T02 |
| Q-16 | The 28 influencer sectors | 🟠 P3 | P3-T07 |
| Q-17 | The 28 Studio categories | 🟠 P3 | P3-T08 |
| Q-18 | KPI weights, targets, which KPIs are live at launch | 🟠 P4 | P4-T04 |
| Q-19 | Who covers approvals when a Team Lead is away | ✅ answered 27 Dec 2026 (leave and access requests) | — |
| Q-20 | Google Calendar connection method | 🟠 P2 | P2-T08 |
| Q-21 | QC checklist and editing SOP documents | 🟠 P3 | P3-T05 |
| Q-22 | Brand assets: logo, colours, font | 🟠 P1 | P1-T08 |
| Q-23 | Google Ads manager account and API access | 🔴 by week 4 (slow to approve) | P3-T03 |
| Q-24 | Meta Business Manager and system user | 🔴 by week 4 (slow to set up) | P3-T02 |
| Q-25 | Should the panel ever pause campaigns? | 🟢 P6 | — |
| Q-26 | Meta attribution setting | 🟠 P3 | P3-T02 |
| Q-27 | WhatsApp number and uses | 🟠 P3 | P1-T12, P3-T09 |
| Q-28 | People costs and brand profitability | 🟢 P4 | P4-T09 |
| Q-29 | Point-in-time recovery add-on | 🟠 P5 | P5-T03 |
| Q-30 | Data retention and privacy contact | 🟠 P5 | P5-T01 |
| Q-31 | Running-cost budget | 🟠 by week 4 (first paid item: production, P5-T06) | P1-T23, P5-T06 |
| Q-32 | Retire the earlier Laravel plan? | ✅ answered 22 Dec 2026 | — |
| Q-33 | Names of the five process steps | ✅ answered 27 Dec 2026 | — |
| Q-34 | SOW owner and deadline | 🟠 P2 | P2-T02 |
| Q-35 | Operations Head's units and departments | ✅ answered 27 Dec 2026 | — |
| Q-36 | Departments for growth and retention and for strategy and analytics | 🟠 P1 | seed |
| Q-37 | Employee list for import | 🟠 P1 | P1-T18, P5-T05 |
| Q-38 | Client, contract and lead lists for import | 🟠 P2 | P5-T05 |
| Q-39 | Who has the Finance role | 🟠 P2 | P2-T06 |
| Q-40 | Staff notification defaults | 🟢 P1 | P1-T12 |
| Q-41 | New joiners: Google account, setup lists, tools, employee code | 🟠 P1 | P1-T20, P1-T21 |
| Q-42 | People's Google Sheets: drive, service account, daily update, roles, columns | 🟠 P1 | P1-T22 |
| Q-44 | Does the Founder approve whom the Business Head makes HR? | ✅ answered 27 Dec 2026 | — |
| Q-45 | Who reads a request to HR about the Business Head? | ✅ answered 27 Dec 2026 | — |
| Q-46 | Is the prototype the target for design and KPIs? | ✅ answered 28 Dec 2026 | — |
| Q-47 | Which KPIs does an employee see? | ✅ answered 28 Dec 2026 | — |
| Q-48 | One total score per person? | ✅ answered 28 Dec 2026 | — |
| Q-49 | Google Sheets connected live? | ✅ answered 28 Dec 2026 | — |
| Q-50 | Does the Head of Sales give tasks, and to whom? | ✅ answered 31 Dec 2026 | — |

---

## 🔴 Before the build starts

### Q-01 Sign-in email domain(s)

**Question:** Which Google Workspace domains may sign in? The website and public email use `kiganto.com`, but staff accounts may be on `kigantoglobal.com`. Is it one of them or both?

**Why:** Only these domains get past the sign-in hook. Everyone else is refused before an account is created.

**Default:** `kigantoglobal.com` only.

**Answer:** `kigantoglobal.com` only (2026-12-22). `kiganto.com` and any other domain cannot sign in; another domain can be added later in Admin, allowed domains. Added to the reference data in `spec/spec.py`, so every environment allows it from the first deploy.

### Q-02 Google Workspace admin

**Question:** Who is the Google Workspace super admin? They need to:

- create the OAuth client for sign-in;
- approve calendar access (Q-20);
- add DNS records for the email sender (Q-03).

**Answer:** Partly answered (user, 2026-12-23): the user has created the Google OAuth clients and configured Supabase client auth themselves, so the user acts as the Workspace admin for sign-in. The super admin's name, calendar access (Q-20) and DNS records for the sender (Q-03) are still open.

### Q-03 Notification sender address and email service

**Question:** Which address should panel emails come from (for example `notifications@kiganto.com` or `os@kigantoglobal.com`), and which service should send them?

- **A. Resend** (recommended): simple, needs 3 DNS records on the domain.
- **B. Gmail API** from a Workspace group address: no new vendor, but Workspace sending limits apply.

**Why:** Escalations, unread-remark emails and the 09:00 digest go out from this address.

**Default:** A, from `notifications@<sign-in domain>`.

**Answer:** B, Gmail API, from `admin@kigantoglobal.com` (user, 2026-12-23: the mailbox is created; the Google OAuth verification step is still in progress). Recorded by the coordinator from the user's message, which spelled the domain `kantglobal.com`; the user confirmed `admin@kigantoglobal.com` for notifications on 2026-12-24. Still open: the Gmail refresh token (Google OAuth Playground step), needed only before real email is switched on; until then email stays off or mocked.

**Changed (user, 28 Dec 2026):** email goes out through **Brevo** instead of the Gmail API. The user says the Google side is done (OAuth clients for sign-in, local and staging, and the mail client with its Playground step); the Gmail way stays in the code as a second choice. Needed for Brevo: an account, the sender address and the DNS records of the domain, and an API key, which goes only into the Edge Function secrets. Built (P5-BREVO); the steps are in docs/12, part 11. **Still open for the user:** the plan (the free one sends 300 emails a day and writes "Sent with Brevo" under each, also under clients' reports), and whether clients' reports come from the same address.

### Q-04 Account owners

**Question:** Who owns (creates, and is billed for) each of these? The owner should be a company account, not a personal one.

- GitHub organisation and repository
- Supabase organisation (staging and production)
- Vercel team
- Google Cloud project
- Sentry

**Default:** all created under one shared IT admin account, with the Founder added as a second owner.

**Answer:** The default (2026-12-22). Every account is created under the shared IT admin account, with the Founder added as a second owner. Today: the repository is under the `kigantoglobal-tech` GitHub account, a user account and not an organisation, so it cannot have a second owner; moving it to a GitHub organisation on the Team plan is part of P5-T06, with branch protection. The Supabase organisation holds `kiganto-os-staging`; the Founder still needs to be added there as an owner. Vercel, Google Cloud and Sentry follow the same rule when they are created. Netlify (2026-12-24, staging on the free plan, P1-T27) is created under the shared IT admin account too; its free plan has one seat, so it cannot have the Founder as a second owner.

### Q-05 Panel web address

**Question:** At what address should the panel live (for example `os.kiganto.com` or `panel.kigantoglobal.com`)? Who can add DNS records?

**Default:** `os.kiganto.com`.

**Answer:** `os.kiganto.com` (user, 2026-12-27). Still open: who can add the DNS record (docs/12 part 1 and part 3, step 5).

### Q-06 Who signs off gates and production deploys

**Question:** Who approves:

- each phase gate (G-0 to G-5);
- each production deploy (a GitHub approval)?

Name one person and a backup.

**Default:** the Founder, with the Business Head as backup.

**Answer:** The default (2026-12-22). The Founder signs off every gate (G-0 to G-5) and approves every production deploy; the Business Head is the backup.

### Q-23 Google Ads manager account and API access

**Question:**

1. What is Kiganto's Google Ads manager account (MCC) id?
2. Are all client Google Ads accounts linked under it?
3. Who is the Google user with MCC access that the panel will connect as?

**Why:** API access now belongs to the Google Cloud project (the developer token model ended on 9 Sep 2026):

- **Explorer** allows 2,880 operations a day, which is not enough for hourly syncs of many accounts.
- **Basic** allows 15,000 a day and needs an application that includes brand verification. It can take time, so apply early.

**Default:** apply for Basic as soon as the Google Cloud project exists.

**Answer:**

### Q-24 Meta Business Manager and system user

**Question:**

1. What is Kiganto's Meta Business Manager id?
2. Do clients share their ad accounts, Pages and Instagram accounts through **partner access** to this Business Manager?
3. Who can create a **system user** for the panel?

**Default:** one system user named "Kiganto OS", with read-only ads permissions.

**Answer:**

### Q-32 Retire the earlier Laravel plan?

**Question:** `Downloads\admin_panel_html\platform` holds an earlier build plan on Laravel 13, MySQL and Redis (waiting at gate G-0). This package uses **Supabase and Next.js**, as you asked. Should the Laravel plan be retired?

**Why:** Two plans for the same panel would split the work. The useful parts of the Laravel plan are already carried over:

- its integration facts;
- the builder-plus-independent-tester orchestration;
- its hard rules.

**Default:** retire it, and keep the folder as a reference only.

**Answer:** Retired (Founder, 22 Dec 2026). The Laravel plan is not built. The folder stays as a read-only reference with a `RETIRED.md` notice; this Supabase and Next.js package is the only build plan.

---

## 🟠 During the build

### Q-07 Kiganto CRM

**Question:**

1. Does Kiganto CRM have an API (REST, webhooks) the panel can read?
2. Where should leads and the sales pipeline live?
   - **A.** In the panel (recommended if the CRM cannot hold C1, C2, growth plan, SOW and onboarding). The CRM keeps contact records and the panel links to them.
   - **B.** In the CRM, with the panel reading stages from it.

**Default:** A. Leads are entered or imported into the panel and linked by `crm_lead_id`.

**Answer:**

### Q-08 Finance Invoice

**Question:** Should invoices and payments come from Finance Invoice (inside Kiganto CRM)?

- **A.** Yes (recommended), synced every 15 minutes. Needs an API or a scheduled export.
- **B.** No, they are entered in the panel.

**Default:** B until an API exists, then A.

**Answer:**

### Q-09 HRMS overlap

**Question:** HRMS is under development. Until it is ready, should the panel handle leave requests, HR queries and the joiner checklist? (It never handles leave balances, payroll, salary, bank or ID data.) When HRMS is ready, do these move there?

**Default:** yes, light versions in the panel, behind a switch so HRMS can take over.

**Answer:**

### Q-10 Client daily report

**Question:**

1. Is the daily client report sent at **7:30 AM** (yesterday's results) or **7:30 PM** (today's results)?
2. What must it contain: spend, results, CPL or ROAS by platform, top creatives, anything else?
3. Email, WhatsApp or both?

**Default:** 7:30 AM, yesterday's results, by email, plus WhatsApp to contacts who opted in.

**Answer:** **10:30 in the morning**, with yesterday's results (user, 2026-12-27). `settings.client_daily_report_time`. Content and channels: the default stays (spend and results by platform and the top ads, by email, plus WhatsApp to contacts who opted in). The first **monthly** report is about the month in which the client's contract was in the panel by the 15th: confirmed too.

### Q-11 Daily update cut-off

**Question:** By what time must the daily update be submitted?

**Default:** 19:00 IST, with a reminder at 18:00.

**Answer:** **One update a day: a reminder at 12:30 in the afternoon, at the latest 18:30** (user, 2026-12-27). It counts as missing as soon as HR has added the person with a role, from their first working day after that and not before their joining date, also when they have never signed in. Nothing counts for the days before the panel was opened to people. The reminder of whoever never signed in goes by email. docs/02 F10.

### Q-12 Working days, office hours, exemptions

**Question:**

1. Which days are working days (Mon to Fri, or Mon to Sat)?
2. What are the office hours used for SLAs?
3. Who is exempt from daily updates (Founder, Business Head, others)?
4. Please share the 2027 holiday list.

**Default:** Mon to Sat, 09:30 to 18:30; the Founder and Business Head exempt.

**Answer:** **Office hours 09:30 to 19:30** (user, 2026-12-27), so a working day has 10 hours; times that mean days moved with it (1 day = 10 working hours, 2 days = 20). **The Founder and the Business Head write no updates.** Working days: Monday to Saturday, the default, was not contradicted and stays. Still open: the holiday list for 2027 (`templates/import/holidays.csv`).

### Q-13 Client issue response times

**Question:** How soon must a client query be answered, by severity?

**Default:**

| Severity | Respond within |
|---|---|
| Critical | 2 working hours |
| High | 4 working hours |
| Medium | 1 working day |
| Low | 2 working days |

**Answer:** The default table is confirmed (user, 2026-12-27). In settings a working day counts as 10 hours since Q-12: medium 10, low 20 working hours.

### Q-14 Internal brands

**Question:** Which brands are internal? They get full tracking (tasks, content, ads, KPIs) but are left out of revenue, invoices, renewals and client counts. Is that right?

**Default:** Kiganto Agency and Kiganto AI, treated as described.

**Answer:** Kiganto's own brands are only the company's own branches: Kiganto Agency (Social media, Performance ads, SEO, Influencers), Kiganto Studio, Kiganto AI and Kiganto Tech. There is no Biganto EdTech; it was never decided (user, 2026-12-28). Kind `internal` stays as it is for them: full tracking, left out of revenue, invoices, renewals and client counts.

### Q-15 Billing minimums

**Question:** Confirm the minimums: **₹35,000 a month per service category** and **₹1,00,000 per deed**. Who can approve a deal below them: the Business Head, the Founder, or either?

**Default:** as stated; either the Business Head or the Founder approves.

**Answer:** (2026-12-25) **The amount of a deal is never approved in the panel.** The Business Head and the Founder are informed of each deal and its amount, and of a later change to it, and can write remarks on it. A deal below the minimums is flagged but not blocked. **The SOW is approved** (Business Head or Founder, their own included), then signed, and only then can the deal go to onboarding. If the price, file, services or dates change after the approval, the SOW must be approved again. This replaces the default above and the pricing approval in docs/02 F4.

### Q-16 The 28 influencer sectors

**Question:** Please list the 28 sectors used for brands and the creator database (for example fashion, beauty, fitness and sports, food, tech, finance, travel, parenting, education...).

**Default:** a draft list is seeded for review in P3.

**Answer:**

### Q-17 The 28 Studio categories

**Question:** Please list the 28 Studio production categories (for example product photography, model shoots, reels, UGC, ad films, animation...).

**Default:** a draft list is seeded for review in P3.

**Answer:**

### Q-18 KPI weights, targets, launch set

**Question:** The catalogue has 117 KPIs (see `docs/06-role-data-sheets-and-kpis.generated.md`). All start as **tracking only**.

1. Which ones count toward scorecards at launch?
2. What weight does each have in its role?
3. What is the target for each?

**Default:** all tracked; none scored until you set targets in P4 after one month of baseline data.

**Answer:**

### Q-19 Cover when a Team Lead is away

**Question:** When a Team Lead is on leave and has not set a delegate, who approves their access requests and reviews, and answers remarks assigned to them?

**Default:** their manager (Operations Head or Digital Marketing Head), then the Business Head.

**Answer:** The Business Head or HR (user, 2026-12-27, to the question "A Team Lead is away and chose no stand-in. Who approves their team's leave and access requests?"). Either of them decides, both are told, and the first decision counts. The Team Lead's own manager no longer does it. HR can so give access to a client or project, without getting it. docs/02 F17 and F21, docs/04 §7.

The answer is about leave and access requests. Performance reviews and remarks for an absent Team Lead were not asked about and stay as they were.

### Q-20 Google Calendar connection

**Question:** How should the panel create meetings with Meet links and check for clashes?

- **A. Domain-wide delegation** (recommended): one service account, set up once by the Workspace admin.
- **B. Each person connects their calendar once.**

**Default:** A.

**Answer:**

### Q-21 QC checklist and editing SOP

**Question:** Please share the current Kiganto QC checklist and editing SOP, as documents or lists. They become the checklists that must pass before any creative is scheduled.

**Default:** a generic 10-point checklist until shared.

**Answer:**

### Q-22 Brand assets

**Question:** Please share the logo files (SVG), brand colours (hex) and fonts for the panel.

**Default:** a neutral palette with a blue accent and the Inter font.

**Answer:**

### Q-26 Meta attribution

**Question:** Meta stopped returning the 7-day-view and 28-day-view windows on 12 Jan 2026. Should all reports use **7-day click, 1-day view**?

**Default:** yes.

**Answer:**

### Q-27 WhatsApp

**Question:**

1. Which phone number should be the WhatsApp Business sender?
2. Is the WhatsApp Business Account already set up?
3. Should WhatsApp be used for:
   - critical alerts to staff (opt-in);
   - daily reports to clients (opt-in per contact)?

**Default:** both uses; email only until the number and templates are approved.

**Answer:**

### Q-29 Backups

**Question:** Supabase Pro includes daily backups. Do you also want point-in-time recovery (restore to any minute, a paid add-on)?

**Default:** daily backups plus a weekly export; decide on point-in-time recovery before go-live.

**Answer:**

### Q-30 Data retention and privacy contact

**Question:**

1. Who handles privacy questions and data requests under India's DPDP Act (name and email)?
2. Are these retention periods OK?
   - notifications: 12 months;
   - audit log: 7 years;
   - intraday ad spend: 90 days;
   - candidates not hired: 12 months.

**Default:** the Founder; the periods above. Please confirm with your legal adviser.

**Answer:**

### Q-31 Running-cost budget

**Question:** Do you approve the monthly running costs in `docs/07 §11`: roughly Supabase Pro US$25, plus the production web host, plus email, plus WhatsApp per message, plus optional Sentry? Prices change, so please check the vendor pages.

**Note (2026-12-24, user decision "we go free"):** staging runs on Netlify's free plan, not Vercel, because Vercel's free plan is not for commercial use and Netlify's allows it. It costs nothing; when its monthly allowance runs out, staging pauses until the next month (docs/11). The production host is still open and is chosen before go-live (P5-T06).

**Answer:**

### Q-33 The five process steps

**Question:** The company profile describes a five-step process from research and strategy to execution and reporting. What are the exact names of the five steps? They become the project templates for every service.

**Default:** Research → Strategy → Planning → Execution → Reporting.

**Answer:** The five names are confirmed (user, 2026-12-27): Research → Strategy → Planning → Execution → Reporting. A new project of any department can start with these five as its milestones (`settings.project_steps`, docs/02 F8).

### Q-34 SOW owner and deadline

**Question:** Confirm the SOW process:

- the Account Manager writes the SOW with the Team Leads;
- the client signs it within **3 days** of the final payment;
- onboarding cannot start before it is signed.

Who chases if it is late: the Head of Sales?

**Default:** as stated, and the Head of Sales chases.

**Answer:**

### Q-35 Operations Head's remit

**Question:** Which units and departments does the Operations Head oversee: all four units, or only Studio, Kiganto AI and Tech (with the Digital Marketing Head covering the Agency)?

**Default:** Studio, Kiganto AI and Tech, plus cross-department handoffs everywhere.

**Answer:** All four units (user, 27 Dec 2026): Agency, Studio, Kiganto AI and Tech. The role gives them, nobody adds a grant. The Digital Marketing Head keeps the Agency as before. Management and Shared functions are not included. docs/04 §3 note 23.

Second answer (user, 28 Dec 2026), to "Should the Operations Head choose which people work on which client, in all four branches?": yes, the Operations Head can do it for all of them; a Team Lead does it for their own branch. The limits are those of a Team Lead or unit head: the person and a service of the client's contract are of the same unit, nobody adds themselves, the Founder or the Business Head, and the brand itself and its money stay closed. docs/04 §3 note 4.

### Q-36 Departments for two Agency services

**Question:** Which department delivers **growth and retention** (email, WhatsApp, CRM journeys) and **strategy and analytics**? Is it Performance Ads, or a separate team?

**Default:** Performance Ads for both.

**Answer:**

### Q-37 Employee list

**Question:** HR should fill `templates/import/people.csv` (work email, name, role, unit, department, manager, joining date). Who will do it, and by when?

**Answer:**

### Q-38 Client, contract and lead lists

**Question:** Who will fill `brands.csv`, `contracts.csv`, `contract_services.csv`, `brand_contacts.csv` and `opportunities.csv` from the current sheets? `kiganto_leads_template.csv` in Downloads can be mapped into `opportunities.csv`.

**Answer:**

### Q-39 Finance role

**Question:** Who handles invoices and payments, and should get the Finance role?

**Default:** the Business Head acts as Finance until named.

**Answer:** The Business Head does the Finance work until somebody is named (user, 2026-12-27). HR and Finance cannot be anybody's manager: confirmed too.

### Q-40 Staff notification defaults

**Question:** Are these defaults OK?

- quiet hours 21:00 to 08:00;
- email only if a notification is still unread after 30 minutes;
- digest at 09:00;
- critical items (escalations, overdue, decisions waiting) cannot be muted.

**Default:** yes.

**Answer:**

### Q-41 New joiners: Google account and setup lists

**Question:**

1. Who creates the Google Workspace account for a new joiner, and how many days before joining? The panel only lets in an email that already exists in Google. It does not create Google accounts.
2. Are the default get-started steps and joiner checklists per role right? They are in `supabase/seed/reference.sql` (`role_profiles`) and can be changed later in Admin, Role profiles.
3. Which tools should the New joiner panel offer, and who gives access to each? The draft list: Google Workspace, laptop, Kiganto CRM, Drive folders, Meta Business Manager, Google Ads, Canva, Adobe, Figma, GitHub.
4. What is the employee code format (for example KG-0001)?
5. Should the panel check that the Google account exists before Create? This needs read-only Google Admin directory access.

**Default:** IT creates the Google account 2 working days before joining; the lists as seeded; employee code `KG-####`; no Google directory check (HR confirms by hand).

**Answer:** Point 4 is answered: the employee code is `KG-0001`, `KG-0002` and so on (user, 2026-12-27). Points 1, 2, 3 and 5 are still open; the default is used for them.

### Q-42 People's Google Sheets

**Question:**

1. Which shared drive and folder should the sheets go in? Who will add the panel's service account to it as Content manager? That needs a Google Workspace admin (Q-02).
2. Should a filled sheet row for a working day count as that day's daily update, so people do not fill both?
3. Which roles get a sheet by default? The draft: everyone who fills a daily update; none for the Founder, Business Head and Portal Admin.
4. Are the column lists per department right? They are in `spec/spec.py` (`SHEET_DEPT`) and can be changed later in Admin.
5. Who should make the sheet by default: HR on Create, or the joiner at first sign-in?

**Default:** a shared drive "People sheets"; yes, a good row counts as the daily update; roles as drafted; columns as seeded; HR makes it on Create.

**Answer:**

### Q-43 Who reviews the department heads

**Question:** docs/04 lets the Team Lead and HR write performance reviews, and the line manager is the reviewer. The Digital Marketing Head, Operations Head, Head of Sales, HR, Finance and the Portal Admin report straight to the Business Head, who only reads reviews. So nobody can be named reviewer for those six. Who should review them?

**Default:** the Business Head reviews the people who report directly to them; the Founder reviews the Business Head. Nothing changes until the reviews screen is built.

**Answer:**

### Q-44 The Founder's approval when the Business Head makes someone HR

**Question:** Should the Founder's approval be needed when the Business Head makes someone HR? HR reads the private details of everyone (`people_private`), which the Business Head does not.

**Answer:** Yes (user, 2026-12-27). HR's rights start when the Founder has approved in person; until then the person keeps the role they had. docs/04 §3 note 15.

### Q-45 A request to HR about the Business Head

**Question:** Requests to HR, complaints included, can be read by HR, the Business Head and the Founder. Who may read a complaint about the Business Head?

**Answer:** Only the Founder (user, 2026-12-27), and the person who wrote it. The form asks who reads it before anything is typed. Other requests stay as they are: HR, the Business Head and the Founder read them. docs/04 §3 note 15.

### Q-46 The prototype as the target

**Question:** The build papers call `prototype/index.html` a reference for wording and layout only. Is it the target?

**Answer:** Yes (user, 28 Dec 2026): the design and the KPIs of the panel are to be the same as the prototype. This replaces "wording and layout reference only" wherever it still stands. Later decisions in this file, docs/04 and the hard rules win over the prototype, and no number is invented.

### Q-47 What an employee sees of the KPIs

**Question:** In the prototype an employee also sees the KPIs of their department. Should they?

**Answer:** No (user, 28 Dec 2026): only KPIs that help them in their own work: their tasks, issues and blockers, the green, amber or red of the projects they work on, their daily updates and the quality of their work.

### Q-48 One total score per person

**Question:** The prototype gives each person one score (30 % work finished, 30 % on time, 20 % daily updates, 20 % quality). G-11 says that unlike metrics are never combined into one score. Should there be one?

**Answer:** Yes (user, 28 Dec 2026), for people only: an exception to G-11. Only the Founder, the Business Head and HR see it. The person does not see their own score, and nobody else does. Everything else in G-11 stays.

**Everybody gets their work as tasks (answered 28 December 2026).** Finance, HR, Talent, Sales, Sales Operations, the Account Managers and the heads get their regular work as tasks too, so that everybody is scored in the same way. There is no separate score from the KPIs of a role.

**Who checks this regular work (answered 28 December 2026).** The Head of Sales checks the tasks of the sales people (Sales and Sales Operations), HR checks those of Talent, and the Business Head the rest that has no Team Lead or unit head. The starter list (`templates/starter/task_templates.csv`) is accepted.

### Q-49 Google Sheets, live

**Question:** On 24 December 2026 the user decided "panel only", with no Google Sheets. Is loading CSV files enough, or should Google Sheets be connected live?

**Answer:** Connected live (user, 28 Dec 2026). The team fills in sheets at any time of the day; the panel takes each change in real time, open pages show it, and an issue written in a sheet raises its alert at once, not when somebody uploads a file. This replaces the decision of 24 December (docs/02 F28, Q-42). Entering data in the panel and loading CSV files stay possible.

**Client problems (answered 28 December 2026).** The Founder is told at once about **every** new client problem, a small one too, together with whoever answers it and the Business Head (alert rule `client_issue_raised`).

**Daily updates (answered 28 December 2026).** Not from a sheet: everybody writes the daily update in the panel themselves, because it counts for the score. There is no connected sheet for daily updates.

### Q-50 The Head of Sales gives tasks

**Question:** Until now the Head of Sales read and checked the tasks of Sales and Sales Operations (Q-48) and gave none. Should they give tasks, and to whom?

**Answer:** Yes, to anybody in the company (user, 31 Dec 2026), as the Business Head. Afterwards they change or cancel what they gave themselves, and the tasks of the people of Sales and Sales Operations. Having given somebody a task opens none of that person's other tasks. Who checks the work stays as it was: the Team Lead or head of that person, and nobody their own. Recurring work, HR and every other role stay as they are. docs/02 F8, docs/04 §3 note 26.

**Do these tasks count in the score of the person who gets them (answered 31 December 2026)?** Yes, like every other task (Q-48).

**Who answers a handoff to Sales or Sales Operations (answered 31 December 2026)?** The Head of Sales, as a Team Lead does for a department they lead; before, only the Business Head and the Founder could, and they still can. The Head of Sales never answers one they asked for themselves. docs/02 F9, docs/04 §3 note 26.

### Q-51 Chats between people

**Question:** The Inbox holds only remarks on a record. Should people also write to each other directly, and in groups, as in Slack?

**Answer:** Yes, everybody (user, 31 Dec 2026): a new chat with a colleague, and group chats that have a name. docs/03 §4 "Chats between people", docs/04 §3 note 27.

**Who reads them (answered 31 December 2026).** Only the people who are in the chat. Not even the Founder.

**Somebody added to a group later (answered 31 December 2026).** They read its old messages too.

---

## 🟢 Later

### Q-25 Automatic campaign actions

**Question:** Should the panel ever pause a campaign or change a budget by itself, for example on a daily cap breach? It would sit behind a confirmation step and need write permission on the ad accounts.

**Default:** no. Alerts only, with a direct link to Ads Manager.

**Answer:**

### Q-28 People costs and brand profitability

**Question:** Do you want profitability per brand (fees minus the cost of time spent)? It needs a monthly cost per person, visible only to the Founder, Business Head and Finance, and hours logged in daily updates.

**Default:** not at launch; revisit after P4.

**Answer:**

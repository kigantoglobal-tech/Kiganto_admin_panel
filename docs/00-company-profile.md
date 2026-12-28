# Company profile (what the panel must reflect)

Source: the company profile the Founder pasted on 22 Dec 2026. Anything marked **to confirm** is in `QUESTIONS.md`.

## The company

| Item | Value |
|---|---|
| Legal entity | Kiganto Global Pvt. Ltd. |
| Trading name | Kiganto Agency (one company, not two) |
| Tagline | All growth essentials, under one roof. |
| Office | Plot No. 27-28, Udyog Vihar Phase IV, Sector 18, Gurugram 122001 |
| Website | kiganto.com |
| Public contact | hello@kiganto.com, +91 91676 06763 |
| Social | Instagram @kiganto.agency and @kiganto.ai_studio; Facebook, X, LinkedIn, YouTube |

## The branches

User decision, 28 Dec 2026. The panel works with these four branches, with these names and in this order, everywhere a branch or a department is shown or offered:

1. **Kiganto Agency**, with its four parts: Social media, Performance ads, SEO, Influencers
2. **Kiganto Studio**
3. **Kiganto AI**
4. **Kiganto Tech**

## How this maps into the panel

| Profile fact | Where it lands |
|---|---|
| The four branches | `business_units`: `agency`, `studio`, `ai_studio`, `tech`, plus `shared` (Sales, Account Management, HR, Talent, Finance) and `management` |
| Services per team | `services` seed (below); every service has an owning department |
| Kiganto's own brands: its own branches, with their Instagram handles | `brands.kind = 'internal'` (Q-14): they get tasks, content calendars, ads and KPIs, but are **left out of revenue, invoices, renewals and client counts** |
| Pricing models: monthly retainer, one-time project, performance-based | `contracts.pricing_model` = `retainer`, `project`, `performance`, `hybrid` with `performance_terms` |
| A QC checklist and an editing SOP on every creative | `qc_templates` and a QC step that must pass before a content item can be scheduled (`qc_skipped` alert) |
| Five-step process: research and strategy through execution and reporting | Project templates per service (`task_templates`); step names **to confirm** |
| Kiganto CRM and Finance Invoice (live) | Integrate, don't duplicate: see `docs/08-integrations.md` and the decision in `QUESTIONS.md` |
| ERP and HRMS (under development) | The panel keeps only light people processes (leave, HR requests, joiner checklist) behind a module switch so HRMS can take them over |
| AI Suite (per client) | Delivered as Kiganto AI projects (`project_kind` = `chatbot`, `ai_agent`, `automation`, `ai_creative`) |
| "Results dashboards" and "CRM connected to marketing" promises | Client reports and, in phase 6, a read-only client portal |
| Ongoing support after launch | Tech and AI projects keep `defects`, `releases`, `incidents` after go-live |

## Services seed

Codes are what the database and CSV templates use. `department` is the delivering department.

| Unit | Code | Service | Department | Deliverable unit |
|---|---|---|---|---|
| Kiganto Agency | `performance_marketing` | Performance marketing (Meta, Google) | performance_ads | campaigns |
| Kiganto Agency | `seo_ai_search` | SEO and AI search | seo | keywords, pages |
| Kiganto Agency | `social_media` | Social media management | social_media | posts, reels |
| Kiganto Agency | `influencer_pr` | Influencer marketing and PR | influencer | creators |
| Kiganto Agency | `growth_retention` | Growth and retention (email, WhatsApp, CRM journeys) | performance_ads (to confirm) | journeys |
| Kiganto Agency | `strategy_analytics` | Strategy and analytics | performance_ads (to confirm) | reports |
| Kiganto Studio | `content_creation` | Content creation | studio | pieces |
| Kiganto Studio | `video_production` | Video production | studio | videos |
| Kiganto Studio | `creative_design` | Creative design | studio | creatives |
| Kiganto Studio | `photography` | Photography | studio | photos |
| Kiganto Studio | `editing_animation` | Editing and animation | studio | edits |
| Kiganto Studio | `creator_production` | Creator (UGC) production | studio | videos |
| Kiganto Tech | `web_development` | Web development | tech | milestones |
| Kiganto Tech | `app_development` | App development | tech | milestones |
| Kiganto Tech | `saas_software` | SaaS and software | tech | milestones |
| Kiganto Tech | `ecommerce` | E-commerce | tech | milestones |
| Kiganto Tech | `integrations_infra` | Integrations and infrastructure | tech | milestones |
| Kiganto AI | `ai_creative` | AI creative production | ai | creatives |
| Kiganto AI | `ai_websites` | AI websites | ai | milestones |
| Kiganto AI | `chatbots` | Chatbots | ai | milestones |
| Kiganto AI | `ai_agents` | AI agents | ai | milestones |
| Kiganto AI | `workflow_automation` | Workflow automation | ai | milestones |
| Kiganto AI | `ai_consulting` | AI consulting | ai | hours |

The profile calls the third branch "Kiganto AI Studio". Its name in the panel is **Kiganto AI** (user decision, 28 Dec 2026); the codes `ai_studio` and `ai` stay, so imports and links go on working. The department names are short too: **SEO** and **Influencers**; the services keep their own names.

## Departments seed

| Unit | Department code | Head |
|---|---|---|
| Kiganto Agency | `social_media`, `performance_ads`, `seo`, `influencer` | Team Lead of each; Digital Marketing Head above them |
| Kiganto Studio | `studio` | Studio Team Lead |
| Kiganto AI | `ai` | AI Team Lead |
| Kiganto Tech | `tech` | Tech Team Lead |
| Shared | `sales`, `sales_ops`, `account_management`, `hr`, `talent`, `finance` | Head of Sales (sales, sales_ops, account_management), HR, Talent lead, Finance lead |
| Management | `management` | Founder, Business Head, Operations Head |

## Why-choose-us promises the panel has to keep

The profile promises 13 things to clients. These five depend directly on this panel:

1. **One team instead of five.** Cross-department handoffs (`handoffs`), one brand page with every service on it.
2. **The CRM is connected to marketing.** Qualified leads from the client's CRM feed CPL (`ad_metrics_daily.qualified_leads`).
3. **Billing in the same place.** Invoices synced from Finance Invoice onto the brand page; reminders by rule.
4. **Results dashboards.** Daily 10:30 report and monthly report per brand (`client_reports`); a client portal in phase 6.
5. **Quality control.** A QC checklist before anything is published, plus first-pass approval KPIs.

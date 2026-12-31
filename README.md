# Kiganto OS: admin panel design and build package

Kiganto OS is the internal admin panel for Kiganto Global Pvt. Ltd. (Kiganto Agency, Kiganto Studio, Kiganto AI and Kiganto Tech). It covers:

- clients and the sales pipeline, through SOW and onboarding;
- delivery work and daily updates;
- Meta, Google, social and SEO data on each brand;
- Slack-style remarks that open in place;
- rule-based alerts with escalation;
- role KPIs computed from records;
- light people processes.

**Stack:** Supabase (Postgres with RLS, Auth, Realtime, Edge Functions, Cron, Storage, Vault), plus Next.js (staging on Netlify's free plan; the production host is chosen before go-live). The details are in `docs/07-architecture.md`.

This folder is the complete design, plus everything the build agents need to build the panel file by file. No application code has been written yet.

## Start here

| If you are | Read |
|---|---|
| The Founder | `QUESTIONS.md` (answer the 🔴 items first), then `docs/01-review-and-benchmark.md` |
| Setting up Phase 0 | `docs/10-phase-0-setup.md`: what is needed to start, and the steps for each |
| Building | `CLAUDE.md` → `BUILD_PLAN.md` → `FILE_STRUCTURE.md` → the docs your task names |
| Checking what data each role keeps | `docs/06-role-data-sheets-and-kpis.generated.md` and `templates/import/` |

## Contents

| Path | What |
|---|---|
| `QUESTIONS.md` | 41 decisions for the Founder: domains, sender email, accounts, CRM and invoice source, SLAs, sectors, KPI targets... |
| `CLAUDE.md` | 20 hard rules every agent follows; commands; definition of done |
| `BUILD_PLAN.md` | Phases P0 to P5 (16 weeks), 64 tasks, each with an owner, write paths and acceptance criteria; the orchestration loop |
| `FILE_STRUCTURE.md` | The full repository tree and guardrails per folder |
| `docs/00` | Company profile, and how it maps into the panel (units, services, internal brands) |
| `docs/01` | **Review of the current design:** 39 weaknesses with severity and fixes, plus a comparison with Slack, ClickUp, Linear, Monday, Productive and Teamwork |
| `docs/02` | System design v2: 27 flows (F27: HR fills a New joiner side panel, and everything else is set up automatically) and the scheduled jobs |
| `docs/03` | **Remarks, alerts and notifications:** one chat per record in the middle of the screen (everyone's messages, Go to the exact page and KPI), a Remarks list in the top bar, badges on every record and KPI tile, pinnable mini windows, deep links, inbox, alert lifecycle, channels, and 17 acceptance tests |
| `docs/03a` 🔒 | 42 alert rules and 27 notification kinds (generated) |
| `docs/04` | Roles, home pages, the access matrix and how RLS is written |
| `docs/05` 🔒 | Data model: 108 tables, about 1,480 columns, with who fills each column (generated) |
| `docs/06` 🔒 | **Sheets per account type:** which columns each role fills, and the 127 KPIs with the columns they read (generated) |
| `docs/07` | Architecture: diagram, environments, security, DPDP, backups, costs, accounts to create |
| `docs/08` | Integrations: Meta, Google Ads (MCC), GA4, Search Console, Calendar and Meet, WhatsApp, CRM and Finance Invoice |
| `docs/09` | UI and UX: layout, routes, components, forms, accessibility |
| `docs/10` | **Phase 0 setup:** what is needed to start, and the steps for each |
| `spec/spec.py` | **The single source of truth** for tables, KPIs and alerts. `python spec/spec.py` regenerates the 🔒 files, the SQL schema, the seed data, the drift tests and the CSV templates, and checks that every KPI input exists |
| `templates/import/` 🔒 | 41 CSV templates (headers) to move existing Google Sheets in, plus the load order |
| `supabase/seed/reference.sql` 🔒 | Units, departments, services, settings, KPI definitions, alert rules |
| `supabase/tests/schema/` 🔒 | 2,325 pgTAP checks that fail if migrations drift from the spec |
| `.claude/agents/` | architect, db-engineer, backend-engineer, frontend-engineer, integrations-engineer, qa-tester (independent), security-reviewer |
| `.claude/commands/` | `/build-next`, `/verify`, `/status`, `/spec` |
| `prototype/index.html` | The clickable v12 prototype: the target for design and KPIs |
| `docs/sources/` | Blueprint and script extracts, links to v1 |
| `LOG.md` | The build log |

## How the build runs

1. Answer Q-01, Q-04 and Q-06 in `QUESTIONS.md` (Q-02 before P1-T06). Then follow `docs/10-phase-0-setup.md`: install Node.js 26 LTS, pnpm, WSL 2, Docker Desktop and the Supabase CLI (this machine has none of them yet), and create the free GitHub, Supabase and Google sign-in accounts. Nothing needs paying for until week 4.
2. Open Claude Code in this folder and run `/status`, then `/build-next`. Each task goes builder → independent QA → security review (when relevant), for up to 3 rounds. Then it is ticked in `BUILD_PLAN.md` and logged in `LOG.md`.
3. At each phase gate you check the work on staging and sign it off in `LOG.md`.

To change the data model, a KPI or an alert, use `/spec <change>`. Never edit generated files.

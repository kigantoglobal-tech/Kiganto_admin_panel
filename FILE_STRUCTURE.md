# File structure and guardrails

This is the complete layout of the Kiganto OS repository: every folder, what goes in it, which agent owns it, and the rules for changing it. A builder agent writes **only** the paths listed in its task in `BUILD_PLAN.md`. Anything else is out of bounds, even when it looks like a quick fix.

Legend: 🔒 = generated or protected; never edit by hand. **Owner** = the agent allowed to write there (see `.claude/agents/`).

```
admin_panel/                          ← repository root (git init in P0-T02)
├── README.md                         what this is, how to start
├── CLAUDE.md                         rules every agent follows (loaded automatically)
├── QUESTIONS.md                      decisions the Founder must make; answers unblock tasks
├── FILE_STRUCTURE.md                 this file
├── BUILD_PLAN.md                     phases, tasks, acceptance criteria, file lists
├── LOG.md                            append-only build log (one entry per task round)
├── .gitignore                        .env* (except .env.example), node_modules, .next, supabase/.temp, snippets, key files, coverage
├── .gitattributes                    LF line endings in every clone (Windows too)
├── .claude/
│   ├── settings.json                 tool permissions for this repo (deny .env reads, deny prod pushes)
│   ├── agents/                       7 agent definitions (architect … security-reviewer)
│   └── commands/                     /build-next, /verify, /status, /spec
├── .github/workflows/
│   ├── ci.yml                        lint, typecheck, unit, spec check, supabase test db, e2e
│   ├── deploy-staging.yml            on push to staging: db push + Netlify deploy
│   ├── deploy-prod.yml               on push to main, with a manual approval environment
│   └── backup.yml                    every night: encrypted copy of the production database to a private bucket
├── docs/                             design (read-only for builders; architect edits)
│   ├── 00-company-profile.md
│   ├── 01-review-and-benchmark.md
│   ├── 02-system-design-flows.md
│   ├── 03-remarks-alerts-notifications.md
│   ├── 03a-alert-rules.generated.md        🔒 from spec
│   ├── 04-roles-permissions.md
│   ├── 05-data-model.generated.md          🔒 from spec
│   ├── 06-role-data-sheets-and-kpis.generated.md 🔒 from spec
│   ├── 07-architecture.md
│   ├── 08-integrations.md
│   ├── 09-ui-ux-spec.md
│   ├── 10-phase-0-setup.md           what to install and create before P0, step by step
│   ├── 12-production-setup.md        production: accounts, keys, first deploy, data, go-live checklist
│   ├── 13-real-database-panel-on-this-pc.md  before the web host: the real database, the panel on one PC
│   ├── runbook.md                    incidents, restores, data requests, replacing keys
│   ├── training/                     one short page per role, and one for everyone (P5-T04)
│   └── sources/                      blueprint, master script extracts (read-only)
├── spec/                             THE source of truth for data, KPIs, alerts
│   ├── spec.py                       edit here; run `python spec/spec.py`
│   ├── schema.json  kpis.json  alert_rules.json  notification_kinds.json   🔒
│   └── schema.sql                    🔒 reference DDL copied into the first migration
├── templates/import/                 🔒 CSV headers + README (load order)
├── templates/sheets/                 🔒 five workbooks to upload to Google Drive (Kiganto-*.xlsx), headings of each tab + README (F28); words in spec/sheet_words.py
├── templates/starter/                filled lists to start from: the regular work of every role (copy in web/public/starter)
├── prototype/index.html              clickable prototype: the target for design and KPIs (never shipped)
├── orchestration/reports/            <task-id>-build.md and <task-id>-qa.md per round
│
├── supabase/                         database, jobs, edge functions, tests
│   ├── config.jsonc                  created by `supabase init` (CLI 3 writes JSONC, not TOML); auth providers, hook
│   ├── .env.example                  Google sign-in variable names for local, no values (copy to .env)
│   ├── migrations/                   timestamped SQL, applied in order, NEVER edited once merged
│   │   ├── <ts>_00_core_schema.sql            ← spec/schema.sql at P1-T01
│   │   ├── <ts>_01_helpers.sql                working days, current_person_id, my_role, is_top
│   │   ├── <ts>_02_rls_helpers.sql            can_see_* functions
│   │   ├── <ts>_03_rls_<module>.sql           one per module: org, clients, catalogue, sales,
│   │   │                                      billing, work, agency, studio, tech, insight,
│   │   │                                      management, people, collab, platform
│   │   ├── <ts>_04_views.sql                  security_invoker views (fees hidden, update status)
│   │   ├── <ts>_05_audit.sql                  audit trigger on every table
│   │   ├── <ts>_06_triggers_<module>.sql      status rules, required reasons, derived fields
│   │   ├── <ts>_07_threads.sql                badges view + RPC, notify(), thread status rules
│   │   ├── <ts>_08_alerts_engine.sql          alerts.run(), ladder, auto-resolve
│   │   ├── <ts>_09_alert_rules_<module>.sql   alerts.rule_<code>() functions
│   │   ├── <ts>_10_kpi_engine.sql             kpi.compute_all(), kpi.<code>()
│   │   ├── <ts>_11_realtime.sql               publication + realtime.messages policies
│   │   ├── <ts>_12_storage.sql                private buckets + policies
│   │   ├── <ts>_13_auth_hook.sql              before_user_created hook function
│   │   └── <ts>_14_cron.sql                   pg_cron schedules (all jobs in 02 §Scheduled jobs)
│   ├── seed/
│   │   └── reference.sql             🔒 units, departments, services, settings, KPIs, alert rules
│   ├── seed.sql                      fictional people, brands, deals for local + staging ONLY
│   ├── functions/                    Deno edge functions
│   │   ├── _shared/                  client.ts, auth.ts (shared-secret check), vault.ts,
│   │   │                             connector.ts, runner.ts, log.ts, working-hours.ts,
│   │   │                             fixtures/<provider>/*.json (recorded, scrubbed)
│   │   ├── dispatch/                 push, email, WhatsApp sends for notifications
│   │   ├── digest/                   09:00 digest
│   │   ├── import/                   CSV validate + apply
│   │   ├── daily-client-report/      10:30 reports
│   │   ├── sync-meta/  sync-google-ads/  sync-social/  sync-seo/
│   │   ├── sync-calendar/  sync-finance/
│   │   ├── whatsapp-webhook/  email-webhook/
│   │   └── revoke-sessions/          sign out exited people
│   └── tests/                        pgTAP (`supabase test db`)
│       ├── schema/00_spec_columns.test.sql   🔒 from spec: every table/column/RLS flag
│       ├── rls/<role>.test.sql               14 role files (04 §7)
│       ├── triggers/<module>.test.sql
│       ├── threads/*.test.sql                N4-N10 database parts
│       ├── chats/*.test.sql                  chats between people: who reads and writes one, nobody else
│       ├── alerts/<rule>.test.sql            one per rule: raise, dedupe, escalate, clear
│       └── kpis/<code>.test.sql              one per active KPI: known seed → known value
│
└── web/                              Next.js app
    ├── package.json  pnpm-lock.yaml  pnpm-workspace.yaml  next.config.ts  tsconfig.json  eslint.config.mjs
    │                                 (no PostCSS config: Tailwind 4 runs through the Turbopack loader in next.config.ts)
    ├── components.json               shadcn config
    ├── netlify.toml                  build settings for staging (P1-T27); no variables or headers here
    ├── vercel.json                   used only if Vercel hosts production (P5-T06): region, no Git deploys
    ├── .env.example                  names only, no values
    ├── vitest.config.mts  vitest.setup.ts  playwright.config.ts  .prettierrc.json  AGENTS.md (Next.js notes for agents)
    ├── public/
    │   ├── manifest.webmanifest  sw.js  icons/
    ├── e2e/                          Playwright specs (one per flow + N1-N14)
    └── src/
        ├── proxy.ts                  Next.js 16 proxy (formerly middleware): refresh the Supabase session; signed-out visitors go to /login
        ├── app/
        │   ├── layout.tsx  globals.css
        │   ├── (auth)/login/page.tsx
        │   ├── auth/callback/route.ts
        │   ├── no-access/page.tsx
        │   └── (app)/                authenticated shell
        │       ├── layout.tsx        Sidebar, TopBar, BadgeProvider, PopoverProvider, MiniWindowDock, Realtime
        │       ├── page.tsx          role home: title, figures → components/home/{WorkHome,AdminHome}.tsx
        │       ├── home/[tile]/      the records behind a number of the home (P4-T10)
        │       ├── departments/      the departments of a scope, and their teams
        │       ├── inbox/  brands/[slug]/  sales/[code]/  tasks/[key]/  projects/[code]/
        │       ├── updates/weekly/  calendar/  agency/{content,ads,seo,influencers}/
        │       ├── studio/  ai/  tech/  billing/  reports/  kpis/[code]/  people/[id]/
        │       ├── hiring/  decisions/  handover/  settings/
        │       │   (people/_components/ holds JoinerSetupPanel, JoinersTable, SetupRequestCard; people/[id]/_components/ the performance reviews)
        │       └── admin/{settings,alert-rules,role-profiles,integrations,imports,sync-runs,audit,people-roles,roles}/
        │           each route: page.tsx (server), _components/*.tsx, actions.ts, queries.ts
        ├── components/
        │   ├── ui/                   🔒-ish: shadcn generated; change via `pnpm dlx shadcn add`
        │   ├── layout/               Sidebar, TopBar, MobileNav, CommandPalette, NavMark, PageBar, Crumbs, SplitPage
        │   ├── threads/              ThreadBadge, RemarkWindow, RemarksList, KpiRemarkButton, Composer,
        │   │                         MentionPopover, BadgeProvider, PopoverProvider,
        │   │                         MiniWindowDock, useThread
        │   ├── alerts/               AlertStrip, AlertLine, PageAlerts, AlertPopover, AlertBadge
        │   ├── chats/                chats between people (Q-51): ChatView, ChatDetails, PeopleDialog, data.ts, model.ts
        │   ├── notifications/        NotificationBell, InboxLayout, ConversationList,
        │   │                         ConversationDetails, Toasts, PushPrompt
        │   ├── data/                 DataTable, StatusChip, KpiTile, FreshnessTag,
        │   │                         EmptyState, NoAccess, ErrorState, Money, When
        │   ├── forms/                PersonPicker, BrandPicker, ReasonPrompt, MoneyInput
        │   └── home/                 WorkHome puts the blocks in order (UnitCards, RevenueChart, CrossSell, Blocks, DecisionCards, DepartmentTable, MoreForYou), BrandCard; data.ts reads; tiles.ts: the words of every number, the figures and sections of each role
        ├── lib/
        │   ├── supabase/             server.ts, browser.ts (publishable key only, NO service role); proxy.ts (session refresh),
        │   │                         routes.ts (public paths, safe ?next=), callback.ts, signout.ts, redirect.ts, env.ts,
        │   │                         cookies.ts (Secure over https), same-origin.ts (sign-out origin check)
        │   ├── hosting.ts            which web host runs the code; fails closed (test sign-in, cookies, client IP)
        │   ├── auth/me.ts            getMe(): person, role, unit, grants
        │   ├── deeplink.ts           build/parse ?thread= ?alert= ?tab=
        │   ├── format.ts             paise↔rupees, Indian grouping, IST dates
        │   ├── enums.ts              labels + colours for every enum (from types)
        │   ├── nav.ts                sidebar items per role (UI only)
        │   └── validation/<module>.ts zod schemas shared by forms and actions
        └── types/database.ts         🔒 `supabase gen types typescript --local`
```

## Guardrails by folder

| Path | Rules |
|---|---|
| `spec/` | The only place where tables, columns, enums, KPIs, alert rules and notification kinds are defined. Any schema change: (1) edit `spec/spec.py`, (2) run `python spec/spec.py`, (3) add a **new** migration that makes the same change, (4) `supabase test db` must pass `00_spec_columns`. A migration without the spec edit fails CI, and so does a spec edit without the migration. |
| `docs/*.generated.md`, `web/src/app/(app)/kpis/_lib/kpi-inputs.generated.json`, `spec/*.json`, `spec/schema.sql`, `templates/import/`, `templates/sheets/`, `spec/*.sql`, `supabase/seed/reference.sql`, `supabase/tests/schema/` | Generated. Never edit by hand. CI regenerates them and fails on any diff (`git diff --exit-code`). |
| `docs/` (hand-written) | Builders read, never write. Only the architect agent edits them, and only when a task says so or an answer in QUESTIONS.md changes the design. Each such change gets a LOG.md entry. |
| `supabase/migrations/` | Append-only. Never edit or delete a migration that has been merged. File names come from `supabase migration new <name>`. Each file is one concern, re-runnable on a fresh database (`supabase db reset`). There is **no `drop table`, `truncate` or `delete from`** on business tables. Destructive changes need an architect decision recorded in LOG.md. |
| `supabase/migrations/*_rls_*` | Every new table gets `enable row level security` and explicit select, insert and update policies in the same task. There are no delete policies. Policies call the `can_see_*` helpers and never use `auth.jwt() -> 'user_metadata'`. |
| `supabase/seed.sql` | Fictional data only: names like "Asha Test" and brands like "Demo Foods". Never real client names, numbers, emails or phone numbers. Never loaded in production: production loads only `supabase/seed/reference.sql` with `psql -f`, never `db push --include-seed` or `db reset`, and `seed.sql` refuses to run on a database marked `production` (`kiganto_environment.mark`) (P1-T23, P5-T06). |
| `supabase/functions/` | Secrets come from `Deno.env` or Vault and are never hard-coded. Every function checks the shared secret header or the user JWT first. Every external call has a timeout (15 s), retry with backoff and a `sync_runs` record. Tests use fixtures; `LIVE_CALLS=1` is only set in staging and production. |
| `supabase/functions/_shared/fixtures/` | Recorded responses with ids, names and money values replaced by fakes. Reviewed by the security-reviewer before merge. |
| `supabase/tests/` | Written by the qa-tester. A builder may add tests but never weaken or delete one. A failing test is fixed in the code, not in the test, unless the architect records that the test was wrong. |
| `web/src/lib/supabase/` | Only `createServerClient` and `createBrowserClient` with the anon or publishable key. **Never import a `service_role` key into `web/`**; CI greps for it and fails. |
| `web/src/app/**/actions.ts` | Every Server Action: zod validation first, then the call as the user, then `revalidatePath`. No raw SQL. No permission logic that the database does not also enforce. |
| `web/src/components/ui/` | Generated by shadcn. Customise through tokens in `globals.css`; its class strings (sizes, colours) may follow docs/09 §1. A component's behaviour changes only through a wrapper in `components/data` or `components/forms`. |
| `web/src/types/database.ts` | Generated after every migration task. Never edited. |
| `web/e2e/` | One spec per flow (F1-F26) as each is built, plus N1-N14. They use seeded test users through a staging-only test login, never real Google accounts. |
| `prototype/` | The target for design and KPIs, below `QUESTIONS.md`, `docs/04` and the rules (docs/09). Never imported or deployed, never edited to match the panel. |
| `.env*` | Never committed, never read by agents. `.env.example` lists the variable names only. |
| `orchestration/reports/` | One build report and one QA report per task round. Reports state what was run and the actual output, including failures. |

## Naming

| Thing | Convention | Example |
|---|---|---|
| Tables, columns | snake_case, plural tables | `thread_messages.created_at` |
| Enums | snake_case values | `task_status = 'changes_requested'` |
| SQL functions | `schema.verb_noun` | `alerts.run`, `kpi.compute_all`, `public.can_see_brand` |
| Alert rules | `alerts.rule_<code>` | `alerts.rule_task_overdue` |
| KPI functions | `kpi.<code_lower>` | `kpi.am_09` |
| Migrations | `<timestamp>_<nn>_<topic>.sql` | `20270105093000_07_threads.sql` |
| Edge functions | kebab-case folder | `sync-google-ads/index.ts` |
| React components | PascalCase file = component | `RemarkWindow.tsx` |
| Routes | kebab-case | `/admin/alert-rules` |
| Tests | mirror the subject | `supabase/tests/alerts/task_overdue.test.sql`, `web/e2e/f03-sales-pipeline.spec.ts` |
| Task ids | `P<phase>-T<nn>` | `P1-T07` |

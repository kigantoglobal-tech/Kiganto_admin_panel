# Build plan

16 weeks from the day the phase 0 gate opens, in 6 phases (P0 to P5) plus an optional P6. Each phase ends with a **gate**: QA and security review pass, and the Founder signs off in LOG.md.

## How a task runs (orchestration)

```mermaid
flowchart LR
  A[/build-next/] --> B{Next task: deps done,<br/>questions answered?}
  B -- no --> Q[Report what blocks it,<br/>pick next unblocked task]
  B -- yes --> C[Builder agent<br/>writes only the task's paths]
  C --> D[Build report<br/>orchestration/reports/ID-build.md]
  D --> E[qa-tester agent<br/>independent, never edits code]
  E -- fail --> F{Round < 3?}
  F -- yes --> C
  F -- no --> G[Stop: escalate to the human<br/>with both reports]
  E -- pass --> H[security-reviewer<br/>if task touches RLS, auth, functions, secrets]
  H -- pass --> I[Tick task, LOG.md entry]
  H -- fail --> C
```

Rules:

1. **One task at a time per builder.** Tasks marked ∥ may run in parallel with the one above them if their write paths do not overlap.
2. **A builder writes only the paths in "Writes".** If it needs another path, it stops and says so in its report. The architect then updates this plan.
3. **The QA agent is independent.** It reads the task and the acceptance criteria, runs the checks itself, and never edits application code. It may add tests under `supabase/tests/` and `web/e2e/`.
4. **Three rounds at most.** After the third failed QA round, the task stops and goes to a human with both reports.
5. **Honest reports.** Each report lists the exact commands run and their real output, with failures included. "Should work" is not a result.
6. **Blocked by a question:** if a task needs an answer from `QUESTIONS.md` that is not there yet, it is skipped with the reason logged. If a safe default exists, it is used, marked `TODO(Q-xx)` in code, and listed in the report.
7. **Every task ends green** on `pnpm -C web lint && pnpm -C web typecheck && pnpm -C web test && supabase test db && python spec/spec.py && git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema`. Until P1-T01 adds the first migration, `supabase test db` cannot pass (the generated schema test expects every spec table), so P0 tasks and CI skip it while `supabase/migrations/` is empty.

Checkbox key: `[ ]` todo, `[~]` in progress, `[x]` done, `[!]` blocked (reason in LOG.md).

---

## P0 Setup (week 0)

**Gate G-0:** Q-01, Q-04 and Q-06 answered; steps 1 to 7 in `docs/10-phase-0-setup.md` set up; LOG.md lists the repository and the Supabase project reference. Step 8 (Google sign-in clients) and Q-02 are needed before P1-T06, not at G-0. Nothing is paid for in P0: Vercel, email, Sentry and production come later (docs/07 §12).

| | ID | Task | Owner | Needs | Writes | Done when |
|---|---|---|---|---|---|---|
| [x] | P0-T01 | Install Node.js 26 LTS, pnpm, WSL 2, Docker Desktop and the Supabase CLI on the build machine (docs/10 steps 1 to 5) | **human** (architect verifies) | — | — | `node -v`, `pnpm -v`, `docker info`, `supabase -v` all succeed. Logged in LOG.md |
| [~] | P0-T02 | `git init`, `.gitignore` (`.env*` except `.env.example`), first commit of the design package, push to the private GitHub repository from P0-T06. Protect `main` and `staging` once the organisation is on GitHub Team; GitHub Free cannot protect branches in a private repository (docs/07 §12) | architect | Q-04, P0-T06 | `.gitignore`, `.github/` | Remote exists and the first commit is pushed; on Free, the missing branch protection is noted in LOG.md |
| [~] | P0-T03 | `supabase init`; configure `config.jsonc` (Google provider reading `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)` and `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)`, auth hook placeholder, pg_cron and pg_net available in the local stack; they are created by the first migration that uses them, P1-T12); `supabase/.env.example` with those two names and no values; `supabase start` works | db-engineer | P0-T01 | `supabase/config.jsonc`, `supabase/README.md`, `supabase/.gitignore`, `supabase/.env.example` | `supabase status` shows all services |
| [~] | P0-T04 | Scaffold `web/`: Next.js App Router with TypeScript, Tailwind, shadcn/ui init, ESLint, Prettier, Vitest, Playwright, `@supabase/ssr`, zod, react-hook-form, TanStack Table, lucide | frontend-engineer | P0-T01 | `web/**` (scaffold only) | `pnpm -C web build`, `lint`, `typecheck`, `test` pass on an empty home page |
| [~] | P0-T05 | CI: `ci.yml` running lint, typecheck, unit tests, the spec regeneration check, `supabase test db` (Supabase CLI in Actions) and Playwright against local | architect | P0-T03, T04 | `.github/workflows/ci.yml` | CI green on a pull request |
| [x] | P0-T06 | Create the free accounts in docs/10 steps 6 and 7: GitHub private repository; Supabase organisation with the Free project `kiganto-os-staging` (Mumbai). Do it before P0-T02. The Google sign-in clients (step 8) move to before P1-T06; Vercel, email, Sentry and production wait (docs/07 §12) | **human**, steps in docs/10 | Q-04 | — | LOG.md lists the repository and the project reference |

---

## P1 Foundation: data, access, remarks, alerts, work (weeks 1 to 4)

| | ID | Task | Owner | Needs | Writes | Done when |
|---|---|---|---|---|---|---|
| [ ] | P1-T01 | Core schema migration from `spec/schema.sql`; wire `supabase/seed/reference.sql` and a fictional `supabase/seed.sql` (14 people, one per role, 6 brands incl. 1 internal, 8 opportunities across stages, 40 tasks) | db-engineer | P0-T03 | `supabase/migrations/*_00_core_schema.sql`, `supabase/seed.sql`, `supabase/config.jsonc` (seed paths) | `supabase db reset` clean; `00_spec_columns` passes (2,325 assertions) |
| [ ] | P1-T02 | Helpers: `current_person_id`, `my_role`, `is_top`, `in_line_of`, working-day and working-hour functions using `holidays`, `settings.working_hours` and `people.working_days` | db-engineer | T01 | `*_01_helpers.sql`, `supabase/tests/helpers/*.test.sql` | pgTAP: Sunday or holiday skipped; 17:00 + 4 working h = next day 12:30; exited → null |
| [ ] | P1-T03 | RLS helpers `can_see_*` and policies for org, clients, catalogue, sales and billing, plus views with hidden fees | db-engineer | T02 | `*_02_rls_helpers.sql`, `*_03_rls_{org,clients,catalogue,sales,billing}.sql`, `*_04_views.sql` | 04 §3 rows for these modules hold in pgTAP for the 14 seeded users |
| [ ] | P1-T04 ∥ | Policies for work, agency, studio, tech, insight, management, people, collab and platform | db-engineer | T03 | `*_03_rls_{work,agency,studio,tech,insight,management,people,collab,platform}.sql` | Same as T03; no table without select, insert and update policies (query `pg_policies`) |
| [ ] | P1-T05 | Audit trigger on every table, masking `pii` columns; `audit_log` insert-only | db-engineer | T01 | `*_05_audit.sql`, `supabase/tests/triggers/audit.test.sql` | An update writes before and after; `pii` masked; update or delete on `audit_log` fails for everyone |
| [ ] | P1-T06a ∥ | Auth plumbing in the web app, no database: `@supabase/ssr` server and browser clients with the publishable key; the session-refresh layer (Next.js 16 `proxy.ts`, formerly `middleware.ts`) that redirects signed-out visitors to `/login`; `/login` with a Sign in with Google button; `/auth/callback` exchanging the code for a session; sign-out | frontend-engineer | P0-T04 | `web/src/lib/supabase/**`, `web/src/proxy.ts` or `web/proxy.ts` (per the Next.js 16 docs), `web/src/app/(auth)/login/**`, `web/src/app/auth/callback/route.ts`, `web/src/app/auth/signout/**`, `web/e2e/smoke.spec.ts`, `web/.env.example` | Signed-out `/` redirects to `/login`; `/login` and `/auth/callback` reachable signed out; callback with no or a bad code goes to `/login` with a plain error; no secret key in `web/` (CI guard); Vitest for the redirect rules; e2e smoke updated |
| [ ] | P1-T06 | Auth: Google provider; `before_user_created` hook checking the domain and the `people` allowlist; link `auth_user_id` on first sign-in; `revoke-sessions` function on exit; staging-only test sign-in for e2e | backend-engineer | T02, T06a, Q-01, Q-02, docs/10 step 8 (the two Google client IDs in LOG.md) | `*_13_auth_hook.sql`, `supabase/config.jsonc`, `supabase/functions/revoke-sessions/`, `web/src/app/(auth)/**` (test sign-in), `web/src/lib/auth/me.ts` | Wrong domain is refused; unknown person is refused; exited person loses access within 1 minute; e2e F1 |
| [ ] | P1-T07 | RLS test suite: 14 role files covering 04 §7 | qa-tester | T03, T04 | `supabase/tests/rls/*.test.sql` | All pass; each file states the expected counts from the seed |
| [ ] | P1-T08a ∥ | Pure helpers for the shell, no database: `format.ts` (paise ↔ rupees, Indian grouping ₹1,25,000, IST dates and times, relative time), `deeplink.ts` (build and parse `?thread=`, `?alert=`, `?tab=`), `nav.ts` (sidebar items per role, UI only, from docs/04 and docs/09) | frontend-engineer | P0-T04 | `web/src/lib/{format,deeplink,nav}.ts`, `web/src/lib/{format,deeplink,nav}.test.ts` | Vitest: paise round-trips without floats, Indian grouping, IST across UTC midnight, missing values never shown as 0, deep links round-trip and reject bad input, every role has a nav list |
| [ ] | P1-T08 | App shell: `(app)/layout` with Sidebar from `nav.ts` per role, TopBar, MobileNav, CommandPalette (search RPC), NoAccess, ErrorState; `enums.ts`; generated types | frontend-engineer | T06, T08a | `web/src/app/(app)/layout.tsx`, `web/src/app/no-access/**`, `web/src/components/{layout,data}/**`, `web/src/lib/enums.ts`, `web/src/types/database.ts`, `supabase/migrations/*_search_rpc.sql` | Each seeded role sees only its modules; ⌘K finds a brand, task and person within scope |
| [ ] | P1-T09 | Threads in the database: status rules, default owner and reply-by, participants, `thread_badges_for(keys)` RPC, `notify()` with grouping and visibility check, `threads.auto_resolve()`, realtime publication and `realtime.messages` policies | db-engineer | T04 | `*_07_threads.sql`, `*_11_realtime.sql`, `supabase/tests/threads/*.test.sql` | pgTAP for N4 to N7 and N13 (database parts); badge RPC returns counts for 50 keys in under 50 ms on the seed |
| [ ] | P1-T10 | Threads UI: `BadgeProvider`, `ThreadBadge`, `PopoverProvider`, `RemarkWindow` (centred chat, one conversation per record, own messages on the right, reply-to-thread, New remark with who-is-told note and notification preview, Go to with anchor outline), `RemarksList` (top bar, filters), `KpiRemarkButton` on every KPI tile, `MiniWindowDock` (pinned windows that stay open across pages), `Composer` with type chips, @mentions, Enter to send, optimistic send, typing via private broadcast; page threads rail; deep-link opener | frontend-engineer | T08, T09 | `web/src/components/threads/**`, `web/e2e/n-threads.spec.ts` | N1, N2, N3, N6, N13, N14, N15, N17, N18, N19, N20, N21, N22 pass in Playwright |
| [ ] | P1-T11 | Notifications UI: `NotificationBell`, `/inbox` as a messenger (`ConversationList` with search and filters, `RemarkWindow` as a pane, `ConversationDetails`, Updates tab with J/K/E/H/U and grouping), Toasts, `/settings` (preferences, quiet hours, push), service worker and `PushPrompt`, `/api/push/subscribe` | frontend-engineer | T10 | `web/src/components/notifications/**`, `web/src/app/(app)/{inbox,settings}/**`, `web/public/{sw.js,manifest.webmanifest}`, `web/src/app/api/push/**` | N4, N5, N16, N23 in e2e; inbox keyboard flow e2e; push subscription stored |
| [ ] | P1-T12 | `dispatch` and `digest` edge functions: push (VAPID), email (provider per Q-03, mock in tests), WhatsApp (mock until P3), quiet hours, delays, idempotency, retries; `create extension` pg_cron and pg_net, then the cron entries | backend-engineer | T09, Q-03 | `supabase/functions/{dispatch,digest}/**`, `supabase/functions/_shared/**`, `*_14_cron.sql` | N11, N12 with fixtures; a stamped notification is never sent twice (test runs dispatch twice) |
| [ ] | P1-T13 | Alert engine plus work rules (`task_overdue`, `task_blocked`, `task_review_waiting`, `daily_update_missing`, `weekly_summary_missing`, `blocker_unowned`, `handoff_not_accepted`, `remark_overdue`, `decision_overdue`, `access_request_pending`, `capacity_overload`); `AlertStrip`, `AlertPopover`, `AlertBadge`; `/admin/alert-rules` | db-engineer → frontend-engineer | T09 | `*_08_alerts_engine.sql`, `*_09_alert_rules_work.sql`, `supabase/tests/alerts/*.test.sql`, `web/src/components/alerts/**`, `web/src/app/(app)/admin/alert-rules/**` | N8, N9, N10; one test per rule (raise, dedupe, escalate, clear) |
| [ ] | P1-T14 | Tasks and projects: status triggers (required reasons, assignee column limits), `task_events`, `reviews`, recurring templates job, `/tasks`, `/tasks/[key]`, `/projects`, `/projects/[code]` | db-engineer + frontend-engineer | T13 | `*_06_triggers_work.sql`, `web/src/app/(app)/{tasks,projects}/**`, `web/e2e/f08-tasks.spec.ts` | F8 e2e: assign → acknowledge → submit → changes requested → approve; first_pass is set correctly; an assignee cannot move `due_at` |
| [ ] | P1-T15 ∥ | Daily updates and weekly summaries: `/updates`, `/updates/weekly`, the team view (submitted, late or missing), the HR status-only view | frontend-engineer | T14 | `web/src/app/(app)/updates/**`, `web/e2e/f10-updates.spec.ts` | F10 e2e; HR sees status but not content (RLS test plus UI) |
| [ ] | P1-T16 ∥ | Handoffs, blockers and decisions pages; promote a thread to a task or decision | frontend-engineer | T14 | `web/src/app/(app)/decisions/**`, `web/src/app/(app)/tasks/_components/{Handoff,Blocker}*` | F9, F22 e2e |
| [ ] | P1-T17 | Access requests, grants and delegations: NoAccess → request → TL approves → grant; delegation routing in `notify()` and alert ownership | db-engineer + frontend-engineer | T13 | `*_06_triggers_collab.sql`, `web/src/app/no-access/**`, `web/src/app/(app)/settings/delegation/**` | F17 e2e; a delegate receives a remark assigned to the person who is away |
| [ ] | P1-T18 | Imports: `import` function (validate every row, refs by email, slug or code, rupees → paise, apply in one transaction), `/admin/imports` | backend-engineer + frontend-engineer | T04 | `supabase/functions/import/**`, `web/src/app/(app)/admin/imports/**` | Import of `people.csv` with 1 bad row shows the row and column error and writes nothing; a fixed file applies |
| [ ] | P1-T19 | Role home pages v1 (work data only), plus the Founder and Business Head four-unit grid skeleton | frontend-engineer | T15, T16 | `web/src/components/home/**`, `web/src/app/(app)/page.tsx` | Each seeded role lands on its home; numbers match a SQL check in the QA report |

| [ ] | P1-T20 | Person setup automation (F27): `setup.apply_role()` trigger on insert and on role, unit or department change (access check, defaults, KPI scorecard, joiner checklist, get-started steps, welcome and manager notifications, handover list on change); the GetStarted checklist on the home page; `/admin/role-profiles`; alerts `joiner_not_signed_in`, `setup_incomplete` | db-engineer + frontend-engineer | T13, T18, T19 | `*_06_triggers_people.sql`, `*_09_alert_rules_people.sql`, `supabase/tests/triggers/person_setup.test.sql`, `web/src/components/home/GetStarted.tsx`, `web/src/app/(app)/admin/role-profiles/**`, `web/e2e/f27-new-person.spec.ts` | Adding one `people` row for each of the 14 roles creates the right steps, checklist, KPI scorecard and notifications (pgTAP); a new employee signs in and sees only their own work plus the get-started list (e2e); changing an employee to team_lead moves access at once and lists their old work on Handover |
| [ ] | P1-T21 | New joiner side panel (docs/09 §8): `JoinerSetupPanel` (8 steps, autosave draft, live checks incl. duplicate email and domain, role-based work setup, tools and policies, review preview, Create in one transaction), the progress view, the Joiners tab, `setup_requests` with approve and decline in the centred window, `setup.apply_request()`, alerts `setup_request_pending` and `joiner_setup_stale` | db-engineer + frontend-engineer | T20 | `*_06_triggers_joiners.sql`, `supabase/tests/triggers/joiner_setup.test.sql`, `web/src/app/(app)/people/_components/{JoinerSetupPanel,JoinersTable,SetupRequestCard}*`, `web/e2e/f27-joiner-panel.spec.ts` | HR creates a Team Lead joiner in the panel: the draft survives a reload; Create is blocked until the checks pass; after Create the person, private row, checklist (with tool items), get-started steps, intro meeting and a department-lead request to the Business Head all exist; the Business Head approves from the centred window and the lead changes; private fields are gone from the draft |
| [ ] | P1-T22 | Per-person Google Sheet (F28, docs/08): seed `sheet_templates` and columns; step ⑤ in the joiner panel (who makes it, new or linked, optional and custom columns, preview); edge functions `sheets-make` and `sync-sheets` (service account from Vault, protected header, validation, hidden row id, sharing, 15-minute read, checks, write to `work_sheet_rows` and daily updates); the sheet card on the person's home page and the sheet view in the progress panel with red cells; Add a column; alerts `work_sheet_not_made`, `work_sheet_sync_failed`, `work_sheet_rows_invalid`; notification `sheet_ready` | db-engineer + integrations-engineer + frontend-engineer | T21 | `*_07_sheets.sql`, `supabase/functions/{sheets-make,sync-sheets}/`, `supabase/functions/_shared/fixtures/sheets/`, `supabase/tests/sheets/*.test.sql`, `web/src/app/(app)/people/_components/{SheetStep,SheetProgress}*`, `web/src/app/(app)/home/_components/MySheetCard*`, `web/e2e/f28-people-sheets.spec.ts` | Against fixtures: HR creates an Ads employee with "HR, now"; a sheet record with 11 columns exists and the make call is recorded; a fixture read with one row "4,2k" in Spend leaves 1 good row and 1 red cell visible to the person and HR; the good row fills that day's daily update; HR adds a column and the next run writes it; the person cannot read another person's rows (RLS); nothing is ever deleted in the sheet |
| [ ] | P1-T23 | Staging deploy: Vercel project (root `web`, region bom1; Pro, see docs/07 §11) linked to the repository; `deploy-staging.yml` runs `supabase db push` to `kiganto-os-staging`, then deploys `web/`; the human pastes the CI secrets `SUPABASE_ACCESS_TOKEN` (Supabase, Account, Access Tokens), `STAGING_DB_PASSWORD`, `STAGING_PROJECT_REF` and the Vercel token in the repository's Actions secrets | architect + human | P0-T05, P1-T06 | `.github/workflows/deploy-staging.yml` | A merge to `staging` migrates the staging database and deploys; the Founder signs in on staging with Google (needed for G-1) |

**Gate G-1:** N1 to N23 green; RLS suite green; security review of auth, RLS, functions and secrets; the Founder clicks through on staging and signs off in LOG.md.

---

## P2 Clients, sales, billing, calendar (weeks 5 to 7)

| | ID | Task | Owner | Needs | Writes | Done when |
|---|---|---|---|---|---|---|
| [ ] | P2-T01 | Brands: `/brands`, `/brands/[slug]` (overview, work, links, history tabs), contacts, members with history, health with reason; `brand_health_red` | db-engineer + frontend-engineer | G-1 | `*_06_triggers_clients.sql`, `*_09_alert_rules_clients.sql`, `web/src/app/(app)/brands/**` | F7 e2e; history tab lists every event type; internal brand shows "Internal" with no billing tab |
| [ ] | P2-T02 | Sales database: stage history, exit gates (C1 or C2 form complete, growth plan, **SOW signed before onboarding**), billing rule check and approval, lost reason; sales alert rules | db-engineer | G-1, Q-15 | `*_06_triggers_sales.sql`, `*_09_alert_rules_sales.sql`, tests | pgTAP: cannot move to onboarding with an unsigned SOW; `below_billing_rule` computed; 7 sales rules tested |
| [ ] | P2-T03 | Sales UI: `/sales` board and table (days in stage), `/sales/[code]` with C1 and C2 forms, growth plan, proposals and follow-ups, pro forma, payment, SOW (`#sow`), onboarding | frontend-engineer | T02 | `web/src/app/(app)/sales/**`, `web/e2e/f03-sales.spec.ts` | F3 e2e from lead to active, including the blocked move without a SOW |
| [ ] | P2-T04 | SOW items and monthly deliverables: the month-open job, delivered counting from linked work, `deliverables_behind`, the brand "This month" strip | db-engineer + frontend-engineer | T03 | `*_06_triggers_catalogue.sql`, `*_09_alert_rules_catalogue.sql`, `web/src/app/(app)/brands/[slug]/_components/Deliverables*` | F6 e2e; counting from 3 kinds of linked work verified |
| [ ] | P2-T05 | Onboarding: brand created from the opportunity, 10 checklist items, not-applicable needs a reason, platform access request status | db-engineer + frontend-engineer | T03 | `web/src/app/(app)/sales/[code]/_components/Onboarding*`, triggers | F5 e2e |
| [ ] | P2-T06 | Billing: `/billing`, the brand billing tab, `sync-finance` (if Q-08 = A) or manual entry, alerts `invoice_not_sent`, `invoice_unpaid`, `renewal_due` | integrations-engineer + frontend-engineer | Q-07, Q-08 | `supabase/functions/sync-finance/**`, `*_09_alert_rules_billing.sql`, `web/src/app/(app)/billing/**` | F20 e2e with fixtures; internal brands excluded |
| [ ] | P2-T07 ∥ | Client issues with SLA by severity; `client_issue_sla` | db-engineer + frontend-engineer | Q-13 | triggers, rule, `web/src/app/(app)/brands/[slug]/_components/Issues*` | F14 e2e |
| [ ] | P2-T08 | Calendar: meetings with Meet links (Calendar API), sync, conflicts (`meeting_conflict` before save), `/calendar` | integrations-engineer + frontend-engineer | Q-20 | `supabase/functions/sync-calendar/**`, `web/src/app/(app)/calendar/**` | F16 e2e with fixtures; a conflict is shown before save |
| [ ] | P2-T09 | Lead intake: website form endpoint (signed), Meta lead ads webhook (optional), CRM lead sync (if Q-07), duplicate detection, routing queue for Sales Ops | integrations-engineer + frontend-engineer | Q-07 | `supabase/functions/lead-intake/**`, `web/src/app/(app)/sales/_components/Routing*` | F2 e2e; a duplicate is flagged |

**Gate G-2:** F2 to F7, F14, F16 and F20 e2e green; the Head of Sales and an Account Manager run a real deal on staging.

---

## P3 Agency data, QC and client reporting (weeks 8 to 11)

| | ID | Task | Owner | Needs | Writes | Done when |
|---|---|---|---|---|---|---|
| [ ] | P3-T01 | Integration framework: connector runner, Vault access, `/admin/integrations`, `/admin/sync-runs`, `integration_stale` | integrations-engineer | G-2 | `supabase/functions/_shared/{connector,runner,vault}.ts`, `web/src/app/(app)/admin/{integrations,sync-runs}/**` | A fixture connector run writes `sync_runs`; a stale source raises the alert |
| [ ] | P3-T02 | `sync-meta`: accounts, campaigns, ads, insights (hourly plus 7-day backfill), intraday spend, connection status mapping | integrations-engineer | T01, Q-24, Q-26 | `supabase/functions/sync-meta/**` | Fixture tests for mapping, pagination and rate limit backoff; error 190 sets `token_expired` |
| [ ] | P3-T03 ∥ | `sync-google-ads` with `login-customer-id`, SearchStream, micros → paise | integrations-engineer | T01, Q-23 | `supabase/functions/sync-google-ads/**` | Fixture tests; operation count per run logged |
| [ ] | P3-T04 | Ads UI: `/agency/ads`, the brand Ads tab, caps and targets, change log, tracking checks; ads alert rules | db-engineer + frontend-engineer | T02 | `*_09_alert_rules_ads.sql`, `web/src/app/(app)/agency/ads/**` | F12 e2e; the 85% and 100% cap alerts; ROAS is sum over sum (unit test) |
| [ ] | P3-T05 | Social: `sync-social`, `/agency/content` calendar, `qc_templates`, the QC gate trigger, `posts_behind_plan`, `qc_skipped` | all three | T01, Q-21 | `supabase/functions/sync-social/**`, triggers, rules, `web/src/app/(app)/agency/content/**` | F11 e2e: cannot schedule without QC |
| [ ] | P3-T06 ∥ | SEO: `sync-seo` (GSC, GA4), `/agency/seo`, keywords and issues | integrations-engineer + frontend-engineer | T01 | `supabase/functions/sync-seo/**`, `web/src/app/(app)/agency/seo/**` | F13 (SEO) e2e |
| [ ] | P3-T07 ∥ | Influencer: creators (28 sectors), outreach, campaigns, rights | frontend-engineer | Q-16 | `web/src/app/(app)/agency/influencers/**` | F13 (influencer) e2e |
| [ ] | P3-T08 ∥ | Studio: production board, 28 categories, brief readiness, handover, `studio_item_late` | db-engineer + frontend-engineer | Q-17 | `web/src/app/(app)/studio/**`, rule | F13 (Studio) e2e |
| [ ] | P3-T09 | Client reports: `daily-client-report` (email plus WhatsApp templates), the monthly draft with the AM summary, `/reports`, `client_report_not_sent` | integrations-engineer + frontend-engineer | Q-10, Q-27 | `supabase/functions/daily-client-report/**`, `supabase/functions/whatsapp-webhook/**`, `web/src/app/(app)/reports/**` | F15 e2e with fixtures; only opted-in contacts get WhatsApp |
| [ ] | P3-T10 ∥ | Competitors and budget plans; weekly snapshot job (links plus manual counts) | frontend-engineer | — | `web/src/app/(app)/brands/[slug]/_components/{Competitors,Budget}*`, `supabase/functions/competitors-snapshot/**` | F23 e2e |

**Gate G-3:** real data from at least 2 test client accounts (Meta and Google) on staging for 7 days, with no stale alerts and the daily report delivered.

---

## P4 KPIs, people, AI and Tech (weeks 12 to 14)

| | ID | Task | Owner | Needs | Writes | Done when |
|---|---|---|---|---|---|---|
| [ ] | P4-T01 | KPI engine: `kpi.compute_all()`, measurement writer with `source_record_ids` and `data_complete`, nightly cron; KPI functions for Founder, BH, DMH and Ops | db-engineer | G-3 | `*_10_kpi_engine.sql`, `*_10_kpi_management.sql`, `supabase/tests/kpis/*` | Each KPI has a test: known seed → known value; missing input → `data_complete = false` |
| [ ] | P4-T02 ∥ | KPI functions: Sales, Sales Ops, AM, HR, Talent | db-engineer | T01 | `*_10_kpi_commercial_people.sql`, tests | Same |
| [ ] | P4-T03 ∥ | KPI functions: TL common, Employee, and the 7 department scorecards (ratios sum over sum; unlike metrics never combined) | db-engineer | T01 | `*_10_kpi_delivery.sql`, tests | Same |
| [ ] | P4-T04 | KPI UI: `/kpis` scorecards, `/kpis/[code]` detail panel (formula, inputs with who fills each, records counted, trend), targets and weights admin, activation | frontend-engineer | T01, Q-18 | `web/src/app/(app)/kpis/**`, `web/src/components/data/KpiTile.tsx` | F19 e2e; an inactive KPI shows "tracking only" |
| [ ] | P4-T05 | Performance reviews with KPI snapshot | frontend-engineer | T04 | `web/src/app/(app)/people/[id]/_components/Review*` | Visibility per 04 §6 tested |
| [ ] | P4-T06 | People: directory, profile, `people_private` (HR), joiner checklist, leave, HR requests, policies; `joining_documents_due` | db-engineer + frontend-engineer | Q-09 | `web/src/app/(app)/people/**`, rule | F21 e2e; non-HR cannot read private fields (RLS plus UI) |
| [ ] | P4-T07 ∥ | Hiring: requisitions (pre-filled from `capacity_overload`), candidates, interviews | frontend-engineer | T06 | `web/src/app/(app)/hiring/**` | F21 (hiring) e2e |
| [ ] | P4-T08 ∥ | AI and Tech: `/tech`, defects with SLA, releases, incidents, evaluations, `docs_complete`, `proposal_approval_waiting` | db-engineer + frontend-engineer | — | `web/src/app/(app)/tech/**`, rule | F26 e2e |
| [ ] | P4-T09 | Handover page (bulk reassign); optional `people_costs` and brand profitability | frontend-engineer | Q-28 | `web/src/app/(app)/handover/**` | F24 e2e |
| [ ] | P4-T10 | Home v2: Founder and BH four-unit grid with KPIs, alerts and decisions; DMH and Ops homes complete | frontend-engineer | T04 | `web/src/components/home/**` | Each number traceable by click; matches the SQL check |

**Gate G-4:** KPI values for one real month reviewed with the Founder and Business Head, with any formula disputes fixed in `spec/spec.py`.

---

## P5 Hardening and launch (weeks 15 to 16)

| | ID | Task | Owner | Needs | Writes | Done when |
|---|---|---|---|---|---|---|
| [ ] | P5-T01 | Full security review: RLS, functions, headers (CSP, HSTS), secrets scan, dependency audit, the service-role grep | security-reviewer | G-4 | `orchestration/reports/P5-T01-security.md`, fixes via tasks | No high findings open |
| [ ] | P5-T02 ∥ | Performance and accessibility: Lighthouse budget, axe on every route, badge RPC timing | qa-tester | — | `web/e2e/a11y.spec.ts` | Targets in docs/07 §10 met |
| [ ] | P5-T03 | Runbook, backups workflow, restore drill on staging | architect | Q-29 | `docs/runbook.md`, `.github/workflows/backup.yml` | Drill recorded in LOG.md |
| [ ] | P5-T04 | UAT on staging with real users and an anonymised import; training notes per role | architect + human | — | `docs/training/<role>.md` | Every role signs off |
| [ ] | P5-T06 | Production environment (before the cutover): Supabase `kiganto-os-prod` on **Pro** in its own organisation (docs/07 §12), production Google sign-in client, panel web address and DNS (Q-05), Vercel production domain, `deploy-prod.yml` with a manual approval (Q-06), Sentry, and GitHub Team so `main` and `staging` are protected | human + architect | G-4, Q-05, Q-06 | `.github/workflows/deploy-prod.yml` | A deploy to production with an empty database passes; daily backups shown as on in the Supabase dashboard; direct pushes to `main` blocked |
| [ ] | P5-T05 | Production cutover: import real data from the CSV templates, connect integrations, run the go-live checklist, switch on cron | human + architect | all, P5-T06 | LOG.md | Go-live checklist complete |

---

## P6 Later (optional, decide after launch)

Client portal (read-only reports and approvals) · ad actions (pause or adjust budget, with confirmation) · profitability by brand · reply to remarks by email · native mobile wrapper · Slack or Google Chat bridge for notifications.

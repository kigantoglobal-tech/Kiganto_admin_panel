# Kiganto OS: rules for every agent working in this repository

Kiganto OS is the internal admin panel of Kiganto Global Pvt. Ltd. It covers clients, sales, delivery, agency data, remarks and alerts, KPIs and people. It is built on Supabase (Postgres, Auth, Realtime, Edge Functions, Cron) and Next.js on Vercel.

## Where the truth is (read in this order)

1. `QUESTIONS.md`: answered decisions override everything below.
2. `spec/spec.py`: tables, columns, enums, KPIs, alert rules and notification kinds. **Never invent a column**: if it is not in the spec, add it to the spec first (G-03).
3. `docs/02` (flows), `docs/03` (remarks, alerts, notifications), `docs/04` (roles and RLS), `docs/07` (architecture), `docs/08` (integrations), `docs/09` (UI).
4. `BUILD_PLAN.md`: your task, its write paths and its acceptance criteria.
5. `FILE_STRUCTURE.md`: where files go and the rules for each folder.
6. `prototype/index.html`: the **target for design and KPIs** (user decision, 28 Dec 2026): a page should look and read like it. It stands below everything above: `QUESTIONS.md`, `docs/04` (who sees what) and the rules below win. So: no invented numbers, nobody sees more, contrast, keyboard and 375 px stay, and its sample data and its "switch user" control are never copied. How its look is built: `docs/09` §1 and §5.

## Hard rules

| # | Rule |
|---|---|
| G-01 | Write only the paths listed in your task. If you need another path, stop and say so in your report. |
| G-02 | Every table has RLS enabled, with explicit select, insert and update policies. **No delete policy exists anywhere**: records are cancelled, ended or archived. |
| G-03 | Schema changes go through `spec/spec.py`, then `python spec/spec.py`, then a **new** migration. Never edit a merged migration. Never edit generated files (marked 🔒 in FILE_STRUCTURE.md). |
| G-04 | Access is enforced in Postgres. UI checks are convenience only. Never use `user_metadata` in a policy; the role comes from `people.role`. |
| G-05 | The `service_role` key never appears in `web/`. Server code acts as the signed-in user. Edge functions and CI are the only holders of service credentials. |
| G-06 | No secrets in code, tests, fixtures, logs, reports or chat. Integration tokens go in Supabase Vault and are referenced by name. Do not read `.env*` files. |
| G-07 | Never store passwords, OTPs, card, bank, PAN or Aadhaar numbers. Client ad and social accounts are reached through partner or manager access only. |
| G-08 | Money is `bigint` paise. Forms and CSVs use rupees. Never use floats for money. Show it with Indian grouping (₹1,25,000). |
| G-09 | Store times as `timestamptz` (UTC) and show them in Asia/Kolkata. Working-day and working-hour maths only through the SQL helpers (holidays and per-person working days). |
| G-10 | Missing data is shown as missing: "Update not submitted", "data incomplete", "not reviewed". Never as zero or "no work". |
| G-11 | Ratios are the sum over the sum (ROAS = Σrevenue ÷ Σspend). Never average daily ratios. Never combine unlike metrics into one score. **One exception** (user decision, 28 Dec 2026): one total score per person, seen only by the Founder, the Business Head and HR. The person does not see their own, and nobody else sees one; the database closes it (package L5). Never for a team, a department, a brand or a unit. |
| G-12 | Tests never call live APIs. Use recorded, scrubbed fixtures. Do not scrape sites against their terms. |
| G-13 | Seed and fixture data are fictional. Never put real client, employee or contact data in the repository. |
| G-14 | UI text is sentence case, plain words, no emoji. Use lucide icons. Accessible names on every control (WCAG 2.2 AA). |
| G-15 | A remark or alert opens in the **`RemarkWindow` in the middle of the screen** (540 px, light backdrop): one chat per record with every message from everyone, own messages on the right. The page behind never moves and typed input is never lost; the window navigates only when the person clicks **Go to**, which opens the exact page and outlines the item (for example the KPI tile). Every record that can have threads shows a `ThreadBadge`, KPI tiles included. Links from outside (email, push) use `?thread=` / `?alert=` and open the same window on the record. The Inbox (`/inbox`) is a messenger: the conversation list beside the same chat as a pane. |
| G-16 | Alerts are raised only by SQL rules in the alert engine: one open episode per `dedupe_key`, auto-resolving. Never compute alerts in the browser. |
| G-17 | No destructive SQL on business tables (`drop`, `truncate`, `delete from`) outside a migration approved by the architect and recorded in LOG.md. Never run anything against production from a task. |
| G-18 | Do not add a dependency without saying why in your report. Prefer what is already in the stack (docs/07 §1). |
| G-19 | Reports are honest. List the commands you ran and paste their real output, failures included. "Should work" is not evidence. Never mark a box you did not verify. |
| G-20 | If a needed answer is missing from QUESTIONS.md, use the safe default it names, mark the code `TODO(Q-xx)`, and list it in your report. If there is no safe default, stop. |

## Commands

```
python spec/spec.py                      # regenerate from the spec (must leave no git diff in CI)
supabase start | supabase db reset       # local database with migrations + seeds
supabase test db                         # pgTAP: schema drift, RLS, triggers, alerts, KPIs
supabase gen types typescript --local > web/src/types/database.ts
supabase functions serve                 # edge functions locally
pnpm -C web dev | build | lint | typecheck | test | e2e
```

**Shell.** This repository is developed on Windows. In PowerShell 5.1, chain commands with `;` (not `&&`). In Git Bash, use POSIX syntax. Prefer absolute paths.

## Definition of done (every task)

1. The acceptance criteria in BUILD_PLAN.md are met and shown with real command output.
2. Lint, typecheck, unit tests, `supabase test db` and the spec regeneration check pass (BUILD_PLAN rule 7).
3. New tables or columns: spec updated, migration added, RLS policies added, types regenerated.
4. New UI: thread badges where records appear, empty, error and no-access states, keyboard reachable, and an e2e test.
5. Build report written to `orchestration/reports/<task-id>-build.md` using the template in `.claude/commands/build-next.md`.
6. LOG.md entry appended (date, task, round, result, open TODO(Q-xx)).

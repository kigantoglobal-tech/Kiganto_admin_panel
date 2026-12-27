# Review of the current design, and how it compares with leading tools

What was reviewed:

- the system design doc (v1, rev 17: [Kiganto Admin Panel system design and flows](https://claude.ai/artifact/S5GdACjnUKQfDkR4pfQTBS));
- the clickable prototype (`prototype/index.html`, the live artifact v7);
- the Roles/KPIs blueprint (`docs/sources/roles-kpis-workflows-blueprint.txt`);
- the Master Conversation Script (`docs/sources/master-conversation-script.txt`).

They are compared with leading work-management, inbox and agency tools. Each weakness has a correction, and the correction is already written into the docs that follow.

## 1. Weaknesses found

Severity: **H** would cause wrong numbers, missed work or a security problem. **M** slows people down or hides problems. **L** is polish.

### Remarks, alerts and notifications

| # | Weakness in v1 | Sev | Correction (where) |
|---|---|---|---|
| R1 | A remark opens in a centred modal that covers the page, so you lose the context you were commenting on. | H | A **chat window in the middle of the screen** (540 px, light backdrop) with one conversation per record: everyone's messages, own messages on the right, Enter to send. The page behind never moves; **Go to** jumps to the exact page and KPI only when clicked. It can be pinned as a mini window that stays open across pages. (03 §2, 09) |
| R2 | To see the remarks on a brand or task you have to go to that record's page and scroll to its remarks section. | H | **Count pill with unread dot** on every row, card, tile and KPI that has threads. One click opens the thread in place. Also a **Remarks list** in the top bar with every conversation, unread first, and a **Remarks on this page** button that says who page remarks go to. (03 §2) |
| R3 | Notification links go to the page, not to the remark. | H | Every link carries `?thread=<id>` or `?alert=<id>`. Inside the panel, a notification opens the chat in the middle of the current page with no navigation. From email or push, the page opens with the record outlined and the chat on it. Links are shareable. (03 §4) |
| R4 | A remark has one owner and only the raiser can close it. There is no "done, please check" step, so remarks are closed without being checked or left open forever. | M | Status flow `open → answered → done_check → resolved`, with `reopened`. The owner marks it done and the raiser confirms, or it auto-resolves after 3 working days with a note. ClickUp has the same single-assignee limit and users complain about it ([ClickUp help](https://help.clickup.com/hc/en-us/articles/6311126397591-Assign-comments)); we keep one owner for accountability but allow @mentions and watchers. (03 §1) |
| R5 | The composer is slow: type, assignee, date and priority are all fields you must fill. | M | **Quick-type chips** (Instruction, Question, Feedback, Decision, Escalation, Note). The assignee defaults to the record owner and the reply-by date to the end of the next working day. Ctrl+Enter sends as Instruction. (03 §3) |
| R6 | Alerts are computed in the browser each time a page loads. Two people can see different alerts, an alert has no history, and nobody is notified while the panel is closed. | H | **Server-side alert engine** (pg_cron, every 15 minutes or hourly). One row per alert episode with a `dedupe_key`, an owner, an escalation ladder and auto-resolve. Alerts are notified like remarks. (03 §5) |
| R7 | An alert can only be looked at, never acknowledged, snoozed or turned into work. | M | Actions on every alert: **I'm on it** (acknowledge with a note), **Snooze** (max 24 h for high and critical), **Create task**, **Comment**. Resolution is automatic when the condition clears. (03 §5) |
| R8 | Notifications only exist inside the panel. | H | In-app bell, inbox and toast (realtime), plus web push (PWA), email only if still unread after 30 minutes, the morning digest, and WhatsApp for critical items only (opt-in). Quiet hours, per-kind preferences, and critical items that cannot be muted. (03 §6) |
| R9 | The inbox is a flat list with no triage. | M | Linear-style inbox: **Done**, **Snooze**, **Mark unread**, keyboard J/K/E/H, filters (Assigned to me, Mentions, Alerts, Waiting on others). Repeats are grouped, so 5 replies on one thread become one line. (03 §4) |
| R10 | "Notify everyone" behaviour: the raiser, owner and all managers get every update. | M | GitHub-style **reasons**: each notification says why you got it (assigned, mentioned, owner, watching, escalated). Managers are added only on escalation. (03 §6) |

### Data and KPIs

| # | Weakness in v1 | Sev | Correction (where) |
|---|---|---|---|
| D1 | The data model listed 22 tables. That is not enough to compute the blueprint's KPIs: there were no review records, no stage history, no client issues, no handoffs and no change logs. | H | 108 tables in `spec/spec.py`. **Every KPI names the columns it reads, and the generator fails if one is missing.** (05, 06) |
| D2 | Nothing said which person types which column, so a KPI could depend on data nobody enters. | H | Every column has a "who fills it" (role, system or integration). `docs/06` lists the sheet each account type keeps, and next to each KPI the column it reads and who fills that column. (06) |
| D3 | Missing updates could count as zero. | H | KPI rows carry `data_complete`. A missing daily update shows **"Update not submitted"**, never "no work" (a principle of the blueprint). (06, 07 §6) |
| D4 | Tasks are counted equally, so a large AI integration counts the same as fixing a typo. | M | `effort` (xs to xl, weights 1-2-3-5-8) on tasks; closure KPIs are effort-weighted. (05 tasks) |
| D5 | The design only supports monthly retainers; the company also sells one-time projects and performance deals. | H | `contracts.pricing_model` = retainer, project, performance, hybrid, with `performance_terms`. (05 contracts) |
| D6 | Kiganto's own brands and Biganto were shown like clients, which inflates revenue and client counts. | H | `brands.kind = 'internal'`: included in workload KPIs, left out of revenue, invoices, renewals and client counts. (00, 05) |
| D7 | The service list differs from the company profile ("Kiganto AI" instead of AI Studio; growth and retention and strategy and analytics missing). | M | Services seeded exactly from the profile. (00) |
| D8 | Ratios like ROAS and CTR averaged per day or per account. | H | Ratios are always the sum over the sum, and unlike metrics are never combined (blueprint rule). (06 ADS-05) |
| D9 | No targets table; "Target: not set" everywhere. | M | `kpi_targets` per person, department, unit, role or company, with a baseline. A KPI is only activated once its target and baseline exist. (05) |
| D10 | Synced numbers have no freshness. A stale ROAS looks the same as a live one. | M | Every synced tile shows "as of HH:MM", and the `integration_stale` alert fires when a source is late. (09 §5) |
| D11 | No hours per brand, so profitability is unknown. | L | Optional hours on `daily_update_items`; brand effort and cost in phase 4 (`people_costs`, restricted). (05) |

### Process coverage

| # | Weakness in v1 | Sev | Correction (where) |
|---|---|---|---|
| P1 | There is no QC step, although the profile promises a QC checklist and an editing SOP on every creative. | H | `qc_templates`. A content item cannot be scheduled until QC passes, and the `qc_skipped` alert fires if one is published without it. (02 F11) |
| P2 | Recurring work (monthly SEO report, weekly tracking check) is created by hand. | M | `task_templates` with RRULE recurrence, created by a job. (02 F8) |
| P3 | No cross-department handoff: Ads asking Studio for creatives is a remark, not a commitment. | M | `handoffs` with acceptance by the receiving Team Lead and an SLA. (02 F9) |
| P4 | No client issue log, so "client query response SLA" (blueprint AM KPI) cannot be measured. | M | `client_issues` with severity SLA. (02 F14) |
| P5 | SOW deliverables are text; nothing checks delivered against planned. | M | `sow_items` with quantity per month, and `monthly_deliverables` counted from the work records. Alert: `deliverables_behind`. (02 F6) |
| P6 | No cover when someone is on leave: approvals and remarks wait. | M | `delegations` route approvals, remarks and alerts to the delegate. (04 §4) |
| P7 | Duplicates the live Kiganto CRM and Finance Invoice. | H | Integrate first. The panel reads invoices and payments from Finance Invoice. Pipeline stages stay in the panel only if the CRM cannot hold them: **decision in QUESTIONS.md Q-07**. (08) |
| P8 | No way to bring existing Google Sheets in. | M | 41 CSV templates generated from the spec, plus a validating importer. (templates/import) |
| P9 | No search across the panel. | M | Cmd+K command palette: jump to brand, person, task, lead, or run an action. (09 §3) |
| P10 | No saved filters. | L | `saved_views`, optionally shared with the department. (09 §3) |
| P11 | The prototype has a "switch user" control. That must never exist in production. | H | Removed. Portal Admin can use **view as** (read-only, audited, banner on screen) only in staging. (04 §5) |
| P12 | Adding a new person needed several manual steps (access, KPIs, checklists), and nothing guided the person after their first sign-in. | M | HR fills one New joiner side panel (a joiner sheet in 7 steps, saved as a draft). On Create the system sets up access, forms, KPIs, the joiner checklist, get-started steps and notifications by role (`role_profiles`), and re-runs on a role change. (02 F27) Panel only (user decision 2026-12-24): daily work is entered in the panel; no per-person Google Sheets; the P1-T22 design is parked on branch p1-t22. |

### Security and operations

| # | Weakness in v1 | Sev | Correction (where) |
|---|---|---|---|
| S1 | Access rules were a table in a document; nothing enforced them in the database. | H | Postgres row level security on every table, with pgTAP tests for each role (`supabase/tests`). The UI hiding a button is never the control. (04, 07) |
| S2 | No audit trail of who changed a target, a threshold or a status. | H | `audit_log` via triggers on every table, append-only. (05, 07) |
| S3 | Personal data (phone, date of birth) mixed into the employee table. | H | `people_private`, HR only. No salary, bank or ID numbers stored at all. (05) |
| S4 | No retention or consent plan under India's DPDP Act 2023. | M | WhatsApp opt-in recorded per contact, retention periods per table, export and delete on request. **Q-30**. (07 §8) |
| S5 | No environments, backups or tests. | H | Local, staging and production Supabase projects. Daily backups (Pro), PITR as an option, CI running unit, RLS and end-to-end tests. (07) |
| S6 | Usable only on a desktop. | M | Responsive layout, PWA install, push on Android and iOS 16.4+ home-screen apps. (09) |

## 2. How Kiganto OS compares (after the corrections)

| Capability | Slack | ClickUp | Linear | Monday | Productive.io | Teamwork.com | Kiganto OS |
|---|---|---|---|---|---|---|---|
| Comment thread opens beside the work | yes (threads pane) | side panel | side panel | Updates panel | yes | yes | **centred chat on any row, card or KPI, with Go to** |
| Assigned comment with resolve | no | yes, 1 assignee | no | no | no | partly | **yes, plus done-check by raiser** |
| Unread count on the item itself | channel only | comment count | no | updates count | no | no | **pill with unread dot everywhere** |
| Inbox with triage and snooze | Activity | Inbox | yes | Inbox | notifications | notifications | **yes, with reasons** |
| Rule-based alerts with escalation | no | automations | SLAs (Enterprise) | automations | budget alerts | budget alerts | **42 rules, ladder, auto-resolve** |
| Agency retainers, rollover, profitability | no | no | no | add-ons | yes | yes | retainer, project, performance; profitability in phase 4 |
| Ad, social and SEO data on the brand page | no | no | no | integrations | no | no | **Meta, Google Ads, GA4, GSC synced** |
| Role KPIs computed from records | no | dashboards | insights | dashboards | reports | reports | **117 KPIs with traceable sources** |
| Client portal | Connect | guests | no | guests | yes | yes | phase 6 |

Sources: ClickUp assigned comments ([help](https://help.clickup.com/hc/en-us/articles/6311126397591-Assign-comments)); agency tools ([Teamwork on agency software](https://www.teamwork.com/blog/agency-management-software/), [Teamwork on Productive alternatives](https://www.teamwork.com/blog/productive-alternatives/), [ClickUp on agency software](https://clickup.com/blog/best-agency-management-software/), [G2 Productive vs Scoro](https://www.g2.com/compare/productive-vs-scoro)). Feature rows for Slack, Linear and Monday are from their public product pages at the time of writing and may change.

**What we borrow, and from where**

- **Slack.** Short messages in a thread pane, reactions to acknowledge without replying, unread dots, @mentions.
- **ClickUp.** Assigned comments that become accountable, an "Assigned comments" list, and comment counts in list views.
- **Linear.** Inbox triage, keyboard shortcuts, Cmd+K, snooze.
- **GitHub.** Every notification says why you got it; watching and unwatching.
- **Figma.** Remarks pinned to a specific element (a KPI tile, an invoice row), not just to the page.
- **Productive and Teamwork.** Retainer tracking, time per client and margin later on, and a client portal.
- **AgencyAnalytics and Whatagraph.** Scheduled client reports with a narrative summary.

## 3. What we deliberately do not copy

- **Activity-based tracking and surveillance KPIs.** Hours online and keystrokes are excluded, as the blueprint requires.
- **A generic custom-field builder.** Columns are designed per role so every KPI is computable. Flexibility comes from `jsonb` department fields in the daily update, not from arbitrary fields.
- **A second CRM or invoicing system.** We integrate with Kiganto CRM and Finance Invoice instead (Q-07, Q-08).
- **Chat channels.** Threads live on records. A remark with no record is a page thread. General chat stays in Google Chat or Slack.

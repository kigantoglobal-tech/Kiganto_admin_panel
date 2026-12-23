# UI and UX spec

The prototype (`prototype/index.html`) is the reference for layout and wording. Where this spec differs, this spec wins.

## 1. Visual language

- **Style:** quiet and dense, like a CRM console (Salesforce, Zoho): white canvas by day, near-black by night.
  - Neutral greys, one accent (**cobalt**, until brand assets settle Q-22), and status colours used only for status.
  - Day and night themes. The default follows the system; a sun/moon button in the top bar (and on the sign-in page) switches it, and the choice is kept per device.
- **Theme tokens** (CSS `light-dark()`; the prototype root has the full set):

  | Token | Day | Night | Use |
  |---|---|---|---|
  | `--bg` | `#f4f5f8` | `#0a0b0f` | Page canvas |
  | `--s1` | `#ffffff` | `#111318` | Cards, panels, remark and notification windows |
  | `--hl` | `#e3e6ec` | `#252a35` | Borders and dividers |
  | `--ink` | `#111522` | `#f3f5fa` | Main text |
  | `--sub` | `#5b6375` | `#8f96a6` | Secondary text |
  | `--acc` | `#2451f5` | `#3d61f5` | Accent: primary buttons, focus ring, current page |
  | `--acc2` | `#1a3fd1` | `#8ea8ff` | Accent text and links |
  | `--accs` | `#eaf0ff` | `#172040` | Accent tint: selected rows, current nav item |
  | `--ok` / `--red` / `--orn` / `--yel` / `--blu` | `#137a36` / `#d32535` / `#a8530a` / `#8a6700` / `#0a6fae` | `#2fb457` / `#f06060` / `#f2994a` / `#f2c94c` / `#4eb4fc` | Status only |

  Text on the accent is white. Text colours meet WCAG 2.2 AA (4.5:1) on every surface they sit on (`--bg`, `--s1`, `--s2`, `--s3` and `--accs`) in both themes. Lowest ratios, day / night: main text 15.9 / 14.6, secondary 5.3 / 5.4, tertiary 4.6 / 4.5, accent text 6.9 / 7.0, white on accent 5.9 / 5.0, status colours 4.5 / 5.0. The focus ring (`--acc`) is 3:1 or more on every surface. `web/src/components/layout/theme-contrast.test.ts` measures every pair from `globals.css` and checks this table. Tertiary grey `--ter` is `#656d7c` / `#81899b`. Unit colours: Agency cobalt `#2f5bff`, Studio rose `#e8577a`, AI orange `#f2994a`, Tech green `#27a644`.
- **Type:** Inter (or the brand font, Q-22) at 14 px for the body and 13 px in tables. Numbers use tabular figures.
- **Density:** table rows 36 px, sidebar 240 px (collapsible to 56 px), content max-width 1440 px.
- **Status colours:**
  - green: ok or on track;
  - amber: needs attention;
  - red: overdue, breach or critical;
  - blue: info or unread;
  - grey: not started or not reviewed.

  Colour is never the only signal: there is always a word or an icon too.
- **Icons:** lucide. The ASCII sketches in docs 03 and 09 use emoji only as placeholders. The build uses icons (`MessageSquare` for threads, `ThumbsUp`, `Eye`, `Check` for reactions).
- **Copy:**
  - sentence case, plain words, no emoji in UI text;
  - money as ₹1,25,000 (Indian grouping) or ₹1.25L in tiles;
  - dates as "Wed 24 Dec", times as "6:00 pm IST" when ambiguous.
- **Chat (remarks).** One style everywhere a remark is shown: the centred window, the Inbox and the dock.
  - **Canvas:** `--s2`.
  - **Other people's messages:** on the left on `--s1`, with a `--hl` border. The first message in a run shows a round 28 px avatar (initials on `--accs`, text `--acc2`) and, above the text, the name with the role in `--sub`.
  - **The person's own messages:** on the right on `--acc`, with white text and no name.
  - **Bubbles:** 14 px radius, with a 4 px corner on the sender's side of the first bubble in a run. Padding 7 × 11 px; text 14 px at 1.45 line height. The time sits under the text at 11 px. Bubbles are at most 80% of the chat width, and at most 640 px in the Inbox.
  - **Inside a bubble:** the first message of a thread carries its status chip, a neutral type chip and "to X · reply by Y" in 12 px. A reply to an older thread shows a one-line quote with a 3 px accent bar.
  - **Between bubbles:** a day separator is a pill (`--s1`, 11.5 px, `--sub`). A system line ("Vikram resolved the question") is centred 12 px `--sub` text.
  - **Composer:** a pill textarea and a round 40 px send button on `--acc`. Above it, a reply-target bar with a 3 px accent edge; below it, who will be told.
- **Conversation rows** (Inbox and Remarks list).
  - **Layout:** a 30 px record icon tile on `--accs`, then the name (14 px, semibold, bold when unread) and the time (12 px, `--ter`) on one line.
  - **Preview:** "Name: last message" on one line (13 px, `--sub`; `--ink` when unread), with the unread count as a pill on `--acc`.
  - **Footer:** the status chip and where the record lives (11.5 px, `--ter`), cut short with an ellipsis, never over the chip.
  - **Open row:** `--accs` with a 3 px accent bar on its left edge.
- **Filter chips:** 32 px pills with a `--hl2` border and the count in `--ter`. When on: `--accs` background and `--acc2` text.
- **Empty states** say what will appear and how to add it. A missing update says "Update not submitted", never "0".

## 2. Layout

```
┌ Sidebar ─────┬ Top bar: page title · breadcrumbs ············ ⌘K search · 💬 remarks · 🔔 · avatar ┐
│ Home         │ Alert strip (only alerts for this page / record)                                    │
│ Inbox    •3  ├─────────────────────────────────────────────────────────────────────────────────────┤
│ Brands       │                                                                                     │
│ Sales     2  │   Page content (tables, boards, tabs)   [💬 3 •]  ┌─ RemarkWindow ─┐          │
│ Work         │                                          clicked  │ 540 px, centred │          │
│  Tasks       │                                                          │                          │
│  Updates     │                                                          │                          │
│  Calendar    │                                                          │                          │
│ Agency ▸     │                                                          │                          │
│ Studio       │                                                          │                          │
│ AI and Tech  │                                                          │                          │
│ KPIs         │                                                          │                          │
│ People       │                                                          │                          │
│ Decisions    │                                                          │                          │
│ Admin        │                                                          │                          │
└──────────────┴─────────────────────────────────────────────────────────────────────────────────────┘
```

The sidebar shows only the modules the role can open (04 §3). The counts beside each module are my open threads and alerts there.

**The Inbox** uses the whole content area, with no page bar and no page padding:
- the conversation list, 340 px;
- the chat, filling the rest;
- the details panel, 290 px, on screens 1200 px and wider.

It is as tall as the window below the top bar. Only the list, the chat and the details scroll, each on its own (03 §4).

## 3. Global features

| Feature | Behaviour |
|---|---|
| ⌘K / Ctrl+K palette | Search brands, people, tasks (by key), leads and pages; actions such as "New task", "Write daily update", "New remark on this page" and "Go to inbox". Results respect RLS (server search RPC) |
| Thread badges | On every record row, card, tile and SOW line (03 §2) |
| Remarks on this page | Page bar button: opens the page's own conversation and says who page remarks go to (03 §2) |
| Remarks list | Top bar button next to the bell: every conversation the person can see, unread first, with filters and Go to (03 §2) |
| Remark window | Every remark and alert opens as a chat in the middle of the screen; the page behind never moves; **Go to** opens the exact page and item (03 §2) |
| Deep links | `?thread=`, `?alert=`, `?tab=` and filter state in the URL, so every view is shareable |
| Saved views | Save the current filters as a view, optionally shared with the department |
| Freshness | Synced tiles show "as of 10:05" and turn amber when past the freshness limit |
| Keyboard | `?` shows shortcuts; `G` then `I` inbox, `G` `H` home, `G` `B` brands; `C` new remark; `N` new task |
| Toasts | Saves, errors (with Retry), and high or critical notifications |
| Offline | A banner says so; forms keep drafts; no silent failures |
| Mobile | The sidebar becomes a bottom bar (Home, Inbox, Tasks, Update, More); the remark window becomes a sheet at 90% height; tables become cards |
| PWA | Installable. The push permission is asked after the first assigned remark, not on first visit |

## 4. Routes (App Router)

| Route | Page | Roles |
|---|---|---|
| `/login` | Google sign-in; domain error message | all |
| `/` | Role home (04 §2) | all |
| `/inbox` | Inbox: conversation list, chat and details, like a messenger (03 §4) | all |
| `/brands` | Brand list: health, AM, services, this month's delivery, alerts, badges | scoped |
| `/brands/[slug]` | Brand page with tabs `overview, work, content, ads, seo, influencers, studio, reports, billing, links, history` | scoped |
| `/sales` | Pipeline board and table; stage filters; days in stage | sales roles, AM |
| `/sales/[code]` | Opportunity: stages, calls (C1/C2 forms), growth plan, proposals, pro forma, payment, **SOW** (`#sow` anchor kept from the prototype), onboarding | sales roles, AM |
| `/tasks` | My tasks, team tasks (TL), review queue; board and table | all |
| `/tasks/[key]` | Task detail | scoped |
| `/projects`, `/projects/[code]` | Projects with milestones, AI and Tech fields | scoped |
| `/updates` | My daily update form; team view (TL): submitted, late or missing | all |
| `/updates/weekly` | Weekly department summary | TL and above |
| `/calendar` | Meetings, shoots, interviews; conflicts | all |
| `/agency/content` | Content calendar with QC | Social, Studio, AM |
| `/agency/ads` | Ad accounts: today's spend against cap, pacing, ROAS, alerts; change log; tracking checks | Ads, DMH, AM |
| `/agency/seo` | Sites, keywords, issues | SEO |
| `/agency/influencers` | Creators, campaigns | Influencer |
| `/studio` | Production board by stage and category | Studio |
| `/tech` | AI and Tech projects, defects, releases, incidents, evaluations | AI, Tech |
| `/billing` | Invoices to send, unpaid, payments | Finance, AM, Sales head |
| `/reports` | Client reports due and sent | AM, DMH |
| `/kpis` | Scorecards (me, my team, unit, company) | all, scoped |
| `/kpis/[code]` | KPI detail: formula, inputs, trend, records counted | scoped |
| `/people`, `/people/[id]` | Directory; profile; HR tabs; **Joiners** tab and the New joiner side panel (`?joiner=<id>`, §8) | all; HR |
| `/hiring` | Requisitions, candidates | Talent, TL, HR |
| `/decisions` | Decision register | TL and above |
| `/handover` | Bulk reassignment (F24) | TL, HR |
| `/settings` | My notifications, quiet hours, push, theme | all |
| `/admin/*` | `settings`, `alert-rules`, `role-profiles`, `integrations`, `imports`, `sync-runs`, `audit`, `people-roles` | Admin, Founder, BH |
| `/no-access` | Request access panel (F17) | all |

## 5. Key components

| Component | Notes |
|---|---|
| `ThreadBadge` | Props: `recordType`, `recordId`, `anchor`. Reads from the page's badge map context. Click → `openThread()`; never navigates |
| `RemarkWindow` | Centred chat (Radix Dialog, 540 × max 700 px, light backdrop, page behind unchanged). One conversation per record: every thread's messages in time order, day separators, own messages on the right, thread header chips (type, status, owner, reply-by), quote line on replies to older threads. Composer replies to the newest open thread I am in; Reply on a bubble switches thread; New remark shows To, Type, Reply by, a note of who is told and how, and a live preview of their notification. Header: record icon, name, where it lives, **Go to** (closes, docks the chat minimised, navigates, scrolls to the anchor and outlines it), pin, close. Esc or the backdrop closes it and keeps the draft. Two variants share one component: `window` (centred, backdrop, pin) and `pane` (inside the Inbox: no backdrop or pin, a details toggle, a back arrow on phones) |
| `InboxLayout` | `/inbox`: three columns (list 340 px, chat, details 290 px from 1200 px wide). On a phone the list and the chat take turns, with a back arrow. The dock is hidden here |
| `ConversationList` | Chats and Updates tabs with unread counts; live search over names, people and messages; filter chips (All, Unread, Waiting for me, I raised, Overdue, KPIs) with counts; rows as in §1; `J`/`K`/`Enter`/`U`; the open row has `aria-current` |
| `ConversationDetails` | The record and Go to; each remark on it (status, type, who to whom, reply-by, first line), and clicking one sets the reply target; the people in the conversation; ⓘ toggles it and the choice is kept |
| `RemarksList` | Top bar button and centred list of every conversation the person can see: icon, name, where it lives, last message and author, time, unread count, status; filters All, Waiting for me, I raised, KPIs, Open; a row opens its `RemarkWindow` with a back arrow |
| `KpiRemarkButton` | Speech-bubble button in the corner of every KPI tile (a `ThreadBadge` with `recordType='kpi'`, `recordId` = scorecard owner, `anchor='kpi:<code>'`); count of open threads, red when unread; hidden until hover or focus when empty; always shown on touch |
| `MiniWindowDock` | Holds up to 3 pinned or Go-to-minimised remark chats docked at the bottom right; lives in the app layout so they stay open across page changes; each folds to a one-line title with an unread dot |
| `Composer` | Plain textarea with @mention popover (people who can see the record), type chips, owner and reply-by pickers, Enter sends |
| `AlertPopover` | The same centred window for an alert: title, detail, owner, ladder, timeline, actions (I'm on it, Snooze, Create task, Comment) |
| `NotificationBell` | Pop window in the middle of the screen (440 px, light backdrop) with the latest 20; reason chips; clicking a line swaps the window to the remark, alert or approval itself, with a back arrow to the list. The page underneath does not move |
| `AlertStrip` | Page-filtered alerts, collapsible, severity sorted |
| `DataTable` | TanStack Table: column visibility, sorting, filters in URL, saved views, a badge column, row height 36 px, keyboard row focus |
| `KpiTile` | Value, target, trend sparkline, `data incomplete` state, freshness, thread badge (anchor `kpi:<code>`), click → KPI detail panel |
| `StatusChip` | One component for every enum, with colour and label from one map |
| `EmptyState`, `NoAccess`, `ErrorState` | Shared |
| `FreshnessTag` | "as of HH:MM" with an amber state |
| `PersonPicker`, `BrandPicker` | Server search, respects RLS |
| `JoinerSetupPanel` | The New joiner side panel (§8): 560 px on the right, a 7-step stepper, autosave to `joiner_setups.draft`, live checks, a review preview, Create; after Create it shows the progress view |
| `JoinersTable` | Joiners tab: status, checklist, get-started and approval progress per joiner |
| `SetupRequestCard` | Approve or decline a setup request inside the centred window |

## 6. Forms

- react-hook-form with a zod schema. The **same zod schema** validates the Server Action.
- Required fields are marked. Errors appear inline in plain words: "Add a reason for blocking", not "Invalid input".
- Status changes that need a reason (blocked, cancelled, changes requested, lost, health amber or red) open a small reason prompt.
- Long forms (C1, C2, SOW, onboarding) autosave a draft every 5 seconds.
- Money is entered in rupees and stored in paise. Dates use a picker. Times are IST.

## 7. Accessibility

- WCAG 2.2 AA: contrast, focus rings, keyboard reach for everything, ARIA on the remark window (`role=dialog`, `aria-modal`, labelled by the record, focus returned to the badge on close), live region for toasts, and reduced-motion respected.
- Badges have accessible names, e.g. "3 open remarks, 1 unread, on Urban Threads".
- Playwright runs `axe` on every page in CI (BUILD_PLAN P5).

## 8. New joiner setup panel (HR)

When someone is hired, HR fills one **joiner sheet** in a side panel, and that starts everything for the new person (F27). (The joiner sheet is the panel's form. It is not the person's Google Sheet, which step ⑤ sets up.)

- **Opening it:** People page, **+ New joiner**, or ⌘K then "New joiner". The panel opens on the right at 560 px. The People list stays visible on the left, so HR can see other joiners while working. The URL gets `?joiner=<id>`, so HR can close it and come back later.
- **Saving:** every field saves as a draft by itself (`joiner_setups.draft`). Nothing reaches the new person until HR clicks **Create**.
- **On a phone** the panel is full screen, with one step per screen.

```
 People  [+ New joiner]                     ┌─ New joiner · Asha Rao ── Draft saved 10:42 ── ✕ ┐
 ┌──────────────────────────────┐           │ ① Person ✓ ② Private ✓ ③ Job ● ④ Work setup      │
                                            │ ⑤ Google Sheet ⑥ Daily work and KPIs             │
 │ Joiners                      │           │ ⑦ First week ⑧ Review                            │
 │ Asha Rao   6 Jan  Draft  ③   │           ├──────────────────────────────────────────────────┤
 │ Vikram S   2 Jan  Signed in  │           │ Role        [ Employee ▾ ]                       │
 │            ▓▓▓▓▓░ 5/8 steps  │           │   Sees: own tasks, brands and projects they      │
 │ Meera K   29 Dec  Set up ✓   │           │   join, their KPIs. Fills: daily update, tasks.  │
 └──────────────────────────────┘           │ Unit        [ Kiganto Agency ▾ ]                 │
                                            │ Department  [ Social media ▾ ]                   │
                                            │ Manager     [ Neha (Team Lead) ▾ ]  suggested    │
                                            │ Joining     [ Tue 6 Jan 2027 ]                   │
                                            ├──────────────────────────────────────────────────┤
                                            │ ✓ Domain allowed  ✓ Email is new                 │
                                            │ ! Google account not found yet: IT asked         │
                                            │ [ Save and close ]                  [ Next → ]   │
                                            └──────────────────────────────────────────────────┘
```

### The eight steps

| Step | Fields HR fills | Filled in for HR | Checks |
|---|---|---|---|
| ① Person | Work email, full name, display name, employee code, location, work phone with a WhatsApp alerts opt-in | Display name from the full name; location from the department | Domain is in `allowed_email_domains`. The email is not already a person or another draft. The Google account exists (if the Workspace check is connected, Q-41); if not, "IT asked" and an IT item is created |
| ② Private 🔒 | Personal email, personal phone, date of birth, emergency contact | — | HR only. A banner says: never enter salary, bank, PAN or Aadhaar here. Saved to `people_private` on Create and removed from the draft |
| ③ Job | Role, unit, department, designation, manager, employment type, joining date, probation end, working days | The manager is suggested from the department lead (or the unit head for heads). Working days come from the settings. Each role card shows one line on what the person will see and fill | A department is needed for Team Leads and employees. A manager is needed for everyone except the Founder. The joining date cannot be in the past (HR can override with a reason) |
| ④ Work setup | Changes with the role (below). Each item becomes a **setup request** to the person allowed to approve it | Current holders are shown, e.g. "Neha is the Social media lead today" | Approvers are worked out and shown before Create |
| ⑤ Google Sheet | Who makes it (HR now, the joiner at first sign-in, or no sheet); new sheet or link to one they have; optional columns on or off; extra columns | Columns from the template for their role and department (`sheet_templates`); a preview of the header row; who it is shared with | A link must be a Google Sheets link. Required columns cannot be turned off. Column names must be unique |
| ⑥ Daily work and KPIs | Daily update on or off, capacity points, KPI targets "set later by the manager" or now | From the role profile; the department's extra daily-update fields are previewed | — |
| ⑦ First week | Intro meeting time (creates a Meet on the joining day with the manager and team), buddy, tools and access needed (from `settings.joiner_tools`), policies to acknowledge, a short welcome note | All policies ticked; tools preset by department (e.g. Meta Business Manager and Google Ads for Performance ads, Adobe and Figma for Studio, GitHub for Tech) | Tools are access requests only, never passwords |
| ⑧ Review and create | — | A preview of everything that will happen: the sign-in date; what they will see; the forms they will fill; their Google Sheet and its columns; the KPI scorecard; the joiner checklist with owners and due dates; their get-started steps; the approvals requested; and the messages that go out and when | **Create** is enabled only when every blocking check is green. Warnings, such as a Google account not found, are allowed and turn into checklist items |

### Step ④ by role

| Role | HR can request | Approver |
|---|---|---|
| Employee | Brands and projects to join (with their role on each) | That brand's Account Manager, or the department's Team Lead |
| Team Lead | Make them the lead of their department (the current lead is shown) | Business Head |
| Account Manager | Brands to take over, from whom, with a handover note | Head of Sales |
| Operations Head | Units and departments to oversee | Business Head |
| Digital Marketing Head | Head of the Agency unit | Founder |
| Sales executive | Add to lead routing | Sales Operations |
| HR, Talent, Finance, Portal Admin, Founder, Business Head | Nothing extra: their reach comes from the role | — |

Each request reaches its approver as a `setup_request` notification. They approve or decline it in the window in the middle of whatever page they are on (03 §2), and approval applies the change at once. If a request waits more than 1 working day, `setup_request_pending` fires.

### Step ⑤ Google Sheet

Every person who fills a daily update gets **one Google Sheet** for their daily work (F28). It sits in the company shared drive (`settings.people_sheets_folder`), so the company owns it, not the person.

- **Who makes it.** *HR, now*: the sheet is made when HR clicks Create, and the link goes in the welcome email. *The joiner, at first sign-in*: a "Create my Google Sheet" step waits in their Get started list; one click makes it. *No sheet*: they use the panel forms. The default comes from the template (no sheet for the Founder, Business Head and Portal Admin).
- **New or existing.** HR can link a sheet the person already uses. The system adds any missing columns at the right end and locks the header row.
- **Columns by role.** The template for the role and department sets the columns: five common ones (Date, Brand or project, What I did, Hours, Blockers) plus the department's own (for example Platform, Campaign, Spend, Results for Performance ads; Posts created, scheduled and published for Social media; Client calls, Reports sent, Client mood for Account Managers). Team Leads also get Reviews done and Team blockers. Required columns feed the daily update and KPIs and stay on. HR can turn optional ones off and add their own (text, number, amount in ₹, date, yes or no, list).
- **Sharing.** The person can edit; their manager and HR can view. Nobody else.
- **Reading it.** Every 15 minutes the system reads new and changed rows, checks them and copies them into `work_sheet_rows`. A row for a working day counts as that day's daily update (Q-42). A cell that cannot be read (a required cell empty, text in a number column) shows **red** to the person and to HR, and `work_sheet_rows_invalid` fires.
- **Changing it later.** HR adds a column from the progress view; the system adds it to the sheet at the next read and tells the person (`sheet_ready`). Turning a column off archives it; old rows keep their values.

### What Create does

In one transaction:

1. Creates `people` with status `onboarding`, plus `people_private`.
2. Creates the setup requests.
3. Runs `setup.apply_role()` (F27), which sets up defaults, the KPI scorecard, the joiner checklist (role items plus one item per chosen tool, each with its owner), get-started steps, the intro meeting, and notifications. The manager is told now. The welcome email goes to the work email 1 working day before joining.
4. Makes or links their Google Sheet when HR sets it up, or adds the "Create my Google Sheet" get-started step when the joiner does (F28).
5. Marks the joiner sheet `created`.

From then on the panel for that person shows a **progress view** instead of the form:

- Google account found;
- signed in;
- joiner checklist, which HR can tick its own items in;
- get-started steps;
- approvals;
- their Google Sheet: status, columns, rows read, red cells to fix, and **Add a column**; while it waits for the joiner, HR can make it for them;
- a thread badge for remarks about the joiner.

### Joiners tab (People page)

| Column | Meaning |
|---|---|
| Name, role, department | From the sheet |
| Joining | Date, red if within 2 days and still a draft (`joiner_setup_stale`) |
| Status | Draft, Created, Signed in, Set up |
| Checklist | e.g. 4/9 with the next item and its owner |
| Get started | e.g. 2/7 |
| Approvals | Pending count, with the approver's name |
| Google Sheet | Waiting for joiner, or rows read and red cells to fix, with the time of the last read |
| 💬 | Thread badge |

Clicking a row opens the same side panel: the form for a draft, the progress view after Create.

**Bulk:** the first migration of existing staff uses `people.csv` (F25). Each imported row runs the same checks and `setup.apply_role()`, so imported people get the same steps and checklists. Imported staff who are already working get their joiner checklist marked "not applicable: existing employee".

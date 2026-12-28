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
  | `--agency` / `--studio` / `--ai` / `--tech` | `#2f5bff` / `#c8365c` / `#b35309` / `#1a7f35` | `#7391ff` / `#ee7090` / `#f2994a` / `#2fb457` | The square of a branch only |

  Text on the accent is white. Text colours meet WCAG 2.2 AA (4.5:1) on every surface they sit on (`--bg`, `--s1`, `--s2`, `--s3` and `--accs`) in both themes. Lowest ratios, day / night: main text 15.9 / 14.6, secondary 5.3 / 5.4, tertiary 4.6 / 4.5, accent text 6.9 / 7.0, white on accent 5.9 / 5.0, status colours 4.5 / 5.0. The focus ring (`--acc`) is 3:1 or more on every surface. `web/src/components/layout/theme-contrast.test.ts` measures every pair from `globals.css` and checks this table. Tertiary grey `--ter` is `#656d7c` / `#81899b`. **Branches:** Kiganto Agency cobalt, Kiganto Studio rose, Kiganto AI orange, Kiganto Tech green, as in the prototype, darker by day where its colour was too light. A branch is a 22 px square with its icon in that colour on a 16 % tint, filled when it is the current page (`BranchMark.tsx`): in the menu and on the Founder and Business Head home. Icon and square are 3:1 or more on every surface (lowest: 3.5 on the tint, 4.4 filled), and the name always stands beside it.
- **Type:** Inter (or the brand font, Q-22) at 14 px for the body and 13 px in tables. Numbers use tabular figures.
- **Density:** table rows 36 px, sidebar 240 px (collapsible to 56 px), content max-width 1440 px.
- **Status colours:**
  - green: ok or on track;
  - amber: needs attention;
  - red: overdue, breach or critical;
  - blue: info or unread;
  - grey: not started or not reviewed.

  Colour is never the only signal: there is always a word or an icon too.
- **Icons:** lucide. The ASCII sketches in docs 03 and 09 use emoji only as placeholders. The build uses icons (`MessageSquare` for threads; for reactions `Check` acknowledged, `ThumbsUp` thumbs up, `Eye` looking).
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
  - **Under a bubble:** who reacted (24 px pills with an icon and names), then small text buttons (Reply, Make a task) and 24 px icon buttons: `Pencil` and `Trash2` on the person's own message, `SmilePlus` on others'. What they open stands under the bubble, one at a time (03 §1). "Edited" beside the time shows the first wording.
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
│ ■ Agency   ▾ │                                                          │                          │
│    SEO …     │                                                          │                          │
│ ■ Studio     │                                                          │                          │
│ ■ AI         │                                                          │                          │
│ ■ Tech       │                                                          │                          │
│ KPIs         │                                                          │                          │
│ People       │                                                          │                          │
│ Decisions    │                                                          │                          │
│ Admin        │                                                          │                          │
└──────────────┴─────────────────────────────────────────────────────────────────────────────────────┘
```

The sidebar shows only the modules the role can open (04 §3). The number beside an entry is what waits for me there: remarks and alerts (03 §4, "Counts in the menu").

**The branches** (user decision, 28 Dec 2026) are entries of their own, each with its coloured square and icon (§1), in this order: **Kiganto Agency**, which opens and closes and has Social media (the content calendar), Performance ads, SEO and Influencers below it; **Kiganto Studio**; **Kiganto AI**; **Kiganto Tech**. The number of Kiganto Agency is the sum of its parts, which show their own. Who sees which entry is as before (04 §3). Every form, filter and report that offers a branch or a department has this order; the other departments follow by name.

The breadcrumbs are the entry of the menu, as a link, and the record: its code, or what it is ("Site", "Details"). A page outside the menu has its own name there (Settings, Handoffs, Blockers).

**The Inbox** uses the whole content area, with no page bar and no page padding:
- the conversation list, 340 px;
- the chat, filling the rest;
- the details panel, 290 px, on screens 1200 px and wider.

It is as tall as the window below the top bar. Only the list, the chat and the details scroll, each on its own (03 §4).

## 3. Global features

| Feature | Behaviour |
|---|---|
| ⌘K / Ctrl+K palette | Search brands, people, tasks (by key), leads and pages; actions by role: "New task" (who files tasks), "Write daily update" (not the Founder and the Business Head, who owe none), "New remark on this page" (where the page or its record takes one), "Go to inbox", "New joiner" (HR, Business Head, Founder) and "Keyboard shortcuts". Results respect RLS (server search RPC) |
| Thread badges | On every record row, card, tile and SOW line (03 §2) |
| Remarks on this page | Page bar button: opens the page's own conversation and says who page remarks go to (03 §2) |
| Remarks list | Top bar button next to the bell: every conversation the person can see, unread first, with filters and Go to (03 §2) |
| Remark window | Every remark and alert opens as a chat in the middle of the screen; the page behind never moves; **Go to** opens the exact page and item (03 §2) |
| Deep links | `?thread=`, `?alert=`, `?tab=` and filter state in the URL, so every view is shareable |
| Saved views | A button on Tasks, Sales, Studio, Content calendar and Ads: save the filters of now under a name, open, rename, take away (the row is kept, `removed_at`). A Team Lead, the Business Head and the Founder can share one with their own department. A view keeps only the filters of its page (`components/views/model.ts`): never an open remark, and in the content calendar never the day |
| Freshness | Synced tiles show "as of 10:05" and turn amber when past the freshness limit |
| Keyboard | `?` shows the shortcuts; `G` then `I` inbox, `G` `H` home, `G` `B` brands; `C` remarks on the row in focus, or on the page; `N` new task (who files tasks). They never fire while somebody types, with a window or menu open, or with Ctrl, Alt or Meta. They can be switched off for the device in the `?` window and in Settings (WCAG 2.1.4) |
| Toasts | Saves, errors (with Retry), and high or critical notifications |
| Offline | A banner under the top bar says so; it moves the page down and covers nothing. A save that gets no answer keeps the form as it is and says that it may or may not have been saved. Pressing again adds nothing twice, or the form says to look first (§6). The same banner says when the session has ended, with a sign-in link that opens a new tab |
| Mobile | The sidebar becomes a bottom bar (Home, Inbox, Tasks, Update, More); the remark window becomes a sheet at 90% height; tables become cards |
| PWA | Installable, with PNG icons of 192 and 512 px and a maskable one (`web/public/icons`; a plain K until Q-22). The push permission is asked after the first assigned remark, not on first visit |

## 4. Routes (App Router)

| Route | Page | Roles |
|---|---|---|
| `/login` | Google sign-in; domain error message | all |
| `/` | Role home (04 §2): sections that load on their own; every number opens its list | all |
| `/home/[tile]` | The records behind a number of the home: `?key=` one part of it (a severity, a stage, a unit), `?from=` a later page. 25 at a time, what waits longest first, with the total | whoever has the number |
| `/inbox` | Inbox: conversation list, chat and details, like a messenger (03 §4) | all |
| `/brands` | Brand list: health, AM, services, this month's delivery, alerts, badges | scoped |
| `/brands/[slug]` | Brand page with tabs `overview, work, content, ads, seo, influencers, studio, competitors, budget, reports, billing, links, history` | scoped |
| `/sales` | Pipeline board and table; stage filters; days in stage | sales roles, AM |
| `/sales/[code]` | Opportunity: stages, calls (C1/C2 forms), growth plan, proposals, pro forma, payment, **SOW** (`#sow` anchor kept from the prototype), onboarding | sales roles, AM |
| `/tasks` | My tasks, team tasks (TL), review queue; board and table; `?brand=`, `?person=` (assignee), `?sort=` a column, `-` before it for the other way; `?tab=templates` recurring work: the department reads, its Team Lead and the Business Head add (`&open=new`), change (`&open=<id>`), switch off and on | all |
| `/tasks/[key]` | Task detail, with **Edit the task** for the people who may assign it | scoped |
| `/tasks/new` | New task; `?decision=<id>` a follow-up task of a decision | who files tasks (04 §3) |
| `/handoffs`, `/blockers` | Work between departments, and what stops work; both under Work in the menu and linked from `/tasks` | the roles of "Tasks and projects" (04 §3) |
| `/projects`, `/projects/[code]` | Projects (`?brand=`, `?person=` the owner, `?sort=`) with milestones; whoever may change one gets the forms here (step, details, members), for Kiganto AI and Kiganto Tech on its page under `/tech`. A closed project offers Request access (F17) | scoped |
| `/projects/new` | New project for every department that delivers work, with the five steps of Q-33 ticked | whoever may write a project (04 §3) |
| `/updates` | My daily update form, with optional time per task or client; team view (TL): submitted, late or missing | all |
| `/updates/weekly` | Weekly department summary | TL and above |
| `/calendar` | Meetings, shoots, interviews; conflicts | all |
| `/agency/content` | Content calendar with QC: month, week, list; `/[id]` one post; `/accounts` social accounts; `/checklists` QC checklists | Social, Studio, AM |
| `/agency/ads` | Ad accounts: today's spend against cap, pacing, ROAS, alerts; change log; tracking checks | Ads, DMH, AM |
| `/agency/seo` | Sites, keywords, issues | SEO |
| `/agency/influencers` | Creators, campaigns (`?tab=campaigns&brand=<id>` one brand's) | Influencer |
| `/studio` | Production board by stage and category | Studio, AM, DMH |
| `/ai` | Kiganto AI: its projects, defects, releases, incidents, evaluations | AI |
| `/tech` | Kiganto Tech: the same lists of its own. A project, a record and the forms of both are under `/tech` (`?branch=ai` on a new one) | Tech |
| `/billing` | Invoices to send, unpaid, payments. The brand's `billing` tab also ends, pauses and reopens contracts, with what that changes, and corrects contracts without a deal | Finance, AM, Sales head |
| `/reports` | Client reports due and sent | AM, DMH |
| `/kpis` | Scorecards (me, my team, unit, company): `?person=`, `?department=`, `?unit=`, `?company=1`; `?period=finished`; **Targets and weights** tab (`?tab=targets`) | all, scoped; targets: Founder, BH, TL |
| `/kpis/[code]/[person, department, unit]/[id]`, `/kpis/[code]/company` | One KPI on one scorecard, for the latest or the last finished period (`?period=finished`): formula, inputs and who fills them, split, trend with its table, records counted, who set what. Without the scorecard it is one's own | scoped |
| `/people`, `/people/[id]` | Directory; profile; HR tabs; **Reviews** tab (what I have to write, my own, how far everyone is; one review opens on the person's profile with `?tab=reviews&review=<id>`); **Joiners** tab and the New joiner side panel (`?joiner=<id>`, §8) | all; HR |
| `/people/holidays` | Holidays by year (`?year=`) and what a holiday changes; HR, BH and Founder add, change and remove, a passed one for 7 days after adding it | all; HR, BH, Founder |
| `/hiring` | Requisitions, candidates | Talent, TL, HR |
| `/decisions` | Decision register | TL and above |
| `/handover`, `/handover?person=` | People whose work can be handed over; everything one person holds, bulk reassignment with a check (F24) | whoever manages people, HR, Founder, BH |
| `/settings` | My notifications, quiet hours, push, keyboard shortcuts on or off | all |
| `/settings/profile`, `/settings/calendar`, `/settings/access` | To read, for Get started: what the panel has about me and who changes it; whether Google Calendar is connected (the company does that once); my role, units, departments and grants | all |
| `/people/me` | Goes to my own page in People (`?tab=policies`: to where I acknowledge policies) | all |
| `/admin/*` | `settings`, `alert-rules`, `role-profiles`, `integrations`, `imports`, `sync-runs`, `audit`, `people-roles` | Admin, Founder, BH; HR opens `role-profiles` and `people-roles` too |
| `/admin/people-roles?view=leads` | Who leads what: every unit and department in use, who leads it, the last change, and what is wrong in words (nobody, left, does not fit). `&department=<id>` or `&unit=<id>` opens one: who could lead it, what follows the new lead and what stays with the former one | Founder, BH change; HR, Admin read |
| `/admin/settings` | Every key of `settings` by subject, read from the database: meaning, a field that fits, limits, what it affects, the last change and earlier ones. A key without words of its own shows under Other, with its description and fields made from its value | Admin, Founder, BH |
| `/admin/alert-rules` | Every rule: what it watches, whether it runs, on or off, severity, thresholds, a sentence saying who is told and when, open alerts, changes. `?rule=<code>` opens one | Admin, Founder, BH |
| `/admin/audit` | Read only: who, what, from, to, newest first, 50 on a page. The search (`record`, `person`, `table`, `action`, `from`, `to`, days in India) is in the URL | Admin, Founder, BH |
| `/no-access` | Request access panel (F17) | all |

## 5. Key components

| Component | Notes |
|---|---|
| `ThreadBadge` | Props: `recordType`, `recordId`, `anchor`. Reads from the page's badge map context. Click → `openThread()`; never navigates |
| `RemarkWindow` | Centred chat (Radix Dialog, 540 × max 700 px, light backdrop, page behind unchanged). One conversation per record: every thread's messages in time order, day separators, own messages on the right, thread header chips (type, status, owner, reply-by), quote line on replies to older threads. Composer replies to the newest open thread I am in; Reply on a bubble switches thread; New remark shows To, Type, Reply by, a note of who is told and how, and a live preview of their notification. Header: record icon, name, where it lives, **Go to** (closes, docks the chat minimised, navigates, scrolls to the anchor and outlines it), pin, close. Esc or the backdrop closes it and keeps the draft. Two variants share one component: `window` (centred, backdrop, pin) and `pane` (inside the Inbox: no backdrop or pin, a details toggle, a back arrow on phones) |
| `InboxLayout` | Tabs Chats, Updates and Alerts. `/inbox`: three columns (list 340 px, chat, details 290 px from 1200 px wide). On a phone the list and the chat take turns, with a back arrow. The dock is hidden here |
| `ConversationList` | Chats and Updates tabs with unread counts; live search over names, people and messages; filter chips (All, Unread, Waiting for me, I raised, Overdue, KPIs) with counts; rows as in §1; `J`/`K`/`Enter`/`U`; the open row has `aria-current` |
| `ConversationDetails` | The record and Go to; each remark on it (status, type, who to whom, reply-by, first line), and clicking one sets the reply target; the people in the conversation; ⓘ toggles it and the choice is kept |
| `RemarksList` | Top bar button and centred list of every conversation the person can see: icon, name, where it lives, last message and author, time, unread count, status; filters All, Waiting for me, I raised, KPIs, Open; a row opens its `RemarkWindow` with a back arrow |
| `KpiRemarkButton` | Speech-bubble button in the corner of every KPI tile (a `ThreadBadge` with `recordType='kpi'`, `recordId` = scorecard owner, `anchor='kpi:<code>'`); count of open threads, red when unread; hidden until hover or focus when empty; always shown on touch |
| `MiniWindowDock` | Holds up to 3 pinned or Go-to-minimised remark chats docked at the bottom right; lives in the app layout so they stay open across page changes; each folds to a one-line title with an unread dot |
| `Composer` | Plain textarea with @mention popover (people who can see the record), type chips, owner and reply-by pickers, Enter sends |
| `AlertPopover` | The same centred window for an alert: title, detail, record, owner, who was told and who is next, timeline, actions (I'm on it, Snooze, Resolve, Hand over, Create task, Comment); 03 §5. `useAlerts().openAlert(id)` opens it; a strip uses `AlertLink`, a record row `AlertBadge` with `alertId` |
| `NotificationBell` | Pop window in the middle of the screen (440 px, light backdrop) with the latest 20; reason chips; clicking a line swaps the window to the remark, alert or approval itself, with a back arrow to the list. The page underneath does not move |
| `AlertStrip` | The open alerts of a record on its page, highest first: three, and the rest behind "2 more alerts". On a brand, ad account, task, project, deal, Studio item, post, client report and meeting. Pages that list records have the alert badge on each row and no strip |
| `DataTable` | No component: tables share a look (36 px rows, a badge column, `ScrollRegion`). `SortHead` sorts by a column head, the order in the URL (tasks, projects); `FilterSelect` is one choice of a filter form; `SavedViews` keeps them. Columns cannot be hidden |
| `TileSection` | One section of a home (`components/home`): its numbers, each a link to its list, and the first rows of one list. One call (`home_section`), which answers only the tiles of the person's role. A section of a module without data is left out; nothing waiting is said in words; a missing amount or reading is said beside the number, never added as 0. Words and sections per role are in `tiles.ts`, what is counted is in the database |
| `KpiTile` | Value ("4 of 6" for a count out of a population), period, target, weight, trend sparkline with the change in words, one of on target, below or above target, tracking only; or why there is no number: not measured yet, data incomplete, nothing due, could not be calculated, not shown to you. Several unlike numbers stand side by side. "Can still change until ..." and the earlier role where they apply. Thread badge (anchor `kpi:<code>`). Click → How it is measured, with the way to the KPI's page |
| `KpiTrend` | Up to 12 periods as one line from 0, the target dashed, a gap where there is no number, a hollow dot for incomplete data; a table of the same numbers beside it. Plain SVG, no chart library |
| `StatusChip` | One component for every enum, with colour and label from one map |
| `EmptyState`, `NoAccess`, `ErrorState` | Shared |
| `FreshnessTag` | "as of HH:MM" with an amber state |
| `PersonPicker`, `BrandPicker` | Server search, respects RLS |
| `JoinerSetupPanel` | The New joiner side panel (§8): 560 px on the right, a 7-step stepper, autosave to `joiner_setups.draft`, live checks, a review preview, Create; after Create it shows the progress view |
| `JoinersTable` | Joiners tab: status, checklist, get-started and approval progress per joiner |
| `SetupRequestCard` | Approve or decline a setup request inside the centred window |

## 6. Forms

- Plain React forms with a zod schema. The **same zod schema** validates the Server Action.
- Required fields are marked. Errors appear inline in plain words: "Add a reason for blocking", not "Invalid input".
- Status changes that need a reason (blocked, cancelled, changes requested, lost, health amber or red) open a small reason prompt.
- Long forms autosave a draft every 5 seconds: the call forms (C1, C2 and the others; words only), and the SOW and its lines while the version is still being written. A SOW that waits for approval, is approved or is signed never saves by itself, because a change clears the approval. The onboarding forms keep what was typed when they are closed, until the page is left.
- Every call of a Server Action goes through `keepTyped` (a `useActionState` form) or `answerOr` (any other call) in `web/src/lib/keep-typed.ts`; `src/keep-typed.test.ts` fails on a bare one. Without them a lost connection throws the page away with what was typed. The third argument says what a second press does: `once` (a new record with an id made by the form, `lib/once.ts`), `harmless` (a change the database refuses or repeats without effect) or `look`, the default (it could save a second record, so the person is told to look first).
- React resets a form after its action. A radio or tick box held in state (`checked`), and a plain `<select>`, need a `key` that changes with each answer (`useAnswerRound`, `FormSelect`), or the form sends something else than it shows. `src/components/forms/kept-choices.test.tsx` renders the forms and compares, and fails on one without a key. Where a choice decides who may read something, the server refuses a form that does not say it clearly.
- A row that leaves its list with the save is confirmed above the list, never in its own form: `AnnounceArea` on a brand page, `SaidArea` elsewhere. The line is kept for a few seconds, so a page that is built anew after the save still shows it.
- Money is entered in rupees and stored in paise. Dates use a picker. Times are IST.

## 7. Accessibility

- WCAG 2.2 AA: contrast, focus rings, keyboard reach for everything, ARIA on the remark window (`role=dialog`, `aria-modal`, labelled by the record, focus returned to the badge on close), live region for toasts, and reduced-motion respected.
- Badges have accessible names, e.g. "3 open remarks, 1 unread, on Urban Threads".
- Playwright runs `axe` on every page in CI, at 1280 and 375 px (`web/e2e/a11y.spec.ts`). The pages come from the file tree: a new page without a line in `web/e2e/helpers/routes.ts` fails the web tests.
- What is wider than a phone scrolls in `components/data/ScrollRegion.tsx`, which the keyboard can reach and scroll.

## 8. New joiner setup panel (HR)

When someone is hired, HR fills one **joiner sheet** in a side panel, and that starts everything for the new person (F27). (The joiner sheet is the panel's form.)

**Panel only (user decision 2026-12-24, P1-T25).** Daily work is entered in the panel and saved to the database from there. Nobody gets a per-person Google Sheet, and no screen offers one. The unused sheet columns and tables stay in the database (no drop, G-17), with `sheet_setup_by` defaulting to `none`, so the feature can come back.

- **Opening it:** People page, **+ New joiner**, or ⌘K then "New joiner". The panel opens on the right at 560 px. The People list stays visible on the left, so HR can see other joiners while working. The URL gets `?joiner=<id>`, so HR can close it and come back later.
- **Saving:** every field saves as a draft by itself (`joiner_setups.draft`). Nothing reaches the new person until HR clicks **Create**.
- **On a phone** the panel is full screen, with one step per screen.

```
 People  [+ New joiner]                     ┌─ New joiner · Asha Rao ── Draft saved 10:42 ── ✕ ┐
 ┌──────────────────────────────┐           │ ① Person ✓ ② Private ✓ ③ Job ● ④ Work setup      │
                                            │ ⑤ Daily work and KPIs ⑥ First week ⑦ Review      │
 │ Joiners                      │           │                                                  │
 │ Asha Rao   6 Jan  Draft  ③   │           ├──────────────────────────────────────────────────┤
 │ Vikram S   2 Jan  Signed in  │           │ Role        [ Employee ▾ ]                       │
 │            ▓▓▓▓▓░ 5/7 steps  │           │   Sees: own tasks, brands and projects they      │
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

### The seven steps

| Step | Fields HR fills | Filled in for HR | Checks |
|---|---|---|---|
| ① Person | Work email, full name, display name, employee code, location, work phone with a WhatsApp alerts opt-in | Display name from the full name; location from the department | Domain is in `allowed_email_domains`. The email is not already a person or another draft. The Google account exists (if the Workspace check is connected, Q-41); if not, "IT asked" and an IT item is created |
| ② Private 🔒 | Personal email, personal phone, date of birth, emergency contact | — | HR only. A banner says: never enter salary, bank, PAN or Aadhaar here. Saved to `people_private` on Create and removed from the draft |
| ③ Job | Role, unit, department, designation, manager, employment type, joining date, probation end, working days | The manager is suggested from the department lead (or the unit head for heads). Working days come from the settings. Each role card shows one line on what the person will see and fill | A department is needed for Team Leads and employees. A manager is needed for everyone except the Founder. The joining date cannot be in the past (HR can override with a reason) |
| ④ Work setup | Changes with the role (below). Each item becomes a **setup request** to the person allowed to approve it | Current holders are shown, e.g. "Neha is the Social media lead today" | Approvers are worked out and shown before Create |
| ⑤ Daily work and KPIs | Daily update on or off, capacity points, KPI targets "set later by the manager" or now | From the role profile; the department's extra daily-update fields are previewed | — |
| ⑥ First week | Intro meeting time (creates a Meet on the joining day with the manager and team), buddy, tools and access needed (from `settings.joiner_tools`), policies to acknowledge, a short welcome note | All policies ticked; tools preset by department (e.g. Meta Business Manager and Google Ads for Performance ads, Adobe and Figma for Studio, GitHub for Tech) | Tools are access requests only, never passwords |
| ⑦ Review and create | — | A preview of everything that will happen: the sign-in date; what they will see; the forms they will fill; the KPI scorecard; the joiner checklist with owners and due dates; their get-started steps; the approvals requested; and the messages that go out and when | **Create** is enabled only when every blocking check is green. Warnings, such as a Google account not found, are allowed and turn into checklist items |

### Step ④ by role

| Role | HR can request | Approver |
|---|---|---|
| Employee | Brands and projects to join (with their role on each) | That brand's Account Manager, or the department's Team Lead |
| Team Lead | Make them the lead of their department (the current lead is shown) | Business Head |
| Account Manager | Brands to take over, from whom, with a handover note | Head of Sales |
| Digital Marketing Head | Head of the Agency unit | Founder |
| Sales executive | Add to lead routing | Sales Operations |
| Operations Head, HR, Talent, Finance, Portal Admin, Founder, Business Head | Nothing extra: their reach comes from the role | — |

Each request reaches its approver as a `setup_request` notification. They approve or decline it in the window in the middle of whatever page they are on (03 §2), and approval applies the change at once. If a request waits more than 1 working day, `setup_request_pending` fires.

### What Create does

In one transaction:

1. Creates `people` with status `onboarding`, plus `people_private`.
2. Creates the setup requests.
3. Runs `setup.apply_role()` (F27), which sets up defaults, the KPI scorecard, the joiner checklist (role items plus one item per chosen tool, each with its owner), get-started steps, the intro meeting, and notifications. The manager is told now. The welcome email goes to the work email 1 working day before joining.
4. Marks the joiner sheet `created`.

From then on the panel for that person shows a **progress view** instead of the form:

- Google account found;
- signed in;
- joiner checklist, which HR can tick its own items in;
- get-started steps;
- approvals;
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
| 💬 | Thread badge |

Clicking a row opens the same side panel: the form for a draft, the progress view after Create.

**Bulk:** the first migration of existing staff uses `people.csv` (F25). Each imported row runs the same checks and `setup.apply_role()`, so imported people get the same steps and checklists. Imported staff who are already working get their joiner checklist marked "not applicable: existing employee".

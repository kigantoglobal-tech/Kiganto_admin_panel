# UI and UX spec

The prototype (`prototype/index.html`) is the **target for design and KPIs** (user decision, 28 Dec 2026). Above it stand `QUESTIONS.md`, `docs/04` (who sees what), the rules in `CLAUDE.md`, and what this spec says on accessibility. Where this spec says nothing, build what the prototype shows.

## 1. Visual language

- **Style:** quiet, like the prototype: white cards on a light grey canvas by day, near-black by night. Big titles and big numbers, small grey second lines, colour only in dots and in what is wrong.
  - Neutral greys, one accent (**cobalt**, until brand assets settle Q-22), and status colours used only for status.
  - Day and night themes. The default follows the system; a sun/moon button in the top bar (and on the sign-in page) switches it, and the choice is kept per device.
- **Theme tokens** (CSS `light-dark()`; the prototype root has the full set):

  | Token | Day | Night | Use |
  |---|---|---|---|
  | `--bg` | `#f4f5f8` | `#0a0b0f` | Page canvas |
  | `--s1` | `#ffffff` | `#111318` | Cards, panels, remark and notification windows |
  | `--s2` / `--s3` / `--s4` | `#f7f8fa` / `#eef0f4` / `#e5e8ee` | `#161920` / `#1c1f28` / `#232733` | A row or tile the pointer is on; chips and the current tab; the track of a bar |
  | `--hl` | `#e3e6ec` | `#252a35` | Borders and dividers |
  | `--hl2` / `--hl3` | `#d2d7e0` / `#b8bfcb` | `#343a49` / `#464d5f` | Border of a field, a button and under a table head; border of a tile the pointer is on |
  | `--ink` | `#111522` | `#f3f5fa` | Main text |
  | `--ink2` | `#343b4c` | `#c9cfdc` | Chips, labels of fields, menu |
  | `--sub` | `#5b6375` | `#8f96a6` | Secondary text |
  | `--acc` | `#2451f5` | `#3d61f5` | Accent: primary buttons, focus ring, current page |
  | `--acch` | `#1b3fd6` | `#4566f2` | A primary button the pointer is on |
  | `--acc2` | `#1a3fd1` | `#8ea8ff` | Accent text and links |
  | `--accs` | `#eaf0ff` | `#172040` | Accent tint: selected rows, current nav item |
  | `--ok` / `--red` / `--orn` / `--yel` / `--blu` | `#137a36` / `#d32535` / `#a8530a` / `#8a6700` / `#0a6fae` | `#2fb457` / `#f06060` / `#f2994a` / `#f2c94c` / `#4eb4fc` | Status only |
  | `--redt` | `#b3202c` | `#ffb3b3` | Words of the "Critical" chip and of a button that takes away |
  | `--agency` / `--studio` / `--ai` / `--tech` | `#2f5bff` / `#c8365c` / `#b35309` / `#1a7f35` | `#7391ff` / `#ee7090` / `#f2994a` / `#2fb457` | The square of a branch only |

  Text on the accent is white. Text colours meet WCAG 2.2 AA (4.5:1) on every surface they sit on (`--bg`, `--s1`, `--s2`, `--s3` and `--accs`) in both themes. Lowest ratios, day / night: main text 15.9 / 14.6, secondary 5.3 / 5.4, tertiary 4.6 / 4.5, accent text 6.9 / 7.0, white on accent 5.9 / 5.0, status colours 4.5 / 5.0. The focus ring (`--acc`) is 3:1 or more on every surface. `web/src/components/layout/theme-contrast.test.ts` measures every pair from `globals.css` and checks this table. Tertiary grey `--ter` is `#656d7c` / `#81899b`. **Branches:** Kiganto Agency cobalt, Kiganto Studio rose, Kiganto AI orange, Kiganto Tech green, as in the prototype, darker by day where its colour was too light. A branch is a 22 px square with its icon in that colour on a 16 % tint, filled when it is the current page (`BranchMark.tsx`): in the menu and on the Founder and Business Head home. Icon and square are 3:1 or more on every surface (lowest: 3.5 on the tint, 4.4 filled), and the name always stands beside it.
- **Also in the prototype's root:** `--shd` (shadow of a card), `--psh` (of a window), `--ov` and `--scr` (behind a window), `--icp` (how much of its own colour a menu icon keeps: 60 % by day, 100 % at night). Two colours differ from the prototype for contrast: `--red` and `--ter`.
- **Type:** Inter (or the brand font, Q-22).

  | What | Size |
  |---|---|
  | Body | 15 px, line height 1.5 |
  | Page title (h1) | 28 to 40 px with the width of the screen, 600; the line under it 16 px `--sub`, at most 72 characters wide |
  | Section title (h2) | 20 px, 600; inside a card 16 px |
  | h3 | 16 px, 600 |
  | Number of a figure or KPI tile | 30 px, 600; words instead of a number 16 px |
  | Tables, buttons | 14 px |
  | Second lines, field labels, tabs | 13 px |
  | Column heads, chips, foot of a tile | 12 px |
  | Fields | 16 px |

  Numbers use tabular figures.
- **Space:** content at most 1320 px wide, 28 px above, 16 to 40 px at the sides. 22 px under the page head, 36 px between sections, 12 px from a section title to its card.
- **Cards:** 12 px corners, 20 px padding, a hair of shadow. The title of a section stands **above** the card, not in it. No box in a box: a table or list in a card has no frame of its own.
- **Tables:** 10 px padding, the first and last cell flush with the card, the head on a line without a background, numbers to the right. A name never breaks in the middle of a word because other columns want the room (from 601 px on): then the table scrolls in its frame.
- **Buttons:** 36 px, small 30 px, 8 px corners. One filled button per place; the others white with a border; what takes away is outlined in red. On touch 44 and 40 px.
- **Fields:** 40 px, white, 8 px corners.
- **Chips:** a grey pill with a coloured dot; the word has the same ink in every chip. Only the word "Critical" is a red pill. The health of a brand or project is a dot and its word, without a pill.
- **Where this is written:** the block `#main` in `web/src/app/globals.css` gives every page these sizes, also over the size classes in the page. `data-plain` on a table or a block keeps it out; the Inbox, windows and the menu are not touched by it.
- **Density:** menu 232 px (folds to 56 px), top bar 56 px.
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
  - money as ₹1,25,000 (Indian grouping), ₹1.25L in tiles, and ₹52.8K in a table with many amounts (`formatRupeesShort`). Spent and cap that would look the same when short stand in full;
  - a percentage on a KPI tile without decimals, never rounded to what was not reached (99.6 is 99, not 100). The KPI's window, its own page and an export have the exact value;
  - dates as "Wed 24 Dec", times as "6:00 pm IST" when ambiguous. The alert rules write "28 Dec 18:30" in the database; `ruleText` shows it as "28 Dec 6:30 pm";
  - an alert names its brand and its task wherever it is shown: "Bloom Skincare: Task overdue: KG-927 · Write the brief".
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
- **Tabs and quick filters:** 32 px pills without a border, `--sub`; the current one `--s3` with a `--hl2` border and `--ink` (`pillClass()`). In the Inbox and the Remarks list the filter chips have a `--hl2` border and the count in `--ter`; when on, `--accs` and `--acc2`.
- **Page head:** every page says under its title, in one line, what it is for.
- **Empty states** say what will appear and how to add it. A missing update says "Update not submitted", never "0".

## 2. Layout

```
┌ K Kiganto OS ······················· Search ⌘K · name and role (AK) · theme · remarks 1 · bell 3 ┐
├ Workspace ───┬────────────────────────────────────────────────────────────────────────────────────┤
│ ▪ Overview   │                Remarks here go to Bharat T. unless ...  [Remarks on this page]     │
│ ▪ Inbox    3 │ ┌ 7 alerts on this page ─────────────────────────────────────────────────────────┐ │
│ ▪ Tasks    1 │ │ • Demo Foods: Daily cap reached  ...                                   [Open]  │ │
│   More     › │ └────────────────────────────────────────────────────────────────────────────────┘ │
│ Clients      │ Page title                                                      [Main button]      │
│ ▪ Brands     │ One line that says what the page is for                                            │
│ ▪ Agency   ⌄ │                                                                                    │
│   ▪ SEO    2 │ Figures, sections, tables                                                          │
│ ▪ Studio     │                                                                                    │
│ Management   │                                                                                    │
│ Admin        │                                                                                    │
└──────────────┴────────────────────────────────────────────────────────────────────────────────────┘
```

**Live line** (Q-49): at the top right of a page, 12 px, quiet, in a row of its own above the page bar (`data-page-top` in `AppShell`). It shares the row with the breadcrumbs; on a phone it stands below them. The row is kept also while it is empty, and nothing in it is placed over something else, so nothing can lie on it and the page does not move: "Live · updated 3:42 pm". Without a connection for changes "Not live · updated ...". While somebody has unsaved text or an open window the page is not read again, and the line adds "changes show when you are done" (on a phone it says only that, so it stays one line). People, Hiring, Inbox and Admin have none. It is part of the frame (`web/src/components/live`); a page does nothing for it.

**Top bar:** 56 px, over the whole width, always there. The product at the left is the one link home. At the right: the search, name and role, the account menu (Settings, Sign out), the theme, the Remarks list and the bell; icon buttons are 34 px with a border (40 px on touch), the number on the corner is blue for remarks and red for the bell.

**The menu** is 232 px, below the top bar, and folds to 56 px on request (kept on the device). It shows only the modules the role can open (04 §3). Names, groups, order and colours are the prototype's (user decision, 28 Dec 2026):

| Group | Entries |
|---|---|
| Workspace | Overview, Inbox, Tasks, Daily update, Calendar; under More: Projects, Handoffs, Blockers |
| Clients | Brands, Sales pipeline, Billing, Client reports |
| The branches, without a heading | Kiganto Agency (Social media, Performance ads with Meta Ads and Google Ads, SEO, Influencers), Kiganto Studio, Kiganto AI, Kiganto Tech |
| Management | Reviews and decisions, Departments, People, Performance, Hiring, Weekly summaries; under More: Handover, Access requests, Delegation |
| Admin | Roles and visibility, Access mapping (`/admin/people-roles`), Audit log, Settings, Alert rules, Role profiles, Integrations, Sync runs, Imports |

- An entry is 34 px (44 on touch), 14 px in weight 500, with a 22 px square in its own colour (`NavMark.tsx`): the icon on a 16 % tint, filled on the current page. By day the colour is mixed with black (`--icp`). Icon and square are 3:1 or more (`NavMark.test.ts`). An entry under another one is 30 px, its square 18 px.
- The number beside an entry is what waits for me there: remarks and alerts (03 §4, "Counts in the menu"). It is plain and red.
- **More** is closed until somebody opens it, or is on one of its pages; its number is the sum. The list on a phone has no More.
- A page that is still being built has its entry in `STILL_TO_COME` (`web/src/lib/nav.ts`) and shows for nobody.
- The search window finds a page by its former name too ("KPIs" for Performance).

**The branches** (user decision, 28 Dec 2026) are entries of their own, each with its coloured square and icon (§1), in this order: **Kiganto Agency**, which opens and closes and has Social media (the content calendar), Performance ads, SEO and Influencers below it; **Kiganto Studio**; **Kiganto AI**; **Kiganto Tech**. The number of Kiganto Agency is the sum of its parts, which show their own. Who sees which entry is as before (04 §3). Every form, filter and report that offers a branch or a department has this order; the other departments follow by name.

**The page bar** (`PageBar`, in `above` of the page head) stands above the title of a list page: to the right who its remarks go to and **Remarks on this page** with the number of open ones; below it a red-tinted box with the open alerts of the page and of the records under it that the person may read, the worst first: four, the rest one press away. An alert somebody is on, or that sleeps, is not in it. The home has no such box.

**Back and forward** (`WayBack`, `lib/places.ts`; part of the frame, a page does nothing for it). Whoever goes back or forward stands where they were:
- **The same place:** the same record, tab, filters, order and open row (all in the address), the same height, and the focus on the row or link they came from. This also holds after a reload, after many pages (Next itself keeps the last three only) and after the page was read again meanwhile. Whoever scrolls or types ends it at once. A field does not get the focus back, because that opens the keyboard of a phone.
- **No old copy:** Next shows what it kept, at once. The live line then says the time of that copy, and the page is read again a few seconds later, not while somebody types on it. Text left in a form on another page does not hold the reading up, and stays.
- **Without a connection or a session** nothing is read: the copy stays with its true time, and the banner says what is missing. If there is no copy of the page before (a reading throws the others away), Back stays where it is; else the browser would replace the panel by its error page.
- **Whose places:** they are kept in this tab under the person's id. Somebody else who signs in there gets none of them, and a sign-out removes them. Of a pressed link only a number is kept, not its words; addresses are kept with their search.
- **A new page** starts at its top.
- **An open window closes first.** Back does with a window or menu what Escape does: it closes the one on top, keeps a draft, and stays on the page; the next Back leaves the page. In the Inbox on a phone Back leads from the chat to the list. A window that has an address of its own (`data-in-address`: approve a joiner, a setup request) goes with its address. A browser that does not allow a page to stop Back (an old one, or two Backs without a press in between) closes the window and goes back.
- **The way back in the page** (breadcrumbs and "Back to tasks", `BackLink`) leads to the list as it was left. If the list is the page before, it is the browser's Back, so the history does not grow.
- **Forms:** **Cancel** (`CancelLink`) on a page that is only a form leads to where it was opened from, for example the brand. After saving one sees the new record, and it takes the place of the form in the history (`openMade`): Back never leads to a form that was sent.
- Filters replace the address, so Back does not go through each letter of a search. Tabs, order, an open row and "Older entries" are steps of their own.
- Without the Navigation API (browsers from before 2026) Next's own way remains: the place, mostly, but not the focus, and Back leaves the page with an open window. The time of the copy, the reading after it and the lists as they were left are right there too.

**Breadcrumbs** stand above the page of a record only: the entry of the menu, as a link, and the record: its code, or what it is ("Site", "Details"). A page outside the menu has its own name there (Settings). A list has none: its title and the menu say where one is.

**Before somebody is in** (`SplitPage`): `/login` has the button on the left and on the right, in four steps, how the panel decides who one is; it never says whether an address is known. An account without a person sees the same frame with what happens next. Below 960 px the halves stand under each other.

**The Inbox** uses the whole content area, with no page bar and no page padding:
- the conversation list, 340 px, with the title, the counts and **Mark all read** on top and underlined tabs;
- the chat, filling the rest;
- the details panel, 290 px, on screens 1200 px and wider.

It is as tall as the window below the top bar. Only the list, the chat and the details scroll, each on its own (03 §4).

## 3. Global features

| Feature | Behaviour |
|---|---|
| ⌘K / Ctrl+K palette | Search brands, people, tasks (by key), leads and pages; actions by role: "New task" (who files tasks), "Write daily update" (not the Founder and the Business Head, who owe none), "New remark on this page" (where the page or its record takes one), "Go to inbox", "New joiner" (HR, Business Head, Founder) and "Keyboard shortcuts". Results respect RLS (server search RPC) |
| Thread badges | On every record row, card, tile and SOW line (03 §2) |
| Remarks on this page | Page bar button (§2), above the title: opens the page's own conversation and says who page remarks go to (03 §2) |
| Remarks list | Top bar button next to the bell: every conversation the person can see, unread first, with filters and Go to (03 §2) |
| Remark window | Every remark and alert opens as a chat in the middle of the screen; the page behind never moves; **Go to** opens the exact page and item (03 §2) |
| Deep links | `?thread=`, `?alert=`, `?tab=` and filter state in the URL, so every view is shareable |
| Saved views | A button on Tasks, Sales, Studio, Content calendar and Ads: save the filters of now under a name, open, rename, take away (the row is kept, `removed_at`). A Team Lead, the Business Head and the Founder can share one with their own department. A view keeps only the filters of its page (`components/views/model.ts`): never an open remark, and in the content calendar never the day |
| Freshness | Synced tiles show "as of 10:05" and turn amber when past the freshness limit |
| Keyboard | `?` shows the shortcuts; `G` then `I` inbox, `G` `H` home, `G` `B` brands; `C` remarks on the row in focus, or on the page; `N` new task (who files tasks). They never fire while somebody types, with a window or menu open, or with Ctrl, Alt or Meta. They can be switched off for the device in the `?` window and in Settings (WCAG 2.1.4). Alt+←, Alt+→ and the other keys of the browser are never taken; Backspace does nothing outside a field. Tabs and filters are links: Tab and Enter, no arrow keys. The list for users: `docs/training/keys.md` |
| Toasts | Saves, errors (with Retry), and high or critical notifications |
| Offline | A banner under the top bar says so; it moves the page down and covers nothing. A save that gets no answer keeps the form as it is and says that it may or may not have been saved. Pressing again adds nothing twice, or the form says to look first (§6). The same banner says when the session has ended, with a sign-in link that opens a new tab |
| Mobile | The menu becomes a bottom bar (Overview, Inbox, Tasks, Update, More); the remark window becomes a sheet at 90% height; tables become cards |
| PWA | Installable, with PNG icons of 192 and 512 px and a maskable one (`web/public/icons`; a plain K until Q-22). The push permission is asked after the first assigned remark or chat message, not on first visit |

## 4. Routes (App Router)

| Route | Page | Roles |
|---|---|---|
| `/login` | Google sign-in; domain error message | all |
| `/` | Role home (04 §2): the prototype's blocks in its order, each loading on its own; what it does not have stands last, one line each; every number opens its list | all |
| `/departments` | The departments of my scope: lead, open, overdue, blocked, the lead's last update, health (overdue and blocked together: 3 or more red, 1 or 2 amber); for up to four of them, and for a Team Lead, the people too | Founder, BH, DMH, Operations Head, TL |
| `/home/[tile]` | The records behind a number of the home: `?key=` one part of it (a severity, a stage, a unit), `?from=` a later page. 25 at a time, what waits longest first, with the total | whoever has the number |
| `/inbox` | Inbox: conversation list, chat and details, like a messenger, with the chats between people and **New chat** (03 §4); `?chat=<id>` opens one of them | all |
| `/brands` | Access requests for brands that wait for the reader (an employee asks here, by name or link); service catalogue with the number of brands that buy each; cross-sell matrix with Pitch, the pitch log and the billing rules (who sees them: docs/04 §3, note 24); a card for every brand: health, branches, AM, ads and posts, links, status, services, this month's delivery, alerts, badge. `?view=mine` (AM) the brands they manage, `?add=1` the form for a new brand, `#cross-sell` the matrix | scoped |
| `/brands/[slug]` | Brand page with five tabs and the parts under them, all as `?tab=`: `overview`; `scope` (with `work, content, ads, seo, influencers, studio, billing`); `competitors`; `budget`; `history` (with `reports`). `?line=` opens a line of the SOW in `scope`, `?issue=` a client issue, `?edit=links` (or the old `?tab=links`) the form of Quick access | scoped |
| `/sales` | Calls board, leads to assign (first for Sales Ops), proposals waiting for a reply with their follow-up, the month's invoices to send (who reads billing), growth plans, where clients drop (`sales_funnel`), billing rules check (who sees prices), **Every opportunity** as a table by stage or as a board (`?layout=board`), running onboardings. A click on a row opens it in place (`?open=<code>`): what is left to do, the move, calls, growth plan, SOW, remarks; the code leads to the deal | sales roles, AM, Finance reads |
| `/sales/[code]` | Opportunity: the line of its steps, then two columns. Left the work: stage, calls (C1/C2 forms), growth plan, proposals, pro forma, payment, **SOW** (`#sow` anchor kept from the prototype), contract, onboarding. Right the facts: amount, details, lead (on the left while it is one), stage history | sales roles, AM, Finance reads |
| `/tasks` | My tasks or team tasks (`?view=`; it opens on the team's, for an employee on their own), tabs Open, Overdue, Blocked, In review, Done, All with counts (`?show=`), search (`?q=`: task, ID, brand, person, department); a click opens the row in its place (`?open=<key>`: facts, blocker, brand links, status buttons, last 5 changes); New task as a card above the list (`?new=1`); board and table; `?brand=`, `?person=` (owner), `?sort=` a column, `-` before it for the other way. The old `?view=review` and `?finished=1` still work; `?tab=templates` recurring work: the department reads, its Team Lead and the Business Head add (`&open=new`), change (`&open=<id>`), switch off and on | all |
| `/tasks/[key]` | Task detail, with **Edit the task** for the people who may assign it | scoped |
| `/tasks/new` | New task; `?decision=<id>` a follow-up task of a decision | who files tasks (04 §3) |
| `/handoffs`, `/blockers` | Work between departments, and what stops work; both under Workspace, More in the menu and linked from `/tasks` | the roles of "Tasks and projects" (04 §3) |
| `/projects`, `/projects/[code]` | Projects (`?q=`, `?brand=`, `?person=` the owner, `?sort=`) with milestones; whoever may change one gets the forms here (step, details, members), for Kiganto AI and Kiganto Tech on its page under `/tech`. A closed project offers Request access (F17) | scoped |
| `/projects/new` | New project for every department that delivers work, with the five steps of Q-33 ticked | whoever may write a project (04 §3) |
| `/updates` | Daily update: one a day with two times, the reminder and the latest time (both from settings, F10). My form, with optional time per task or client; beside it my open tasks, my last 7 days and, for a Team Lead, who of the team is in today. Team view (TL and above): submitted, late or missing; HR sees the status only | all |
| `/updates/weekly` | Weekly department summary | TL and above |
| `/calendar` | A week as cards, one for each day with a meeting or somebody away: time, title, kind, people, Google Meet. A clash is a chip and a sentence; of a meeting the reader may not open it says only that the person is busy (`meeting_conflicts`). The Founder and the Business Head start on every meeting, everybody else on their own | all |
| `/agency/content` | **Social media**: this month planned against published for each brand, a short form, then the next 10 days as day cards with the next step of each post and what is late on top; month, week, list (`?view=`; a `?day=` without a view opens its month); `/[id]` one post; `/accounts` social accounts; `/checklists` QC checklists | Social, Studio, AM |
| `/agency/ads` | Today in numbers, a tile for each platform, one line a brand (`?open=<brand>` opens it below: links, accounts, spend of 14 days), then all accounts with the results of a period (`?period=`, `?platform=`, `?brand=`, `?show=`) | Ads, DMH, AM |
| `/agency/ads/meta`, `/agency/ads/google` | Every account of one platform today, its connection and what to do about it, the way into the platform; `?show=fix`, `sales` or `leads`, `?q=` brand or number | Ads, DMH, AM |
| `/agency/ads/[id]` | One account: limits, spend of 14 days, ads with **Ask Studio to replace**, results by period, campaigns, change log, tracking checks, settings | Ads, DMH, AM |
| `/agency/seo` | Websites (clicks with their change, keywords at target, priority issues, next action, Search Console and Google Analytics), keywords, issues (`?tab=`); `/sites/[id]` all numbers and the clicks of each day | SEO |
| `/agency/influencers` | Creators, the best first by the rule under the table (it orders, it gives no mark), sector with counts, **Log outreach** in the row; outreach, campaigns (`?tab=campaigns&brand=<id>` one brand's), usage rights | Influencer |
| `/studio` | Overview: output this month by service, ads to replace, packages by brand. `?tab=board`, or any filter in the address: the production board by stage and category | Studio, AM, DMH |
| `/ai` | Kiganto AI: its projects in numbers (waiting for approval, in build or UAT, live, their value for whoever reads it) and as a list, what waits for approval first, with the approval and the next step in the row; defects, releases, incidents, evaluations | AI |
| `/tech` | Kiganto Tech: the same lists of its own. A project, a record and the forms of both are under `/tech` (`?branch=ai` on a new one) | Tech |
| `/billing` | Invoices to send, unpaid, payments. The brand's `billing` tab also ends, pauses and reopens contracts, with what that changes, and corrects contracts without a deal | Finance, AM, Sales head |
| `/reports` | Client reports due and sent | AM, DMH |
| `/kpis` | **Performance**: everybody in my scope in one table, `?sort=`, `?department_of=`, `?open=<person>` unfolds the scorecard under the row; for whoever has nobody in scope their own scorecard. Scorecards: `?person=`, `?department=`, `?unit=`, `?company=1`; `?period=finished`; **Targets and weights** tab (`?tab=targets`). Score, average, trend and the rates they are made of only for the Founder, the Business Head and HR (docs/04 §3 note 25); for the others open and overdue tasks, today's update and the review | all, scoped; targets: Founder, BH, TL |
| `/kpis/[code]/[person, department, unit]/[id]`, `/kpis/[code]/company` | One KPI on one scorecard, for the latest or the last finished period (`?period=finished`): formula, inputs and who fills them, split, trend with its table, records counted, who set what. Without the scorecard it is one's own | scoped |
| `/people`, `/people/[id]` | **Employee master** (search takes effect by itself) with, for HR, whether the joining papers are in; beside it the headcount by unit and, for who decides them, the leave requests that wait; profile; HR tabs; **Reviews** tab (what I have to write, my own, how far everyone is; one review opens on the person's profile with `?tab=reviews&review=<id>`); **Joiners** tab and the New joiner side panel (`?joiner=<id>`, §8) | all; HR |
| `/people/holidays` | Holidays by year (`?year=`) and what a holiday changes; HR, BH and Founder add, change and remove, a passed one for 7 days after adding it | all; HR, BH, Founder |
| `/hiring` | Requisitions with how many people are at each step (screened counts as Sourced, submitted as Shortlisted, accepted as Offer) and the candidates under them, with their next step in the row when it asks for nothing; `?show=closed`; **Candidate board** (`?tab=candidates`, `&view=list`, `&view=out`, `&requisition=`); **Interviews** (`?tab=interviews`) | Talent, TL, HR, Founder, BH |
| `/decisions` | **Reviews and decisions**: tasks waiting for review (for who files tasks; rows open in place), the decision register (`?status=`, `?who=`) with the reasons under each title, **Mark decided** in the row for who it is asked of (`?decide=<id>`), and the form for who raises them | TL and above |
| `/handover`, `/handover?person=` | People whose work can be handed over; everything one person holds, bulk reassignment with a check (F24) | whoever manages people, HR, Founder, BH |
| `/settings` | My notifications, quiet hours, push, keyboard shortcuts on or off | all |
| `/settings/profile`, `/settings/calendar`, `/settings/access` | To read, for Get started: what the panel has about me and who changes it; whether Google Calendar is connected (the company does that once); my role, units, departments and grants | all |
| `/people/me` | Goes to my own page in People (`?tab=policies`: to where I acknowledge policies) | all |
| `/admin/*` | `settings`, `alert-rules`, `role-profiles`, `integrations`, `imports`, `sync-runs`, `audit`, `people-roles`, `roles` | Admin, Founder, BH; HR opens `role-profiles` and `people-roles` too; `roles` Founder and BH only |
| `/admin/roles` | Roles and visibility, only read: who sees and does what (the table of 04 §3 in plain words; `matrix.test.ts` fails when the two differ), and a card for each role with what it does, sees and may do, its overview, pages and KPIs | Founder, BH |
| `/admin/people-roles` | Access mapping: who never signed in, the rules of sign-in, and everybody with email, role, place, manager and status. A person's page changes role, place, manager and last day | Founder, BH, HR change; Admin read |
| `/admin/people-roles?view=leads` | Who leads what: every unit and department in use, who leads it, the last change, and what is wrong in words (nobody, left, does not fit). `&department=<id>` or `&unit=<id>` opens one: who could lead it, what follows the new lead and what stays with the former one | Founder, BH change; HR, Admin read |
| `/admin/settings` | Every key of `settings` by subject, read from the database: meaning, a field that fits, limits, what it affects, the last change and earlier ones. A key without words of its own shows under Other, with its description and fields made from its value | Admin, Founder, BH |
| `/admin/alert-rules` | Every rule: what it watches, whether it runs, on or off, severity, thresholds, a sentence saying who is told and when, open alerts, changes. `?rule=<code>` opens one | Admin, Founder, BH |
| `/admin/audit` | Read only: a table of when, who and what, newest first, 50 on a page; what is the sentence with its first change, and the other fields open under it. The search (`record`, `person`, `table`, `action`, `from`, `to`, days in India) is in the URL | Admin, Founder, BH |
| `/no-access` | Request access panel (F17) | all |

## 5. Key components

| Component | Notes |
|---|---|
| `ThreadBadge` | Props: `recordType`, `recordId`, `anchor`. Reads from the page's badge map context. Click → `openThread()`; never navigates. Behind a title it stands in a `BEHIND_TEXT` span with `follows`: right after the last word, and an empty one takes no room |
| `RemarkWindow` | Centred chat (Radix Dialog, 540 × max 700 px, light backdrop, page behind unchanged). One conversation per record: every thread's messages in time order, day separators, own messages on the right, thread header chips (type, status, owner, reply-by), quote line on replies to older threads. Composer replies to the newest open thread I am in; Reply on a bubble switches thread; New remark shows To, Type, Reply by, a note of who is told and how, and a live preview of their notification. Header: record icon, name, where it lives, **Go to** (closes, docks the chat minimised, navigates, scrolls to the anchor and outlines it), pin, close. Esc or the backdrop closes it and keeps the draft. Two variants share one component: `window` (centred, backdrop, pin) and `pane` (inside the Inbox: no backdrop or pin, a details toggle, a back arrow on phones) |
| `ChatView`, `ChatDetails`, `PeopleDialog` | A chat between people (03 §4), its details, and the window that picks people for a new chat, a group or a group that is there. The bubbles, the field and the forms are those of a remark (`MessageParts`, `MessageField`, `MessageTools`) |
| `InboxLayout` | Tabs Chats, Updates and Alerts. `/inbox`: three columns (list 340 px, chat, details 290 px from 1200 px wide). On a phone the list and the chat take turns, with a back arrow. The dock is hidden here |
| `ConversationList` | Chats and Updates tabs with unread counts; live search over names, people and messages; filter chips (All, Unread, Waiting for me, I raised, Overdue, KPIs) with counts; rows as in §1; `J`/`K`/`Enter`/`U`; the open row has `aria-current` |
| `ConversationDetails` | The record and Go to; each remark on it (status, type, who to whom, reply-by, first line), and clicking one sets the reply target; the people in the conversation; ⓘ toggles it and the choice is kept |
| `RemarksList` | Top bar button and centred list of every conversation the person can see: icon, name, where it lives, last message and author, time, unread count, status; filters All, Waiting for me, I raised, KPIs, Open; a row opens its `RemarkWindow` with a back arrow |
| `KpiRemarkButton` | Speech-bubble button in the corner of every KPI tile (a `ThreadBadge` with `recordType='kpi'`, `recordId` = scorecard owner, `anchor='kpi:<code>'`); count of open threads, red when unread; hidden until hover or focus when empty; always shown on touch |
| `MiniWindowDock` | Holds up to 3 pinned or Go-to-minimised remark chats docked at the bottom right; lives in the app layout so they stay open across page changes; each folds to a one-line title with an unread dot |
| `Composer` | Plain textarea with @mention popover (people who can see the record), type chips, owner and reply-by pickers, Enter sends |
| `AlertPopover` | The same centred window for an alert: title, detail, record, owner, who was told and who is next, timeline, actions (I'm on it, Snooze, Resolve, Hand over, Create task, Comment); 03 §5. `useAlerts().openAlert(id)` opens it; a strip uses `AlertLink`, a record row `AlertBadge` with `alertId` |
| `NotificationBell` | Pop window in the middle of the screen (440 px, light backdrop) with the latest 20; reason chips; clicking a line swaps the window to the remark, alert or approval itself, with a back arrow to the list. The page underneath does not move |
| `PageBar` | The row above the title of a list page (§2): `PageRemarksBar` and `PageAlerts`. One prop, `pageKey` (a key of `PAGES`). Server only |
| `AlertStrip` | The open alerts of a record on its page, or of a list (`PageAlerts`), highest first, in a red-tinted box: four (one on a phone, so the title stays near the top), and the rest behind "2 more alerts". Each names its brand or client and, for a task, the task. A line is a dot, the title, the detail with the severity in words, and **Open**. On a brand, ad account, task, project, deal, Studio item, post, client report and meeting. Pages that list records have the alert badge on each row and the box of the page bar on top |
| `Page`, `PageHead` | The stack of a page (36 px) and its top: title, the line that says what the page is for (required), the main button on the right, the page bar above. One h1 a page. A title that is plain text also ends the way back above the page ("Brands / Bloom Skincare", `PageName`) where the address holds only an id |
| `Figures`, `Figure` | The strip of numbers on top. Each links to the list it counts; red (`critical`) only above 0; null is "Not loaded", `words` says why there is no number (G-10). Compact amounts (₹4.2L) |
| `Section`, `Card` | A titled part: heading above, at most one small button on the right, then the card. `card={false}` when what is inside brings its own (Table, Figures, CardGrid, EmptyState) |
| `Table`, `Th`, `Td` | A table in its card. `num` puts a number to the right; `stack` with `l` on every `Td` makes each row a block on a phone. Below 1400 px heads may take two lines and columns stand closer |
| `Chip`, `Dot` | A word in a pill that is no database enum; `StatusChip` for those that are |
| `Bar`, `BarLine` | A share of the whole; the number always stands beside it in words |
| `pillClass()` | The look of tabs and quick filters |
| `Cols`, `CardGrid` | Two columns (3:2 or halves), one below 1024 px; equal cards beside each other, as a list |
| `FormCard`, `FormGrid` | A form on a card with its title, the fields in up to three columns |
| `FilterBar` | Search and filters of a list, in the address, working while one types; two or more choices behind "Filters (n)" |
| `LinkChips`, `PlatformMark` | The links of a brand with the mark of each platform, and "+ name" for the usual ones that are missing |
| `BarChart`, `StackedBarChart` | Bars from 0 with a gap for a day without a number, and the same numbers in a table. No chart library |
| `DataTable` | No component of its own: `Table`, or a plain table in a `ScrollRegion`, share one look (§1) with a badge column. `SortHead` sorts by a column head, the order in the URL (tasks, projects); `FilterSelect` is one choice of a filter form; `SavedViews` keeps them. Columns cannot be hidden |
| `TileSection` | One section of a home (`components/home`): its numbers, each a link to its list, and the first rows of one list. One call (`home_section`), which answers only the tiles of the person's role. A section of a module without data is left out; nothing waiting is said in words; a missing amount or reading is said beside the number, never added as 0. Words and sections per role are in `tiles.ts`, what is counted is in the database |
| `KpiTile` | As in the prototype: the name and how often it is looked at, the number in 30 px ("4 of 6" for a count out of a population), a 4 px bar for a percentage, below it what the number is made of and "Live", "Final" or "Data incomplete". A chip only for below or above target. Why there is no number is said in words: not measured yet, nothing due, could not be calculated, not shown to you. Several unlike numbers stand side by side. Thread badge in the corner (anchor `kpi:<code>`). Click → `KpiWindow` |
| `KpiWindow` | The centred window of a tile (640 px): actual, target and review; how it is measured; evidence source; where the number comes from, with its period, weight, trend, "can still change until ..." and the code; the way to its page |
| `ScorecardTiles` | The tiles of a scorecard, 1, 2 and 3 or 4 beside each other, and a dashed one with how many targets are agreed. `groups`: role and department under headings of their own |
| `KpiTrend` | Up to 12 periods as one line from 0, the target dashed, a gap where there is no number, a hollow dot for incomplete data; a table of the same numbers beside it. Plain SVG, no chart library |
| `StatusChip` | One component for every enum, with the colour of the dot and the label from one map |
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

- **Opening it:** People page, **+ New joiner**, or ⌘K then "New joiner". The panel opens on the right at 560 px, under the top bar. The People list stays visible on the left, so HR can see other joiners while working: from 1180 px on the page moves aside, and the Joiners table keeps its first three columns until the panel is closed. The URL gets `?joiner=<id>`, so HR can close it and come back later.
- **Saving:** every field saves as a draft by itself (`joiner_setups.draft`). Nothing reaches the new person until HR clicks **Create**.
- **Two people in one draft:** a save, Create and Cancel count only for the version the form was filled from. If somebody else changed the sheet, nothing is written; the panel says who and when, keeps what was typed and offers **Load the new values**. The approval window works the same way: a decision counts only for the version it showed, and a sheet that was changed or sent again takes its place to be read first. The database compares the version under the lock of the row (`create_joiner`, `decide_joiner_setup`).
- **Private details** are kept only in the open panel until Create. It stays as it is when the page reads itself again; closing or reloading it asks first.
- **On a phone** the panel takes the whole width under the top bar, over the bottom bar, with one step per screen.
- **Steps:** a tick stands on a step behind the one that is open when nothing red is left in it; on Private only while something is typed there, because it is not saved with the sheet. **Create** (with the first name, or **Send for approval**) stands in the foot of the last step, with the reason while it is off.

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

From then on the panel for that person shows a **progress view** instead of the form, with four figures on top (Google account, signed in, checklist, get started):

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
| Status | Draft, Waiting for approval, Created, Signed in, Set up |
| Checklist | e.g. 4/9 with the next item and its owner; for a draft "Step 3 of 7" |
| Get started | e.g. 2/7 |
| Approvals | Pending count, with the approver's name |
| 💬 | Thread badge |

Clicking a row opens the same side panel: the form for a draft, the progress view after Create.

**Bulk:** the first migration of existing staff uses `people.csv` (F25). Each imported row runs the same checks and `setup.apply_role()`, so imported people get the same steps and checklists. Imported staff who are already working get their joiner checklist marked "not applicable: existing employee".

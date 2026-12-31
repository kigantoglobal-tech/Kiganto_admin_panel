# Remarks, alerts and notifications

The goal: **every remark and every alert reaches the right person, and opens in one click exactly where it belongs, without digging.**

Three things, one pipeline:

- a **remark** is a short conversation a person starts on a record;
- an **alert** is raised by a rule when something is wrong;
- a **notification** is how either one reaches a person.

All three open in the same window in the middle of the screen, and share the same inbox and the same deep links. **Nobody is taken away from the page they are working on** to read or answer a remark or alert; they move only when they click **Go to**.

```mermaid
flowchart LR
  P[Person writes a remark] --> T[(threads + thread_messages)]
  R[Rule engine: pg_cron every 15 min] --> A[(alerts)]
  T --> N[fan_out: notify]
  A --> N
  N --> NT[(notifications, one row per recipient)]
  NT -->|Realtime| UI[Bell, toast, unread pills, inbox]
  NT -->|Edge function: dispatch| C{Channels}
  C --> WP[Web push]
  C --> EM[Email if still unread after 30 min, or now]
  C --> WA[WhatsApp: critical only, opt-in]
  C --> DG[09:00 digest]
```

---

## 1. Remarks (threads)

### Where a remark can live

A thread is attached to one of these:

| Anchor | Example | `record_type` | `anchor` |
|---|---|---|---|
| A record | Task KG-1091, brand Urban Threads, lead Orbit Electronics, invoice Dec 2026 | `task`, `brand`, `opportunity`, `invoice`, ... | null |
| An element on a record's page | The ROAS tile on Urban Threads, the SOW line "12 statics a month" | the record | `kpi:roas`, `sow_item:<id>` |
| A row in a list | A campaign row on the Ads page | the row's record | `row:<id>` |
| A whole page | "Sales pipeline this week" | `page` | null, with `page_key = 'sales'` |

`page_key` + `anchor` tell the UI exactly where to open the thread and what to highlight. `record_label` is stored so notifications read well even after a rename.

### Thread types

| Type | Use | Needs an owner and a reply-by | Default reply-by |
|---|---|---|---|
| Instruction | "Pause the Diwali set by 6 pm" | yes | end of next working day |
| Question | "Why did CPL jump yesterday?" | yes | end of next working day |
| Feedback | Creative or work feedback | yes | 2 working days |
| Decision | Asking someone to decide | yes | 2 working days |
| Escalation | Something is going wrong; managers are pulled in at once | yes | 4 working hours |
| Note | FYI, history for handover | no | none |

### Status flow

```mermaid
stateDiagram-v2
  [*] --> open
  open --> answered: owner replies
  answered --> open: raiser replies again
  open --> done_check: owner marks done
  answered --> done_check: owner marks done
  done_check --> resolved: raiser confirms (or 3 working days pass, a setting)
  done_check --> reopened: raiser says not done
  reopened --> done_check: owner marks done
  open --> resolved: raiser resolves
  answered --> resolved: raiser resolves
  open --> cancelled: raiser cancels
  resolved --> reopened: anyone in the thread reopens
```

Rules:

- **Overdue** is computed: `due_at < now()` and status is `open` or `reopened`. Replying moves it to `answered`, which stops the overdue clock. It is not resolved.
- **Who can resolve:** the raiser, or the record's owner's manager. ClickUp only lets the commenter or assignee resolve, and users report getting stuck with nobody able to close. We add the manager.
- **Auto-resolve:** `done_check` with no response from the raiser for `settings.remark_auto_resolve_working_days` (1 to 30, default 3) resolves, with a system message saying so and after how long.
- **Nothing is deleted.** An edit keeps `original_body`. Removing a message leaves "message removed" and the audit log keeps the text. What that means for the rest is under "Correcting and removing a message" below.
- **Note threads** never go overdue and never notify except on @mention.

### Correcting and removing a message

Under each of the person's own messages are **Edit** and **Remove**. Nobody changes somebody else's message, not even the Founder, and nobody changes a system line. There is no time limit, because a correction is never hidden.

| | Edit | Remove |
|---|---|---|
| What the others see | The new wording and **Edited**, live; a click on it shows what the message said first. The versions in between are in the audit log | "Message removed", live. Text, first wording and files are gone from the chat |
| Until when | While the remark is open. Once it is resolved or cancelled its messages stand as they were | At any time |
| The first message of a remark with an owner (what was asked) | Until somebody else has answered, or it was marked done. After that its wording stays: write a new message. If the owner had read it, a line in the chat says that the wording changed, and the remark is unread for them again | Only when the remark is cancelled or resolved, so nobody has a reply-by for nothing |
| A message a task or a decision was made from | Its wording stays: the task or decision carries it | Possible. The task or decision stays as it is |
| An answer | The remark stays answered | An answer that was taken back is no answer: the remark is open again, with its reply-by, unless the owner wrote another one. KPI EMP-06 does not count it either if it was gone before the reply-by. Closing by itself goes on when the raiser takes their objection back |
| Mentions | Somebody newly named is told, once, if they were not told of this message already, and only if they can see the record. Who is taken out keeps the notice they have | – |
| Files | Stay | Nobody else can open them any more, nor read their names, unless another message carries the same file |
| Notices, push and email | Notices in the inbox say the new wording, but only for who still reads the record: whoever lost it since keeps the words they were sent. Nobody is told that a message was edited | Notices in the inbox are over for everybody (no preview, not unread), also for who lost the record. What was not sent yet is not sent, and it is not in the digest. What went out before cannot be called back. Emails and pushes never hold the message, only who wrote on which record, and the link |
| Reactions | Those on a remark's first message are taken off: they were for the other wording | Not shown |
| Unread counts and search | A correction is no new message. Search finds the new wording only | Not counted, not found |

What is typed in an open edit stays when new messages come in, the connection is lost, the save fails or the chat is closed (a draft, as in §2). An edit that was opened before another correction of the same message does not write over it: the form shows both.

### Who is in a thread (participants)

| Role | Added when | Gets notified about |
|---|---|---|
| raiser | creates the thread | replies, done_check, reopen |
| assignee | assigned (default: the record owner) | everything |
| mentioned | @mentioned in any message | that message, then replies if they reply |
| watcher | clicks Watch, or replies once | replies (can mute) |

Managers are **not** added automatically. They come in only through escalation (§5) or an Escalation-type thread.

### Visibility

A person can read a thread if they can read its record (RLS on the record) **or** they are a participant. Exception: threads on restricted records (`person`, `people_private`, `performance_reviews`, `leave_requests`, `hr_requests`) never widen visibility. A mention of someone who cannot see the record is refused in the composer with "X can't see this record".

---

## 2. Opening a remark: one chat in the middle of the screen

### Remark badges everywhere

(Sketches in this doc use emoji as placeholders; the build uses lucide icons, see 09 §1.)

Every place that shows a record shows its remark badge:
- list rows, kanban cards and the brand header;
- **every KPI tile**: on the person's own Overview, on the Performance page and on department and unit scorecards;
- SOW lines, invoice rows, alert rows, calendar events and people cards.

```
 Urban Threads   ●  Active   ROAS 3.1x   [💬 3 •]
                                          │  │ └ dot: something unread for you
                                          │  └── open threads on this record
                                          └──── click: the record's chat opens in the middle of the screen
```

| Badge state | Meaning |
|---|---|
| Hidden | No threads (shown on hover or focus to people who may start one) |
| `💬 2` | 2 open threads, all read |
| `💬 2` in red | Something unread for you |
| `💬 2 !` | At least one is overdue or an escalation |

Clicking a badge **never navigates**. It opens that record's chat in the middle of the screen (below).

The badge counts come from one view, `thread_badges(record_type, record_id, anchor, open_count, unread_for_me, overdue)`. The page asks for all badges in one call (`rpc('thread_badges_for', {keys})`) and Realtime keeps them up to date. That avoids one query per row.

### The remark window: one conversation per record

A remark opens as a **chat in the middle of the screen**, over a light backdrop. The page behind does not move: the same scroll position, filters, open forms and half-typed text are there when it closes. The person only leaves the page if they click **Go to**.

```
            ┌───────────────────────────────── 540 px ──────────────────────────────────┐
            │ ‹  📊 Campaign launch adherence · Karan Mehta        [Go to KPI]  📌  ✕    │
            │       KPI on Karan Mehta's scorecard · Performance                          │
            ├──────────────────────────────────────────────────────────────────────────────┤
            │                              ( Yesterday )                                   │
            │ VJ  Vikram J. · Team Lead, Performance Ads                                   │
            │     [Open] [Question] to Karan Mehta · reply by today                        │
            │     Two Urban Threads campaigns went live a day late. What held them up?     │
            │ KM  Karan Mehta · Employee                                                   │
            │     Studio sent the creatives on Tuesday evening, so I launched next day.    │
            │                        ┌───────────────────────────────────────────────┐    │
            │                        │ Vikram, put the Studio handoff date on the    │ me │
            │                        │ launch checklist so we see this coming. 15:20 │    │
            │                        └───────────────────────────────────────────────┘    │
            │                               ( Today )                                      │
            │ VJ  Added. Kunal now confirms the handoff date when the brief goes in.       │
            ├──────────────────────────────────────────────────────────────────────────────┤
            │ ▌Replying to Vikram's question: Two Urban Threads…          [+ New remark]   │
            │ ( Message. Enter sends, Shift+Enter adds a line.                    )  (➤)  │
            │ Vikram and Karan are told when you send.                       [Resolve]     │
            └──────────────────────────────────────────────────────────────────────────────┘
```

| Property | Rule |
|---|---|
| Size and place | In the middle of the screen, 540 px wide and up to 700 px tall, over a light backdrop. On a phone it is a sheet at 90% of the screen height |
| One conversation | Every message on the record, from every thread and every person, in time order with day separators. The person's own messages are on the right in the accent colour. Everyone else's are on the left with name and role. A thread's first message shows its type, status, who it is for and the reply-by date. A reply to an older thread shows a one-line quote of it |
| Who reads and writes | Everyone who can open the record reads the whole conversation (RLS on the record, §1). Anyone who can open it can reply: they join the thread as a `watcher` and get later replies. Starting a new remark, with an owner and a reply-by, stays with the roles in §1 |
| Replying | The composer replies to the newest open thread the person is in. **Reply** on a bubble switches to that thread, shown in the bar above the composer. The line under the composer names who will be told |
| New remark | **New remark** swaps the composer for To, Type and Reply by, already filled (§3). It also shows who will be told, how, and a live preview of their notification (§2, Page remarks) |
| Go to | A header button named for the record: **Go to KPI**, Go to page, Go to brand, Go to task. It closes the window and keeps the chat minimised in the dock. Then it opens the page, scrolls to the exact element (the KPI tile, the row) and outlines it for 2 seconds. This is the only way the window navigates, and it only happens when clicked |
| Unread | Opening the window marks its notifications read. The badge, the bell and the Remarks button update at once (`thread_participants.last_read_at`). Unread messages above the ones that are loaded are named over the chat ("12 unread messages further up"), with a way there. A new message never moves someone who is reading further up: **New messages** brings them down |
| Pin | 📌 pins the chat to the dock at the bottom right. Up to 3 chats fit, each folds to a one-line title, and docked chats stay open across pages |
| Closing | `Esc`, ✕ or a click on the backdrop. A half-written message is kept as a draft |
| Accessibility | A `dialog` with the record's name as its label. Focus starts in the composer, and every bubble's Reply is a button. Contrast meets AA in day and night themes |

- **Short messages.** Plain text, @mentions, links and up to 3 attachments (link or upload, 25 MB). No rich text. A counter appears from 500 characters, with a soft limit of 1,000.
- **Reactions:** acknowledged, thumbs up, looking, on somebody else's message. One for each person: another choice replaces it, a second click takes it back. The names of who reacted stand under the message. A reaction counts as "seen" for the raiser but does **not** count as a reply for the overdue clock, and tells nobody. "Done" is no reaction: **Mark done** says it, and the raiser is asked to check.
- **Keyboard:** `C` opens the remarks of the row in focus, or of the page. `Esc` closes. `Enter` sends and `Shift+Enter` adds a new line. `Ctrl+Enter` sends and marks done. `P` pins the chat, when nobody is typing in it. `C` and `P` can be switched off (docs/09 §3).
- **Drafts** are kept per thread in local storage until sent.
- **Optimistic send.** The message appears at once and greys out if it fails, with a Retry button.
- **Live.** New messages arrive through Supabase Realtime: `postgres_changes` on `thread_messages`, filtered by the record's threads, which applies RLS. The typing indicator uses a private Broadcast channel `thread:<id>`. A docked chat shows a red count when a new message arrives.

### Remarks on a KPI

- **The button.** Every KPI tile has a speech-bubble button in its corner.
  - With open remarks it is always shown, with their count. The count turns red when something is unread for the person looking.
  - With no remarks it shows on hover or keyboard focus, to people who may start one. On touch screens it is always shown.
- **The tile.** Clicking the tile itself still opens "How it is measured"; only the button opens the KPI's chat.
- **How it is stored:**
  - `record_type = 'kpi'`;
  - `record_id` = whose scorecard it is: the person, or the department or unit for those scorecards;
  - `anchor = 'kpi:<code>'`;
  - `page_key` = the page the scorecard sits on.
- **Owner and visibility.** The owner defaults to the person whose KPI it is, or the department lead for a department scorecard. Visibility follows the scorecard: the person, their managers up the line, HR, Founder and Business Head. HR reads no remark on a KPI made of money, as it reads no such KPI (04 §3 note 9).
- **One conversation everywhere.** The same KPI has the same conversation wherever its tile appears: on the person's own Overview, and on the Performance page when their manager opens their scorecard.

### Remarks list (top bar)

- **The button.** A speech-bubble button next to the bell, showing how many conversations have something unread for the person.
- **The list.** It opens in the middle of the screen and lists every conversation the person can see, newest first. Each row shows:
  - an icon for the kind of record;
  - its name and where it lives (for example "KPI on Karan Mehta's scorecard · Performance");
  - the last message and who wrote it;
  - the time, the unread count and the status.
- **Filters:** All, Waiting for me, I raised, KPIs, Open. The "Remarks on this page" button covers one page.
- **Opening one.** A row opens its chat in the same window, with a back arrow to the list. **Go to** takes the person to the exact page and KPI.
- This is the overview from the top. The Inbox page (§4) keeps the full tables and the history.

### Page remarks: who gets them and what they see

A page remark is about the page as a whole ("Content calendar this week"), not one item on it. The "Remarks on this page" button in the page bar opens the page's own conversation.

- **Who gets it.** It goes to the page's owner unless the writer picks someone else (`settings.page_owners`):
  - the department lead, for a department page (Content calendar, Ads, SEO, Creators, Kiganto Studio, Kiganto AI, Kiganto Tech);
  - the Head of Sales, for the sales pipeline;
  - HR, for People and Performance;
  - Talent, for Hiring;
  - the Operations Head, for the work pages;
  - the Business Head, for Brands and for Departments;
  - the Founder, for Reviews and decisions, and for the Overview of the Founder and the Business Head.

  The page bar says this to people who can start remarks: "Remarks here go to Vikram J. unless you pick someone else".
- **What they see.**
  - At once: the bell count, a push on their phone (per their settings), and the conversation at the top of their Remarks list.
  - Opening it shows the chat in the middle of their screen, with a **Go to page** button.
  - On the page itself, the "Remarks on this page" button shows the count.
  - They reply in the chat, and everyone who can open the page sees the conversation.
- **Shown before sending.** The new-remark composer spells this out for the chosen person and shows a live preview of the notification line they will get. For an escalation it also names their manager.
- **Reviews and decisions** (`decisions`), **Departments** (`depts`) and **Projects** (`projects`) are read by whoever opens those pages (04 §2 and §3). What was written on the decisions page before 28 December 2026 has the key `reviews`: only the Founder and the Business Head read it, now on their Overview, and so are the remarks on a branch card and on a decision without a brand.
- **The Overview of everybody else has no page remarks.** It is another page for each role, with the person's own work on it, but a page has one conversation: what one person writes there would be read by the whole company. A remark about something on it starts from that task, brand or KPI.
- **For one item, use the item.** A remark about one KPI, brand, task or row starts from that item's badge, so the person lands right on it.

### Deep links

Deep links are for arriving from outside the panel: an email, a push notification or a copied link. Inside the panel, remarks and alerts open in the window in the middle of the current page.

Every thread and alert has a URL that opens the page and the item:

```
/kpis/<code>/person/<id>?thread=8f2c…     → that KPI on that scorecard, its chat open (also department, unit)
/ads?alert=1a9e…                          → Ads page, the account row outlined, alert window open
/tasks/KG-1091?thread=…&msg=…             → the task, the chat scrolled to that message
```

How it works:
1. The page loads normally, then reads `thread` or `alert` from the URL.
2. It fetches the thread's `anchor`, scrolls that element into view and outlines it for 2 seconds.
3. It opens the chat.

If the reader cannot see the record, they get the standard "No access: request it" panel (F17), never a blank page. The window itself offers **Request access** only when the address of the page names a brand or project that is closed to the reader. On any other page it does not say which record the remark is on, so it has no link.

---

## 3. Writing a remark fast

New thread composer (from a badge `+`, the `C` key or the rail):

1. **Pick a type chip.** Note is preselected. Picking any other type shows the owner and reply-by fields, already filled.
2. **Owner** defaults to the record owner: the task assignee, the brand's Account Manager, the ad account owner, the content item owner, the lead owner, the person whose KPI it is, or the page owner (`settings.page_owners`). Change it with `@`.
3. **Reply-by** defaults from the type (table above; the times are in `settings.remark_default_reply_by`, P4-T11), skipping holidays and the owner's non-working days.
4. **Priority** defaults to normal. High is one click. Escalation is always critical.
5. **Enter** sends. The new thread appears at once with its badge updated.

Turning a remark into work: **⋯ → Create task** makes a task with `source = 'remark'` and `source_ref = thread_id`, links it in the thread, and copies the owner and due date. A **Decision** thread can be promoted into `decisions` the same way.

---

## 4. Inbox, bell and toasts

### Bell (top bar)

- Shows a count of unseen notifications. Clicking it opens a window **in the middle of the screen** (440 px, light backdrop) with the latest 20 and a "Mark all seen" button. Esc or a click on the backdrop closes it.
- Each line shows: the actor's avatar, **reason chip** (Assigned · Mentioned · Reply · Alert · Escalated · Review · Access), title, record, how long ago, and a ✓ to mark it done.
- **Clicking a line opens the thread, alert or approval right there**, in the same window in the middle of the screen, with a back arrow to the list. The page underneath does not move. The person reads, replies or marks done and carries on. **Go to** takes them to the exact page and item if they want it.

### Inbox page `/inbox`: a messenger

The Inbox is a messenger, not a page of tables. Conversations are listed on the left, and the open one is a chat in the middle. On wide screens a details panel sits on the right. It uses the whole content area, with no page bar.

```
┌ Inbox  2 unread · 1 waiting for you [Mark all read] ┬ 📊 Campaign launch adherence · Karan Mehta [Go to KPI] ⓘ ┬ Details ───────────┐
│ [Chats 2]  [Updates 1]                               │                   ( Yesterday )                            │ 📊 Campaign launch… │
│ ( Search chats and messages )                        │ VJ Vikram J. · Team Lead, Performance Ads                  │ [Go to KPI]         │
│ [All 9] [Unread 2] [Waiting for me 1] [I raised 2]   │    [Open] [Question] to Karan · reply by today             │ Remarks here  1     │
│ [Overdue 2] [KPIs 2]                                 │    Two Urban Threads campaigns went live a day late…       │  [Open] [Question]  │
│ ──────────────────────────────────────────────────── │ KM Karan Mehta · Employee                                  │  Vikram to Karan    │
│▌📊 Campaign launch adherence · Kar…   09:45   (1)    │    Studio sent the creatives on Tuesday evening…           │ People  3           │
│    Vikram: Added. Kunal now confirms…                │                  ┌────────────────────────────────┐        │  VJ Vikram J.       │
│    [Open] KPI on Karan Mehta's scorecard             │                  │ Put the Studio handoff date on │  me    │  KM Karan Mehta     │
│ 💼 Aurum Jewels Studio package        10:30          │                  └────────────────────────────────┘        │  AK You             │
│    Meera: Retouching on the last catalogue…          │ ▌Replying to Vikram's question…           [+ New remark]   │                     │
│ …                                                    │ ( Message. Enter sends, Shift+Enter adds a line. )   (➤)   │                     │
└──────────────────────────────────────────────────────┴────────────────────────────────────────────────────────────┴─────────────────────┘
```

| Part | Rule |
|---|---|
| Conversation list (left, 340 px) | One row per record with remarks the person can see (RLS), and one per chat between people (below), unread first, then newest. A row shows the record icon, the name, the time of the last message, "Name: last message", the unread count, a status chip and where the record lives. The open row has the accent tint and a bar on its left edge |
| Chats, Updates and Alerts | **Alerts** holds what §5 says. **Chats** holds the remark conversations and the chats between people. **Updates** holds everything else: approvals, new joiners, Google Sheet updates and the alerts in the person's scope. Each tab shows its unread count. An update opens in the window in the middle of the screen (§2) |
| Search | Matches record names, people and message text as the person types |
| Filters | All, Unread, People, Waiting for me, I raised, Overdue and KPIs, each with a count. Resolved conversations stay in All, below the open ones |
| Chat (middle) | The same `RemarkWindow` as the centred window, as a pane. It shows every message from everyone, the person's own on the right, the composer pinned at the bottom, and **Go to** in the header. Opening a conversation marks it read and puts the cursor in the composer. A reply sent here updates the list preview at once |
| Details (right, 290 px) | Shown on screens 1200 px and wider; ⓘ hides or shows it, and the choice is kept. It shows the record and **Go to**, then each remark on it: status, type, who to whom, reply-by and its first line. Clicking a remark makes it the one the composer replies to. Then the people in the conversation, and a line saying everyone who can open the record can read and reply |
| Nothing open | "Pick a conversation", with a button "Show the 2 waiting for you" when something waits |
| Phone | The list fills the screen; opening a conversation shows the chat full screen with a back arrow |
| Dock | Docked mini windows are hidden on the Inbox, because every chat is in the list |

### Chats between people

Anybody can also write to a colleague directly, or to a group with a name (user decision, 31 Dec 2026, Q-51). This is not a remark: it is on no record, nobody owes an answer in it, and no rule, KPI, alert or digest looks at it. It has its own tables (`chats`, `chat_members`, `chat_messages`; migration `20261231020000_58_chats.sql`) and its own components (`web/src/components/chats`); the bubbles, the field and the forms are the remarks'.

| Part | Rule |
|---|---|
| Who reads a chat | Only the people who are in it now: not the Founder, not HR, not the Portal Admin. It is in no audit log, page search, export or digest. The chat says so: "Only the people in this chat can read it" |
| New chat | The button beside the title of the Inbox, and **Message** in the people directory. One person picked is a chat of two, more are a group, which needs a name (1 to 80 characters). Everybody who may sign in can be picked; who has left cannot |
| Chat of two | One for each pair, whoever starts it. Nobody is added to it: **Make a group** starts a new, empty group. In the other person's list it appears with the first message. When one of the two has left the company the other still reads it, and nobody can write in it |
| Group | 2 to 100 people. Whoever makes it is its owner: renames it, adds and removes people, makes somebody else the owner. A rename form that was opened before another rename does not write over it: it shows both names. A name needs something to see in it; marks that hide or turn the text around are taken out. Everybody can leave. When the owner leaves the group or the company, whoever has been in it longest follows. Each of these leaves a line in the chat |
| Coming and going | Somebody who is added reads everything that was written before; the window that adds them says so. Who left or was removed reads nothing of it any more, their own messages and the files neither. Who leaves the company loses all chats at once |
| Messages | As in a remark: Enter sends, up to 4,000 characters, up to 3 files, drafts, Retry, **Edit** (everyone sees Edited and the first wording) and **Remove** ("Message removed", its files no longer open). No time limit, no reactions. **Reply** quotes one message. `@` offers the people in the group |
| What was removed | Stays in the database (`removed_content`, G-02), where nobody who is signed in and no edge function reads it |
| In the list | The 300 chats with the newest messages, among the remarks, unread first, then newest; a chat with a message that did not arrive says "Not sent"; the filter **People** shows only them. "Waiting for me", "I raised" and "Overdue" are for remarks |
| Mute | A muted chat is not counted, does not come first and tells only of a mention |
| Notices | `chat_message` and `chat_mention`: who wrote and, for a group, its name, never what. In the panel and by push; never by email or WhatsApp, whatever is set, and never in the digest. A run of messages is one push until the chat was read. Each message tells a person once, also when a correction names them later. A cover gets none of them |
| Read | When the chat is open in a tab somebody looks at, up to its newest message. Nobody sees who has read or muted what |
| Live | The hint `chats` on `person:<id>` says "read again" and no more; no row of a chat goes over Realtime |
| Limits | 40 messages a minute and 30 new chats in 10 minutes for each person. Pushes about chats are counted apart from all others (§6, Send caps): 30 an hour from one person to one other, 60 an hour to one person, 600 an hour and 3,000 in 24 hours from one person |
| Link | `/inbox?chat=<id>&msg=<id>`. A chat of others and one that does not exist get the same words |

**Keys:**
- `J`/`K` move between conversations, and `Enter` opens one.
- `/` goes to search; `Esc` goes back to the list on a phone.
- `U` marks a conversation unread.
- In Updates: `E` marks an update done, and `H` snoozes it (1 hour, tomorrow 9:00, next Monday, custom). `G` then `H` goes home from here too: a key that follows `G` is not the Inbox's.

**Grouping:** repeated updates are grouped by `group_key`, so "Ravi and 2 others replied on Urban Threads · ROAS (5)" is one line.

### Toasts

A toast appears for `high` and `critical` notifications that arrive while the panel is open. It shows for 6 seconds with **Open** (opens the window in the middle of the screen, not a new page) and **Done**. There are no toasts in quiet hours, and none for my own actions.

### Counts in the menu

The sidebar, and the list of pages on a phone, show the unread count beside Inbox and, beside every other entry, how many remarks and alerts wait for me there (for example Performance ads 2, Sales pipeline 1):
- remarks "Waiting for me", as in the Inbox: I have to answer, or I raised it and its owner says it is done;
- alerts of the Alerts tab that are still open: mine, escalated to me, or of someone I cover.

A remark counts where it was written (`page_key`), an alert on the page it opens. One call answers the whole menu (`public.menu_counts()`, which runs as the person, so nothing is counted that they cannot open). It is read again at once when the unread count changes, on news of a remark or an alert, when the tab comes back and after the person's own action; else every 5 minutes. Nothing waiting, or not known, shows no number, never 0.

---

## 5. Alerts

### Lifecycle

```mermaid
stateDiagram-v2
  [*] --> open: rule condition true, no open episode for this dedupe_key
  open --> acknowledged: owner clicks I'm on it (note required)
  open --> snoozed: owner snoozes
  snoozed --> open: snooze ends and condition still true
  acknowledged --> open: 24 h after the first I'm on it of the episode and condition still true (a note or a later I'm on it does not reset the clock)
  open --> auto_resolved: condition false on next run
  acknowledged --> auto_resolved
  snoozed --> auto_resolved
  open --> resolved: manual resolve (only for rules marked manual_resolve)
  auto_resolved --> [*]
  resolved --> [*]
```

- **One episode per problem.** `dedupe_key` = rule code + record id, plus a period where the rule is per day or month (for example `invoice_not_sent:<brand>:2026-12`). A partial unique index allows only one open, acknowledged or snoozed alert per key, so re-runs update `last_seen_at` instead of spamming.
- **Escalation ladder** (`alert_rules.escalation`): level 0 is the owner, level 1 their manager (or Team Lead), level 2 the unit head (Digital Marketing Head or Operations Head), level 3 the Business Head and Founder. Each step has `after_hours`. Escalating adds the new person as a recipient and keeps the owner.
- **Snooze limits:** low and medium alerts can be snoozed for up to 7 days, high and critical for up to 24 hours. The cap is for the whole episode: every snooze of the alert counts against it (an unused part is given back when someone wakes the alert early), so renewing a snooze cannot push its end past what is left. An escalation cannot be snoozed below level 1: once escalated, only the Business Head, the Founder or someone the ladder reached may snooze it, never its owner or someone who handed it over.
- **"I'm on it"** pauses the ladder for 24 hours from the first time it was clicked in the episode. Neither a note nor a later "I'm on it" (for example after waking the alert) restarts that clock. Once escalated, only the Business Head, the Founder or someone the ladder reached may say "I'm on it", never its owner or someone who handed it over.
- **Severity rising during a snooze:** if a low or medium alert becomes high or critical while snoozed, its snooze is cut to what is left of the 24 hours high and critical alerts allow for the episode (it opens at once if nothing is left).
- **Auto-resolve** when the condition is false on the next run, with a system note "Cleared: spend back under cap". The owner is told only if the alert was high or critical.
- **Thresholds are data.** `alert_rules.params` (for example `{"days": 3}`) can be edited by the Founder or Business Head on `/admin/alert-rules`, within the limits of their unit (`alerts.param_limit`, P4-T11). Each change is audited. The same page changes the severity, the escalation steps (a sentence shows who would be told, and when, the people a rule tells by itself included), and switches a rule on or off; switching off a high or critical rule is asked once more, and its open alerts close at the next run.
- **Every alert can be discussed.** The alert window has its own thread (`record_type = 'alert'`), so "why is this red?" stays with the alert.

### The alert window

An alert opens in the same place as a remark: a window in the middle of the screen, over the page the person is on (P4-T12). It opens from a badge, a strip, the bell (inside its window, with a back arrow), a toast, the Inbox and any link with `?alert=<id>`. Esc, ✕ or the backdrop closes it, and the page is where it was.

- **It says:** the severity in words, what is wrong and since when, the record (its name and **Go to**, only for those who may open it), who has it now, who was told and when, who is told next and when, the task made from it, the other open alerts on the record, and everything that happened.
- **It offers** only what this person may do, as the database answers: **I'm on it** (with a note), **Snooze** (the times left within the limit), **Resolve** (only rules that need a person), **Hand over** (only to people in their reach who can open the record), **Create task**, **Comment** (the alert's own thread), and ending a snooze or an "I'm on it".
- **Two people at once.** An action is done only over the alert as the person saw it. If someone else acted, or the alert cleared itself meanwhile, nothing is done and the window shows how it is now; what was typed stays. It also stays when the form or the window is closed; the browser asks before it is lost with the page.
- **A task from an alert** is filled in from it, goes to the alert's owner or to the person making it, and is linked both ways (`tasks.source = 'alert'`, `alerts.task_id`). One per alert. Whoever reads the task must be able to read the alert, so only alerts on work records make one: tasks, projects, blockers, brands, client issues, deliverables, Studio, social and content items, ad accounts and ads. Alerts on money, deals, contracts, decisions, meetings, handoffs, people, access and setup make none, and the window says so. A new record type starts closed (`alerts.task_types()`). For a late remark the task is made from the remark itself (§3).
- **An alert about a remark** carries both ids in its link (`?thread=…&alert=…`): the alert opens, and its Go to opens the remark.
- An alert that is not shared with the reader, or no longer exists, gets the same plain message.
- **Who covers for whom** is named under "Told" only to those two, HR, the Founder and the Business Head. Someone covering gets an alert handed to them only if they can open its record, like anyone else.
- An alert window is not pinned to the dock; its comments are.

### Where alerts show

| Place | What |
|---|---|
| Top of a list page | The open alerts of the page and of the records under it, in the page bar (09 §2) |
| Top of a record page | Alert strip with the open alerts of that record: brand, ad account, task, project, deal, Studio item, post, client report, meeting |
| Record rows and cards | Red or amber left border plus a ⚠ badge. Click it to open the alert window in the middle of the screen |
| Overview | "Needs attention" list, mine first |
| Inbox, Alerts tab | Everything I own or that was escalated to me, also by a rule that tells me at once (the daily cap, ROAS), and the alerts of someone I cover; highest first (`/inbox?tab=alerts`) |
| Founder and Business Head home | Counts by unit and severity, oldest first |

The full rule list (47 rules) with owner, escalation, schedule and auto-clear condition is generated in [`03a-alert-rules.generated.md`](03a-alert-rules.generated.md) from `spec/spec.py`.

### How the engine runs

- **The rules are SQL functions** `alerts.rule_<code>()`, each returning `(dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path, link_query, brand_id, department_id)` for every record where the condition is true now.
- **`alerts.run(schedule)`** is called by pg_cron:
  - every 15 minutes: work, remarks, client issues and staleness;
  - hourly: ads and access requests;
  - daily: sales, billing, SEO and studio.
- **Alerts at once (Q-49).** The three schedules raise what comes from time passing. What somebody writes, in the panel, from a sheet or from a file, starts its rules within 5 seconds:
  - a trigger on every table a rule reads notes the name of the table, once in a transaction (`private.live_mark`); it never stops or delays the write;
  - `private.live_tick()` runs every 5 seconds and runs the rules that read those tables, each through `alerts.run`: one open episode per `dedupe_key`, closing and the ladder are the same;
  - which rule reads which table is one list, `alerts.rule_tables()`. **A new rule needs its lines there**: `alerts/15_live.test.sql` reads the text of the rules and names what is missing;
  - a rule that takes over half a second rests 20 times as long as it took. After a file of more than 50 rows the rules wait 30 seconds for the next file, 10 minutes at most.
- **A client's problem** raises `client_issue_raised` when it is written down: to whoever answers, the Business Head and the Founder, as serious as the issue and at least medium. When the answer is late, `client_issue_sla` takes its place without another message. Whoever wrote it down, and an owner who was told by the assignment, get no second message.
- **What `run` does:**
  1. opens new episodes;
  2. touches the ones still present;
  3. auto-resolves the ones gone;
  4. applies escalation;
  5. calls `notify()` for each new or escalated alert. The first message has the kind `alert_raised`, but for three rules that have one of their own: `remark_overdue`, `meeting_conflict` and `call_unclaimed` (`call_claim_needed`). These are emailed at once. If such an alert is critical it is `alert_raised`, which goes by WhatsApp too.
- **Each rule runs by itself.** One that fails changes nothing, its alerts stay as they are, and the other rules go on. An alert a rule returns without a record, severity, title or detail is left out. Both are written to the database log as a warning that names the rule and the error code, and returned under `failed`.
- **Rules that depend on synced data** (ads, social, SEO) run after the sync job that feeds them, so an alert is never raised on stale data. If the job a rule reads from is stale, the rule is skipped and `integration_stale` fires instead. Skipped means that nothing new is raised; an alert that is open already stays while the last figures that were read still say so, because "not read" is not "back to normal".
- **The ads rules** (P3-T04) look at accounts that were read at least once, are not archived, and whose brand has not left; the rules about money only at accounts in rupees.
  - They go by the last read of the account itself, not by the whole source: one account that cannot be read says nothing about the others, and must not silence their alerts. Only `creative_fatigue` also waits for the source.
  - `ad_spend_cap` opens at 85%, for each account and day of the account. At 100% another alert takes its place, so there is one alert at a time; its owner and the Digital Marketing Head are told at once. While an account is not read, 100% still takes the place of an open 85%, because a day's spend does not go down again.
  - `roas_below_floor` opens after one bad day. After two in a row another alert takes its place, and the Digital Marketing Head is told. A day that was not read does not count.
  - `ad_account_disconnected` reads the account's status, not its figures, so a stale source does not silence it: a refused token is what makes the source stale. The Portal Admin gets one alert for each connection, with a count and no brand.
  - `creative_fatigue` goes to the ads owner, then to their Team Lead. Studio gets the replacement brief as a handoff (F9), with the brand and a page its people can open.

---

## 6. Notifications and channels

### Fan-out

`notify(kind, record, actor, recipients[], reason)` is one Postgres function. It is called by triggers (assignment, message insert, review decision, access request) and by the alert engine. It:

1. drops the actor (you are never notified about your own action);
2. drops recipients who cannot see the record (one who loses it while an email or push about a remark still waits does not get that either) (for an alert notification: who cannot see the alert itself, so the people an escalation reached are told even when its record is restricted; they get the alert's own generic text and a link that opens the alert, `/inbox?alert=<id>`, never the record);
3. applies `group_key` so repeats collapse (same thread, within 10 minutes);
4. inserts one `notifications` row per recipient, with `link_path`, `link_query` and the reason;
5. sends the change through Realtime, which updates the bell, toasts and badges. Nothing else is needed for in-app delivery.

The **dispatch** edge function runs every minute (pg_cron calling `pg_net`), and at once for a new message of priority high or critical and for a new alert, at most every 10 seconds. It picks up notifications that need push, email or WhatsApp, applies preferences, quiet hours and delays, sends them, and stamps `push_sent_at`, `email_sent_at` or `whatsapp_sent_at`. It is idempotent: a stamped row is never sent twice.

### Tasks and decisions

| Kind | Who is told | When |
|---|---|---|
| `task_assigned` | the new assignee | a task is filed for them, handed to them, or leaves draft |
| `task_submitted` | the reviewer, else the department's lead, else whoever gave the task, else upwards as `task_review_waiting` goes, then the head of the unit and the Business Head. Only somebody with a login; from whoever gave the task on, only somebody who can approve it; never the person who handed it in | work is handed in; or somebody else has to review it while it waits (another reviewer, none any more, another department, or the checker may not decide any more after somebody changed role, department or left) |
| `task_returned` | the assignee, with the note | changes are asked for |
| `task_approved` | the assignee | the work is approved |
| `task_due_soon` | the assignee | 24 hours before the due time, once; again when the due time moves or the task changes hands. Not when the task was given, or left draft, less than 24 hours before: that message named the due time |
| `decision_needed` | the decider | a decision is raised for them, handed to them (also a deferred one), or opened again |

- **One message for many.** What one step does to several tasks is one message per person and kind ("gave you 12 tasks"), which names none of them and opens the list.
- **No message** for new recurring tasks (they are filed a week ahead; `task_due_soon` tells the day before), for an import, for whatever a job does, and for a hand-over, which sends one message of its own (F24).
- **Days and times** are written as on the pages: "Fri 5 Mar, 6:30 pm", with the year when it is another one.
- A message that cannot be written never stops the task or the decision. It is a warning in the database log.

### Deal amounts and SOWs

- `deal_amount` goes to the Business Head and the Founder only, when a deal first has an amount, when the amount changes or is taken out, when a change of services puts it below the minimum, and when the contract's fee or pricing, or until the deal is active its term, is not the approved one ([02 F4](02-system-design-flows.md)). It is a notification, never an alert or a remark, because those are read by everyone who can open the deal. Whoever made the change is not told about it. A remark that quotes the amount is read by everyone who can open the deal.
- `decision_needed` goes to the Business Head and the Founder at once when a SOW is sent for approval, but not to the one who sent it. Its text holds no amount.
- `sow_approval_waiting` (an alert, 3 days after the SOW was sent for approval) goes to the Business Head, then the Founder. Its text holds no amount.

### Leave and access requests

- `access_requested` and `decision_needed` go to whoever decides ([02 F17](02-system-design-flows.md)): the Team Lead (for leave the manager); while a Team Lead is away and nobody stands in, the Business Head and everybody in HR (user decision, 2026-12-27, Q-19). The first decision marks the message of the others done.
- When HR decided an access request in a Team Lead's place, `access_decided` also goes to the Team Lead and every Business Head, with who decided and until when, and the Team Lead's own message stays open. If the person is not in their team any more, they read only that HR decided a request they were asked about, and their message is closed.
- Nobody without a login is told anything. Whoever decides is asked in the hour after they first sign in, if the request still waits; if nobody in HR and no Business Head has a login, the Founder is asked too.
- `access_request_pending` has one owner, the Business Head in that time, and HR hears of it with them.
- No message names the client or project, or the kind of leave and its reason.

### What waits for the Founder alone

- `decision_needed` (high, cannot be muted) goes to the Founder when the Business Head makes somebody HR (Q-44), with a link to the request. The Business Head gets `access_decided` with the answer.
- `decision_needed` goes to the Founder when somebody sends a request about the Business Head (Q-45). It says only that there is one: no name and no text. HR and the Business Head get nothing.
- Both are under "Waiting for my decision" on the Founder's home, and not for somebody who covers for the Founder.

### Performance reviews

No notification, email or alert is sent for a performance review, and there are no remarks on one: people see theirs under Reviews on the People page. TODO(user question, 2026-12-26): a bell message to the person when a review is shared, and to the reviewer when one is due. It would never hold the text, the score or a KPI number. The audit log records that a review changed, never what it says.

### Default channels by kind

The table is generated in [`03a-alert-rules.generated.md`](03a-alert-rules.generated.md#notification-kinds-and-default-channels). The principles:

| Priority | In-app | Push | Email | WhatsApp |
|---|---|---|---|---|
| low | yes | no | digest only | no |
| normal | yes | yes | if still unread after 30 min (working hours) | no |
| high | yes | yes | if still unread after 30 min | no |
| critical | yes | yes, ignores quiet hours | at once | yes, if the person opted in |

- **Quiet hours** default to 21:00-08:00 IST, set per person. Push and email are held until the end of quiet hours, except critical items.
- **Digest at 09:00.** One email listing open assigned remarks, overdue items, alerts I own, reviews waiting, and replies I have not read (one line for each remark; each reply is listed in one digest only). It is skipped when there is nothing. It names only what its reader can open when it is made: a message about a record they lost is left out, and an alert about one is named by its rule only.
- **Before the first sign-in** there is no bell and no push. The reminder of the daily update, which has no email otherwise, then goes by email at once, on the first five working days only: the Google account may not exist, and then each one bounces (`delivery.plan`, `private.send_update_reminders`; user decision, 2026-12-27).
- **Muting:** a person can mute replies on a thread (**Mute** under the composer, for whoever is in a remark with an owner; an email that still waits is not sent then), or a notification kind. Kinds marked "cannot mute" (assigned, mention, escalation, overdue, decision needed, meeting conflict) can only move between channels; in-app stays on.
- **Email** is sent from the address chosen in Q-03, with a one-click link to the deep link. Replying by email is not supported in phase 1 (the email says so).
- **WhatsApp** uses the WhatsApp Cloud API with approved utility templates, only for critical items and only for people who opted in with their work phone. The client daily report also goes over WhatsApp to client contacts with `whatsapp_opt_in = true` (F15).

### Delivery guarantees

- **In-app is the record.** The other channels are copies and can fail without losing the notification.
- **Failed sends** retry 3 times with backoff, then get a `sync_runs` row with the error and show on the Admin page.
- **Push subscriptions** that return 404 or 410 are marked expired (`push_subscriptions.expired_at`) and never used again. They are not deleted (G-17).
- **Send caps** limit what goes out by push, email and WhatsApp. An item over a cap is not sent later; it stays in-app and is listed in the person's next digest ("held back").
  - Per recipient and actor, in a rolling hour: push 30, email 20, WhatsApp 5. One person's burst therefore never blocks what others send to the same recipient.
  - Critical items from a person use their own allowance instead: 5 an hour per recipient and actor.
  - Per recipient, from everyone together, in a rolling hour: push 60, email 40, WhatsApp 10. This is a safety ceiling for what people write. Critical items from a person are not held back by it.
  - Per actor, across all recipients: push 120, email 60, WhatsApp 10 an hour, and push 600, email 300, WhatsApp 30 in a rolling 24 hours.
  - Items with no actor (system kinds, the alert engine) have the same ceiling for themselves: what people write never uses it up, and items of priority high count only one another. System critical items are never rate-limited.
  - Escalations of one alert rule (and severity) send as one message per recipient, channel and hour: the newest, which says how many more there are ("3 more alerts of Task blocked too long"). The others wait their turn (state unchanged, at most an hour) and are never dropped while their alert is open and they are unread: when the newer one is read, done, over or failed, the older one goes out itself. One that a message counted is marked `told_together`; one whose alert is over by then is `cleared`. In the inbox each alert keeps its own line. An alert of severity critical is never grouped or held for this.
  - Escalations that still wait at the digest, or were only counted, are in the digest under "held back".
  - Chats between people have caps of their own (§4) and use up none of these, because one message in a group is a push to everybody in it.
  - Repeats in one group (one escalation thread, a run of replies) send once per channel per hour.
- **Held back in the digest.** A held-back item stays in the digest until a sent digest has listed it or the person reads it, however old it is. A Friday burst therefore reaches Monday's digest, or the first digest after a holiday or leave.
- **Failed for good, in the digest.** A message that failed on push, email or WhatsApp and went out on none of them is in the person's next digest too, under "held back", once, by the same rules (10 a digest, the newest first; a digest that failed lists them again); after an outage at most 50 are counted at a time and the rest follow. Not listed: one that a channel can still send, one that was read or done or is still snoozed, one the person has muted, an escalation whose alert is over, and anything older than 31 days, which stays in the inbox only.
- **The plan's daily limit for email.** What the email service allows in 24 hours is counted. Ordinary messages and digests stop at 80% of it, client reports at 90%, critical messages at 100%. The others wait, at most 48 hours, and go out when there is room; one that never got room is in the next digest. The Portal Admin gets an alert (docs/08, Email).
- **An email that came back** counts as failed, also when it was called sent before. The Portal Admin is told whose address it is; for a client's report the Account Manager is told.
- **Provider off.** A send that falls due while its channel has no live provider is recorded as `provider_off` and never sent later. A critical item first waits 30 minutes for the provider. Each run that meets this writes a failed `sync_runs` row (one per channel per hour) and logs a warning.

---

## 7. Acceptance tests (what "done" means)

The QA agent must automate each of these as a Playwright or pgTAP test before the phase is accepted.

| # | Test |
|---|---|
| N1 | Clicking a thread badge on a list row opens the record's chat in the middle of the screen, 540 px wide, over a light backdrop. The URL path, the scroll position and any typed form input are unchanged; Esc or the backdrop closes it; focus returns to the badge. |
| N2 | Opening `/brands/<slug>?thread=<id>` scrolls to the anchor, outlines it, and opens its chat. |
| N3 | A user who cannot see the record gets the request-access panel from a deep link, and the thread text is never sent to the browser. |
| N4 | Assigning a remark creates exactly one notification for the assignee, none for the actor; the bell updates within 2 seconds without reload. |
| N5 | Five replies within 10 minutes show as one grouped line in the inbox. |
| N6 | A thread past `due_at` shows a red badge; a reply moves it to answered and clears overdue. |
| N7 | Done-check then the working days of the setting (3) with no raiser action → resolved, with a system message. |
| N8 | A rule that stays true across 4 runs creates 1 alert, not 4; when false it auto-resolves. |
| N9 | Escalation adds the manager after the configured hours and keeps the owner. |
| N10 | High alert snooze is capped at 24 hours in the UI and the database. |
| N11 | Quiet hours hold a normal push; a critical push is sent immediately. |
| N12 | Email is sent for a normal notification only if it is still unread after the delay. |
| N13 | Mentioning someone without access is blocked in the composer with the reason. |
| N14 | Every page with records shows badges with correct counts (one RPC call per page, checked in the network log). |
| N15 | A pinned mini window stays open and live while the person moves to another page; up to 3 can be docked; a 4th asks to close one. |
| N16 | Clicking a notification in the bell, or Open on a toast, opens the chat on the current page without navigating; **Go to** then opens the exact page and item. |
| N17 | A half-written reply survives closing the chat and is restored when it opens again. |
| N18 | A record with two threads from three people shows every message in one chat in time order, with day separators; the viewer's own messages are on the right, everyone else's on the left with name and role. |
| N19 | The speech-bubble button on a KPI tile opens that KPI's chat (`record_type = 'kpi'`, `anchor = 'kpi:<code>'`); the same conversation shows on the person's Overview and on their scorecard in Performance; clicking the tile itself still opens How it is measured. |
| N20 | The Remarks list in the top bar shows every conversation the person can see and no others (checked against RLS); its filters work; **Go to KPI** closes the chat into the dock, opens the scorecard, scrolls to the tile and outlines it. |
| N21 | A page remark with no chosen person goes to the page owner from `settings.page_owners`; the composer names that person and previews their notification line; they get one bell notification and see it at the top of their Remarks list. |
| N22 | An employee who can open a record can reply in its chat and is added as a watcher; they cannot start a new remark with an owner and reply-by. |
| N23 | `/inbox` shows the conversation list beside the chat. Opening a conversation shows every message, marks it read and highlights its row. A reply sent there tells the other people and updates the row's preview. Search and every filter narrow the list. On a 390 px screen the list and the chat take turns, with a back arrow. |

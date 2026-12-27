# P5-T01 security review, web half, and the speed part of P5-T02

- Head reviewed: `37e237e3` (2026-12-27). The database (RLS, functions, grants, the two decisions of 27 December) is in `P5-T01-security-db.md`. While I worked, two migrations changed in this worktree (`20261227001100`, `20261227002000`). They are not mine and are not part of what I measured.
- I fixed nothing and committed nothing. The only file I leave is this report.
- Ways used: reading, a private database `kdb-sec2` (removed), one `pnpm build`, and `next start` on 127.0.0.1 against a stand-in Supabase (stopped, build output removed).

**Result.** Security: no High. One Medium that gives wrong data (M-1). Speed: one High (H-1): after some months of use, several main pages pass the 8 second limit of the hosted database and stop loading. Both need a fix before go-live.

## Findings: security and correctness

### M-1 (Medium, wrong data). A chat with more than 100 remarks, or 1,000 messages, loses its newest ones
- **Where:** `web/src/components/threads/data.ts:108` reads the remarks of a record with `order("created_at").limit(100)`: oldest first. Lines 117 to 121 read the messages oldest first with `limit(2000)`; the API gives at most 1,000 rows (`supabase/config.jsonc`, `max_rows`).
- **Steps:** a brand or a page gets its 101st remark. Everyone who opens the chat sees the 100 oldest. The new one is missing and nothing says so. Two remarks a week on one brand reach this in a year.
- **How I know:** from the code and the settings. I did not run it in a browser.
- **Fix:** read the newest first (`ascending: false`), turn the list round for display, and show "Older remarks are not shown" or a button when the limit is reached. Same for the messages, with a limit of at most 1,000. Always include the remark a link names. Add a test with 101 remarks.

### M-2 (Medium, before go-live). What the public repository shows
No keys, `.env` files or real client data were found. But anyone can read:

| Kind | Where |
|---|---|
| About 80 build, QA and security reports with High or Medium entries: weaknesses, steps to use them, and which are still open | `orchestration/reports/` (this report too) |
| An edited transcript of an internal discussion | `docs/sources/master-conversation-script.txt` |
| Internal roles, KPIs and way of working | `docs/sources/roles-kpis-workflows-blueprint.txt` |
| Price minimums and management decisions | `QUESTIONS.md`, `docs/02-system-design-flows.md`, `LOG.md` |
| A Supabase project reference (not a secret; it is in the web app too) | `.mcp.json` |
| The Windows account name of a developer in file paths | many reports |

- **Fix:** make the repository private before real data goes in (P5-T06 has GitHub Team for that). Until then keep new security reports out of it. History stays readable in copies made before.

### Low
| # | Where | What | Fix |
|---|---|---|---|
| L-1 | `.github/` | docs/07 §7 promises Dependabot and an audit in CI. Neither exists. | Add `dependabot.yml` and a `pnpm audit --prod` step |
| L-2 | `.github/workflows/*.yml`; `deploy-staging.yml:197` | Actions are pinned by tag. `supabase/setup-cli@v1` runs in the job that later holds the database password. `netlify-cli` has a fixed version, but its own dependencies are not locked, and it runs with the deploy token. | Pin by commit; install the CLI from a lockfile. Before `deploy-prod.yml` is written |
| L-3 | `scripts/staging-settings.mjs` | The settings check looks at `db_schema` but not at `max_rows`, although pages rely on 1,000. | Check it too |
| L-4 | `supabase/functions/attachment-check/handler.ts:76` | Reads the whole request body with no size limit. Only a signed-in person can send it. | Use the capped reader of `lead-intake` |
| L-5 | `_shared/http.ts:31`, `gmail.ts:45`, `gcal.ts:233` | These calls follow redirects; the sync connectors refuse them. The hosts are fixed or on a list. | `redirect: "error"` |
| L-6 | `people/_components/JoinersTable.data.ts` | Reads all checklist items of all joiners without paging. Above 1,000 items (about 66 joiners) the last ones are missing, so progress is wrong. The list itself keeps the 200 oldest. | Leave out joiners who finished; count in SQL |
| L-7 | `components/threads/data.ts:455` | "Raised by me" reads all own participations without a limit or order, so above 1,000 some are missing. | Filter `role = 'raiser'`, newest first |
| L-8 | `(auth)/login/messages.ts` | "Google sign-in could not start" shows the provider's own error text. | A fixed text |
| L-9 | Supabase Auth settings | A session never ends by itself; the cookie lives 400 days. Leaving and banning do end it at once. | Decide on an inactivity limit in P5-T06 (Pro plan) |
| L-10 | `web/package.json` | `react-hook-form`, `@hookform/resolvers` and `@tanstack/react-table` are not imported anywhere in `src`. | Remove |

### Notes
- `'unsafe-inline'` for scripts is the one loose part of the policy. The reason in docs/07 §7 holds: hashes and nonces do not fit the prerendered shells. If somebody could ever inject HTML, the policy would not stop an inline script. I found one `dangerouslySetInnerHTML`, with fixed text.
- `Cross-Origin-Opener-Policy: same-origin` is not sent. It costs nothing to add.
- `alerts.run` is one transaction: one rule that returns an empty `detail` stops all rules of that run. I saw it with a made-up brand (health red, no `health_since`), which triggers normally prevent. For the database reviewer.
- Still open from the P5-T01 row and not judged here: the hourly push ceiling per recipient, grouping of `alert_escalated`, and old audit values for the Founder.

## Speed (P5-T02)

**Volume:** 60 people, 46 brands (40 added), 30,040 tasks with 112,000 events, 14,000 daily updates, 7,000 remarks with 28,000 messages, 96,000 notifications, 12,000 alerts (600 open), 146,000 ad days, 21,200 posts, 3,800 studio items, 1,800 handoffs, 1,500 blockers, 1,000 deals, 480 invoices. Loaded with triggers off, then `analyze`.

**Limits of the numbers:** one Postgres container with 600 MB on this PC, no network, SQL written after the loaders and not sent through the API. Another reviewer's container ran at the same time. Real times will differ; the ratios will not.

### H-1 (High). Main pages pass the 8 second limit as the data grows
Many read policies call a check function once **per row** (`(select can_see_...(row))`). One call takes about 0.5 to 5 ms. Such a policy also runs before most other filters, so status filters and their indexes do not help. 57 tables have a policy of this form.

| Page | Founder | Others | Cause |
|---|---|---|---|
| Home, "My daily update" (everyone who owes one) | not measured | **8.2 s** employee, **8.8 s** HR | `daily_update_board` checks all 14,000 updates to find one day |
| `/updates` board and the home board tiles, 7 days | 1.0 s and 2.4 s | 5 to 7.6 s; tiles 9.9 s for the Operations Head, over 12 s for four roles | the same |
| `/inbox` and the Remarks list | 2.3 s | **14 s** Digital Marketing Head, **26 s** employee | all 7,000 remarks are checked before the newest 300 are taken |
| `/agency/content`, one month (1,600 posts) | 2.8 s | 5 to **7.9 s**; five roles ran over the test's limit | `can_see_content_item_row` per post |
| `/studio` board | **6.0 s** | **15 s** employee | the same kind |
| `/handoffs`, waiting | 0.2 s | **7.2 s** | the same kind |
| `/blockers`, open | 3.1 s | 5 to 6 s | the same kind |
| Inbox, Alerts tab (`my_alerts`, 600 open) | 0.1 s | 2.0 to 3.5 s | the same kind |

- **When:** on these numbers the Inbox passes 8 seconds at about 2,000 to 4,000 remarks, and the daily update tile at about 14,000 updates. That is months, not years. Such a query also holds a database connection the whole time; if everyone opens home in the morning, other pages wait too.
- **Fix, smallest first:**
  1. `daily_update_board` (`20261223175000_07_updates.sql:464`): work out the allowed people once, and read only the days asked for (`work_date between p_from and p_to`). I tried this shape: **27 to 31 ms** for a team lead and an employee, 2.5 ms for HR.
  2. `threads`: an index on `(last_message_at desc nulls last)`. Tried: the Founder's list goes from 2.3 s to 0.1 s. For the others the policy must change too.
  3. Policies of `threads`, `thread_messages`, `content_items`, `studio_items`, `handoffs`, `blockers`, `alerts`, `daily_updates`: compare with a set worked out once per query, as `tasks_select` does (`brand_id in (select private.reach_delivery_brands())`). Tasks show that it works: 4 to 24 ms with 30,000 rows.
  4. Put these pages into `supabase/perf` with this volume. Today it covers tasks and search only.
- These are policy changes: they need the full access tests.

### What meets its target
| Measure (docs/07 §10) | Target | Measured |
|---|---|---|
| KPI compute at night | under 10 min | **16 s** (117 KPIs, 1,254 rows, no failures) |
| `alerts.run`, 15 minutes, 1,937 open alerts | alert within 15 min | **1.1 s**; hourly rules 1.4 s; first hourly run with 1,145 new alerts 4.8 s |
| Badges per page | 1 call | 1 call; 51 to 68 ms for 200 records |
| Task lists | none | 0.5 to 24 ms |
| Brand list | none | under 3 ms; its services line 66 to 470 ms |
| Brand page alerts | none | 1 to 77 ms; History tab alerts 22 ms to 1.5 s |
| Own scorecard, search | none | 20 to 33 ms; 26 to 69 ms |
| Notifications list and count | none | under 7 ms |

First load under 2.5 s, remark window under 300 ms and delivery under 2 s need a real address: Lighthouse and Realtime are left for staging. The database part of a brand chat with 58 remarks is about 230 ms for the Founder, and then one call per remark follows (next point), so 300 ms is not likely there.

### Smaller points
- **S-1 (Low):** `components/threads/data.ts:156` asks `thread_rights` once per remark: 58 calls for a brand with 58 remarks, at most 100. One function for a list of ids would do.
- **S-2 (Low):** opening a chat makes four to five steps one after another (remarks, messages and participants, names, rights, mark read).
- **S-3 (Low):** `alert_badges_for` takes 250 to 530 ms for 200 records for people below the Founder.
- Pages do not read far more than they show: lists have limits (100 to 1,000) and say when they are cut, apart from M-1, L-6 and L-7. Home sections load side by side and stream.

### What reaches the browser
- **Every signed-in page loads 418 to 445 kB of JavaScript (compressed), 1.4 MB unpacked.** `/login` has 267 kB. The heaviest are `/people` 445, `/brands/x` 441, `/people/[id]` 434, `/sales/[code]` 433.
- Pages differ by about 30 kB only: the weight is the shell. React DOM 70 kB, Supabase 68, own shell code and Base UI 44, zod 30, CSS 11. No chart, table or editor package is loaded.
- Nothing is loaded on demand (`next/dynamic` is not used). First candidates: the remark window with its composer, the alert window, the command palette, the bell panel. zod is on every page through `components/layout/search-results.ts` (command palette).
- The ten largest client files are all forms or windows with state, so none can simply move to the server: JoinerSetupPanel (56 kB of source, best split by step), Composer, Conversation, ImportsWorkspace, InboxLayout, ads forms, PeopleForms, HiringForms, AlertView, RoleProfileEditor.

## Checked and found right

1. **Who is asked first.** 88 pages and 46 `"use server"` files; the repository's own syntax-tree test passes. I also ran the built app:
   - 87 page addresses as six kinds of person (nobody linked, employee, Founder, HR, Finance, Portal Admin): no server error, and no page showed the text of a database error, although the stand-in answered every function call with one.
   - All 233 server functions, called with an empty argument list: from another origin refused and nothing called; without a session sent to `/login`; with a session but no person, no write.
2. **Hidden fields.** I read about 30 of the 46 action files in full or nearly so, and the rest by pattern (queries, error texts, redirects). Values go through schemas with named fields. The writer's own id (raised by, reviewed by, changed by) comes from the session, not the form. Everything runs as the signed-in person; no service key in `web/`.
3. **Error texts.** Database text is shown only when it is one of the panel's own sentences; logs hold codes.
4. **Redirects and links.** `next` refuses other hosts, `//`, backslashes and control characters. All redirects after an action are to fixed paths. Stored addresses open only as http(s), on several pages https only. Text in `.or()` filters is a checked id, date or cleaned search word.
5. **Props.** I read the declared props of the client components in 62 files. They get named fields. Private details load for HR only, creator contacts and candidate emails only for the roles allowed. `HealthForm` gets the whole brand row, which its reader may read anyway. Whatever a page passes was read as that person, so the browser never gets more than the database already gives them.
6. **Caching.** No `use cache`, `unstable_cache` or cache tags. Every page answered `private, no-cache, no-store`; redirects `private, no-store`. No person's name in the shells or on `/login`.
7. **Sign-in.** Google only on staging: the email, phone and anonymous providers are pinned off, and the hook decides who. The test sign-in needs a switch, a local Supabase address and no host signal; it answered 404 with the switch off. Sign-out is POST only and refuses other origins (403). The person is looked up on every request, so leaving or a ban counts at once. Cookies are `SameSite=Lax` and always `Secure` on a host; not `httpOnly`, as accepted before.
8. **Headers.** Present on pages, redirects, 404, 403, 405, `/sw.js`, the icon and the image route. Only Next's own 308 for `//host/` has none, and it stays on the site. `/_next/image` refuses outside addresses. Realtime and uploads use the one Supabase host the policy names. On Netlify the proxy's own answers may lack the headers; the smoke check warns. I did not open the pages in a browser; `a11y.spec.ts` listens for policy violations in CI.
9. **Service worker.** Push only, no cache, opens only paths of this site.
10. **Edge functions (13).**

    | Functions | verify_jwt | Asks for |
    |---|---|---|
    | import, attachment-check | on | the person's token, checked again in the database |
    | dispatch, digest, sync-calendar, sync-meta, sync-google-ads, sync-seo, sync-social, daily-client-report | off | a signature over time and function name, good for 60 s |
    | revoke-sessions | off | the same signature, or a token of HR, Founder or Business Head |
    | lead-intake | off | website: signature over time and body, 5 min, one lead per delivery id; Meta: app secret over the body, own pages only |
    | whatsapp-webhook | off | Meta's app secret over the raw body |

    Missing or short secrets refuse everyone. Secrets are compared in constant time. The public routes and import have size limits, outside calls have time limits, and the syncs may only call listed hosts. Logs hold counts and codes. Tokens come from Vault or the environment. There is no Gmail or calendar webhook.
11. **CI.** `pull_request`, never `pull_request_target`; `contents: read`; credentials not kept after checkout; staging secrets only in the `staging` environment, per step, after CI; the deploy token is taken out before the build. Both scripts that change staging check first that the target is staging.
12. **Build.** No source maps, no secret key in the browser code (the one hit is a prefix check inside supabase-js).
13. **Tests run:** 28 web test files, 577 tests passed (`src/lib`, client and server split, links, theme, attachments, push); `node --test scripts/`: 52 passed.

## Not done
- `pnpm audit`: it calls an outside service. The coordinator's run on `75b58a02` had 0 known weaknesses, and `package.json` and the lockfile have not changed since.
- Lighthouse, Realtime delivery, a real browser, Netlify's own answers: need staging. Edge functions were read, not run.
- Production does not exist yet: its settings, workflow and host are P5-T06.

FAIL

---

# Second look: the web fixes (2026-12-27)

Branch `p5-webfix`, commit `f269378e`. H-1 (speed) is not part of this verdict; it stays open and is worked on elsewhere. M-2 (the public repository) also stays open, for go-live.

**Result:** M-1 is fixed, and so are L-1 to L-8 and L-10. No High or Medium is left in what I checked. Four small points are new or remain (R-1 to R-4). **R-1 is one of the things this check was asked to confirm, and it does not hold.**

How I checked M-1: a throwaway test with the real chat and loaders on the branch's stand-in API, removed afterwards. No real browser and no real database.

## 1. The long chat

| Case | What happened |
|---|---|
| 150 remarks, 1,300 messages | Opens at the newest message, 200 shown, with "Show older messages" |
| Link to an old message (the 40th) | Opens on it, and everything after it is there (1,261 messages) |
| Link to message 40 of 5,600 | Opens at the end with 5,000 messages loaded; nothing says that the message was not reached (R-3) |
| Link to a remark one may not read | Opens the end of this chat; nothing about the other remark is shown |
| Somebody writes after "Show older messages" was used | The reader stays where they are; counted as one new message (the branch's own test) |
| Somebody writes while one has only scrolled up, or came by a link | The reader is moved (R-2) |
| Dock count | Loading the chat counts nothing as new |
| Badge | All 150 remarks are marked read, in calls of at most 200 (R-1) |

### Low
- **R-1. Read without a word.** Opening the chat marks every remark read, also when only the newest 200 of 1,300 messages were loaded. The button says that there are older messages, but not that some of them were unread. Somebody back from leave can miss a mention: the badge and the notification are gone. I rate it Low because docs/03 says that opening a chat marks it read, and nothing is lost: the messages can be read. **Fix:** before marking, compare `last_read_at` with the first loaded message and show "There are unread messages further up" beside the button.
- **R-2. Pulled away while reading.** `Conversation.tsx`, the layout effect: the reader is kept in place only after "Show older messages" was used. Scrolled up 150 lines inside the first 200: a new message moves them to the end. Opened by a link and read on for 300 lines: a new message moves them back to the linked one. The old version did this too, but long chats make it matter more. **Fix:** keep the place whenever the reader is not near the end, except at the first drawing and after their own message.
- **R-3. A link beyond 5,000 messages.** The chat loads and draws 5,000 messages, opens at the end and says nothing. After that every new message reads all 5,000 again, in five calls. **Fix:** when the link is not reached, keep the newest 200 and say "This message is too far back to open here".
- **R-4. New with this change.** A second link to another message of the same remark, while its window is open, no longer moves the chat: the link is read only once, and the window's key holds the remark but not the message. **Fix:** add the message id to the key in `RemarkWindow.tsx`.

## 2. Reading everything (`read-all.ts`)
- **It ends.** Each part adds 1,000 rows or is the last one. It stops at 20,000 rows (5,000 for messages). A part that fails gives no answer instead of a short one.
- **Rows twice or missing.** Every use has an order without ties. Messages are read newest first, so a new one can move the parts; repeated rows are taken out by id. Remarks are ordered by last activity: above 1,000 remarks on one record, one that gets a message between two parts can be missing until the next read. The other lists could only be wrong if a row is added or removed in the middle between two parts, above 1,000 rows. I accept that.
- **Too much?** The largest realistic reads are policy acknowledgements and the deals for the calendar, one or two parts each. Apart from the joiners, the pages do not say so if 20,000 is ever reached. That is far away.
- **It depends on `max_rows` being 1,000.** With a lower value lists would be cut silently. The staging check now fails on any other value (L-3).
- `last message of each remark` in the Remarks list is now asked for per remark. This is right, and CI's browser tests passed with it.

## 3. The Low points
| Point | State |
|---|---|
| L-1 | Dependabot file and the audit step are there; the audit ran in the green CI run |
| L-2 | All seven actions: I read the tags with `gh api`, and each commit is the named release (checkout 5.1.0, setup-node 5.0.0, setup-python 6.3.0, upload-artifact 4.6.2, setup-deno 2.0.5, pnpm 4.3.0, supabase 1.7.3). A test refuses tags. The Netlify CLI's own packages are fixed by date, not by checksum; its first real run is the next staging deploy |
| L-3, L-4, L-5 | Right: `max_rows` is checked; the body is capped at 4 KB with a 413; redirects are refused in `http.ts`, `gmail.ts` and `gcal.ts` |
| L-6 | Fixed, see 4 |
| L-7 | Right: asked by role and for exactly the remarks shown |
| L-8 | Right: a fixed text |
| L-9 | Open for go-live, as agreed |
| L-10 | Right: the three packages are gone from `package.json`, the lockfile and the code |
| Cross-Origin-Opener-Policy | `same-origin`, also in the smoke check. Sign-in is a redirect in the same window, and a test refuses `window.open`. Not tried with the real Google |

`deploy-prod.yml` on the docs branch still uses tags. The new test fails there until the lines in `P5-webfix-build.md` are changed.

## 4. Joiners who finished leave the tab after 30 days
I found nothing that still needs them there.
- They leave only when they are set up, no checklist item is open, no approval waits and the first day was over 30 days ago. If an item is opened again, they come back. Without a first day they stay.
- The tab says how many left and that they are in the Directory.
- Links from alerts, notifications and remarks (`/people?joiner=<id>`) still open the sheet: it is read on its own, not from the list.
- The home numbers for HR are counted in the database and do not use this list. Somebody whose status is still "onboarding" stays in "Being onboarded" on HR's home, also after leaving the tab.

## Tests
- Web: 33 files, 351 tests passed (chat, notifications, long lists, joiners, sign-in, headers, tasks page, brand loaders). `node --test scripts/`: 58 passed.
- GitHub CI for this commit: success. I did not run the whole web suite or the edge function tests here.

PASS

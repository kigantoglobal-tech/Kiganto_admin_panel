# P5-webfix build report (P5-T01 fixes, web half)

Branch p5-webfix, from 37e237e3. Nothing committed. No migration, and none is needed. No new dependency, three removed. **Not run:** the build, the browser tests, anything on a database or in real Deno, `pnpm audit`, and the Netlify install line. Only GitHub can show those.

## Points

| Point | State |
|---|---|
| M-1 long chats | Done, below |
| L-1 Dependabot, audit | `.github/dependabot.yml` (web and actions, Mondays, grouped, 3 and 2 open at once). `pnpm audit --prod --audit-level high` is the last step of the web job and also runs after a failure |
| L-2 pins | Every action in ci.yml and deploy-staging.yml is a commit with its release behind it, read from the tags with `gh api`. Supabase CLI 3.7.0 was already fixed. Netlify CLI, below |
| L-3 max_rows | `staging-settings.mjs check` fails unless it is 1,000. The test compares it with config.jsonc and with the app's own constant |
| L-4 capped reader | `readBody` moved from lead-intake to `_shared/http.ts`; attachment-check reads at most 4 KB and answers 413 |
| L-5 redirects | `redirect: "error"` in http.ts, gmail.ts and gcal.ts. A redirect now counts as a network fault and is tried again |
| L-6 joiners | Every row is read, in parts. Left out: set up, nothing open, no approval waiting, first day over 30 days ago. The tab says how many. **30 days is my choice** (`FINISHED_DAYS`) |
| L-7 raised by me | Asked with `role = 'raiser'` for exactly the remarks in the list. Before, being a watcher also counted as raised |
| L-8 login text | "Google sign-in could not start. Try again. If it keeps failing, contact IT." |
| L-9 | Left for go-live |
| L-10 packages | Removed, lockfile too. pnpm could not resolve offline, so a script took the entries out (7 packages, 161 lines, none added). A frozen offline install of the result in a scratch copy worked |
| Cross-Origin-Opener-Policy | `same-origin`, also in the smoke check. Sign-in is a redirect in the same window. No source file uses `window.open`, `window.opener` or `skipBrowserRedirect`; a test keeps it so. Checked in the source only, not in a browser |

docs/07 and docs/09 follow (headers, dependencies, forms and tables without the removed packages).

### M-1

- All remarks of the record are read, and the newest 200 messages. "Show older messages" adds 200 and keeps the line that is being read in place.
- Reading again (realtime, sending) keeps the older ones on the screen. A new message does not pull someone away who is reading old ones; at the end of the chat it follows as before.
- A link to an old message, or to a remark whose messages are all older, reads the chat back to it, up to 5,000 messages. Beyond that the chat opens at its end.
- Every remark is marked read, 200 ids a call (before: the first 200 only). The dock does not count older messages as new.
- `thread_rights` is asked for the ten newest remarks and the one being answered, not for each (note S-1 of the review).
- Remarks list and Inbox: the newest 300 remarks, with a line when there are more. Each remark's last message is now its own: before, a busy remark could leave others at "No messages yet", and so were all after the first 150. The top bar's count reads all unread.
- An open chat with a very long history that was read far back is read again in full at each change. Fine for hundreds, slow for thousands.

### The Netlify CLI

The npm package has no lockfile of its own, and making one needs the registry. Instead npm gets `--before` with the day after that release (published 2026-12-21), so its own packages resolve to the same versions each time. This fixes versions, not checksums. The date moves with the version. **First run is on GitHub.**

## deploy-prod.yml in p5-docs (not edited)

`scripts/workflows.test.mjs` fails on that file as soon as the branches meet, until these lines are changed:

| Lines | Change |
|---|---|
| 67, 113, 252 | `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5.1.0` |
| 70, 116, 255 | `actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444 # v5.0.0` |
| 119 | `supabase/setup-cli@1dedf2c611547ede7232d26866dd3c56ab903bbb # v1.7.3` |
| 201 | `pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4.3.0` |
| after 46 | `NETLIFY_CLI_BEFORE: "2026-12-22T00:00:00Z"` |
| 207 | `npm install --global --before="$NETLIFY_CLI_BEFORE" "netlify-cli@${NETLIFY_CLI_VERSION}"` |
| 206 | The same for the Vercel CLI, with its own date. I found no `vercel@69.10.0` tag or release on GitHub (404), so check that version first |

## Loaders with a limit on a rising order, or on none

I listed 248 reads in `web/src` with a script and read the ones with such a limit, and those with no limit. Reads through `rpc()` are not in it.

**Wrong, fixed**

| Where | What was lost |
|---|---|
| threads: conversation, Remarks list, raised, top bar count | See M-1 |
| people: Joiners | Newest joiners, last checklist items |
| people: policies in the joiner form | Limit 500 over all acknowledgements: a policy could be missing |
| brands: task events of the client page | Newest events, above 1,000 (it asked for 2,000) |
| brands: services and closed contracts of the list | Any above 1,000, in no order: an ended service could look live |
| tasks: events of one task | Newest, above 500 |
| tasks: list with closed ones | Showed the 200 oldest. Now the 200 due last, and both lists say when they are cut |
| projects: list; tasks of a project; tech: project choices | Newest projects above 500, last tasks above 200 |
| calendar: deals to link | End of the alphabet above 500 |
| influencers: creators of a campaign | Newest above 500 |
| notifications: message search | 300 in no order, now the newest 300 |

**Cut on purpose, and the page says so:** content posts, studio, blockers, handoffs, decisions, meetings, billing, sales routing and pipeline, SEO, influencers, tech lists, directory, issues, competitors, home.

**Left, cut without a word, unlikely to be reached**

- tasks a blocker can be raised on: the 300 due first (`BlockerData.ts`, the other helper's area). The likeliest one to matter; it needs a search field.
- open alerts of one client or ad account: 20.
- pickers of people and clients: 1,000 by name (500 in some).
- signed older scopes of one client: 50 in no order (`Scopes.tsx`).
- small lists without a limit (departments, units, services, members of a project).

## Checks

```
pnpm typecheck, lint, format:check     clean
pnpm exec vitest run (once, whole)     7 failed | 3598 passed (3605)
  after fixing, the folders touched    1299 passed (1299)
  admin/integrations/page.test.tsx     17 passed (17) alone
node --test scripts/                   58 pass, 0 fail
clientserver / clientconst             found 0 / found 0
linkscan                               17, none in a file of the chat, Joiners or task pages
edge functions, Node with a Deno stand-in, 8 folders: 161 passed
mutants                                4 of 4 caught
```

The 7 failures: 4 in brand-data.test.ts (its fake had no `range`), 1 in my own header test (its pattern was too wide), 1 of my chat tests (over 5 seconds, it now has 30), and 1 in admin/integrations, which I did not touch and which passes alone. **The whole suite was not run again after the fixes.**

New tests: `threads/data.test.ts`, `threads/Conversation.older.test.tsx`, `(app)/long-lists.test.ts`, `scripts/workflows.test.mjs`. They run the real loaders on `lib/supabase/testing.ts`, a stand-in that cuts every answer at 1,000 rows as the API does.

## For GitHub's first run

- The audit step may fail at once if a high advisory is open today. It also stops a staging deploy, because that runs CI first.
- `latest:thread_messages(...)` in the Remarks list is a query shape that only the stand-in has seen; `n-threads.spec.ts` covers it.
- p5-speed may also touch `components/notifications/data.ts` and `InboxLayout.tsx`: my changes there are one `order` and one line for the note.

## Second round (R-1 to R-4 of the second look)

On f269378e. Nothing committed, no migration. Not run: the build, the browser tests, a real database.

| Point | Now |
|---|---|
| R-1 unread above | Before the chat is marked read it asks what the person has not read of the part that is not loaded. A bar over the chat says "12 unread messages further up" and goes to the oldest of them. Marking as read is as before |
| R-2 moved while reading | Only three things move the reader: opening, a link, and their own message. Who stands at the end stays at the end. Everybody else keeps their place and gets a "New messages" button |
| R-3 too far back | The messages up to the link are counted first. Over 5,000: nothing more is read, the chat opens at its end with 200 messages and says "This message is too far back to open here" |
| R-3 reading again | A new message reads the last 200 again and, of the rest, only what was edited or removed since. The 5,000 are not read again |
| R-4 second link | The open chat moves; it is not opened anew, so a half-written or unsent message stays. The cause was also in `DeepLinkOpener.tsx`, which passed over a second link to the same remark, so a key in `RemarkWindow.tsx` alone would not have helped |

- **What counts as unread:** the badge's rule (`thread_badges_for`): remarks the person is part of, messages of others after they last read. Unlike the badge, system lines and removed messages are not counted.
- The chat now reads the person's **own** `last_read_at`, never anybody else's. It does so only when there are older messages than the ones loaded, so the check in `q-threads-review.spec.ts` (Q10) should not see it.
- If over 5,000 are unread it says "Over 4,900", and if the oldest lies too far back it says so and leaves the reader in place.
- A link to a remark without a message now goes to its opening and not to the system line of the same moment, which cannot be shown as a target.
- docs/03 section 2, "Unread", says the same.

```
vitest: chat, alerts, notifications, long lists, client-server    24 files, 241 passed (241)
pnpm typecheck, lint, format:check                                clean
mutants                                                           4 of 4 caught
```

The whole web suite was not run again. jsdom has no layout: places are checked with made-up heights, so a look at a real long chat is worth it.

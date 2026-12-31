# P5-CHAT review: chats between people (security and QA)

Reviewed: `git diff 7d2d463e..a8edc21a`, detached at a8edc21a, 31 Dec 2026. Private database `kdb-chatrev`. No product code changed. Probes: `tools/review_probes/chat1`.

**Result: FAIL.** Privacy holds everywhere I looked. But no file can be sent in a chat (High), chat pushes use up the pushes of remarks (Medium), and a mention added by editing stays unread (Medium).

## Findings

### 1. High: no file can ever be attached in a chat
`supabase/functions/attachment-check/handler.ts` now takes `chat/...` paths, but `index.ts` was not changed. It still has `.eq("record_type", "thread")` twice: where it reads the row and where it sets `checked_mime`. For a chat file it finds no row and answers 404. The page says "... could not be checked, so it was not attached. Try again.", every time, also after a new deploy.

The added unit test uses a stand-in for `index.ts`, the pgTAP test sets `checked_mime` by hand, and the e2e spec attaches no file. So nothing here would have shown it.

Reproduce: `node tools/review_probes/chat1/fn_index.mjs <worktree>` runs the real `index.ts` on a stand-in API:
```
thread file: 200 {"checked_mime":"application/pdf"} | GET eq.thread -> 1 row(s); PATCH eq.thread -> 1 row(s)
chat file: 404 {"error":"not_found","message":"Attach the file first."} | checked_mime now null | GET eq.thread -> 0 row(s)
```
Fix: take the kind from the first part of the checked path (`path.split("/")[0]`) in both queries. Add a test that runs or reads `index.ts` for both kinds, and an e2e step that sends a file in a chat and opens it as the other person.

### 2. Medium: chat pushes use up the allowance of pushes about remarks, tasks and approvals
`delivery.recent_to` and `recent_by` count every notice. The push limits are 30 an hour from one person to one other, 60 an hour to one person, 120 an hour and 600 a day from one person. One group message is a push to each member who has read since the last one, so a group reaches the limits quickly. After that the same person's remarks and tasks send no push. They still stand in the panel and go by email under the email rules.

Reproduce: `push_caps.sh <n>`: the Head of Sales writes n messages in a group of 14 people, who each read them, then assigns a remark.
```
3 messages:  chat pushes sent 52,  remark_assigned push plan: send
10 messages: chat pushes sent 120, remark_assigned push plan: skip actor_limited
```
By the same rule about 46 such messages in 24 hours use up the daily 600, and a busy group can fill the 60 an hour of a reader for everybody else's remarks (both calculated, not run).

Fix: count chats apart. A chat notice counts only chat notices, everything else leaves `record_type = 'chat'` out. Add a test: 120 chat pushes sent, a remark still says `send`.

### 3. Medium: a mention added by editing stays unread in the menu and the bell after the chat was opened
The notice is made at the time of the edit. `ChatView` marks read up to `created_at` of the newest message, which is earlier, and `mark_chats_read` leaves later notices alone. With the chat already open nothing is marked at all, because `unread` is 0. The count goes only with "Mark all read", a click on that line in the bell, or the next message.

Reproduce: `edit_unread.sql`:
```
mark|0
list unread|0|notices still unread (menu, bell)|1|chat_mention: Esha T. mentioned you in ...
```
Fix: in `mark_chats_read`, also mark the notices whose message (`msg=` in `link_query`) is not newer than `p_upto`; in `ChatView`, mark read when such a notice exists although `unread` is 0.

### 4. Low, but the GitHub run goes red: `supabase/functions/_shared/kinds.test.ts` expects 30 kinds
`spec/notification_kinds.json` has 32 now (30 at 7d2d463e). The job "Edge functions" runs this file. No Deno here, so this is by reading and counting. Fix: 32, in the title and in `assertEquals(kinds.length, 30)`.

### 5. Low: editing names the same person again and again
Remarks tell a person once for each message (`threads.after_message_update`: "and was not told of this message"). Chats do not, and the limit of 40 a minute counts new messages only. Taking a name out and putting it back 60 times gave 60 more `chat_mention` notices of high priority, also in a muted chat (`audit_edit.sql`: `61`). Fix: the same `not exists` as remarks.

### 6. Low: a message can land after its author was removed
If the message is sent while the removal is being saved, it waits for the lock and is then kept, below "Esha T. removed Jai T." (`races.sh`, case 5). The time window is milliseconds and the person reads nothing. Fix: in `private.work_chat_message`, after the update of `chats` has the lock, ask once more whether the author is in the chat.

### 7. Low: an old rename form overwrites a newer name without a word
Two windows of the owner: "Name A", then "Name B" from a form opened before (`races.sh`, case 7). Messages have a check for this (`seen`), the name has none. Fix: `rename_chat` also takes the name the form was opened on.

### 8. Low: smaller things in the web, found by reading
- The list says "No conversations yet" while the chats are still loading, for somebody who has only chats. The unread count is shown before they are there (G-10).
- When the remarks cannot be loaded, the chats are hidden too, although they were loaded.
- `my_chats` returns 300 chats; older ones are missing from the list and nothing says so.
- A message that failed is lost when another chat is opened, and its draft is already gone. Remarks do the same today.
- A group name may be invisible (U+200B, U+3164) or turn the text around (U+202E); it also stands in pushes. Seen in `forge.sql`.
- A long group name without spaces does not wrap in the grey lines of the chat, so at 375 px it can make them scroll sideways.
- Editing with the name of somebody who has just left says "... can't see this record"; in a chat it should say "is not in this chat".
- `ChatView` makes a new `find` on each hint, so a new message moves the choice in the open "@" list back to the first name.

## Security

| Looked at | Result |
|---|---|
| Every readable table and view (149) as each of the 14 people, for the ids, names, words and paths of two chats | Only current members. Founder, Portal Admin and Business Head: nothing. Former members keep their old notices ("Esha T. wrote in <group>"), marked done, no text |
| 368 functions a signed-in person may call, with ids and paths of the chats, as 7 people | Nothing but echoes of the caller's own input. Only required arguments, one set of values each |
| Removed text over REST | Nobody reads it, the author neither: body empty, `original_body`, files and mentions null, `removed_content` refused, also as a filter |
| First wording of an edited message | Members read it, as on remarks and as documented |
| Read marks and mute of others | Refused |
| Left, removed, exited, session revoked | 0 chats, messages and members |
| Stand-ins | `access.cover_of` gives nothing for both kinds, so no copy goes to a cover |
| Unknown chat and a chat of others | Same answer from every function and from insert. Timing not measured |
| Files: other chat, remark, removed file, outsider's row or upload, former member | All refused. The uploader's own storage row of a removed file stays visible to them while they are in the chat |
| Audit log | The three tables are not in it. The rows of chat files (5) are shown to none of Founder, Business Head, Portal Admin; no `audit_images`, no `latest_changes` |
| Digest, email, WhatsApp | Nothing, also with email switched on, held back by a limit, or failed |
| Forging: author, system line, times, `joined_at`, role, kind, other chat, others' messages, mention of outsiders, former and exited people, reply across chats, delete | All refused |
| anon | No right on chats, messages or `my_chats` |

## QA

**Shared functions.** One database of 7d2d463e with 83 remarks, 271 messages, 220 files, 402 notices, 96 alerts, 1,846 audit rows. 2,695 answers were written down (every table for each of 14 people, `person_sees`, `can_see_record`, `delivery.plan` for four channels, digests, audit content, remark files, attachment inserts, the 30 old kinds). Then migration 213 was applied on it, and the same questions asked again: **no difference**. It applied in one transaction without an error. Of the old functions only the seven named ones changed (`person_sees`, `plan`, `person_hint`, `guard_attachment_insert`, `excluded_tables`, and the two lists of kinds). Finding 2 is not visible there: it needs chats that were sent.

**Races** (`races.sh`, real parallel sessions): same pair six times at once gives one chat; owner leaves while adding, adding then leaving, hand over and leave: one owner each time; all four leave at once: no error; 24 messages with 8 renames and read marks: all kept, no deadlock. See 6 and 7.

**attachment-check, database and function apart.** The last row was run (finding 1); the other two follow from the path check of the old function and the storage policies of the old database.

| Database | Function | Remark files | Chat files |
|---|---|---|---|
| new | old | work | refused (400), "could not be checked" |
| old | new | work | refused at the upload |
| new | new | work | **refused (404), finding 1** |

**Tests.**
- DB: 52 affected files. 45 passed at once. `notifications/04` failed one timing check while the PC was busy. Six others failed because I had saved my own test data in the same database meanwhile. All 7 and `chats/01` passed on a fresh database (373 tests).
- Web: 309 files, 4,736 tests passed in three runs; typecheck passes; `spec.py` leaves no diff.
- Speed with 200 chats and 20,000 messages: list 70 to 75 ms (145 to 195 ms while the PC was busy), newest 50 messages 1 to 3 ms, search 52 ms.

**Web, by reading.** Remarks: the pieces that were taken out are the same markup and logic, and their tests pass. Retry sends the same id; the database refuses the second and the page takes the first. A tab in the background is not marked read. A wrong `?chat=` that is no id opens the plain Inbox; an unknown one and one of others show the same words.

## Not checked
- Nothing seen in a browser: 375 px, focus, night theme and screen readers by reading and unit tests only. The e2e spec was not run.
- Real Storage and Realtime (stand-ins here), so also signed links and the hint as it arrives.
- Deno tests of the functions, lint, build, `kdb.sh all`, timing differences.

FAIL

# Second look (e8686770, 31 Dec 2026)

Looked at: `git diff a8edc21a..e8686770`. My own probes in `tools/review_probes/chat1`, on a private database.

**Result: PASS.** All eight findings are fixed, and I found nothing that the repair broke.

| # | What I did | Result |
|---|---|---|
| 1 High | `fn_index.mjs`, `fn_index2.mjs`: the real `index.ts` | Chat file 200 and confirmed, remark file as before. A row of the other kind and a file of a chat of others: 404, nothing written. Six bad paths: 400, no request made. In the database only people in the chat open the file |
| 2 Medium | `push_caps.sh`: 10 and 25 messages in a group of 14 | 143 and 338 chat pushes, and the remark still says `send` (before: `actor_limited` after 120) |
| 2, the chats' own limits | `chat_sent.sql`: one below and at each limit | 29/30 one to one, 59/60 to one, 599/600 an hour and 2,999/3,000 a day from one: the last one goes, the next does not |
| 3 Medium | `late.sql`: named by an edit in an old message, in a muted chat | List and bell show 1; after opening with the time the page sends, 0. A newer message stays unread when only an older one was marked |
| 4 Low | Real Deno 2.9.10 | `kinds.test.ts` 2 of 2 |
| 5 Low | 60 rounds of taking a name out and putting it back | 1 notice (before: 60 more) |
| 6 Low | `races.sh`, case 5, two real sessions | The message is refused, nothing stands below "removed". The other way round it is kept, above the line |
| 7 Low | `races.sh`, case 7, two real sessions; also without `p_seen` | The second name is refused with the new name in the text; the same name twice is no error; an outsider hears only "not there" |
| 8 Low | Names in `late.sql`; the rest by reading, and the builder's tests | Invisible names refused, U+202E taken out, a Hindi name and joined emoji stay whole. The other seven points are done in the code |

**What the repair may have broken**
- **Limits of all other notices.** `recent_to`, `recent_by` and `delivery.plan` on a 7d2d463e database with sent, sending and capped notices, for push, email and WhatsApp at four times: 740 lines. No difference after the migration, and none after 650 chat pushes were added. Only `delivery.plan` uses the two functions.
- **No way round.** Only `record_type = 'chat'` gets the chats' limits. A person can change neither that nor `link_query` on their own notices, cannot start a remark on a chat, and cannot call `delivery.chat_pushes`.
- **`called`** is about the caller's own notices only; the author does not see it for others. **`p_seen`** tells the current name to the owner only.
- **Privacy and forging** probes run again (149 tables and views, 368 functions, all forging attempts): same result as in the first look.
- **`ci.yml`:** its three commands for `attachment-check` pass with real Deno (check; 13 of 13; 6 of 6), without network rights for the tests.

**Migration.** Applied without an error on a fresh database and on the 212 with data (300 and more notices, remarks, files, alerts). There 2,699 answers of the shared functions are the same before and after. Of the old functions nine changed, all of them named in its head or the kinds block.

**Tests on a fresh database:** 48 files (chats, delivery, notifications, threads, audit, schema, four of rls): 4,828 passed, 0 failed. Web: 273 tests of chats, remarks and notifications, typecheck, eslint and prettier on these folders pass. `spec.py`: no diff. List of 200 chats: 74 to 78 ms.

**Not checked:** a real browser (375 px, focus, night theme), the e2e spec, real Storage and Realtime, build, `kdb.sh all`, the web tests outside these folders. That the changed migration file is installed nowhere is the builder's word; I did not look at the real project. The e2e step that sends a file is the first proof with real Storage, so wait for it to be green before this goes live.

PASS

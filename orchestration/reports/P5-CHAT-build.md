# P5-CHAT build report: chats between people in the Inbox

Branch `p5-chat` (from 7d2d463e), 31 Dec 2026. Q-51. One migration: `20261231020000_58_chats.sql`. Not pushed.

## Built

**Database**
- `chats`, `chat_members`, `chat_messages` (spec first), enums `chat_kind`, `chat_role`. One direct chat for each pair by a unique key.
- Who reads: `private.my_chat_ids()`, asked once for each query by every policy. It knows no role. Chats and members are written by functions only; a message by its author, with column grants.
- `start_direct_chat`, `start_group_chat`, `rename_chat`, `add_to_chat`, `remove_from_chat`, `leave_chat`, `hand_over_chat`, `mark_chats_read`, `mark_chat_unread`, `my_chats`, `chat_people`.
- Files under `chat/<chat>/<uuid>/<name>` in the bucket `attachments`; two storage policies of their own. The `attachment-check` edge function takes these paths too.
- Kinds `chat_message` (normal, push) and `chat_mention` (high, push), through `threads.notify` and `delivery.plan`.
- The hint `chats` on `person:<id>`.

**Changed in place, outside its own objects:** `threads.person_sees`, `delivery.plan`, `private.person_hint`, `private.guard_attachment_insert`, `audit.excluded_tables`, the policies `attachments_select` and `attachments_insert`, the notification kinds block (32 kinds).

**Web**
- `components/chats`: `ChatView`, `ChatComposer`, `ChatDetails`, `PeopleDialog` (New chat, Make a group, Add people), `ChatWindow` (from a toast), `MessageButton` (people directory), `model.ts`, `data.ts`, `useChatNews.ts`.
- Taken out of the remarks and shared: `threads/MessageParts.tsx` (bubble, file link, unsent message), `threads/MessageField.tsx` (the field of the composer). `MessageTools` and `mention-picker` now get their reads and writes handed in. The remark tests pass unchanged.
- Inbox: New chat, chats among the remarks, filter People, search, J/K/Enter/U, Mark all read, details at every width, `?chat=<id>&msg=<id>`. Bell and toast open a chat in the middle of the page.

## Decisions taken

1. **No email about a chat even when somebody switched it on**; the settings page shows the switch as locked.
2. **What a removed message said stays in the database** (`removed_content`, G-02) where nobody signed in, and no edge function, reads it. It cannot be in the audit log, because the Founder reads that.
3. **The service role has no right on the three tables.** Nobody sees who read or muted a chat either.
4. **An owner who left the company** is followed by whoever is longest in the group, without a job: the owner is worked out when it is asked.
5. A chat of two with somebody who has left stays readable and closed for writing.
6. Being added to a group is a notice too ("Esha T. added you to Diwali plan").
7. Marked read only in a tab that is looked at, so a tab behind others does not keep the phone quiet.
8. Reply quotes one message (the brief's `reply_to_id`). No reactions, no typing line.
9. Limits: 40 messages a minute, 30 new chats in 10 minutes. No new key: `N` is New task.
10. The question whether to switch on push is asked after a first chat message too, not only after a first assigned remark.

## Commands and output

```
python spec/spec.py
ok: 129 tables, 1944 columns, 81 enums, 129 KPIs, 47 alert rules, 32 notification kinds, 41 import templates, 3015 schema tests   (no diff)

kdb.sh all chat   (fresh up, 213 migrations)
kdb summary: files=232 tests=20644 failed_files=5
```

The five: `auth/session_check` #10 (the known gap of the stand-in), and four files that pin lists and counts: `rls/92_operations_head_units`, `threads/01_shape`, `triggers/audit_hardening`, `triggers/qa_p1t05_probes`. Those four were updated and run again **alone**, on the same database; the whole suite was not run a second time. The migration did not change after it.

```
ok threads/01_shape.test.sql plan=27 ok=27
ok rls/92_operations_head_units.test.sql plan=29 ok=29
ok triggers/audit_hardening.test.sql plan=55 ok=55
ok triggers/qa_p1t05_probes.test.sql plan=32 ok=32
ok chats/01_chats.test.sql plan=122 ok=122
```

Two sessions that make the same direct chat at the same moment (a script, the first one holds its transaction for 2 seconds):

```
03 -> b64fb538-5df5-4430-b620-45dc117c82fc
04 -> b64fb538-5df5-4430-b620-45dc117c82fc
chats 1, members 2
```

Mutants (failed checks of `chats/01_chats`; unchanged 0): who left still reads 2; the Founder opens a chat 6; a file opens without its message 1; email goes out when asked for 1.

Speed, 200 chats and 20,000 messages: the list 43 to 48 ms, a chat's newest 50 0.7 ms, search in messages 21 ms, a message to one person 11 ms, to 99 people 78 ms.

```
web: typecheck ok; lint 0 errors, 6 warnings (none in the files of this task); format:check ok; build ok (42 s)
unit tests: 308 files, 4735 tests passed
attachment-check handler.test.ts under Node with a shim (no Deno here): 13 of 13
```

## Pins changed in other tests

`triggers/audit`, `triggers/qa_p1t05_probes` (tables without the audit trigger), `triggers/audit_hardening` (114 stamped tables), `threads/01_shape` (32 kinds, two storage policies), `rls/92_operations_head_units` (its generator learned the two shapes of a chat), `notifications/01_person_channel` (hint triggers), `rls/03_policy_shape_t04` (129 tables, 387 policies, 60 hidden columns), `rls/90_perf` (md5 of `threads.person_sees`), web `inbox-model.test.ts` (the count of People), `inbox-look` and `inbox-keys` (stand-ins for the chat reads).

## Open

- **Not seen in a browser.** The e2e spec `web/e2e/f32-chats.spec.ts` (label e2e82) is typechecked and linted only; it runs in GitHub. Storage and Realtime are stand-ins in the private database.
- `web/src/types/database.ts`: the three tables, two enums and 17 functions were added by hand; regenerate it.
- On the real project the edge function `attachment-check` must be deployed again with the migration, else files in chats are refused.
- Whoever runs the database server can read chats there, as every table. The panel shows them to nobody else.

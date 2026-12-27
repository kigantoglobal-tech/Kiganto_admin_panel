# P5 correcting, removing, reacting, muting: build report

Branch p5-threads, 2026-12-28. Findings S-14 (audit-screens.md) and the reactions and mute part of A-12 (audit-alerts.md). Not committed.

## Findings, checked first

- **True.** No web code wrote an update of `thread_messages`, a `message_reactions` row or `muted`. The policies, column grants and `private.guard_message_write` were there since P1-T09.
- Missing in the database too: nothing said what a removal does to files, unread counts, an email that waits, or a remark whose only answer is gone; a correction could not name anybody; a reaction could not be taken back; muting did not stop an email that was already waiting.

## Built

**Database** (`20261227150000_07h_message_changes.sql`)
- `message_reactions`: one for each person on a message (unique), changed or taken back (`emoji = 'none'`, G-02), `thread_id` filled by a trigger so an open chat can listen by it.
- `attachments.removed_at`: a file goes with its message, unless another message carries it. `attachments_select` and `can_read_thread_file` leave it out.
- `private.guard_message_edit` (new trigger, as the caller) and the grant `update (mentions)`.
- `threads.after_message_update`: notices, waiting emails, newly named people, files, the status of the remark.
- Patched in place, one spot each: `thread_badges_for`, `threads.auto_resolve`, `kpi.emp_06`, `delivery.plan`.

**Web** (`components/threads`)
- `MessageTools.tsx`: Edit, Remove, React, the names under a message. `mention-picker.tsx`: the @ list, taken out of `Composer.tsx` so the edit form has the same one.
- `Conversation.tsx`: "Edited" shows the first wording; **Mute** / **Unmute** beside Watch; reactions on the same private channel as messages.
- A failed read no longer clears a chat that is on the screen (it did, and an open form with it): the chat stays, a line says so with **Try again**, and it reads again when the connection is back.
- The edit text is a draft until it is saved or cancelled. Its version (`edited_at` at opening) goes with the save; when it is older, the form shows both wordings.

## Rules chosen (docs/03 §1 said only: `original_body` is kept, "message removed" stays)

1. No time limit: a correction is never hidden, everyone in the chat can look at the first wording.
2. The first message of a remark with an owner keeps its wording once somebody else answered or it was marked done. Before that, if the owner had read it, a line in the chat says the wording changed and it is unread for them again; no notification.
3. It is removed only when the remark is cancelled or resolved. The raiser can always do one of the two.
4. A message a task or decision was made from keeps its wording; it can be removed, the task stays.
5. An answer that was taken back is no answer: the remark is open again, with its reply-by.
6. A removed message's notices are over; what was not sent stays unsent (emails and pushes hold no wording). An earlier reply that waited behind it goes out itself.
7. Somebody named in a correction is told if they were not told of that message before. Who is taken out keeps the notice they have.
8. Reactions are the three of the spec (acknowledged, thumbs up, looking). docs/03 had "done" as the third; it is out, because **Mark done** is a different thing. One's own message has no React button.
9. Mute is offered to whoever is in an open remark with an owner. A note tells nobody, so there is nothing to mute.

## Pins changed in other tests

- `threads/03_policies`, `threads/10_security_r2`: they edited or removed the first message of an answered or open instruction; now refused (rules 2 and 3).
- `rls/22_collab`, `threads/03_policies`: a second reaction of the same person is 23505.
- `rls/01_grants`, `rls/03_policy_shape_t04`, `threads/01_shape`, `notifications/01_person_channel`: one column, one policy, two triggers, one function more. `schema/00_spec_columns` is generated.

## Outside my own files

`spec/spec.py` and what it generates; `web/src/lib/supabase/testing.ts` (`.filter(.., "in", ..)`); docs/03, 04, 09 and training/everyone.md corrected. `web/src/types/database.ts` is not changed: regenerate it (two columns); typecheck passes without.

## Gates

pgTAP, all 196 files on a fresh `up` of the final migration, 3 parts at the same time:

```
FAIL notifications/02_task_messages.test.sql plan=54 ok=53 not_ok=1 errors=0     (not ok 32 - and hardly any time)
kdb summary: files=65 tests=8347 failed_files=1
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0                 (#10, the known stand-in gap)
FAIL imports/golive.test.sql plan=91 ok=89 not_ok=2 errors=0
kdb summary: files=66 tests=5057 failed_files=2
FAIL kpis/05_pages.test.sql plan=74 ok=0 not_ok=0 errors=92                      (deadlock detected)
FAIL kpis/30_delivery_kpis.test.sql plan=341 ok=0 not_ok=0 errors=289            (deadlock detected)
FAIL rls/92_operations_head_units.test.sql plan=22 ok=21 not_ok=1 errors=0
FAIL threads/12_attachment_check.test.sql plan=15 ok=14 not_ok=1 errors=0        (it lists the triggers: mine was missing, corrected)
kdb summary: files=65 tests=4894 failed_files=4
```

Alone, on the same database:

```
ok rls/92_operations_head_units.test.sql plan=22 ok=22 not_ok=0 errors=0
ok notifications/02_task_messages.test.sql plan=54 ok=54 not_ok=0 errors=0
ok kpis/05_pages.test.sql plan=74 ok=74 not_ok=0 errors=0
ok kpis/30_delivery_kpis.test.sql plan=341 ok=341 not_ok=0 errors=0
ok threads/12_attachment_check.test.sql plan=15 ok=15 not_ok=0 errors=0
FAIL imports/golive.test.sql plan=91 ok=89 not_ok=2 errors=0
```

`imports/golive` #63 and #65 depend on the clock, not on this branch: a fixture (line 258) has an issue raised at "{today} 09:00", which is "in the future" between midnight and 9 in the morning. This run was at 00:30; the same file with this migration passed before midnight (`plan=91 ok=91`). Left as it is: not my file, and CI fails on it at that hour.

Mutants (new test `threads/14_message_changes`, 66 checks, each time one fails):

```
answered instruction may be edited         not ok 23 - then the wording stays
a removed message's notice stays open      not ok 27 - its notice is over: no preview, not unread
the file stays readable                    not ok 59 - its message removed: nobody else opens it, but for the one another message carries
named again is told again                  not ok 52 - taken out and named again: not told twice
```

Web: typecheck, `prettier --check .` and eslint clean; `clientserver.py` found 0.
`pnpm test --maxWorkers=2`: Test Files 235 passed (235), Tests 3726 passed (3726).

## Left

- The e2e step ("P5 S-14" in `n-threads.spec.ts`: live for two people, offline, 375 px) is written and linted, not run.
- An email or push that went out before a removal cannot be called back; the docs and the training note say so.
- Files are closed, not deleted from storage (G-02); the uploader can still read their own while the remark is open.
- Not in this brief, still open from A-12: keys `C` and `P`, the alert strip on other pages, counts beside other modules.

## Fix round (2026-12-28, P5-round2-last-review.md and the browser run 52159107628)

Built on the joined head of p5-round2. New migration `20261227185000_07i_message_changes_fixes.sql`; nothing merged was edited.

- **F-1.** A correction goes only into the notices of people who still read the record; whoever lost it keeps the words they were sent. A removal still empties every notice, theirs too. **Emails and pushes hold no wording** (`delivery.claim` gives the title and the link; docs/03 and my first report said otherwise, corrected). One about a remark that still waits when its reader loses the record is now skipped (`no_access`), as the digest already leaves it out; alerts keep their own rule.
  - Speed: all readers are asked for at once (`private.readers_of`) for tasks, brands, projects, pages and people; `threads.person_sees` one by one only for the other kinds. Measured with 214 people told: 21 ms on a task, 425 ms on a KPI.
  - `threads/01_shape` names `after_message_update` as a caller of `person_sees`, with the reason.
- **F-2.** "Has somebody answered" is asked again after the remark is locked, and refused there. The test switches the first check off, so the second one alone decides; two real sessions were not run.
- **F-3.** A new wording of a remark's first message takes its reactions off (also on a note). Reactions on other messages stay.
- **F-4.** The draft keeps the version it was begun on. After a newer correction the form shows both wordings, and Save is refused until one is chosen.
- **F-5.** `lib/shortcuts.ts` holds the "G was pressed" mark; the Inbox leaves the next key alone.
- **F-6.** The menu is read at once when the Inbox count changes, on news of a remark or alert, when the tab comes back and after an own action; else every 5 minutes. A read that failed is asked again with the next minute. `my_alerts` is as it was.
- **Browser test, line 1104: the test's name was wrong, the panel was right.** The page of the failed run has the other person's chat with "S-14 the shoot is on Friday" and `button "Edited , show what it said first"`: the edit came live and the button was there. The hidden words are a box of their own, so the browser puts a space before the comma; jsdom does not. The name is now "Edited (show what it said first)", the same in both. The rest of that test, after line 1104, has not run on GitHub yet.
- **The unstable web test** is `layout/theme-contrast.test.ts` ("keep the destructive Button variant unused"): it reads every file of `src` and ran into the 5 seconds in my first run (7.1 s). It has 60 seconds now, as `keep-typed.test.ts` has; the same for the two others that read the tree inside a test (`long-lists`, `scroll-region`). That it is the one the reviewer saw is likely, not proven.

`delivery/04_caps_and_providers` sent escalations about a person's record to somebody who cannot open it; its fixture now has a remark that they read.

pgTAP, 46 affected files on a fresh `up` of all 176 migrations (threads, notifications, delivery, schema; rls 01, 02, 03, 22; alerts 06, 12; access 01, 07; triggers/qa_p1t16_r2; handover 02; kpis 20):

```
FAIL delivery/04_caps_and_providers.test.sql plan=39 ok=36 not_ok=3 errors=0
kdb summary: files=46 tests=4675 failed_files=1
```
after its fixture was corrected:
```
ok delivery/04_caps_and_providers.test.sql plan=39 ok=39 not_ok=0 errors=0
ok threads/14_message_changes.test.sql plan=83 ok=83 not_ok=0 errors=0
```

Without the fixes (one taken out at a time):

```
F-1 everybody gets the new words        not ok 70 - a correction does not follow them; who still reads it gets it (and 79)
F-1 the waiting email goes out          not ok 76 - an email that waited until then is not sent
F-2 no second look                      not ok 83 - refused by the second look, with the remark locked
F-3 reactions stay                      not ok 80 - the acknowledgement does not stand under it
```

Web: 106 files (threads, layout, views, alerts, notifications, lib, projects, tech, tasks, brands), 5 times in a row with `--maxWorkers=2`: 1543 passed (1543) each time. typecheck, format and lint: no errors. The full suites were not run. Without the fixes:

```
FAIL menu-counts.test.tsx > without news every 5 minutes, not every minute
FAIL menu-counts.test.tsx > a read that failed is asked again with the next minute
FAIL inbox-keys.test.tsx > G then H goes home from the Updates tab
FAIL message-changes.test.tsx > a kept draft does not write over a newer correction either: the form shows both
```

## git status --short (fix round)

```
 M docs/03-remarks-alerts-notifications.md
 M orchestration/reports/P5-THREADS-build.md
 M supabase/tests/delivery/04_caps_and_providers.test.sql
 M supabase/tests/threads/01_shape.test.sql
 M supabase/tests/threads/14_message_changes.test.sql
 M web/e2e/n-threads.spec.ts
 M web/src/app/(app)/long-lists.test.ts
 M web/src/components/layout/MenuCounts.tsx
 M web/src/components/layout/Shortcuts.tsx
 M web/src/components/layout/menu-counts.test.tsx
 M web/src/components/layout/theme-contrast.test.ts
 M web/src/components/notifications/InboxLayout.tsx
 M web/src/components/threads/Conversation.tsx
 M web/src/components/threads/MessageTools.tsx
 M web/src/components/threads/drafts.ts
 M web/src/components/threads/message-changes.test.tsx
 M web/src/lib/shortcuts.ts
 M web/src/scroll-region.test.ts
?? supabase/migrations/20261227185000_07i_message_changes_fixes.sql
?? web/src/components/notifications/inbox-keys.test.tsx
```

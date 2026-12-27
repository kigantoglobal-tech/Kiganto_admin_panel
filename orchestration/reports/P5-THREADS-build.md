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
6. A removed message's notices are over; what was not sent stays unsent. An earlier reply that waited behind it goes out itself.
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

## git status --short

```
 M docs/03-remarks-alerts-notifications.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/09-ui-ux-spec.md
 M docs/training/everyone.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/kpis/30_delivery_kpis.test.sql
 M supabase/tests/notifications/01_person_channel.test.sql
 M supabase/tests/rls/01_grants.test.sql
 M supabase/tests/rls/03_policy_shape_t04.test.sql
 M supabase/tests/rls/22_collab.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/threads/01_shape.test.sql
 M supabase/tests/threads/03_policies.test.sql
 M supabase/tests/threads/10_security_r2.test.sql
 M supabase/tests/threads/12_attachment_check.test.sql
 M web/e2e/n-threads.spec.ts
 M web/src/components/threads/Composer.tsx
 M web/src/components/threads/Conversation.older.test.tsx
 M web/src/components/threads/Conversation.tsx
 M web/src/components/threads/data.test.ts
 M web/src/components/threads/data.ts
 M web/src/components/threads/model.test.ts
 M web/src/components/threads/model.ts
 M web/src/components/threads/realtime.ts
 M web/src/lib/supabase/testing.ts
?? orchestration/reports/P5-THREADS-build.md
?? supabase/migrations/20261227150000_07h_message_changes.sql
?? supabase/tests/threads/14_message_changes.test.sql
?? web/src/components/threads/MessageTools.tsx
?? web/src/components/threads/mention-picker.tsx
?? web/src/components/threads/message-changes.test.tsx
```

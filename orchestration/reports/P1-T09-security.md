# P1-T09 security review

Reviewer: security-reviewer (read-only). Change reviewed: branch `p1-t09` at `4a4912e` (worktree `admin_panel-p1-t09`, clean), diffed against p1-foundation with `git diff 88a45d5...HEAD`. In scope:
- `supabase/migrations/20261222185354_07_threads.sql` (threads machinery, policies, RPCs, storage);
- `supabase/migrations/20261222185355_11_realtime.sql` (publication, `realtime.messages` policies);
- the tests under `supabase/tests/threads/`, the two changed rls tests, and the build report, including "## Apply".

I wrote only this file. I changed no code and made no commit.

## Method

1. **Static review.** I read both migrations in full, against:
   - docs/03 §1 to §6 and docs/04 §3, §4 (Realtime) and §8;
   - the P1-T09 row of BUILD_PLAN.md;
   - P1-T04's content check (`private.can_read_record_content`, `can_see_kpi_scope`, `can_see_alert_for`, `can_see_audit_row`) and the audit trigger (05_audit, 05b_hardening);
   - the P1-T04, P1-T06r and P1-T06s security reports (H-2, L-1, P1-T06r I-2, P1-T06s I-4).
2. **Secrets.** I grepped the diff for `service_role|sk_live|EAAG|ya29.|AIza|-----BEGIN|eyJhbGci`. The only hits are the role name `service_role` in grants and tests. No key, token or secret is in the diff.
3. **Live probes.** These ran on the shared stack under the lock (`security P1-T09`), taken at 05:27:38Z and released at 05:29:14Z.
   - `supabase db reset` from this worktree at 05:27:48Z (head 4a4912e) exited 0.
   - I then ran two scripts through `docker exec -i supabase_db_kiganto-os psql -U postgres`, both with `</dev/null`/`timeout`. The scripts are `sec-t09/cat.sql` (a read-only catalogue) and `sec-t09/probe.sql`, in the scratchpad.
   - `probe.sql` ran in one transaction that was **rolled back**. In it, seeded people are linked (`auth_user_id = id`, as the pgTAP files do). Each probe runs with `set local role authenticated` and that person's `request.jwt.claims`. Fixtures are fictional. Nothing persisted, and the last line shows the claims and role restored (`G4`).

## Findings

| # | Rating | Summary |
|---|---|---|
| H-1 | **High** | The Founder reads HR-only remarks on person records (text, edits and removed text) through `audit_log` |
| L-1 | Low | The opening-message rule keys on `message_count = 0`, not on who writes the first message |
| L-2 | Low | Any reader can Watch and then reopen a resolved remark. The raiser cannot then resolve it |
| I-1 | Info | Realtime: already joined private channels, and public channels. No database change is needed now |
| I-2 | Info | The same audit class for reviews and attachments on HR-only records (pre-existing, P1-T04) |
| I-3 | Info | A recipient can rewrite every column of their own notifications (pre-existing grant) |
| I-4 | Info | The N13 checks reveal names and access status, and cost one `record_readers` walk per call |
| I-5 | Info | Smaller points: read receipts visible, edit after resolve, MIME by declared type, signed URL expiry is the client's |

### H-1 High: the Founder reads HR-only person remarks through the audit log

**Decision under which this holds.** At apply, remarks on `person` records became HR-only: P1-T04's content check answers `person` with `my_role() = 'hr'`. Build report A.3 and A.8 #1 keep that as the default. P1-T04 had already decided that the audit trail must not bypass HR-only content. It masks `people_private.documents_due_on` from the Founder in the audit trigger, and BUILD_PLAN P1-T04 says: "audit_log rows never show a hidden column's value to a reader who cannot read that column on its table".

**The flaw.**
- `audit.attach_all()` audits `threads`, `thread_messages`, `thread_participants` and `attachments` (catalogue K8 and K11). They have no masked columns (`args: id`).
- `can_see_audit_row(table_name)` gives the Founder every row, whatever the record.
- docs/03 §1 relies on that log on purpose: "the audit log keeps the text" of a removed message.

**Evidence** (probe A). HR starts a note on Jai's person record, writes `SECRET-PERSON-REMARK-A1`, edits it, then removes it.
```
A1 founder | 0 threads, 0 msgs        <- the table policies hold
A1 bh      | 0 threads, 0 msgs
A1 hr      | 1 threads, 1 msgs
A2 founder audit | threads insert label=Jai T. || thread_participants insert
                 || thread_messages insert after.body=SECRET-PERSON-REMARK-A1
                 || threads update label=Jai T.
                 || thread_messages update after.body=EDITED-A1 before.body=SECRET-PERSON-REMARK-A1 orig=SECRET-PERSON-REMARK-A1
                 || thread_messages update after.body= before.body=EDITED-A1
A2 bh audit      | none
A2 admin audit   | none
```
The Founder therefore gets three things the table policies refuse:
- every HR remark about a person: the opening text, every edit and the removed text;
- the fact that a remark about a named person exists (`record_label`);
- the names of files attached to such remarks (attachments rows are audited too; the same path, read statically).

**Why High.** This is HR-restricted content about people, which can be feedback or health and conduct notes. It reaches a reader that the content check, the coordinator's H-2 decision and P1-T04's audit-masking rule all exclude. One `select` on a table the Founder can read is enough. This task opens the write path: before P1-T09 the thread tables were deny-all.

**Fix (pick one, coordinator):**
- (a) **Preferred.** Make the audit read rule row-aware for the thread tables. For `threads`, `thread_messages`, `thread_participants`, `message_reactions`, and `attachments` with `record_type = 'thread'`, the Founder reads a row only if `can_see_thread(<thread id from before/after>)` is true. Keep the text in the log for those who may read it, which docs/03 §1 needs. Add a pgTAP case:
  - an HR person remark: Founder audit rows 0;
  - a task remark: Founder audit rows greater than 0.
- (b) Mask `thread_messages.body`, `original_body`, `attachments` and `threads.record_label` in the audit images, keeping only the "changed" marker. This loses the removed text for everyone, against docs/03 §1.
- (c) If the coordinator answers A.8 #1 with the directory reach (self, line, HR, top), the Founder becomes a legitimate reader of person remarks. H-1 then closes for `person`. I found no other remark record type whose content the Founder may not read: brand, task, opportunity, invoice, ad_account, content_item, studio_item, project, meeting, kpi, alert and page all include top.

### L-1 Low: the opening-message rule keys on `message_count`, not on who opened the remark

**The change.** In `after_message_insert`, the owner-reply rule now skips the first message (`v_first := message_count = 0`). This fixes HR's self-owned remark. But `threads_insert` also lets a client insert a remark directly, without `start_thread`. Its first message can then come from anyone who reads it.

**Evidence** (probe C). The TL inserts an instruction for Jai with no message:
```
C1 founder posts first message -> notifs: remark_assigned to Jai T.: "Asha T. assigned you an instruction on KG-1001 · ..."
C2 emp (owner) replies first   -> status / notifs: open / 0      (no answered, raiser not told)
C3 emp replies again           -> answered
C4/C5 start_thread path        -> open after opening; answered after the owner's reply (correct)
```

**Effect.**
- A reader's first message tells the owner, in that reader's name, that *they* assigned the remark: a spoofed assignment notice.
- The owner's real reply neither stops the overdue clock nor tells the raiser.

The thread cannot be kept open against the rules, and no status is set that a guard forbids:
- `status` changes are only `done_check`, `resolved`, `reopened` and `cancelled`, each through `thread_rights`;
- `open` and `answered` change only through the worker;
- `message_count` is not writable (D6: `42501`).

**Fix:** treat a message as the opening one only when `message_count = 0` **and** `author_id` is the raiser, or there is no raiser (a job). Better still, require typed remarks to come through `start_thread`: for example, the guard refuses a direct typed insert that has no message by commit time. Add the C1 and C2 cases to 04_notify and 05_status.

### L-2 Low: Watch, then reopen

**Evidence** (probe D):
```
D0 tl resolves c4        | resolved
D1 dmh watch             | watcher      (DMH reads task 1; was not in the remark)
D2 dmh reopens           | reopened
D3 tl resolves again     | ERR 42501: You cannot move this remark from reopened to resolved
```

**Effect.**
- Any reader of the record can join with Watch (`thread_participants_insert`) and reopen any resolved remark.
- Each reopen sends `remark_reopened` (high priority, cannot be muted) to the owner and the raiser.
- The remark is immediately overdue if its reply-by has passed.
- The raiser cannot close it again until the owner replies or marks it done.

docs/03 says "resolved → reopened: anyone in the thread reopens", so this is the spec. But a one-click self-join makes "in the thread" mean "any reader".

**Fix:** limit `can_reopen` from `resolved` to the raiser, the assignee, mentioned people, and watchers who have replied. Or confirm the spec as written and allow `reopened → resolved` for the raiser.

### Informational

**I-1. Realtime: no database change is needed now.**
- **Joined before sign-out or a ban.** The builder's live run (A.6) showed a private channel joined before sign-out or a ban keeps typing and presence (observed for 390 s), up to the token's `exp`. Message text, notifications and remark rows stop, because `postgres_changes` re-runs RLS for every change.
  - Realtime authorises a private channel at join, and on `access_token` refresh, not per broadcast. No `realtime.messages` policy can shorten that.
  - Catalogue K10 shows nothing in the database calls `realtime.send` or `broadcast_changes`. So the only stray traffic is what other clients send on that channel.
  - The routing to P1-T23 (hosted `private_only`) and P5-T03 (`jwt_expiry`) stands, with the P1-T10 client clean-up on sign-out.
- **Public channels.** `private_only=false` on the local tenant is configuration. The database already refuses every private topic other than `thread:<uuid>` that the caller can read:
  - `thread_topics_select` and `thread_topics_insert` are `to authenticated`;
  - they cover `broadcast` and `presence` only;
  - they decide through `can_use_realtime_topic`, which goes through `current_person_id()`.
- **Payloads.** Broadcast payloads are client-chosen. P1-T10 should derive who is typing from presence metadata it set itself, and never show broadcast text as content.

**I-2. The same audit class, pre-existing (P1-T04).** By the same mechanism as H-1 (read statically, not probed), the Founder also reads audit rows of:
- `reviews.note` on HR requests, joiner setups and person records;
- attachment names on those records.

P1-T04's H-2 removed those from the Founder and the BH on the tables. Route this to P1-T04b with the H-1 fix, which should cover reviews and attachments too.

**I-3. Notifications: full column UPDATE for the recipient (pre-existing grant).** `authenticated` has UPDATE on every notifications column (K7), and the policy is recipient-only. A recipient can change their own `thread_id`, `link_query`, `title`, `kind` and `group_key`. Two consequences:
- they can step out of `after_message_update`'s preview blanking of a removed message;
- they can disturb their own grouping.

It affects only their own rows. Fix (P1-T04b): column grant `read_at, seen_at, done_at, snoozed_until`.

**I-4. The N13 checks.**
- **What they reveal.** `thread_mention_check` and `thread_people_check` answer only for a record the caller reads (E3 and E4 give `0/0` for hidden and random). They return any person's display name, and whether that person has access (linked, not exited) and can read the record. That is the N13 feature.
- **What they cost.** Each call walks every person with access through `person_sees` (131 ms on the seed, A.5), whatever the 50-person cap. Consider rate limiting, or the person-parameterised check already routed to P1-T04p.

**I-5. Smaller points.**
- **Read receipts.** `thread_participants_select` shows every reader each participant's `last_read_at` and `muted`. The UI should not show them unless intended.
- **Edit after resolve.** The author can edit their message after the remark is resolved (D4). `original_body` is kept and readable, so this is visible, not silent.
- **MIME types.** The bucket allowlist trusts the client's declared Content-Type (no HTML or SVG is listed). When signing, prefer `download: true` (Content-Disposition attachment).
- **Signed URL expiry.** The client chooses it. The 60 s guidance is routed to the RemarkWindow task.

## Checks that held

**Definer functions** (catalogue K1, 44 functions).
- **search_path.** Every P1-T09 function, definer or invoker, pins `search_path=public, pg_temp` and is owned by postgres.
- **PUBLIC and anon.** No function has PUBLIC or anon EXECUTE.
- **Schema `threads`.** No API role, `service_role` included, has USAGE (K2) or EXECUTE on its functions: `person_sees`, `record_readers`, `notify`, `record_facts`, `kpi_scope_type` and the rest.
- **Guards.** The three guards are invoker trigger functions that nobody can execute.

**No oracle (L-1 class).** As the Employee, on task `…0009` (the TL reads it, the Employee does not), with a remark on it, compared with a random uuid:

| Probe | Hidden | Random |
|---|---|---|
| E1 badges (with and without anchor) | `0/0/false/false` | the same |
| E2 `thread_rights` | 0 rows | 0 rows |
| E3 and E4 the mention and people checks | 0 rows | 0 rows |
| E5 message insert | the same RLS `42501` | the same |
| E6 and E6b remark insert | "You cannot start a remark on this record" | the same |
| E7 realtime topic | false | false |
| E8 upload and attach | false | false |
| E9 `thread_defaults` | 0 rows | 0 rows |
| E10 `mark_threads_read` | 0 | — |
| E11 `can_see_record` | thread false, kpi false, page false | thread false |
| E13 participants and notifications | 0/0 | — |

- **thread_badges_for.** It checks visibility for each key, and a key the caller cannot see returns zeros whether or not remarks exist. The counts come only from keys the caller can see.
- **notify().** It drops every recipient who cannot read the content, through `person_sees`. A banned recipient gets nothing: G2 shows 4 before and 4 after a reply on the remark they own. Mentioning a person who cannot read the record is refused (E12, G3).
- **Default owner and managers.** The default owner and an escalation manager are added only if `person_sees` is true. `record_readers` evaluates people this file computes, never a person named by the caller.
- **Claims switching.** It is transaction-local, builds claims fresh without `session_id`, restores them on every path and checks the restore (G4: claims empty, `current_user` postgres after the run).

**can_see_record (K3).**
- It is P1-T04's definer alias with three branches added: `thread` goes to `can_see_thread`, `kpi` to the scorecard, `page` is false, and everything else goes to `private.can_read_record_content`. The definer, stable and search_path settings are unchanged.
- No later migration replaces it: `grep` finds only 02b and 07, and 13b and 13c come after 07 and do not touch it. A reset therefore keeps P1-T04's H-2 rule. The 01_shape test pins the delegation.
- **Person remarks are HR-only on the tables.** E14: `admin=0 am=0 bh=0 dmh=0 emp=0 founder=0 hr=1 tl=0`. Giving one to a manager is refused (E15: "Isha T. can't see this record"). The audit log is the gap: see H-1.

**Write paths** (K7, K9, probes B, D).
- **Column grants.** UPDATE is column-level:
  - threads: `status, assignee_id, due_at, priority`;
  - thread_messages: `body, removed_at`;
  - thread_participants: `last_read_at, muted`;
  - message_reactions: `emoji`.
- **Fixed after insert.** Record, page, anchor, label, type and counters are fixed after insert (fill worker). The anchor and `person_id` cannot be changed (22_collab #12).
- **Status rules.** Status moves are checked against `thread_rights`. Owner, reply-by and priority belong to the raiser (raiser roles), a manager of the owner, or top. A new owner must be a reader.
- **Message inserts.**
  - Messages are plain and in the author's own name only: the policy needs `author_id = current_person_id()`, `kind = 'message'` and no `system_event`.
  - `created_at` cannot be forged: `_stamp_actor` runs first, and B1 returned `true` (the value was stamped, not 2099).
  - Storage URLs are refused as links.
- **No delete.** There is no delete policy on the four tables or attachments (K9), and no DELETE privilege (K7).

**Attachments and Storage** (K4, K6).
- **Insert path.** Attachments rows may be inserted only for `record_type = 'thread'`. The insert needs:
  - the caller's own object (`is_my_upload` goes through `current_person_id()`);
  - a path in that remark's folder;
  - a remark that is still open;
  - a file not attached before;
  - a size from the stored object, between 1 byte and 25 MB.
- **No update.** `attachments_update` stays `false`, so an attachment cannot be re-pointed at another remark's file.
- **Bucket.** It is private, with a 25 MB limit and the narrow MIME list.
- **storage.objects.** It has only `attachments_bucket_insert` and `_select`, with no update or delete, so there is no upsert or overwrite.
- **No raw claims.** No policy in any schema uses `auth.uid()`, `auth.jwt()`, `auth.role()` or `request.jwt` (count 0).

**Realtime** (K4, K5, K10).
- The publication is exactly `notifications`, `threads`, `thread_messages` and `message_reactions`, each behind its select policy. `thread_participants` is not published.
- `realtime.messages` has RLS on, with select and insert policies only, as described in I-1.

**Sessions and bans** (G0, G1).
- **Signed out.** A token whose `session_id` is not in `auth.sessions` gets 0 remarks, 0 badge rows, topic false, 0 marked, 0 rights and 0 defaults. `start_thread` is refused with `42501`.
- **Banned.** A banned user (`auth.users.banned_until` in the future) gets the same: 0 remarks, 0 messages, 0 badges, topic false, 0 marked, 0 rights, and `start_thread` is refused.
- **Mentioning a banned person** is refused (G3). The builder's 09_sessions and live A.6 run agree.

## Verdict

One High finding: H-1, HR-only person remarks reach the Founder through `audit_log`. It holds while person remarks stay HR-only, the default applied at apply. Two Low and five Info findings remain. Everything else checked held:
- the definer functions, grants and search_path;
- no existence oracles;
- the `can_see_record` delegation;
- the column grants and status rules;
- the Storage policies;
- the Realtime policies and publication;
- signed-out and banned callers.

Fix H-1 by (a) row-aware audit reads for the thread tables, or settle A.8 #1 as option (c), then re-review.

FAIL

## Round 2

Reviewer: security-reviewer (read-only). Change reviewed: `git diff 734940a 8b85fe9` (07_threads.sql, the new tests 10_security_r2 and 11_qa_r2, the changed 01_shape, 02_visibility, 07_badges, 22_collab, supabase/perf/91_thread_badges.sql, database.ts). Probes ran on **e48c5a4** (8b85fe9 plus the p1-foundation merge with P1-T04m's 03c), as the coordinator asked. I wrote only this section. I changed no code and made no commit.

### Method

1. **Static review** of the round 2 diff, the build report "## Round 2", the QA report, the merged `20261222225748_03c_workflow_integrity.sql`, and P1-T04b's uncommitted `20261223120000_05c_column_guards.sql` (worktree `admin_panel-p1-t04b`, section J).
2. **Secrets.** `git diff 734940a 8b85fe9 | grep -E "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|eyJhbGci"`: only grant lines naming the role. No key or token.
3. **Probes on a private scratch container** (`sec-t09r2-scratch`, postgres:17.12.0.009, `--rm`, no published port, random password never printed, the builder's stand-ins for the service schemas). It was built from the worktree at e48c5a4 (all 28 migrations and the seeds: `migrations ok`, `seeds ok`). It was removed at the end (`docker rm -f sec-t09r2-scratch`). The shared database was not used: the lock stayed with other agents from 11:02Z to 11:31Z, so I stopped waiting for it.
   - `sec-t09r2/probe_r2.sql` (scratchpad) runs in one transaction that is **rolled back**. It uses the round 1 harness (`set local role authenticated` plus that person's claims; the last line `G4 restored | postgres claims=`). Fixtures are fictional.
4. **Tests on the same container, e48c5a4** (psql, TAP counted):
```
threads/10_security_r2: plan 1..31 ok 31 notok 0     threads/11_qa_r2: plan 1..14 ok 14 notok 0
threads/01_shape: plan 1..27 ok 27 notok 0           rls/01_grants: plan 1..30 ok 30 notok 0
rls/02_policy_shape: plan 1..16 ok 16 notok 0        rls/03_policy_shape_t04: plan 1..42 ok 42 notok 0
rls/23_platform: plan 1..49 ok 49 notok 0            rls/25_workflow_integrity: plan 1..159 ok 159 notok 0
rls/22_collab: plan 1..52 ok 52 notok 0
```

### Round 1 findings

| # | Round 1 | Round 2 |
|---|---|---|
| H-1 | High | **Closed** |
| L-1 | Low | **Closed** |
| L-2 | Low | **Decided per docs/03; the remaining risk is acceptable** |
| I-3 | Info | **Closed** |
| I-5 (edit after resolve) | Info | **Closed** |
| I-1, I-2, I-4, rest of I-5 | Info | Routed, unchanged (I-1 to P1-T23/P5-T03, I-2 to P1-T04b, I-4 to P1-T04p, the rest to P1-T10) |

**H-1, closed.** HR's person remark (a message, a reaction, a mark-read, an attachment on the remark, an attachment on the person record):
```
S0 founder sees b1/a1 | true/false
S0 audit rows of a1 (owner view) per table | attachments=1 message_reactions=1 thread_messages=2 thread_participants=2 threads=3
H1 founder 0 | bh 0 | dmh 0 | am 0 | tl 0 | emp 0 | hr 0 | admin 0 | talent 0 | finance 0   (any row naming the remark, its message, its file, or the text)
H1b founder sees visible-thread audit rows | 2       (the task remark: still readable)
H1c founder sees person-attachment a4 audit | 1      (attachments on other record types: P1-T04's rule, I-2, P1-T04b)
```
- **All five tables are covered.** The mapping is right: `threads` by `record_id`; `thread_messages` by the live row, else the image's `thread_id`; `thread_participants` by the image; `message_reactions` by the image's `message_id`, then that message; `attachments` by the live row, else the image, and only for `record_type = 'thread'`.
- **It fails closed.** `O4`: null record, no image, an unknown message, a null thread, and a non-uuid image value all give `false`. The regex guard runs before every `::uuid` cast, so an image cannot raise an error.
- **P1-T04's rule still applies to every row.** The policy is `can_see_audit_row(table_name) AND (not a remark table OR can_see_thread_audit_row(...))` (`O7`). It only narrows. The Portal Admin is unchanged (133 rows). audit_log still has only insert, select and update policies (`O8`).
- **Definer hygiene.** The function is `security definer`, stable, owned by postgres, with `search_path=public, pg_temp`, and every name is qualified (`O6`). anon and PUBLIC cannot execute it (`O5`). It is granted to authenticated only.
- **The pin is honest.** 10_security_r2 #9 pins the exact `pg_policies.qual`. It is the same text I read on e48c5a4 (`O7`), and #10 pins the function's attributes and grants. 03_policy_shape_t04 does not pin this policy's text, and its counts are unchanged (42/42).
- **No interaction with 03c.** 03c changes only task, handoff, performance-review and `can_review` helpers and guards. It does not touch audit_log, notifications or the thread tables, and its grants are function grants only. After the whole chain, `audit_log_select` is 07's text (`O7`), and the notifications grants are 07's (`N1`). 25_workflow_integrity passes 159/159 alongside 07.

**L-1, closed.** A reader writing first on a remark inserted without a message is now a reply. There is no "assigned you" notice in their name: `L1 notifs | remark_reply>Isha T. | remark_reply>Jai T.`. The C2 case (the owner writing first gives `answered`) is in 10_security_r2 #13. `after_thread_insert` always adds the inserting person as raiser, so "no raiser" happens only for jobs (current_person_id null). A reader cannot insert themselves as raiser: `L2 dmh watch as raiser | ERR 42501` (RLS).

**L-2, accepted as decided.** Who may reopen follows docs/03 §1 ("anyone in the thread reopens"). `reopened → resolved` is added for those who may resolve.
```
L2 loop 1..3 | reopened / reopened / tl resolved      (a second reopen of a reopened remark is a no-op)
L2 reopen notifs | Isha T.=3 Jai T.=3                 (one notice to the raiser and one to the owner per cycle)
L2 emp (owner) resolves reopened | ERR 42501           (as docs/03 "Who can resolve")
```
The notice volume is bounded:
- A watcher can produce at most one `remark_reopened` per resolve, and every resolve is an act of the raiser (or a manager).
- The raiser can close the remark again at once.
- Each reopen leaves a named system line and an audit row.

A rate limit or a mute is not needed. Optionally, P1-T10 could ask for a reason (a message) when reopening, to deter casual reopens.

**I-3, closed.**
- `N1`: authenticated holds UPDATE on notifications only on `done_at, read_at, seen_at, snoozed_until`.
- `N3`: no table-level UPDATE. `N2`: anon has nothing.
- `N4`: changing `link_query` gives `ERR 42501: permission denied`.
- The definer paths (`mark_threads_read`, preview blanking) still work (10 #30 and #31).

**I-5 (edit after close), closed.**
- `E4`: an edit on a cancelled remark is refused, and resolved is the same (10 #22, build probe D4).
- `E5`: removal is still allowed. The audit log keeps the text, and only the Founder reads it, and only for remarks the Founder may read.
- `E6`: un-removing a message to edit it is refused ("A removed message cannot be changed").
- `thread_id` is not an updatable column, so the closed-remark check cannot be stepped around.

**Page reach (QA I-3).**
```
P1 (tasks/updates) founder, bh, dmh, am, tl, emp true/true | hr false/false | talent false/true | finance false/true | admin false/false
P2 hr remark on tasks page | ERR 42501      P3 tl page remark on tasks, hr reads | 0
```
- Narrowing cannot widen anything. HR loses page remarks on /tasks and /updates, and existing ones become unreadable to it (P3). notify() and the default page owner already go through `person_sees`.
- I found no leak.
- See R2-I1 for what /updates page remarks mean for Talent and Finance.

### New findings

| # | Rating | Summary |
|---|---|---|
| R2-L1 | Low | `can_see_thread_audit_row` takes caller-chosen images, so it answers "does this message or attachment id exist" |
| R2-L2 | Low | The cost of reading audit_log (DoS angle): the remark check is evaluated per row over the whole table, and any reader can grow the remark rows |
| R2-I1 | Info | /updates page remarks reach Talent and Finance, who read only their own updates |
| R2-I2 | Info | What P1-T04b must do to merge cleanly |

**R2-L1 Low: an existence oracle through `can_see_thread_audit_row`.** The function is executable by every signed-in user, so they can call it with arguments that no audit row has. When the live row is missing it falls back to the image, which makes the answer depend on whether the id exists:
```
O1 thread_messages: hidden message a2 + image naming a visible remark | random id + same image   -> false | true
O2 attachments (as the Employee): person-record attachment a4, empty image | random id, empty image -> true | false
O3 attachments: attachment on the hidden remark + image naming a visible remark | random + same    -> false | true
```
- **What it reveals.** A caller learns that a given message id or attachment id exists, on any record type, including ones they cannot read. No content leaks, and the ids are random uuids that the caller would have to know already. Hence Low.
- **Fix:** give the function the audit row's id (`can_see_thread_audit_row(p_audit_id bigint)`, reading `table_name`, `record_id` and the images itself), so it only answers about real audit rows. Or, when `p_record_id` is not null, decide only from the live row and never from the image. P1-T04b's `can_read_audit_content(table, record, before, after)` has the same shape and should take the same fix.

**R2-L2 Low: the cost of reading audit_log.**
- **Only the Founder pays.** `F`: on one `count(*)` over audit_log, the remark check ran 0 times for the Employee and the Portal Admin, and once per remark-table row for the Founder (12 on this fixture). That matches the builder's 1,360-of-1,918 count. So a non-Founder cannot use it to load the database.
- **Why it still matters.** audit_log has no index on `at`, and the policy is a per-row correlated call. So a Founder's "latest 50" page evaluates both checks on every row of the table. Remark rows cost about 2.2 times as much (build R2.1), and any reader can add remark rows cheaply. Every message, reaction and Watch adds one, and so does every `mark_threads_read`: `H1d mark_threads_read audit rows | 1`, one row per remark opened.
- **Effect.** The Founder's audit view slows down over time, up to the statement timeout. Nothing leaks and no other role is affected.
- **Fix (P1-T04p):** keyset-paginate the audit view by `id` (the primary key) or add an index on `audit_log (at)`. Ask the architect to stop auditing `thread_participants` updates that change only `last_read_at` (a person's own inbox state, like the excluded `notifications`).

**R2-I1 Info: /updates page remarks reach Talent and Finance.**
- They keep the updates page because they write their own updates (docs/04 "Daily updates" O W).
- A page remark is page-wide, so they read every page-level remark on /updates, including any that discuss other people's updates.
- That is the page-remark design, not a policy gap.
- **Fix (P1-T10):** steer discussion of a specific update to that update's record remark. Align `nav.ts` (/tasks for HR, Talent and Finance; /updates for HR) with docs/04 §3. Today the sidebar shows pages whose remarks are refused.

**R2-I2 Info: what P1-T04b must do to merge cleanly.** P1-T04b's 05c (20261223120000) sorts after 07, so its `alter policy audit_log_select` replaces 07's. Its current draft already lists the four thread tables and calls `can_see_thread_audit_row` through `can_read_audit_content`, and attachments with `record_type = 'thread'` defer to it. On merge, P1-T04b must:
1. Keep the call to `public.can_see_thread_audit_row` for `threads`, `thread_messages`, `thread_participants`, `message_reactions` and thread attachments, with no path that skips it. Once both are on p1-foundation, replace the `to_regprocedure` lookup and the dynamic `EXECUTE` with a direct call: EXECUTE re-plans on every row, which adds to R2-L2.
2. Update `supabase/tests/threads/10_security_r2.test.sql` #9 (the exact policy text) to P1-T04b's new expression. Keep #3 and #4 (the Founder reads 0 rows of the HR person remark) and #6 and #7 (the task-remark control) passing unchanged.
3. Keep the Portal Admin and Founder split the same as `can_see_audit_row`, or keep calling it.
4. Apply R2-L1's fix to both functions together.

### Verdict

No High and no Medium findings. H-1 is closed for all five remark tables, for all ten roles probed, and it fails closed. L-1, I-3 and I-5 are closed. L-2 follows docs/03, and its notice volume is bounded at one per resolve. 03c does not interact with 07. There are two new Low findings (R2-L1 an id-existence oracle, R2-L2 audit read cost) and two Info notes, routed above.

PASS

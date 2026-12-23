# P1-T09 build report, round 1

## Draft

### 0. Update after the coordinator's decisions

The orchestrator committed the draft as 885f675 and the updates as 931817c and f9523dc. Section 0.2 is uncommitted. I made no commit.

**Decisions recorded.** Section 10 holds all 20, with the decision for each. In short:
- Question 1: the content check will be `private.can_read_record_content(record_type text, record_id uuid)`: definer, deciding from `current_person_id()`, false for unknown types.
  - The placeholder stays until P1-T04 round 2 lands.
  - Its `TODO(P1-T04r2)` now names that function and the exact body it gets.
  - 'thread', 'kpi' and 'page' stay in `can_see_thread_record`.
- Question 17: the 6 placeholder assertions are approved for update at apply (section 9).
- Question 18: the plan's criterion is met. The cheaper `can_see_task` goes to P1-T04p, and the worst case is reported below.
- Question 9: the 28 kinds stay copied and pinned now; P1-T12 generates them from the spec.
- Question 8: read-state and counter updates stay audited; the performance task reviews the audit volume.

**Claim switching, made to follow the coordinator's three rules.** Only `threads.person_sees` switches claims (pinned by 08_claims #2).

1. **Transaction-local only.** All 6 `set_config` calls in `person_sees` pass `true` (pinned by 08_claims #2).
2. **The caller's claims come back before returning, on every path.**
   - Normal path: both settings are restored after the read.
   - Error path (new): an exception handler restores both settings and re-raises. The block's subtransaction rollback has already undone them; the handler sets them again explicitly.
   - After the restore, the function checks that both settings hold the caller's values and raises `XX000` if not.
   - Tests: 08_claims #3 (normal path), #4 and #5 (a read made to fail on purpose: the error reaches the caller, the caller's claims are back and the session is still the TL).
3. **No switch to a person an API caller named.**
   - Before this update, `thread_mention_check` and `thread_people_check` (and, through them, the mention guard and the owner guard) switched to the people the caller asked about.
   - Now they answer by membership in the new `threads.record_readers(type, id, page)`. That function switches to each person in a list it builds itself: everyone with a linked login and access, the same list whoever asks and whatever they name.
   - The remaining call sites of `person_sees` use only people this migration computed:
     - `notify()` recipients: raiser, owner, watchers, mentions the guard has already proved to be readers;
     - `default_owner`;
     - the escalation manager (in `after_thread_insert`);
     - `record_readers`.
   - 01_shape #24 pins these 4 call sites. #25 pins that the two N13 checks use `record_readers` and contain no `person_sees` or `set_config`.
   - 08_claims #10 to #12: after a mention check, a reply with a mention, and a refused mention, the TL is still the TL with the same claims.

**Cost of rule 3.** One `person_sees` per person with access for each N13 check. Measured in scratch with 14 linked people, as the TL:

```
people with access and a login | 14
record_readers(task KG-1001), median ms | 154.99
person_sees x1 (emp, task), median ms | 1.40
record_readers(page people), median ms | 22.36
```

The cost grows with company size and with the record's check (`can_see_task` is the expensive one, section 6.3). It is paid only when a remark or message names an owner or mentions, and when the composer asks. It is not paid by `notify`, which switches only to its few computed recipients. This is the price of not switching to caller-named people. If it is too slow at company scale, the alternative is a person-parameterised content check from P1-T04 round 2, which would remove switching altogether.

**Results after this update** (scratch, rebuilt from scratch):

```
migrations ok
seeds ok
== 01_shape.test.sql: plan 1..25, 25 run, 0 failed
== 02_visibility.test.sql: plan 1..26, 26 run, 0 failed
== 03_policies.test.sql: plan 1..31, 31 run, 0 failed
== 04_notify.test.sql: plan 1..32, 32 run, 0 failed
== 05_status.test.sql: plan 1..29, 29 run, 0 failed
== 06_attachments_realtime.test.sql: plan 1..19, 19 run, 0 failed
== 07_badges.test.sql: plan 1..14, 14 run, 0 failed
# thread_badges_for, 50 keys on the seed, median of 5 runs (ms): emp 3.51, founder 4.22, hos 14.75, tl 3.82

# thread_badges_for, 50 keys, every task with remarks, median of 5 runs (ms): emp 413.30, founder 41.66, hos 334.94, tl 350.12
== 08_claims.test.sql: plan 1..12, 12 run, 0 failed
```

The existing suite, re-run after the update, matches section 6.4. Every file passes except the same 6 placeholder assertions (03_policy_shape_t04 #21; 22_collab #7, #8, #9, #10, #12). `auth_hook` gives 172/172 once the scratch stub's `auth.refresh_tokens.session_id` is re-added. `python spec/spec.py` → `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`. `git diff --stat` → `2 files changed, 94 insertions(+), 24 deletions(-)` (the migration and 01_shape), plus the new `08_claims.test.sql`. The scratch container was removed again.

Phase 1 (draft, no database). Nothing has been applied to the shared database, no database lock was taken, nothing was committed, no `.env*` file was read and nothing remote was called. Every database result below comes from a private scratch container (section 6), not the shared database.

Branch `p1-t09` in worktree `admin_panel-p1-t09`, created from `p1-t04` at a0347f5. P1-T04 is still under review, so section 9 lists what must be re-checked when P1-T04 round 2 merges.

### 0.1 P1-T06r requirement: the recipient's claims carry no `session_id`

P1-T06r (in review) changes `current_person_id()`: a `session_id` claim must be a live `auth.sessions` row of the same user, and claims without a `session_id` behave as before.

**No code fix was needed.** `threads.person_sees` already builds new claims, `json_build_object('sub', <recipient's auth id>, 'role', 'authenticated')`. It never copies the caller's claims, so the caller's `session_id` never reaches a recipient. The function's comment now states this rule and why. The tests are new.

**New tests in 08_claims (now 15):**
- **#13.** The TL signs in with a real auth user, session and refresh token, as `auth/auth_hook` makes them, so the caller's claims hold a `session_id`. A function that `person_sees` calls during the switch records the claims it sees. The test asserts:
  - they are exactly `{"sub": <Employee>, "role": "authenticated"}`;
  - the Employee reads their KPI scorecard;
  - afterwards the TL's claims, `session_id` included, are back, and the session is the TL.
- **#14.** Under the TL's session claims, `thread_mention_check` still finds that the Employee can read KG-1001 and HR cannot.
- **#15.** Under the TL's session claims, a reply still notifies the Employee (`remark_reply`, reason `reply`). Nothing is dropped silently.

**Do these tests catch the bug?** Checked in scratch with two stand-ins, both scratch-only and not committed:
- a stand-in for P1-T06r's rule, as you described it (not P1-T06r's code);
- a mutant `person_sees` that copies the caller's claims and changes only `sub`.

```
### case 1: stand-in + my person_sees
== 01_shape … 07_badges: all pass (25, 26, 31, 32, 29, 19, 14)
== 08_claims.test.sql: plan 1..15, 15 run, 0 failed
### case 2 (stand-in + mutant)
== 08_claims.test.sql: plan 1..15, 15 run, 3 failed
not ok 13 - … have: {…09,false,"not reached",true,…09}   want: {…09,true,true,true,…09}
not ok 14 - … have: …010 false, …011 false | claims kept true   want: …010 true, …011 false | claims kept true
not ok 15 - … have: {"ok | claims kept true",NULL}   want: {"ok | claims kept true","…010 remark_reply reply"}
### case 3 (this branch + mutant, no stand-in)
== 08_claims.test.sql: plan 1..15, 15 run, 1 failed
not ok 13 - … have: {…09,true,false,true,…09}   want: {…09,true,true,true,…09}
```

- **Case 1:** under the P1-T06r rule, every P1-T09 test still passes. The fixtures without a `session_id` behave as before.
- **Case 2:** the mutant fails exactly as you warned. The recipient reads nothing, the mention check says no, and the reply's notification is dropped (NULL).
- **Case 3:** #13 catches the copy even before P1-T06r is merged.

**Final run** (rebuilt, this branch, no stand-ins):

```
== 01_shape.test.sql: plan 1..25, 25 run, 0 failed
== 02_visibility.test.sql: plan 1..26, 26 run, 0 failed
== 03_policies.test.sql: plan 1..31, 31 run, 0 failed
== 04_notify.test.sql: plan 1..32, 32 run, 0 failed
== 05_status.test.sql: plan 1..29, 29 run, 0 failed
== 06_attachments_realtime.test.sql: plan 1..19, 19 run, 0 failed
== 07_badges.test.sql: plan 1..14, 14 run, 0 failed
# thread_badges_for, 50 keys on the seed, median of 5 runs (ms): emp 4.56, founder 6.44, hos 15.58, tl 4.59
# thread_badges_for, 50 keys, every task with remarks, median of 5 runs (ms): emp 528.67, founder 42.99, hos 342.03, tl 356.74
== 08_claims.test.sql: plan 1..15, 15 run, 0 failed
```

`python spec/spec.py` → `ok: 113 tables, …, 2476 schema tests`. `git diff --stat` → `2 files changed, 90 insertions(+), 2 deletions(-)`: the migration's comment and `08_claims.test.sql`. The scratch container was removed.

**At apply:** if P1-T06r is already on p1-foundation, 08_claims #13 to #15 run against the real rule. The checklist (section 9) now says so.

### 0.2 After sign-out: storage policy, Realtime and signed URLs (P1-T06r QA and security I-2)

I used only the private scratch container, as before, never the shared database. P1-T06r's real `13b_session_check.sql` was applied in scratch, read from 332975f with `git show`. p1-t09 was not merged; that waits for your go.

#### 1. Storage policies go through `current_person_id()`

The draft's `attachments_bucket_select` let an uploader read their own files by `owner_id = auth.uid()`. So did `can_attach_to_thread` and `private.guard_attachment_insert`. A token whose session had ended, or of an exited person, still matched.

- **Fixed.** A new `public.is_my_upload(owner_id)` (definer, stable) is true only when `owner_id` is the auth user of the person `current_person_id()` returns. The policy and both functions use it.
- **Narrower read.** A file not yet attached is readable only by its uploader, and only while they could still attach it: they read the remark and it is still open. An attached file is read by the remark's readers.
- **Not changed:** the upload policy, which already went through `can_upload_thread_file` and so `current_person_id()`.

Tests:
- **01_shape #26:** no policy in `public`, `storage` or `realtime` mentions `auth.uid()`, `auth.jwt()` or `request.jwt.*`. It passes, so P1-T04's policies are clean too.
- **01_shape #27:** the same holds for the P1-T09 storage, attachment and realtime helpers (`prosrc`).
- **09_sessions #5 (new file):** the uploader whose session row is deleted cannot read their own file. #4 to #7 also show the signed-out token cannot read the attached file, cannot attach or upload, cannot reply, gets no badge counts and no mention answers. #8 is a control: the TL's live session is unaffected.

#### 2. A Realtime private channel joined before sign-out

| Route | What it carries | After the session ends |
|---|---|---|
| `postgres_changes` on `thread_messages`, `threads`, `message_reactions`, `notifications` | all message content | **Stops.** P1-T06r security I-2: `realtime.apply_rls` re-runs RLS with the subscription's stored claims on every change, so `current_person_id()` is null for a dead session. 09_sessions #4 runs that same RLS with the same claims: 0 messages, 0 notifications, 0 remarks |
| Joining or sending on `thread:<id>` (broadcast, presence) | typing and presence only, never message text | **New joins and sends are refused.** `can_use_realtime_topic` is false for a dead session (09_sessions #4: topic 0) |
| A channel joined **before** sign-out | the same typing and presence events | **The limit, documented.** Realtime decides private-channel access at join (I-2), so a socket joined before sign-out may keep getting typing and presence events until its token's `exp`: at most `auth.jwt_expiry` = 3600 s (config, per 13b's header). Not verified live: pgTAP cannot hold a socket open |

Plans for the last row:
- **Live test at apply,** on the local stack under the lock: join `thread:<T1>` as the Employee, sign out, broadcast as the TL, and record whether it arrives and when the channel closes. I will report the observed behaviour.
- **Mitigations for other paths** (not in my write paths):
  - the web app removes all channels and closes the socket on sign-out (the task that builds the Realtime client);
  - a shorter `jwt_expiry` would shorten the window (config owner).

#### 3. Attachments use short-lived signed URLs

Done in the database:
- The bucket is private (01_shape), so there are no public URLs.
- Storage checks the select policy before it signs a URL. After sign-out, no new URL can be made (09_sessions #4 and #5).
- Nothing in the database stores a URL to a stored file: `attachments` has only `storage_path` (spec), and a message refers to a file by `{name, path}`.
- **New:** the message guard refuses a `{name, url}` link into Storage (`/storage/v1/object/…` signed or public, `/storage/v1/render/…`) with "Attach the file instead of a link to it (docs/03 §2)" (06 #14). So a bearer link cannot be saved where it would outlive sign-out.

Not in the database: Storage takes the expiry from the caller (`createSignedUrl(path, expiresIn)`); the database cannot cap it. Needed from the task that shows attachments in the RemarkWindow:
- sign each file when it is shown, with a short expiry (suggested 60 s);
- never store, cache or log signed URLs.

Recorded in section 8.

#### Evidence (scratch)

```
### A: this branch (no P1-T06r)
== 01_shape.test.sql: plan 1..27, 27 run, 0 failed
== 02_visibility … 05_status: 26, 31, 32, 29 — 0 failed
== 06_attachments_realtime.test.sql: plan 1..20, 20 run, 0 failed
== 07_badges.test.sql: plan 1..14, 14 run, 0 failed
# thread_badges_for, 50 keys on the seed, median of 5 runs (ms): emp 4.41, founder 7.95, hos 14.34, tl 4.37
== 08_claims.test.sql: plan 1..15, 15 run, 0 failed
== 09_sessions.test.sql: plan 1..9, 9 run, 5 failed      (#4 to #8: without P1-T06r a deleted session changes nothing:
   have: files 2 | topic 1 | messages 1 | notifications 1 | remarks 1)
### B: this branch + P1-T06r's 13b_session_check (from 332975f)
== 01_shape 27/27, 02 26/26, 03 31/31, 04 32/32, 05 29/29, 06 20/20, 07 14/14, 08 15/15
# thread_badges_for, 50 keys on the seed, median of 5 runs (ms): emp 4.58, founder 4.03, hos 13.81, tl 3.82
# thread_badges_for, 50 keys, every task with remarks, median of 5 runs (ms): emp 401.46, founder 41.29, hos 350.45, tl 371.67
== 09_sessions.test.sql: plan 1..9, 9 run, 0 failed
### C: B + the draft's old auth.uid() select policy put back (scratch only)
not ok 26 - no policy in public, storage or realtime reads auth.uid(), auth.jwt() or request.jwt.* directly
#         (storage.objects.attachments_bucket_select)
not ok 4 - signed out, same token: … have: files 1 | topic 0 | messages 0 | notifications 0 | remarks 0
not ok 5 - signed out: the uploader cannot read their own file (P1-T06r QA)   have: 1  want: 0
```

09_sessions fails on this branch until p1-foundation (P1-T06r) is merged. That merge comes before apply, and the file says so in its header. I did not add a skip, so a missing session check fails loudly.

- **Existing suite** (branch state, rebuilt): unchanged. Everything passes except the 6 approved placeholder assertions. `auth_hook` 172/172, `23_platform` 49/49, `01_grants` 30/30, `00_spec_columns` 2476/2476.
- `python spec/spec.py` → `ok: 113 tables, …`.
- `git diff --stat` → `3 files changed, 64 insertions(+), 11 deletions(-)` (the migration, 01_shape, 06), plus the new `09_sessions.test.sql`.
- The scratch container was removed.

### 1. Changed files

| File | What |
|---|---|
| `supabase/migrations/20261222185354_07_threads.sql` (new, `supabase migration new 07_threads`, 1,768 lines after the update) | Sections A to M: schema `threads`, constants, visibility, notify, status rules and fan-out triggers, the 12 thread policies, column grants, RPCs, auto-resolve, storage bucket and policies, the attachments insert path, indexes, grants |
| `supabase/migrations/20261222185355_11_realtime.sql` (new, 42 lines) | Publication `supabase_realtime` (+4 tables), `can_use_realtime_topic`, 2 policies on `realtime.messages` |
| `supabase/tests/threads/01_shape.test.sql` (25 tests) | Catalogue shape: policies, functions, grants, triggers, bucket, publication, realtime policies, indexes, claim-switch call sites |
| `supabase/tests/threads/02_visibility.test.sql` (26) | Record visibility per type, per seeded user; `can_see_record` 'thread', 'kpi', 'page', 'alert' |
| `supabase/tests/threads/03_policies.test.sql` (31) | Select, insert, update, delete matrices on the 4 tables |
| `supabase/tests/threads/04_notify.test.sql` (32) | N4, N5, N13, mentions, watchers, mute, escalation, `notify()` filters |
| `supabase/tests/threads/05_status.test.sql` (29) | Status machine, N6, N7, reassign, reply-by, cancel |
| `supabase/tests/threads/06_attachments_realtime.test.sql` (19) | Storage upload and read, attachments insert path, message attachments, realtime topics |
| `supabase/tests/threads/07_badges.test.sql` (14) | `thread_badges_for` counts, unread, KPI anchors, limits, timing |
| `supabase/tests/threads/09_sessions.test.sql` (9, added after the draft; needs P1-T06r) | After sign-out: storage files (own upload included), attaching, uploading, realtime topic, published tables, replies, badges, mentions; notifications still written |
| `supabase/tests/threads/08_claims.test.sql` (15, added after the draft) | Claim switching: transaction-local only, restored on normal and error paths, computed people only, not callable from the API, no `session_id` carried to a recipient (P1-T06r) |
| `orchestration/reports/P1-T09-build.md` | This report |

No table, column or enum was added, so `spec/spec.py` is unchanged. No file outside the write paths was modified.

### 2. Design

#### 2.1 Visibility is on the record's content (coordinator instruction)

A remark is readable only by people who may read the **content** of the record it is on. Being a participant (raiser, owner, watcher, mentioned) never widens access. If someone loses access to the record, they lose its remarks too. For example, the seeded Talent user is a watcher on two fixture remarks and reads 0 of them (03_policies).

- **Dispatcher.** `public.can_see_thread_record(record_type, record_id, page_key)` is security definer and stable. It is the only check behind every thread policy, RPC, notification and realtime topic:
  - signed out → false;
  - `page` → `can_see_page(page_key)`, and only when there is no record id;
  - `kpi` → `can_see_kpi_scope` on the person or department scorecard;
  - `alert` → `can_see_alert_for(owner, rule)`;
  - the 10 business types (brand, task, opportunity, invoice, ad_account, content_item, studio_item, project, meeting, person) → the seam `threads.record_content_readable`;
  - anything else → false.
- **The seam, `threads.record_content_readable(type, id)`.** This is the one place where P1-T04 round 2's content-level check plugs in: `private.can_read_record_content(record_type, record_id)` (coordinator decision). It is marked `TODO(P1-T04r2)`. Until then it calls the P1-T03 definer helpers (`can_see_brand`, `can_see_task`, and so on).
  - None of the 10 types is in P1-T04's list of tables with hidden columns.
  - The one column-hidden field among them, `opportunities.contact_email`/`contact_phone`, is never shown by a remark. The label is `code · name`.
- **What P1-T04 round 2's function must provide.** It must be callable from a security definer function and decide from `current_person_id()`.
  - `threads.person_sees(person, …)` answers "may this other person see it" (used by notify, mentions, default owners) by switching `request.jwt.claims` for the call. `current_user` stays the function owner during the switch.
  - So a check that relies on the caller's RLS (security invoker) would answer for the owner, not the person. The current `can_see_record` is invoker, which is why the seam does not call it.
  - The switching rules and the people it may switch to are in section 0.
- **`can_see_record` (create or replace, still invoker, same signature).** It gains 3 types, each with content meaning:
  - `thread` → `can_see_thread(id)`: readers of the record's content;
  - `kpi` → readers of the scorecard;
  - `page` → false, because a page is not a record (page remarks are read through the thread policies);
  - `alert` stays refused, as P1-T04 decided;
  - the other types are P1-T04's map verbatim.
- **Pages.** `threads.pages()` lists the 16 page keys with the roles and departments that read them. Founder and Business Head read every page; unknown keys → false.
  - `people` and `performance`: HR only (plus Founder and Business Head).
  - `reviews`: Founder and Business Head only (open question 3).

#### 2.2 Status machine (docs/03 §1, exactly the diagram)

| From → to | How | Who |
|---|---|---|
| open → answered | the owner (assignee) replies | automatic (a direct update to `answered` is refused for everyone) |
| answered → open | the raiser replies | automatic |
| open, answered, reopened → done_check | update | the owner only |
| done_check → resolved | update, or `threads.auto_resolve()` after 3 working days with no raiser message | the raiser, or a manager of the record's owner (`in_line_of`, not the owner themself) |
| open, answered → resolved | update | as above |
| done_check → reopened ("not done") | update | the raiser only |
| resolved → reopened | update | anyone who is a participant |
| open → cancelled | update | the raiser only |
| reopened → answered | the owner replies | automatic (docs/03 rule: "Replying moves it to answered", open question 19) |

- **System line.** Each move writes a system line, for example "Jai T. marked this done. Isha T., please check it." or "Resolved automatically: no reply from the person who raised it for 3 working days after it was marked done." `resolved_at` and `resolved_by` are stamped; `resolved_by` is null for auto-resolve.
- **Overdue** = not a note, status open or reopened, `due_at < now()`. It is computed in `thread_badges_for`, never stored.
- **Notes** have no owner, no reply-by and normal priority. They never go overdue and notify only on @mention.
- **Immutable after creation:** the record, page, anchor, label and type. Replies are refused on resolved and cancelled remarks, so a person reopens first.

#### 2.3 Default owner, reply-by, participants

- **Default owner** (`threads.default_owner`):
  - the record's owner from `threads.record_facts` (task assignee, brand AM, opportunity owner, and so on);
  - for a page, `settings.page_owners` (department lead, else unit head; a role means the one person holding it, else none);
  - kept only if that person has access and can read the record.
  - Invoices and people records have no default owner, so the writer picks (open question 12).
- **Reply-by** (`threads.default_due`), on the owner's working calendar:
  - instruction and question: end of the next working day;
  - feedback and decision: end of the second working day;
  - escalation: 4 working hours.
  - A reply-by in the past is refused.
- **Participants** are written only by the workers. People can add only themselves, as watchers.
  - raiser = the person who started it;
  - assignee = the owner;
  - for an escalation, the owner's manager joins as a watcher;
  - repliers become watchers;
  - mentioned people are added.
  - Role upgrades: assignee beats watcher beats mentioned. On reassign, the old owner stays as a watcher.

#### 2.4 `threads.notify()` (definer; executable only by the owner)

1. It validates the kind against the 28 spec kinds, the reason, the priority and the title.
2. It drops the actor, nulls and duplicates.
3. It drops every recipient who cannot read the remark's record (or the alert, or the given record), checked as that person through `threads.person_sees`. Unlinked people (no `auth_user_id`) are never told (open question 5).
4. It drops muted participants for mutable kinds when the reason is `reply` or `watching`.
5. **Grouping**, per recipient, as a sliding 10-minute window: a notification joins `<base>:<stamp>` if that recipient's newest notification with that base is under 10 minutes old; otherwise it starts a new group. Replies use the base `thread:<id>:reply` (N5).
6. It inserts with the title cut to 200 characters and the body to 280. The link is the record's page plus `thread=<id>&msg=<id>`.

**Fan-out** (the triggers call `notify`):

| Event | Who is told |
|---|---|
| First message | the owner: `remark_assigned`, or `remark_escalation` (critical) to the owner and the manager |
| Reply | the raiser and owner (reason `reply`) and watchers (reason `watching`) |
| Mention | each mentioned person not already told |
| Reassign | the new owner |
| done_check | the raiser |
| Resolved or reopened | the owner (reason `assigned`) and the raiser (reason `reply`) |
| Cancelled | the owner |
| A removed message | the bodies of its notifications are blanked |
| Any event on a note | only mentions |

#### 2.5 Badges: `thread_badges_for(keys jsonb)`

- **Input:** an array of up to 500 keys `{record_type, record_id | page_key, anchor?}`. More is refused with 22023; a non-array returns no rows; signed out returns no rows.
- **Output:** one row per distinct key with `open_count`, `unread_for_me`, `overdue` and `escalation`. Keys the caller cannot read return zeros.
- **Cost:** visibility is checked once per key, and only for keys that have a remark that is not cancelled. A key without remarks costs one index probe.

#### 2.6 `threads.auto_resolve()`

For each done_check remark whose latest done_check line is older than 3 working days, with no raiser message since, it sets the status to resolved. It returns the count. It runs hourly; the cron entry belongs to P1-T12. Authenticated callers get 42501.

#### 2.7 Realtime (`*_11_realtime.sql`)

- **Publication:** `notifications`, `threads`, `thread_messages` and `message_reactions` are added to `supabase_realtime`. Postgres changes respect RLS, so each person receives only rows they can read: notifications go only to the recipient, messages only to the remark's readers (06 tests 17 and 18).
- **Topics:** `thread:<uuid>` only, a private channel for typing and presence. `public.can_use_realtime_topic(topic)` accepts exactly `^thread:<uuid>$` when `can_see_thread` is true for the caller.
- **Policies** on `realtime.messages`:
  - `thread_topics_select` (receive) and `thread_topics_insert` (send);
  - both for authenticated, broadcast and presence only, checking `can_use_realtime_topic(realtime.topic())`.

#### 2.8 Files on remarks

- **Bucket `attachments`:** private, 25 MB, with a MIME allowlist (pdf, png, jpeg, webp, gif, text, csv, docx, xlsx, pptx); no HTML, SVG, scripts or archives.
- **Storage policies:**
  - upload to `thread/<remark>/<uuid>/<file>` on a remark the caller reads that is still open, answered, done_check or reopened;
  - read: the uploader, plus the remark's readers once the file is attached;
  - no update or delete policy.
- **Attachments insert path:**
  - `attachments_insert` allows `record_type = 'thread'` only, with size 1 to 26214400, through `can_attach_to_thread`: only the uploader, only once, only in that remark's folder;
  - `attachments_20_guard` fills `mime` and `size_bytes` from the stored object, not from the browser;
  - other record types stay closed until their own tasks open them (open question 10).
- **Message `attachments`:** at most 3, each `{name, path}` of a file attached to this remark or `{name, url}` with https.

#### 2.9 Writes: guards and column grants

- **Column grants.** Table-level UPDATE is revoked; authenticated may change only:
  - `threads`: status, assignee_id, due_at, priority;
  - `thread_messages`: body, removed_at;
  - `thread_participants`: last_read_at, muted;
  - `message_reactions`: emoji.
- **Guards** (`private.guard_*`, invoker, active only for `current_user = 'authenticated'`) enforce:
  - the move rules in 2.2 through `thread_rights`;
  - a typed remark needs an owner who can read the record;
  - the reply-by is in the future;
  - message status, length (1 to 4,000), mentions (at most 20) and attachments;
  - a removed message is final; an edit keeps the first `original_body`.
- **Refusals that carry a reason:**
  - mention or owner without access: 42501 "Kavya T. can't see this record (docs/03 §1)" (N13);
  - a person the caller cannot name shows as "Someone".
- **Workers** (`threads.*`, definer) fill the derived columns, participants, system lines and notifications. No definer function sets `created_by`, `updated_by`, `created_at` or `updated_at`.

### 3. Acceptance criteria and how each is met

| Criterion (BUILD_PLAN P1-T09) | How | Evidence (scratch) |
|---|---|---|
| Status rules | triggers `threads_10/11`, guard `threads_20`, `thread_rights` | 05_status 1–12, 19–21, 25–29; 03_policies update matrices |
| Default owner and reply-by | `threads.default_owner`, `threads.default_due` | 03_policies labels and owners; 04_notify escalation (due = `add_working_hours(now(), 4, emp)`); 05 #25–28 |
| Participants | `threads.add_participant`, `after_thread_*`, `after_message_insert` | 04_notify escalation participants; 05 #26 (old owner keeps watching) |
| `thread_badges_for(keys)` | Section I | 07_badges 2–7, 11–14 |
| Badge: 50 keys under 50 ms on the seed | visibility only for keys with remarks; indexes in Section L | 07 #9: seed median max **22.24 ms**. Worst case (every task with remarks): **380–503 ms** for non-top users, see section 6.3 and open question 18 |
| `notify()` with grouping and visibility check | Section F | 04_notify: drops actor, duplicates, nulls and HR (1 of 5 kept); grouping 5→1 and a new group after 11 min |
| `threads.auto_resolve()` | Section J | 05_status 13–19 (N7) |
| Realtime publication and `realtime.messages` policies | `*_11_realtime.sql` | 01_shape (publication 4 tables, 2 policies); 06 #14–18 |
| Replace P1-T04's deny-all policies on the 4 tables | `alter policy` ×12, names kept, 3 per table | 01_shape; 03_policies (31) |
| Attachments insert path | Sections G and K | 06 #2–13 |
| 'thread', 'page' and 'kpi' in `can_see_record`; 'alert' refused | Section C | 02_visibility |
| pgTAP N4 | assigning notifies exactly the owner, not the actor | 04_notify: one `remark_assigned` to emp, "Isha T. assigned you an instruction on KG-1001 · Draft the January content calendar for Demo Foods", link `/tasks/KG-1001`, `thread=…&msg=…`; only the recipient reads it. The "bell within 2 s" part is realtime delivery and UI (P1-T10 e2e) |
| pgTAP N5 | grouping | 04_notify: 5 replies → 1 `group_key`; aged 11 min → new group |
| pgTAP N6 | overdue, then a reply clears it | 05 #23–24: `1 true` → reply → `answered`, `1 false` |
| pgTAP N7 | done_check + 3 working days → resolved with a system line | 05 #15–19: returns 1; controls (marked done today; raiser answered) are not resolved; system line; raiser and owner told; second run returns 0 |
| pgTAP N13 | mention without access blocked with the reason | 04_notify: "Kavya T. can't see this record (docs/03 §1)"; `thread_mention_check` lists who can see; HR gets an empty answer on a record HR cannot read |

### 4. Policies by table and role

None of the 4 tables has a DELETE policy. A delete by anyone fails (03_policies: 42501 for all 14 users on all 4 tables).

| Table | Select | Insert | Update |
|---|---|---|---|
| threads | `can_see_thread_record(record_type, record_id, page_key)`: readers of the record's content or the page | same, plus `can_start_remark(type)`: a note for anyone who reads the record; typed remarks only for the raiser roles; the guard requires an owner who can read it | same, using and check; columns status, assignee_id, due_at, priority; who may make which move: 2.2 and `thread_rights` |
| thread_messages | `can_see_thread(thread_id)` | `author_id = me`, `kind = 'message'`, no system_event, readable remark; the guard checks status, body, mentions, attachments | own messages only (`author_id = me`, kind message, still readable); columns body, removed_at |
| thread_participants | `can_see_thread(thread_id)` | `person_id = me`, `role = 'watcher'`, readable remark (Watch) | own row on a remark still readable; columns last_read_at, muted |
| message_reactions | `can_see_message(message_id)` | `person_id = me`, emoji in (ack, thumbs_up, eyes), `can_react_to` (a live person's message) | own reaction; column emoji; check as insert |

**By role**, using the rules above. Raiser roles: Founder, Business Head, DMH, OH, Head of Sales, Team Lead, AM, HR. The right-hand column is for the example remark T1: an instruction by the TL on task KG-1001, whose owner is the Employee.

| Role | Starts a note / typed remark (on records they read) | Read and reply on T1 | Moves on T1 |
|---|---|---|---|
| Founder, Business Head | note / typed | yes | resolve; reassign; change priority and reply-by |
| Digital Marketing Head | note / typed | yes | resolve (manager of the owner); reassign |
| Operations Head, Head of Sales | note / typed | no (cannot read KG-1001) | none |
| Sales Exec, Sales Ops | note only | no | none |
| Account Manager | note / typed | yes | reply only (resolve 42501, priority 42501) |
| Team Lead (raiser) | note / typed | yes | resolve, cancel (open), "not done" (done_check), reassign |
| Employee (owner) | note only | yes | mark done; reply (→ answered); reopen once resolved |
| HR | note / typed | no | none |
| Talent, Finance, Portal Admin | note only | no | none |

### 5. Test plan and expected results per seeded user

Each matrix lists the 14 seeded users in this order: founder, bh, dmh, oh, hos, exec, ops, am, tl, emp, hr, talent, fin, admin. 1/0 means a row or no row, a number is a row count, and 42501 means refused.

**02_visibility (26)**
- `can_see_thread_record` equals `can_see_record` on all 74 fixture records for every user: 0 differences.
- Tasks visible: `40 40 16 1 14 4 3 18 20 15 4 2 2 1`.
- Task KG-1001: `1 1 1 0 0 0 0 1 1 1 0 0 0 0`.
- Person (Employee) and KPI scorecard (Employee): `1 1 1 0 0 0 0 0 1 1 1 0 0 0`.
- Alert fixture: `1 1 1 0 0 0 0 0 1 1 0 0 0 0`; `can_see_record('alert')` gives 0 for all.
- Pages:
  - sales `1 1 0 0 1 1 1 1 0 0 0 0 1 0`;
  - people `1 1 0 0 0 0 0 0 0 0 1 0 0 0`;
  - content `1 1 1 1 1 0 0 1 1 1 0 0 0 0`;
  - tasks `1 1 1 1 1 1 1 1 1 1 1 1 1 0`;
  - reviews: top only;
  - an unknown page, or a page with an id → 0; `can_see_record('page')` gives 0.
- Threads read: `2 2 2 0 0 0 0 1 2 2 1 0 0 0` (talent is a participant and still reads 0); participants the same.

**03_policies (31)**
- Fixtures: T1 (TL instruction on KG-1001, plus a reply), T2 (Employee note on brand b2), T3 (BH instruction on the page `people`, owner HR), T4 (HR feedback on the Employee's person record, owner TL).
- Rows read:
  - threads `4 4 2 0 1 0 1 2 3 3 2 0 1 0`;
  - messages `5 5 3 0 1 0 1 3 4 4 2 0 1 0`;
  - participants `9 9 6 0 1 0 1 4 7 7 5 0 1 0`;
  - reactions `2 2 1 0 1 0 1 2 2 2 0 0 1 0`.
- Inserts: a note; an instruction (Employee 42501); an owner who cannot read (all 42501); type 'thread' (22023); a nonexistent record (42501); replies; a system line (42501); a message in someone else's name; watch (TL and Employee 23505, already in); reactions and a bad emoji.
- Updates:
  - priority `1 1 1 0 0 0 0 42501 1 42501 0 0 0 0`;
  - anchor 42501;
  - cancel of an answered remark refused;
  - message edit: the author only;
  - kind 42501;
  - muted: TL and Employee only;
  - role 42501;
  - reaction emoji: Employee only.
- Deletes: 42501 for everyone.

**04_notify (32):** N4, N5, N13, the mention, watcher and mute flow (Talent and an unlinked DMH are never told), escalation (urgent, 4 working hours, the TL watching, critical notifications to the Employee and TL), notes notify only mentions, the `notify()` filters, and 42501 for authenticated on `notify` and `auto_resolve`.

**05_status (29)**, on T1:
- done_check `42501 42501 42501 0 0 0 0 42501 42501 1 0 0 0 0`;
- resolved `1 1 1 0 0 0 0 42501 1 42501 0 0 0 0`;
- cancelled: TL only;
- answered and reopened from open: nobody;
- done_check → reopened: TL only;
- resolved → reopened `42501 42501 42501 0 0 0 0 42501 1 1 0 0 0 0`;
- a reply on a resolved remark: refused for all;
- also N6 and N7, reassign (HR refused with the reason, the AM accepted), past reply-by refused, a note never gets an owner, cancel.

**06_attachments_realtime (19)**
- Storage upload into the remark's folder: `1 1 1 42501 42501 42501 42501 1 1 1 42501 42501 42501 42501`.
- An attached file is read by `1 1 1 0 0 0 0 1 1 1 0 0 0 0`.
- Attach someone else's file: only the uploader succeeds. A second attach, other record types and other paths are refused for everyone.
- `mime` and `size_bytes` come from the object.
- Message attachments: a file, a link, http (refused), 4 attachments (refused), a mixed entry (refused).
- Realtime topic `thread:<T1>`: `1 1 1 0 0 0 0 1 1 1 0 0 0 0`; every other topic: 0 for all.

**07_badges (14):** counts and unread for the TL, Employee and HR on 8 keys (including KPI anchors `kpi:EMP-01` and `kpi:EMP-02`); `mark_threads_read` (1 left unread, its notification read); limits; timing; totals over the 50 keys: Founder 84, Employee 34, TL 44; one row per key.

### 6. Commands run and real output (scratch container, NOT the shared database)

#### 6.1 Scratch setup

- **Container:** `p1t09-scratch` from the image already on the machine, `public.ecr.aws/supabase/postgres:17.12.0.009`, run with `--rm`, no published port and a random password (never printed). Built by a script in the session scratchpad: all migrations of this branch, then the seeds.
- **Scratch-only stand-ins** for the service schemas the CLI normally creates (they are not part of any migration):
  - `storage.buckets` and `storage.objects`;
  - `realtime.messages` and `realtime.topic()`;
  - `auth.identities`, `auth.sessions` and `auth.refresh_tokens` columns;
  - `auth.uid()` replaced with the auth service's version, which reads `request.jwt.claims ->> 'sub'`. The image's old version reads only `request.jwt.claim.sub`, so every impersonated read returned 0.
- The container was removed at the end: `docker rm -f p1t09-scratch` → `p1t09-scratch`.

#### 6.2 P1-T09 tests (final run, migration unchanged since rebuild)

```
migrations ok
seeds ok
== 01_shape.test.sql: plan 1..23, 23 run, 0 failed
== 02_visibility.test.sql: plan 1..26, 26 run, 0 failed
== 03_policies.test.sql: plan 1..31, 31 run, 0 failed
== 04_notify.test.sql: plan 1..32, 32 run, 0 failed
== 05_status.test.sql: plan 1..29, 29 run, 0 failed
== 07_badges.test.sql: plan 1..14, 14 run, 0 failed
# thread_badges_for, 50 keys on the seed, median of 5 runs (ms): emp 4.84, founder 8.17, hos 22.24, tl 4.72

# thread_badges_for, 50 keys, every task with remarks, median of 5 runs (ms): emp 502.77, founder 46.21, hos 380.87, tl 418.21
== 06_attachments_realtime.test.sql: plan 1..19, 19 run, 0 failed
```

In that same run, 06 first failed 2 tests (#17 and #18). Their expected counts were mine and wrong: the test adds a second message (#13), so readers see 2 messages and the Employee has 2 notifications. I corrected the expected values, and the re-run gave 19 of 19.

The run before it failed, and these changes were made:
- **Code: a message with an https link failed** with `2201B: invalid regular expression: invalid repetition count(s)`. `{1,2000}` is over Postgres' limit of 255, so the code now uses `+` and checks `length() <= 2000`.
- **Code: a system line had a double period:** "assigned this to Harish T..". It now reads "Isha T. made Harish T. the owner."
- **Code: badges with 50 keys took 52 to 437 ms** (median, by user). Visibility is now checked only for keys that have remarks.
- **Tests:** "the last system line" relied on `created_at` order, but all rows in one test transaction share `now()`. Subqueries in the same statement as a write did not see it (snapshot). N7 aged only the done_check lines, so the raiser's earlier message counted as "after" them. Plan counts were 30→29 and 20→19.
- **Wording:** the N4 title "assigned you a instruction" now reads "assigned you an instruction" (`threads.type_phrase`).

#### 6.3 Badge timing in context

The worst case is bound by P1-T03's `can_see_task`, which is one call per task key. I measured it in the same container, as the Employee, best or median of 3 to 5 runs:

```
auth: can_see_task x 40 | 376.55
auth: select tasks (RLS) | 322.13
auth: in_line_of x 40 | 278.59      (later run: 24.06, so the machine load varies)
can_see_task x 40 | 850.35          (later run)
in_line_of (language sql) x 40 | 24.06
same body, plpgsql x 40 | 23.18
```

- Reading the same 40 tasks under P1-T04's own RLS (`select count(*) from tasks`) costs as much as the badge worst case.
- The cost is in the `can_see_task_row` chain, not in planning `language sql` helpers: a plpgsql copy of `in_line_of` costs the same.
- The machine was busy: the shared stack showed 10 to 22% CPU per container.

Badges therefore meet the plan's target on the seed. They do not meet it when every one of 40 task keys has remarks, and fixing that belongs to P1-T03's or P1-T04's helpers (open question 18). It must be measured again at apply on the shared database.

#### 6.4 Existing tests, run with my migrations (scratch)

```
== auth_hook.test.sql: plan 1..172, 172 run, 0 failed      (after adding auth.refresh_tokens.session_id to the scratch stub)
== 00_search_path.test.sql: plan 1..9, 9 run, 0 failed
== 01_identity.test.sql: plan 1..45, 45 run, 0 failed
== 02_working_time.test.sql: plan 1..39, 39 run, 0 failed
== qa_p1t02_probes.test.sql: plan 1..46, 46 run, 0 failed
== 00_rls_guard.test.sql: plan 1..2, 2 run, 0 failed
== 01_grants.test.sql: plan 1..30, 30 run, 0 failed
== 02_policy_shape.test.sql: plan 1..16, 16 run, 0 failed
== 03_policy_shape_t04.test.sql: plan 1..36, 36 run, 1 failed
not ok 21 - threads: deny-all placeholder until P1-T09
== 10_org.test.sql: plan 1..98, 98 run, 0 failed
== 11_clients.test.sql: plan 1..31, 31 run, 0 failed
== 12_catalogue.test.sql: plan 1..54, 54 run, 0 failed
== 13_sales.test.sql: plan 1..60, 60 run, 0 failed
== 14_billing.test.sql: plan 1..15, 15 run, 0 failed
== 15_work.test.sql: plan 1..78, 78 run, 0 failed
== 16_agency.test.sql: plan 1..78, 78 run, 0 failed
== 17_studio.test.sql: plan 1..13, 13 run, 0 failed
== 18_tech.test.sql: plan 1..22, 22 run, 0 failed
== 19_insight.test.sql: plan 1..22, 22 run, 0 failed
== 20_management.test.sql: plan 1..30, 30 run, 0 failed
== 21_people.test.sql: plan 1..83, 83 run, 0 failed
== 22_collab.test.sql: plan 1..52, 52 run, 5 failed
not ok 7 - threads: nobody reads (placeholder, P1-T09)
not ok 8 - threads insert: nobody yet
not ok 9 - thread_messages insert: nobody yet
not ok 10 - thread_participants insert: nobody yet
not ok 12 - threads update: nobody yet
== 23_platform.test.sql: plan 1..49, 49 run, 0 failed
== 00_spec_columns.test.sql: plan 1..2476, 2476 run, 0 failed
== seed_shape.test.sql: plan 1..24, 24 run, 0 failed
== audit.test.sql: plan 1..90, 90 run, 0 failed
== qa_p1t05_probes.test.sql: plan 1..32, 32 run, 0 failed
```

The 6 failures are P1-T04's deny-all placeholder assertions, which say "until P1-T09". They now see the real policies.
- 22_collab #12 now gets 42501 rather than 0: it updates `person_id` and `anchor`, which the column grants no longer allow.
- I did not edit them: they are outside my write paths, and FILE_STRUCTURE says a builder never weakens or deletes a test. See section 8.

#### 6.5 Spec check and worktree

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
$ git status --short
?? supabase/migrations/20261222185354_07_threads.sql
?? supabase/migrations/20261222185355_11_realtime.sql
?? supabase/tests/threads/
$ git diff --stat
(empty)
```

Not run in phase 1: `supabase test db` on the shared database, the timing on the shared database, and lint, typecheck and e2e (no web code in this task).

### 7. Changed outside this task's own objects

None of these changes edits a P1-T04 file; all are in `*_07_threads.sql`.
- `public.can_see_record(text, uuid)`: `create or replace`, still invoker, same signature and grants. It adds 'thread', 'kpi' and 'page'; the rest is P1-T04's map verbatim.
- 12 policies, `alter policy` with names kept: `threads_*`, `thread_messages_*`, `thread_participants_*`, `message_reactions_*` (select, insert, update).
- `attachments_insert` (`alter policy`): was `with check (false)`.
- The UPDATE privilege of `authenticated` on the 4 thread tables changes from table level to column level.
- New objects in shared schemas:
  - bucket `attachments` and 2 policies on `storage.objects`;
  - 2 policies on `realtime.messages`;
  - 4 tables added to publication `supabase_realtime`;
  - 6 indexes;
  - triggers `attachments_20_guard` and 8 thread triggers.

### 8. Outside the write paths: needed from others

1. **The 6 P1-T04 placeholder assertions** (22_collab #7, #8, #9, #10, #12; 03_policy_shape_t04 #21): **approved by the coordinator**. At apply I update exactly these 6 to the P1-T09 expectations and list each one, old against new, in this report. Nothing else in P1-T04's tests changes.
2. **The `auto_resolve` hourly cron entry** belongs to P1-T12.
3. **The P1-T04 round 2 content-level check**, in definer form (section 2.1).
4. **The task that shows attachments (RemarkWindow):** sign each file when shown, with a short expiry (suggested 60 s); never store, cache or log signed URLs (section 0.2 item 3).
5. **The Realtime client:** on sign-out, remove all channels and close the socket. **The config owner:** consider a shorter `auth.jwt_expiry`, which bounds an already joined channel (section 0.2 item 2).

### 9. Apply checklist (for when the database lock is given)

1. Merge `p1-foundation` with P1-T04 round 2.
   - Re-sync my `can_see_record` copy with their final version. Otherwise my later `create or replace` would undo their changes.
   - Put their content check in `threads.record_content_readable`: `select coalesce(private.can_read_record_content(p_record_type, p_record_id), false)`. Check that it is definer and decides from `current_person_id()`, and re-run 02_visibility and 08_claims against it.
   - Re-check the 12 policies and `attachments_insert` against their final text.
2. Check the migration order: my two files must sort after every P1-T04 file. If round 2 adds later timestamps, re-create mine with `supabase migration new`.
3. Verify on the CLI stack:
   - the storage and realtime schemas exist before user migrations;
   - `supautils` lets `postgres` create the `storage.objects` and `realtime.messages` policies;
   - publication `supabase_realtime` exists.
4. Update exactly the 6 approved placeholder assertions (section 8), each listed old against new.
5. Run `supabase db reset` then `supabase test db`, and measure the badge timing and the `record_readers` cost on the shared database. With P1-T06r merged, 08_claims #13 to #15 and all of 09_sessions must pass against its real `current_person_id()`.
6. Live Realtime probe on the local stack (section 0.2 item 2): does a channel joined before sign-out keep getting broadcasts until `exp`? Report what is observed.

### 10. Open questions and the coordinator's decisions

| # | Question | Default used in the draft | Decision |
|---|---|---|---|
| 1 | Name and form of P1-T04 round 2's content check | Placeholder seam, `TODO(P1-T04r2)` | `private.can_read_record_content(record_type text, record_id uuid)`: definer, from `current_person_id()`, false for unknown types. Keep the placeholder until it lands; 'thread', 'kpi' and 'page' stay in `can_see_thread_record` |
| 2 | Do participants keep seeing a thread (docs/03 §1)? | Participation never widens | Accepted |
| 3 | Who reads which page | Narrow: `people` and `performance` HR plus top; `reviews` top only | Accepted |
| 4 | `can_see_record('page')` | false | Accepted |
| 5 | People without a linked login | Never told, mentioned or made owner | Accepted |
| 6 | Reaction names | The spec's ack, thumbs_up, eyes | Accepted |
| 7 | Un-react without a delete | Change, not remove | Accepted |
| 8 | Audit rows from read-state and counters | Left audited | Stays audited; audit volume review goes to the performance task |
| 9 | Notification kinds copied into SQL | Copied and pinned | Copy and pin now; spec.py generation is P1-T12 (`TODO(P1-T12)` in the code) |
| 10 | Attachments on other record types; MIME list | Threads only; the listed types | Accepted |
| 11 | Replies on resolved or cancelled remarks | Refused; reopen first | Accepted |
| 12 | Default owner for invoices and people records | None | Accepted |
| 13 | A page owner given as a role held by several people | None | Accepted |
| 14 | Reasons on status notifications | Owner `assigned`, raiser `reply` | Accepted |
| 15 | "critical" vs `urgent` | Escalation = `urgent`, critical notification | Accepted |
| 16 | Badges as a function or a view | Function, at most 500 keys | Accepted |
| 17 | The 6 placeholder assertions | Left as they are | Approved: update exactly those 6 at apply, listed old against new |
| 18 | Badge worst case | Target met on the seed | Criterion met. The cheaper `can_see_task` goes to P1-T04p; report the worst case honestly (section 0 and 6.3) |
| 19 | reopened → answered on the owner's reply | Allowed | Accepted |
| 20 | Escalation reply-by | 4 working hours; stays urgent | Accepted |

New, for the coordinator (from the claim-switching rules): the N13 checks now cost one `person_sees` per person with access. With 14 people in scratch, `record_readers` on a task takes 155 ms (section 0). If that is too slow at company scale, the clean fix is a person-parameterised content check from P1-T04 round 2 (no switching at all). Default: keep `record_readers` and measure at apply.

## Apply

Applied on the shared local stack under the database lock, from worktree `admin_panel-p1-t09`, branch `p1-t09` at fd5a236 (p1-foundation merged: P1-T04 rounds 1 to 3, P1-T05b, P1-T06r, P1-T06s) plus the uncommitted changes listed in A.1. No commit was made. No `.env*` file was read and nothing remote was called.

### A.1 P1-T04's content check wired in (checklist steps 1 and 2)

**What was stale.** The draft was built on P1-T04 round 1 (a0347f5). Since then P1-T04 round 2 made `public.can_see_record` a security definer alias of `private.can_read_record_content` (02b_rls_helpers_more, timestamp 20261222172907). The draft's 07_threads (20261222185354, later) still carried a `create or replace` of the round 1 version: security invoker, with its own 60-type map that reads each table under RLS. At reset it would have silently replaced P1-T04's alias and undone H-2 for reviews, attachments and alerts.

**Changes, all in this task's own files:**

| File | Change |
|---|---|
| `supabase/migrations/20261222185354_07_threads.sql` | The seam `threads.record_content_readable` (P1-T03 helpers, `TODO(P1-T04r2)`) is removed. `can_see_thread_record` calls `private.can_read_record_content(p_record_type, p_record_id)` directly for the ten record types. `can_see_record` is now P1-T04's alias plus the three P1-T09 types: `thread` → `can_see_thread`, `kpi` → the scorecard, `page` → false, everything else (alert included) → `private.can_read_record_content`. It is security definer, stable, `search_path = public, pg_temp`, language sql, and holds no copy of the map. Header and comments updated; the seam is dropped from the grants list. `git diff --stat`: 39 insertions, 110 deletions |
| `supabase/tests/threads/01_shape.test.sql` | The `can_see_record` shape test now asserts definer, stable, search_path, that every other type goes to `private.can_read_record_content`, and that the function reads no table itself (old: "still security invoker") |
| `supabase/tests/threads/02_visibility.test.sql` | The seam test now asserts that the dispatcher calls P1-T04's check and that the seam is gone. The expectations that change because P1-T04's check is narrower are in A.4 |

**Migration order.** The files sort `… 03_rls_platform (172926) < 05b_hardening (173754) < 07_threads (185354) < 11_realtime (185355) < 13b_session_check (195930) < 13c_ban_check (220622)`. Neither 07 nor 11 creates or replaces `current_person_id()`. Every call to it is late-bound (no `begin atomic` bodies), so 13b and 13c take effect for all thread functions and policies. 07 now replaces `can_see_record` only with a version that delegates to P1-T04's check. No reordering was needed and no new migration was added.

### A.2 The 6 placeholder assertions (checklist step 4, decision 17)

P1-T04 round 2 added tests to 03_policy_shape_t04, so its placeholder is now **#27** (it was #21 when the draft was written). The 22_collab numbers are unchanged. Assertions were changed only where they were placeholders, and the SQL under test is the same in each. #11 in 22_collab (reaction `'up'`) still passes unchanged, since `'up'` is not one of the three reaction names; its label still says "nobody yet". It is not one of the six, so I left it alone.

| Test | Old (P1-T04 placeholder) | New (P1-T09) | Why |
|---|---|---|---|
| 22_collab #7 | each of threads, thread_messages, thread_participants, message_reactions: `everyone('0')` | each: `want('1 1 1 0 0 0 0 1 1 1 0 0 0 0')` (Founder, BH, DMH, AM, TL, Employee) | The fixture remark is on task KG-1001. A remark and its children are read by the content readers of the record, exactly the six readers of task 1 in 24_security_r2. The TL (raiser) and the Employee (reacted) read it because they read the task, not because they are on it |
| 22_collab #8 | threads insert: `everyone('42501')` | `want('1 1 1 42501 42501 42501 42501 1 1 1 42501 42501 42501 42501')` | `threads_insert`: the record's readers may start a note (`can_start_remark('note')` is everyone signed in); everyone else is refused |
| 22_collab #9 | thread_messages insert: `everyone('42501')` | the same six readers 1, others 42501 | `thread_messages_insert`: a reply in one's own name by whoever reads the remark (N22) |
| 22_collab #10 | thread_participants insert: `everyone('42501')` | the six readers 1, except the TL `23505`; others 42501 | Oneself as watcher on a readable remark. The TL is already the raiser (one row per person), so the unique key refuses the second row |
| 22_collab #12 | the four updates: `everyone('0')` | message_reactions, thread_participants (`set person_id`) and threads (`set anchor`): `everyone('42501')`. thread_messages (`set body`): `want('0 0 0 0 0 0 0 0 1 0 0 0 0 0')` | UPDATE is granted only on columns (threads: status, assignee_id, due_at, priority; messages: body, removed_at; participants: last_read_at, muted; reactions: emoji), so `person_id` and `anchor` are refused for everyone. A message body is edited only by its author (the TL) |
| 03_policy_shape_t04 #27 (was #21) | the 12 deny-all policies (`false` / `false`) | the 12 policy expressions as pg_policies deparses them, read from the database after reset (`can_see_thread_record`, `can_see_thread`, `can_see_message`, `can_react_to`, `can_start_remark`, `current_person_id()`, the three reaction names, kind and system_event) | Pins P1-T09's policies exactly, as the placeholder pinned P1-T04's. There is still no delete policy (the query lists every policy on the four tables) |

Result (pass p2, after reset): `22_collab: 52/52`, `03_policy_shape_t04: 42/42`.

### A.3 What changes because the content check is now P1-T04's (needs confirmation)

Over the 74 fixture records and 14 users, the ten record types give the same answer as before for brand, task, opportunity, invoice, ad_account, studio_item, content_item, project and meeting. 02_visibility #2 and #3 pass unchanged: the 40 tasks are `40 40 16 1 14 4 3 18 20 15 4 2 2 1`, as tasks_select.

**One type changed: `person`.**
- **Draft:** a remark on a person record was read through `can_see_person`, the directory reach: self, the line, HR and top.
- **Now:** it is read as P1-T04's content check reads a person, which is people_private's content readers: **HR only**. This follows the coordinator's H-2 decision ("records about a person … not the directory"), and docs/03 §1 lists `person` among the restricted records.
- **Effects, all pinned:**
  - Only HR reads, replies to or owns a remark on a person record. The Founder, the BH, the person and their line do not.
  - HR cannot give such a remark to a manager. The owner check refuses with "Isha T. can't see this record (docs/03 §1)" (new 03_policies #3).
  - KPI remarks are unaffected. A person's scorecard is record type `kpi` (can_see_kpi_scope: the person, their line, HR and top), and 02_visibility #6 to #9 pass unchanged.

| Test | Old | New |
|---|---|---|
| threads/02_visibility #5 | person remark on the Employee: `1 1 1 0 0 0 0 0 1 1 1 0 0 0` | `0 0 0 0 0 0 0 0 0 0 1 0 0 0` (HR) |
| threads/02_visibility #22, #24 | threads and participants, task remark + person remark: `2 2 2 0 0 0 0 1 2 2 1 0 0 0` | `1 1 1 0 0 0 0 1 1 1 1 0 0 0` |
| threads/03_policies fixture T4 | HR's feedback on the Employee, owner the TL | owner HR. Giving it to the TL is now refused, and a new assertion pins that refusal (plan 31 → 32) |
| threads/03_policies #4 to #6 | threads `4 4 2 0 1 0 1 2 3 3 2 0 1 0`, messages `5 5 3 0 1 0 1 3 4 4 2 0 1 0`, participants `9 9 6 0 1 0 1 4 7 7 5 0 1 0` | `3 3 1 0 1 0 1 2 2 2 2 0 1 0`, `4 4 2 0 1 0 1 3 3 3 2 0 1 0`, `6 6 3 0 1 0 1 4 4 4 4 0 1 0` (T4 is read by HR only; it has 2 participants, HR and Talent) |
| threads/03_policies "thread_messages insert on a person remark" | `1 1 1 42501 42501 42501 42501 42501 1 1 1 …` | HR only |
| threads/01_shape #10, #11 | 23 functions in schema threads | 22 (the seam is gone) |

**Decision needed (coordinator):** keep remarks on person records HR-only, which is the default applied here because it is the narrower choice? Or give them the directory reach, which would need a `person` branch in `can_see_thread_record` and so a second rule beside P1-T04's?

**A bug the new fixture exposed, fixed.** A remark its raiser owns (now the normal case for HR on a person) turned `answered` on its own opening message, because the owner "replied". In `threads.after_message_insert`, the owner-reply rule now skips the opening message (`not v_first`; the variable was already computed). This changes nothing when the raiser and the owner differ: the opening message is the raiser's, so it never matched the owner. The 03_policies fixture pins it: T4 stays `open`.

### A.4 Reset and tests on the shared stack (checklist steps 3 and 5)

Every lock period started with `supabase db reset` from p1-t09 (exit 0 each time, 26 migrations, about 40 s). The lock was released between passes.

**Pass p1** (draft as merged, with only A.1 applied; the files run through psql):
```
01_shape 25/27 (#10, #11: 22 functions, want 23 — the seam removed)   02_visibility 23/26 (#5, #22, #24: person → HR only)
03_policies 0/31 (fixture: "42501: Isha T. can't see this record (docs/03 §1)" for HR's person remark owned by the TL)
04_notify 32/32  05_status 29/29  06_attachments_realtime 20/20  07_badges 14/14  08_claims 15/15  09_sessions 9/9
22_collab 47/52 (not ok 7, 8, 9, 10, 12 — the placeholders)   03_policy_shape_t04 41/42 (not ok 27 — the placeholder)
```
**Pass p2** (tests updated as in A.2 and A.3):
```
01_shape 27/27  02_visibility 26/26  03_policies 31/32 (not ok 2: T4 "answered" after HR's own opening message — the bug fixed in A.3)
04_notify 32/32  05_status 29/29  06 20/20  07_badges 14/14  08_claims 15/15  09_sessions 9/9  22_collab 52/52  03_policy_shape_t04 42/42
```
**Full suite** (reset 01:42:31Z, then `supabase test db` from the worktree; final code):
```
All tests successful.
Files=41, Tests=4189, 528 wallclock secs ( 1.37 usr  0.40 sys +  1.01 cusr  1.42 csys =  4.20 CPU)
Result: PASS
```
- **The 41 files:** auth 3, helpers 4, rls 20, schema 1, seed 1, threads 9, triggers 3. Every file reports ok.
- **The count:** p1-foundation (ffcdca7) has 32 files with 3985 planned tests. That is 3915 in 30 files before P1-T06r/s, plus `session_check` 41 and `ban_check` 29. The 9 threads files add 204: 27 + 26 + 32 + 32 + 29 + 20 + 14 + 15 + 9. 3985 + 204 = 4189.
- **P1-T06r and P1-T06s are now live,** not the draft's stand-ins. `08_claims` #13 to #15 (a switched claim carries no `session_id`) and all of `09_sessions` pass against the real `current_person_id()` of 13b and 13c.

**Checklist step 3 (CLI stack).** The reset applies 07 and 11 without error, so the storage and realtime schemas exist before the user migrations. supautils lets `postgres` create the `storage.objects` and `realtime.messages` policies, and the publication exists. 01_shape pins these, and the catalogue listing is in A.5.

**Spec, types, web:**
- `python spec/spec.py` gives `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`. Nothing generated changed (`git status` lists only the files in A.1 to A.3 and the types file).
- `supabase gen types typescript --local > web/src/types/database.ts`: exit 0, 5,422 lines, `+64` lines, all additions (the 18 new public functions: can_see_thread_record, thread_badges_for, start_thread and the rest).
- The scratch copy was made with `git archive HEAD web spec/schema.json supabase | tar -x`, then the regenerated `database.ts` was copied in, then `pnpm install --offline --frozen-lockfile` (exit 0).
- `pnpm typecheck`: exit 0 (`next typegen && tsc --noEmit`). `pnpm test`: `Test Files 20 passed (20)`, `Tests 411 passed (411)`. `pnpm lint`: exit 0.

### A.5 Badge timings and the record_readers cost (on the shared database)

`thread_badges_for`, 50 keys, median of 5 runs, in ms (from 07_badges' own diagnostics):

| Run | Seed: emp / founder / hos / tl | Worst case (every task with remarks): emp / founder / hos / tl |
|---|---|---|
| pass p1 (file alone) | 4.08 / 6.07 / 14.22 / 4.71 | 302.14 / 37.49 / 248.04 / 260.64 |
| pass p2 (file alone) | 3.55 / 3.81 / 14.26 / 3.62 | 331.37 / 43.19 / 272.37 / 272.41 |
| full suite (other files running alongside) | 6.37 / 6.50 / 28.27 / 6.67 | 771.89 / 98.57 / 617.96 / 667.27 |
| draft, scratch container (for comparison) | 4.56 / 6.44 / 15.58 / 4.59 | 528.67 / 42.99 / 342.03 / 356.74 |

- The criterion (50 keys in under 50 ms on the seed) holds in every run, the loaded one included (worst 28.27 ms, Head of Sales).
- Run alone, the worst case is somewhat faster than in the draft. P1-T04's content check evaluates `can_see_task_row` on the task's own columns, where the draft seam called `can_see_task(id)`.
- The worst case stays with P1-T04p, as decided (question 18).

**`record_readers` cost** (decision of draft round 2: measure at apply). Run as the TL, rolled back, after a reset at 02:25:19Z (`readers_cost.sql` in the scratch folder):
```
NOTICE:  people with access and a login | 14
NOTICE:  record_readers(task KG-1001), median ms | 131.31 (readers 6)
NOTICE:  person_sees x1 (emp, task), median ms | 1.28 (t)
NOTICE:  record_readers(page people), median ms | 21.24 (readers 3)
NOTICE:  caller still the TL afterwards | t
```
These compare with 154.99 / 1.40 / 22.36 ms in the draft's scratch run. The cost is paid per N13 check (mentions, owner), not by `notify()`. The person-parameterised check that would remove claim switching stays with P1-T04p.

### A.6 Live Realtime check (checklist step 6; criteria P1-T06r I-2 and P1-T06s I-4)

**Setup.** The local stack only (Realtime v2.191.0, GoTrue v2.199.0), with `rt_probe.mjs` in the scratch folder and supabase-js 2.120.1 from the scratch `web` install.
- **Accounts.** Two fictional seeded people got auth users for the run: Isha Test (TL, a0…09) and Jai Test (Employee, a0…10). Each was signed up, given a stand-in Google identity (as `f1-sign-in.spec.ts` does) and signed in with a password.
- **Remarks.** T1 is a note the TL started on KG-1001 through `start_thread`; both people read it. T2 is a note on a task the TL reads and the Employee does not.
- **What the Employee holds.** One socket with two channels:
  - `postgres_changes`: INSERTs on `thread_messages` for T1, and on `notifications` for the Employee;
  - private `thread:<T1>`: the `typing` broadcast and presence.
- **What the TL does.** Posts messages that mention the Employee, sends `typing` broadcasts and tracks presence on the private channel.
- **Output.** The script prints statuses, counts and timings only. No key, token or password is printed.
- **Clean-up.** Both auth users were deleted through the admin API (`auth.users rows left: 0` for each), and the database was reset afterwards (05:15:27Z).

Final run (`rt_rt3.txt`, lock 05:11:45Z to 05:15:27Z):
```
  2.9 s emp joined: {"postgres_changes":"SUBSCRIBED","private thread:<id>":"SUBSCRIBED"}
  7.9 s emp join of private thread:<T2> (cannot read T2): CHANNEL_ERROR (Unauthorized: You do not have permissions to read from this Channel topic: threa…)
 12.8 s A0 live session      : messages [rt m1 before sign-out] | notifications 1 | typing [1] | presence syncs 1 (last tl)
 13.0 s emp: POST /auth/v1/logout 204; auth.sessions rows for the token's session: 0
 13.0 s signed-out token via REST: thread_messages of T1 = 0
 18.0 s a NEW private join with the signed-out token: CHANNEL_ERROR (Unauthorized: …)
 18.4 s post m2 (mentions the Employee) -> 201
 22.4 s A1 after sign-out    : messages [rt m1 before sign-out] | notifications 1 | typing [1,2] | presence syncs 2 (last tl)
115.7 s A2 90 s after sign-out: messages [rt m1 before sign-out] | notifications 1 | typing [1,2,3,4,5] | presence syncs 2 (last tl) | channel states joined,joined
115.7 s A  since sign-out: messages 0 | notifications 0 | typing 4 | presence syncs 1
120.7 s B0 live session      : messages [rt b1 before ban] | notifications 1 | typing [6] | presence syncs 1 (last tl)
120.9 s emp: admin ban_duration=24h -> 200; banned now: t
120.9 s banned token via REST: thread_messages of T1 = 0
121.0 s post b2 mentioning the banned Employee -> 403
121.0 s post b3 without a mention -> 201
125.0 s B1 after the ban     : messages [rt b1 before ban] | notifications 1 | typing [6,7] | presence syncs 2 (last tl)
125.0 s B  since the ban: messages 0 | notifications 0 | typing 1 | presence syncs 1
128.1 s D public thread:<T1> with only the anon key (no user): join SUBSCRIBED / SUBSCRIBED | broadcast received by the other anon client: 1
133.1 s D private channel with only the anon key: CHANNEL_ERROR (Unauthorized: …)
```
An earlier run (`rt_rt2.txt`, lock 04:43:40Z to 04:52:45Z) watched the same sign-out for **390 s**: `typing 14 | presence syncs 1 | channel states joined,joined`, and still 0 messages. In that run the client's first join went out before the user's token was set (see "For P1-T10" below), so its postgres_changes baseline was empty. Its broadcast channel did join as the Employee on the automatic rejoin, so its 390 s broadcast observation stands. The final run awaits `realtime.setAuth(token)` before any join, and its baseline is correct.

**Findings:**

| Route | Live session | After sign-out (session row gone) | After a ban (same token) |
|---|---|---|---|
| `postgres_changes` on `thread_messages` (message text) | delivered | **stops**: 0 of 4 later messages | **stops**: 0 |
| `postgres_changes` on `notifications` | delivered | **stops**: m2's mention notification was written but not delivered | **stops** |
| REST with the same token | reads T1 | 0 rows | 0 rows; a new mention of the banned person is refused (403), since they no longer read the record |
| New join of private `thread:<id>` | allowed (refused for T2, which the Employee cannot read) | **refused** (Unauthorized) | (refused, as 09_sessions #4) |
| Private `thread:<id>` joined **before** | typing and presence | **keep arriving**: typing 4 in 90 s, 14 in 390 s; still `joined` | **keep arriving**: typing 1, presence 1 |
| Public channel named `thread:<id>` | — | — | joinable with **only the anon key**, no user; a broadcast reaches another anon client |

- **What still arrives after sign-out or a ban:** only what the TL's own client sends on the already joined private channel, which is `typing` broadcasts and presence state (who is viewing). Message text, notifications and remark rows never travel that way:
  - the database sends nothing to Realtime (`realtime.send` / `broadcast_changes` callers outside the realtime schema: 0);
  - the RemarkWindow's content comes only through postgres_changes and REST, which both stop.
- **For how long:**
  - Observed: still arriving and still `joined` 390 s after sign-out, so Realtime does not re-run the channel's RLS within at least 6.5 minutes.
  - Not observed: the end of the window. Tokens are ES256 (`alg ES256`), so no short-lived copy could be made locally to time the close. Realtime's documented behaviour is to close a channel when its JWT expires, so the upper bound is the token's `exp`, at most `jwt_expiry` = 3600 s after it was issued. That bound is not verified live.
- **Public broadcast and presence are not covered by RLS.** The local tenant has `private_only=false`, so any holder of the anon key can join a public channel of any name, `thread:<id>` included, and broadcast on it. The database protects only private channels (`thread_topics_select` / `thread_topics_insert` on `realtime.messages`, `to authenticated`; the anon-key private join is refused). Nothing in the database publishes content to Broadcast. So "Realtime uses private channels only" rests on two things:
  - the client using `{ config: { private: true } }`;
  - the project's Realtime setting "Allow public access" being turned off (`private_only`), which is config, not a migration.
- **For P1-T10 (the Realtime client), new.**
  - **Join order.** With supabase-js `createClient(…, { accessToken })`, a channel subscribed straight away first joins with the anon key: Unauthorized, then a rejoin with the user's token. A postgres_changes subscription made that way registers with anon claims and receives nothing. Await `supabase.realtime.setAuth(token)` before the first `subscribe()`.
  - **Sign-out.** Remove all channels and disconnect on sign-out (already in section 8).

### A.7 Changed files at apply (uncommitted)

```
 orchestration/reports/P1-T09-build.md             (this section)
 supabase/migrations/20261222185354_07_threads.sql  (A.1; the opening-message fix in A.3)
 supabase/tests/rls/03_policy_shape_t04.test.sql    (#27, approved placeholder)
 supabase/tests/rls/22_collab.test.sql              (#7 to #10, #12, approved placeholders; header comment)
 supabase/tests/threads/01_shape.test.sql           (can_see_record shape; 22 functions)
 supabase/tests/threads/02_visibility.test.sql      (seam test; person → HR)
 supabase/tests/threads/03_policies.test.sql        (T4 owner HR; new refusal assertion; counts)
 web/src/types/database.ts                          (regenerated, +64)
```
The database was reset after the last lock period (05:15:27Z). The two auth users are deleted and nothing created during the apply remains.

### A.8 Needs a decision

1. **Remarks on person records are HR-only** (A.3). This is the narrower default, the result of P1-T04's content check. The alternative is the directory reach (self, line, HR, top) through a `person` branch in `can_see_thread_record`.
2. **Realtime "Allow public access" off** (`private_only = true`) for the hosted project, so public channels cannot be used at all. That is the config owner's decision, outside the migrations. Locally it is false.
3. **The window for an already joined private channel** after sign-out or a ban: typing and presence for up to the token's `exp` (≤ 3600 s), observed for 390 s. A shorter `jwt_expiry` shortens it (config owner). Client clean-up on sign-out is P1-T10's.
4. **The opening-message status fix** (A.3) is new logic added at apply. It should be reviewed with the rest of P1-T09.

## Round 2

Builder: db-engineer. Worktree `admin_panel-p1-t09r2`, branch `p1-t09r2`, head 734940a (security round 1: FAIL), plus the uncommitted changes listed in R2.9. Nothing was committed. LOG.md and BUILD_PLAN.md were not touched, and neither was the `admin_panel-p1-t09` worktree (QA). No `.env*` file was read and nothing remote was called. Fixtures are fictional.

**Method.**
- Every fix was drafted in a private scratch container, `p1t09r2-scratch`, using the §6.1 method: `postgres:17.12.0.009`, `--rm`, no published port, and a random password kept in a scratch file and never printed.
- **Baseline build:** `git archive 734940a supabase`. **New build:** a copy of the worktree.
- The shared database was used only for the final runs (R2.8).

**Where the changes live.**
- This round changes only policies, grants and functions. No table, column or enum changed, so `spec/spec.py` is unchanged (G-03).
- Everything is in the unmerged `20261222185354_07_threads.sql`.
- No merged migration was edited. P1-T04's `audit_log_select` (03_rls_platform) is changed with `alter policy` in 07, which sorts after it.

### R2.1 H-1 (High): the Founder no longer reads HR-only remarks through audit_log

**Decision applied (coordinator).** Person remarks stay HR-only. The audit read rule became row-aware for the remark tables.

**Change** (`07_threads.sql`):
- **New function `public.can_see_thread_audit_row(table_name, record_id, before, after)`** (line 291). It is security definer, stable, `search_path = public, pg_temp`, and granted to authenticated only. It finds the row's remark, then answers `can_see_thread(<remark>)`:

| Table | How the remark is found |
|---|---|
| `threads` | `record_id` |
| `thread_messages` | the live message row's `thread_id`, else the image's `thread_id` |
| `thread_participants` | the image's `thread_id` (composite key, so `record_id` is null) |
| `message_reactions` | the image's `message_id`, then that message's `thread_id` |
| `attachments` | the live row, else the image. `record_type = 'thread'` is decided as the remark. Any other record type is left to P1-T04's rule (I-2 goes to P1-T04b). No type at all: refused |

  - **Fails closed.** If no remark can be found (unknown id, a missing or non-uuid image value), the answer is no.
  - **Other tables:** true. They are not this check's business.
- **`alter policy audit_log_select`** (line 1374). The policy is now `(select can_see_audit_row(table_name)) and (coalesce(table_name, '') <> all ('{threads,thread_messages,thread_participants,message_reactions,attachments}') or (select can_see_thread_audit_row(...)))`.
  - P1-T04's rule still applies to every row.
  - The remark check is an extra condition, never a widening. HR, who reads the remark, still reads no audit row, because HR was never an audit reader.
  - The table names are spelled out in the policy, so rows of other tables never call the function. The measured call counts confirm this (below).

**What the security probe shows now** (`sec-t09/probe.sql`, unchanged, run on the round 2 scratch build; rolled back):
```
 A1 founder | 0 threads, 0 msgs
 A1 bh      | 0 threads, 0 msgs
 A1 hr      | 1 threads, 1 msgs          <- HR still reads its remark (tables)
 A2 founder audit | none                  <- round 1: threads insert label=Jai T. || ... after.body=SECRET-PERSON-REMARK-A1 || ... EDITED-A1 ...
 A2 bh audit      | none
 A2 admin audit   | none
```
The shared-database run of the same probe is in R2.8.

**About "still returns them for HR".**
- HR still reads the remark itself: A1 above and 10_security_r2 #5.
- HR never read `audit_log`. `can_see_audit_row` gives it to the Founder (every row) and the Portal Admin (configuration tables) only, and that is unchanged.
- So the audit rows of an HR person remark are now read by nobody through the API. They stay in the table (10_security_r2 #2 counts them as the owner).
- If HR should read the audit trail of its own remarks, that is a new audit reader and needs a decision. I did not add it.

**Cost.** The Founder reading the audit log was measured in the scratch container (`audit_perf.sql`, `audit_perf2.sql`, `audit_calls.sql`). It was not timed on the shared database, because that database is now kept to short lock periods (R2.8).
- **The check runs only on remark-table rows.** Counted with `pg_stat_xact_user_functions`, interleaving the old and the new policy in one transaction (`audit_perf2.sql`). The audit log had 1,918 rows, 1,360 of them from remark tables.
  - The Founder: the remark check ran 1,360 times per query, once per remark-table row.
  - The Portal Admin: 0 times, because P1-T04's rule refuses those rows first.
  - Under both policies, `can_see_audit_row` ran 1,918 times.
- **Absolute times** were not stable on this machine. Several other agents' containers were at 40 to 90 % CPU, and P1-T09's own badge timing failed in scratch for the same reason (R2.6).
  - Interleaved medians, the Founder, latest 1,000 rows, old → new: 8,104 → 9,178, 3,161 → 5,330, 4,167 → 15,853 ms (three rounds).
  - The Portal Admin, whose path did not change: 3,881 → 3,799, 2,634 → 2,068, 5,834 → 3,050 ms.
  - On an idle moment of the baseline build, the same Founder query took a median of 456 ms.
  - Per call (`audit_calls.sql`, the Founder, the latest 1,000 remark-table rows, five interleaved rounds, old policy then new, same transaction): old 17,679 / 21,288 / 21,436 / 24,717 / 18,866 ms, new 37,687 / 45,043 / 51,619 / 46,329 / 40,767 ms. The new policy returns 840 of the 1,000 rows, because the HR notes' rows are now hidden. So remark-table rows cost about 2.2 times as much under this load. In the same run, the whole audit log as the Founder (1,758 rows visible) took a median of 66.7 s, and the 40 HR notes' rows returned 0 rows. On the idle baseline build, the matching 1,000-remark-row query (`audit_perf.sql` F3) took 636 ms, so the idle cost with the new policy should be roughly 1.3 to 1.5 s for 1,000 remark rows. That figure is estimated, not measured.
  - Reading: per remark-table row, the remark check costs about as much again as P1-T04's `can_see_audit_row`, which every row already pays. Rows of other tables cost nothing extra.
- **Set-based alternative, not taken.** Hashing a "remarks I can read" list in an initPlan checks every remark in the database whenever an audit query touches one remark row. That is fast for a page of 1,000 rows today, but grows with all remarks ever written, even for a 10-row lookup. The per-row check grows only with the rows read.

### R2.2 L-1 (Low): the opening message is the raiser's

**Change** (`threads.after_message_insert`, line 1169): `v_first := message_count = 0 and (v_raiser is null or new.author_id = v_raiser)`.
- A message is the opening one only if the remark has no message yet **and** its author is the raiser, or the remark has no raiser (a job's).
- So a reader's first message on a remark inserted without one is a reply: the raiser and the owner are told "X replied".
- The owner's first message is an owner reply: `open → answered`, and the raiser is told.

**Choice: fix the rule rather than make `start_thread` the only way in. Why:**
1. It closes both scenarios without changing who may write what. `threads_insert` stays as P1-T04 named it and as the tests and fixtures use it: 05_status's `raise()` and 03_policies insert typed remarks directly.
2. "Only through `start_thread`" needs a deferred constraint trigger that checks at commit that a typed remark has a message.
   - pgTAP files never commit, so such a trigger never fires in the suite unless a test forces `set constraints … immediate`.
   - At commit it would have to judge `current_user`, and pg_cron and the workers commit as the owner.
   - `start_thread` is security invoker, so "through `start_thread`" cannot be told apart from "insert, then insert a message, in one transaction" anyway.
3. What is left after the fix: on a remark inserted without a message, the owner never gets "assigned you". The raiser's later first message is a reply, and the owner gets "replied". That is accurate, and no notice goes out in another person's name.

**Both round 1 scenarios, now** (probe C, round 2 scratch):
```
 C1 notifs | remark_reply to Isha T.: Asha T. replied on KG-1001 · ... | remark_reply to Jai T.: Asha T. replied on KG-1001 · ...
             (round 1: remark_assigned to Jai T.: "Asha T. assigned you an instruction on KG-1001 · ...")
 C2 status / notifs | answered / 1        (round 1: open / 0)
 C4 status after opening | open ; C5 status | answered   (start_thread path unchanged)
```

### R2.3 L-2 (Low): a reopened remark can be resolved again

**What the docs say.** docs/03 §1 Status flow says `resolved --> reopened: anyone in the thread reopens`.
- So, as instructed, **who may reopen is unchanged**: any participant, a reader who clicks Watch included.
- **Conflict recorded:** the coordinator's preferred narrowing (raiser, owner, mentioned people, participants who posted) contradicts docs/03 §1 and is not applied.

**Change** (`private.guard_thread_write` line 857, `public.thread_rights` line 1424): `reopened → resolved` is allowed to whoever may resolve, the same people as from open, answered or done_check.
- That is the raiser, or a manager of the record's owner (docs/03 §1 "Who can resolve").
- A watcher's reopen can therefore be closed again by the raiser at once.

**The remark's owner (assignee) is not given resolve.**
- docs/03 §1 "Who can resolve" lists only the raiser and the record owner's manager.
- The owner still has `reopened → done_check`, which tells the raiser to confirm.
- The coordinator's "(and owner)" is read as the record owner's manager, who is already a resolver. If the remark's owner should also resolve a reopened remark, that is a one-word change in both places. It needs a decision because it departs from docs/03.

**Probe D, now:**
```
 D2 dmh reopens | reopened ; D3 tl resolves again | resolved   (round 1: ERR 42501: You cannot move this remark from reopened to resolved)
```

### R2.4 I-3: a recipient changes only their inbox state

**Change** (line 1369): `revoke update on public.notifications from authenticated; grant update (read_at, seen_at, done_at, snoozed_until) …`.
- `notifications_update` (P1-T04, recipient only) is unchanged.

**What depends on it:**
- `mark_threads_read` and the removed-message preview blanking run as the owner (definer), so they are unaffected. 10_security_r2 #30 and #31 check both.
- `rls/22_collab.test.sql:203` (`update … set done_at`, per user matrix) still passes (52/52).
- The web app has no notifications writes yet: `grep` of `web/src` finds none.
- `updated_at` and `updated_by` are stamped by `_stamp_actor` in a BEFORE trigger, which needs no column privilege.

### R2.5 I-5 (part): no edits on a closed remark

**Change** (`private.guard_message_write`, line 1115): an edit of a message's body is refused with 42501 "This remark is resolved or cancelled, so its messages can no longer be edited (docs/03 §1)" when the remark is resolved or cancelled.
- **Edits stay allowed** while the remark is open, answered, done_check or reopened. done_check is included because replies are allowed there too; the coordinator's list named open, answered and reopened.
- **Removal (`removed_at`) stays allowed** after resolve. It is a separate act, for example taking down something posted by mistake, and the audit log keeps the text.
- If either of these should also be refused, it is a one-line change.

Probe D4, now: `ERR 42501: This remark is resolved or cancelled, so its messages can no longer be edited (docs/03 §1)` (round 1: `t`).

**Left to P1-T10, notes only (as instructed):** read-receipt visibility (`last_read_at` and `muted` visible to readers), MIME sniffing (prefer `download: true` when signing) and signed-URL expiry (sign at view time, about 60 s).

**No change (routed already):** I-1 (Realtime config and client), I-2 (older tables' audit rows, P1-T04b) and I-4 (N13 cost, P1-T04p).

### R2.6 Tests and mutants

**New file `supabase/tests/threads/10_security_r2.test.sql`** (31 tests). Each block has a control that fails on 734940a, and controls that pass on both builds.

| # (line) | What | 734940a | round 2 |
|---|---|---|---|
| 1 (131), 2 (139) | fixture: HR edits, reacts to, attaches to and removes the person remark; its audit rows exist in all 5 remark tables, with the text (as the owner) | ok | ok |
| **3** (146) | H-1: per user, the audit rows of the person remark: everyone 0 | **founder 8** | ok |
| **4** (148) | H-1: the Founder finds none of its text, file name or label anywhere in audit_log | **6** | ok |
| 5 (153) | control: HR still reads the person remark | ok | ok |
| 6 (156), 7 (159) | control: the Founder still reads every audit row of a task remark (text, edit, file), nobody else does | ok | ok |
| **8** (165) | H-1: `can_see_thread_audit_row` maps each table (16 cases: live row, images, unknown ids, non-uuid values, attachments of other types, other tables) | **function missing** | ok |
| **9** (185), **10** (189) | H-1: `audit_log_select` text pinned; the function's shape and grants | **old text / NULL** | ok |
| 11 (204) | fixture: three typed remarks inserted without a message, nobody told | ok | ok |
| **12** (214) | L-1 C1: a reader writes first → `remark_reply` to the raiser and owner, no "assigned you", still open | **remark_assigned to Jai T.** | ok |
| **13** (225) | L-1 C2: the owner writes first → answered, the raiser told | **open, none** | ok |
| 14 (234), 15 (246), 16 (254) | controls: the raiser writes first (one "assigned you"); start_thread + owner reply; HR's self-owned remark stays open | ok | ok |
| 17 (266) | control (docs/03): a reader who watches may reopen | ok | ok |
| **18** (274) | L-2: reopened → resolved per user `1 1 1 0 0 0 0 42501 1 42501 0 0 0 0` | **42501 for all readers** | ok |
| **19** (277) | L-2: thread_rights on the reopened remark | **can_resolve false** | ok |
| 20 (287) | control: edit while reopened | ok | ok |
| **21** (289) | L-2: the TL resolves the reopened remark, system line | **42501** | ok |
| **22** (296), **23** (299) | I-5: edit on a resolved remark refused; the text stands; removal still allowed | **edited** | ok |
| **24** (307) | I-5: edit while open allowed, refused once cancelled | **1, ok, 1** | ok |
| 25 (313), 26 (324) | controls: owner edits while answered; recipient marks read, seen, done, snoozed | ok | ok |
| **27** (332) | I-3: the recipient cannot set title, body, link_query, link_path, kind, thread_id, group_key, priority, push_sent_at | **all 1** | ok |
| 28 (345) | control: someone else's notification: 0 rows | ok | ok |
| **29** (348) | I-3: the updatable columns are exactly `{done_at,read_at,seen_at,snoozed_until}` | **all 26 columns** | ok |
| 30 (354), 31 (359) | controls: `mark_threads_read` still marks read; removed-message preview still blanked | ok | ok |

Baseline run (scratch, 734940a): `plan 1..31, 31 run, 15 failed` (3, 4, 8, 9, 10, 12, 13, 18, 19, 21, 22, 23, 24, 27, 29). Round 2 (scratch): `31 run, 0 failed`.

**Other test change.** `supabase/tests/threads/01_shape.test.sql` lists the new public function: 18 → 19 functions, one assertion text.
- The pinned policy-shape tests in `rls/03_policy_shape_t04` do not pin `audit_log_select`'s text, and their counts (helpers 79, policies 339) are unchanged. They pass unchanged (42/42).
- `23_platform`'s "the Founder reads every audit row" still holds on its own fixtures (49/49), because the seed has no remark rows.
- The new exact pin of `audit_log_select` is 10_security_r2 #9.

**Mutants.** Each mutant is one change, applied in the same transaction as the test file and rolled back with it (`mut/*.sql`, `run_mutants.sh`, scratch):
```
## M1_H1_check_true          (can_see_thread_audit_row returns true)          : 28 ok, 3 not ok; failing: 3 4 8
## M2_L1_first_by_count      (v_first := message_count = 0, round 1's rule)   : 29 ok, 2 not ok; failing: 12 13
## M3_L2_guard_no_reopened   (guard: 'reopened' dropped from resolve sources) : 27 ok, 4 not ok; failing: 18 21 22 23
## M4_I3_table_update        (grant update on notifications, table level)     : 29 ok, 2 not ok; failing: 27 29
## M5_I5_resolved_editable   (guard: edits refused only when cancelled)       : 29 ok, 2 not ok; failing: 22 23
```
(22 and 23 fail under M3 because the remark stays reopened, so the edit is allowed.)

**The rest of the threads suite and the neighbours, scratch (round 2 build):**
```
01_shape 27/27  02_visibility 26/26  03_policies 32/32  04_notify 32/32  05_status 29/29  06_attachments_realtime 20/20
07_badges 13/14 (not ok 9: 50 keys median 347.51 ms, want < 50: machine load, see below)  08_claims 15/15  09_sessions 9/9
10_security_r2 31/31  rls/22_collab 52/52  rls/23_platform 49/49  rls/03_policy_shape_t04 42/42  rls/01_grants 30/30
triggers/audit 90/90  audit_hardening 55/55  qa_p1t05_probes 32/32
```
- `thread_badges_for` is not changed in this round.
- The same run's worst-case line read `emp 9497.54, founder 548.11, hos 9754.44, tl 6598.08` (round 1 scratch: 528 / 43 / 342 / 357). That is a slowdown of about 18 times for an unchanged function, while other agents' containers ran at 40 to 90 % CPU.
- The badge timing on the shared database is in R2.8, and it is no longer in this file (R2.7).

### R2.7 QA round 1 items (added to round 2 by the coordinator)

QA round 1 also failed (`orchestration/reports/P1-T09-qa.md`, copied from p1-t09 at aac6589). Its H-1 and L-1 are the security findings in R2.1 and R2.2. The coordinator added the items below. I-4 and I-6 need no change.

**I-2: 22_collab #11 tested nothing.** It inserted emoji `'up'`, which the reaction policy (ack, thumbs_up, eyes) refuses for everyone, and its label "nobody yet" was stale.
- `supabase/tests/rls/22_collab.test.sql:181` now checks two things in one assertion, so the plan stays 52:
  - the remark's readers may add their own `'ack'` (`1 1 1 42501 42501 42501 42501 1 1 1 42501 …`);
  - `'up'` is refused for everyone.
- The Employee's fixture reaction is `'ok'`. The key is (message, person, emoji), so `'ack'` does not collide: the Employee gets 1, not the 23505 the QA expected.
- Two policy mutants (`mut22/*.sql`, prepended to the file in one transaction):
```
## I2a_any_emoji:     51 ok, 1 not ok; failing: 11      (any emoji accepted)
## I2b_nobody_reacts: 51 ok, 1 not ok; failing: 11      (insert refused for all: the old test passed this)
```

**I-3: the tasks and updates pages follow docs/04 §3.** As decided, docs/04 wins over nav.ts. The change is in `threads.pages()`, line 81 plus its comment.
- **tasks** follows the "Tasks and projects" module. HR, Talent and Finance are removed. Readers are now the Founder, the BH, the DMH, the OH, the Head of Sales, Sales, Sales Ops, the AM, the TL and the Employee.
- **updates** follows the "Daily updates" module. Talent and Finance keep it, because they write their own (O W). HR is removed, because docs/04 gives HR "submitted or missing" only, and P1-T04's content rule already keeps HR from what an update says.
  - If the coordinator meant "updates is part of Tasks", it is a two-word change (drop talent and finance) and a changed expectation in 11 #1 and #2.
- **The other pages were checked against docs/04 §3.** None is wider than its module.
  - seo, creators and studio are narrower than the module (no AM on seo and creators, no DMH on studio). They follow nav.ts and stay as they are, because narrower is safe.
  - ai, tech and calendar have no row in the matrix.
- **For P1-T10:** `web/src/lib/nav.ts` still shows /tasks (and /updates) to HR, and /tasks to Talent and Finance. That should be aligned with docs/04 §3. I did not edit web/.
- **Tests:**
  - `02_visibility.test.sql:132` has the new tasks expectation `1 1 1 1 1 1 1 1 1 1 0 0 0 0`.
  - 11 #1 to #4: the reach of both pages, the page notes themselves, HR, Talent and Finance refused when starting a remark on /tasks, and calendar and hiring unchanged (control).
  - Mutants R2_I3 (round 1 tasks reach) and R2_I3u (round 1 updates reach): both KILLED (below).

**Mutant gaps (QA section 5).** There is one new killing test per survivor, in the new file `supabase/tests/threads/11_qa_r2.test.sql` (14 tests). Each was proved with the QA's own harness (`qa-p1t09/mut.py`), copied and pointed at this worktree and the scratch container (`p1t09r2/qa_mut.py`): one regex change by `create or replace`, the file run, the function restored, and `md5(prosrc)` checked.

| mutant | test (line) | what it checks |
|---|---|---|
| M19 | 11 #5 (132) | reopened, then the owner replies, then answered |
| M11 | 11 #6 (145) | a reaction on the done_check system line is refused for all 14 users; readers react to a person's message (control) |
| M20 | 11 #7 (158) | HR's self-owned person remark: open, then answered, then still answered |
| M21 | 11 #8 (176) | an opening that mentions its owner and the AM: `am remark_mention, emp remark_assigned` |
| M32 | 11 #9 to #11 (187 to 213) | done_check moved back to the latest hour from which 2 working days have passed: not resolved; at 3 working days: resolved (control). Found with `work.add_working_hours`, so holidays and weekends are respected |
| M39 | 11 #12 (226) | `can_upload_thread_file`: open true, cancelled false, resolved false, answered true |
| M40 | 11 #13 (241) | HR's escalation on a person record: participants are only `hr raiser`, so the BH, HR's manager, is not pulled in. AM's escalation on a task: `am raiser, tl watcher, emp assignee` (control) |
| M34 | 11 #14 (253) | `thread_defaults` reply-by per type against `work.working_day_end(work.add_working_days(local_date(now()), 1 or 2, owner))`, a note none |

```
M11 KILLED restored=True | reactions on system lines | 11: ok 13 notok 1  (not ok 6)
M19 KILLED restored=True | owner reply on reopened does not answer | 11: ok 13 notok 1  (not ok 5)
M20 KILLED restored=True | self-owned remark flips back to open | 11: ok 13 notok 1  (not ok 7)
M21 KILLED restored=True | owner mentioned in opening message told twice (N4) | 11: ok 13 notok 1  (not ok 8)
M32 KILLED restored=True | auto-resolve after 2 working days | 11: ok 12 notok 2  (not ok 10, 11)
M34 KILLED restored=True | instruction reply-by 2 working days | 11: ok 13 notok 1  (not ok 14)
M39 KILLED restored=True | upload to a closed remark | 11: ok 13 notok 1  (not ok 12)
M40 KILLED restored=True | escalation manager added without reading the record | 11: ok 13 notok 1  (not ok 13)
R2_I3 KILLED restored=True | round 1 tasks page reach (HR, Talent, Finance) | 11: ok 11 notok 3
R2_I3u KILLED restored=True | round 1 updates page reach (HR) | 11: ok 12 notok 2
```
- Unmutated, 11 passes 14 of 14 (scratch).
- With these, the QA's score becomes 33 of 33 non-equivalent mutants killed. M37 stays equivalent.

**Badge timing: moved out of the pgTAP suite. The bound is unchanged.**
- **`07_badges.test.sql`:** the wall-clock `cmp_ok … < 50` (#9), the timing helpers and the diag lines are removed. In #9's place is a deterministic check (line 116): on the 50 keys of a busy page, one row per key, and the open and unread sums for the Founder, the TL, the Employee and the Head of Sales (`50 rows, 4 open, 0 unread | … 4 open, 1 unread | … 4 open, 1 unread | … 1 open, 0 unread`). The plan stays 14. The worst-case fixture and its count checks (#10 to #14) stay.
- **New file `supabase/perf/91_thread_badges.sql`**, built like P1-T04p's `supabase/perf/90_perf_timing.sql`:
  - It has the same six remarks and the same 50 keys, and measures all 14 users (median of 5 after a warm-up).
  - It fails with psql exit code 3 if any seed time is 50 ms or more, and reports the worst case (86 remarks) without a bound.
  - It runs in one transaction and rolls it back.
  - Run it with P1-T04p's `bash scripts/perf.sh supabase/perf/91_thread_badges.sql` once P1-T04p is merged (scripts/perf.sh is not on this branch), or directly with `docker exec -i supabase_db_kiganto-os psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 < supabase/perf/91_thread_badges.sql`.
  - `supabase/perf/` is outside P1-T09's write paths (G-01). The coordinator asked for it.
- **Scratch run under load (not the gate; the shared run is in R2.8):**
```
 seed                    | founder 46.68, bh 40.07, dmh 29.58, oh 143.15, hos 127.04, exec 160.38, ops 109.99, am 227.92, tl 29.17, emp 54.15, hr 129.50, talent 221.58, fin 159.45, admin 107.33 | 227.92 | 50
 worst case (86 remarks) | founder 576.00, bh 567.22, dmh 3738.92, oh 6487.85, hos 1374.53, exec 3411.31, ops 2912.45, am 2281.14, tl 1361.97, emp 3371.76, hr 4994.17, talent 5606.95, fin 4729.52, admin 4844.39 | 6487.85 |
ERROR:  thread_badges_for over its bound: seed oh 143.15 ms (bound 50); seed hos 127.04 ms (bound 50); ...
perf exit 3
```

### R2.8 Shared database run (gate)

**Process change (coordinator, 2026-12-23).** The full `supabase test db` now runs in GitHub CI at merge, not locally.
- An earlier full run (07:19Z) was cut off by my own 1,000 s timeout, so it proves nothing. Its leftover pg_prove container carried on against a database that another agent reset meanwhile, and errored ("cache lookup failed", "function plan(integer) does not exist").
- Below are only the files this change affects, plus the shape-pinning files, on a fresh reset from this worktree, in one lock period (10:53:03Z to 10:58:28Z).

```
reset start 10:53:03Z head 734940a
reset exit 0 10:54:31Z
supabase test db supabase/tests/threads supabase/tests/rls/22_collab.test.sql supabase/tests/rls/23_platform.test.sql \
  supabase/tests/rls/01_grants.test.sql supabase/tests/rls/02_policy_shape.test.sql supabase/tests/rls/03_policy_shape_t04.test.sql \
  supabase/tests/schema/00_spec_columns.test.sql supabase/tests/triggers/audit.test.sql supabase/tests/triggers/audit_hardening.test.sql \
  supabase/tests/triggers/qa_p1t05_probes.test.sql
supabase/tests/threads/01_shape.test.sql ................. ok
supabase/tests/threads/02_visibility.test.sql ............ ok
supabase/tests/threads/03_policies.test.sql .............. ok
supabase/tests/threads/04_notify.test.sql ................ ok
supabase/tests/threads/05_status.test.sql ................ ok
supabase/tests/threads/06_attachments_realtime.test.sql .. ok
supabase/tests/threads/07_badges.test.sql ................ ok
supabase/tests/threads/08_claims.test.sql ................ ok
supabase/tests/threads/09_sessions.test.sql .............. ok
supabase/tests/threads/10_security_r2.test.sql ........... ok
supabase/tests/threads/11_qa_r2.test.sql ................. ok
supabase/tests/rls/22_collab.test.sql .................... ok
supabase/tests/rls/23_platform.test.sql .................. ok
supabase/tests/rls/01_grants.test.sql .................... ok
supabase/tests/rls/02_policy_shape.test.sql .............. ok
supabase/tests/rls/03_policy_shape_t04.test.sql .......... ok
supabase/tests/schema/00_spec_columns.test.sql ........... ok
supabase/tests/triggers/audit.test.sql ................... ok
supabase/tests/triggers/audit_hardening.test.sql ......... ok
supabase/tests/triggers/qa_p1t05_probes.test.sql ......... ok
Files=20, Tests=3091, 103 wallclock secs ( 0.72 usr  0.29 sys +  0.59 cusr  0.81 csys =  2.41 CPU)
Result: PASS
```

**Security probe** (`sec-t09/probe.sql`, unchanged, rolled back; `probe exit 0`):
```
 A1 founder | 0 threads, 0 msgs
 A1 bh      | 0 threads, 0 msgs
 A1 hr      | 1 threads, 1 msgs
 A2 founder audit | none
 A2 bh audit      | none
 A2 admin audit   | none
 C1 notifs | remark_reply to Isha T.: Asha T. replied on KG-1001 · ... | remark_reply to Jai T.: Asha T. replied on KG-1001 · ...
 C2 status / notifs | answered / 1
 D3 tl resolves again | resolved
 D4 tl edits opening msg on resolved | ERR 42501: This remark is resolved or cancelled, so its messages can no longer be edited (docs/03 §1)
```

**Badge timing, `supabase/perf/91_thread_badges.sql`, once under the lock** (`perf exit 0`):
```
 seed                    | founder 6.01, bh 8.94, dmh 23.03, oh 28.87, hos 36.45, exec 19.91, ops 17.96, am 17.66, tl 5.40, emp 4.80, hr 29.78, talent 20.90, fin 35.03, admin 23.49                              |   36.45 |       50
 worst case (86 remarks) | founder 146.76, bh 98.55, dmh 1046.94, oh 1942.84, hos 1089.75, exec 1459.62, ops 1568.19, am 1639.26, tl 1020.99, emp 1203.38, hr 1739.22, talent 1921.39, fin 2047.67, admin 2281.74 | 2281.74 |
NOTICE:  thread_badges_for: every seed timing under its bound
```
- The seed criterion holds for all 14 users: the worst is 36.45 ms, against a bound of 50.
- The worst case (every task with remarks) is 1 to 2.3 s for most roles. That is P1-T04p's target, unchanged by this task.

**Types.** `supabase gen types typescript --local` (exit 0, 5,425 lines) differs from the committed `web/src/types/database.ts` only by the new function:
```
5200a5201,5203
> "can_see_thread_audit_row":
> { Args: { "p_after": Json,"p_before": Json,"p_record_id": string,"p_table_name": string }; Returns: boolean
>                            },
```
I copied it to `web/src/types/database.ts`.

**Web, in a scratch copy** (`git archive HEAD web spec/schema.json supabase`, the new database.ts, `pnpm install --offline --frozen-lockfile`):
```
typecheck exit 0     ($ next typegen && tsc --noEmit ... Types generated successfully)
lint exit 0          ($ eslint)
test exit 0          Test Files  20 passed (20)   Tests  411 passed (411)
format exit 0        All matched files use Prettier code style!
```

**Spec.** `python spec/spec.py` gives `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`, and leaves no diff under spec/ or the generated files.

**Scratch, the same 20 files before the gate** (round 2 build; the 07 timing test already moved): every file passed (01 27, 02 26, 03 32, 04 32, 05 29, 06 20, 07 14, 08 15, 09 9, 10 31, 11 14, 22_collab 52, 23_platform 49, 01_grants 30, 02_policy_shape 16, 03_policy_shape_t04 42, 00_spec_columns 2476, audit 90, audit_hardening 55, qa_p1t05_probes 32). The scratch container `p1t09r2-scratch` has been removed (`docker rm -f`).

**Lock incident (mine), for the record.**
- A lock-waiting loop of mine kept running after I stopped its parent task. It took the lock at 10:33:06Z with nobody to use it, so the lock sat idle under my name until 10:53Z.
- When I found it, I killed the orphaned loops and used that same token for the period above (reset first), then released it at 10:58:28Z.
- Nothing ran against the database while it sat idle.
- My retry loop also polled every 4 s for a while, against the 1 to 2 minute rule. It is now 60 s.

### R2.9 Files (`git status --short`)

```
 M orchestration/reports/P1-T09-build.md
 M supabase/migrations/20261222185354_07_threads.sql
 M supabase/tests/rls/22_collab.test.sql
 M supabase/tests/threads/01_shape.test.sql
 M supabase/tests/threads/02_visibility.test.sql
 M supabase/tests/threads/07_badges.test.sql
 M web/src/types/database.ts
?? orchestration/reports/P1-T09-qa.md
?? supabase/perf/
?? supabase/tests/threads/10_security_r2.test.sql
?? supabase/tests/threads/11_qa_r2.test.sql
```
- **Outside P1-T09's write paths (G-01), at the coordinator's request:** `supabase/tests/rls/22_collab.test.sql` (QA I-2), `supabase/perf/91_thread_badges.sql` (badge timing), `orchestration/reports/P1-T09-qa.md` (copy of the QA report) and `web/src/types/database.ts` (regenerated, 🔒 generated file).
- `11_realtime.sql` is unchanged in round 2.

### R2.10 Decisions needed and open points

1. **H-1:** nobody can read the audit trail of an HR person remark through the API now, HR included, because HR was never an audit reader. Is that wanted, or should HR read the audit rows of the remarks it can see?
2. **L-2:** docs/03 §1 says "anyone in the thread reopens", so who may reopen is unchanged and the coordinator's narrower list is not applied. That is a conflict to settle in docs/03 or QUESTIONS.md. A reopened remark is resolved by the raiser or a manager of the record's owner (docs/03 "Who can resolve"), not by the remark's owner.
3. **I-5:** removing a message stays allowed after resolve, and edits are allowed in done_check. Either is a one-line change if not wanted.
4. **QA I-3:** updates keeps Talent and Finance (docs/04 "Daily updates": O W) and drops HR ("submitted or missing"). If updates should follow Tasks instead, that is a two-word change.
5. **For P1-T10:**
   - align `web/src/lib/nav.ts` (/tasks for HR, Talent and Finance; /updates for HR) with docs/04 §3;
   - read-receipt visibility (`last_read_at` and `muted` are visible to readers);
   - MIME sniffing (sign with `download: true`);
   - signed-URL expiry (sign at view time, about 60 s).
6. **For P1-T04b:** security I-2, the audit rows of other tables' attachments and the older tables.
7. **For P1-T04p:**
   - security I-4 (N13 cost) and QA I-4 (record_readers cost);
   - the badge worst case of 1 to 2.3 s;
   - the audit read cost: the remark check costs about as much again as `can_see_audit_row` for each remark-table row.
   - `scripts/perf.sh` from P1-T04p will run `supabase/perf/91_thread_badges.sql` once merged.
8. **QA I-1 (badge timing under load)** is handled by the move to supabase/perf. On the shared database the bound holds (36.45 ms worst).

## Round 2b

**Why.** P1-T04p was merged into p1-foundation (6cdea05). Its `20261223022442_02c_rls_perf.sql` (line 384) rewrites `audit_log_select` as `(select my_role()) = 'founder' or ((select my_role()) = 'portal_admin' and (select can_see_audit_row(table_name)))`. 02c sorts after 07 (20261222185354), so on a fresh reset with both, 02c's text replaces 07's and H-1 comes back.

**1. Merge.** `git merge --no-commit --no-ff p1-foundation` (9cd1fa5) into p1-t09r2 (e23aca5) printed "Automatic merge went well; stopped before committing as requested". There were no conflicts, and `web/src/types/database.ts` is not touched by the merge (p1-foundation did not change it). The merge is staged and not committed. `python spec/spec.py`: `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`, no diff.

**2. New migration `supabase/migrations/20261223150000_07c_threads_audit_policy.sql`.**
- **What it does:** it re-runs `alter policy audit_log_select`, so that 02c's predicate (the founder and portal_admin form, with per-statement `(select …)`) is AND-ed with P1-T09's remark-table clause: `coalesce(table_name, '') <> all (array[the five remark tables]) or (select public.can_see_thread_audit_row(table_name, record_id, before, after))`.
- **07's own `alter policy` is unchanged**, because it is valid at its own point in the chain.
- **Its header says:**
  - why the file exists;
  - that P1-T04b's 05c (20261223120000) sorts before it, so 07c wins over 05c too;
  - that any later migration touching `audit_log_select` must keep both parts.
- **Final policy text after a fresh reset** (shared database, `pg_policies.qual`):
```
(((( SELECT my_role() AS my_role) = 'founder'::app_role) OR ((( SELECT my_role() AS my_role) = 'portal_admin'::app_role) AND ( SELECT can_see_audit_row(audit_log.table_name) AS can_see_audit_row))) AND ((COALESCE(table_name, ''::text) <> ALL (ARRAY['threads'::text, 'thread_messages'::text, 'thread_participants'::text, 'message_reactions'::text, 'attachments'::text])) OR ( SELECT can_see_thread_audit_row(audit_log.table_name, audit_log.record_id, audit_log.before, audit_log.after) AS can_see_thread_audit_row)))
```

**3. Pins.**
- `supabase/tests/threads/10_security_r2.test.sql` #9 (line 185) now pins the text above.
- `rls/02_policy_shape` and `rls/03_policy_shape_t04` do not pin `audit_log_select`'s text, so they are unchanged.
- `rls/90_perf` #1 (no per-row reach helper in the select policies) and `audit_log: exactly the rows of can_see_audit_row` still hold: the new clause calls neither, and the seed has no remark rows.
- **Mutant M6_no_07c** (scratch, 02c's policy alone in front of 10_security_r2): `28 ok, 3 not ok` (#3, #4, #9). Without 07c the Founder reads HR's person-remark audit rows again, and the tests catch it.

**4. Shared database, fresh reset from this worktree, under the lock (11:46:39Z to 11:50:15Z).**
```
reset start 11:46:39Z head e23aca5 (+ staged merge of p1-foundation 9cd1fa5)
reset exit 0 11:47:37Z
Applying migration 20261223022442_02c_rls_perf.sql...
Applying migration 20261223150000_07c_threads_audit_policy.sql...
supabase/tests/threads/10_security_r2.test.sql ... ok
supabase/tests/threads/11_qa_r2.test.sql ......... ok
supabase/tests/threads/01_shape.test.sql ......... ok
supabase/tests/rls/01_grants.test.sql ............ ok
supabase/tests/rls/02_policy_shape.test.sql ...... ok
supabase/tests/rls/03_policy_shape_t04.test.sql .. ok
supabase/tests/rls/23_platform.test.sql .......... ok
supabase/tests/rls/90_perf.test.sql .............. ok
supabase/tests/rls/qa_p1t04p_probes.test.sql ..... ok
Files=9, Tests=242, 146 wallclock secs ( 0.13 usr  0.07 sys +  0.20 cusr  0.17 csys =  0.57 CPU)
Result: PASS
```
- **H-1 probe** (`sec-t09/probe.sql`, unchanged, rolled back):
```
 A1 founder | 0 threads, 0 msgs
 A1 bh      | 0 threads, 0 msgs
 A1 hr      | 1 threads, 1 msgs
 A2 founder audit | none
 A2 bh audit      | none
 A2 admin audit   | none
```
- **Per-role probe on the final policy** (`p1t09r2/h1_task_probe.sql`, rolled back). HR's feedback on the Employee's person record and the TL's instruction on KG-1001, each with an edit, read through `audit_log`:
```
owner sees|5 person-remark rows, 6 task-remark rows
founder | 0 person-remark rows | 6 task-remark rows | text hits 0
bh | 0 person-remark rows | 0 task-remark rows | text hits 0
hr | 0 person-remark rows | 0 task-remark rows | text hits 0
admin | 0 person-remark rows | 0 task-remark rows | text hits 0
```
  - The Founder, the BH and the Portal Admin read 0 of HR's person-remark audit rows.
  - The Founder still reads all 6 task-remark rows.
  - HR reads none, because it was never an audit reader (R2.10 point 1).

**5. QA round 2 survivor N08 (added by the coordinator).**
- No test covered the opening-message rule for a remark that has no raiser (one written by a job).
- **New test:** 11_qa_r2 #15 (line 273; plan 14 → 15). A task instruction is inserted with nobody signed in (owner the Employee; participants: `assignee` only). The AM's first message is the opening: `emp remark_assigned`, status `open`.
- **QA's mutant N08** (from `qa-p1t09/r2/mut2.py`, added to my copy of the harness), in scratch on the merged build:
```
== 11_qa_r2.test.sql: plan 1..15, 15 run, 0 failed
N08 KILLED restored=True | a remark with no raiser has no opening message (QA r2 mut2.py) | 11: ok 14 notok 1 err 0 3.2s ["not ok 15 - N08: a remark without a raiser: the first message (the AM's) is its opening, so the owner gets remark_assigned and it stays open"]
```
- The QA's uncommitted "## Round 2" section in `orchestration/reports/P1-T09-qa.md` is left as it is.
- The scratch container `p1t09r2-scratch` has been removed.
- **N08 on the shared database:** after adding #15 I took a second short lock period, with a fresh reset from this worktree (12:35:27Z to 12:37:05Z):
```
reset exit 0 12:36:52Z
supabase/tests/threads/11_qa_r2.test.sql ........ ok
supabase/tests/threads/10_security_r2.test.sql .. ok
Files=2, Tests=46,  6 wallclock secs ( 0.07 usr  0.04 sys +  0.06 cusr  0.02 csys =  0.19 CPU)
Result: PASS
```
  - 11 now has 15 tests, and 10 has 31.
  - The 242-test run above used 11 with 14 tests, before #15 was added.

**6. git status --short** (the merge is staged and not committed; my round 2b changes are not staged):
```
M  BUILD_PLAN.md
M  LOG.md
A  orchestration/reports/P1-T04p-build.md
A  orchestration/reports/P1-T04p-qa.md
A  orchestration/reports/P1-T04p-security.md
 M orchestration/reports/P1-T09-build.md
 M orchestration/reports/P1-T09-qa.md
A  scripts/perf.sh
A  supabase/migrations/20261223022442_02c_rls_perf.sql
A  supabase/perf/90_perf_timing.sql
M  supabase/tests/rls/24_security_r2.test.sql
A  supabase/tests/rls/90_perf.test.sql
A  supabase/tests/rls/qa_p1t04p_probes.test.sql
 M supabase/tests/threads/10_security_r2.test.sql
 M supabase/tests/threads/11_qa_r2.test.sql
?? supabase/migrations/20261223150000_07c_threads_audit_policy.sql
```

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

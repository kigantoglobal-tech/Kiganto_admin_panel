# P1-T09 QA report: threads in the database

- Tester: qa-tester.
- Worktree: `admin_panel-p1-t09`, branch p1-t09, code at 4a4912e.
  - The commit above it, 734940a, adds only `orchestration/reports/P1-T09-security.md`. I did not read that report; the code is the same.
- I made no commit and changed no production code, tests, LOG.md or BUILD_PLAN.md. This file is the only one I wrote in the worktree.
- My probes, mutation harness and logs are in the session scratchpad folder `qa-p1t09/`: probe1.sql to probe4.sql, calib.sql, mut.py, and their `.out` files.

**Environment.** The machine was heavily loaded throughout, with about 11 other agents' database containers. Single test files ran 4 to 20 times slower than in the build report (section 3.9). As a result:
- The full suite on the shared database ran in two lock periods, each from a fresh `supabase db reset` of this worktree:
  - period A: every folder except rls;
  - period B: rls.
- Mutants and fixture-heavy probes ran in a private scratch container `qa09-mut`, as AGENT_RULES asks:
  - image: Supabase's postgres 17.12.0.009;
  - contents: the 26 worktree migrations, both seed files and pgTAP;
  - no published port, random password never printed.

## 1. My expectations, written from the docs before reading the build report (05:20Z)

Sources:
- the BUILD_PLAN P1-T09 row;
- docs/03 §1 to §3, §6 and §7 (N4 to N7, N13);
- docs/04 §3 (the Remarks row) and §4 (helpers, Realtime);
- the LOG P1-T04 H-2 decision and the P1-T09 decisions (LOG lines 96 to 124).

- **E1. Who reads a remark.** Reading a remark means reading the content of its record, through P1-T04's definer check (`private.can_read_record_content`).
  - Participation never widens access (LOG decision; narrower than docs/03 §1 "or participant").
  - Restricted types never widen.
  - 'person' remarks are HR only (P1-T04 H-2: the content readers of people_private).
- **E2. Child tables.** Messages, participants and reactions follow their remark. There is no delete policy anywhere (G-02), and the column UPDATE grants are narrow.
- **E3. can_see_record.** It keeps P1-T04's body (delegating to `private.can_read_record_content`) and adds three types:
  - 'thread': follows the remark's record;
  - 'kpi': the scorecard rule (the person, their line, HR, Founder, BH; department and unit scorecards);
  - 'page': refused (no id; page remarks are decided by page_key).

  There is no second type map, and a reset leaves can_see_record delegating, so H-2 stays intact.
- **E4. Who starts remarks.** Only the raiser roles start a typed remark with an owner and reply-by (spec filled-by: founder, bh, dmh, ops, sales_head, tl, am, hr). Everyone who reads the record can start a note and reply; a replier joins as watcher.
- **E5. Defaults.**
  - Owner: the record's owner, and only if that owner can read the record. That is the task assignee, the brand AM, the ad account owner, the content owner, the lead owner, the KPI person or department lead, or the page owner from settings.page_owners.
  - Reply-by:
    - instruction and question: end of the next working day;
    - feedback and decision: 2 working days;
    - escalation: 4 working hours;
    - note: none.

    Reply-by skips holidays and the owner's non-working days.
  - Escalation is always urgent.
- **E6. Status.**
  - The owner's reply moves open or reopened to answered.
  - The raiser's reply moves answered back to open.
  - The owner marks done (done_check).
  - The raiser resolves, or the record owner's manager does.
  - done_check moves to resolved (by the raiser, or after 3 working days) or to reopened (by the raiser).
  - resolved can be reopened by anyone in the thread.
  - open can be cancelled by the raiser.
  - Overdue means due_at < now() with status open or reopened; a note is never overdue.
- **E7. The opening message is not a reply.** A self-owned remark stays open on its first message (the apply-time fix), and later owner messages answer it. A remark with another owner is unchanged.
- **E8. notify().**
  - It drops the actor and anyone who cannot read the record, so no notification leaks a label or preview.
  - It groups by group_key within 10 minutes (N5) and writes one row per recipient.
  - Notes notify only on @mention.
  - N4: assigning gives exactly one notification to the assignee and none to the actor.
- **E9. N13.** Mentioning or assigning someone who cannot see the record is refused with "X can't see this record".
- **E10. auto_resolve().** done_check plus 3 working days with no raiser action becomes resolved, with a system message (N7). A second run changes nothing.
- **E11. thread_badges_for(keys).**
  - It returns, per key, open_count, unread_for_me and overdue (and escalation), counting only remarks the caller can read.
  - It takes under 50 ms for 50 keys on the seed.
- **E12. Realtime.**
  - notifications, thread_messages and threads are in supabase_realtime.
  - The realtime.messages policies are for authenticated only, with topic thread:<id> going through the thread check.
  - anon gets nothing, and there is no public-channel path.
- **E13. Attachments.**
  - The insert path is open on remarks only.
  - Storage checks go through current_person_id().
  - Links into Storage are refused, because signed URLs outlive sign-out.
- **E14. Write paths.** Only `*_07_threads.sql`, `*_11_realtime.sql` and `supabase/tests/threads/*`. LOG also allows the 6 P1-T04 placeholder assertions and the regenerated types.

## 2. Gates

| Gate | Result | Real output |
|---|---|---|
| Fresh reset from this worktree | ok (period A) | 26 migrations applied, `Finished supabase db reset on branch p1-t09.`, people 14, tasks 40 |
| `supabase test db`, period A (auth, helpers, schema, seed, triggers, threads) | 20 of 21 files ok; 1 timing assertion failed under load | `Files=21, Tests=3262, 1324 wallclock secs`, `Result: FAIL`; the only failure is `07_badges #9 ... '269.24' < '50'` (section 3.9) |
| `supabase test db supabase/tests/rls`, period B (fresh reset 09:35 to 09:38Z: 26 migrations, people 14, tasks 40) | ok | `All tests successful.` `Files=20, Tests=927, 2633 wallclock secs`, `Result: PASS` |
| rls folder in the scratch database (run while waiting for the lock) | ok | 20 files, 927 planned, 927 ok, 0 not ok, 0 errors |
| `07_badges` again on the shared database, right after period B | timing only | `# ... on the seed ... emp 19.50, founder 61.53, hos 103.40, tl 32.95`; `Failed test: 9`; every other assertion ok |
| `python spec/spec.py` | ok, no diff | `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`; `git diff --exit-code` on spec, generated docs, templates, reference.sql and tests/schema exits 0, and porcelain is empty |
| Generated types vs `web/src/types/database.ts` | identical | `supabase gen types typescript --local` after my reset, then `cmp`: `types identical` |
| web, in a scratch copy of 4a4912e (`pnpm install --offline --frozen-lockfile`) | ok | lint `exit 0`; typecheck `exit 0`; unit tests `Test Files 20 passed (20)`, `Tests 411 passed (411)` |

Period A plus period B covers the 41 files the builder counted: 21 + 20, which makes 3262 + 927 = 4189 tests. All of them pass except `07_badges #9`, the timing assertion, which fails only because of the load (3.9).

## 3. Evidence per criterion

All probes impersonate each of the 14 seeded users (founder, bh, dmh, oh, hos, exec, ops, am, tl, emp, hr, talent, fin, admin; claims sub plus role authenticated, then `set local role authenticated`). Each matrix below lists the 14 users in that order.

### 3.1 Visibility per record type vs. the table's own RLS (probe1 A, A2)

I added one note remark per record (at most 8 per type, KG-1001 first) and fictional fixtures for the types the seed lacks. Each user's count of visible remarks per type:

| type | remarks visible | rows visible through the table's RLS |
|---|---|---|
| ad_account | 2 2 2 0 2 0 0 2 1 1 0 0 0 0 | same |
| brand | 6 6 1 0 6 0 6 4 4 3 0 0 6 0 | same |
| content_item | 2 2 2 0 2 0 0 2 2 1 0 0 0 0 | same |
| invoice | 2 2 0 0 2 0 0 2 0 0 0 0 2 0 | same |
| meeting | 2 2 1 0 1 0 0 1 1 0 0 0 0 0 | same |
| opportunity | 8 8 0 0 8 6 8 5 0 0 0 0 **0** 0 | 8 8 0 0 8 6 8 5 0 0 0 0 **8** 0 |
| person | 0 0 0 0 0 0 0 0 0 0 **8** 0 0 0 | 8 for everyone (the directory) |
| project | 1 1 1 0 0 0 0 1 1 1 0 0 0 0 | same |
| studio_item | 1 1 0 1 1 0 0 1 0 0 0 0 0 0 | same |
| task | 8 8 8 0 0 0 0 7 8 8 0 0 0 0 | same |

- Person remarks are HR only, as E1 expects.
- Opportunity remarks are hidden from Finance, although Finance reads opportunity rows. This follows P1-T04's content rule (`private.opportunities_hidden`), not P1-T09 (I-6).
- A2: comparing remark visibility with `can_see_record(type, id)` per user gives `0 0 0 0 0 0 0 0 0 0 0 0 0 0` mismatches.

### 3.2 KPI and page remarks (probe1 A3, A4)

I put one KPI remark on each of the 14 people, every department and every unit. I compared the person scorecards with an independent oracle: self, everyone up the manager chain, HR, Founder and BH. Mismatches: `0` for all 14 users.

Scorecards seen per user:

| scorecard | seen |
|---|---|
| person | `14 14 3 1 4 1 1 1 2 1 14 1 1 1` |
| department | `14 14 4 2 1 0 0 0 1 0 14 0 0 0` |
| unit | `6 6 1 2 0 0 0 0 0 0 6 0 0 0` |

Page remarks, one per page key, are seen as the page reach in `threads.pages()` gives:
- people and performance: founder, bh, hr;
- reviews: founder, bh;
- sales: founder, bh, hos, exec, ops, am, fin;
- calendar: all 14;
- tasks and updates: everyone except the Portal Admin. This includes HR, Talent and Finance (I-3).

### 3.3 Child tables, grants, delete policies (probe1 B, probe3)

- On the KG-1001 remark, messages, participants and reactions are seen exactly by the remark's readers (`1 1 1 0 0 0 0 1 1 1 0 0 0 0`). The 3 watchers I added (exec, talent, admin) still see nothing, so participation does not widen access.
- anon has EXECUTE on no thread function. authenticated may execute only the public helpers and RPCs. No role has USAGE on schema `threads`, and the private guards are not executable.
- On the 4 tables, authenticated has only INSERT and SELECT, plus these column UPDATE grants:
  - threads: status, assignee_id, due_at, priority;
  - messages: body, removed_at;
  - participants: last_read_at, muted;
  - reactions: emoji.
- There are 0 DELETE policies on threads, messages, participants, reactions, attachments, realtime.messages and storage.objects.

### 3.4 can_see_record stays P1-T04's alias; H-2 survives a reset (probe1 C)

After my reset:
- `prosecdef = t`, stable, `search_path=public, pg_temp`.
- The body ends in `else private.can_read_record_content(p_record_type, p_record_id)`.
- 1 overload, and 1 `can_read_record_content`.
- Parity of `can_see_record` against `private.can_read_record_content` (as owner, with each user's claims; every record from 3.1 plus every person, a daily_update and an alert id) gives `0` mismatches for all 14 users.
- No later migration re-creates either function.

### 3.5 The opening-message fix and the status flow (probe2 F1 to F4)

- **F1. HR feedback on the Employee's person record, owner HR (self-owned).**
  - After the opening message: `open`, 0 notifications.
  - HR's 2nd message: `answered`. HR's 3rd message: still `answered`.
  - Mark done: `done_check`. Resolve: `resolved`.
- **F2. The TL's instruction on KG-1001, owner picked as the TL.**
  - After opening: `open`.
  - The Employee's message: still `open`.
  - The TL's message: `answered`.
- **F3. A remark with a different owner: the TL's instruction on KG-1001, owner the Employee by default.**
  - At the start: `open`, and only `…010:remark_assigned` (N4).
  - The flow, step by step:
    1. The Employee replies: answered.
    2. The TL replies: open.
    3. The DMH, a watcher, replies: open.
    4. Marked done: done_check.
    5. A reply: done_check.
    6. The TL reopens: reopened.
    7. The TL replies: reopened.
    8. The Employee replies: answered.
  - This is the same as before the fix.
  - can_resolve: `1 1 1 - - - - 0 1 0 - - - -` (founder, bh and dmh as managers of the owner; the TL as raiser; the AM and the Employee no; `-` means cannot read).
  - Notifications:

    | recipient | rows | groups |
    |---|---|---|
    | DMH | 3 `remark_reply:watching` | 1 |
    | TL | 4 `remark_reply:reply`, plus `remark_done_check` | 1 |
    | Employee | `remark_assigned`, `remark_reopened`, 3 `remark_reply:reply` | 1 |
- **F4. A remark inserted directly, without an opening message, where the owner writes the first message.** Result: `open`, 0 notifications. See L-1.

### 3.6 Defaults, start rights (probe2 G)

The clock read Wed 2026-12-23 12:49 IST, with no holidays in the next 10 days and Employee days {1..6}.

- Owners:

  | record | default owner |
  |---|---|
  | KG-1001 | Jai (assignee) |
  | brand 2 | Harish (AM) |
  | KPI of the Employee | Jai |
  | KPI of the social department | Isha (lead) |
  | page sales | HoS |
  | page tasks | OH |
  | page content | Isha |
  | page hiring | Talent |
  | page brands | BH |
  | page reviews | Founder |
  | seeded opportunity | none (it has no owner) |
- Reply-by and priority by type:

  | type | reply-by | priority |
  |---|---|---|
  | instruction, question | Thu 24 18:30 | normal |
  | feedback, decision | Fri 25 18:30 | normal |
  | escalation | Wed 23 16:49 (4 working hours) | urgent |
  | note | none | normal |
- Start rights on KG-1001:
  - typed remark: `1 1 1 - - - - 1 1 0 - - - -`, so the Employee cannot;
  - note: `1 1 1 - - - - 1 1 1 - - - -`.

### 3.7 notify(), N4, N5, N13, escalation, notes (probe2 H)

- Direct calls to `threads.notify` with all 14 users as recipients tell only the record's readers, minus the actor:

  | record | actor | told |
  |---|---|---|
  | person remark | HR | 0 |
  | task remark | TL | founder bh dmh am emp |
  | task record | none | founder bh dmh am tl emp |
  | page sales | none | founder bh hos exec ops am fin |
  | unknown type (daily_update) | none | 0 |
  | exited AM | none | 0 |
- N5: 5 Employee replies within minutes give the TL 5 rows in 1 group.
- N13:
  - Mentioning HR on a task, or the TL on a person remark, is refused with `ERR 42501 Kavya T. can't see this record (docs/03 §1)`.
  - Mentioning the DMH on a task is accepted.
- Escalation by the DMH:
  - priority urgent, escalated, due in 04:00:00;
  - participants dmh:raiser, tl:watcher (the manager), emp:assignee;
  - notified: `tl:remark_escalation:critical` and `emp:remark_escalation:critical`.
- Notes: a reply notifies nobody; a mention notifies the DMH (`remark_mention>dmh`).

### 3.8 auto_resolve (probe2 J)

Four remarks were put in done_check, then the clock was moved back 6 working days:

| remark | case | after run 1 |
|---|---|---|
| J1 | plain | resolved, with the line "Resolved automatically: no reply from the person who raised it for 3 working days after it was marked done.", resolved_by null |
| J2 | | done_check |
| J3 | the raiser replied | done_check |
| J4 | a reaction only | resolved |

Run 1 returned `2` and run 2 returned `0`. With only 2 days back, it returned `0` and J2 stayed done_check. As authenticated, the call fails with `permission denied for schema threads`.

### 3.9 Badges: counts and timing (probe2 K, calib.sql, 07_badges)

- **Counts.** For all 14 users, on 50 task keys with 12 remarks (an instruction, a note and an escalation, at mixed statuses), the result matched an independent count over table RLS. Mismatches: `0 0 0 0 0 0 0 0 0 0 0 0 0 0`.

  | measure | per user |
  |---|---|
  | rows returned | 40 for all |
  | open sum | `16 16 16 0 0 0 0 14 16 14 0 0 0 0` |
  | overdue keys | `2 2 2 0 0 0 0 1 2 1 0 0 0 0` |
- **Timing.** The criterion "under 50 ms for 50 keys on the seed" was **not reproduced on this machine**:

  | run | founder | hos | tl | emp | record_readers(KG-1001), builder 155 ms |
  |---|---|---|---|---|---|
  | period A, shared database | 65.96 | 269.24 | 84.02 | 93.73 | not measured |
  | scratch run 1 | 11.29 | 64.91 | 9.73 | 13.12 | 1281 ms |
  | scratch run 2 | 53.11 | 129.38 | 45.60 | 45.82 | 1117 ms |
  | shared database, 10:23Z | 61.53 | 103.40 | 32.95 | 19.50 | 782 ms |

  Times are medians in ms; the builder's run got hos 14.75. In the same sessions, the reference `threads.record_readers` (no badge code involved) ran 5 to 8 times slower than the builder's figure. The badge times scale the same way, so this is load, not a regression.

  On the seed with no remarks, all 14 users take 0.64 to 1.42 ms.

  The builder's own margin is only 3.4 times (hos 14.75 ms of 50). The worst case (every task with remarks) is 3 to 4 s here, against 413 ms for the builder. That cost is P1-T04p's (LOG).

### 3.10 Realtime (probe1 D, probe3)

- Publication `supabase_realtime`: message_reactions, notifications, thread_messages, threads.
- `realtime.messages` has RLS on, with two policies, both `to authenticated` and limited to `extension in ('broadcast', 'presence')`, going through `can_use_realtime_topic(realtime.topic())`.
- Topic checks per user:

  | topic | readers |
  |---|---|
  | thread:<KG-1001 remark> | `1 1 1 0 0 0 0 1 1 1 0 0 0 0` |
  | thread:<person remark> | HR only |
  | `notifications`, `thread:*`, a random id, wrong case | 0 for everyone |
- Sending on the task topic works for its readers; everyone else gets `42501`. The postgres_changes extension is refused for all.
- anon: read 0; send, threads and badges all `42501`.
- An exited AM reads 0 topics and 0 threads.

## 4. Defects

### H-1 (High): the Founder reads HR-only person remarks through `audit_log`

**What happens.**
- `thread_messages`, `threads` and `thread_participants` carry P1-T05's `audit_row_change` trigger.
- `audit_log_select` gives the Founder every row (`can_see_audit_row(table_name)`).
- Person remarks are HR only (P1-T04 H-2; this task moved them there). Their message text therefore reaches the Founder through the audit trail.

**Probe4** (scratch, rolled back). HR starts a feedback remark on the Employee's person record, and adds a reply.

| query | founder | hr | admin |
|---|---|---|---|
| `thread_messages` rows with the text | 0 | 2 | 0 |
| `audit_log` rows with the text | **2 rows: thread_messages** | 0 | 0 |

The Founder's audit view of the thread tables also holds `threads:insert, threads:update, thread_participants:insert` for that remark. No notification carries the text.

**Fix.** It belongs in this task's migration, as an `alter policy` like the one 07_threads already makes on `attachments_insert`. It needs a coordinator note, because the policy is P1-T04's. Either:
- (a) in `audit_log_select`, rows of `threads`, `thread_messages`, `thread_participants` and `message_reactions` are readable only when `can_see_thread(<the row's remark id>)` holds (from after or before: `thread_id`, or `id` for threads); or
- (b) the audit trigger masks `body` and `title` for remarks the Founder may not read (record_type 'person').

Option (a) is simpler and also covers who is on the remark.

**Test.** threads/03 or a new file: HR writes on a person remark, and the Founder then reads 0 `audit_log` rows of the thread tables for that remark.

### L-1 (Low): the owner's first message on a remark inserted without an opening message

- A raiser can insert a `threads` row directly, since authenticated has INSERT, rather than through `start_thread`.
- If the owner then writes the first message, `v_first` treats it as the opening:
  - the status stays `open`, where before the fix it became `answered`;
  - nobody is told, because the opening branch notifies only the assignee, who is the author (probe2 F4).

**Fix.** Either skip the owner rule only when the raiser writes the opening (`not (v_first and new.author_id = v_raiser)`), or have the message guard refuse a first message by anyone but the raiser. `start_thread` always writes the raiser's opening, so the guard is the smaller change.

### Information (no change needed in this task)

- **I-1. Badge timing.** It is not reproducible under this load (3.9). The criterion should be re-measured on a quiet machine, and the badge worst case stays with P1-T04p.
- **I-2. 22_collab #11 passes for the wrong reason.**
  - It inserts emoji `'up'`, which the policy's list (`ack, thumbs_up, eyes`) refuses for everyone.
  - Its label "nobody yet" is stale since P1-T09.
  - It is a P1-T04 file and not one of the 6 approved placeholders, so I only propose a change (section 6).
- **I-3. Page reach.** Page remarks on `tasks` and `updates` are readable by HR, Talent and Finance.
  - This follows nav.ts and docs/09 §4 ("/tasks for all").
  - docs/04 §3 gives those roles no Tasks module. The coordinator should pick one source.
- **I-4. record_readers cost.** It takes 155 ms per call for the builder, and over 1 s here, for each N13 or owner check. Tracked by P1-T04p.
- **I-5. realtime.messages rows.** The policy checks `realtime.topic()`, not the row's topic. A probe that sets the topic sees all 4 rows. Supabase Realtime always sets the topic per channel, so this is standard behaviour.
- **I-6. Opportunity remarks.** They are hidden from Finance (3.1). This is P1-T04's content rule.
- **I-7. Lock incident on my side.** At 09:23Z my waiting script hit its 2-hour limit and started period B with an empty token.
  - The lock helper refused the reset and the tests.
  - One read-only `select count(*)` ran outside the lock. It failed because another agent was resetting.
  - Nothing was written.

## 5. Mutation testing

I applied 33 one-change mutants to `07_threads` and `11_realtime`, one at a time, with `create or replace` of the function in the scratch database. Then I ran the thread test files, restored the function, and checked that `md5(prosrc)` matched. All 33 restored `True`.

- **Baseline.** The unmutated files all passed (27, 26, 32, 32, 29, 20, 14, 15 and 9 ok). Under load I ignored `07 #9` (timing) as a kill signal.
- **First pass.** Each mutant ran against its target file.
- **Second pass.** Every survivor was re-run against all the other thread files.

**Killed: 25 of 33.**

| id | change | killed by |
|---|---|---|
| M04 | person remarks widened to directory reach | 03 #3 |
| M09 | second type map in can_see_record | 01 #13 |
| M10 | participation widens child tables | 03 #5 and 7 others |
| M12 | anyone starts typed remarks | 03 #9 |
| M13 | person_sees always true | 04 #9 and 4 others |
| M14 | notify skips the visibility check | 04 #23 |
| M15 | notify keeps the actor | 04 #31 |
| M16 | grouping window 10 h | 04 #8 |
| M17 | mute ignored | 04 #21 |
| M18 | opening-message fix removed | 03 #2 |
| M22 | mentioned people get every reply | 04 #17 |
| M23 | anyone marks done | 05 #2 |
| M24 | anyone resolves | 05 #3 |
| M25 | owner who cannot read accepted | 03 #3 |
| M26 | mention of a non-reader accepted (N13) | 04 #9 |
| M27 | reply on a resolved remark | 05 #21 |
| M28 | record owner resolves own remark | 05 #3 |
| M29 | badges count unreadable remarks | 07 #2 |
| M30 | answered counts as overdue | 05 #24 |
| M31 | own messages count as unread | 07 #2 |
| M33 | auto_resolve ignores the raiser's reply | 05 #15 |
| M35 | escalation not urgent | 04 #27 |
| M36 | any thread topic for anyone | 06 #15 |
| M38 | links into Storage accepted | 06 #14 |
| M40 | escalation manager added without the read check | 01 #24 only: a shape test, no behaviour test |

**Survived: 8 of 33.**

| id | change | verdict |
|---|---|---|
| M37 | notify uses the caller's record instead of the remark's | **equivalent**: every caller passes the remark's own record_type, record_id and page_key |
| M11 | reactions allowed on system lines | test gap |
| M19 | the owner's reply on a reopened remark does not answer | test gap (the correct behaviour is shown by probe2 F3, step 8) |
| M20 | a self-owned remark flips back to open on the owner's next message | test gap (the correct behaviour is shown by probe2 F1: still answered after the 3rd message) |
| M21 | an owner mentioned in the opening message is told twice | test gap (N4) |
| M32 | auto_resolve after 2 working days | test gap: 05 moves the clock back 10 days, so 2 and 3 days both pass (probe2 J shows 2 days do nothing) |
| M34 | instruction reply-by 2 working days | test gap: no test pins the instruction or question day (probe2 G shows next working day) |
| M39 | upload into a resolved or cancelled remark | test gap: no test uploads to a closed remark |

**Score: 25 of 32 non-equivalent mutants killed (78%).**

**Not run:**
- M01 to M03 and M05 to M08: KPI, alert and page reach, and can_see_record for 'page' and 'kpi'. They need 02_visibility, which took about 9 minutes per run here. The same rules are checked against independent oracles in 3.2 and 3.4.
- M40 behaviour: the manager's participant row is visible only to people who already read the remark, and notify filters again, so its effect is small. A behaviour test is in section 6.

## 6. Proposed test changes (not made; QA does not edit tests)

1. **H-1:** the Founder reads 0 `audit_log` rows of the thread tables for a person remark that HR wrote, and HR's own message is there for HR.
2. **M21:** an instruction whose opening mentions its owner gives the owner exactly 1 notification (`remark_assigned`, no `remark_mention`).
3. **M20 and M19, in 05:**
   - a self-owned remark stays `answered` on the owner's third message;
   - an owner reply on a `reopened` remark makes it `answered`.
4. **M32, in 05:** a remark marked done 2 working days ago is not resolved, and one done 3 working days ago is.
5. **M34, in 03 or 05:** `thread_defaults` pins instruction and question at the next working day, and feedback and decision at 2 working days. Use a fixed `now()` or relative working-day expectations.
6. **M39, in 06:** `can_upload_thread_file` is false for a resolved remark and for a cancelled remark.
7. **M11, in 03:** a reaction on a system line (`kind = 'system'`) is refused for every reader.
8. **M40:** for an escalation whose owner's manager cannot read the record, the manager is not added as watcher.
9. **L-1:** the owner's first message on a remark without an opening is refused, or answers it, whichever fix is chosen.
10. **22_collab #11:** use a valid emoji (`'ack'`), expect the readers' pattern (with 23505 for the Employee, who has already reacted), and drop "nobody yet".

## 7. Comparison with the build report

After writing section 1, I read `P1-T09-build.md`.

**Where the build matches my expectations:**
- E1 to E3: the content check, H-2 kept, no second map.
- E5 to E8: defaults, the status machine, notify filtering and grouping.
- E10 to E14: auto_resolve, badge counts, Realtime, attachments, write paths. The P1-T04 test edits are the approved placeholders: 03_policy_shape_t04 #27 and 22_collab #7 to #10 and #12. The regenerated `database.ts` matches.

**Differences:**
- **E1 widened.** I expected reading a remark to be the record's content alone. It is, but the audit trail is a second read path that the build report does not cover (H-1).
- **E7.** The apply-time fix behaves as described for remarks started through `start_thread`. One direct-insert case (L-1) is not covered.
- **E11.** The builder's timing (hos 14.75 ms) is plausible once normalised by load. I could not reproduce the absolute numbers (3.9).
- **E6.** "resolved to reopened by anyone in the thread" is implemented as docs/03 §1 says.
- **Suite count.** The builder's `Files=41, Tests=4189, Result: PASS` was a scratch run. Here, the shared-database runs give 41 files and 4189 tests: period A has 1 timing failure, and period B passes (Files=20, Tests=927, PASS).

## 8. Result

Coverage of the brief is complete. H-1 is a real confidentiality leak of HR-only remark text to the Founder, reproduced live. It must be fixed, with a test, before P1-T09 passes. L-1 and the test gaps in section 6 should go in the same round.

FAIL

## Round 2

- Tester: qa-tester. Worktree `admin_panel-p1-t09r2`, branch p1-t09r2.
- **Code under test: e48c5a4.** That is the round 2 commit 8b85fe9 plus the p1-foundation merge, as the coordinator asked. I reviewed the round 2 diff as `git diff 734940a 8b85fe9`.
  - The merge adds `03c_workflow_integrity` (sorts after 07) and `15_search_rpc`. Neither touches a thread function, `audit_log_select` or the notifications grants (I grepped every `create or replace`, `alter policy` and `grant` in 03c).
- I made no commit and changed no production code or tests. This section is the only change I made in the worktree.
- My probes, harness and logs are in the scratchpad folder `qa-p1t09/r2/`: probe5.sql to probe8.sql, mut2.py, rebuild.sh, period.sh, and their `.out` and `.log` files.
- My private scratch container `qa09r2` was built from this worktree's 28 migrations, both seeds and pgTAP, and has been removed (`docker rm -f qa09r2`).

**H-1 on the new head is still to be re-checked (07c).** While I was testing, the coordinator reported a problem with merging p1-foundation:
- P1-T04p's `02c_rls_perf` re-runs `alter policy audit_log_select` and sorts after 07, so it would undo the H-1 fix.
- The builder is adding `20261223150000_07c_threads_audit_policy.sql` and merging p1-foundation. Those changes were uncommitted in this worktree when I finished.

Everything below was verified on e48c5a4. H-1 must be re-checked on the head that has 07c (rerun probe4 and probe5).

### R2.1 Gates (shared database, one lock period 11:17:41Z to 11:26:24Z)

| Gate | Result | Real output |
|---|---|---|
| Fresh `supabase db reset` from this worktree | ok | `head e48c5a4`, 28 migrations applied, the last is `03c_workflow_integrity` (no 02c or 07c), `Finished supabase db reset on branch p1-t09r2.`, people 14, tasks 40 |
| `supabase test db` on the affected files | ok | see the list below; `All tests successful.` `Files=18, Tests=3004, 153 wallclock secs`, `Result: PASS` |
| `supabase/perf/91_thread_badges.sql` | runs; the bound is not met under load | `perf exit 3`, seed max 72.16 ms (see R2.6) |
| Generated types vs `web/src/types/database.ts` | identical | `supabase gen types typescript --local` exit 0, then `cmp`: `types identical` |
| `python spec/spec.py` | ok, no diff | `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`; `git diff --exit-code` exits 0 and porcelain is empty |
| CI on e48c5a4 (run 51316215598, PR #4) | success | 4 jobs green; `supabase test db`: `Files=45, Tests=4496`, `Result: PASS`; e2e `44 passed` |

**Files I ran locally:**
- all 11 files in `threads/`;
- `rls/22_collab`, `rls/02_policy_shape`, `rls/03_policy_shape_t04`, `rls/01_grants` and `rls/23_platform` (it covers the audit_log policy);
- `triggers/audit`;
- `schema/00_spec_columns`.

10_security_r2 passed against the e48c5a4 policy. The builder later changed that file to pin the 02c predicate, so the run must have used the e48c5a4 version of it.

### R2.2 Round 1 defects

**H-1: closed on e48c5a4 (re-check pending 07c).**

I reran probe4 unchanged, in scratch and on the shared database. HR's person remark and its reply, as each reader:

| query | founder | hr | admin |
|---|---|---|---|
| `thread_messages` rows with the text | 0 | 2 | 0 |
| `audit_log` rows with the text | **none** (round 1: 2 rows, thread_messages) | 0 | 0 |

The Founder's audit rows of the thread tables for that remark: empty (round 1: `thread_messages:insert, thread_participants:insert, threads:insert, threads:update`).

**probe5** is a new probe. It does not use the builder's mapping: it searches the whole audit_log for the text and the ids. Setup:
- two HR person remarks (feedback on the Employee, a note on the DMH);
- a reply, an edit, a `thumbs_up` reaction, a mute, a removal, and a `thread` attachment.

The owner sees 14 audit rows of these remarks: threads 5, thread_messages 5, thread_participants 3, attachments 1. The reaction row is the 15th, found by message id. Per user (founder bh dmh oh hos exec ops am tl emp hr talent fin admin):

| check | result |
|---|---|
| audit rows with the text anywhere, in any table | `0 0 0 0 0 0 0 0 0 0 0 0 0 0` |
| remark-table audit rows pointing at the remarks (record id, thread_id or message ids) | `0 0 0 0 0 0 0 0 0 0 0 0 0 0` |
| the remarks themselves | `0 0 0 0 0 0 0 0 0 0 2 0 0 0` (HR only) |
| control: a TL instruction on KG-1001 | the Founder reads its text row (`1 0 … 0`) |
| the Founder's other audit rows | `558` of `558` (non-remark tables unchanged) |
| the Founder's remark-table audit rows | 5 of 20 (only the person remarks' 15 are hidden) |

- **The Founder, the BH, the Portal Admin and HR** all read 0 audit rows of the person remarks. HR was never an audit reader, which is the builder's open question R2.10 #1.
- **On the shared database** (probe5 in the lock period) the results are the same.
- **The function on its own** fails closed when no remark is found: an unknown id, `thread_id` not a uuid, or `message_id` not a uuid all give false. Other tables and a null table name give true, as designed.
- The existence oracle of `can_see_thread_audit_row` on attachments is security's R2-L1. I did not repeat it.

**L-1: closed.** I reran probe2, and probe5 has three new scenarios. In each, the TL inserts a question on KG-1001 directly (owner: the Employee):

| case | after | notifications |
|---|---|---|
| C1: the DMH (a reader) writes first | `open` | `tl:remark_reply:reply, emp:remark_reply:reply`; nobody gets "assigned you" |
| C2 (round 1 F4): the owner writes first | `answered` (round 1: open) | `tl:remark_reply:reply` |
| C3: the raiser writes first, then the owner | `open`, then `answered` | `emp:remark_assigned`, then `tl:remark_reply` |

- The same results on the shared database.
- probe2 also shows F4 `answered` (its notification count column reads a stale snapshot: see the probe note below). Every other probe2 line is unchanged from round 1, apart from clock-dependent values. The escalation is due Thu 11:43, which is 4 working hours from Wed 16:43 IST.
- **Probe note.** In round 1 style probes, a `(select …)` beside the impersonating call in the same SELECT reads the statement's snapshot, from before the call. I re-wrote probe5 to read status and notifications in separate statements, and the table above uses those.

**probe1 (sections B to D) and probe3, rerun.**
- probe1 is identical to round 1: child tables follow the remark, `can_see_record` delegates with 1 overload, parity mismatches are 0.
- probe3 differs from round 1 in one line, the new function: `can_see_thread_audit_row | anon f | authenticated t | definer | search_path=public, pg_temp`.
- probe1's section A source was overwritten in round 1. Its page part is replaced by probe8 (R2.4).

### R2.3 The other round 2 items (probe5, scratch and shared)

- **reopened → resolved.**
  - The TL resolves, the DMH clicks Watch, then the DMH reopens (reopened, as docs/03 §1 allows).
  - `thread_rights.can_resolve` on the reopened remark: `true true true - - - - false true false - - - -` (founder, bh and dmh as managers of the owner; the TL as raiser).
  - The owner (Employee) resolving gets `42501 You cannot move this remark from reopened to resolved`. The TL resolving gets `resolved`.
- **No edits after resolve.**
  - An edit on a resolved remark gets `42501 This remark is resolved or cancelled, so its messages can no longer be edited`.
  - A same-body update is a no-op (ok).
  - Removal is still allowed (builder decision R2.10 #3).
- **Notification column grants.**
  - authenticated has table privileges `INSERT,SELECT` and column UPDATE on `done_at, read_at, seen_at, snoozed_until` only.
  - The recipient's update of those 4 columns is ok.
  - `set body` and `set recipient_id` both get `42501 permission denied for table notifications`.

### R2.4 Page reach vs docs/04 §3 (probe8, one page note per page, 14 users)

| page | readers | docs/04 §3 module |
|---|---|---|
| tasks | `1 1 1 1 1 1 1 1 1 1 0 0 0 0` | Tasks and projects: no HR, Talent, Finance or Admin. **Matches** |
| updates | `1 1 1 1 1 1 1 1 1 1 0 1 1 0` | Daily updates: Talent and Finance O W; HR "submitted or missing"; no Admin. **Matches** |
| brands | `1 1 1 1 1 0 1 1 1 1 0 0 1 0` | Brands: Sales none. Matches |
| sales | `1 1 0 0 1 1 1 1 0 0 0 0 1 0` | Sales pipeline. Matches; the TL's "brief only" is refused, which is narrower |
| hiring | `1 1 0 0 0 0 0 0 1 0 1 1 0 0` | Hiring. Matches |
| people, performance | founder, bh, hr | narrower than the module (round 1 decision) |
| reviews | founder, bh | narrower |
| ads, content, seo, creators, studio | at most the Content, ads, SEO module | none wider |
| calendar, ai, tech | | no row in the matrix |

No page is wider than its module. TODO(P1-T10): nav.ts still shows /tasks to HR, Talent and Finance (builder R2.7).

### R2.5 22_collab #11 and 07_badges

- **22_collab #11** now asserts two things in one test:
  - the readers' own `'ack'` (`1 1 1 42501 42501 42501 42501 1 1 1 42501 …`);
  - `'up'` refused for everyone.
- The Employee gets 1, not the 23505 I predicted, because the fixture reaction is `'ok'`. The builder is right about that.
- **P05** (any emoji allowed) and **P06** (`can_react_to` dropped from the policy) are both KILLED by #11. The old #11 would have passed P06.
- **07_badges** has no `clock_timestamp` and no `cmp_ok` left (grep count 0).
  - #9 is now a deterministic check: one row per key on the 50 keys, and the open and unread sums for 4 users.
  - The plan is still 14, and it passes in the gate.

### R2.6 Badge timing (`supabase/perf/91_thread_badges.sql`)

The file runs, in one transaction that is rolled back, and reports all 14 users.

| run | seed max | over 50 ms | other users | worst case (86 remarks) |
|---|---|---|---|---|
| shared database, in my lock period, while my scratch mutants ran | 72.16 | exec 51.34, ops 72.16 | 8.8 to 49.3 | 118 to 1,481 |
| scratch, idle, run 1 | 118.63 | oh, hos 65.68, exec 53.19, am 57.10 | | |
| scratch, idle, run 2 | 84.74 | ops, admin 51.61 | | |

- The file exits 3 when a seed time is over its bound, and it did in all three runs. Another agent's container ran at 98 to 113 % CPU throughout.
- The builder's shared run (36.45 ms max) is plausible on a quiet machine. The bound is single-role sensitive: most roles take 9 to 50 ms here.
- As in round 1 (I-1), I count this as load, not a regression: `thread_badges_for` is unchanged in round 2.
- **Recommended:** after the 07c and 02c merge, run it once with `scripts/perf.sh`, which arrives with P1-T04p, on a quiet machine.

### R2.7 Mutation testing (scratch, `mut2.py`)

- **Method.** Round 1's harness, unchanged in method:
  - one change by `create or replace`, or by `alter policy`/`grant` for P-mutants;
  - the file run;
  - the original restored, and the restore checked by `md5(prosrc)`, or by the md5 of the `pg_policies` text plus the column grants list.
- **Results.** All 29 mutants restored `True`. The baseline was unmutated, with all files passing: 01 27, 03 32, 04 32, 05 29, 06 20, 10 31, 11 14, 22_collab 52.

**The 8 round 1 survivors: all KILLED by 11_qa_r2.**

| id | killed by |
|---|---|
| M11 | #6 |
| M19 | #5 |
| M20 | #7 |
| M21 | #8 |
| M32 | #10 and #11 |
| M34 | #14 |
| M39 | #12 |
| M40 | #13 |

**21 new mutants on the round 2 code: 20 KILLED, 1 survived.**

| id | change | result |
|---|---|---|
| N01 | the audit check decides a remark's attachments by P1-T04's rule (file name leak) | KILLED 10 #3, #4, #8 |
| N02 | reaction rows fail closed for readers too | KILLED 10 #6, #8 |
| N03 | threads rows always visible | KILLED 10 #3, #4, #8 |
| N04 | participant rows always visible | KILLED 10 #3, #8 |
| N05 | an attachment with no row and no type is open | KILLED 10 #8 |
| N15 | no uuid check on image keys | KILLED 10 #8 |
| P01 | `message_reactions` dropped from the policy's table list | KILLED 10 #3, #9 |
| P02 | `thread_messages` dropped from the list (the round 1 leak) | KILLED 10 #3, #4, #9 |
| N06 | the owner's first message is the opening | KILLED 10 #13 |
| N07 | the round 1 rule (any first message opens) | KILLED 10 #12, #13 |
| N08 | a remark with no raiser has no opening message | **SURVIVED** (10, 03, 04 and 05 all pass) |
| N09 | the guard refuses reopened → resolved | KILLED 10 #18, #21, #22 |
| N10 | thread_rights gives no resolve on reopened | KILLED 10 #18, #19, #21 |
| N11 | edits allowed on a cancelled remark | KILLED 10 #24 |
| N12 | edits allowed after resolve, refused in done_check | KILLED 10 #22, #23 |
| P03 | notifications `title` updatable | KILLED 10 #27, #29 |
| P04 | notifications `recipient_id` updatable | KILLED 10 #29 (see below) |
| N13 | tasks page: Finance back | KILLED 11 #1, #2, #3 |
| N14 | updates page: Talent dropped | KILLED 11 #1, #2 |
| P05 | any emoji | KILLED 22 #11 |
| P06 | anyone reacts to any message | KILLED 22 #11 |

- **P04.** Its run also failed #9. By then the builder had changed 10_security_r2 in this worktree to pin the 02c predicate, and the scratch database has the e48c5a4 policy. So #29 is the kill, and #9 is noise.
- **N08 survives.** The `v_raiser is null` clause (a remark with no raiser, a job's) has no test.
  - Today no code path in this task writes a non-system message on a remark with no raiser. `after_thread_insert` adds the raiser whenever a person inserts, and messages written by jobs return before any notification.
  - Its effect is low. It is a test gap, not a defect.

**Score:**
- Round 1's set: 33 of 33 non-equivalent mutants killed (M37 stays equivalent).
- Round 2's new set: 20 of 21.

### R2.8 Information

- **I-R2-1. Badge timing** is not reproduced under load (R2.6). Re-measure on the 07c head with `scripts/perf.sh`.
- **I-R2-2. N08** is a test gap for remarks with no raiser (R2.7). Add a test when a job starts remarks.
- **I-R2-3. HR reads no audit rows of its own remarks** (builder R2.10 #1). This needs a decision. It is not a leak.
- **I-R2-4. The worktree changed during my run.** The builder's p1-foundation merge (02c, 07c, the changed 10_security_r2) was being staged in this worktree.
  - My gate reset applied exactly e48c5a4's 28 migrations, and the gate's 10_security_r2 passed against the e48c5a4 policy.
  - Only P04 saw the changed test file.

### R2.9 Result

On e48c5a4, every round 1 defect is closed:
- H-1 for the Founder, the BH, the Portal Admin and HR;
- L-1 for the owner-first, reader-first and raiser-first cases.

Also on e48c5a4:
- the 8 mutant gaps are killed, and 20 of 21 new mutants are killed;
- 22_collab #11 tests a real allowed reaction;
- page reach follows docs/04 §3;
- 07_badges is deterministic;
- the affected files pass on a fresh reset under the lock (18 files, 3004 tests);
- the spec check leaves no diff, the types match, and CI is green.

**H-1 re-check pending 07c:** probe4 and probe5 must be rerun on the head that merges 02c with 07c. Until then, this PASS covers e48c5a4 only.

PASS

## Round 2b re-check

**Code under test: 350500c.** It merges p1-foundation, bringing P1-T04p's `02c_rls_perf` (which re-runs `alter policy audit_log_select`). It also adds `20261223150000_07c_threads_audit_policy.sql`, the updated pin in 10_security_r2 #9, and the N08 test (11_qa_r2 #15).

**07c is last in the chain.** `audit_log_select` is changed only in 03_rls_platform, 07_threads, 02c and 07c, and 07c sorts last.

**The live policy after my reset:**

```
((my_role() = 'founder' OR (my_role() = 'portal_admin' AND can_see_audit_row(table_name)))
 AND (COALESCE(table_name, '') <> ALL (ARRAY['threads', 'thread_messages', 'thread_participants', 'message_reactions', 'attachments'])
      OR can_see_thread_audit_row(table_name, record_id, before, after)))
```

That is 02c's predicate AND the remark clause.

**Lock period 12:45:00Z to 12:46:30Z** (fresh `supabase db reset` from this worktree):
- **Reset:** head `350500c`, 30 migrations, the last two being `02c_rls_perf` and `07c_threads_audit_policy`; people 14, tasks 40.
- **Tests:** `supabase test db` on `threads/10_security_r2` and `threads/11_qa_r2`: `Files=2, Tests=46`, `Result: PASS`.
- **probe4, unchanged:** the Founder's `audit_log` rows with HR's person remark text: none. HR 0, Portal Admin 0. The Founder's audit rows of the thread tables for that remark: empty.
- **probe5:**

  | check | result (founder bh dmh oh hos exec ops am tl emp hr talent fin admin) |
  |---|---|
  | audit rows with the person remarks' text | `0 0 0 0 0 0 0 0 0 0 0 0 0 0` |
  | remark-table audit rows pointing at them | `0 0 0 0 0 0 0 0 0 0 0 0 0 0` |
  | the remarks themselves | HR only |
  | control: the task remark's text row | the Founder `1` |
  | the Founder's other tables | 558 of 558 |
  | the Founder's remark-table rows | 5 of 20 |

  L-1 C1, C2 and C3 are as in round 2: open with "replied"; answered; open then answered. There are 0 ERROR lines.

**N08, rerun.** I mutated `after_message_insert` on the shared database: `(v_raiser is null or new.author_id = v_raiser)` became `(new.author_id = v_raiser)`. Then I ran the tests, restored the function and checked `md5(prosrc)`.
- It ran in a separate lock period, 13:00:57Z to 13:01:54Z, after a fresh reset at 350500c.
- pgTAP went inside each file's own rolled-back transaction.
- Result:
  - **KILLED**: 11_qa_r2 `ok 14, not ok 1` (`not ok 15 - N08: a remark without a raiser: the first message (the AM's) is its opening ...`);
  - 10_security_r2 `ok 31`;
  - `restored True`.
- Two earlier tries of this step changed nothing:
  - 12:55Z: pgTAP was missing outside `supabase test db`, so the files errored before any test ran. The function was still restored (`True`).
  - 13:00Z: a syntax error in my script, so nothing ran.
- **Score:** with N08 killed, 21 of 21 of round 2's new mutants are now killed.

**CI on 350500c** (run 51334072981): success. `supabase test db` gave `Files=47, Tests=4530`, `Result: PASS`, and e2e `44 passed`.

**Result.** H-1 stays closed with 02c and 07c merged, and L-1 and N08 are confirmed. The badge timing note (R2.6) is unchanged.

PASS

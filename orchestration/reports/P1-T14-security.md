# P1-T14 security review, round 1

Reviewer: security-reviewer. Worktree `admin_panel-p1-t14`, branch p1-t14, head 79f98a6. Read only: no code
changed and nothing committed. I wrote only this report, plus probe scripts in my scratchpad.

Scope: `supabase/migrations/20261223170000_06_triggers_work.sql` (`work_tasks_flow`, `work_tasks_log`,
`task_move`, `tasks.create_recurring`, `next_task_key`, `worked_on_task`, three policies changed in place),
`web/src/app/(app)/tasks/**`, `web/src/app/(app)/projects/**`, and how it all meets 03c `guard_tasks` (this
head) and P1-T04b's `05c_column_guards.sql` (worktree `admin_panel-p1-t04b`, not merged).

## How it was tested

- **kdb** (my own database, `kdb.sh up p1t14sec` from this worktree: 35 migrations, the seed). The probes ran
  as the 14 seed people (`a0000000-...-0001` to `-0014`): `set local role authenticated`, with
  `request.jwt.claims.sub` set to each person. Each probe ran in its own transaction and was rolled back.
- **Composition with P1-T04b**: in one transaction I applied 04b's `20261223120000_05c_column_guards.sql` on
  top of this head, re-ran the probes that depend on it, and rolled back.
- **Code review**: the pages, the Server Actions, the data loaders and the error mapping.
- **Secrets**: `grep -rnE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|secret"` over the new files. No
  matches.
- The kdb container was removed at the end (`kdb.sh down p1t14sec`). I ran no pgTAP files, since QA runs
  them. Every result below is real kdb output.

## Findings

| # | Grade | Finding |
|---|---|---|
| H-1 | **High** (at this head) | F4 self-approval bypass: file your own task already submitted, hand it on, approve it |
| M-1 | Medium | Inserts skip the workflow: approved tasks with first_pass, client-set step times, no review or history |
| M-2 | Medium | Note events carry a caller-chosen `to_value` and `at`. This silences `task_blocked` and fakes history lines |
| M-3 | Medium | Client task keys are kept: a company-wide key DoS, key swaps that hijack links, a uniqueness oracle |
| L-1 | Low | `create_recurring` has no size limits: O(n²) key scans under one lock, one transaction for all templates |
| L-2 | Low | F4 cannot see work done on tasks without history (seed, imports, inserted past assigned) |
| L-3 | Low | Approval or change request straight from assigned, acknowledged or in_progress (no submission) |
| L-4 | Low | `deliverable_url` accepts any scheme (`javascript:`, `data:`) |
| I-1..I-6 | Info | See the end |

### H-1 (High at this head; closed once P1-T04b 05c is merged first). F4 self-approval bypass

`worked_on_task` reads only `task_events`, and `work_tasks_log` writes events only on UPDATE. 03c
`guard_tasks` (on this head) lets a person file a task for themselves in any status except
approved, closed or cancelled. It also lets an approver who is the assignee reassign the task. As Team Lead Isha
(person 09), through the Data API:

```
TL insert self submitted | rows=1          -- assignee = Isha, status submitted, no events
TL reassign to Jai       | rows=1          -- one assignee event, Isha -> Jai
TL approves              | rows=1          -- task_move(..., 'approved', 'ok', null, 5)
stored | approved | first_pass=t | assignee:...0010,status:approved
```

So Isha approves her own work with first_pass true and a round-1 review of score 5 in her own name. That
feeds TL-02, TL-03 and the "reviewed" totals. Any approver role can do it: BH, DMH, OH, TL, or the AM on a
brand. The positive control holds: when the work steps went through `task_move`, F4 refuses
(`Isha approve | 42501 ... does not decide its review`).

With 04b 05c applied, both steps are refused: `P6 TL insert self submitted | 42501 ... starts as draft or
assigned` (N-1) and `P6 TL reassign own | 42501 ... does not reassign` (N-3). F4's promise therefore depends
on merge order.

**Fix (one line):** in `work_tasks_flow`'s INSERT branch, refuse a signed-in caller who files for their own
assignee side with a status other than draft or assigned (port 04b N-1). Better still, have
`work_tasks_log` also write the status and assignee events on INSERT.

### M-1 (Medium). Inserts skip the workflow and its KPI inputs

F2 and F3 act only on UPDATE, and L1 and L2 write nothing on INSERT. `can_write_task` lets any non-assignee
writer file a task in any status.

- This head: `P3 TL insert approved | rows=1`, stored with `approved_at` 30 days back, `first_pass=t`,
  `submitted_at` 31 days back, 0 reviews and 0 events. That is a made-up, on-time, first-pass closure for
  Jai (EMP-01, EMP-03) and for the department (TL-02). It also breaks docs/02 F8 "each decision writes
  reviews".
- With 04b: `approved_at` becomes now() and `first_pass` true, but `submitted_at` stays backdated, and there
  are still 0 reviews and 0 events.
- An employee can inflate their own EMP-02 (both heads): `Jai insert self with times | rows=1`, stored
  `status assigned, submitted_at set, acknowledged_at set`. F2 says these columns are "the database's", but
  that holds only on UPDATE.

**Fix (one line):** on INSERT by a signed-in caller, set `acknowledged_at`, `started_at` and `submitted_at`
to null, and allow only draft or assigned (the decision moves are updates and write their review there).

### M-2 (Medium). Note events: caller-chosen `to_value` and `at`

The new `task_events_insert` policy limits only `kind`. `to_value`, `from_value` and `at` stay free, and
`kind` is compared case-sensitively. P1-T13's `alerts.rule_task_blocked` (and `rule_capacity_overload` for
cancelled) reads `max(e.at) where e.to_value = 'blocked'` and ignores `kind`. As the assignee Jai, on
blocked KG-1008:

```
blocked alert hits for KG-1008 at now+10d, before | 1
Jai inserts note event to_value=blocked at=2099   | rows=1
after                                             | 0
Jai kind "Status"                                 | rows=1   (from blocked to approved)
```

So the assignee silences the high-severity "Task blocked too long" alert and its escalation to the Business
Head. The `Status` row also shows on `/tasks/[key]` as "Status blocked to approved by Jai Test".
`KIND_LABEL` falls back to the raw kind, so the line looks like a real status change. `status`, `assignee`,
writing as someone else, editing events and HR writes are all refused, as intended.

**Fix (one line):** `with check (actor_id = me and kind in ('note','comment_link') and from_value is null and
to_value is null and at between now() - interval '1 minute' and now() and can_edit_task(task_id))`, and in
the two alert rules filter `e.kind = 'status'`.

### M-3 (Medium). Client task keys (the spec marks `tasks.key` as @sys)

1. **Company-wide DoS by any employee**:
   ```
   jai big key (KG-999999999999999)  | rows=1
   jai next (null key)               | rows=1   -> KG-1000000000000000 (16 digits, outside the regex)
   TL next (null key)                | 23505 duplicate key value violates unique constraint "tasks_key_key"
   BH next (null key)                | 23505 ...
   ```
   Every later task with no key fails: `/tasks/new` for everyone, and the recurring job. It lasts until
   someone repairs the data by hand.
2. **Link hijack**: `TL rename KG-1002 -> KG-1002x | rows=1`, `TL KG-1007 -> KG-1002 | rows=1`. KG-1002 now
   opens a different task. Alert links (`'/tasks/' || t.key`), emails and threads that point to the old key
   now open the other task. On this head the assignee can rename their own task too (`rows=1`). 04b's column
   list stops that (`tasks.key: ... changes only the status and progress fields`), but the TL rename still
   works with 04b.
3. A small oracle: filing key `KG-1014` (a task Jai cannot see) gives 23505, so Jai learns it exists. The keys
   are sequential, so this is minor.

**Fix (one line):** for signed-in callers, always set `new.key := private.next_task_key()` on INSERT (ignore
what is sent) and refuse any change to `key` on UPDATE. Use a sequence (or an unbounded numeric max) instead of
`max(...)` with a 15-digit regex.

### L-1 (Low). `tasks.create_recurring` has no size limits

A Team Lead may write a template for their own department with any number of items (`TL template own dept
2000 items | rows=1`). 300 daily items filed 2100 tasks in 31.2 s. 2000 items were still running after 7.5
minutes, and I stopped the backend. Each insert holds `pg_advisory_xact_lock('public.tasks.key')` and
re-runs `max(...)` over all tasks. For the length of the job, every task insert in the company waits on that
lock. The job also runs as one transaction, so one failing template (for example the M-3 collision) undoes
the run for every template. Templates for another department are refused (42501), and signed-in people
cannot run the job (`permission denied for schema tasks`; EXECUTE only for postgres).

**Fix (one line):** cap the items (for example 50 per template) and wrap each template in its own
`begin ... exception` block, with keys from a sequence (see M-3).

### L-2 (Low). F4 has no history for tasks that predate the events

On tasks filed or imported past assigned (the seed, P1-T18 imports, and with 04b too), there are no status
events. With 04b applied: `DMH reassigns seed KG-1009 (Isha, in_progress) to Jai | rows=1`, then `Isha
approves KG-1009 | rows=1`.

**Fix (one line):** in `worked_on_task`, when a task has no work-step status events, count any earlier
assignee (the `from_value` of an assignee event, or `assigned_by = assignee` at insert) as having worked
on it.

### L-3 (Low). Decisions without a submission

`task_move(KG-1007 'assigned', 'approved', score 5)` as the Team Lead gives `rows=1`, `first_pass=t`,
`submitted_at` empty and review `1:approved:5`. docs/02 F8 puts approval after submitted or under_review. The
approver can approve anyway, but this way a closure counts for TL-02 and TL-03 without any work being handed
in. 04b allows it too.

**Fix (one line):** in `work_tasks_flow`, refuse a move to approved or changes_requested unless `old.status
in ('submitted','under_review')`, for signed-in callers.

### L-4 (Low). `deliverable_url` scheme

`Jai deliverable javascript: | rows=1` (direct PATCH). The Server Action's `z.url()` also accepts
`javascript:`. `/tasks/[key]` renders it as `<a href>`. React 19.3.1 replaces `javascript:` hrefs at render,
so this is not exploitable today. Other places that will show the field (emails, exports, notification
bodies) get no such protection.

**Fix (one line):** add `check (deliverable_url ~* '^https?://')` (a spec rule plus a migration), use
`z.url({ protocol: /^https?$/ })`, and render the link only for http(s).

### Info

- **I-1 G-05 and server code.** `actions.ts`, `_lib/data.ts`, `projects/_lib/data.ts` and `alert-badges.ts`
  use `createClient()` from `@/lib/supabase/server`: the publishable key and the person's cookies. There is
  no service key, and `requireMe()` runs in every action and loader. Errors go through `taskErrorMessage`,
  which turns only fixed database messages into text, so no database detail reaches the page.
- **I-2 `task_move` for all 14 people.** It is invoker (RLS, guard and triggers all apply). A hidden task, a
  missing id and a task you cannot move all give the same `42501 task_move: no task you can move to that
  status`. Only the BH could cancel or approve the probe tasks. The Founder (R) and everyone else were
  refused. Reasons hold on direct PATCHes too: changes_requested without a note gives 23514, blocked
  without a reason or with a blank one gives 23514, and a blank cancel note gives 23514. An assignee
  approving gives 42501. Hand-setting `submitted_at` gives 42501 for the assignee and for the TL. A score
  outside 1 to 5 gives 22023. anon gets `permission denied for function task_move`.
- **I-3 The three policies changed in place.** Old text is in 03_rls_work lines 96 to 97 and 151 to 161. No
  later migration changed them before 06.
  - `task_events_insert` keeps `actor_id = me AND can_edit_task(task_id)` and adds the kind clause.
  - `reviews_insert` keeps `reviewer_id = me AND can_review AND can_see_record` and adds
    `record_type <> 'task'`.
  - `reviews_update` keeps USING `reviewer_id = me` and the full WITH CHECK, adding `record_type <>
    'task'` to both.

  Every earlier predicate is carried forward. Probes: a hand-written task review gives 42501, `Task` in
  another case gives 42501 (can_review is false), editing a task review gives 0 rows for the TL and the BH,
  and moving a non-task review onto a task gives 0 rows. HR and Sales exec see 0 task reviews.
  `task_events_update` stays `false`. 04b's 05c does not touch these three policies, so there is no
  conflict.
- **I-4 Composition with 04b.** Hand edits of `approved_at` and `first_pass` after approval are open at this
  head (`TL first_pass true on KG-1012 (closed) | rows=1`, `edit approved_at | rows=1`, from 03c) and closed
  by 04b (`42501 first_pass and approved_at are set by the database`). F2 composes with 04b's progress-field
  list as the build report says. Merge 04b before, or together with, P1-T14 (see H-1).
- **I-5 Pages.** Every text field (title, description, acceptance criteria, reasons, notes, event values,
  names, project fields) is rendered as JSX text. There is no `dangerouslySetInnerHTML`. Keys and codes in
  URLs go through `encodeURIComponent`. `/tasks/[key]` and `/projects/[code]` read under RLS with
  `maybeSingle()` and show the same "not found that you can see" text for a missing record and a hidden
  one. The error state appears only when the query itself fails, so a code in the URL is no oracle. Project
  tasks, members and milestones are read under their own RLS. Cross-team task counts per person: 40, 40,
  16, 1, 14, 4, 3, 18, 20, 15, 4, 2, 2 and 1 for people 01 to 14 (RLS from P1-T04, unchanged here). The seed
  has no projects, so I checked the project pages by code reading only.
- **I-6 Smaller points.**
  - `blocked_needed_from` accepts a person who cannot see the task (HR: `rows=1`). An id that is not a
    person gives a 23503 FK error, which reveals whether an id is a person (people are readable anyway).
  - `/projects` shows `projects.value` to every project reader, employees included. The spec does not
    restrict it, but docs/04 §6 restricts contract and proposal fees. The architect should confirm.
  - `work_tasks_flow` decides "signed in" from the `role` setting, while `guard_tasks` uses
    `current_user`. They differ inside definer RPCs called by signed-in people, and `work_tasks_flow` is
    the stricter of the two, so nothing is lost.

## Summary

One High (H-1, self-approval through insert-then-reassign; closed by P1-T04b's N-1 and N-3, but F4 should
not depend on merge order), three Medium (M-1 insert path, M-2 note events, M-3 keys), four Low and six Info
items. Secrets: none. G-05: met.

FAIL

## Round 2 re-check

Combined re-check (speed rules); the QA half is in `P1-T14-qa.md` "Round 2 re-check", which has the full probe
output.

- **Head.** The database verdict is on f49b059. The final head is f3ea844 (c983328: edge kinds test; f3ea844:
  Cancel button variant), which has no SQL, seed or policy change.
- **How.** Read only, except one QA assertion. Every result comes from my kdb (`kdb-t14rc`), with the probes run
  as the 14 seed people.
- **Secrets.** `git diff 01c32d6 f3ea844 -- supabase/migrations web/src supabase/tests/triggers` (this task's
  side of the merges), grepped for service_role, sk_live, EAAG, ya29., AIza and BEGIN, has only role names in
  grant and revoke lines and comments, and no key. G-05 holds: the loaders and
  actions use `createClient()` from `@/lib/supabase/server` and `requireMe()`.

### Round 1 findings

| # | Round 1 | State | Evidence |
|---|---|---|---|
| H-1 | High | **closed** | A signed-in insert other than draft or assigned gives 42501 (05c N-1). The assignee side cannot reassign (05c N-3; qa #35). Every step time on insert is nulled. F4 no longer depends on merge order: 05c is on the tree, and work_tasks_flow keeps the same rule for definer paths. |
| M-1 | Medium | **closed** | TL insert with every system time and first_pass gives `ok:1`, all stored null, status assigned. Inserts as submitted or in_progress give 42501. |
| M-2 | Medium | **closed** | The policy refuses kind `status`/`Status`/`note `, any from_value or to_value (including `''`), and `at` of -1 day, +1 year or null. The 06b rules filter `kind = 'status'` (M1 killed). The forged history line and the silenced alert are gone. |
| M-3 | Medium | **closed** | Sent keys are replaced from `private.task_key_seq` (no grants). A 15-digit key is harmless. An existing key is replaced, so the 23505 oracle is gone. Key renames give 42501 for the TL, the BH and the assignee. |
| L-1 | Low | **closed** | 50 items per occurrence, each template in its own exception block, no advisory lock. Worst case: 400 tasks per template per run. |
| L-2 | Low | closed as decided | worked_on_task counts earlier assignees on history-less tasks, and deliverable_url authors (audit_log). |
| L-3 | Low | **closed, residual N-2** | A decision from in_progress gives 42501 (TL, BH; task_move and direct). |
| L-4 | Low | **closed** | Check `tasks_deliverable_url_http`: `javascript:` in any case, `data:`, `//host`, a leading space, a split scheme and `https:host` give 23514. zod accepts only http(s). The page links only `^https?://`. |
| I-6 projects.value | Info | **closed** | Enforced in Postgres (below). |

### projects.value: every read path

- **Grants.** No table SELECT for authenticated, and every column but `value` granted (information_schema).
  anon has nothing.
- **Through projects_public.** Values only for the Founder, BH, DMH, OH, Team Lead (and the Head of Sales and
  Finance, who see no project rows today), and only on rows `projects_select` gives them. The AM and the
  Employee get null.
- **Refused for all 14 people (42501):**
  - `select value`, `select *`, a whole-row `select p`, and a correlated sub-select from tasks;
  - `where value > ...`, `order by value`, and `update ... where value > ...`;
  - `update ... returning value`, `insert ... returning *`, `on conflict do update ... where projects.value > ...`,
    and `set value = value + 1`.
- **Other paths, none of which reads the value:** search_records (no projects), threads.record_facts (name,
  brand, department, owner, link), alert rules and notification bodies (grep), the Realtime publication (projects
  is not in it), and other views (none on projects).
- **audit_log.** Project rows are visible to the Founder only (05d), who may read value. BH, TL and Portal Admin
  see 0 rows.
- **The accessor.** `private.projects_hidden` is executable by authenticated, but the Data API exposes only
  `public` and `graphql_public`. Its `can_see_project` check had no test (mutant M2 survived). QA added one, and
  it now kills M2.

### New findings

| # | Grade | Finding | Fix |
|---|---|---|---|
| N-1 | Low | **Recurring occurrence squatting.** A signed-in caller chooses `tasks.id`. The job's once-only id is the predictable `md5('tasks.create_recurring:'||template||':'||date||':'||n)`, and an employee reads its department's templates. Jai filed a self-task with the id of the occurrence on today+3, item 1, so the job filed 15 of 16. Availability only: no data is exposed, and the squatting task is visible as his. | `new.id := gen_random_uuid()` for signed-in inserts (work_tasks_flow INSERT branch). Or have the job require `source = 'recurring'` on the existing row and use another id otherwise. |
| N-2 | Low | **The approver submits, then approves.** `task_move(t,'submitted')` by the TL (`ok:1`), then `task_move(t,'approved',...,5)` (`ok:1`), gives first_pass true and a round-1 review in the TL's name. History shows "submitted by Isha T.", so it is auditable. It can still lift TL-02, TL-03 and first-pass counts without the assignee handing anything in. | worked_on_task also counts the actor of a work-step status event. Or only the assignee side moves to submitted. |
| N-3 | Low | **docs/04 §3 "—" for HR, Talent, Finance (and the Portal Admin) is UI-only.** In Postgres they read the tasks they are on, update them, can be assigned new ones, and find them in search. The exposure is limited to records they are on, so this is a consistency issue (G-04) rather than a leak. | Coordinator decision; QA D9 gives both options. |
| N-4 | Low | **projects.value written by non-readers.** The AM updates `value` on its brand's project without being able to read it (`ok:1`). The spec says `value` is filled by `@tl/sales_head`. projects_update has no column guard (P1-T04's policy). | A column guard on `projects.value`: only the value roles write it. |
| N-5 | Info | `tasks.template_id` (spec @sys) can be set on a signed-in insert (`ok:1`). 05c guards source and source_ref but not template_id. Nothing trusts it now. | Add it to 05c's insert check, or null it in work_tasks_flow for signed-in callers. |
| N-6 | Info | `select *` and `returning *` on projects now fail for authenticated (column grants). Later project forms, imports through the Data API, and PostgREST embeds must name their columns, as the current loaders do. | None now. Note it for P1-T15 and later. |

### Composition

- **05c and 05d (P1-T04b).** guard_tasks runs first. Every probe above ran through both triggers, and the error
  text shows which one decided. Nothing in 06 changes 05c's or 05d's objects. The three altered policies keep
  their earlier predicates (round 1 I-3), and task_events_insert is now stricter.
- **P1-T13.** 06b is the 09 text plus `e.kind = 'status'` in each rule, and nothing else: I diffed each function,
  one line apiece. No later migration redefines either rule. Execute stays owner-only (authenticated f,
  service_role f).
- **Mutants (4).** M1 (06b kind filter), M3 (F7 from in_progress) and M4 (note `at` window) were killed. M2
  (accessor row check) survived, then was killed by the new QA assertion.

### Open calls

The detail is in the QA section. Security view:

- **AM and project values.** Allowing the brand's AM is no wider than §6 allows for contract fees. A role-wide
  AM grant would be wider: an AM who is a member of another brand's project would read it.
- **Head of Sales.** Safe to keep. It reads nothing today, since it sees no project rows.
- **Sales self-tasks.** Refusing them, as F6 does for HR, Talent and Finance, matches docs/04 §3. Allowing them
  carries no data risk: the task is in their own department and they read only their own tasks.

No High finding. N-1 to N-4 are Low, and none blocks.

PASS


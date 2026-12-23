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

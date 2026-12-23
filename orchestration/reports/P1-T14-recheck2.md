# P1-T14 re-check 2 (rounds 2 and 2b), QA and security

Combined re-check (speed rules). Head **53f6e5f** (PR #12): round 2b (55d28b6), the p1-foundation merge with the
alerts cron (52973db) and the regenerated import README (53f6e5f). Nothing is committed.

## Where the results came from

- **kdb** = my own database `kdb-t14r` (`kdb.sh up t14r` from this worktree: 42 migrations and the seed).
  - Probes ran as the 14 seed people (`set local role authenticated`, with the claims sub set), each probe file in
    one rolled-back transaction. Scratch files: `scratchpad/t14r_p1.sql` to `t14r_p5.sql`.
  - Mutants were committed one at a time, tested, then restored from `pg_get_functiondef` copies
    (`scratchpad/t14r_mut/`).
- **CI** = GitHub run 51436415258 on 53f6e5f, and the runs of p1-t15, p1-t16 and p1-t19 after they merged round 2b.
- No local e2e (speed rules).

## CI

| Run | Branch, head | Result |
|---|---|---|
| 51436415258 | p1-t14 53f6e5f | **success**: Web, Spec, Edge, Database and e2e (`Files=76, Tests=6108, Result: PASS`; e2e `78 passed, 1 skipped`) |
| 51436562656 | p1-t15 836cd38 | success (all four jobs) |
| 51436572506 | p1-t16 5ff1c44 | **failure**: Web typecheck (TS2367, below); pgTAP `Files=78, Tests=6172, Result: PASS`; e2e did not start (the web server failed to type-check) |
| 51436584441 | p1-t19 8f29964 | **failure**: the same TS2367; pgTAP `Files=80, Tests=6292, Result: PASS`; e2e did not start |

The D10 contrast fix (f3ea844) is green in CI: qa-p1t14-pages passes.

---

## QA

### Decided rules

**D9 (a): every role works its own tasks; only the docs/04 §3 writers file tasks.**

| Probe (kdb) | Result |
|---|---|
| Self-task insert, 14 roles in order founder, bh, dmh, oh, hos, exec, ops, am, tl, emp, hr, talent, fin, admin | `42501 1 1 1 42501 42501 42501 1 1 1 42501 42501 42501 42501` |
| HR files for Talent; the Head of Sales files for the Sales exec | 42501 "this role does not file tasks; ..." (both) |
| BH files a task for HR; HR acknowledges, starts, submits | 1, 1, 1 (HR's description edit and reassign are refused by guard_tasks, as for any assignee) |
| HR approves its own task; the BH approves it | 42501; 1 |
| HR on KG-1033 (HR filed and reviews it, Talent is the assignee): update, cancel | 42501 "this role changes only the tasks assigned to it" (both); Talent moves it: 1 |
| Portal Admin acknowledges its own KG-1040 | 1 |
| Finance approves its own KG-1036 | 42501 |
| Rows read (same order) | `47 47 19 2 15 4 3 22 23 16 5 2 2 1` |

UI (code read; unit tests green in CI): `tasksAccess` is `work` / `own` / `read`. `own` gets My tasks only, no New
task, no N, the detail page of any task it can see, and the assignee's moves only on its own tasks
(`[key]/page.tsx` 136-145); `/tasks/new` shows the no-access panel for every role but `work` (line 31). This
matches Postgres for the seven `own` roles.

**The Founder is read-only: does not hold in Postgres (D13 below).**

**N-1, N-2, N-4:** see the security section; all hold.

### QA pins changed in round 2b

| Pin | Change | Verdict |
|---|---|---|
| qa_p1t14_probes #37 | `111` to `1142501`: the TL who submitted on the assignee's behalf no longer approves | Justified (N-2). Not weakened: the first two moves are still pinned. |
| qa_p1t14_probes #76 | the caller is Finance instead of the TL | Justified. Not weakened: round 2b's accessor returns a row (value null) for every visible project, so both callers kill the earlier mutant M2 (no `can_see_project`). Finance is the stronger case, since that mutant would hand it a real value. |
| rls/15 #18 | Head of Sales, Sales exec and Sales Ops self-tasks: 1 to 42501 | Justified (D9 (a)); matches my matrix above. |
| rls/25 #3 | `42501` to `1` | Justified, but the new `1` was ambiguous: `run_as` counts rows, and an upsert that reached T1 and cancelled it also gives 1. **Tightened** (my edit, below). |

**My edit:** `supabase/tests/rls/25_workflow_integrity.test.sql` #3 now wraps the upsert in a CTE and counts only a
returned row whose id is not T1's and whose status is not cancelled. A new self-task still gives `1`; an upsert
that cancelled T1 would give `0`, and a refusal gives `42501`. Plan unchanged (159). `kdb.sh test ... rls/25`:
`ok plan=159 ok=159`.

### Defects

**D13. Medium (G-04; blocks). The Founder writes tasks in Postgres; the decided rule says read-only.**

- **Probes (kdb).**
  - KG-1039 (seed, assigned to the Founder): `task_move(acknowledged)` gives 1, a title update gives 1, a note
    gives 1.
  - KG-1038 (seed, the Founder is assigned_by): a title update gives 1.
  - The BH files a new task for the Founder (1). The Founder then acknowledges it (1), starts it (1) and edits
    it (1).
  - Tasks the Founder is not on (KG-1031): task_move 42501 and update 0 rows. This is what the round 2 re-check
    tried, so it missed this.
- **Cause.** `tasks_update` is `can_edit_task(id)`, which lets the assignee and the assigner update. F8 lists the
  seven `own` roles but not the Founder. The build report says "RLS gives it no update". That is true only for
  tasks the Founder is not on.
- **Effect.** The UI gives the Founder `read` (no moves). Postgres lets it move and edit any task it assigned or
  is assigned. The rule "the Founder is read-only" holds only in the UI, which is the same class as D9.
- **Fix (one line in F8).** Refuse every signed-in update by the Founder: add `founder` to F8 with no assignee
  exemption, using the same message or a "reads only" one. Also decide whether anyone may assign a task to the
  Founder. If not, refuse `assignee_id` = a Founder on insert and on reassign. The seed tasks KG-1038 and KG-1039
  would then be read-only, which is fine. Alternatively the coordinator decides the Founder is `own` on tasks
  assigned to it, and the UI follows. Add a work_tasks assertion for KG-1039 either way.

**D14. Low. Wrong empty-state hint for the Founder.** `tasks/page.tsx` line 81: `hint = access === "work" ?
current.hint : "Tasks assigned to you show here..."`. The Founder (`read`) sees every view, so an empty Team
tasks or Review queue says "Tasks assigned to you show here". Fix: use the generic hint only for `own`, and for
`read` use the view's hint without the "Use New task" sentence.

**D15. Low. Notes on tasks the role may not change.** F8 covers updates on tasks, not `task_events`.
`task_events_insert` still uses `can_edit_task`, so HR adds a note to KG-1033 (1), and the Founder adds one to
KG-1039 (1). These are history lines, not changes to the task. Either accept this (notes are comments), or add
the F8/Founder rule to the policy's check.

### Composition (P1-T15, T16, T19)

- **Breaks P1-T16 and P1-T19: TS2367.** Round 2b removed `"none"` from `TasksAccess`. Four P1-T16 pages still
  test `tasksAccess(me.role) === "none"`:
  - `blockers/new/page.tsx:25`
  - `blockers/page.tsx:64`
  - `handoffs/new/page.tsx:15`
  - `handoffs/page.tsx:64`

  CI's typecheck fails on p1-t16 and p1-t19, and so does the e2e web server. The fix belongs in P1-T16, and it is
  a decision, not a rename. The old `none` set was the Portal Admin, HR, Talent and Finance. `own` adds the Head
  of Sales, the Sales exec and Sales Ops. So `=== "own"` is not the same as the old check. As the code stands,
  the comparison is always false, so all eight roles would reach the blockers and handoffs pages.
- **Database fixtures.** pgTAP passes on p1-t15, p1-t16 and p1-t19 with round 2b merged (above). No fixture there
  files a task as a non-filing role, or relies on a sent task id.
- **P1-T16 `promote_thread`.** It inserts a task as the caller with `returning id into v_id`, so N-1's new id is
  what it links. It is unaffected. A remark promoted to a task by a non-filing role (for example a Sales exec) is
  now refused by F6 (42501). That is correct under D9 (a), and P1-T16's UI should offer "make task" only to
  `work` roles.

### Earlier items, still open (unchanged)

O5 (evidence link written before the move, Low), O10 (items deduped by position, Info).

---

## Security

### N-1: a sent id or template_id is ignored on signed-in inserts

- TL insert with `id = deadbeef-...01`, key `KG-77` and a real template_id: `ok:1`. No row has the sent id, the key
  is KG-1051, and template_id is null.
- **Upsert.** The Employee runs `insert ... (id = KG-1033's id) on conflict (id) do update set title = 'HIJACK'`:
  `ok:1`. The upsert filed a new self-task; HIJACK rows: 0, and KG-1033's title is unchanged.
- **Client code that relied on an upsert: none.**
  - In `web/src` and `supabase/functions`, the only upsert is a storage upload (`upsert: false`).
  - The task form inserts with `key: ""` and reads `key` back (`tasks/actions.ts` 65-83). It never sends an id.
  - In SQL, the `on conflict` statements on tasks are in the recurring job, which runs as the owner and keeps its
    own id, and in 07_threads and 14_cron, which do not insert tasks as a person.
  - P1-T16's `promote_thread` reads the id back (above).
  - Imports run as the caller (`import_rows` is invoker), and only the Portal Admin may load the tasks sheet.
    RLS already refuses it a task, both before and after round 2b.
- Mutant: see M-table (the existing work_tasks #578 pins template_id).

### N-2: the submitter does not approve

| Path (kdb; TL = reviewer, Jai = assignee) | Result |
|---|---|
| a. Jai acknowledges and starts; the TL submits; the TL approves by task_move / by direct `update set status` | 42501 / 42501 |
| a. The TL requests changes instead | 1 (not covered by N-2, as decided) |
| a. Jai resubmits; the TL approves | 42501 (the TL's earlier submit event still counts); the BH approves: 1 |
| b. Jai submits; the TL requests changes, moves it to in_progress and submits round 2 himself; the TL approves by task_move / direct | 42501 / 42501 |
| c. The TL submits, moves it to under_review, approves | 42501; the BH: 1 |
| d. Control: Jai submits, the TL approves | 1 |
| Rewrite the trace: the TL updates a status event's actor / inserts a `status` event | 0 rows / 42501 |
| g. Jai delegates `approvals` to the BH (the base delegations, 05c `delegated_to_me`); the BH acknowledges, starts and submits for Jai, then approves | 1 1 1, then **42501** (guard_tasks counts the assignee's delegate as the assignee side, and N-2 holds the BH's submit event); the TL approves: 1 |

- The status events record the caller as actor. task_move is security invoker, and `work_tasks_log` stamps
  `current_person_id()`. Sequence on (a): `acknowledged=10, in_progress=10, submitted=09, changes_requested=09,
  in_progress=10, submitted=10, approved=02`.
- **Delegates (P1-T17 not merged).** The base rule compares only the caller's own person id. If P1-T17 lets a
  delegate act for a reviewer, then "the submitter's delegate approves" and "a delegate who submitted, approving
  as the principal" both pass this check. P1-T17 should extend N-2 to the person acted for (Info for P1-T17).
- **Info.** The rule is permanent per task. Someone who once submitted on the assignee's behalf never approves
  that task, even after the assignee resubmits. This is stricter than needed, and safe.

### N-4: projects.value

Fixtures: R2C-INT (internal), R2C-AM (brand demo-foods, AM 08), and R2C-OTH (a brand whose AM is a second AM I
created; AM 08 is a member). All three are Social media projects.

| Role | Rows via projects_public : values |
|---|---|
| Founder, BH | 3: 111 / 222 / 334 (every value) |
| DMH, TL | 3: all null |
| OH, Head of Sales, Sales exec, Sales Ops, HR, Talent, Finance, Portal Admin | 0 rows |
| AM 08 | 2: R2C-AM = 222, R2C-OTH = null |
| Employee | 1: R2C-AM = null |

Other read paths:

- **The table.** `select count(value) from projects` gives 42501 for all 14 people. Column privilege: SELECT on
  value is false for authenticated, and anon cannot read projects_public.
- **The accessors.** `private.can_hold_project_value` cannot be executed by authenticated. `projects_hidden` can,
  but only `public` and `graphql_public` are exposed, and only the security_invoker view calls it.
- **audit_log.** Project rows that carry value are read by the Founder only: `4 0 0 0 0 0 0 0 0 0 0 0 0 0` (05d).
- **The Realtime publication.** Only `message_reactions, notifications, thread_messages, threads`. No projects and
  no tasks.
- **Views.** `information_schema.view_column_usage` shows no view that reads `projects.value`.
- **Functions.** A `pg_proc` source scan (projects plus `p./pr./x./prj.value`) finds `private.projects_hidden`
  only.
- **The alert rules, threads.record_facts and notification bodies** (09_alert_rules_work line 272, 07_threads
  line 538) read the project's name, brand, department, owner and link, never its value.
- **Search, exports and P1-T19.** search_records has no projects. No export route exists. P1-T19's home pages
  read no project value (diff grep).

Writes, through the `work_projects_value` trigger:

| Write | Result |
|---|---|
| TL / DMH set value on the internal project | 42501 / 42501 |
| AM on its brand's project / on R2C-OTH | 1 / 0 rows (projects_update) |
| AM inserts with value on its brand / on another brand | 1 / 42501 |
| BH | 1 |
| Finance, Head of Sales | 0 rows (no project reach) |
| Portal Admin insert, with or without value | 42501 (RLS) |
| Name oneself the brand's AM (14 roles) | 42501 for Founder, BH, HoS and Finance (guard: only an AM); 0 rows for all others |

- **Info.** A TL (the project owner) can move R2C-OTH into demo-foods without touching value (1). The new brand's
  AM then reads 334. This follows the rule, since the value goes to the brand's AM. The migration comment "so a
  brand move cannot carry a value past its readers" holds only when value changes in the same update.
- **Info.** Finance and the Head of Sales are value holders but see no project rows, so in practice they read and
  write no value (as noted in round 2). The import README lists the Team Lead for projects.csv and the Founder
  for tasks.csv, but only the Portal Admin may load either sheet (P1-T18 `import_may_load`), and RLS refuses it
  both. This is cosmetic, for P1-T18.

### Secrets and G-05

Round 2b's diff (`git diff 55d28b6~1 53f6e5f -- supabase web/src spec`) has no key material: it contains only role
names in grant and revoke lines. The web code uses `createClient()` from `@/lib/supabase/server` only.

### Mutants (4, kdb; each committed, tested, restored)

Files run per mutant: triggers/work_tasks, triggers/qa_p1t14_probes, rls/15_work, rls/25_workflow_integrity.

| # | Mutation | Result |
|---|---|---|
| M1 | F8 off (`... is distinct from v_me and false`) | killed: work_tasks #121, #122 |
| M2 | N-2 only when `old.status = 'submitted'` (the under_review path skips it) | **survived** all four files. I added qa_p1t14_probes #77: the TL submits, opens the review and approves (42501); the BH approves (1). It is now **killed** (`have: 1111 1 42501`, `want: 1111 42501 1`). The real rule was right (probe c above); this was a test gap only. |
| M3 | `work_projects_value` update checks only the new brand | survived. **Equivalent under today's RLS.** The update has to come from someone who holds the new brand's value but not the old one's. The AM can read another brand's project as its owner or a member, but projects_update gives it 0 rows (probe: rename 0, move with value 0, move only 0). The BH and the Founder hold every value, and a TL holds none. The old-brand check is defence in depth. No test added. |
| M4 | F6 without `portal_admin` | survived. **Equivalent.** With the mutant live (checked in pg_get_functiondef), the Portal Admin's self-task, a task for the TL, and a Tech task are each refused by RLS (`new row violates row-level security policy for table "tasks"`). F6 for the Portal Admin is defence in depth. |

Every mutant was restored. pg_get_functiondef shows the old-brand check, the F8 condition, and no `old.status =
'submitted'` filter.

### Full suite (kdb)

```
$ kdb.sh up t14r <wt>          (head 53f6e5f; my rls/25 #3 edit already in the tree)
kdb kdb-t14r ready: 42 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t14
$ kdb.sh all t14r <wt>         (timeout 2700)
75 files ok, including rls/01_grants 31/31, rls/03_policy_shape_t04 42/42, rls/15_work 78/78,
rls/25_workflow_integrity 159/159, triggers/qa_p1t14_probes 76/76, triggers/work_tasks 134/134
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it      <- the known kdb stand-in gap
kdb summary: files=76 tests=6108 failed_files=1
```

The total, 6108, equals CI's `Tests=6108` on 53f6e5f. My qa assertion #77 came after `all`. I re-ran that file
on the restored database: `ok triggers/qa_p1t14_probes.test.sql plan=77 ok=77`, and `ok
triggers/work_tasks.test.sql plan=134 ok=134`.

### Files I changed (not committed)

- `supabase/tests/rls/25_workflow_integrity.test.sql`: #3 checks the row the upsert wrote (plan unchanged).
- `supabase/tests/triggers/qa_p1t14_probes.test.sql`: plan 76 to 77, #77 (N-2 through under_review; kills M2).
- This report.
- Scratch, outside the repo: `scratchpad/t14r_p1.sql` to `t14r_p8.sql`, `t14r_mut/`. kdb-t14r was taken down at
  the end.

### Security verdict

No High or Medium security finding. N-1, N-2 and N-4 are closed. D13 is an access-rule mismatch rather than
a leak: the Founder is the widest reader, and the writes are on tasks it is on. Security on its own would pass.

## Verdict

QA fails on D13 (the Founder writes tasks in Postgres, against the decided read-only rule). D14 and D15 are Low.
Composition: P1-T16 must replace its four `tasksAccess(...) === "none"` checks before p1-t16 and p1-t19 can go
green.

FAIL

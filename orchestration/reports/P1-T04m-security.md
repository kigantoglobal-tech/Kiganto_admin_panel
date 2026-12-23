# P1-T04m security review

Reviewer: security-reviewer (read-only).

Change reviewed:
- Branch `p1-t04m` at `a0b301d`, in worktree `admin_panel-p1-t04m`. The tree was clean: `HEAD a0b301d p1-t04m dirty=0`.
- It is built on `p1-t04` at `6ba1189`.
- The only schema change is `supabase/migrations/20261222225748_03c_workflow_integrity.sql`. The diff is
  `git diff 6ba1189 a0b301d`.

I worked as an attacker on the brief's list:
- the four round 2 findings (R2-M1, R2-M2, R2-L1, R2-L2);
- the new definer helpers;
- a regression of round 2's "Checks that held";
- the legitimate flows.

## Method

1. **Static review.** I read 03c in full. I read it against:
   - the helpers it replaces, in `02b_rls_helpers_more` and `02_rls_helpers` (`department_ids`, `unit_ids`,
     `delegated_to_me`);
   - the delegations policies in `03_rls_org`, and `person_has_access` in `13_auth_hook`;
   - docs/04 §3 and §6, and docs/02 F8, F9 and F19;
   - the builder's report `P1-T04m-build.md`, with its narrower rules and residuals;
   - LOG.md line 120 (P1-T04m BUILT);
   - the builder's test file `25_workflow_integrity.test.sql`.
2. **Live probes.** These ran in two lock periods, always through the lock helper:
   - `dblock.sh take "security-reviewer P1-T04m"`, then every database or API command as `dblock.sh run <token> ...`,
     then `dblock.sh release <token>`.
   - SQL ran through `docker exec supabase_db_kiganto-os psql -U postgres`.
   - I never stopped or started the stack. Every lock period began with `supabase db reset` from this worktree,
     followed by a check that 03c was applied.
   - **Period 1, 23:51:12Z to 23:53:58Z (SQL pass).**
     - Reset: exit 0. The reset log has one 03c line, and the check gave `03c applied: 1`.
     - I ran the catalogue checks as postgres, read-only:
       - round 2's `catalog_r2.sql` (K1 to K15), re-run;
       - round 1's `grants_t04.sql` and P1-T03's `grants.sql`, re-run.
     - Round 1's psql probes and round 2's psql probes (219 statements) were re-run unchanged. So was the new
       `probes_m.sql`. That file has 215 labelled lines, many of them matrices run as all 15 users:
       - M1: 46 lines, on R2-M1;
       - L1: 20 lines, on R2-L1;
       - P: 64 lines, on R2-M2;
       - Q: 53 lines, on R2-L2;
       - K: 22 lines, on the helpers;
       - R: 10 lines, on the legitimate flows.
     - Each probe set ran in one transaction that was rolled back. Afterwards:
       `linked=0 people=14 tasks=40 handoffs=0 perf_reviews=0 delegations=0`.
   - **Period 2, 00:03:36Z to 00:08:53Z (REST pass).** Four resets (a to d). Each exited 0 and was followed by
     `03c applied: 1`.
     - **Reset a.** I ran the new catalogue checks (`catalog_m.sql`) and committed the fixtures. Then I re-ran round
       1's `rest_t04.sh` (80 calls) and round 2's `rest_r2.sh` (148 calls), and dumped the state.
     - **Reset b.** Fixtures, then round 2's `rest_r2b.sh` (28 calls), and a state dump.
     - **Reset c.** Fixtures, then:
       - `race.sh`: four races between two psql sessions. Session A writes and holds the row lock for 4 s with
         `pg_sleep`. Session B starts 1 s later.
       - `rest_m.sh`: 145 new calls, on R2-M1, the delegate route, R2-L1, R2-M2 as every role, R2-L2, and the helpers
         over REST. The call that moves due_at runs last.
       - A state dump (`rest_post_m.out`).
     - **Reset d.** Final state:
       `final: linked=0 people=14 tasks=40 handoffs=0 perf_reviews=0 delegations=0 audit=544`.
   - **Probe identity.**
     - The harness raises `PROBE NOT AS AUTHENTICATED` if `current_user` is not `authenticated` after
       `set local role`. No probe raised it.
     - S0 shows `authenticated/<person id>/<role>` for all 15 users. Outside the probes it shows
       `current_user=postgres`.
     - The race sessions print `A as authenticated 09`, `B as authenticated 10`, and so on.
     - I never used `set session authorization`.
   - **Data and secrets.**
     - All fixtures are fictional.
     - The JWT secret and the anon key stayed in shell variables, and only their lengths were printed:
       `secret loaded: length 55; anon key length 153`.
     - No `.env*` file was read. Nothing remote was called.
3. **Scripts and outputs** are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\sec-p1t04m\`.
   - Scripts: `probes_m.sql`, `catalog_m.sql`, `rest_m.sh`, `race.sh`, `rest_post_m.sql`, `run_p1.sh` and
     `run_p2.sh`, plus copies of the round 1 and round 2 inputs.
   - Outputs: `run_p1.log`, `run_p2.log`, `catalog_r2.out`, `catalog_m.out`, `grants_t04.out`, `grants_p1t03.out`,
     `probes_r1rerun.out`, `probes_r2rerun.out`, `probes_m.out`, `rest_r1rerun.out`, `rest_r2rerun.out`,
     `rest_r2brerun.out`, `race.out`, `rest_m.out` and `rest_post_m.out`.

The users and fixtures are round 2's. The users include `tl2`, the fixture performance_ads Team Lead (`…0015`). The
fixtures include:
- SEC-1, the TL's own task, with reviewer DMH;
- SEC-3, the employee's task, overdue and in progress, with reviewer TL;
- SEC-4, the employee's task, submitted;
- draft review 10 of the employee, with reviewer TL, and submitted review 1a;
- handoff H1, from social_media to performance_ads, requested by the TL.

## Status of the round 2 findings

| Round 2 | Status | Evidence |
|---|---|---|
| R2-M1 Medium, the assignee cancels their own task | **Fixed for the assignee. Open through the assignee's delegate:** new finding M-1 | M1-01 to M1-17 and REST 1 to 8. Delegate route: M1-19 and REST 9 to 12. |
| R2-M2 Medium, review completed without subject or reviewer | **Fixed** | P-01 to P-44, REST 22 to 119, and the round 2 reruns H16 to H28 and b22 to b26 |
| R2-L1 Low, proxy reviewer chosen by the assignee | **Fixed** | L1-01 to L1-17, REST 14 to 21, and the reruns E17a to E17c and b16 to b18 |
| R2-L2 Low, handoff states that skip the receiving side | **Fixed as written.** Residuals: L-1 (the OH re-points, then accepts) and L-2 (accepted_at is free) | Q-01 to Q-17, REST 120 to 137, races 1 and 2, and the reruns G05, G11, G16a and b21 |

### R2-M1, tasks

**Overdue task SEC-3.** The employee can no longer cancel it by any route:
- M1-01, the cancel matrix: `bh 1 | dmh 1 | tl 1 | emp 42501`, and 0 for everyone else;
- cancel combined with a department, brand, unit or project change (M1-02 to M1-04);
- upsert with `do update` and with `excluded.status` (M1-05, M1-06);
- bulk cancel of every own task (M1-07), MERGE (M1-08) and a writable CTE (M1-09);
- reassignment to the TL or the executive (M1-10, M1-11), and clearing the reviewer (M1-12).

Every one of these gives `42501`. Over REST, calls 1 to 7 give `403` (single cancel, both bulk forms, upsert, cancel
with a department change, reassignment, and an own task filed as cancelled). REST 8 still reads
`[{"key":"SEC-3","status":"in_progress"}]`.

**Un-cancelling.**
- After the TL's legitimate cancel (M1-16a kept, overdue 0), the employee cannot bring the task back. M1-16c
  (`in_progress`), M1-16d (`submitted`) and M1-16e (upsert to `assigned`) all give `42501`.
- The DMH, a writer, can bring it back (M1-16g `dmh: 1`).
- See L-3 for a race that gets round this.

**Own drafts.**
- Filing an own task as cancelled is refused (M1-17a `42501`).
- The creator who is also the assignee cannot cancel their own draft (M1-17c `42501`).
- The department writers can cancel it (M1-17d: `bh 1 | dmh 1 | tl 1`).

**The TL's own task (SEC-1).**
- The direct cancel is refused (M1-18a `42501`), and so is reassign-and-cancel in one write (M1-18b `42501`).
- The three-write route still works:
  1. the TL reassigns SEC-1 to the employee (M1-18c kept);
  2. the TL cancels it (M1-18d kept);
  3. the TL reassigns it back to itself (M1-18e kept).
  SEC-1 ends cancelled with the TL as assignee. M1-18f's fresh overdue count is 0; its status text comes from the
  outer statement's earlier snapshot. This is round 2's E16 class (reassign then act), routed to P1-T04b. It needs
  a department writer who is also the assignee.
- **Through its own delegate the TL is not stopped at all.** See M-1.

### R2-M2, performance reviews

**Inserts.**
- Inserting an acknowledged review, a submitted review, or a draft with `completed_at` is refused for all 15 users
  (P-01 to P-03). Over REST, all 15 roles get `403` (calls 22 to 51).
- The legitimate HR draft gives `hr 1` and nobody else (P-04).
- Status null (P-05), upsert to acknowledged (P-06) and an upsert insert row that is acknowledged (P-07) are refused.

**Naming the reviewer.**
- For the employee only the DMH and the TL can be named (P-08). For the talent lead only HR (P-09). For the executive
  only the HoS (P-10).
- For the DMH nobody can be named (P-11, Q-43). A null reviewer is refused (P-12).
- HR cannot name itself for the employee: P-35 `42501`, REST 95 and 96 `403`, REST 99 `403`.
- HR names itself for its own report, the talent lead: REST 98 `201`.

**Status moves.**
- Draft to acknowledged: `tl 42501 | hr 42501`, 0 for everyone else (P-13, REST 52 to 66).
- Draft to submitted: `tl 1 | hr 42501` (P-14, REST 97 `403`).
- Submitted to acknowledged: `emp 1` only (P-17, REST 67 to 79).
- MERGE, a writable CTE and a bulk acknowledge are refused (P-27 to P-29).

**Frozen after submission.** kpi_snapshot, due_on, completed_at, cycle, the person and the reviewer give
`tl 42501 | emp 42501 | hr 42501`, and 0 for everyone else (P-20 to P-25, REST 80 to 94). The score is still the
reviewer's (P-19).

**An acknowledged review is final.**
- The score, a move back to submitted or draft, strengths and kpi_snapshot are all refused for the TL, the employee
  and HR (P-31b to P-31f, REST 101 to 116).
- A no-op update is allowed for the TL and HR (P-31g).

**Re-pointing.**
- HR re-points a draft to another valid reviewer (P-32: `dmh 1 | tl 1`). After that the old reviewer cannot submit
  (P-42b).
- After submission it is frozen (P-42d).

### R2-L1, task reviewers

**Insert.** The reviewer must be someone allowed for the assignee:
- the employee's own task: only `bh`, `dmh` and `tl` can be named (L1-01; REST 14 to 16 `403`, REST 17 `201`);
- the AM can be named on brand b1 (L1-02, REST 21 `201`). The executive cannot (REST 20 `403`).

**Update.** The check runs again whenever the reviewer, assignee, department or brand changes:
- a stale DMH after reassigning to the executive: L1-06 `42501`;
- reassigning to the task's own reviewer: L1-11 `42501`, REST 19 `403`;
- moving the department while the reviewer no longer qualifies: L1-09 `42501`;
- moving the brand away from its AM, or to null: L1-14b and L1-14c `42501`;
- the OH, who is not above the employee: L1-13 `42501`;
- the BH naming the finance lead: REST 18 `403`.

**The "only when changed" condition holds.**
- A title-only edit passes with the stored reviewer (L1-14d `am: 1`).
- A delegation does not make tl2 a reviewer (L1-15 `42501`, REST 15 `403`).
- A reviewer whose exit_on has passed is refused (L1-16 `42501`). The same person active passes (L1-17 `1`).

### R2-L2, handoffs

**Done straight from requested** is refused for every user (Q-01, REST 120, rerun b21 `403`).

**The requester** cannot:
- accept (REST 121);
- write `accepted_at` or `accepted_by` alone (Q-04, Q-05);
- upsert to accepted (Q-06).

**The requester's delegate** cannot accept or decline:
- with an approvals delegation: rerun G16a and REST 122;
- with a remarks-only delegation: Q-11b and Q-11c, REST 134;
- when the delegate is the BH: Q-11e.

**Re-point and accept in one write** is refused for the OH, the BH, the DMH and the TL (Q-12a to Q-12d, REST 124).
Racing the two writes is also refused (race 1, session B:
`ERROR: new row violates row-level security policy for table "handoffs"`).

**After acceptance.**
- The departments cannot be changed (Q-14b, Q-14c, REST 127, 128).
- Moves back to requested, or to declined, are refused (Q-14d, Q-14e).
- Clearing accepted_by is refused (Q-14i).

**After done**, nothing moves (Q-14l, Q-14m).

**The OH re-pointing a handoff to studio and then accepting it in a later write is allowed.** See L-1.

## Findings

No Critical or High finding. One Medium, three Low.

### M-1 Medium: the assignee's delegate cancels, approves, reviews and re-dates the assignee's own task (R2-M1 not closed for delegates)

- **Accounts:** the Team Lead (TL, `…0009`) and its peer Team Lead tl2 (`…0015`).
- **Steps:**
  1. The TL delegates approvals to tl2:
     `POST /rest/v1/delegations` with `{"from_person_id":"…0009","to_person_id":"…0015","starts_on":<yesterday>,
     "ends_on":<+5 days>,"covers":["approvals"]}`.
     docs/04 lets the delegator create and end its own delegation.
  2. tl2 then writes the TL's own overdue task SEC-1 (assignee TL, reviewer DMH):
     - `PATCH /rest/v1/tasks?id=eq.<SEC-1>` with `{"status":"cancelled","cancelled_reason":"covering"}`;
     - or `{"status":"approved","first_pass":true}`;
     - an approved `reviews` row on SEC-1;
     - a new `due_at`.
- **Result:**
  - Controls:
    - without the delegation tl2 changes nothing (M1-19a `tl2: 0`, REST 9 `200 []`);
    - a remarks-only delegation gives nothing (M1-19i `tl2: 0`);
    - an employee's delegation passes no reach (M1-19k `tl2: 0`);
    - the TL's own direct cancel is refused (M1-18a `42501`).
  - With the delegation running (M1-19b kept, REST 10 `201`):
    - M1-19c, cancel: `tl2: 1`;
    - M1-19d, approve with approved_at and first_pass: `tl2: 1`;
    - M1-19e, approved review: `tl2: 1`;
    - M1-19g, due date moved: `tl2: 1`.
  - REST 11 gives `200 [{"key":"SEC-1","status":"cancelled","assignee_id":"a0000000-…-000000000009"}]`.
  - REST 12 gives `200 [{"key":"SEC-1","status":"approved","first_pass":true}]`.
  - The TL can then end the delegation (REST 123 sets `ends_on` to yesterday).
- **Why:**
  - `can_write_task`'s first conjunct tests only `me.id` against `old.assignee_id` and `p_assignee_id`.
  - tl2 is neither. While an approvals delegation runs, `private.department_ids` gives tl2 the TL's social_media
    department, so tl2 passes the department writer branch.
  - 03c added the "never for someone who has a running delegation to me" rule to handoffs (R2-L2). Round 2 added it
    to access and leave approvals (M-1). It was not added to tasks or task reviews.
- **Impact:**
  - The TL picks who approves, cancels or re-dates its own work, and bypasses the stored reviewer (the DMH).
  - A cancel or approval clears `task_overdue`, and an approval counts towards EMP-01 and TL-02 on-time completion.
  - This is round 1's M-1 class (choosing your own approver through a peer delegation), which was rated Medium.
  - By reading the code, though I did not probe it, the same holds for the DMH and the OH. Their approvals
    delegations pass their units through `private.unit_ids`, so their delegates can end or approve the DMH's or OH's
    own tasks (for example SEC-2).
  - The audit log records tl2 as the writer, so the act is traceable, but the decision was the TL's.
  - The builder's tests have no delegate case for tasks.
- **Fix:**
  - In `can_write_task`'s first conjunct, treat a caller with a running delegation from the stored or the new
    assignee like the assignee. Use `public.delegated_to_me(old.assignee_id)` or
    `public.delegated_to_me(p_assignee_id)`, with any cover, as `can_write_handoff` does.
  - Apply the same rule where a `reviews` row is accepted for a task subject.
  - Add tests: with the TL-to-tl2 delegation running, tl2's cancel, approve, review and due_at move on SEC-1 are
    refused. tl2's cancel of the employee's SEC-3, which is the TL's legitimate cover (M1-19f `tl2: 1`), still works.
  - due_at stays open for the assignee itself until P1-T04b, so the delegate rule covers it only once P1-T04b closes
    it for the assignee.

### L-1 Low: the OH re-points a requested handoff to a department it oversees, then accepts and completes it (R2-L2 residual, Q-35)

- **Account:** Operations Head (OH, `…0004`).
- **Steps:** H1 runs from social_media to performance_ads, requested by the TL.
  1. The OH sets `to_department_id` to studio while H1 is still requested. Q-35 allows this.
  2. In a later write, the OH sets `{"status":"accepted","accepted_by":"…0004","accepted_at":<5 days ago>}`.
  3. The OH sets `{"status":"done"}`.
- **Result:**
  - psql: Q-12e kept, Q-12f `oh: 1` (accepted_at backdated 5 days), Q-12j kept, Q-12k `oh: 1`.
  - REST 125 gives `200 [{"status":"requested","to_department_id":"601a…"}]`.
  - REST 126 gives `200 [{"status":"accepted","accepted_by":"a0000000-…-000000000004","accepted_at":"2026-12-18T00:08:08+00:00"}]`.
  - REST 131 gives `200 [{"status":"done"}]`.
  - The original receiver loses the handoff (Q-12g `tl2: 0`), while the requester still reads it (Q-12i).
  - The one-write form (Q-12a, REST 124) and the overlapping two-write race (race 1) are refused. When the OH is the
    requester, it cannot accept (Q-13c `42501`).
- **Intended or a gap:**
  - Partly intended. Q-35's default gives the OH the Studio, AI Studio and Tech units, plus cross-department
    handoffs everywhere. The studio department has no lead TL, so the OH is its natural acceptor. The accept on its
    own is consistent with Q-35.
  - What 03c does not stop is one person choosing the receiving department and then accepting for it. That is round
    2's G11 end state, reached in two writes instead of one.
  - With L-2, the acceptance can be backdated, and it feeds OPS-02 ("Handoffs accepted within SLA"), the OH's own
    KPI.
  - docs/02 F9 has the receiving Team Lead accept.
- **Fix (coordinator's choice):**
  - (a) Accept it as Q-35 intends and record that in the LOG and BUILD_PLAN.
  - (b) Record who re-pointed, for example a `repointed_by` column, and refuse accept or decline by that person.
  - (c) Let a re-pointed handoff be accepted only by the lead TL of the new department or by the BH.
  - In every case, fix L-2 so the SLA time cannot be chosen.

### L-2 Low: the receiving side writes `accepted_at` and `accepted_by` freely

- **Accounts:** BH (`…0002`), DMH (`…0003`), OH, and tl2 as the receiving TL.
- **Steps and results:**
  - **Backdating on accept:** the OH accepts with `accepted_at` 5 days back (Q-12f, REST 126, above).
  - **Backdating later:**
    - on an accepted handoff, with the status unchanged, `accepted_at` is backdated 10 days:
      Q-14g `bh 1 | dmh 1 | tl2 1`;
    - REST 129: the OH moves it to 30 days back, giving `200 [{"status":"accepted","accepted_at":"2026-11-23T00:08:08+00:00"}]`;
    - `rest_post_m.out` shows H1 with `accepted_on 2026-11-23`, on a handoff created on 2026-12-23.
  - **Claiming someone else's acceptance:**
    - tl2 accepts and leaves `accepted_by` null (Q-15a kept). Then the DMH sets `accepted_by` to itself
      (Q-15b `dmh: 1`).
    - After acceptance, `accepted_by` can be changed to the caller (Q-14h `bh 1 | dmh 1`).
- **Impact:**
  - The spec marks `accepted_at` as @sys. OPS-02, BH-03 and DMH-03 measure `accepted_at` against `due_on`, so the
    DMH, the OH and the BH can improve their own handoff SLA KPI by backdating.
  - Rated Low: only the legitimate receiving side can do it, and the audit log records the writer
    (`rest_post_m.out`: `handoffs:04=5`).
  - This predates 03c: 02b's `can_write_handoff` already let the receiving side write `accepted_at`. 03c kept it. It
    is not in P1-T04b's list.
- **Fix:** a BEFORE UPDATE trigger on handoffs.
  - When `status` moves to `accepted`, it sets `accepted_at = now()` and `accepted_by = public.current_person_id()`.
  - Otherwise it refuses any change to either column.
  - Or add both columns explicitly to P1-T04b's @sys column rules.

### L-3 Low: the task rules read a stale stored row under concurrent writes (the employee undoes the TL's cancel)

- **Accounts:** TL (`…0009`) and employee (`…0010`).
- **Steps** (`race.sh`, race 3):
  - Session A, the TL: `begin`; `update public.tasks set status = 'cancelled', cancelled_reason = 'race' where id = <SEC-3>`;
    hold the row lock with `pg_sleep(4)`; `commit`.
  - Session B, the employee, starting 1 s after A: `begin`;
    `update public.tasks set status = 'in_progress' where id = <SEC-3>`; `commit`.
- **Result:** B gives `UPDATE 1`, and afterwards the state is `SEC-3 now: in_progress`. Run one after the other, the
  same employee write is refused (M1-16c `42501`).
- **Why:**
  - `can_write_task` reads the stored row by id inside a stable definer function, using the statement's snapshot.
    That snapshot was taken before A committed.
  - When the row lock is released, Postgres re-checks the policy on the new row version (cancelled). But `old` inside
    the helper is still the version from before the cancel (in progress), so the "never out of cancelled" rule does
    not fire.
- **The other races came out safe:**
  - Races 1 and 2 on handoffs were refused, because there the stale row made the check stricter.
  - Race 4 on performance reviews was refused by `guard_performance_reviews`, which sees the locked row as OLD:
    `ERROR: performance_reviews: an acknowledged review is final`.
- **Impact:**
  - In a narrow window the assignee can undo a cancel decision. That re-opens their own task, and makes it overdue
    again, so the assignee gains nothing on KPIs.
  - Every rule in the policy helpers that compares with the stored row shares this weakness. A rule that limits
    leaving a state can be raced.
- **Fix:**
  - Enforce the task transitions in a BEFORE UPDATE trigger that compares OLD with NEW, as
    `guard_performance_reviews` does. The transitions are: approve, close, cancel, un-cancel, first_pass and
    approved_at.
  - Or do it in P1-T04b's transition RPC with `select … for update`.

### Round 2 residuals, confirmed (routed to P1-T04b; not new findings)

- **The assignee moves `due_at`.** M1-15a is kept, and the overdue count goes from 1 to 0 (M1-15b). REST 145 gives
  `200 [{"key":"SEC-3","status":"in_progress","due_at":"2026-12-30T00:08:12+00:00"}]`.
  - This is still the assignee's way out of `task_overdue` and out of EMP-01's and TL-02's due set. R2-M1's KPI impact
    is not fully closed until P1-T04b closes it.
  - I recommend pulling the due_at rule forward into this change, or recording that R2-M1 is closed only for the
    status.
- **Assignee-written timing fields.** The assignee writes `closed_at` and `reviewed_at` (rerun E07 `emp: 1`), and,
  from the code, `effort`. These are EMP-01 inputs.
- **Reassign, cancel, reassign back.** A department writer who is also the assignee can do this (M1-18c to M1-18e,
  above).
- **The assignee rewrites `cancelled_reason`** after the TL's cancel (M1-16f `emp: 1`).
- **The assignee sets its overdue task back to `draft`** (M1-13 `emp: 1`). That is not a way out, because draft
  still counts as overdue.
- **The assignee moves its own approved task back to `submitted`** (REST 13 `200 [{"key":"SEC-1","status":"submitted"}]`).
  approved_at and first_pass stay set (`rest_post_m.out`: `SEC-1 | submitted | … | t`). This re-opens the task, so it
  is not a way out. The state machine belongs to P1-T04b.
- **The reviewer backdates `completed_at` when submitting** (P-15 `tl 1`).
- **Before submission, kpi_snapshot is HR's and the reviewer's**, and that includes after the reviewer takes a
  submitted review back to draft:
  - P-43a: the TL takes 1a back to draft (kept);
  - P-43b: the employee can no longer read it (`0`);
  - P-43c: HR rewrites kpi_snapshot (kept);
  - P-43d: the TL resubmits (kept).
  The builder lists this. It needs the reviewer's cooperation.
- **The requester sets `notes_complete`** (Q-14j `tl: 1`, REST 130). It feeds EMP-05. The builder lists this.
- **R2-L5, extended to handoffs by 03c's new rule.** By delegating anything to a legitimate receiver, the requester
  can stop it from accepting:
  - a remarks-only delegation is enough (REST 134 `403`);
  - the BH included (Q-11e `42501`);
  - in the round 2 rerun, REST 89 (tl2's legitimate accept) is now `403`, because REST 55's delegation is still
    running.
  This keeps `handoff_not_accepted` open against the receiving side. It is the same Low as R2-L5. The fix is P1-T04b's
  rule that a delegation does not limit approvers. Builder expectations 24 #67 and #68 follow from this rule.

### Informational

- **The directory-level oracle.**
  - `can_write_task` and `can_write_performance_review` are executable by `authenticated`. Through them a user learns
    whether someone is above someone else, who leads a department, who is a brand's AM, and whether someone has
    access:
    - K-10a: the employee's oracle answers `bh`, `dmh` and `tl` true;
    - K-11 and K-11b: the exit_on oracle gives false, then true;
    - REST 141 and 142 give `200 false` and `200 true`.
  - Every one of these facts is already readable. KM-08 shows column SELECT on `people.manager_id`,
    `employment_status` and `exit_on`, `departments.lead_person_id` and `brands.account_manager_id`. K-10c to K-10f
    confirm that the employee reads them.
  - The only invisible-row answer is P-45b. Given a review id, the employee can tell that its own draft is not yet
    submitted (`false/true/false`). That is the L-1 and R2-L6 class (P1-T04b).
  - I agree with the builder: Informational.
- **Q-43.** No reviewer can be named for the heads (P-11). HR's own review 11 cannot be submitted by anyone
  (P-44c `bh: 0`, P-44d `hr: 0`). This is the coordinator's open question, not a security gap.
- **Round 2's I-3 is unchanged.** `private.can_be_task_reviewer` lets the TL who leads a department review any task in
  it, including its own manager's task.
- **Status null on a review** is refused with the acknowledgement message, "only the person reviewed acknowledges"
  (P-30). That message is misleading but correct in effect.
- **HR can move a draft to another person** and name itself reviewer for its own report (P-34 `hr: 1`). This is
  within the builder's rules, and only for drafts.
- **`private.is_above` stops at 6 levels.** The seed line is 4 deep. A deeper line would fail closed: the reviewer
  would be refused.
- **Q-11g is not evidence.** The "future" delegation starts on `current_date + 1` in UTC, which is already today in
  IST, so it was running.

## New definer helpers

- **The private helpers.** `private.is_above`, `private.can_be_task_reviewer` and
  `private.can_be_performance_reviewer` are all:
  - `security definer`, `stable`, with `search_path=public, pg_temp`, owned by postgres;
  - acl `postgres=X/postgres` only (K-01).
  - anon, authenticated and service_role cannot execute them. Direct calls give
    `42501 permission denied for function is_above` (and likewise `can_be_task_reviewer`, `can_be_performance_reviewer`)
    (K-08 to K-08c).
  - Over REST: `rpc/is_above` and `rpc/can_be_performance_reviewer` with `Content-Profile: private` give `406 PGRST106`
    (REST 138, 140). `rpc/can_be_task_reviewer` in public gives `404` (REST 139).
- **Callers.** Each helper has one overload (K-02). The private helpers are called only from `can_be_task_reviewer`,
  `can_be_performance_reviewer`, `can_write_task` and `can_write_performance_review` (K-03).
- **The guard.** `private.guard_performance_reviews` is invoker, BEFORE UPDATE and enabled (KM-05), with the same acl.
  Calling it directly is refused (K-08d). It returns early when `current_user <> 'authenticated'`; that is the
  existing design for service paths.
- **The replaced public helpers** (`can_write_task`, `can_write_handoff`, `can_write_performance_review`) are definer,
  stable and pinned. They are executable by authenticated and service_role, not anon (REST 143 and 144 give `401`).
- **search_path.** No definer function lacks a search_path (catalog_r2 K4, unchanged). Authenticated has temp
  privilege on the database (KM-10), but `pg_temp` is last in every pinned path, functions are never resolved from
  `pg_temp`, and PostgREST runs no free SQL.
- **Error text** is fixed and carries no stored values (K-12a to K-12f).
- **The catalogue diff against round 2.** The only change is the `performance_reviews_insert` policy, now
  `status = 'draft' AND completed_at IS NULL AND can_write_performance_review(NULL, …)`. K1 to K15 are otherwise
  identical, including the hidden columns, the policies and the grants. `grants_t04.out` and `grants_p1t03.out` are
  identical.

## Regression

**Round 1 probes.** The round 1 psql probes and `rest_t04.sh` give byte-identical output to round 2's reruns.

**Round 2 probes.** These differ from round 2 only where 03c meant them to:
- E03 and E11 (the employee cancels): 1 → 42501.
- E17a: kept → 42501. E17b: exec → 0. E17c: → 42501.
- G05, G11 and G16a: 1 → 42501.
- H16 and H20: the new guard messages.
- H17, H18, H25, H26, H27: 1 → 42501. H28a: kept → 42501.
- REST 70: `200` → `403`. REST 93: `200` → `403` (frozen). REST 89: `200` → `403`, explained under "Round 2
  residuals".
- `rest_r2b`: b16 to b18 and b21 to b26. The forged acknowledged review and the self-chosen exec reviewer now fail;
  b24 shows only the employee's genuine submitted review.

**Everything else is unchanged.** That includes the round 2 "Checks that held":
- H-1: the A* probes and REST b1 to b12. HR's manager_id writes still give the guard messages, and talent stays
  allowed.
- H-2: the B* probes and the parity sweep.
- M-1: the D* probes and REST 56 to 58.
- The hidden columns: REST 133 to 139 give `403`.
- The 'alert' refusal: REST 35 gives `can_see_record(alert)` → `false`.

**The legitimate flows work:**
- the TL cancels SEC-3 with a reason, and overdue goes to 0 (R-01, R-02);
- the TL scores and submits draft 10, and the employee reads `submitted 4.0` and acknowledges
  (R-03 to R-05; REST 117 to 119, 100);
- tl2 accepts and records done (R-06, R-07; REST 136, 137);
- HR files a draft (R-08, REST 98);
- the employee files its own task naming the TL (R-09, REST 17), and the AM files one naming itself (REST 21);
- the TL approves SEC-4 as reviewer (R-10).

## Verdict

R2-M2 and R2-L1 are closed. R2-L2 is closed as written; L-1 and L-2 are residuals of it. R2-M1 is closed for the
assignee but not for the assignee's own delegate: that is M-1 (Medium), which should be fixed in this change or in
P1-T04b. There are no Critical or High findings, so the change passes.

PASS

## Round 2

**What was reviewed.** Branch `p1-t04m` at `97e43a6`. Round 2 is `d23b4ab`; `97e43a6` then merges p1-foundation
(P1-T04 done, P1-T06r, P1-T06s).
- The merge does not touch 03c: `git diff d23b4ab 97e43a6 -- supabase/migrations/20261222225748_03c_workflow_integrity.sql`
  prints 0 lines.
- Under `supabase/`, the merge adds `13b_session_check`, `13c_ban_check` and their two auth tests. 13b turns
  `public.current_person_id()` into a plpgsql stable definer function.
- The sha1 of the 03c file starts `a3d83354e29d`, the same as the builder's final.

I worked as an attacker and changed no code. In the repository, I wrote only this section.

### Method (round 2)

**How the probes ran.**
- The scripts and their outputs are in the scratch folder `sec-p1t04m-r2`. The new files are `probes_m2.sql`,
  `probes_m2b.sql`, `probes_m2c.sql`, `catalog_m2.sql`, `race_m2.sh` and `rest_m2.sh`. The pass runners are
  `run_p1.sh`, `run_p2.sh` and `run_p3.sh`.
- Every database or API command ran as `bash dblock.sh run <token> ...`.
- Each lock period started with `supabase db reset` from this worktree and checked that 03c and the two guard
  triggers were in place.
- Each probe sets `set local role authenticated` and the person's claims, and the harness raises if `current_user`
  is not `authenticated`.
- Every SQL probe file ends in `rollback`.
- The REST calls use HS256 tokens signed with the local stack's JWT secret, read from `supabase status`, and the
  anon key. Only their lengths are printed (55 and 153).

| Period | Lock | What ran |
|---|---|---|
| 1, SQL | 02:03:28Z to 02:05:15Z | `run_p1.sh`: the reset; the catalogues `catalog_r2`, `catalog_m`, `catalog_m2`, `grants_t04` and `grants_p1t03`; reruns of `probes_r1`, `probes_r2` and round 1's `probes_m`; the new `probes_m2` (sections S0, A1 to A4, and B to G, R). |
| 2, REST | 02:26:32Z to 02:36:21Z | `run_p2.sh`: resets a to e; reruns of `rest_t04`, `rest_r2`, `rest_r2b` and round 1's `rest_m`; `race_m2.sh` (12 races); the new `rest_m2.sh` (73 calls); the follow-up `probes_m2b` (X-1 to X-7). |
| 3, SQL | not run | `run_p3.sh` with `probes_m2c` (Y-1 to Y-8, `assigned_by`) is ready, but did not run. My take returned `HELD: qa-tester P1-T04m ... since 02:36:22Z`, and the lock was still held at 03:06:31Z. I did not wait longer or touch the other lock. |

Real output, period 1:

```
HEAD 97e43a6 p1-t04m dirty=0 03c sha1 a3d83354e29d start 02:03:45Z
OK
== reset 02:03:45Z
reset exit 0 03c lines 1
03c applied: 1, guard triggers: 2
== catalogue 02:04:22Z
catalog_r2 exit 0
catalog_m exit 0
catalog_m2 exit 0
grants_t04 exit 0
grants_p1t03 exit 0
== probes 02:04:25Z
probes r1 exit 0
probes r2 exit 0
probes m exit 0
probes m2 exit 0
after rollbacks: linked=0 people=14 tasks=40 handoffs=0 perf_reviews=0 delegations=0 reviews=0 studio head=- probe policies=0
== done 02:05:09Z
```

Real output, period 2:

```
HEAD 97e43a6 p1-t04m dirty=0 start 02:26:45Z
OK
== reset a 02:26:45Z
reset a exit 0 03c lines 1
03c applied: 1, guard triggers: 2
fixtures a exit 0 errors 0
rest r1 exit 0
rest r2 exit 0
rest_post exit 0
== reset b 02:29:00Z
reset b exit 0 03c lines 1
03c applied: 1, guard triggers: 2
fixtures b exit 0 errors 0
rest r2b exit 0
== reset c 02:30:24Z
reset c exit 0 03c lines 1
03c applied: 1, guard triggers: 2
fixtures c exit 0 errors 0
race exit 0
rest m exit 0
rest_post_m exit 0
== reset d 02:33:29Z
reset d exit 0 03c lines 1
03c applied: 1, guard triggers: 2
fixtures d exit 0 errors 0
rest m2 exit 0
rest_post_m2 exit 0
== reset e 02:35:27Z
reset e exit 0 03c lines 1
03c applied: 1, guard triggers: 2
probes m2b exit 0 errors 0
final: linked=0 people=14 tasks=40 handoffs=0 perf_reviews=0 delegations=0 reviews=0 studio head=- audit=544
== done 02:36:18Z
```

**Fixtures.**
- SEC-5 is the OH's own studio task: submitted, and due 2 days ago.
- In the seed, only the Agency unit has a head (the DMH). To test the OH's unit delegation, A3 and `rest_m2_pre.sql`
  set `business_units.head_person_id` to the OH for studio. The reset removes it again ("studio head=-" above).

**Probe bugs** (they do not change any result):
- S0's trigger list fails with `text || "char"`. KR-02 lists the triggers instead.
- E-23 ran before H9 existed. X-2 repeats it correctly.
- F-07 to F-12 found no rows, because `tasks_select` hid them from the unlinked caller. X-1 repeats them with a
  probe-only select policy.
- X-6-01 was rolled back before X-6-02 ran, so the two-write route in L-6 was not run. `probes_m2c` Y-3 and Y-4
  would run it.
- In `catalog_m2`, KR-06's "concatenation" counter and KR-07's `notnull` column are broken regexes or SQL of mine.
  I rely on the source and on D-03 instead.

### 1. The round 1 attacks, re-run

| Attack | Round 1 | Round 2 |
|---|---|---|
| M1-19c: tl2 (the TL's approvals delegate) cancels the TL's SEC-1 | 1 | `42501 tasks: the assignee, or whoever holds their approvals delegation, moves a task only through the work steps; ...` |
| M1-19d: tl2 approves SEC-1 | 1 | 42501, the same message |
| M1-19e: tl2 records an approved review of SEC-1 | 1 | `42501 new row violates row-level security policy for table "reviews"` |
| M1-19g: tl2 moves SEC-1's due date | 1 | `42501 tasks: ... does not move the due date (docs/04 §4)` |
| REST 11, 12: tl2 PATCH SEC-1 cancelled, approved | 200, 200 | 403, 403 (rest_m rerun; rest_m2 calls 3 and 4) |
| REST 145 and M1-15: the employee moves SEC-3's due_at +7 days | 200; kept, overdue 0 | 403; M1-15a 42501, M1-15b overdue 1 |
| Q-14g: accepted H1, accepted_at -10 days | bh 1, dmh 1, tl2 1 | bh, dmh, oh, tl, tl2 all 42501 |
| Q-14h: accepted_by → me | bh 1, dmh 1, tl2 1 | bh, dmh, oh, tl 42501; tl2 1 (it is already the acceptor, so no change) |
| Q-15b: the DMH claims accepted_by afterwards | 1 | `42501 handoffs: accepted_by and accepted_at are set by the database when the handoff is accepted` |
| REST 125, 126: the OH re-points H1 to studio, then accepts with accepted_at -5 days | 200, 200; accepted_at 5 days ago | 200, 200; accepted_at is now() (L-1 stays, as Q-35 accepts) |
| REST 129: the OH backdates accepted_at by 30 days | 200 | 403 |
| REST 131: the OH records done | 200 | 200 |
| Race 3: the TL cancels SEC-3 while the employee moves it back to in_progress | the employee's write won (L-3) | `ERROR: tasks: the assignee ... moves a task only through the work steps` from `guard_tasks() line 33`; SEC-3 stays cancelled |
| Race 3b: the TL approves SEC-3 while the employee moves it to blocked | new | the guard refuses the employee; SEC-3 stays approved |
| Race 3c (control): the employee submits, then the TL approves | new | both succeed; SEC-3 approved |

The same results hold through other routes:
- An upsert (A1-08), a MERGE (A1-09), bulk writes (A1-10, A1-11) and a reassignment combined with a cancel in one
  write (A1-16).
- The DMH's unit delegation on SEC-2 (A2-02 to A2-05; REST 15 to 18) and the OH's unit delegation on SEC-5 (A3-03 to
  A3-06; REST 22 to 24). In both, the delegate still reaches the task for plain edits (A2-06, A3-02c; REST 14, 21),
  but cannot cancel, approve, re-date or review it.
- A3-02 shows the seed's OH passes no studio reach through a delegation: it reaches studio by a grant, and is not
  its head.

**Status.**
- **M-1 is closed.** The remaining three-write route is reported under N-3.
- **L-2 is closed** for `accepted_at` and `accepted_by`. The same KPI harm is still reachable through `due_on`:
  see L-4.
- **L-3 is closed.**
- The due_at residual is closed for the assignee side (B-01 to B-07, REST 26 to 28), except under the race in L-5.

### 2. Looking for ways around the guards

**Inserts.**
- Tasks:
  - tl2 cannot file a task for the TL that is already approved, closed or cancelled (A1-12 to A1-14: 42501 from the
    policy; REST 9: 403). It can file one that is only assigned (A1-15).
  - The guard derives `closed_at` and `reviewed_at` on every insert. C-05 is the TL filing a task already closed,
    with closed_at and reviewed_at set 30 days back; it is stored as `closed_at now reviewed_at -`. C-07 stores
    `closed_at - reviewed_at -`. REST 32 is the same as C-05: `closed_at` is now and `reviewed_at` is null.
  - The employee cannot file its own task as approved, closed or cancelled, or with first_pass or approved_at set
    (X-4, X-4b, X-4c: 42501). It can file it in any other status: see N-1.
- Handoffs: a handoff can be filed only as requested, with accepted_by and accepted_at empty.
  - X-5: accepted, declined and done give 42501.
  - X-5b: accepted_at -5 days gives 42501.
  - E-01 (already accepted) and E-02 (accepted_by only) give 42501.

**Upserts, MERGE, bulk writes and writable CTEs.** All of them reach the guard, which judges the stored row.
- Tasks: A1-08 to A1-11; B-02 to B-05 (`does not move the due date`); M1-05, M1-07 to M1-09; REST 7, 8, 27, 28.
- C-11: a TL upsert of a closed task with `closed_at = excluded.closed_at` stores now(), which is the guard's own
  value from the insert step.
- Handoffs: an upsert (E-16) and a MERGE (E-18) are each sent with accepted_at 5 days back, and each stores
  `accepted by 15 at now`. A bulk accept with accepted_at 9 days back (E-21) stores `now` on both rows.

**The DMH's and the OH's unit delegations.** These are covered in section 1. There is also the R2-L5 class for tasks,
which the builder lists: A1-25 is the TL delegating approvals to its reviewer, the DMH. The DMH is then refused on
SEC-1 (A1-26: 42501), and the BH approves (A1-27: 1).

**A delegation that ends or starts mid-transaction.**
- Done one after the other in a single session, everything is consistent:
  - A4-03: after the delegation ends, tl2 moving the due date affects 0 rows.
  - A4-05: running again, it gets 42501.
  - A4-07: starting tomorrow, it affects 0 rows.
- Done at the same time from two sessions:
  - Race 5: the TL holds SEC-1's row lock and ends the delegation, while tl2 moves SEC-1's due_at. tl2's write
    succeeds. See L-5.
  - Races 5b and 5c: the same race with a cancel or an approval is refused by the policy.
  - Race 5d (control, no delegation): `UPDATE 0`.
  - Race 6: the TL holds the lock and starts a delegation to the DMH, while the DMH approves. The guard refuses it,
    so this direction fails closed.

**Definer code.**
- No function in a non-system schema writes `public.tasks` or `public.handoffs` (KR-03b: count 0).
- No definer function that anon or authenticated can run writes anything (KR-04 is empty).
- X-7 shows the filter is not empty by mistake: 138 definer functions outside the Supabase schemas are executable by
  authenticated, and the bodies of 0 of them mention insert, update, delete or merge.
- The only edge function is `revoke-sessions`.
- So today no public definer function lets a caller drive a task or handoff write. P1-T04b's transition RPCs will
  be definer functions, which the guards do not bind, so their review must re-apply these rules.

**The unlinked caller** (a signed-in token with no person row).
- Through the real policies it reaches nothing:
  - SQL: F-02, F-03 (an insert) and F-04 affect 0 rows; F-05 gives 42501.
  - REST: GET gives `200 []`; PATCH gives `200 []`; POST on tasks, handoffs and reviews gives 403 (calls 56 to 61).
- With probe-only select and update policies, which test the guard alone (X-1):
  - Tasks: a title edit and a work step pass (X-1-01, X-1-07), as the builder's rule 8 says. A cancel, an approval,
    and changes to due_at, closed_at or first_pass are refused (X-1-02 to X-1-06).
  - Handoffs: every write is refused with `handoffs: only a signed-in person changes a handoff` (X-1-08, X-1-09).
  - X-1-12: the probe policies are gone after the rollback.

### 3. The two guards

From `catalog_m2.out` (KR-01, KR-02, KR-05, KR-09), `probes_m2.out` (section G) and `rest_m2.out` (calls 62, 63):

| Property | `private.guard_tasks()` | `private.guard_handoffs()` |
|---|---|---|
| Security, volatility | invoker, volatile | invoker, volatile |
| `search_path` | `public, pg_temp` | `public, pg_temp` |
| Owner, ACL | postgres, `{postgres=X/postgres}` | postgres, `{postgres=X/postgres}` |
| Executable by anon, authenticated, service_role | f, f, f | f, f, f |
| Called directly as the employee | `42501 permission denied for function guard_tasks` | `42501 permission denied for function guard_handoffs` |
| Over REST | `rpc/guard_tasks` with `Content-Profile: private`: `406 PGRST106 Invalid schema: private` | `rpc/guard_handoffs`: `404 PGRST202` |
| Trigger | BEFORE INSERT OR UPDATE, for each row, enabled `O` | BEFORE UPDATE, for each row, enabled `O` |
| RAISE statements | 7, each `using errcode = '42501', message = '<literal>'` | 5, in the same form |

- **Fixed text.** I read every RAISE in 03c lines 490 to 581. Each is one string literal, with no `%` argument, no
  `||`, and no DETAIL or HINT. KR-06 also finds no `%` in any message.
- **Order.** BEFORE row triggers fire in name order, so `_stamp_actor` runs before the guard. After the guard, only
  the AFTER audit trigger runs.
- **A signed-in caller cannot get past the trigger.**
  - `authenticated` is not a superuser, has no BYPASSRLS and is a member of no role.
  - Both tables are owned by postgres, and `session_replication_role` has the context `superuser`.
  - There are no views over tasks or handoffs (KR-05) and no rules on them (KR-05b).
- **`search_path`.** The guards call only `public.current_person_id()` and `public.delegated_to_me()`, both by
  schema-qualified name. Function names are never looked up in `pg_temp`, and REST callers cannot create objects.
- **They read the current row.** Both are volatile plpgsql, so they see the locked row (OLD) and take a fresh
  snapshot for each helper call. That is what closes L-3 (race 3) and makes race 6 fail closed. It is also why
  race 5 opens, because the policy still reads the statement's older snapshot.

### 4. Findings (round 2)

No Critical, High or Medium findings. Three Low findings and some notes.

#### L-4 Low: the agreed date `handoffs.due_on` stays writable at every status, so a late acceptance can still be recorded as on time

- **Accounts.** Any writer of the handoff: the receiving TL (tl2), the requester (the TL), the BH, the DMH and the
  OH. The BH, DMH and OH are the people BH-03, DMH-03 and OPS-02 measure.
- **Why it matters.** BH-03 ("Handoffs accepted by due_on / handoffs due"), DMH-03 and OPS-02 ("accepted within
  SLA") compare `accepted_at` with `due_on`. Round 2 makes `accepted_at` honest, but `due_on` can be moved to match
  it:
  - in `can_write_handoff`, the branch where the other writers keep their scope lets each of them change it;
  - `guard_handoffs` never looks at it.
- **Steps and results.**
  - E-24 to E-27: the TL files H9 due 3 days ago. tl2 accepts today, and the guard stamps now(). tl2 then moves
    `due_on` to today. The stored row reads `accepted accepted_on 2026-12-23 due_on 2026-12-23 within=true`.
  - X-2-01: on the requested, late H9, `due_on` is moved to today before anyone accepts:
    `bh 1 | dmh 1 | oh 1 | tl 1 | tl2 1`, and 0 for everyone else. X-2-02 and X-2-03: tl2 moves it and then
    accepts. The result is `accepted due_on 2026-12-23 within=true`.
  - E-11 and E-12 (an accepted H1, due_on ±10 days), E-15 (a done H1) and X-2-05 (a declined H9) all give the same
    five writers 1.
  - REST:
    - Call 43: tl2 moves the due_on of the accepted H1 back 10 days: 200.
    - Calls 44 to 47: the DMH, the OH, the BH and the TL send the same value, so they show only that each may write
      the row. E-11 and E-12 show each one changing it.
    - Call 49: the OH moves the due_on of the done H1 to today: 200.
    - Calls 50 to 52: the TL files H9 due 2026-12-20; tl2 accepts it at 02:35:17Z; tl2 then sets `due_on` to
      2026-12-23: 200.
- **Fix.**
  - In `guard_handoffs`, refuse any change to `due_on` once `old.status` is no longer `requested`.
  - While it is requested, let only the requesting side change it: the requester, its approvals delegate, or a
    writer over the from-department.
  - If the receiver needs another date, it should decline, or ask the requester, rather than edit the date it is
    measured against.
- **Severity.** Low. Only people who already write the handoff can do this, the audit log records every change, and
  the harm is a bent KPI, not access. It is the harm L-2 described, through another column.

#### L-5 Low: a delegation that ends while the delegate's write waits on the row lock lets the delegate move the delegator's `due_at`

- **Accounts.** The TL, and tl2 holding the TL's approvals delegation. The two must work together.
- **Steps** (race 5 in `race_m2.out`):
  - The delegation TL → tl2 `{approvals}` is running.
  - Session A, the TL: `update tasks set title ... where SEC-1`, then `update delegations set ends_on = yesterday`,
    holding the row lock for 4 s.
  - Session B, tl2, 1 s later: `update tasks set due_at = due_at + 7 days where SEC-1`.
- **Result.**
  - `B: UPDATE 1`, `B: COMMIT`, and then `SEC-1 now: submitted, due in 7 days, assignee 09; delegation r5 ended
    2026-12-22`.
  - With the delegation running, tl2 gets 42501 (A1-05). Once it has ended, tl2 has no reach (A4-03 and race 5d:
    `UPDATE 0`). Only the race lets it through.
  - Races 5b (cancel) and 5c (approve) are refused: `new row violates row-level security policy`.
- **Cause.**
  - The policy (`can_write_task`) reads the statement's snapshot, in which the delegation is still running. It
    therefore grants department reach, but it does not check `due_at`.
  - The guard takes a fresh snapshot, in which the delegation has ended. So tl2 is not on the assignee side, and
    the guard's due_at rule does not apply.
  - Each of the two checks passes for a different reason. For status, first_pass and approved_at, both layers check,
    so the race is refused.
- **Practicality.** Over REST, each request is a single statement, so the TL cannot hold the task's row lock while
  ending the delegation. The window is then the gap between the statement's snapshot and the guard's own reads. I
  could not open it without two direct database sessions, which clients do not have.
- **Fix.** Check the assignee side's `due_at` rule in `can_write_task` as well (with a `p_due_at` argument, or by
  comparing with the stored row). Every assignee-side rule then holds on both snapshots, as the status rules do now.
  Accepting it is also reasonable, given how hard it is to reach.

#### L-6 Low: `tasks.assigned_by` (spec `@sys`) can be rewritten after insert, by the assignee too

- **Accounts.** The employee (the assignee), and any writer of the task.
- **Why it matters.**
  - The spec says `assigned_by` is `@sys` ("Creator or delegator").
  - `can_see_task_row` shows a task to its `assigned_by`.
  - The guard's rule 4 (the assignee moves draft → assigned only on a task it filed for itself) reads
    `old.assigned_by`.
  - Of the task policies, only the insert policy checks it (`assigned_by = current_person_id()`, 03_rls_work line
    83). `can_write_task` takes no `assigned_by` argument, and the guard does not freeze it. For comparison,
    `handoffs.requested_by` is frozen by `can_write_handoff`.
- **Steps and results.**
  - X-6-01: the employee sets `assigned_by` to itself on a draft the TL filed for it: `emp: 1`.
  - X-6-03: the TL sets `assigned_by` to the BH: `tl: 1`.
  - Not run: the third lock period did not come, so the two effects below come from reading the code, not from
    output.
    - The two-write release of a draft (set `assigned_by` to itself, then move draft → assigned): the guard's line
      496 tests `old.assigned_by = old.assignee_id`.
    - Visibility to the person named: `can_see_task_row` (02b line 356) passes when `me.id in (p_assignee_id,
      p_reviewer_id, p_assigned_by)`.
    - `probes_m2c.sql` in the scratch folder is ready to confirm both.
- **Effect.**
  - The assignee can release a draft its TL has not issued, in two writes, which defeats rule 4 (from the code).
  - Any writer can misattribute who assigned a task.
  - Any writer can show the task, and its threads through `can_see_record('task')`, to any person they name (from
    the code). The person named learns only what the writer can already see.
- **Fix.** In `guard_tasks`, refuse a change to `assigned_by` on update (`new.assigned_by is distinct from
  old.assigned_by`). If delegated assignment needs it, let only the database or P1-T04b's RPC set it.

#### Notes N-1 to N-5 (no finding)

- **N-1. The assignee can file its own task straight into a later status.**
  - X-4: the employee filing its own task as acknowledged, in_progress, blocked, submitted, under_review or
    changes_requested gives `emp: 1` each time. The work-step rule applies only to updates.
  - C-08: a task filed as changes_requested gets `reviewed_at = now()`, although nobody reviewed it.
  - No KPI reads `reviewed_at`, and first_pass and approved_at are refused on insert. So this only lets the employee
    show a review state or a submission that did not happen.
  - Suggestion: in the INSERT branch, keep the assignee side to draft or assigned, and stamp `reviewed_at` only on
    an update move.
- **N-2. Approvers still rewrite the inputs of TL-02 and EMP-01 after the outcome.** This adds to the builder's
  approved_at residual.
  - On an approved task (X-3-01) and on a closed task (X-3-03), the BH, the DMH and the TL can all move `due_at` by
    30 days, and flip `first_pass` (X-3-04). REST 36: the TL backdates `approved_at` by 60 days on the closed SEC-3:
    200.
  - TL-02 ("Department tasks approved or closed by due_at") measures the TL, so the TL can raise its own score.
  - Stamping `approved_at` in P1-T04b alone will not close this. `due_at`, `first_pass` and `approved_at` should be
    frozen once a task is approved or closed.
  - X-3-05 shows the assignee changing `effort` on a closed task. That is the builder's listed effort residual.
- **N-3. E16 through the approvals delegate.**
  - A1-20: tl2 reassigns the TL's SEC-1 to the employee, cancels it, and hands it back. Each write is kept, and the
    result is `cancelled assignee 09`.
  - The TL can do the same alone (A1-28 ends with `approved assignee 09 first_pass true`). That is the builder's
    listed E16 residual, routed to P1-T04b.
  - P1-T04b's fix must cover delegates too. One option is a guard rule that the assignee side never changes
    `assignee_id`. Another is to judge outcome moves against every assignee the task had since it was submitted.
- **N-4. The rule against re-pointing and accepting in one write exists only in the policy.**
  - With a probe-only policy, the exec re-points H1 and accepts it in one write (F-19: 0 rows, because the row was
    hidden; X-1-10: `exec: 1`).
  - The real policy refuses this (Q-12a, REST 124: 403), and race 1 stays refused.
  - If the policy is ever loosened, the guard should also check `new.status = 'accepted'` together with the
    departments changing.
- **N-5. Changes in behaviour, all intended.**
  - M1-16g: the DMH moving a cancelled task straight to in_progress is now 42501 (the builder's rule 3: re-open as
    draft or assigned; D-12 re-opens as assigned: 1).
  - Q-11b, Q-11c, REST 134 and rest_m2 call 55: a delegate covering remarks only may now accept (R2-L5 narrowed).
  - Q-11g: a delegation that has not started yet no longer blocks.
  - rest_m call 136 now gives 403 only because call 134 had already accepted H2, so call 136 sent `accepted_at` on a
    handoff that was already accepted. Call 137 (done) gives 200.

### 5. Regression

- **Grants and catalogues.**
  - `grants_t04` and `grants_p1t03` have 0 changed lines against round 1.
  - `catalog_r2` differs only by the two new triggers.
  - `catalog_m` differs only by the migration list, which now includes 13b and 13c.
- **H-1 and H-2.**
  - The rerun of `rest_r2b` differs from round 1 in one line: call 21's message is now the guard's. b1 to b14, the
    manager_id guard, are unchanged.
  - In the `probes_r2` rerun, only E01 to E05, E07, E09, E12, E13, E15, G03, G05 and G08 change. Each changes only its
    message, from the policy's to the guard's, except E07: the employee writing reviewed_at or closed_at, 1 → 42501.
  - The A* probes (H-1) and the B* probes and parity sweep (H-2) are unchanged.
- **The hidden columns.** REST 133 to 139 still give 403.
- **The 'alert' refusal.** REST 35 still returns `can_see_record(alert)` → `false`.
- **Round 1's P1-T04m closures.**
  - The reruns of `probes_m` and `rest_m` differ only in the intended places (section 1, and N-5) and in message
    text. M1-02 to M1-09, M1-16c to M1-16e, M1-17c, M1-18a, M1-18b, K-12f, and REST 1 to 3 and 5 now get the guard's
    message.
  - In the rerun of `rest_t04`, only one call (`emp PATCH own task approved, first_pass`, still 403) changes, and
    only its message.
  - Races 1, 2 and 4 are still refused: race 2 now by `guard_handoffs` ("the departments change only while the
    handoff is requested"), and race 4 by `guard_performance_reviews`.
- **Legitimate flows.**
  - `probes_m2` R-01 to R-16:
    - the employee submits; the TL requests changes and the employee resumes; the TL reviews and approves; the
      employee closes;
    - the TL cancels with a reason and re-opens as assigned; the employee acknowledges;
    - tl2 accepts and records done;
    - the employee files its own task and moves it from draft to assigned.
    - The stored rows show `SEC-3 closed reviewed_at set closed_at set` and `H1 done by 15 at now`.
  - `rest_m2` calls 64 to 73, the same flow over REST: `reviewed_at` is set at changes_requested and kept at the
    approval, and `closed_at` is set at the close.
  - Other covers that work: B-08 (the TL moves the due date), A1-17, A1-18 and A2-07 (the delegate covers the team),
    A1-19, A3-07, E-14 and E-32.

### Verdict (round 2)

- **Round 1's findings.** M-1, L-2 (`accepted_at` and `accepted_by`) and L-3 are closed. L-1 is accepted (Q-35).
- **The guards.** Both are invoker functions that a signed-in caller cannot run, with a fixed `search_path` and fixed
  message text. No upsert, MERGE, bulk write, insert, unit delegation or definer function gets around them.
- **New findings.** Three Low findings, none above Low:
  - L-4: `due_on` can still be moved, which bends the handoff KPIs.
  - L-5: a two-session race moves the delegator's `due_at`.
  - L-6: `assigned_by` can be rewritten.
- **Notes.** N-1 to N-5 refine the residuals the builder routed to P1-T04b.

There are no Critical or High findings, so the change passes.

PASS

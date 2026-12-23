# P1-T04m build report, round 1

Workflow integrity from the P1-T04 security review, round 2 (`orchestration/reports/P1-T04-security.md`, "## Round 2": R2-M1, R2-M2, R2-L1, R2-L2). Branch `p1-t04m`, worktree `admin_panel-p1-t04m`, taken from `p1-t04` at `6ba1189`. `6ba1189` and `663f306` (the commit the acceptance criterion names) have the same `supabase/` tree: `git diff 663f306 6ba1189 -- supabase | wc -l` gives `0`. The only difference is the security report.

- Nothing is committed or pushed. No `.env` file was read. Nothing remote was used.
- P1-T04's migrations are not edited. The fixes are one new migration on top of them.
- Every database and API command ran through the lock helper (`dblock.sh run <token>`), with a reset from `p1-t04m` at the start of each lock period. I never stopped or started the stack. Every REST pass ends with a reset and a state line showing nothing left behind.
- Lock periods: 23:07:17 to 23:15:18Z (reset, test 25, first full run, REST with 03c), 23:17:18 to 23:23:47Z (control and REST control, full run, types), and 23:23:56Z to 23:31:54Z (final REST pass, final full run).

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261222225748_03c_workflow_integrity.sql` | New. 3 private building blocks (`private.is_above`, `private.can_be_task_reviewer`, `private.can_be_performance_reviewer`): definer, stable, `search_path = public, pg_temp`, nobody may execute them. `public.can_write_task`, `public.can_write_handoff` and `public.can_write_performance_review` replaced with the same signatures, owner and grants. `private.guard_performance_reviews()` replaced (same trigger, still invoker, still unexecutable). `performance_reviews_insert` altered in place (same name, same command). |
| `supabase/tests/rls/25_workflow_integrity.test.sql` | New. 80 assertions: every round 2 attack for these four findings, the legitimate flows beside them, and shape checks of the new objects. |
| `supabase/tests/rls/20_management.test.sql` | 1 expectation changed (see "Changed expectations"). |
| `supabase/tests/rls/24_security_r2.test.sql` | 2 expectations changed (see "Changed expectations"). |
| `orchestration/reports/P1-T04m-build.md` | This report. |

Not changed:
- `web/src/types/database.ts`. No signature changed: regenerating it gives a file identical to the committed one (output below).
- `spec/spec.py` and the generated files. No column, table or enum was added.

## What was done

### R2-M1: the assignee cannot cancel their own task (`can_write_task`)

The first conjunct of `can_write_task` already stopped the assignee from approving, closing, or changing `first_pass` or `approved_at`. It now also stops the assignee (stored or new, whatever other branch they pass, a Team Lead over the department included) from:
- moving the task to `cancelled`;
- moving it out of `cancelled`;
- inserting their own task as `cancelled`.

Who may cancel. docs/04 §3 names only who writes tasks, not who cancels them. So the people who may approve the task may cancel it:
- its scope writers: the Business Head; the DMH, OH or a Team Lead over its department; the brand's AM;
- its reviewer;
- never its assignee.

The creator (`assigned_by`) cancels only when it is not the assignee, and only through the writer rules it holds. `can_edit_task` does not name the assigner, and I did not widen it. So an employee's own task is cancelled by its department's writers.

KPI and alert effect:
- `task_overdue` (spec) fires when "due_at passed and status not in approved, closed, cancelled" and clears when the task is "approved, closed or cancelled, or due date moved".
- EMP-01 ("own tasks approved or closed by due_at / own tasks due") and TL-02 ("department tasks approved or closed by due_at / due") count the task as due and not closed on time.
- On 663f306 an assignee who cancelled an overdue task cleared the alert and took the task out of both counts. Now only those who may approve it can.
- Test 25 shows this with the rule's own condition: T1 counts as overdue before the attempt (1). After the Employee's refused cancel it is still 1. After the TL's cancel with a reason it is 0.

### R2-L1: a task's reviewer must be someone who may approve the assignee's tasks (`can_write_task`, `private.can_be_task_reviewer`)

A reviewer that is set on insert, or when the reviewer, assignee, department or brand changes, must pass `private.can_be_task_reviewer(reviewer, assignee, department, brand)`. The person must not be the assignee, must have access (`auth_hooks.person_has_access`), and must be one of:
- the Business Head (docs/04 §3 Tasks and projects RW);
- a DMH, OH or Team Lead above the assignee in the manager chain (S W; at most 6 levels, as `in_line_of`);
- the Team Lead who leads the task's department (`departments.lead_person_id`; docs/04 §1 "own department's people, tasks");
- the Account Manager of the task's brand (`brands.account_manager_id`; docs/02 F8 "the AM on their brands").

So the Founder (R), the Head of Sales (S), the read roles and the roles with no access are never named, and nobody names an arbitrary person. A stored reviewer is not re-judged while those four columns stay the same, so the seeded tasks that name the Head of Sales keep working as they are.

### R2-M2: performance reviews (`performance_reviews_insert`, `can_write_performance_review`, `guard_performance_reviews`)

- **Insert.** Only as `draft`, with `completed_at` null. The check goes through `can_write_performance_review(null, …)`, so it keeps P1-T04's HR-only rules: never a review of itself, and the reviewer is never the person.
- **Reviewer.** A reviewer that is set (insert) or changed must pass `private.can_be_performance_reviewer(reviewer, person)`:
  - the reviewer is above the person in the manager chain (spec: `reviewer_id` is "Manager"; F19 "the manager adds a score");
  - the reviewer's role is one docs/04 §3 gives the Performance reviews row in scope: DMH (S), Head of Sales (S), Team Lead (S W) or HR (RW);
  - it must have access.
  - So HR names itself only for its own reports (Talent in the seed). There HR is the person's manager, which is where docs/04 and the spec make HR the reviewer.
  - The Founder and the Business Head (R) are never named, nor the Operations Head (docs/04 §3 "—").
- **Status** (guard). The stored reviewer alone moves a review draft → submitted and submitted → draft. Only the person reviewed moves it submitted → acknowledged, with nothing else changed, as in P1-T04. Nobody else sets `acknowledged`, nothing leaves `acknowledged`, and a null status is refused. So there is no insert as acknowledged and no draft → acknowledged, and HR no longer submits in the reviewer's place.
- **Frozen after submission** (guard, every caller): person, reviewer, cycle, `due_on`, `kpi_snapshot` and `completed_at`. Score, strengths and improvements stay the stored reviewer's, as in P1-T04 round 2.
- **Acknowledged is final.** No signed-in caller changes an acknowledged review, so the acknowledgement covers exactly what the person saw.
- **Before submission** the stored reviewer, a Team Lead above the person and HR keep their edits: score and comments, the due date, and HR re-pointing the reviewer to a valid one. All three are tested.

### R2-L2: handoffs (`can_write_handoff`)

- A request is filed with status exactly `requested`. A null status is refused, and accepted or declined were already refused.
- A receiving-side act is any status change, or any change of `accepted_by` or `accepted_at`. It needs all of these:
  - the move is requested → accepted, requested → declined, accepted → done, or the status is unchanged. So the requester never records done, and done never skips acceptance;
  - both departments are unchanged in the same write. The receiving side is judged on the **stored** `to_department_id`;
  - the caller is not the requester;
  - the requester has no running delegation to the caller (`delegated_to_me(old.requested_by)`, any cover);
  - `accepted_by`, if it changes, becomes the caller;
  - the caller is on the receiving side: the Business Head, a Team Lead whose departments include the stored to-department, or the DMH, OH or a Team Lead overseeing it.
- The departments change only while the stored handoff is still `requested`. An accepted, declined or done handoff is not moved to a department that never took it. The Operations Head still re-points requested handoffs (Q-35).

## Rules chosen where the docs are silent (the narrower rule each time)

1. **Who cancels a task.** Those who may approve it: scope writers and the reviewer, never the assignee. The creator cancels only when it is not the assignee and holds a writer rule. `assigned_by` alone gives nothing.
2. **The assignee also cannot un-cancel** a task. This is the same terminal-state rule in the other direction.
3. **Task reviewer.** BH; a DMH, OH or TL above the assignee; the TL leading the department; the brand's AM. Not the Founder, not the Head of Sales, not the OH through grants alone (grants give writing scope, not a post over the person), and not a unit head who is not above the assignee.
4. **Performance reviewer.** Above the person, role DMH, Head of Sales, TL or HR. The Operations Head is left out (docs/04 §3 gives it no access to reviews), and so are the Founder and the BH (R).
   - Gap for the coordinator: the BH and the Founder are the only managers of the DMH, OH, Head of Sales, HR, Finance and Admin, so no review of those six can be created by a signed-in user until docs/04 names their reviewer.
5. **HR no longer submits or reopens** a review. Only the stored reviewer does (docs/02 F19: the manager scores and submits). A Team Lead above the person still edits a draft but does not submit it unless it is the stored reviewer.
6. **An acknowledged review is final** for every signed-in caller, the reviewer included.
7. **Handoff delegate rule.** Any running delegation from the requester makes the delegate ineligible, whatever the cover, and **without** M-1's Founder and Business Head exemption. The Founder never receives handoffs anyway, and the BH is blocked only while it holds the requester's delegation.
8. **Handoff departments** change only while the handoff is still requested, and never in the same write as a receiving-side act.

## Changed expectations in existing tests

| Test | Old | New | Why |
|---|---|---|---|
| `20_management` #24, PR2 (exec's submitted review, reviewer HoS) `status = 'acknowledged'` | `0 0 0 0 1 1 0 0 0 0 42501 0 0 0` | `0 0 0 0 42501 1 0 0 0 0 42501 0 0 0` | R2-M2 (H27): the stored reviewer (HoS) may no longer acknowledge; only the person reviewed (exec) does. |
| `24_security_r2` #67, HO1 accept matrix | `0 1 1 42501 0 0 0 0 42501 0 0 0 0 0` | `0 1 42501 42501 0 0 0 0 42501 0 0 0 0 0` | R2-L2: in 24's fixture the TL (HO1's requester) has a running approvals delegation to the DMH (`24b…002`), so the DMH no longer accepts the TL's handoff. |
| `24_security_r2` #68, "tl2 accepts HO1" | `1` | `42501` | R2-L2: the TL also delegates to tl2 in 24's fixture (`24b…001`), so tl2 cannot accept the TL's HO1 while it runs. `25_workflow_integrity` shows tl2 accepting and completing a TL handoff with no delegation (HA). |

Only the expectations and their descriptions changed. The statements and fixtures are as they were. No other existing assertion changed: the full suite is green with these three edits (output below).

## Commands run and real output

### Reset from `p1-t04m` (start of each lock period)

```
$ bash $S/dblock.sh run <t> supabase db reset          (last lines; reset_final.1.out)
Applying migration 20261222173754_05b_hardening.sql...
Applying migration 20261222225748_03c_workflow_integrity.sql...
Finished supabase db reset on branch p1-t04m.
```

### Full suite on a clean reset (final pass, final files)

The file hashes at this pass (`sha1sum`) are:

```
e1d371713c281ea1902e2096850e8191ec1520e4 *supabase/migrations/20261222225748_03c_workflow_integrity.sql
4eda066885f7aa5e2d5e3c2357c0b285f91d4e31 *supabase/tests/rls/25_workflow_integrity.test.sql
914010b21e9bca05fd80b216d831dbe7025bb493 *supabase/tests/rls/20_management.test.sql
dab3b315647c0eb646c6418072552585e0560bb4 *supabase/tests/rls/24_security_r2.test.sql
```

```
$ bash $S/dblock.sh run <t> supabase test db            (every file line ends "ok"; the rest verbatim)
start 23:25:34Z
Target: local stack (127.0.0.1:54322)
All tests successful.
Files=30, Tests=3957, 368 wallclock secs ( 0.60 usr  0.17 sys +  0.58 cusr  0.63 csys =  1.98 CPU)
Result: PASS
exit 0 end 23:31:45Z
```

P1-T04 had 3877 tests in 29 files. This run has 3957 in 30: the 80 of `25_workflow_integrity` are new, and nothing was removed.

The first full run (23:08Z) had an earlier draft of the migration, which still listed the Operations Head as a performance reviewer, and none of the test edits. It failed exactly the three pinned expectations listed under "Changed expectations". It ran 3956 tests because test 25 had 79 then; the handoff done matrix came later. A second run (23:19Z, with the three edits and the current code) passed `Files=30, Tests=3957`. The final run above repeats it on the final files.

```
# Failed test 24: "performance_reviews update (PR2, submitted): the reviewer and the employee acknowledging; HR no longer changes the status after submission (round 2, M-3)"
#         have: founder 0 | bh 0 | dmh 0 | oh 0 | hos 42501 | exec 1 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0
#         want: founder 0 | bh 0 | dmh 0 | oh 0 | hos 1 | exec 1 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0
# Failed test 67: "M-2 (W1): HO1 accepted by the receiving side; not the requester (TL), not the OH"
#         have: founder 0 | bh 1 | dmh 42501 | oh 42501 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
#         want: founder 0 | bh 1 | dmh 1 | oh 42501 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
# Failed test 68: "M-2 control: tl2, the receiving Team Lead, accepts HO1"
#         have: 42501
#         want: 1
/Users/ADMIN/Downloads/admin_panel-p1-t04m/supabase/tests/rls/20_management.test.sql        (Wstat: 0 Tests: 30 Failed: 1)
  Failed test:  24
/Users/ADMIN/Downloads/admin_panel-p1-t04m/supabase/tests/rls/24_security_r2.test.sql       (Wstat: 0 Tests: 114 Failed: 2)
  Failed tests:  67-68
Files=30, Tests=3956, 257 wallclock secs ( 0.68 usr  0.12 sys +  0.57 cusr  0.68 csys =  2.05 CPU)
Result: FAIL
```

### Control: the new test file on the code without the new migration

`supabase db reset --last 1` skips the last local migration (`03c_workflow_integrity`), which leaves the `supabase/` tree of 6ba1189 = 663f306. The reset log has no `03c` line (`03c applied: 0`).

```
$ bash $S/dblock.sh run <t> supabase db reset --last 1
$ bash $S/dblock.sh run <t> supabase test db supabase/tests/rls/25_workflow_integrity.test.sql
Test Summary Report
-------------------
/Users/ADMIN/Downloads/admin_panel-p1-t04m/supabase/tests/rls/25_workflow_integrity.test.sql (Wstat: 0 Tests: 80 Failed: 46)
  Failed tests:  2-5, 8-9, 12, 14-15, 17-20, 24-34, 36-40
                48-50, 53-54, 56-58, 60, 63, 68, 70, 72
                74, 76-77, 80
Files=1, Tests=80,  1 wallclock secs ( 0.04 usr  0.02 sys +  0.02 cusr  0.01 csys =  0.09 CPU)
Result: FAIL
```

46 of 80 fail. Their names:

```
# Failed test 2: "R2-M1 (E03): T1 cancelled by those who may approve it (BH, DMH, TL); never by its assignee"
# Failed test 3: "R2-M1: nor through an upsert"
# Failed test 4: "R2-M1 (E11): nobody files their own task already cancelled"
# Failed test 5: "R2-M1: the TL cannot cancel T3, assigned to them, although they lead its department"
# Failed test 8: "R2-M1 (REST 70): the Employee's cancel of T1 is refused"
# Failed test 9: "R2-M1 after the attempt: T1 is still overdue (the alert and EMP-01 still count it)"
# Failed test 12: "R2-M1: the assignee cannot bring the cancelled T1 back either"
# Failed test 14: "R2-L1 (E17a, REST b16): an own task names as reviewer only the BH, the DMH or the TL (above the Employee); not the Sales executive or anyone else"
# Failed test 15: "R2-L1: nor tl2, a Team Lead who neither leads social media nor is above the Employee"
# Failed test 17: "R2-L1: the AM's b1 task for the Employee names the BH, the DMH, the AM (b1) or the TL; nobody else"
# Failed test 18: "R2-L1: a writer changing T2's reviewer names only someone who may approve the Employee's tasks; never the Employee"
# Failed test 19: "R2-L1: the Business Head cannot name Finance either (nobody names an arbitrary person)"
# Failed test 20: "R2-L1: handing T2 to its reviewer (the TL) would make them review their own work: refused"
# Failed test 24: "R2-M2 (H25, REST b22): HR cannot insert a review already acknowledged"
# Failed test 25: "R2-M2: nor one already submitted"
# Failed test 26: "R2-M2: nor a draft that already has a completion time"
# Failed test 27: "R2-M2: the Employee's review names the DMH or the TL as reviewer; never HR, an outsider or the person"
# Failed test 28: "R2-M2: Talent's review names HR, Talent's manager; nobody else"
# Failed test 29: "R2-M2 (H26, REST b23): HR cannot move the draft P1 straight to acknowledged"
# Failed test 30: "R2-M2 (H27): nor the stored reviewer (TL)"
# Failed test 31: "R2-M2 (H28a): HR cannot name itself reviewer of the Employee's draft and submit it"
# Failed test 32: "R2-M2: nor name itself reviewer alone"
# Failed test 33: "R2-M2: HR cannot submit P1 in the reviewer's place"
# Failed test 34: "R2-M2: nor hand P1 to the Business Head (above the Employee, but R only)"
# Failed test 36: "R2-M2 (H17, REST 93): HR cannot rewrite the KPI snapshot of the submitted P2"
# Failed test 37: "R2-M2 (H18, REST b26): nor its due date and completion time"
# Failed test 38: "R2-M2: nor does the stored reviewer change the KPI snapshot after submission"
# Failed test 39: "R2-M2: nor its due date"
# Failed test 40: "R2-M2: P2 is acknowledged only by the Employee; not by its reviewer or HR"
# Failed test 48: "R2-M2: after acknowledgement the reviewer cannot change the score"
# Failed test 49: "R2-M2: nor take it back to draft"
# Failed test 50: "R2-M2: nor does HR change its due date"
# Failed test 53: "R2-L2 (G05, REST b21): the requester (TL) cannot mark HB done straight from requested"
# Failed test 54: "R2-L2: nor mark the accepted HD done"
# Failed test 56: "R2-L2: done comes only after acceptance, even for the receiving Team Lead (tl2)"
# Failed test 57: "R2-L2 (G11): the OH cannot re-point HB to Studio and accept it in the same write"
# Failed test 58: "R2-L2: nor the Business Head (re-point and accept in one write)"
# Failed test 60: "R2-L2: an accepted handoff (HD) is not moved to a department that never took it"
# Failed test 63: "R2-L2: the accepted HD is recorded done by its receiving side only; not the requester (TL), not the OH"
# Failed test 68: "R2-L2 (G16a): the requester's delegate (tl2) cannot accept HC"
# Failed test 70: "R2-L2: while the TL's delegation runs, tl2 does not accept the TL's HB either, although it leads performance ads"
# Failed test 72: "R2-L2: a delegation of any cover makes the delegate ineligible, the Business Head included"
# Failed test 74: "R2-L2: a handoff is filed as requested, never with an empty status"
# Failed test 76: "the 3 new private building blocks: definer, stable, search_path = public, pg_temp; nobody may execute them"
# Failed test 77: "authenticated cannot call them directly (they run inside can_write_task and can_write_performance_review)"
# Failed test 80: "performance_reviews_insert: a draft, not completed, through can_write_performance_review"
```

The 34 that pass on the control are:
- the legitimate flows and controls: TL, BH and DMH cancel; the assignee still works their own task; the AM named on b1; the BH re-assigns with a valid reviewer; the reviewer approves; HR re-points a draft; the reviewer drafts and submits, and after submission edits the score; the subject acknowledges; HR scores and submits its report's review; the OH re-points a requested handoff; tl2 declines; tl2 accepts and completes; the DMH and the BH accept; the TL files a handoff;
- the cases marked "unchanged" that P1-T04 already refused: E08, G04, the subject taking an acknowledgement back, sending HD back to requested, and the accept matrix;
- the roles check and two shape checks of the replaced objects, which already existed.

The full database was reset afterwards (`final: linked=0 people=14 w25 tasks=0 handoffs=0 perf_reviews=0 delegations=0`).

### REST, the main attacks and the legitimate flows

Scripts: `scratchpad\p1t04m\run_rest.sh`, which runs reset, committed fixtures (`rest_fixtures.sql`), probes (`rest_t04m.sh`), post-state (`rest_post.sql`), and a reset again. The probes are in the style of the reviewer's `rest_r2b.sh`. Tokens are minted with its `mint.cjs` from the local JWT secret, and only lengths are printed. Responses are cut at 175 characters.

With 03c (final pass, `rest_final.out`):

```
secret loaded: length 55; anon key length 153
departments: social_media 36 chars, performance_ads 36 chars, studio 36 chars
== R2-M1: the assignee never cancels their own task (P1-T04 REST 70) ==
  1 emp PATCH T1 (own, overdue) cancelled  [attack, want 403]              403 {"code":"42501","details":null,"hint":null,"message":"new row violates row-level security policy
  2 emp POST own task already cancelled  [attack, want 403]                403 {"code":"42501","details":null,"hint":null,"message":"new row violates row-level security policy
  3 emp GET T1 (still in progress, still overdue)                          200 [{"key":"W25-T1","status":"in_progress"}]
  4 tl PATCH T1 cancelled with a reason  [legitimate, want 200]            200 [{"key":"W25-T1","status":"cancelled","cancelled_reason":"Client paused the brief"}]
  5 emp PATCH T1 back to in_progress  [attack, want 403]                   403 {"code":"42501","details":null,"hint":null,"message":"new row violates row-level security policy
== R2-L1: a task's reviewer may approve the assignee's tasks (P1-T04 REST b16) ==
  6 emp POST own task, reviewer exec, submitted  [attack, want 403]        403 {"code":"42501","details":null,"hint":null,"message":"new row violates row-level security policy
  7 emp POST own task, reviewer tl2 (not above, not lead)  [want 403]      403 {"code":"42501","details":null,"hint":null,"message":"new row violates row-level security policy
  8 emp POST own task, reviewer tl (above)  [legitimate, want 201]         201 
== R2-M2: performance reviews (P1-T04 REST b22, b23, 93, b26) ==
  9 hr POST emp review already acknowledged  [attack, want 403]            403 {"code":"42501","details":null,"hint":null,"message":"new row violates row-level security policy
 10 hr PATCH draft P1 -> acknowledged  [attack, want 403]                  403 {"code":"42501","details":null,"hint":null,"message":"performance_reviews: only the person revie
 11 tl (reviewer) PATCH draft P1 -> acknowledged  [attack, want 403]       403 {"code":"42501","details":null,"hint":null,"message":"performance_reviews: only the person revie
 12 hr PATCH P1 reviewer = hr, submitted  [attack, want 403]               403 {"code":"42501","details":null,"hint":null,"message":"performance_reviews: only the reviewer sub
 13 hr PATCH submitted P2 kpi_snapshot  [attack, want 403]                 403 {"code":"42501","details":null,"hint":null,"message":"performance_reviews: after submission the 
 14 hr PATCH submitted P2 due_on, completed_at  [attack, want 403]         403 {"code":"42501","details":null,"hint":null,"message":"performance_reviews: after submission the 
 15 hr POST emp draft, reviewer tl  [legitimate, want 201]                 201 
 16 tl PATCH P1 score and comments  [legitimate, want 200]                 200 [{"status":"draft","score":4.0}]
 17 emp GET P1 while draft (want [])                                       200 []
 18 tl PATCH P1 submitted  [legitimate, want 200]                          200 [{"status":"submitted","score":4.0}]
 19 emp GET P1 once submitted                                              200 [{"status":"submitted","score":4.0}]
 20 emp PATCH P1 acknowledged  [legitimate, want 200]                      200 [{"status":"acknowledged","score":4.0}]
 21 tl PATCH acknowledged P1 score  [want 403: acknowledged is final]      403 {"code":"42501","details":null,"hint":null,"message":"performance_reviews: an acknowledged revie
== R2-L2: handoffs (P1-T04 REST b21, G11, G16a) ==
 22 tl (requester) PATCH HB done from requested  [attack, want 403]        403 {"code":"42501","details":null,"hint":null,"message":"new row violates row-level security policy
 23 tl (requester) PATCH accepted HD done  [attack, want 403]              403 {"code":"42501","details":null,"hint":null,"message":"new row violates row-level security policy
 24 oh PATCH HB to studio and accepted in one write  [attack, 403]         403 {"code":"42501","details":null,"hint":null,"message":"new row violates row-level security policy
 25 tl2 PATCH HA accepted  [legitimate, want 200]                          200 [{"status":"accepted","accepted_by":"a0000000-0000-4000-8000-000000000015"}]
 26 tl2 PATCH HA done  [legitimate, want 200]                              200 [{"status":"done","notes_complete":true}]
-- fixture (postgres): the TL delegates approvals to tl2 from yesterday to +5 days
delegation 25e40000-0000-4000-8000-000000000001
 27 tl2 (TL's delegate) PATCH HC accepted  [attack, want 403]              403 {"code":"42501","details":null,"hint":null,"message":"new row violates row-level security policy
 28 dmh PATCH HC accepted  [legitimate, want 200]                          200 [{"status":"accepted","accepted_by":"a0000000-0000-4000-8000-000000000003"}]
== total REST calls in this script: 28 ==
```

Post-state, as postgres, before the closing reset (`rest_post_final.out`):

```
task W25-R4 | assigned | - | reviewer 09
task W25-T1 | cancelled | Client paused the brief | reviewer 09
task W25-T2 | submitted | - | reviewer 09
task W25-T3 | in_progress | - | reviewer 03
review 2026-H2 | 10 | reviewer 09 | submitted | 3.0 | {"EMP-01": 50} | due 2026-12-31 | completed 2026-12-21
review 2027-H1 | 12 | reviewer 11 | draft | - | - | due 2027-06-30 | completed -
review 2027-H1 | 10 | reviewer 09 | acknowledged | 4.0 | - | due 2027-06-30 | completed 2026-12-22
review W25-REST | 10 | reviewer 09 | draft | - | - | due 2027-06-30 | completed -
handoff 1 | to performance_ads | done | accepted_by 15 | notes true
handoff 2 | to performance_ads | requested | accepted_by - | notes false
handoff 3 | to social_media | accepted | accepted_by 03 | notes false
handoff 4 | to performance_ads | accepted | accepted_by 15 | notes false
overdue (task_overdue condition) W25-T1: 0
```

The 0 on the last line is after the TL's legitimate cancel. Before it, REST 3 shows T1 still `in_progress` after the Employee's refused cancel.

Control, on the code without 03c (`supabase db reset --last 1`, `rest_control.out`). Every attack succeeds there, as in the reviewer's report:

```
secret loaded: length 55; anon key length 153
departments: social_media 36 chars, performance_ads 36 chars, studio 36 chars
== R2-M1: the assignee never cancels their own task (P1-T04 REST 70) ==
  1 emp PATCH T1 (own, overdue) cancelled  [attack, want 403]              200 [{"key":"W25-T1","status":"cancelled"}]
  2 emp POST own task already cancelled  [attack, want 403]                201 
  3 emp GET T1 (still in progress, still overdue)                          200 [{"key":"W25-T1","status":"cancelled"}]
  4 tl PATCH T1 cancelled with a reason  [legitimate, want 200]            200 [{"key":"W25-T1","status":"cancelled","cancelled_reason":"Client paused the brief"}]
  5 emp PATCH T1 back to in_progress  [attack, want 403]                   200 [{"key":"W25-T1","status":"in_progress"}]
== R2-L1: a task's reviewer may approve the assignee's tasks (P1-T04 REST b16) ==
  6 emp POST own task, reviewer exec, submitted  [attack, want 403]        201 
  7 emp POST own task, reviewer tl2 (not above, not lead)  [want 403]      201 
  8 emp POST own task, reviewer tl (above)  [legitimate, want 201]         201 
== R2-M2: performance reviews (P1-T04 REST b22, b23, 93, b26) ==
  9 hr POST emp review already acknowledged  [attack, want 403]            201 
 10 hr PATCH draft P1 -> acknowledged  [attack, want 403]                  200 [{"status":"acknowledged"}]
 11 tl (reviewer) PATCH draft P1 -> acknowledged  [attack, want 403]       200 [{"status":"acknowledged"}]
 12 hr PATCH P1 reviewer = hr, submitted  [attack, want 403]               403 {"code":"42501","details":null,"hint":null,"message":"performance_reviews: after submission the 
 13 hr PATCH submitted P2 kpi_snapshot  [attack, want 403]                 200 [{"status":"submitted","kpi_snapshot":{"EMP-01": 5}}]
 14 hr PATCH submitted P2 due_on, completed_at  [attack, want 403]         200 [{"status":"submitted","due_on":"2026-01-01"}]
 15 hr POST emp draft, reviewer tl  [legitimate, want 201]                 201 
 16 tl PATCH P1 score and comments  [legitimate, want 200]                 200 [{"status":"acknowledged","score":4.0}]
 17 emp GET P1 while draft (want [])                                       200 [{"status":"acknowledged"}]
 18 tl PATCH P1 submitted  [legitimate, want 200]                          200 [{"status":"submitted","score":4.0}]
 19 emp GET P1 once submitted                                              200 [{"status":"submitted","score":4.0}]
 20 emp PATCH P1 acknowledged  [legitimate, want 200]                      200 [{"status":"acknowledged","score":4.0}]
 21 tl PATCH acknowledged P1 score  [want 403: acknowledged is final]      200 [{"status":"acknowledged","score":1.0}]
== R2-L2: handoffs (P1-T04 REST b21, G11, G16a) ==
 22 tl (requester) PATCH HB done from requested  [attack, want 403]        200 [{"status":"done","accepted_by":null}]
 23 tl (requester) PATCH accepted HD done  [attack, want 403]              200 [{"status":"done"}]
 24 oh PATCH HB to studio and accepted in one write  [attack, 403]         200 [{"status":"accepted","to_department_id":"ebef8461-0db4-4433-88c7-385a1860d470"}]
 25 tl2 PATCH HA accepted  [legitimate, want 200]                          200 [{"status":"accepted","accepted_by":"a0000000-0000-4000-8000-000000000015"}]
 26 tl2 PATCH HA done  [legitimate, want 200]                              200 [{"status":"done","notes_complete":true}]
-- fixture (postgres): the TL delegates approvals to tl2 from yesterday to +5 days
delegation 25e40000-0000-4000-8000-000000000001
 27 tl2 (TL's delegate) PATCH HC accepted  [attack, want 403]              200 [{"status":"accepted"}]
 28 dmh PATCH HC accepted  [legitimate, want 200]                          200 [{"status":"accepted","accepted_by":"a0000000-0000-4000-8000-000000000003"}]
== total REST calls in this script: 28 ==
```

On the control, call 12 gives 403 only because call 10 had already made P1 acknowledged. Its post-state shows the reviewer's findings reproduced:

```
task W25-R1 | cancelled | x | reviewer -
task W25-R2 | submitted | - | reviewer 06
task W25-R3 | assigned | - | reviewer 15
task W25-R4 | assigned | - | reviewer 09
task W25-T1 | in_progress | Client paused the brief | reviewer 09
task W25-T2 | submitted | - | reviewer 09
task W25-T3 | in_progress | - | reviewer 03
review 2026-H2 | 10 | reviewer 09 | submitted | 3.0 | {"EMP-01": 5} | due 2026-01-01 | completed 2026-01-02
review 2027-H1 | 12 | reviewer 11 | draft | - | - | due 2027-06-30 | completed -
review 2027-H1 | 10 | reviewer 09 | acknowledged | 1.0 | - | due 2027-06-30 | completed 2026-12-22
review W25-REST | 10 | reviewer 09 | draft | - | - | due 2027-06-30 | completed -
review Y | 10 | reviewer 09 | acknowledged | 4.0 | - | due 2027-01-31 | completed -
handoff 1 | to performance_ads | done | accepted_by 15 | notes true
handoff 2 | to studio | accepted | accepted_by 04 | notes true
handoff 3 | to social_media | accepted | accepted_by 03 | notes false
handoff 4 | to performance_ads | done | accepted_by 15 | notes true
overdue (task_overdue condition) W25-T1: 1
```

Each runner ended with a reset and this state line: `final: linked=0 people=14 w25 tasks=0 handoffs=0 perf_reviews=0 delegations=0` (`run_rest.sh` output, both runs).

### Spec regeneration

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
$ git status --porcelain
 M supabase/tests/rls/20_management.test.sql
 M supabase/tests/rls/24_security_r2.test.sql
?? orchestration/reports/P1-T04m-build.md
?? supabase/migrations/20261222225748_03c_workflow_integrity.sql
?? supabase/tests/rls/25_workflow_integrity.test.sql
```

No generated file changed.

### Types

```
$ bash $S/dblock.sh run <t> supabase gen types typescript --local > scratchpad/p1t04m/database.gen.ts
gen exit 0
  5358 .../p1t04m/database.gen.ts
  5358 web/src/types/database.ts
$ cmp .../p1t04m/database.gen.ts web/src/types/database.ts && echo IDENTICAL
IDENTICAL
```

No signature changed, so `web/src/types/database.ts` is left as it is.

### P1-T04's migrations are untouched

```
$ git diff 663f306 -- supabase/migrations | wc -l
0
```

`03c` is untracked and new.

### Not run

`pnpm` lint, typecheck, unit and e2e were not run: this task changes no `web/` file.

## Acceptance criteria, with evidence

| Criterion | Evidence |
|---|---|
| R2-M1 refused in SQL | Test 25 #2 (matrix: emp 42501), #3 (upsert), #4 (E11 insert cancelled), #5 (TL on its own T3), #8 (kept attempt), #12 (un-cancel). All fail on the control. |
| R2-M1 refused over REST | REST 1 (PATCH cancelled → 403), 2 (POST cancelled → 403), 5 (un-cancel → 403). Control: 200, 201, 200. |
| R2-M2 refused in SQL | Test 25 #24 to #34 (insert acknowledged or submitted or completed; reviewer naming matrices; H26, H27, H28a, HR submit, BH as reviewer), #36 to #40 (H17, H18, frozen for the reviewer too, acknowledge matrix), #48 to #50 (acknowledged is final). All fail on the control. |
| R2-M2 refused over REST | REST 9 (b22 → 403), 10 (b23 → 403), 11 (H27 → 403), 12 (H28a → 403), 13 (REST 93 → 403), 14 (b26 → 403), 21 (edit after acknowledgement → 403). Control: 201, 200, 200, (403 by state), 200, 200, 200. |
| R2-L1 refused in SQL | Test 25 #14 (E17a: own task naming each user), #15 (tl2), #17 (the AM's task naming each user), #18 (a writer changing the reviewer, naming each user), #19 (BH names Finance), #20 (handing a task to its reviewer). All fail on the control. |
| R2-L1 refused over REST | REST 6 (b16 → 403), 7 (tl2 → 403). Control: 201, 201. |
| R2-L2 refused in SQL | Test 25 #53 (G05 done from requested), #54 (requester marks accepted done), #56 (done skipping acceptance), #57 and #58 (G11: re-point and accept in one write, OH and BH), #60 (moving an accepted handoff), #63 (done matrix), #68 (G16a), #70 and #72 (delegates), #74 (null status). All fail on the control. |
| R2-L2 refused over REST | REST 22 (b21 → 403), 23 (→ 403), 24 (G11 → 403), 27 (G16a → 403). Control: 200, 200, 200, 200. |
| Control fails on 663f306 | 46 of 80 fail on `db reset --last 1` (6ba1189 = 663f306 in `supabase/`). All 46 are attacks or 03c shape checks. |
| TL cancels | Test 25 #2 (TL 1), #10 and #11 (kept; overdue count 1 then 0); REST 4 → 200. |
| Reviewer drafts and submits | Test 25 #42, #44; REST 16, 18 → 200. |
| Subject acknowledges | Test 25 #46, #47; #40 (emp 1); REST 20 → 200. |
| Receiving unit accepts and completes | Test 25 #62 (BH, DMH), #65 to #67 (tl2 accepts HA, records done); #69, #71, #73; REST 25, 26, 28 → 200. |
| Full suite green | `Files=30, Tests=3957`, `Result: PASS` on a clean reset from `p1-t04m`. |
| `python spec/spec.py` leaves no diff | Output above. |
| `database.ts` regenerated if signatures change | No signature changed. The regenerated file is identical (`cmp`). |

## TODO(Q-xx) defaults used

None. There is no new `TODO(Q-xx)`. Q-35 (the Operations Head re-points handoffs) is kept, but only while the handoff is still requested.

## Anything outside the write paths

- `supabase/tests/rls/20_management.test.sql` and `supabase/tests/rls/24_security_r2.test.sql`: three expectations, listed above. They pin the behaviour this task removes, and "full suite green" needs them changed. These two files are P1-T04's, and P1-T04 is still in QA round 2. If those files change again before the merge, the three lines need carrying over.
- Scratch, not in the repository: `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\p1t04m\`. It holds the REST fixtures, probes, runner, post-state query and every output quoted here. The REST probes reuse the reviewer's `sec-p1t04r2\mint.cjs` and `jget.cjs`.

Residuals, not in this task:
- `handoffs.notes_complete` is still writable by any handoff writer. Its column rules are P1-T04b's.
- `kpi_snapshot` and `completed_at` (spec `@sys`) can still be written by the writers **before** submission. P1-T04b's submit RPC stamps them.
- `can_be_task_reviewer` is an oracle of the L-1 kind. A writer can learn whether a person is above an assignee, leads a department or manages a brand the writer already reaches by trying inserts. The facts are directory-level (manager, department lead and the AM of a brand the writer sees). The answer is a refusal with fixed text.

## Round 2

Round 2 closes the security review's findings (`orchestration/reports/P1-T04m-security.md`): M-1, L-2 and L-3, plus the due_at residual and R2-L5 for handoffs. L-1 is accepted as intended (Q-35), so it gets no change. Branch `p1-t04m` at `3d337a3`, worktree `admin_panel-p1-t04m`.
- 03c was edited in place, because P1-T04m is not merged anywhere. P1-T04's migrations are unchanged.
- Nothing is committed. No `.env` file was read. Nothing remote was used.
- Every database or API command ran through `dblock.sh run <token>`, and each lock period began with `supabase db reset` from this worktree. I never stopped or started the stack. Each REST pass ended with a reset, and the state line showed nothing left behind.
- Lock periods:
  - 00:34:26 to 00:46:36Z: test 25 and the nearby files; REST and races on round 2; the control (test 25, races and REST on a0b301d's 03c).
  - 01:01:44 to 01:11:20Z: the first full suite on a clean reset, and the types. It failed in one file, P1-T05's `qa_p1t05_probes`; see "Full suite" below.
  - 01:24:30 to 01:28:32Z: after the fix, the control again on the final test 25, then test 25, `qa_p1t05_probes`, 24, 26 and 02 on round 2's code.
  - 01:28:32 to 01:33:44Z: the final full suite on a clean reset, and the types.

### Changed files (round 2)

| File | What |
|---|---|
| `supabase/migrations/20261222225748_03c_workflow_integrity.sql` | Round 2 header. Changed in place, with the same signatures:<br>- `public.can_write_task`: the assignee side now includes approvals delegates (M-1).<br>- `public.can_write_handoff`: only an approvals delegation from the requester blocks a receiver (R2-L5 narrowed).<br>- `public.can_review` is replaced, so that on a task the assignee's approvals delegate never reviews (M-1). Its grants are restated.<br>New:<br>- `private.guard_tasks()` with trigger `guard_tasks`, BEFORE INSERT OR UPDATE on `tasks` (L-3, M-1, due_at);<br>- `private.guard_handoffs()` with trigger `guard_handoffs`, BEFORE UPDATE on `handoffs` (L-2).<br>Both guards are invoker, use `search_path = public, pg_temp`, are executable by nobody, and carry fixed-text messages. A signed-in caller with no person record is held to the assignee side's rules on tasks, and is refused on handoffs (rule 8). |
| `supabase/tests/rls/25_workflow_integrity.test.sql` | 80 to 153 assertions: 69 new (#76 to #144, in a "Round 2" section), 2 new shape checks (#149, #150), and 2 on a signed-in caller with no person record (#152, #153). 1 of round 1's expectations is flipped (#72, R2-L5). |
| `supabase/tests/rls/24_security_r2.test.sql` | 2 expectations changed (#62, #64; see the table below). |
| `supabase/tests/rls/02_policy_shape.test.sql` | The pin of every `guard_%` trigger (#14) gains `handoffs.guard_handoffs` and `tasks.guard_tasks`. This file is outside the brief's list (see "Outside the write paths"). |
| `orchestration/reports/P1-T04m-build.md` | This section. |

`26_security_r3` needed no change: 38 of 38 pass with round 2. No signature changed, so `web/src/types/database.ts` is unchanged (regenerated and compared below). The spec is unchanged.

### What was done

**M-1 (the assignee's delegate).**
- A task has an "assignee side": its stored or new assignee, **and** anyone holding a running delegation from the stored or new assignee whose `covers` include `approvals`. This is `public.delegated_to_me(x, 'approvals')`.
- `approvals` is the cover that passes decision rights. `private.department_ids` and `private.unit_ids` pass reach only for it, from a Team Lead, from the DMH or from the OH as unit head, so the same rule covers all three.
- The assignee side never does any of these:
  - cancel or un-cancel the task;
  - approve it, or close it before approval;
  - set `first_pass` or `approved_at`;
  - move `due_at`;
  - record a `reviews` row on the task.
- These rules are enforced in three places:
  - `can_write_task`, for inserts, and as a first layer on updates;
  - `guard_tasks`, on updates, against the locked row;
  - `can_review`.
- A remarks or alerts delegation does not count.

**due_at.** The assignee side never moves `due_at` (docs/04 §4: "an assignee may change `status` and `deliverable_url` but not `due_at`"). The task's approvers can move it: its scope writers and its reviewer.

**L-3 (stale stored row).**
- `guard_tasks` judges each status move against `OLD`. That is the row as this write locked it, re-read after any overlapping commit. A policy helper reads the row with the statement's snapshot instead.
- The allowed moves:
  - **Assignee side:**
    - assigned → acknowledged or in_progress;
    - acknowledged → in_progress;
    - in_progress → blocked or submitted;
    - blocked → in_progress;
    - changes_requested → in_progress;
    - approved → closed (P1-T04 round 2);
    - draft → assigned, only on a task the assignee filed for itself.
  - **Approvers** (the scope writers and the reviewer who are not on the assignee side):
    - any move from an open status (draft to changes_requested);
    - approved → closed;
    - cancelled → draft or assigned.
  - **Nobody:**
    - moves a closed task;
    - moves an approved task anywhere but closed, so an approved task never goes back to submitted;
    - moves a cancelled task straight into the later steps or an outcome.
- `closed_at` is written by the database (`now()`) on the move to closed. `reviewed_at` is written at the first review decision: the first move to approved or changes_requested while it is empty.
- A value sent with that move is replaced. Any other change to either column, by any signed-in caller, is refused (42501).
- On insert, both are derived from the filed status in the same way.

**L-2 (handoff acceptance).**
- `guard_handoffs` handles the move to accepted:
  - it writes `accepted_at = now()` and `accepted_by` = the caller;
  - naming anyone else is refused;
  - an `accepted_at` that is sent is replaced.
- At any other write, both columns are frozen, and a change is refused (42501).
- The R2-L2 status moves and the departments rule are judged there against `OLD` too.

**R2-L5 narrowed.**
- In `can_write_handoff`, the rule "never anyone the requester has a running delegation to" now applies only when the delegation covers `approvals`.
- A remarks or alerts delegation no longer stops a legitimate receiver. Round 2's REST 89 works again in that case.

**L-1.** No change, as decided (Q-35). The OH still re-points a requested handoff into its Studio unit and accepts it, but the acceptance time is now the database's.

### Rules chosen where the docs are silent (the narrower rule each time)

1. **No Founder or Business Head exemption for task delegates.** Anyone who holds the assignee's approvals delegation is on the assignee's side, even if they would otherwise approve the task. This matches round 1's handoff rule.
   - The effect: an assignee who delegates approvals to its own approver removes that approver while the delegation runs. This is what changes 24 #62 and #64.
   - The other approvers still decide: the BH, and the stored reviewer if it is not the delegate. Test 25 #92 shows this.
   - This is the R2-L5 class, for tasks. It belongs to P1-T04b's rule that a delegation does not limit approvers.
2. **The delegate rule for reviews covers tasks only**, as the brief scopes it. The same class for the owners of content items, studio items, milestones, creators and ad creatives is left to P1-T04b.
3. **Approvers keep "TL/AM: all" (docs/04 §4) between open statuses.** From an open status they may approve, close or cancel directly. This keeps P1-T04's decided controls (24 #58: "task 1 approved by its writers, never by its assignee"; 26 #22: "the TL, who assigned task 1 and is not its assignee, closes it").
   - Their outcomes are final: approved → closed only (no cancel and no reopen), and closed is final.
   - A cancelled task is re-opened only as draft or assigned, so it never goes straight back to in_progress or an outcome.
4. **The assignee moves draft → assigned only on a task it filed for itself.** It never moves a task back to draft, and never withdraws a submission or starts a review.
5. **Database-written columns.**
   - On the matching move (or insert), the database writes the value and replaces anything sent.
   - At any other write, a change is refused with 42501 and a fixed message. It is not silently ignored (docs/04 §4: the trigger "raises `insufficient_privilege` with a readable message").
   - On accept, an `accepted_by` that is sent and names someone else is refused rather than replaced, so 26's "nobody accepts naming another person" holds.
6. **Signed-in callers only.** Definer code, the service role and migrations are not bound, as with `guard_performance_reviews`. P1-T04b's transition RPCs are definer, and they set their own times.
7. **`approved_at` and `first_pass` stay hand-written by approvers.** They are frozen for the assignee side. The brief names only `closed_at` and `reviewed_at` for the database (see the residuals).
8. **A signed-in caller with no person record.**
   - No migration's policy lets such a caller write a task or a handoff; only a test-only policy reaches one.
   - On tasks, `guard_tasks` holds it to the assignee side's rules, the narrowest set. A plain edit passes, but no cancel, approval, early close or due date move.
   - On handoffs, `guard_handoffs` refuses it, because an acceptance must name a person.
   - My first draft refused it on tasks too. That broke P1-T05's audit probe (`supabase/tests/triggers/qa_p1t05_probes.test.sql`, the D-1 replay). The probe adds a test-only `using (true)` policy and updates a task title as an unlinked signed-in session, to reach the audit trigger.
   - I changed the guard, not that file, which is outside my write paths. Test 25 #152 and #153 pin the result.

### Changed expectations in existing tests (round 2)

| Test | Old | New | Why |
|---|---|---|---|
| `24_security_r2` #62, "the DMH (assigner and reviewer of task 9) approves it" | `1` | `42501` | M-1. In 24's fixture the TL, task 9's assignee, has a running approvals delegation to the DMH (`24b…002`). So the DMH is on the TL's side of task 9 (rule 1). Test 25 #85 and #88 show the DMH approving the TL's T4 with no delegation, and with a remarks and alerts delegation. |
| `24_security_r2` #64, "the DMH reviews task 9" | `1` | `42501` | M-1, for the same reason (the `can_review` delegate rule). Test 25 #89 shows the DMH reviewing T4 with a remarks and alerts delegation. |
| `25_workflow_integrity` #72 (round 1's own), the BH accepts HB while holding the TL's remarks-only delegation | `42501` | `1` | R2-L5 narrowed: a remarks-only delegation no longer blocks a receiver. |
| `02_policy_shape` #14, the pin of every `guard_%` trigger | 6 entries | 8 entries (`+handoffs.guard_handoffs`, `+tasks.guard_tasks`) | The two new guards. The pin exists to fail until a new guard is listed. |

Round 1's changed expectations stay as they were:
- 24 #67 and #68 stay: 24's TL delegations to the DMH and to tl2 cover `approvals`, so the narrowed rule still blocks them;
- 20 #24 stays.

I changed only the expectations and their descriptions; the statements and fixtures are as they were.

### Commands run and real output (round 2)

#### Test 25 and the files next to it, round 2 code (period 1)

```
$ bash $S/p1t04m-r2/files.sh <t> p1 reset supabase/tests/rls/25_workflow_integrity.test.sql
reset start 00:34:31Z
reset exit 0 03c lines 1 end 00:35:08Z
03c applied: 1
25_workflow_integrity: exit 0, 151 ok, 0 not ok, plan 1..151
$ bash $S/p1t04m-r2/files.sh <t> p1 .../24_security_r2 .../26_security_r3 .../02_policy_shape .../15_work .../03_policy_shape_t04 .../20_management
24_security_r2: exit 0, 112 ok, 2 not ok, plan 1..114
not ok 62 - M-2 control: the DMH (assigner and reviewer of task 9) approves it
#         have: 42501
#         want: 1
not ok 64 - M-2 control: the DMH reviews task 9
#         have: 42501
#         want: 1
# Looks like you failed 2 tests of 114
26_security_r3: exit 0, 38 ok, 0 not ok, plan 1..38
02_policy_shape: exit 0, 16 ok, 0 not ok, plan 1..16
15_work: exit 0, 78 ok, 0 not ok, plan 1..78
03_policy_shape_t04: exit 0, 42 ok, 0 not ok, plan 1..42
20_management: exit 0, 30 ok, 0 not ok, plan 1..30
```

`files.sh` runs a test file through psql, inside one transaction that also creates pgtap and is then rolled back.
- The 02 pin had already been updated before this run.
- The two 24 lines are the expected M-1 changes in the table above, and they were then edited.
- The full suite below runs on the final files.

#### Control: the new test 25 on 03c as at a0b301d (round 1)

```
$ git show a0b301d:supabase/migrations/20261222225748_03c_workflow_integrity.sql > supabase/migrations/20261222225748_03c_workflow_integrity.sql
  (sha1 e1d371713c28; the round 2 file was kept aside as 03c_round2.sql, sha1 41a30865b7ca)
$ bash $S/p1t04m-r2/files.sh <t> ctl reset supabase/tests/rls/25_workflow_integrity.test.sql
reset start 00:41:03Z
reset exit 0 03c lines 1 end 00:41:51Z
03c applied: 1
25_workflow_integrity: exit 3, 107 ok, 41 not ok, plan 1..151
   (stopped by an error in the shape check, see below; fixed in the test file, then run again on the same control database)
$ bash $S/p1t04m-r2/files.sh <t> ctl supabase/tests/rls/25_workflow_integrity.test.sql
25_workflow_integrity: exit 0, 108 ok, 43 not ok, plan 1..151
failing: 72 77 78 79 80 81 82 83 90 91 94 95 96 99 100 102 103 104 106 107 108 109 110 111 112 117 121 122 123 124 126 129 130 132 133 134 135 137 138 141 142 149 150
```

All 43 failures are round 2 assertions: 40 attack cases of the round 2 section, the flipped #72, and the two guard shape checks.
- Round 1's other 79 assertions pass on both.
- The 29 round 2 assertions that pass on both are the legitimate flows and controls (#76, 84 to 89, 92, 93, 97, 98, 101, 105, 113, 114, 116, 118, 120, 125, 127, 128, 131, 136, 140, 144). They also include four refusals that round 1 already held (#115, 119, 139, 143).
- The new shape check was first written with `::regprocedure` casts. On the control those casts raised an error and stopped the file at #148, so I rewrote the check as a catalog query (`pronamespace` and `proname`), which fails cleanly instead. The second run above is on the final file. Each run is one transaction that is rolled back, so the second needed no new reset.

After the control I copied the round 2 file back (sha1 `41a30865b7ca`). The next lock period began with a reset from it.

#### After the person-less fix (rule 8): the control again, then round 2 (period 3, final files)

The migration's sha1 is now `a3d83354e29d`, and test 25 has 153 assertions. `ctl2.sh` swaps in a0b301d's 03c, resets and runs test 25, then puts back round 2's 03c, resets and runs the files next to it:

```
$ bash $S/p1t04m-r2/ctl2.sh <t>
control 03c sha1 e1d371713c28
reset start 01:24:38Z
reset exit 0 03c lines 1 end 01:25:15Z
03c applied: 1
25_workflow_integrity: exit 0, 109 ok, 44 not ok, plan 1..153
  (have and want lines omitted)
72 77 78 79 80 81 82 83 90 91 94 95 96 99 100 102 103 104 106 107 108 109 110 111 112 117 121 122 123 124 126 129 130 132 133 134 135 137 138 141 142 149 150 153
round 2 03c sha1 a3d83354e29d
reset start 01:25:19Z
reset exit 0 03c lines 1 end 01:25:56Z
03c applied: 1
25_workflow_integrity: exit 0, 153 ok, 0 not ok, plan 1..153
qa_p1t05_probes: exit 0, 32 ok, 0 not ok, plan 1..32
24_security_r2: exit 0, 114 ok, 0 not ok, plan 1..114
26_security_r3: exit 0, 38 ok, 0 not ok, plan 1..38
02_policy_shape: exit 0, 16 ok, 0 not ok, plan 1..16
done 01:28:24Z
```

- The control's failures are the same 43 as before, plus #153: the person-less caller cancels and moves the due date (`have: 1 1` against the old code).
- #152, the person-less caller's plain edit, passes on both.
- After the fix, test 25 runs with the final 74 round 2 assertions; 44 of them fail on the control.
- The only change to test 25 after this run is the header comment, which records these numbers.

#### L-3: the race with two psql sessions (`race.sh`: the reviewer's race 3 and two variants)

Session A writes and holds the row lock for 4 s with `pg_sleep`, and session B starts 1 s later. Both run as `authenticated`, with the TL's (09) or the Employee's (10) claims, on the reviewer's committed fixtures. SEC-3 is the Employee's task, in progress, with the TL as reviewer.

Round 2 (`race_r2.out`; the BEGIN, SET, claims and blank lines are dropped, and lines are cut at 200 characters):
```
SEC-3 now: in_progress, reviewed_at empty
-- race 3 (reviewer's): A = TL cancels the Employee's SEC-3 (legit); B = the Employee moves SEC-3 to in_progress at the same time
   A: A as authenticated 09
   A: UPDATE 1
   A: A holds the row lock
   A: COMMIT
   A: A committed
   B: B as authenticated 10
   B: ERROR:  tasks: the assignee, or whoever holds their approvals delegation, moves a task only through the work steps; approving, closing before approval and cancelling are for its approvers (docs/
   B: CONTEXT:  PL/pgSQL function private.guard_tasks() line 32 at RAISE
   B: ROLLBACK
SEC-3 now: cancelled, reviewed_at empty
SEC-3 now: in_progress, reviewed_at empty
-- race 3b: A = TL approves SEC-3; B = the Employee moves SEC-3 to blocked at the same time (allowed from in_progress, not from approved)
   B: B as authenticated 10
   B: ERROR:  tasks: the assignee, or whoever holds their approvals delegation, moves a task only through the work steps; approving, closing before approval and cancelling are for its approvers (docs/
   B: CONTEXT:  PL/pgSQL function private.guard_tasks() line 32 at RAISE
   B: ROLLBACK
   A: A as authenticated 09
   A: UPDATE 1
   A: A holds the row lock
   A: COMMIT
   A: A committed
SEC-3 now: approved, reviewed_at set
SEC-3 now: in_progress, reviewed_at empty
-- race 3c (control, both legit): A = the Employee submits SEC-3; B = TL approves SEC-3 after it
   A: A as authenticated 10
   A: UPDATE 1
   A: A holds the row lock
   A: COMMIT
   A: A committed
   B: B as authenticated 09
   B: UPDATE 1
   B: COMMIT
SEC-3 now: approved, reviewed_at set
SEC-3 now: in_progress, reviewed_at empty
```

- In race 3, B is judged against A's committed row (cancelled), not against its stale snapshot (in progress), so the cancel stands.
- In race 3b, B's move to blocked is one that in_progress allows and approved does not. Its refusal shows that B was judged against the approved row. A's lines print after B's because A's output is flushed when its background pipe ends.
- Between races, `reset_sec3` (as postgres) puts SEC-3 back in progress; that is the `SEC-3 now: in_progress` line after each race.

The same races on a0b301d's 03c (`race_ctl.out`, filtered the same way):
```
SEC-3 now: in_progress, reviewed_at empty
-- race 3 (reviewer's): A = TL cancels the Employee's SEC-3 (legit); B = the Employee moves SEC-3 to in_progress at the same time
   A: A as authenticated 09
   A: UPDATE 1
   A: A holds the row lock
   A: COMMIT
   A: A committed
   B: B as authenticated 10
   B: UPDATE 1
   B: COMMIT
SEC-3 now: in_progress, reviewed_at empty
SEC-3 now: in_progress, reviewed_at empty
-- race 3b: A = TL approves SEC-3; B = the Employee moves SEC-3 to blocked at the same time (allowed from in_progress, not from approved)
   A: A as authenticated 09
   A: UPDATE 1
   A: A holds the row lock
   A: COMMIT
   A: A committed
   B: B as authenticated 10
   B: ERROR:  new row violates row-level security policy for table "tasks"
   B: ROLLBACK
SEC-3 now: approved, reviewed_at empty
SEC-3 now: in_progress, reviewed_at empty
-- race 3c (control, both legit): A = the Employee submits SEC-3; B = TL approves SEC-3 after it
   A: A as authenticated 10
   A: UPDATE 1
   A: A holds the row lock
   A: COMMIT
   A: A committed
   B: B as authenticated 09
   B: UPDATE 1
   B: COMMIT
SEC-3 now: approved, reviewed_at empty
SEC-3 now: in_progress, reviewed_at empty
```

Race 3 reproduces L-3 on the old code: the Employee's write undoes the TL's cancel. Race 3b happens to be refused there, because the stale `approved_at` made the policy stricter. The stale check is safe only some of the time.

#### REST replay (`rest_r2.sh`, 31 calls, on the reviewer's committed fixtures; the same script on a0b301d's 03c in the last column)

The races and the REST replay ran in period 1, on the migration before rule 8 (sha1 `41a30865b7ca`). Rule 8 changes only the branch for a caller with no person record. No call here takes that branch: every token belongs to a linked person.

```
$ bash $S/p1t04m-r2/run_rest.sh <t> r2
HEAD 3d337a3 p1-t04m 03c sha1 41a30865b7ca start 00:38:40Z
OK
== reset r2a 00:38:41Z
reset r2a exit 0 03c lines 1
03c applied: 1, guard_tasks triggers: 1
fixtures exit 0, errors 0
  7 |   2 |      3 |        611
== races 00:39:25Z
race exit 0
== rest 00:39:43Z
rest exit 0
== reset r2b 00:39:57Z
reset r2b exit 0 03c lines 1
03c applied: 1, guard_tasks triggers: 1
final: linked=0 people=14 tasks=40 handoffs=0 delegations=0 reviews=0
== done 00:40:47Z
$ bash $S/p1t04m-r2/run_rest.sh <t> ctl      (a0b301d's 03c)
HEAD 3d337a3 p1-t04m 03c sha1 e1d371713c28 start 00:42:20Z
== reset ctla 00:42:20Z
reset ctla exit 0 03c lines 1
fixtures exit 0, errors 0
race exit 0
rest exit 0
== reset ctlb 00:44:11Z
reset ctlb exit 0 03c lines 1
final: linked=0 people=14 tasks=40 handoffs=0 delegations=0 reviews=0
(the control's output was filtered through grep, so its other lines are not shown)
$ head -2 rest_r2.out
secret loaded: length 55; anon key length 153
now (UTC) 2026-12-23T00:39:47Z
```

The secret and key are never printed; only their lengths are.

| # | Call (reviewer's number) | Round 2 | a0b301d |
|---|---|---|---|
| 1 | [REST 9]  tl2 PATCH SEC-1 approved, no delegation  [control, want 200 []] | 200 [] | 200 |
| 2 | [REST 10] tl POST delegation to tl2 {approvals}  [want 201] | 201 [{"id":"de1e0000-0000-4000-8000-0000000000f1"}] | 201 |
| 3 | [REST 11] tl2 PATCH SEC-1 cancelled  [want 403] | 403 message: tasks: the assignee, or whoever holds their approvals delegation, moves a task only through the | 200 |
| 4 | [REST 12] tl2 PATCH SEC-1 approved, first_pass  [want 403] | 403 message: tasks: the assignee, or whoever holds their approvals delegation, moves a task only through the | 200 |
| 5 | [M1-19e]  tl2 POST approved review of SEC-1  [want 403] | 403 message: new row violates row-level security policy for table \ | 201 |
| 6 | [M1-19g]  tl2 PATCH SEC-1 due_at +7 days  [want 403] | 403 message: tasks: the assignee, or whoever holds their approvals delegation, does not move the due date (d | 200 |
| 7 | [M1-19f]  tl2 PATCH the Employee's SEC-4 cancelled (cover)  [want 200] | 200 [{"key":"SEC-4","status":"cancelled"}] | 200 |
| 8 | dmh (stored reviewer) PATCH SEC-1 approved  [want 200] | 200 [{"key":"SEC-1","status":"approved","first_pass":true}] | 200 |
| 9 | [REST 13] tl PATCH own approved SEC-1 back to submitted  [want 403] | 403 message: tasks: the assignee, or whoever holds their approvals delegation, moves a task only through the | 200 |
| 10 | tl GET SEC-1 (approved, reviewed_at by the database) | 200 [{"key":"SEC-1","status":"approved","first_pass":true,"reviewed_at":"2026-12-23T00:39:49.643098+00:00"}] | 200 |
| 11 | [REST 123] tl PATCH the delegation ended | 200 [{"id":"de1e0000-0000-4000-8000-0000000000f1","ends_on":"2026-12-21"}] | 200 |
| 12 | [REST 145] emp PATCH SEC-3 due_at +7 days  [want 403] | 403 message: tasks: the assignee, or whoever holds their approvals delegation, does not move the due date (d | 200 |
| 13 | emp GET SEC-3 (due date unchanged) | 200 [{"key":"SEC-3","status":"in_progress","due_at":"2026-12-21T00:39:24.626568+00:00"}] | 200 |
| 14 | tl (approver) PATCH SEC-3 due_at +7 days  [want 200] | 200 [{"key":"SEC-3","due_at":"2026-12-30T00:39:51+00:00"}] | 200 |
| 15 | emp PATCH SEC-3 closed_at backdated  [want 403] | 403 message: tasks: closed_at is set by the database when the task is closed | 200 |
| 16 | [REST 125] oh PATCH H1 to studio (Q-35, while requested)  [want 200] | 200 [{"status":"requested","to_department_id":"a3a733ee-c88f-4401-b17a-e68876c441d3"}] | 200 |
| 17 | [REST 126] oh PATCH H1 accepted, accepted_at 5 days ago  [want now()] | 200 [{"status":"accepted","accepted_by":"…04","accepted_at":"2026-12-23T00:39:52.663594+00:00"}] | 200 |
| 18 | [REST 129] oh PATCH H1 accepted_at 30 days ago  [want 403] | 403 message: handoffs: accepted_by and accepted_at are set by the database when the handoff is accepted | 200 |
| 19 | [Q-14h]   bh PATCH H1 accepted_by = bh  [want 403] | 403 message: handoffs: accepted_by and accepted_at are set by the database when the handoff is accepted | 200 |
| 20 | [REST 131] oh PATCH H1 done  [want 200] | 200 [{"status":"done","accepted_by":"…04","accepted_at":"2026-12-23T00:39:52.663594+00:00"}] | 200 |
| 21 | tl POST handoff H2 social -> performance ads  [want 201] | 201 [{"id":"4f000000-0000-4000-8000-0000000000e1","status":"requested"}] | 201 |
| 22 | tl POST handoff H3 social -> performance ads  [want 201] | 201 [{"id":"4f000000-0000-4000-8000-0000000000e2","status":"requested"}] | 201 |
| 23 | [REST 55, narrow] tl POST delegation to tl2 {remarks}  [want 201] | 201 [{"id":"de1e0000-0000-4000-8000-0000000000f2","covers":["remarks"]}] | 201 |
| 24 | [REST 89] tl2 PATCH H2 accepted (receiving TL, remarks delegate) [want 200] | 200 [{"status":"accepted","accepted_by":"…15","accepted_at":"2026-12-23T00:39:54.682624+00:00"}] | 403 |
| 25 | [Q-15b]   dmh PATCH H2 accepted_by = dmh, accepted_at -3 days  [want 403] | 403 message: handoffs: accepted_by and accepted_at are set by the database when the handoff is accepted | 200 |
| 26 | tl2 PATCH H2 done  [want 200] | 200 [{"status":"done","accepted_by":"…15"}] | 403 |
| 27 | tl PATCH delegation f2 (remarks) ended | 200 [{"id":"de1e0000-0000-4000-8000-0000000000f2"}] | 200 |
| 28 | [REST 55] tl POST delegation to tl2 {approvals}  [want 201] | 201 [{"id":"de1e0000-0000-4000-8000-0000000000f3","covers":["approvals"]}] | 201 |
| 29 | [REST 89, approvals] tl2 PATCH H3 accepted  [want 403, by design] | 403 message: new row violates row-level security policy for table \ | 403 |
| 30 | tl PATCH delegation f3 ended | 200 [{"id":"de1e0000-0000-4000-8000-0000000000f3"}] | 200 |
| 31 | tl2 PATCH H3 accepted, no delegation  [want 200] | 200 [{"status":"accepted","accepted_by":"…15"}] | 200 |

`…` stands for `a0000000-0000-4000-8000-0000000000`. After the round 2 REST pass, before the final reset, the state was:

```
state: H1 done accepted_by 04 accepted_at=created_day true
state: SEC-1 approved reviewed_at set true; SEC-3 due in future true
```

On a0b301d it was:

```
state: H1 done accepted_by 02 accepted_at=created_day false
state: SEC-1 submitted reviewed_at set false; SEC-3 due in future true
```

On the old code, the BH had claimed H1's acceptance, with the acceptance backdated 30 days. The TL had moved its approved SEC-1 back to submitted.

- REST 11, 12, 129, 145, the review call, the due_at call and the closed_at call give 403 on round 2.
- REST 126 returns the database's `accepted_at` (`2026-12-23T00:39:52.663594+00:00`, the time of the call). On a0b301d the same call kept the sent value, `2026-12-18T00:43:57+00:00`, 5 days back. REST 125 and 131 are L-1, accepted (200).
- REST 89 gives 200 in the matching case (a remarks-only delegation; it was 403 on the old code). With an approvals delegation it gives 403, by design.

#### Full suite on a clean reset (periods 2 and 4)

First run (period 2, before rule 8; migration sha1 `41a30865b7ca`):

```
$ bash $S/p1t04m-r2/full.sh <t>        (reset, then supabase test db; lines ending "ok" are dropped, the rest verbatim)
HEAD 3d337a3 p1-t04m 03c sha1 41a30865b7ca start 01:01:52Z
OK
reset exit 0 03c lines 1 end 01:02:30Z
start 01:02:30Z
Target: local stack (127.0.0.1:54322)
psql:/Users/ADMIN/Downloads/admin_panel-p1-t04m/supabase/tests/triggers/qa_p1t05_probes.test.sql:25: ERROR:  tasks: only a signed-in person changes a task
CONTEXT:  PL/pgSQL function private.guard_tasks() line 17 at RAISE
/Users/ADMIN/Downloads/admin_panel-p1-t04m/supabase/tests/triggers/qa_p1t05_probes.test.sql ... 
Dubious, test returned 3 (wstat 768, 0x300)
Failed 32/32 subtests 

Test Summary Report
-------------------
/Users/ADMIN/Downloads/admin_panel-p1-t04m/supabase/tests/triggers/qa_p1t05_probes.test.sql (Wstat: 768 (exited 3) Tests: 0 Failed: 0)
  Non-zero exit status: 3
  Parse errors: Bad plan.  You planned 32 tests but ran 0.
Files=31, Tests=4034, 520 wallclock secs ( 0.66 usr  0.14 sys +  0.61 cusr  0.66 csys =  2.07 CPU)
Result: FAIL
error running container: exit 1
exit 1 end 01:11:13Z
```

The other 30 files passed. The failure is the person-less caller of rule 8, which my first draft refused on tasks. I fixed it in the guard (rule 8) and pinned it in test 25 (#152, #153).

Final run (period 4, final files; migration sha1 `a3d83354e29d`):

```
$ bash $S/p1t04m-r2/full.sh <t>
HEAD 3d337a3 p1-t04m 03c sha1 a3d83354e29d start 01:28:37Z
OK
reset exit 0 03c lines 1 end 01:29:27Z
start 01:29:27Z
Target: local stack (127.0.0.1:54322)
All tests successful.
Files=31, Tests=4068, 240 wallclock secs ( 0.71 usr  0.16 sys +  0.61 cusr  0.68 csys =  2.16 CPU)
Result: PASS
exit 0 end 01:33:30Z
$ grep -c '\.\. ok$' full_suite.out
31
```

The count is 4068 = 3957 (round 1's suite) + 38 (`26_security_r3`, P1-T04 round 3) + 73 (test 25's new assertions). Nothing was removed.

#### Spec regeneration

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
$ git status --short          (after the final run, while this section was being written; the report has grown a few lines since)
 M orchestration/reports/P1-T04m-build.md
 M supabase/migrations/20261222225748_03c_workflow_integrity.sql
 M supabase/tests/rls/02_policy_shape.test.sql
 M supabase/tests/rls/24_security_r2.test.sql
 M supabase/tests/rls/25_workflow_integrity.test.sql
$ git diff --stat 3d337a3 | tail -1
 5 files changed, 1111 insertions(+), 14 deletions(-)
```

No file under `spec/`, `supabase/seed/` or `web/` changed.

#### Types

```
$ bash $S/dblock.sh run <t> supabase gen types typescript --local > scratchpad/p1t04m-r2/database.gen.ts     (in full.sh, period 4)
gen exit 0
  5358 .../p1t04m-r2/database.gen.ts
  5358 web/src/types/database.ts
$ cmp .../p1t04m-r2/database.gen.ts web/src/types/database.ts && echo IDENTICAL
IDENTICAL
```

No signature changed: the two new functions are trigger functions in `private`, and `can_review`, `can_write_task` and `can_write_handoff` keep theirs. So `web/src/types/database.ts` is left as it is.

### Acceptance criteria (round 2), with evidence

| Criterion | Evidence |
|---|---|
| M-1: the approvals delegate is treated as the assignee (cancel, approve, first_pass, reviews, due dates) | Test 25 #77 to #83 (the TL to tl2, including inserts for the TL and handing T5 to the TL), #90 and #91 (the DMH holding the TL's approvals delegation), #94 to #96 (the DMH's unit delegation to the TL), #99 and #100 (the OH's unit delegation to tl2). All fail on the control. REST 11 and 12 and REST calls 5 and 6 give 403 (control: 200, 200, 201, 200). |
| M-1: a remarks-only delegation does not count | #86 (no reach), #87 (the delegate works its own task), #88 and #89 (the DMH with a remarks and alerts delegation approves and reviews). |
| M-1: the delegate's legitimate cover | #84 (tl2 cancels the Employee's T5), #97 (the TL covers the DMH in SEO), #101 (tl2 covers the OH in Studio); REST call 7 gives 200. |
| due_at: the assignee cannot, the approvers can | #102 (matrix: bh 1, dmh 1, tl 1, emp 42501), #103 and #104 (still overdue). REST 145 gives 403 and the TL's call gives 200 (control: 200, 200). |
| L-3: moves judged on the stored row; approved cannot go back to submitted | #106 to #112 and #122; race 3 is closed (above). REST 13 gives 403 (control: 200). |
| L-3: closed_at and reviewed_at written by the database only | #117, #119, #121, #123, #124 and #126. REST call 15 gives 403 (control: 200). |
| L-2: accepted_at and accepted_by set on accept, frozen otherwise | #129, #130, #132 to #135, #137, #138. REST 126 returns the database's time (control: 5 days back). REST 129, Q-14h and Q-15b give 403 (control: 200, 200, 200). |
| R2-L5 narrowed; REST 89 works in the matching case | #72, #141 and #142, plus #143 (approvals still blocks) and #144. REST 89 with a remarks delegation gives 200 (control: 403); with an approvals delegation it gives 403, by design. |
| Legitimate flows | The TL cancels: round 1's #10 and #11, and #113 (re-open). The reviewer approves: #85, #92, #118, and REST call 8. The receiving unit accepts and completes: #136 and #140 (tl2, HG), round 1's #65 to #67, REST 89 and the done call (200). A remarks-only delegate acts normally: #87 to #89, #141. |
| Control fails at a0b301d | On the final file, 44 of the 74 round 2 assertions fail (period 3, above). Before rule 8 the count was 43 of 72 (period 1). |
| Full suite green | `Files=31, Tests=4068`, `Result: PASS` on a clean reset from `p1-t04m` (period 4). The first run failed in `qa_p1t05_probes` (shown above) and was fixed by rule 8. |
| `python spec/spec.py` leaves no diff | Above. |
| Types regenerated if signatures change | No signature changed. The regenerated file is identical (above). |

### Outside the write paths (round 2)

- `supabase/tests/rls/02_policy_shape.test.sql` (P1-T03's) gains two entries in its pin of `guard_%` triggers.
  - The pin is written to fail until every new guard is listed, and the brief asks for guard triggers in the P1-T04 style.
  - The other option was to name the triggers so the pin misses them. That would hide them, so I did not take it.
- `supabase/tests/rls/24_security_r2.test.sql`: the two expectations above.
- `supabase/tests/triggers/qa_p1t05_probes.test.sql` (P1-T05's) is **not** changed. My first full run failed on it, and I changed the guard instead (rule 8).
- Scratch, not in the repository: `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\p1t04m-r2\`.
  - Scripts: `files.sh`, `run_rest.sh`, `race.sh`, `rest_r2.sh`, `ctl2.sh` and `full.sh`.
  - The reviewer's fixtures and helpers, copied: `harness.sql`, `fixtures_r1.sql`, `fixtures_r2.sql`, `rest_pre_r2.tail.sql`, `mint.cjs` and `jget.cjs`.
  - Outputs: `tap_*`, `race_r2.out`, `race_ctl.out`, `rest_r2.out`, `rest_ctl.out` and `reset_*`.
  - `03c_round2.sql` and `03c_round2b.sql`, the copies of round 2's 03c (before and after rule 8) kept during the controls.

### Residuals (round 2), not in this task

- `approved_at` and `first_pass` are still written by hand by the approvers (spec `@sys`). An approver could backdate `approved_at`, which EMP-01 and TL-02 read. P1-T04b's transition RPC should stamp them, as `guard_tasks` does `closed_at`.
- The assignee still writes `acknowledged_at`, `started_at`, `submitted_at` (EMP-02), `effort` and `cancelled_reason` (M1-16f). These are P1-T04b's column rules.
- Reassign, act, reassign back (round 2's E16 class) still works for a department writer who is also the assignee. P1-T04b.
- The approvals-delegate rule for reviews covers tasks only. Content items, studio items, milestones, creators and ad creatives keep P1-T04's subject rule. P1-T04b.
- The R2-L5 class for tasks (rule 1): delegating approvals to an approver removes that approver while the delegation runs. P1-T04b's "a delegation does not limit approvers".
- `handoffs.notes_complete` and the round 1 residuals are unchanged.

## Round 3

Test only. QA round 2 (`orchestration/reports/P1-T04m-qa.md`) failed on two Low test gaps, D-1 and D-2, with no code defect. The migration `20261222225748_03c_workflow_integrity.sql` and every other SQL file are unchanged. Only `supabase/tests/rls/25_workflow_integrity.test.sql` changed, and its plan grows from 153 to 159.

### Tests added (`supabase/tests/rls/25_workflow_integrity.test.sql`)

**D-1: `completed_at` alone, after submission** (lines 351 to 364, tests #40 to #43). Each statement changes only `completed_at`, so the `due_on` and `kpi_snapshot` freezes cannot be what refuses it.

| # | Line | Statement | Want |
|---|---|---|---|
| 40 | 353 | HR sets `completed_at = now() - 90 days` on the submitted P2 | 42501 |
| 41 | 356 | The stored reviewer (TL), the same statement on P2 | 42501 |
| 42 | 359 | Control: HR, the same statement on the draft P1 | 1 |
| 43 | 362 | Control: the stored reviewer (TL), the same statement on P1 | 1 |

The controls show that the refusal on P2 comes from the after-submission freeze, not from write access. P1 is still a draft at that point in the file, because every earlier write is rolled back.

**D-2: draft to assigned by the assignee** (lines 683 to 698, tests #115 and #116). The new fixtures are inserted as postgres:
- T13: the Employee's draft in social media, filed by the TL;
- T14: the Employee's draft in social media, filed by the Employee (`assigned_by = assignee_id`).

Both have the TL as reviewer.

| # | Line | Statement | Want |
|---|---|---|---|
| 115 | 693 | The Employee moves the TL's draft T13 to assigned | 42501 |
| 116 | 696 | Control: the Employee moves its own draft T14 to assigned | 1 |

**M10c:** no 25 case was added, because 24 already kills it (below).

### Mutants (method and real output)

- **Source:** the mutants were rebuilt with the QA's `mkmut.py` from the unchanged migration, into `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\dbe-r3\mut\`. `cmp` shows M06c, M07d and M10c are byte-identical to the QA's.
- **Run:** `dbe-r3\mutrun.sh` is the QA's `mutrun.sh` with a longer timeout, and it prints every `not ok`. One psql session runs `begin`, pgtap, the mutant's `create or replace`, the marker `MUTANT_OK`, the test file and `rollback`, so each mutant is undone. `applied=1` means the marker printed.
- **Database state:** a fresh `supabase db reset` from `p1-t04m` at the start of each lock period.

Test 25, on the real code and on the three mutants (`dbe-r3\mut25.out`):

```
== BASE | 25_workflow_integrity applied=1 ok=159 fail=0 | 1..159
== M06c | 25_workflow_integrity applied=1 ok=157 fail=2 | 1..159
not ok 40 - R2-M2 (QA D-1): HR cannot change only the completion time of the submitted P2
# Failed test 40: "R2-M2 (QA D-1): HR cannot change only the completion time of the submitted P2"
#         have: 1
#         want: 42501
not ok 41 - R2-M2 (QA D-1): nor does the stored reviewer (TL)
# Failed test 41: "R2-M2 (QA D-1): nor does the stored reviewer (TL)"
#         have: 1
#         want: 42501
== M07d | 25_workflow_integrity applied=1 ok=158 fail=1 | 1..159
not ok 115 - L-3 (QA D-2): the Employee does not move the TL's draft T13 to assigned
# Failed test 115: "L-3 (QA D-2): the Employee does not move the TL's draft T13 to assigned"
#         have: 1
#         want: 42501
== M10c | 25_workflow_integrity applied=1 ok=159 fail=0 | 1..159
```

- **Before:** at db6d40c the QA measured M06c and M07d surviving 25 with `ok=153 fail=0` (QA round 2 report).
- **After:**
  - M06c is killed by #40 and #41;
  - M07d is killed by #115;
  - the controls #42, #43 and #116 pass under both mutants, so they hold for the right reason;
  - on the real code all 159 pass.
- **M10c and 25:** M10c survives 25, as the QA said. Every 25 handoff is requested by the TL, and the TL is never on the receiving side, except for HC, which 25 never has the TL accept.

Test 24 against M10c (`dbe-r3\mut24.out`):

```
== M10c | 24_security_r2 applied=1 ok=113 fail=1 | 1..114
not ok 67 - M-2 (W1): HO1 accepted by the receiving side; not the requester (TL), not the OH; not the DMH, who holds the TL's delegation (P1-T04m R2-L2)
# Failed test 67: "M-2 (W1): HO1 accepted by the receiving side; not the requester (TL), not the OH; not the DMH, who holds the TL's delegation (P1-T04m R2-L2)"
#         have: founder 0 | bh 1 | dmh 42501 | oh 42501 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
#         want: founder 0 | bh 1 | dmh 42501 | oh 42501 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
```

- 24 kills M10c at #67. The TL, HO1's requester, holds a grant on the receiving department (performance ads), so without the requester clause it accepts its own handoff (`tl 1`). The QA's reading was right, so no 25 case was added.
- On the real code 24 passes 114 of 114 in the full suite below.
- **Correction:** my first 24 run (BASE and M10c, `dbe-r3\mut24_cut_at_300s.out`) printed `ok=49 fail=0` for both. That was my runner's `timeout 300` killing psql during 24's row-by-row parity pass, before the handoff tests, not a result. I raised the bound to 900 s and reran M10c alone.

### Full suite: not completed (twice cut off by its time bound in file 24)

- **Attempt 1:** fresh reset from `p1-t04m` at 05:37Z, then `supabase test db` under `timeout 900`. Exit 124 at about 05:53Z. The 25 files up to `rls/23_platform.test.sql` all printed `ok`, and `rls/24_security_r2.test.sql` had not finished (`dbe-r3\suite_cut_at_900s.out`).
- **Attempt 2:** fresh reset at 08:23Z, then `timeout 1800`. Exit 124 at 08:58:24Z, at the same point: 25 files `ok`, the last being `rls/23_platform.test.sql`, and 24 not finished (`dbe-r3\suite.out`).
- **Not seen:** the `Files=` and `Result:` lines, so there is no `Result: PASS` for round 3. Files 24 to 33, including 25, were not reached in the suite run. The brief expects 33 files and 4138 + 6 = 4144 tests.
- **What I know about the cause:**
  - Standalone, 24 runs its whole plan in about 4.5 minutes (05:32 to 05:36Z, M10c, 113 of 114 with the one mutant kill).
  - During attempt 2, nine scratch Postgres containers belonging to other agents were running beside the stack on a 7.7 GiB machine.
  - That fits 24's row-by-row parity pass running far slower inside the suite. I did not inspect `pg_stat_activity` (the lock had passed on), so a lock wait is not ruled out.
  - 24 is unchanged in round 3, and the round 2 suite passed with it.
- **Lock waits:** about 3 h 10 min of this round went to waiting for the lock (P1-T09 build and QA, then P1-T18 QA, which retook it within seconds of each release).
- **Still needed:** one full `supabase test db` on a fresh reset from `p1-t04m` with no short bound, once load drops.

### Spec regeneration

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
```

`git status` afterwards shows no change under `spec/`.

### git status (round 3)

```
 M orchestration/reports/P1-T04m-build.md
 M supabase/tests/rls/25_workflow_integrity.test.sql
```

- Nothing is committed. LOG.md and BUILD_PLAN.md are untouched. No SQL outside the test file changed.
- Scratch, not in the repository: `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\dbe-r3\`.
  - Scripts: `mutrun.sh`, `waitlock.sh` and `fullsuite.sh`.
  - Mutants: `mut\`.
  - Outputs: `mut25.out`, `mut24.out`, `mut24_cut_at_300s.out`, `suite.out`, `suite_cut_at_900s.out` and `reset1.out` to `reset4.out`.

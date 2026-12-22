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

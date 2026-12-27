# P1-T04m QA report: workflow integrity (rounds 1 and 2)

- **Tested:** branch `p1-t04m` at `97e43a6` (round 2 build `d23b4ab`, then the merge of p1-foundation).
- **Tester:** qa-tester. I wrote my expectations from docs/04 §3 and §4, docs/02 F8, F9 and F19, the BUILD_PLAN row and the LOG decisions before I read the build report.
- **Scratch:** `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qa-p1t04m\`:
  - `harness.sql`, `matrix.sql`, `flows.sql`;
  - `rest_fix.sql`, `rest.sh`, `race.sh`;
  - `mkmut.py`, `mut\*.sql`, `mutrun.sh`;
  - outputs `*.out`.
- **Repository:** nothing edited. This report is the only file written.

## Result in one paragraph

The code does what the round 1 and round 2 criteria ask, and I found no code defect. Every gate is green:

- 4138 tests in 33 files;
- spec check with no diff;
- types identical;
- typecheck, lint and 411 unit tests.

My own matrix has 127 checks over the 14 seeded users plus a second Team Lead, and it matches my expectations with 0 mismatches. 181 flow checks pass, as do 18 REST calls and the L-3 race.

Every difference from a plain reading of docs/04 is a builder rule the LOG accepted, or a residual already routed to P1-T04b.

**FAIL, for tests only.** Two mutants survive the whole suite, and both remove a rule the task sets:

- the `completed_at` freeze after submission, an explicit R2-M2 criterion;
- the builder's rule 4, that the assignee moves draft to assigned only on a task it filed for itself.

This is the same class as P1-T04 QA round 2's D-8. The fix is test-only, in `25_workflow_integrity`.

## Paths written (G-01)

`git diff --stat 883a418 97e43a6` lists exactly 7 files:

- the 03c migration;
- tests 02, 20, 24 and 25;
- `P1-T04m-build.md` and `P1-T04m-security.md`.

No merged migration changed.

## Gates (real output)

| Gate | Command | Result |
|---|---|---|
| Reset | `supabase db reset` from the p1-t04m worktree, at the start of each lock period | exit 0. Confirmed each time: 25 migrations, the last is `20261222225748`; `guard_tasks` and `guard_handoffs` exist; `can_write_handoff` has the narrowed `delegated_to_me(old.requested_by, 'approvals')`; `can_write_task` has the approvals-delegate rule (round 2 text). |
| Full suite | `supabase test db` (02:06:39 to 02:16:27Z) | `Files=33, Tests=4138, 584 wallclock secs` / `All tests successful.` / `Result: PASS` |
| Spec | `python spec/spec.py` in a `git archive 97e43a6` copy | `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`; `git status --porcelain`: 0 lines |
| Types | `supabase gen types typescript --local`, compared with `cmp` to `web/src/types/database.ts` | `types identical` (5358 lines) |
| Web | `pnpm install --offline --frozen-lockfile`, then typecheck, lint and test, in the scratch copy | typecheck exit 0; lint exit 0; `Test Files 20 passed (20)`, `Tests 411 passed (411)` |

## 1. Matrix (14 seeded users)

- Users in order: founder, bh, dmh, oh, hos, exec, ops, am, tl, emp, hr, talent, fin, admin. `tl2` is a fictional second Team Lead who leads performance ads, created in the transaction.
- Each statement is undone. The answer is the row count or the SQLSTATE.
- **Result:** `127 checks | 0 mismatches` (`matrix.out`). A sample of raw rows is in `matrix_full.out`.

### Tasks

The fixtures are emp's tasks on b1 (assigner and reviewer TL) and the TL's tasks (reviewer DMH).

| Case | Answer (founder … admin) |
|---|---|
| emp's task: cancel; due_at; first_pass; approved_at; approve; close from in progress; back to draft | `0 1 1 0 0 0 0 1 1 42501 0 0 0 0` |
| work steps (submit, block); approved → closed | `0 1 1 0 0 0 0 1 1 1 0 0 0 0` |
| `closed_at` or `reviewed_at` by hand; approved → submitted or cancelled; cancelled → in_progress or approved; closed → anything; a closed task's `closed_at` moved or `reviewed_at` cleared | `0 42501 42501 0 0 0 0 42501 42501 42501 0 0 0 0` |
| cancelled → assigned or draft | approvers 1, emp 42501 |
| TL's own task (approve, cancel, due_at) | `0 1 1 0 0 0 0 0 42501 0 0 0 0 0` |
| emp's own draft → assigned / the TL's draft → assigned (by emp) | emp 1 / emp 42501 |
| reassign to self and cancel (or move due_at) in one write | 42501 |
| the reviewer (TL) reassigns to itself | 42501 (reviewer = assignee) |

Reviewer eligibility, naming each of the 14:

| Who names the reviewer | Answer |
|---|---|
| TL on emp's b1 task | `42501 1 1 42501 42501 42501 42501 1 1 42501 …` (BH, DMH, AM, TL only) |
| emp on its own new task, no brand | BH, DMH, TL only |
| emp on its own new task, b1 | BH, DMH, AM, TL only |
| DMH on the TL's task | BH, DMH only |

Further task cases:

- Filing one's own task as cancelled or approved: all 14 give 42501.
- The TL files a task sending `closed_at` and `reviewed_at`: both are stored null.
- Task reviews:
  - on emp's task, BH, DMH, AM and TL only;
  - on the TL's task, BH and DMH only.

### Performance reviews

| Case | Result |
|---|---|
| draft → submitted | TL only (HR 42501) |
| draft → acknowledged | TL and HR 42501 |
| submitted → acknowledged | emp only (TL and HR 42501) |
| submitted → draft | TL only |
| After submission: `kpi_snapshot`, `due_on`, `completed_at`, `cycle`, reviewer | 42501 for TL, emp and HR |
| After submission: score | TL only |
| Acknowledged: any change | 42501 |
| Insert as acknowledged or submitted, or with `completed_at` | all 14 give 42501 |
| Insert as draft (or with the status left to its default) | HR only |
| Reviewer that HR may name | emp: DMH or TL; talent: HR; AM: HoS |
| HR submits talent's draft, where HR is the reviewer | 1 |

### Handoffs

The fixtures run from social media to SEO, requested by the TL.

| Case | Result |
|---|---|
| Accept | `0 1 1 42501 0 0 0 0 42501 0 0 0 0 0` (BH, DMH; OH and the TL requester refused) |
| Accept naming someone else | refused |
| requested → done | refused |
| Re-point and accept in one write | refused |
| Re-point while requested | BH and OH only |
| `accepted_at` set while requested, backdated after acceptance, or moved on done; `accepted_by` claimed | refused |
| accepted → declined or requested; declined → accepted; done → accepted | refused |
| Insert as accepted, or with `accepted_at` | all 14 give 42501 |
| The DMH accepts sending `accepted_at` 5 days back | stored `accepted_by = dmh`, `accepted_at = now()` |
| The BH or the DMH files a handoff and then accepts it | 42501 (the BH still accepts the DMH's) |

### Delegations

| Set-up | Result |
|---|---|
| TL → tl2, approvals | On the TL's own tasks tl2 cancels, approves, moves due_at, sets first_pass and reviews: all 42501. tl2 may do the work step in_progress → submitted (1). On emp's tasks tl2 cancels, approves and reviews (TL's cover): 1. The TL still cancels and the DMH still approves. tl2 cannot accept the TL's handoff; the DMH can. |
| TL → tl2, remarks only, or alerts and remarks | tl2 reaches no tasks (0) and accepts the TL's handoff (1) |
| TL → tl2, approvals but expired | tl2 accepts (1) |
| TL → DMH, approvals | The DMH does not approve the TL's task or accept the TL's handoff (42501). The BH does both. The DMH still cancels emp's task. |
| emp → TL, approvals (emp may create it) | The TL no longer cancels emp's task (42501); the DMH does. This is the task side of R2-L5, routed to P1-T04b. |

### Differences from a plain reading of docs/04

Each is a builder rule the LOG accepted, or a residual routed to P1-T04b. None is a defect:

- Approvers move a task from any open status straight to approved, closed or cancelled (round 2 rule 3).
- Approvers still write `first_pass` and `approved_at`, even after approval (rule 7; P1-T04b).
- Anyone holding the assignee's approvals delegation is on the assignee's side, the DMH and BH included (rule 1). Delegating approvals therefore removes an approver while it runs (task side of R2-L5; P1-T04b).
- The assignee, or its delegate, may do work steps only.
- Hand-written fields still open, each listed for P1-T04b:
  - `cancelled_reason` rewrites, by the assignee too;
  - title edits on a closed task;
  - `kpi_snapshot` and the score on a draft, by HR and the reviewer;
  - `notes_complete` written by the requester.
- No reviewer can be named for the heads (Q-43, whose default is to change nothing until the reviews screen exists).

## 2. Legitimate flows end to end (kept writes)

- Four set-ups: no delegation; TL → tl2 remarks only; TL → tl2 approvals; emp → TL remarks only.
- **Result:** `181 checks`. The 21 lines the script flags are the expected refusals: `keep()` appends the error message to `42501`, and every one reads 42501. There are 0 real mismatches.

The flows:

| Flow | Steps |
|---|---|
| Task with reviewer DMH | The TL files a draft and moves it to assigned. emp acknowledges, starts and submits. The DMH moves it to under_review, records a changes_requested review and sets changes_requested (`reviewed_at` set by the database). emp resumes and resubmits. The DMH approves and records an approved review. emp closes (`closed_at` set by the database). |
| Cancel and re-open | emp's cancel is refused. The TL cancels. emp's re-open is refused. The TL re-opens as assigned with a new due date. emp acknowledges. |
| The TL's own task | The DMH approves it and the TL closes it. |
| Performance review | HR drafts. emp cannot read the draft. The TL scores and submits. emp reads and acknowledges. The TL's later edit gives 42501 (final). |
| Handoff to performance ads | The TL requests. tl2 accepts, stamped by the database. The TL's done is refused. tl2 records done. Then a second request: tl2 declines, a later accept is refused, and `accepted_*` stay empty. |
| Handoff with the TL → tl2 approvals delegation | tl2 cannot accept, so the DMH accepts and completes. |

## REST spot check and the L-3 race

- **Method:** committed fictional fixtures, then a reset afterwards. Tokens were minted from the local JWT secret, loaded into the environment and never printed (`rest.out`).
- **REST:** every call gave the expected code.
  - Refused with 403:
    - the employee cancels its task, moves `due_at`, writes `closed_at` or un-cancels;
    - the DMH, holding the TL's approvals delegation, approves the TL's task or moves its `due_at`;
    - HR inserts an acknowledged review, or names itself reviewer of emp;
    - the reviewer acknowledges;
    - HR rewrites the KPI snapshot after submission;
    - the requester records done;
    - the delegate DMH accepts;
    - the BH backdates `accepted_at` after acceptance.
  - Allowed with 200:
    - the BH approves the TL's task;
    - the TL cancels emp's task;
    - emp acknowledges;
    - the BH accepts and completes the handoff.
  - R16 sent `accepted_at` `2026-12-01`. It was stored as `2026-12-23T02:18:49+00:00`, the database's time.
- **Race (`race.sh`, two sessions):**
  - Session A, as the TL, cancels and holds the row lock for 4 s.
  - Session B, as emp, starts 1 s later and writes in_progress. It fails: `ERROR: tasks: the assignee, or whoever holds their approvals delegation, moves a task only through the work steps … CONTEXT: PL/pgSQL function private.guard_tasks()`.
  - `R3 now: cancelled`, so L-3 is closed.

## 3. Changed expectations (none weakened)

| Test | Change | Follows from |
|---|---|---|
| 20 #24 | HoS (PR2's stored reviewer) acknowledging: 1 → 42501 | R2-M2: only the subject acknowledges. It is stricter. |
| 24 #62, #64 | The DMH approving or reviewing the TL's task 9: 1 → 42501 | M-1 with no BH or DMH exemption (LOG round 2 decision). 24's fixture delegation `24b…002` covers approvals. The control moved to 25: #85, #88, #89 and #92 pass in the suite. |
| 24 #67, #68 | The DMH or tl2 accepting the TL's HO1: 1 → 42501 | R2-L2 delegate block. 24's delegations `24b…001` and `…002` cover `{approvals}`, so the narrowed rule still applies. |
| 25 #72 | The BH accepting while it holds the TL's remarks-only delegation: 42501 → 1 | Round 2 decision: only approvals delegations block. The approvals case is pinned by #68, #70 and #141 (mutants M10a and M10b are killed). It is the only round 1 assertion of 25 that changed. |
| 02 #14 | The guard pin grows from 6 to 8 entries (`handoffs.guard_handoffs`, `tasks.guard_tasks`) | The two new guards. It is stricter. |

## 4. Mutations (one change each, applied inside the test's own transaction and rolled back)

- **Method:**
  - `mkmut.py` builds 34 single-change mutants of 03c and asserts each change matched exactly once.
  - Every run prints a marker showing the mutant was applied (`applied=1`).
  - Baseline on the clean reset: 25 `ok=153`, 20 `ok=30`, 26 `ok=38`, 15 `ok=78`, qa_p1t05 `ok=32`, 02 `ok=16`, all with 0 failures.
- **Against `25_workflow_integrity`** (`mut25.out`): 27 killed, 7 survived.

Killed (the first failing test in brackets):

- **Assignee cancel, policy layer** M01a (#4, #82).
- **Approvals-delegate check:**
  - guard M02a (#81 due date);
  - policy M02b (#82);
  - `can_review` M02c (#80, #91).
- **Reviewer eligibility:**
  - any person M03a (#14);
  - the assignee as reviewer M03b (#20);
  - Founder or HoS M03c;
  - BH or Founder as performance reviewer M03d;
  - HR for anyone M03e.
- **Insert as draft** M04a (#24, #25); **`completed_at` empty on insert** M04b (#26, #151).
- **Acknowledge only by the subject** M05a (#30, #40).
- **Frozen columns:** `kpi_snapshot` M06a (#36, #38), `due_on` M06b (#39); acknowledged is final M06d (#48).
- **guard_tasks status moves on OLD:**
  - approver approved → submitted M07a (#108);
  - cancelled → in_progress M07b (#112);
  - assignee approved → submitted M07c (#106).
- **due_at** M08 (6 failures).
- **`closed_at` and `reviewed_at` by hand** M11a (#123), M11b (#124); **`closed_at` derived on insert** M11c (#126).
- **`accepted_at` stamp:** M09a (#129), frozen after accept M09b (#130, #133), `accepted_by` = the person accepting M09c (#139).
- **Narrowed delegate block:**
  - widened back to any cover M10a (#72, #141);
  - removed M10b (#68, #70).

Survived 25:

| Mutant | What it removes | Verdict |
|---|---|---|
| M01b | the guard's assignee-cancel move; `can_write_task` still refuses | Equivalent (two layers; the stale snapshot still refuses a cancel). |
| M05b | lets the subject acknowledge a draft; the policy never lets the subject touch a draft | Equivalent. |
| M08b | the guard's `first_pass` and `approved_at` check; the policy layer still refuses | Equivalent outside a race. |
| M09d | the guard's done-only-from-accepted; the policy layer still refuses | Equivalent (the stale row is stricter). |
| **M06c** | `completed_at` from the after-submission freeze | **Not caught by any test**, see D-1. My matrix catches it (PR10). |
| **M07d** | the assignee moves any draft to assigned, not only its own | **Not caught by any test**, see D-2. My matrix catches it (TK26). |
| M10c | `old.requested_by is distinct from me.id` in `can_write_handoff` | Not caught by 25. My matrix catches it (HO18, HO19: the BH or the DMH accepting its own handoff). By reading 24 (#67: the TL requester holds a grant on performance ads, HO1's receiving department), I expect 24 to catch it, but I did not run it (see "Not done"). |

**Survivors and the rest of the suite:**

- `completed_at` appears in no test file but 25 (and `schema/00_spec_columns`). 25 changes it only together with `due_on` (line 342), so M06c survives the whole suite.
- No test in 15, 24 or 26 moves a draft task, so M07d survives too.

## Defects

**D-1 (Low, test only): the R2-M2 rule "completed_at freezes at submission" is untested.**

- **Steps:** in `private.guard_performance_reviews`, drop `completed_at` from the after-submission tuple (mutant M06c), then run the suite.
- **Expected:** a failure.
- **Actual:** 25 gives `ok=153 fail=0`, and no other file touches `completed_at`.
- **Cause:** 25 line 342 changes `due_on` and `completed_at` in the same statement, so the `due_on` freeze alone refuses it.
- **Fix:** in `25_workflow_integrity`, add a statement that changes only `completed_at` on the submitted P2, by HR and by the stored reviewer (42501).

**D-2 (Low, test only): builder rule 4 (round 2), "the assignee moves draft → assigned only on a task it filed for itself", is untested.**

- **Steps:** replace `(mv = 'draft>assigned' and old.assigned_by = old.assignee_id)` with `(mv = 'draft>assigned')` in `private.guard_tasks` (mutant M07d).
- **Expected:** a failure.
- **Actual:** the suite does not fail. My matrix TK26 (emp moves the TL's draft to assigned: want 42501) fails.
- **Fix:** add the case and its control (emp moves its own draft to assigned: 1) to 25.

No code defect. The code is correct for every case I probed.

## Not done

- **The cross-file runs of the 7 survivors** (24, 20, 26, 15, qa_p1t05, 02).
  - My last lock period stalled on a fault in my own script: an unset variable made `head` wait on stdin. The command reached neither the reset nor any SQL.
  - I held the lock idle from 02:36 to 04:43Z, which is my fault. It is now released.
  - The DB state is the clean reset of 02:19Z. Every later run was rolled back.
  - For D-1 and D-2, static reading shows no other file covers the rule. For M10c, the 24 run is still to do.
- **The no-03c control** (`db reset --last 1`). I did not repeat it. My matrix's 0 mismatches are backed by the mutants it kills: M06c, M07d and M10c, beyond the suite.

FAIL

## Round 3 (verification by the coordinator)

Round 3 changed tests only (`supabase/tests/rls/25_workflow_integrity.test.sql`, plan 153 -> 159); no SQL code changed (`git diff db6d40c e1fa236 -- supabase/migrations` is empty). Checked against D-1 and D-2 above:

- D-1: #40 and #41 change only `completed_at` on the submitted review (HR, the stored reviewer) and want 42501; #42 and #43 are draft controls. The QA's mutant M06c now fails #40 and #41 (builder report, Round 3, real output).
- D-2: #115 (the Employee on the TL's draft) wants 42501, #116 (its own draft) wants 1. Mutant M07d now fails #115.
- M10c is killed by 24 #67, as this report expected.
- Full suite in GitHub CI on the merge of e1fa236 into p1-foundation (PR #3, run 51292713666): `Files=34, Tests=4247`, `Result: PASS`; e2e 44 passed; web 525 unit tests; deno 17; spec check green.

D-1 and D-2 are closed.

PASS

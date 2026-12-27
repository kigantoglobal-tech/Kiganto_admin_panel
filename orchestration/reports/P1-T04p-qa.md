# P1-T04p QA report (round 1)

Tester: qa-tester (independent). Worktree `admin_panel-p1-t04p`, branch p1-t04p. I tested build head 69a3ffb against task start 88a45d5. While I was testing, the branch moved to 45ee347. That commit adds only `orchestration/reports/P1-T04p-security.md` (`git diff --stat 69a3ffb 45ee347`: 1 file), so the code under test is unchanged. Nothing is committed by me. I wrote only this report and one probe file, `supabase/tests/rls/qa_p1t04p_probes.test.sql`.

## 0. Expectations, written from BUILD_PLAN line 61 before I read the build report

- E1 writes: `*_02c_rls_perf.sql`, `supabase/tests/rls/90_perf.test.sql`, plus what the orchestrator approved (scripts/perf.sh, supabase/perf/*, one 24_security_r2 edit, the report). Nothing else.
- E2 the whole RLS suite gives the same results before and after, and every role sees the same rows.
- E3 thread badges for 50 keys under 50 ms per seeded user. This applies only if threads exist at this base. If not, it is N/A and the report says so.
- E4 search_records for the AM with 4,000 brands under 300 ms; the large fixture (4,000 hidden brands, 1,000 hidden tasks) under 1 s for every role; seed searches under 100 ms.
- E5 the tasks list on the same data under 500 ms; a 50-row list page under 100 ms.
- E6 an audit_log volume review (read-state and counter updates) with a retention or exclusion proposal.
- E7 a person-parameter content check, or a set-based readers list for record_readers, under 50 ms for 200 people. This depends on P1-T09 and may be deferred.
- E8 current_person_id cached per statement, and measured.
- E9 24_security_r2 split, or made faster, without losing coverage.
- E10 no timing oracle: a hidden row and a missing row cost about the same.

## 1. Write paths

`git diff --stat 88a45d5 69a3ffb` lists 6 files. The worktree was clean against 69a3ffb before my probe file.

| File | Covered by |
|---|---|
| `supabase/migrations/20261223022442_02c_rls_perf.sql` (+387) | row write path |
| `supabase/tests/rls/90_perf.test.sql` (+327) | row write path |
| `orchestration/reports/P1-T04p-build.md` (+542) | report |
| `scripts/perf.sh` (+33), `supabase/perf/90_perf_timing.sql` (+118) | LOG af0b9e1 decision 3 (wall-clock bounds move out of the suite) |
| `supabase/tests/rls/24_security_r2.test.sql` (+4/-1) | LOG af0b9e1 decision 2 (approved edit) |

`web/` is unchanged and no generated file was touched. E1 holds.

## 2. Gates on a fresh reset of the shared stack (my lock periods)

**Period A, 09:21:54Z to 09:35:00Z.** I paused my three scratch containers during the period.

```
reset rc=0 143s          (26 migrations; "Applying migration 20261223022442_02c_rls_perf.sql..."; "Finished supabase db reset on branch p1-t04p.")
test rc=0 475s           Files=34, Tests=4107, 464 wallclock secs ... Result: PASS
perf rc=0 39s            NOTICE:  PERF PASS: all 112 timings within their bounds (rolled back, nothing kept)
                         == 90_perf_timing.sql: ok in 36 s
types rc=0 4s            cmp web/src/types/database.ts <generated>  -> identical
brands after perf: 6     (perf.sh leaves nothing behind: the seed's 6 brands)
```

The perf.sh bounds table from that run (worst median of 5 per statement over the 14 users, machine under load):

| phase | what | bound | worst | user |
|---|---|---|---|---|
| seed | list | 100 | 50.2 | talent |
| seed | search qqnomatchqq / te / zzh hidden | 100 | 63.9 / 59.3 / 60.7 | tl / exec / dmh |
| large | list | 500 | 65.7 | oh |
| large | search qqnomatchqq / te / zzh hidden | 1000 | 82.6 / 77.3 / 116.8 | tl / tl / hos |

**Period B, 10:29:45Z to 10:33:06Z.** Reset rc=0 in 84 s, then my own timing and call-count scripts (§5). Brands after: 6.

**Period C, 10:58:29Z to 11:02:41Z, with my probe file in the worktree.**
```
reset rc=0 55s     (26 migrations, "Finished supabase db reset on branch p1-t04p.")
test rc=0 197s     rls/90_perf.test.sql ... ok
                   rls/qa_p1t04p_probes.test.sql ... ok
                   Files=35, Tests=4121, 187 wallclock secs ... Result: PASS
```

**Spec and web, no database needed.**
```
python spec/spec.py      -> ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema -> no diff; git status --porcelain on those paths: 0 lines
```
Web, in a scratch copy from `git archive 69a3ffb`:
- `pnpm install` rc=0;
- `pnpm typecheck` rc=0 ("Types generated successfully", tsc clean);
- `pnpm lint` rc=0;
- `pnpm test` rc=0, with "Test Files 34 passed (34), Tests 525 passed (525)".

**First period, failed and reported honestly (06:26:11Z to 06:33:26Z).**
- My `supabase db reset` hung at "Initialising schema..." under CPU load, and my own `timeout 300` killed it (rc=124).
- That left the shared database without the public schema for about 6 minutes inside my period. In that state, `supabase test db` rc=1, `perf.sh` rc=1 ("relation public.people does not exist") and `brands after` errored.
- The trap released the lock, and the next holder reset, as the rule requires. Nothing from that period is used as evidence.
- One useful side result: perf.sh exits 1 when a file errors.
- Since then my periods have paused my scratch containers, used a 900 s reset timeout, and stop if "Finished supabase db reset" is missing.

## 3. Parity: who sees what (independent of the builder's harness)

### 3.1 Scratch build

I used private containers (postgres:17.12.0.009, `--rm`, no published port, random password never printed). Each one has the environment stand-ins (auth schema, auth.uid() from request.jwt.claims, plus an FK from auth.refresh_tokens.session_id to auth.sessions with on delete cascade), the migrations of the commit, the seeds, and pgtap.
- **qa04p-head (69a3ffb, 26 migrations):** the whole suite, run file by file with psql, gives `TOTAL files=34 failed_files=0 ok_tests=4107`, the same count as the stack.
- **qa04p-base:** built at 88a45d5 (25 migrations).

### 3.2 Fixture (mine, fictional)

The 14 seeded users, plus 20 people with these edge cases:
- a TL who is also a brand member (tl2);
- delegations: running, expired, future, remarks-only (no approvals), from the DMH (unit), from a TL whose exit_on passed, ending today, covers null, and (added later) a future TL delegation;
- exit_on today and exit_on yesterday with status still active, status exited;
- a banned user (banned_until tomorrow);
- AM sessions: live, signed out (no row), not_after passed, session_id 'not-a-uuid';
- a second AM with brand grants;
- a 7-person manager chain and a manager_id cycle;
- six brands with AMs, memberships, and grants (live and expired; brand, department, unit and project);
- contracts that are active, draft, cancelled, paused and ended, with contract lines ending yesterday and today;
- four projects, one of them unit-only with no department;
- 3 tasks per person over all of this, and opportunities;
- settings and services touched to make audit rows;
- someone signed in without a person.

The large fixture adds 4,000 brands with AM = Founder, 1,000 tasks on them, and memberships and grants on some.

### 3.3 Before and after in one transaction (`parity.sh`)

The method, on qa04p-base:
1. Load the fixture and analyze.
2. Snapshot as 32 user sessions, (a) as authenticated:
   - an md5 of every visible row of every public relation;
   - `search_records` for 11 needles.
3. Snapshot (b) as postgres with the same claims:
   - current_person_id, my_role, private.me, public.me, department_ids(t/f), unit_ids(t/f), work_department_ids, work_unit_ids;
   - can_see_brand_row, can_see_brand, manages_brand and delivery_brand per brand;
   - in_line_of per person;
   - in_project, in_project_team, can_see_project_row and can_see_project per project;
   - can_see_task_row and can_see_task per task;
   - can_see_opportunity_row and can_see_opportunity;
   - can_see_audit_row per table;
   - can_see_record for every record of the 54 types.
4. Apply the 02c migration inline.
5. Snapshot again, then compare each reach set with its helper, then roll back.

**Result (small fixture, 32 user sessions): identical.** The before snapshot took 5 h 22 min on this loaded machine, and the after snapshot took 4 min 55 s.
```
snap('before') 4128      Time: 19335370.929 ms (05:22:15.371)
snap('after')  4128      Time: 294871.366 ms (04:54.871)
REACH | 219 | 0          (each reach_* set equals its helper, for every user: 219 ok, 0 bad)
ROWS  | 4128 | 0 | 15010 | 15010 | 0     (user x relation row sets: 4,128 same, 0 differ; 15,010 visible rows before and after; 0 relations errored)
VALS  | 14816 | 0        (helper values, lookup forms, can_see_record and search results: 14,816 same, 0 differ)
ROWDIFF / VALDIFF: (0 rows)
```

Visible rows per session were the same before and after:
- founder 1,488; bh 741; dmh 619; admin 641; fin 608; hos 599; tl 595; tl2 (brand member) 576; emp 571; ops 568; hr 561; del_running 560; am 559; am session live 559; oh 551; am2 537; chain_c3 534; del expired/future/remarks-only 530; exec 524; talent 511; exit_on today 505; cycle_x1 492; del_from_exited_tl 490; hr_report_del_oh 490; del_unit_dmh 601.
- Zero rows for: am with a bad session_id, am signed out, am with not_after passed, banned, status exited, tl with exit_on passed, signed in without a person.

This run began before I added the future Team Lead delegation to the fixture. That case is covered by the before/after mini run below and by the probe file.

**Before/after with the full fixture, including the future TL delegation.** I ran `mini.sh` on a fresh 88a45d5 build (qa04p-base2): snapshot with the old code, apply 02c inline, snapshot again, in one rolled-back transaction, 1,463 s. The result was `MINI | 510 | 0` (510 same, 0 differ), and 0 policy-versus-row-helper mismatches before and after for all 37 users.

### 3.4 Mini harness (fast, run on qa04p-head)

`mini.sh` works in one transaction:
1. Load my fixture.
2. Snapshot per user (37 users: 14 seeded and 23 fixture people) the visible ids of tasks, brands, projects and opportunities, an audit_log count and md5, `search_records('qa', 10)`, department_ids(t/f), unit_ids(t/f), work_department_ids, work_unit_ids, and the row-helper sets (can_see_task_row, can_see_project_row, can_see_brand_row).
3. Apply a file.
4. Snapshot again and compare.

Clean 02c applied over itself gives `MINI | 510 | 0` (510 values equal, 0 differ). There are 0 policy-versus-row-helper mismatches for tasks, projects and brands for all 37 users.

**Large fixture (`mini_big.sh`, 760 s).** I loaded my fixture and the large fixture together: 4,012 brands, 1,142 tasks and 4 projects. For 34 users, I compared the policy's visible set with the row helper's set for tasks, projects and brands (102 pairs). The result was `BIGMISMATCH`: 0 rows, with 0 errors.
- Visible brands: Founder 4,012; AM 5; am2 20 (its grants); TL 5; Employee 4; Portal Admin 0.
- Visible tasks: Founder 1,142; AM 42; TL 384; Employee 265; Portal Admin 4.

The row helpers still have the code-before semantics, apart from the Part A helper internals that the small before/after parity covers. Size changes no row's answer, because each predicate depends only on the row and the caller.

I did not run a before/after snapshot on the large fixture. Before 02c, one AM search on it takes 100 s or more, and my small before/after run alone took hours on this machine.

### 3.5 Definitions unchanged except where intended (`fdef.sql`, base vs clean head)

For the 7 helpers 02c redefines (my_role, public.me, private.me, department_ids, unit_ids, work_department_ids, can_see_brand_row), these are identical: owner, SECURITY DEFINER, volatility, proconfig search_path, ACL and comment md5. The same holds for the policy roles and cmd of the 5 tables.
- The bodies differ only by the intended `(select current_person_id())`, `(select private.today())` and `(select work_unit_ids())::uuid[]`, and by `me as materialized`.
- The five select policies are the new expressions. The update policies are unchanged.

I reviewed the policies branch by branch against the row helpers in 01, 02 and 02b and found them equivalent. One branch is redundant: reach_line_people includes the caller, which `current_person_id() in (assignee_id, ...)` already covers. Mutant M08 shows that removing it changes nothing.

### 3.6 Edge cases (from the snapshot users, and from the probe file)

The 13b/13c cases are covered by my fixture users and also by session_check (41/41) and ban_check (29/29) on both builds:
- banned;
- signed out (a session_id with no row);
- not_after passed;
- a session_id that is not a uuid.

These sit in the mini harness user list with 0 differences, and in the small parity: running, expired and future delegations; exit_on passed; a TL who is a brand member; an AM with hidden brands. A future TL delegation and an exited unit head's delegation have explicit probes (§4).

## 4. Mutation testing (25 one-change mutants of the 02c file)

Each mutant is the whole 02c file with one change, applied to a clean-02c scratch container. Then 90_perf runs; if it passes, the whole suite runs (34 files). Then 02c is re-applied. A run counts as caught only if a `not ok` line exists. M03 and M08 first timed out at 900 s and were rerun with a 3,000 s limit. M14, M16 and M21 were removed from the set before any run.

| # | Change | Caught by |
|---|---|---|
| M01 | tasks policy: project branch removed | 90_perf #5 #10 #11 #14 |
| M02 | tasks policy: line branch removed | 90_perf #5 #10 #11 #14 |
| M03 | tasks policy: assigned_by dropped | **survived 90_perf and the suite**; my fixture: 7 values differ (TL, DMH, Finance, tl2) |
| M04 | tasks: department tested against reach_work_units | 90_perf #5 #10 |
| M05 | tasks: reach_brands instead of reach_delivery_brands | 90_perf #5 #10 |
| M06 | line depth bound 5 | 90_perf #5 #10 #11 #14 |
| M07 | line depth bound 7 | 90_perf #5 #10 #11 #14 |
| M08 | reach_line_people without self | survived; **equivalent** (mini: 510/0; self is covered by the named-people branch) |
| M09 | my_role() by `auth_user_id = auth.uid()` | suite: auth_hook, ban_check, session_check, 01_identity, qa_p1t02_probes, 21_people, 23_platform |
| M10 | private.me() by auth.uid() | suite: ban_check, session_check, rls 11, 12 and 14 to 21 (12 files) |
| M11 | tasks named-people check by `(select auth.uid())` | suite: 03_policy_shape_t04 #18 (G-04), 15_work #75 #77 |
| M12 | reach_brands counts ended memberships | 90_perf #5 #6 #10 ... |
| M13 | reach_brands counts expired brand grants | suite: 11_clients #4 #27 #31 |
| M15 | contract line ending today no longer counts | 90_perf #5 #6 #10 #12 ... |
| M17 | delivery brands without the all-brands exclusion | 90_perf #5 ... |
| M18 | AM column counts for any role | 90_perf #5 ... |
| M19 | project teams without the project-role restriction | 90_perf #5 #7 #13 ... |
| M20 | reach_projects without the owner branch | 90_perf #5 #10 #11 #14 |
| M22 | brands policy: every AM sees any brand with an AM | 90_perf #6 #12 #19 |
| M23 | projects policy: unit branch removed | **survived 90_perf and the suite**; my fixture: the OH loses the unit-only project QA-PB |
| M24 | sales_exec by account_manager_id | 90_perf #8 |
| M25 | audit_log: Business Head reads every row | 90_perf #9 |
| M26 | department_ids counts future delegations | **survived 90_perf and the suite**; my fixture: the future delegate gains the TL's department (10 values: tasks, a brand, a project, search) |
| M27 | work_department_ids uses unit_ids(true) | 90_perf #14 |
| M28 | unit_ids counts a delegation from a head without access | **survived 90_perf and the suite**; my fixture lacks the case too (mini 510/0) |

The result: 20 of 24 non-equivalent mutants were caught by the suite plus 90_perf (16 by 90_perf, 4 only by other files). Four survived.
- **M03 and M23:** 90_perf compares each policy with its row helper, but no fixture row is reachable only through those branches: a task seen only as its assigner, and a project with a unit and no department.
- **M26 and M28:** they change a helper that both the policy and the row helper use, so a policy-versus-helper comparison cannot see them. No file tests a not-yet-started Team Lead delegation, or a delegation from an exited unit head.

**I closed the gap with a probe file**, `supabase/tests/rls/qa_p1t04p_probes.test.sql`, with 14 tests:
- each refusal has a control that grants the same row by the same path;
- fictional data, rolled back.

| Run (scratch) | Result |
|---|---|
| clean 02c (qa04p-head; and qa04p-mut2) | 14/14 ok |
| M03 | not ok 1 (Finance does not see the task it assigned) |
| M23 | not ok 4 (OH does not see the unit-only tech project), not ok 13 |
| M26 | not ok 6, 7 (future delegate has the social media department and its task) |
| M28 | not ok 10, 11 (exited head's delegate has the AI studio unit and project) |
| M08 (equivalent) | 14/14 ok |

On the code before 02c (a fresh scratch build of 88a45d5, 25 migrations), the probe file gives `rc=0 ok=14 notok=0`. So the probes describe behaviour that 02c had to keep, and does keep.

With the probe file, all 24 non-equivalent mutants are caught.

## 5. Timings, measured by me

`t_timing.sql`, as authenticated with each person's claims, `clock_timestamp()` around each statement inside one rolled-back transaction:
- 16 users (the 14, am2, tl2);
- medians of 9 runs (seed) and 7 runs (large fixture: 4,000 brands hidden from the AM, 1,000 hidden tasks);
- searches use `search_records(q, 10)`;
- list 50 is tasks + brand name + assignee name, `order by due_at, id limit 50`.

This is the shared stack in period B. The machine has 4 CPUs and about 10 busy containers (p1t18-scratch, qa09-mut and others were at 60 to 80 % CPU), so all figures are inflated.

| Target (BUILD_PLAN) | Worst median over 16 users | Worst single run | Result |
|---|---|---|---|
| seed searches < 100 ms (te, kg-, zzh hidden, none) | 98.6 (hr, te) | 158.8 | median met, narrowly, under load |
| seed 50-row list < 100 ms | 80.9 (dmh) | 95.5 | met |
| large fixture search < 1 s, every role | 113.8 (exec, te) | 159.9 | met, about 9x margin |
| large fixture tasks list < 500 ms (list all) | 95.4 (exec) | 161.3 | met |
| large fixture 50-row list | 94.6 (tl2) | 107.4 | met |
| AM search with 4,000 brands < 300 ms | AM 34 to 95; am2 32 to 68 | 144.3 | met |

The builder's perf.sh on the same stack in period A had a worst of 116.8 ms on the large fixture and 63.9 ms on the seed.
- The seed bound has the least margin on this loaded machine.
- On an idle machine the builder reports 2.8 to 20 ms.
- These are stack figures under contention, not a regression: the same statements made 19 to 30 current_person_id calls each (see below).

**current_person_id per statement (E8)**, from `pg_stat_xact_user_functions` with track_functions=all, on the stack:

| Statement | founder | am | admin | seed vs large |
|---|---|---|---|---|
| count tasks | 1 | 19 | 19 | same |
| list 50 | 3 | 26 | 25 | same |
| search te | 4 | 30 | 28 | same |
| count audit_log | 1 | 2 | **748 (seed), 5,807 (large)** | grows with rows |

The cost of one current_person_id() call is 0.34 to 0.39 ms on the stack and 0.28 to 0.58 ms on scratch.
- **The calls do not grow with rows, except for the Portal Admin's audit_log read.** That branch still calls can_see_audit_row per row: 358 ms on the seed and 2,971 ms with the large fixture's 5,800 audit rows, and 6,108 ms on scratch under load.
- LOG af0b9e1 decision 4 moved "the Portal Admin audit branch" to round 2, so this is not a defect of this round.
- It is the next timeout risk: audit_log only grows, and the statement timeout is 8 s. Round 2 should make it set-based (for example `table_name = any ((select private.portal_admin_audit_tables()))`).

**No timing oracle in search (E10, and the row's "still no timing oracle (P1-T08 finish timings)").** Interleaved runs, 31 reps on the stack (p10 / p50 / p90 ms):

| User | needle matching only hidden rows | needle matching nothing |
|---|---|---|
| am | "zzh hidden" over 5,000 hidden rows: 34.7 / 44.7 / 84.3; one hidden brand: 31.5 / 49.9 / 95.7 | 36.3 / 45.7 / 73.2 |
| emp | 42.3 / 60.1 / 94.7 | 36.6 / 50.9 / 92.8 |
| tl | 4,000 hidden brands: 53.5 / 77.6 / 99.1 | 49.2 / 76.7 / 110.7 |

These are the same within noise. The reach sets are computed once before any row is tested, and the RLS quals run before the non-leakproof LIKE. That matches 90_perf #17, which asserts equal function calls.

**Observation, not part of this row's criterion: point lookups by key.** A direct eq-filter on an indexed key costs:
- for a hidden row: tasks key 21.4 / 29.5 / 63.0 ms; brands slug 6.2 / 8.5 / 28.2 ms;
- for a missing row: 0.24 / 0.28 / 0.37 ms and 0.18 / 0.21 / 0.27 ms.

With no row, the lazy initplans and the hashed reach subplans never run. That is an existence signal (does task key X or brand slug Y exist) of about 8 to 30 ms. Before 02c the same lookup paid the per-row helper chain (about 100 ms per hidden task), so 02c shrinks this signal and does not create it. The row's oracle criterion refers to the P1-T08 search timings, which hold. The security report (45ee347) records the same signal as L-1, accepted for P5 rate limits, and my numbers agree with it. Making it constant would mean forcing the reach sets on every statement.

## 6. scripts/perf.sh

- It never starts, stops or resets the stack. The script has no `supabase` command. It runs `docker exec -i <container> psql ... < file` for each file in `supabase/perf/`, and the files are `begin ... rollback`. On the stack, "brands after perf: 6".
- **It exits 1 on a missed bound.** I ran it against qa04p-mut2 (`PERF_DB_CONTAINER`) with a copy of the timing file whose seed list bound was set to 0.5 ms:
  ```
  ERROR:  PERF FAIL: 19 of 112 timings over their bound
  == 90_perf_tight.sql: FAILED after 36 s
  perf tight rc=1
  ```
  It also exits 1 when a file errors (first period, rc=1).
- It prints no secrets. A grep for password, secret, key=, token, jwt or service_role finds 0 matches in both logs. It connects as postgres inside the container and needs no key.

## 7. The 24_security_r2 edit (E9)

The edit, in parity pass 3, changes `where e.u = public.current_person_id()` to `where e.u = (select public.current_person_id())` and adds 3 comment lines. It changes when the value is computed, not what is compared.

On qa04p-head (`t24check.sh`):

| Run | Result | Time |
|---|---|---|
| 24 unedited (88a45d5 file) on 02c | ok=114 | 1,174 s |
| 24 edited (69a3ffb file) on 02c | ok=114 | 390 s |
| TAP output | identical | |
| with a can_see_record mutant (Talent sees every opportunity), unedited | not ok 50 (parity pass 3) only | 1,755 s |
| same mutant, edited | not ok 50 (parity pass 3) only | 433 s |
| mutant TAP output | identical | |

No coverage is lost, and it is 3 to 4 times faster here.

## 8. Items deferred by LOG af0b9e1 decision 4

There are no threads at this base, so the following moved to P1-T04p round 2 and are N/A here:
- E3 thread badges (50 keys under 50 ms);
- E6 audit_log volume from read state and counters;
- E7 record_readers for 200 people and the person-parameter reach sets;
- the 9 child tables;
- the Portal Admin audit branch (measured above: it is the remaining per-row cost).

The build report §7 lists them with the same reasons.

## 9. Defects

None in the delivered code: parity holds in every check I ran, and every gate passes.

Test-quality finding, closed by QA:
- **Q-1 (Medium, closed by the probe file).** 90_perf and the suite let four non-equivalent mutants of 02c pass (M03, M23, M26, M28, §4).
  - Steps: apply `mut/M03.sql` (tasks_select without assigned_by) to a clean-02c database, then run `supabase test db`.
  - Expected: a failure. Actual: 34/34 files pass.
  - The same happens for M23 (projects_select without `unit_id in reach_work_units()`, 02c line 373), M26 (department_ids `between` loosened to `<= ends_on`, line 79) and M28 (unit_ids without `person_has_access(head.id)`, line 100).
  - `qa_p1t04p_probes.test.sql` catches all four and passes on 02c. It must be committed with this task.
  - The builder may prefer to fold these rows into 90_perf's fixture. Either way the orchestrator should keep the probe or an equivalent.

## 10. Scratch cleanup

I removed the containers qa04p-base, qa04p-head, qa04p-mut2 and qa04p-base2 (`docker rm -f`); `docker ps -a` shows no qa04p container. The lock is not held by me. Nothing is left on the shared stack, which was reset at the start of each of my periods.

## 11. Verdict

Every acceptance criterion of this round holds, each measured or run by me:
- who sees what is unchanged: small before/after parity is identical (15,010 rows, 14,816 values, 219 reach sets); the before/after mini run gives 510/0; the large fixture has 0 policy-versus-helper mismatches;
- the suite passes on a fresh reset (34 files, 4,107 tests), and with my probe file (35 files, 4,121 tests);
- perf.sh passes, never touches the stack, exits 1 on a missed bound and prints no secrets;
- the timing targets are met on the loaded shared stack (the seed search median has the least margin);
- search has no timing oracle;
- the 24 edit keeps its coverage and is faster;
- types and spec leave no diff, and web typecheck, lint and test pass.

The deferred items follow LOG af0b9e1 decision 4. The only finding, Q-1, is a test gap that I closed with `supabase/tests/rls/qa_p1t04p_probes.test.sql`. That file must be committed with the task.

PASS

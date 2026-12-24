# P1-T04q QA report (round 1)

Reviewer: qa-tester. Branch `p1-t04q`, head `5aea3b3` (draft PR #18). That head merges p1-foundation at `9cb652a` (P1-T12, P1-T13, the alerts cron) and carries the audit-ignore pin fix (security L-3). Only this report was written. No repository file was changed and nothing was committed.

Where each result came from:
- Everything I ran used my own database, `kdb-t4qq`, built from this worktree with 41 migrations. It has since been removed (`kdb.sh down t4qq`).
- I did not use the shared stack and ran no local e2e.
- Other agents' kdb containers ran at about 100% CPU throughout, so the wall-clock numbers are loaded-machine numbers. Where a result does not depend on the clock (plans, call counts, row parity), I say so.
- CI is from GitHub run 51442770635 on `5aea3b3`.

## Verdict summary

The rewrite gives the same answers as before:
- 0 differences on the seed for badges, readers and child tables;
- the full suite and CI are green.

Three defects remain:
- **Defect 1:** a page of 50 audit rows still takes seconds for the Founder.
- **Defect 2:** the Portal Admin's audit branch is still checked row by row, against the acceptance row.
- **Defect 3:** four reach-rule mutants survive the current tests (L-1 is real, and wider than reported).

## 0. Gates

| Gate | Result |
|---|---|
| CI on `5aea3b3` (run 51442770635) | all 4 jobs success. `supabase test db`: `Files=74, Tests=5923 ... Result: PASS`; e2e `75 passed`; web `49 files, 756 tests passed`; edge functions pass |
| `kdb.sh all t4qq` on a fresh `up` of the head | `kdb summary: files=74 tests=5923 failed_files=1`. The only failure is the known stand-in gap `auth/session_check.test.sql` #10 ("sign-out: the session's refresh tokens went with it"). Same file and test counts as CI. |
| `python spec/spec.py` | `ok: 113 tables, 1577 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2497 schema tests`; `git status --short` still empty afterwards |
| Paths | `git diff --stat 9cb652a HEAD`: 02d, `90_perf.test.sql`, `supabase/perf/{90,91,92}`, `scripts/perf.sh`, two reports, and `alerts/03_audit_ignore.test.sql`. The last is the agreed D-2/L-3 pin change. Nothing else changed. |

## 1. Acceptance criteria, with numbers

| Criterion (BUILD_PLAN P1-T04q) | Result | Evidence |
|---|---|---|
| Child tables of the rebuilt parents read through the parent's reach sets | **Met** | 21 policies (90_perf #20). Seed parity: 0 of 294 (table, user) pairs differ (§2). 92 on the large fixture, worst user: brand_members 16.9 ms, calls 27.0 ms, task_events 60.6 ms (bound 100) |
| Badges for 50 task keys with remarks on every key, under 50 ms for every seeded user | **Not decided on this machine; likely met** | The call count does not grow from 10 to 50 keys (90_perf #36, deterministic). Three runs of 91, worst user per run: 44.3, 80.5 and 58.7 ms. Most medians are 5 to 40 ms, and the user over the bound changes from run to run (HR: 40.8, 80.5, 24.7 ms), so this is load noise, not a regression. The seed phase (worst 78.9, 62.9, 35.5 ms) and the 86-remark phase (52.3, 56.4, 59.5 ms) also crossed 50 ms in some runs. Needs one quiet run (builder F-1) |
| Content check as a set; record_readers needs no claim switching | **Met** for task, brand, project, page and person | 0 person_sees calls (90_perf #33). Other types still loop (D-4) |
| record_readers for 200 people under 50 ms | **Met** | 92: task 6.9, brand 3.6, project 8.0, page people 3.4, page tasks 2.8, person 2.6 ms. Opportunity, still the loop: 415.1 ms (no bound) |
| audit_log volume review with a proposal; stop auditing last_read_at-only updates | **Met** | 90_perf #44 and #45; build report §6 (D-3) |
| audit_log index on at, so the Founder's reads stop checking every row | **Not met on the merged tree** | Defect 1. Founder latest 50: 3,523.6 ms; next 50 (keyset): 5,997.7 ms (bound 100). The plan is a sequential scan with 1,500 content checks |
| Portal Admin's audit_log branch made set-based | **Not met** | Defect 2. On the seed: 560 current_person_id calls and 214.7 ms now, against 3 calls and 4.6 ms with the builder's D-1 text, with identical rows. 92 "latest 50 of its tables": 166.6 ms (bound 100) |
| Remark-table audit check (about 2.2x per row) | **Partly met** | The cost hint is pinned (#40), but the planner still checks every remark row (Defect 1) |
| 90_perf parity speed-up (200 hidden rows after the parity section) | **Met** | Diff §4 |
| perf.sh hygiene | **Met** | DOCKER_HOST, DOCKER_CONTEXT, local-engine and label checks; `analyze` limited to brands, tasks and people (diff read) |
| No timing oracle in search | **Met** | 02d touches no search function or parent policy; 90_perf #17 and #18 pass |
| Same RLS results before and after | **Met** | Seed parity in §2; 90_perf sections 4 to 6; the full suite is green |
| Each bound met in `bash scripts/perf.sh` | **Not met** | 90_perf_timing passes. 91 fails on load noise. 92 fails on the audit bounds (Defects 1 and 2) |

### 1a. `bash scripts/perf.sh` once on my kdb (`PERF_DB_CONTAINER=kdb-t4qq`), pasted

The other kdb containers were at 64 to 106% CPU; kdb-t4qq was idle.

```
== 90_perf_timing.sql on kdb-t4qq
 brands 4006 (hidden 4000), tasks 1040 (hidden 1000)
== Bounds
 seed  | list               |  100 | 64.3 | am      | ok
 seed  | search qqnomatchqq |  100 | 47.6 | tl      | ok
 seed  | search te          |  100 | 63.9 | am      | ok
 seed  | search zzh hidden  |  100 | 65.4 | emp     | ok
 large | list               |  500 | 56.1 | fin     | ok
 large | search qqnomatchqq | 1000 | 62.3 | dmh     | ok
 large | search te          | 1000 | 77.7 | dmh     | ok
 large | search zzh hidden  | 1000 | 54.3 | founder | ok
NOTICE:  PERF PASS: all 112 timings within their bounds (rolled back, nothing kept)
== 90_perf_timing.sql: ok in 25 s
== 91_thread_badges.sql on kdb-t4qq
 50 task keys, remarks on every key | founder 5.32, bh 5.85, dmh 21.30, oh 20.92, hos 29.34, exec 32.35, ops 19.30, am 20.44, tl 22.90, emp 32.55, hr 40.84, talent 38.29, fin 22.63, admin 44.26 | 44.26 | 50
 seed                               | founder 4.35, bh 14.13, dmh 16.22, oh 24.97, hos 35.21, exec 64.44, ops 18.09, am 53.62, tl 11.18, emp 15.43, hr 78.94, talent 23.89, fin 18.34, admin 19.42 | 78.94 | 50
 worst case (86 remarks)            | founder 7.97, bh 15.84, dmh 45.00, oh 51.61, hos 46.50, exec 34.98, ops 30.64, am 48.53, tl 52.29, emp 39.53, hr 22.12, talent 23.27, fin 24.59, admin 21.11 | 52.29 | 50
ERROR:  thread_badges_for over its bound: seed exec 64.44 ms (bound 50); seed am 53.62 ms (bound 50); seed hr 78.94 ms (bound 50); worst case (86 remarks) oh 51.61 ms (bound 50); worst case (86 remarks) tl 52.29 ms (bound 50)
== 91_thread_badges.sql: FAILED after 10 s
== 92_readers_audit.sql on kdb-t4qq
 audit_rows 10266 | remark_table_rows 1500 | portal_admin_rows 133
== record_readers (median ms of 5, as the owner)
 brand Demo Foods 3.6 | page people 3.4 | page tasks 2.8 | person (the Employee) 2.6 | project PERF-P1 8.0 | task KG-1001 6.9   (bound 50 each)
 opportunity (person by person) 415.1 (no bound)
== audit_log (median ms of 5)
 founder | count (whole table)         | 9453.6 |
 founder | latest 50                   | 3523.6 | 100
 founder | next 50 (keyset)            | 5997.7 | 100
 admin   | count (whole table)         | 8850.4 |
 admin   | latest 50 (no table filter) | 4770.2 |
 admin   | latest 50 of its tables     |  166.6 | 100
== child tables, large fixture: brand_members worst 16.9, calls worst 27.0, task_events worst 60.6 (bound 100)
ERROR:  PERF FAIL: 3 of 51 timings over their bound: audit founder latest 50 3523.6 ms (bound 100); audit founder next 50 (keyset) 5997.7 ms (bound 100); audit admin latest 50 of its tables 166.6 ms (bound 100)
== 92_readers_audit.sql: FAILED after 220 s
perf rc=1
```

I reran 91 twice more. The worst users were 80.5, 62.9 and 56.4 ms in one run, and 58.7, 35.5 and 59.5 ms in the other. Each run went over the bound on different users, which is noise.

### 1b. 90_perf_timing on the foundation tree (P1-T07's report): confirmed

I ran p1-foundation's `supabase/perf/90_perf_timing.sql` (last changed in `69a3ffb`) on this kdb, which has P1-T04b's 05c:

```
rc=3
ERROR:  brands.account_manager_id: names only an Account Manager (docs/04 §1)
CONTEXT:  PL/pgSQL function private.guard_account_manager() line 9 at RAISE
```

The 4,000 hidden brands name the Founder (`a0000000-...0001`) as AM, and `guard_account_manager` refuses that.

**The minimal fix is already on this branch.** It inserts one fictional Account Manager before the brands and points the 4,000 brands at that person:
- the person: `f9200000-0000-4000-8000-0000000000a2`, "Perf Second AM", account_management, manager the Head of Sales;
- the brands: `account_manager_id = 'f9200000-...00a2'`.

The tasks stay Founder to Founder. With that change, the file passes on this tree: `PERF PASS: all 112 timings`, as pasted above.

So `perf.sh` on p1-foundation stays broken until P1-T04q merges. If P1-T07 needs it before then, it can make the same 7-line change; the two will merge cleanly if the text is identical.

## 2. The same behaviour on the seed, for each role

**Probe.** `scratchpad/t4qq/seedparity.sql`. The seed only, no 90_perf fixture, one rolled-back transaction. The 14 seeded users are linked.

**Remarks.** 84 remarks were raised through `start_thread`, on:
- every task (note, instruction, escalation and question in turn);
- every brand, project, opportunity and seeded person;
- every page.

Then a reply from the Business Head on the task and brand remarks, all 14 users as watchers on the task and project remarks, and due dates moved into the past.

**Comparisons.**
- **Badges:** P1-T09's `thread_badges_for`, copied verbatim from 07_threads into `pg_temp`, against 02d's, per user, comparing every column.
- **Readers:** P1-T09's person_sees loop against `threads.record_readers`, for every seeded record and page.
- **Child tables:** the 21 child tables per user, under 02d's policy (as authenticated) against the old policy text (as postgres with the user's claims).

```
 BADGES |    14 users | differ 0 | distinct_outputs 14 | chars 54474 | nonzero_open 384 | nonzero_unread 189 | overdue 0 | escal 0
 visible keys with open remarks: founder 70, bh 70, dmh 25, oh 12, hos 38, exec 14, ops 22, am 39, tl 30, emp 23, hr 22, talent 5, fin 12, admin 2
 READERS | brand       |  6 | differ 0 | distinct_lists  4 | readers  44
 READERS | opportunity |  8 | differ 0 | distinct_lists  4 | readers  43
 READERS | page        | 16 | differ 0 | distinct_lists 13 | readers 100
 READERS | person      | 14 | differ 0 | distinct_lists  1 | readers  14
 READERS | task        | 40 | differ 0 | distinct_lists 17 | readers 183
 CHILD TOTAL | 294 pairs | differ 0 | rows_seen 101
```

**Limits of this probe:**
- The seed has child rows only in `brand_members`, so the other 20 tables compare empty sets on the seed. Rows on every child table are covered by 90_perf #22 to #24 and by security §1(b) (861 pairs, 0 differences).
- Overdue and escalation stayed false in both forms here. 90_perf #34 and security §1(d) cover those columns on their fixtures.

## 3. L-1: a real gap, and wider than reported

The fixture is weaker than its comments say:
- Its only expired brand grant is held by Finance, which reads every brand and is excluded from delivery reach, so that grant can never change an answer.
- It has no unit grant.
- Its only delegation from someone without access (the exited TL to HR) comes from a TL who leads no department, so the access check on the lead is never exercised.

**Mutants.** Four one-line mutants (the cap), each inserted at the top of 90_perf's transaction (`scratchpad/t4qq/mut.sh`, `M*.sql`):

| Mutant | Current 90_perf (45) | With the proposed rows (46) |
|---|---|---|
| M1 `department_holders`: department grants never expire (security's M1) | **survived** 45/45 | killed by #28, #30 and #34 |
| M2 `unit_holders`: unit grants never expire | **survived** 45/45 | killed by #28 and #34 |
| M3 `brand_reach_holders`: brand grants never expire | **survived** 45/45 | killed by #28 and #34 |
| M4 `department_holders`: a delegation counts even when the lead has no access | **survived** 45/45 | killed by #28 and #34 |

The proposed file passes unmutated on the head: `plan=1..46 ok=46`.

**Proposed fixture rows.** In `supabase/tests/rls/90_perf.test.sql` §5, insert them right after the `insert into public.delegations ...` statement and before `-- loop_readers:`:

```sql
-- Lapsed grants and a lead without access (QA P1-T04q, security L-1), each held by someone no other path
-- reaches the record by: HR's department grant on tech (expired a minute ago) and the Sales executive's
-- unit grant on tech (expired an hour ago) would reach T90-3 and T90-P2; the Employee's brand grant on b4
-- (expired an hour ago) would reach b4 and T90-6; the exited TL leads SEO and still delegates approvals to
-- HR, which must not reach T90-2 (department_ids counts a delegation only from a lead with access).
insert into public.access_grants (id, person_id, scope_type, scope_id, expires_at) values
  ('9a020000-0000-4000-8000-000000000021', 'a0000000-0000-4000-8000-000000000011', 'department',
   (select id from public.departments where code = 'tech'), now() - interval '1 minute'),
  ('9a020000-0000-4000-8000-000000000022', 'a0000000-0000-4000-8000-000000000006', 'unit',
   (select id from public.business_units where code = 'tech'), now() - interval '1 hour'),
  ('9a020000-0000-4000-8000-000000000023', 'a0000000-0000-4000-8000-000000000010', 'brand',
   'b0000000-0000-4000-8000-000000000004', now() - interval '1 hour');
update public.departments set lead_person_id = '9a080000-0000-4000-8000-000000000003' where code = 'seo';
```

**Proposed spot test.** Add it after #33 and change `plan(45)` to `plan(46)`:

```sql
select is(
  (select array[
     'a0000000-0000-4000-8000-000000000011' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000003', null)),
     'a0000000-0000-4000-8000-000000000006' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000003', null)),
     'a0000000-0000-4000-8000-000000000006' = any (threads.record_readers('project', '9a040000-0000-4000-8000-000000000002', null)),
     'a0000000-0000-4000-8000-000000000010' = any (threads.record_readers('brand', 'b0000000-0000-4000-8000-000000000004', null)),
     'a0000000-0000-4000-8000-000000000010' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000006', null)),
     'a0000000-0000-4000-8000-000000000011' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000002', null)),
     'a0000000-0000-4000-8000-000000000004' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000003', null))]),
  array[false, false, false, false, false, false, true],
  'lapsed department, unit and brand grants and a delegation from a lead without access give no reader; the OH''s live unit grant on tech does');
```

The whole patched file is at `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t4qq\90_perf_qa_proposed.test.sql`. I did not apply it to the repository; the builder or the coordinator decides.

**Still open, not run here (mutant cap):**
- the same lead-access check in `unit_holders`' delegation branch, which needs a unit head without access;
- builder F-4: M8, `project_holders` with any role.

L-2 (no md5 drift pin) and I-2 (no check that definer code never calls `private.visible_*`) still stand as security wrote them. These rows only close the coverage half.

## 4. No test was weakened (diff against foundation `9cb652a`)

**`rls/90_perf.test.sql`.** The only removed lines are:
- the header;
- `plan(19)`, now `plan(45)`;
- the 200-hidden-rows block, which moved verbatim to the start of §3. The second AM is unchanged, and `analyze` now covers brands and tasks there.

Tests #1 to #19 are unchanged. The added `update brands set account_manager_id = a08` for b5 and b6 matches zero rows on this seed: all six seed brands already have a08 (seed query on kdb). So it changes nothing here.

**`alerts/03_audit_ignore.test.sql`.** One pin changed: `'{alerts.last_seen_at}'` became `'{alerts.last_seen_at,thread_participants.last_read_at}'`. That is exactly the one intended row (D-2/L-3). Its other 12 tests are unchanged and pass (13/13).

**Other test files.** No other test file changed. The perf files only tighten: 91's worst case gained a bound, and 91 and 92 gained new bounded phases.

## Defects

### Defect 1: the Founder's latest-50 audit page still checks every remark row (seconds, bound 100 ms)

**Steps.**
1. On a fresh `up` of the head, run `PERF_DB_CONTAINER=kdb-t4qq bash scripts/perf.sh supabase/perf/92_readers_audit.sql`.
2. To see the plan, run 92's fixture, then as the Founder: `explain analyze select id, at, table_name, action from public.audit_log order by at desc, id desc limit 50` (`scratchpad/t4qq/explain92.sql`).

**Expected.** Under 100 ms. An index walk on `audit_log_at_id_idx` that stops after 50 visible rows. That was the builder's result on the pre-05d tree: 1.2 ms.

**Actual.** Founder latest 50: 3,523.6 ms; next 50 (keyset): 5,997.7 ms. The plan:

```
Limit (actual rows=50)
  -> Sort  Sort Key: at DESC, id DESC  Sort Method: top-N heapsort
     -> Seq Scan on audit_log (cost=0.00..29107.33 rows=4) (actual rows=10266)
          Filter: (((InitPlan 1).col1 = 'founder' OR ((InitPlan 2).col1 = 'portal_admin' AND (SubPlan 3)))
                   AND (COALESCE(table_name, '') <> ALL ('{threads,...,reviews}') OR (SubPlan 4)))
          SubPlan 4 -> Result (actual rows=1 loops=1500)
Execution Time: 4102.525 ms
```

All three audit checks do carry `procost` 10000.

**Why.**
- 05d's final `audit_log_select` (P1-T04b) compares roles through InitPlans, and the planner estimates that only 4 of the 10,266 rows qualify.
- To the planner, then, a LIMIT 50 walk of the index looks like a full scan. It reads the whole table instead and runs `can_read_audit_content` on all 1,500 remark rows.
- The 200 newest rows are all `calls` rows, so an index walk would have made no content check at all.
- This is not timing noise: SubPlan 4 is called 1,500 times for a 50-row page.
- The cost hint that 02d relies on does not survive composition with 05d. #40 pins the cost, not the plan. CI cannot see this, because perf is not in CI.

**Fix (for the builder).**
- Get the index walk on the composed tree, checked with EXPLAIN.
- Add a deterministic pin: on a fixture whose 50 newest rows are not remark rows, the Founder's latest-50 page makes 0 `can_read_audit_content` calls (`pg_stat_xact_user_functions`).

**Files.** `supabase/migrations/20261223190000_02d_rls_perf.sql` Section D; `supabase/tests/rls/90_perf.test.sql` #40.

### Defect 2: the Portal Admin's audit branch is not set-based (BUILD_PLAN row item)

**Steps.** `scratchpad/t4qq/audit_d1.sql` on the seed, rolled back. As the user, run `select count(*), md5(ids) from audit_log` under:
- the current policy;
- the builder's D-1 text: `table_name in (select private.reach_audit_tables())` in place of `(select can_see_audit_row(table_name))`.

**Expected.** The row asks for "the Portal Admin's audit_log branch made set-based", with a constant number of current_person_id calls.

**Actual.**

```
 current 05d policy | portal_admin | rows=133:cb0a7432 current_person_id_calls=560 ms=214.7
 D-1 policy         | portal_admin | rows=133:cb0a7432 current_person_id_calls=3   ms=4.6
 current / D-1      | founder      | rows=558:5be99459 calls=1 / 1
 current / D-1      | employee     | rows=0 calls=2 / 2
```

The rows are the same in both forms; the 90_perf test of `reach_audit_tables()` against `can_see_audit_row` also holds that for every user. On 92 the Admin's own-tables page takes 166.6 ms (bound 100).

The reason given for deferring this (05d not merged) no longer holds:
- 05d (`20261223160000`) is on this branch;
- 02d sorts after it.

So 02d, or a new migration after it, can apply the D-1 text now. The coordinator should confirm with P1-T04b's owner; the text was already offered in the build report.

**Files.** 02d Section D (3); the `audit_log_select` policy.

### Defect 3: four reach-rule mutants survive the readers parity (security L-1, wider)

Steps, expected and actual are in §3.

**Fix.** Add the proposed rows and the spot test. They are verified to kill all four mutants and to pass on the head.

**Files.** `supabase/tests/rls/90_perf.test.sql` §5.

## Notes (not defects)

- **91 badge bounds (builder F-1/F-2).** Three loaded runs gave worst users of 44 to 81 ms; the median users were 20 to 40 ms. The user over the bound changed every run. The bound still needs one quiet run. The seed phase, with few keys, was over 50 ms in two of the three runs, which fits the builder's F-2 note about a fixed per-statement cost. Worth the interleaved A/B (`scratchpad/p1t04q/ab_mix.sql`) when the machine is quiet.
- **Audit `count(*)`.** 9.5 s for the Founder and 8.9 s for the Admin, on 10,266 rows, close to the 8 s statement timeout. That is D-6: the audit page must not show an exact count.
- **Opportunity readers.** 415 ms for 200 people, still the loop (D-4).

## Housekeeping

- `kdb-t4qq` was removed (`removed kdb-t4qq`). No other container was used. No shared stack, no e2e, nothing remote.
- Scratch files are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t4qq\`:
  - the probes: `seedparity.sql`, `old_badges.sql`, `audit_d1.sql` and `explain92.sql`;
  - the mutants: `M1..M4*.sql` and `mut.sh`;
  - the proposal: `90_perf_qa_proposed.test.sql`;
  - the logs: `all.log`, `perf.out`, `mut.out`, `seedparity.out` and `explain92.out`.
- `git status --short` before this report: empty.

FAIL

## Round 2 re-check (combined QA and security)

Reviewer: qa-tester, doing the QA and security re-check in one report as the coordinator asked. Head `da7cfdf`: the builder's round 2 plus a merge of p1-foundation `5397fe0` (P1-T14, T15, T16 and T19).

Where each result came from:
- My own database, `kdb-t4qq`, on a fresh `up` of the head (51 migrations). It has since been removed.
- CI run 51465784165.
- No shared stack, no local e2e, nothing remote.

The round-1 verdict above stays as it was. This section supersedes it.

### Gates

| Gate | Result |
|---|---|
| CI on `da7cfdf` (run 51465784165) | all 4 jobs success. `Files=84, Tests=6559 ... Result: PASS`; e2e `107 passed`; web `1059 passed`; spec check and key guard pass; edge functions pass |
| `kdb.sh all t4qq` on a fresh up | `kdb summary: files=84 tests=6559 failed_files=1`. The only failure is the known stand-in gap `auth/session_check #10`. `rls/90_perf` 52/52, `threads/10_security_r2` 31/31, `triggers/qa_p1t16_r2_probes` 10/10 |
| Files changed against p1-foundation `5397fe0` | The P1-T04q files (02d, `90_perf`, `supabase/perf/*`, `scripts/perf.sh`, the reports, `alerts/03_audit_ignore`) plus two test edits outside the write list: `threads/10_security_r2` and `triggers/qa_p1t16_r2_probes`. No merged migration was edited; 02d is not on p1-foundation. `git status --short` is empty |

### QA

**1. The restated `audit_log_select`.**

The new text is `(my_role() = 'founder' or table_name in (select private.reach_audit_tables())) and (<not a remark table> or (select can_read_audit_content(id)))`. It is the same rule as 05d:
- `reach_audit_tables()` returns the Portal Admin's tables only when `my_role() = 'portal_admin'`;
- otherwise it returns an empty set.

So the dropped `my_role() = 'portal_admin' and` adds nothing. A NULL `table_name` is in no set, so that row stays hidden from the Portal Admin, as before.

*My own probe*, `scratchpad/t4qq/audit_r2.sql`. Setup:
- the seed, plus 28 remarks raised through `start_thread` (tasks, brands, an HR person remark and a page);
- changes to settings and services;
- one direct `export` row with a NULL table_name;
- in one rolled-back transaction: the hash of every visible id for 15 users (the 14 seeded users and an unlinked login), then 05d's text put back, then the same hash again.

```
 founder        | same t | 667:f56382eb35942ffd1ce138179071ff09 calls=445  | 667:f56382eb35942ffd1ce138179071ff09 calls=445
 portal_admin   | same t | 133:cb0a74329ef8cfacb92188aa26ee30e1 calls=2    | 133:cb0a74329ef8cfacb92188aa26ee30e1 calls=1344
 unlinked login | same t | 0:- calls=2                                     | 0:- calls=1344
 (the other 12 roles: 0 rows in both forms)
 users 15 | differ 0
```

*The pins.*
- #47 compares every user's rows over every audit row against 05d's expression, run as postgres with the user's claims. That is a sound oracle: it is the old text itself, not a copy of the new one.
- #48 makes #47 non-vacuous: the Founder reads remark-table rows and the Portal Admin reads rows of its tables.
- Mutant R1 (below) is caught by #47.

*EXPLAIN*, on the 92 fixture: 10,266 audit rows, 1,500 of them remark rows. I took the plans twice, first with the stale statistics a test run leaves behind (reltuples 82, relpages 38), then after an ANALYZE.

```
founder latest 50:   Index Scan using audit_log_at_id_idx (est rows=1028) actual 50; SubPlan 3 (can_read_audit_content) never executed; 2.308 ms
founder next 50:     Index Scan using audit_log_at_id_idx (est 343), inner Index Scan for the keyset row; 1.114 ms
admin own tables 50: Index Scan using audit_log_at_id_idx (est 251) actual 50; 14.555 ms
admin latest 50:     Index Scan using audit_log_at_id_idx (est 1028) actual 50; 15.588 ms
after ANALYZE, founder latest 50: Index Scan using audit_log_at_id_idx (est 5081); 0.472 ms
```

Round 1 got a sequential scan with 1,500 content checks (4,102 ms); that is gone.

*Pins #49 and #50 are sound:*
- **The 120 calls rows.** They are inserted last in one transaction, so they hold the highest ids. Ordering by `at desc, id desc` then makes them the 50 newest rows, whatever `at` is.
- **Zero content checks.** On those pages, 0 calls of `can_read_audit_content` can only happen with an index walk. A sequential scan checks all the remark rows.
- **The estimate check.** "The estimate is at least 25% of the unfiltered estimate" does not depend on the statistics. Under 05d's text it is under 1%.
- **The ANALYZE.** The in-test `analyze public.audit_log` changes only planner statistics, which survive the rollback (reltuples and relpages). That can only push later plans towards index walks. No pgTAP file asserts a time, so it cannot change another file's result.
- **The red check.** Mutant R4, which puts 05d's text back, fails #2, #49 and #50.

**2. D-1: the Portal Admin's branch as a set, with the same rows.**
- 133 rows with the same hash (`cb0a7432…`) in both forms, as in round 1's seed probe.
- current_person_id plus can_see_audit_row calls: 2 now, against 1,344 under 05d's text.
- #50 pins it: no `can_see_audit_row` and no `can_read_audit_content` call, and at most 4 `current_person_id` calls.

**3. My L-1 rows: applied, and the mutants die.**
- The rows and the spot test are in `90_perf` verbatim (checked by string match against my files).
- I reran my round-1 mutants on the head:

```
M1_dept_grant_never_expires            plan=1..52 ok=48 not_ok=[ 28 30 34 51 ]
M2_unit_grant_never_expires            plan=1..52 ok=49 not_ok=[ 28 34 51 ]
M3_brand_grant_never_expires           plan=1..52 ok=49 not_ok=[ 28 34 51 ]
M4_dept_delegation_lead_access_ignored plan=1..52 ok=49 not_ok=[ 28 34 51 ]
```

**4. The A-B-A-B rewrite of #17 is not vacuous.**
- **A real difference.** In a copy of `90_perf` I replaced the no-match search in `oracle_pairs()` with `select count(*) from public.brands`, so both pairs differ for real. #17 then fails (`plan=1..52 ok=51 not_ok=[ 17 ]`). The harness does compare non-empty call maps.
- **A deterministic oracle** (calls that depend on the needle) differs in both pairs, so it is still caught.
- **The cost of the change.** A difference that shows in only one of the two pairs now passes. That is the accepted price of removing the CI flake, and it only matters for an oracle that is itself not deterministic.

**5. The drift pins.**
- **#51, L-2.** It covers the 11 copies, the 25 rules they copy, and the three parent policies. Mutant R2 (a one-line edit to the rule `private.unit_ids`, so that unit grants never expire) is killed by #51 and #28. My M1 to M4, on the copies, are also killed by #51. The failure row names the function and both md5 values.
- **#52, I-2.** Mutant R3 (a new definer function that calls `private.visible_brands()`) is killed by #52 only.
- **Info:** #52 matches only definer bodies that name `visible_*` directly. An invoker helper that calls `visible_*` and is itself called from definer code would slip past it. No such helper exists today: grep finds `visible_` in no migration but 02d, and in 02d only in the 21 policies and the definitions. Worth one line in a later pin.

**6. The two test edits outside the write list.**
- **`threads/10_security_r2` (H-1 pin).** The expected policy text is the new text exactly: the same three parts, with `table_name IN (SELECT private.reach_audit_tables())` in place of the per-row call. The other 30 tests are unchanged. That is the right update; it pins the shape the 02d comment says later tasks must keep.
- **`qa_p1t16_r2_probes` #8 and #9.** These are valid fixes and do not weaken P1-T16's leak check:
  - #8 and #9 test that an error inside promote_close's reader block comes out, and that a swallowed sentinel stops the call. Since 02d, `record_readers('task', …)` never calls `person_sees`, so the injected failure has to go into `readers_of` too. The intent and the expected SQLSTATEs (22012, XX000) are unchanged, and #10 still checks that no stand-in login is left behind.
  - The leak check itself is still tested by #7, unchanged: the Business Head cannot carry the remark to a sales executive who has never signed in (42501). #7 runs on the real `readers_of`.
  - #7 passes only if `signed_in_people()` counts promote_close's stand-in logins (a random `auth_user_id`, no `auth.users` row, so not banned). If it left them out, both lists would lose the sales executive and the check would wrongly pass, so #7 would fail.

**7. `perf.sh` once on my kdb.** The other kdb containers ran at 0 to 103% CPU; kdb-t4qq was idle.

```
90_perf_timing: PERF PASS: all 112 timings within their bounds (worst seed 65.9 ms talent / 100; large 67.3 ms tl / 1000, list 32.9 / 500)
91_thread_badges: every timing under its bound
   50 task keys, remarks on every key  max 18.81 / 50
   seed                                max 45.91 / 50
   worst case (86 remarks)             max 48.77 / 50
92_readers_audit: PERF PASS: all 51 bounded timings within their bounds
   record_readers: brand 5.4 | page people 3.8 | page tasks 3.1 | person 3.1 | project 9.8 | task 16.5 (bound 50); opportunity 381.8 (loop, no bound)
   audit_log: founder latest 50 0.5 | founder next 50 0.9 | admin own tables 4.7 (bound 100); founder count 2618.4 | admin count 14.2 | admin latest 50 4.4 (no bound)
   children worst: brand_members 16.3 | calls 15.7 | task_events 49.1 (bound 100)
perf rc=0
```

Every bound is met. Round-1 defects 1 and 2 are closed.

The badge bound is met in this run, but on a loaded machine the seed and 86-remark phases sit close to 50 ms (45.9 and 48.8 ms). One quiet run would settle it. Per the coordinator, that does not block.

### Security

**The new policy text leaks nothing.**
- **Visibility.** Who sees what is unchanged: 0 differences for 15 users on my probe; #47 covers every user and row on the 90_perf fixture.
- **Shape.** The policy is still one permissive SELECT policy, `to authenticated`, with no delete policy. `audit_log_update` is still `false`, and the insert policy is unchanged.
- **Where the Portal Admin's access now lives.** It rests on the role filter inside `reach_audit_tables()`. Mutant R1 removes that filter, and #9, #42 and #47 kill it, so a regression there fails CI.
- **Function calls.** The policy calls only:
  - `my_role()` and `reach_audit_tables()`, both already granted to authenticated and pinned in round 1;
  - `can_read_audit_content`, unchanged from 05d and with its cost kept (the cost pin in 90_perf §7).
- **Order of checks.** Security quals still run before a caller's own quals, so the cost hint and the new plan change no row-level exposure (round-1 security §4).
- **The oracle.** The I-1 note (audit volume can be estimated from timing) still applies. It now covers the Founder's index walk as well. It was accepted as Info in round 1 and needs no action.

**No new definer paths.** Round 2 adds no function, grant or revoke to 02d. The diff `5aea3b3..da7cfdf` of 02d is one `alter policy` plus comments. #52 now pins that no definer function or view calls `private.visible_*`.

**Mutants, this round (4, the cap).** Each was inserted at the top of `90_perf`'s transaction (`scratchpad/t4qq/R*.sql`):

```
R1_reach_audit_no_role_filter     plan=1..52 ok=49 not_ok=[ 9 42 47 ]
R2_unit_ids_grant_never_expires   plan=1..52 ok=50 not_ok=[ 28 51 ]
R3_definer_calls_visible          plan=1..52 ok=51 not_ok=[ 52 ]
R4_policy_back_to_05d             plan=1..52 ok=49 not_ok=[ 2 49 50 ]
```

The #17 harness check and the reruns of my round-1 M1 to M4 are not new mutants.

**Deferred by the coordinator, not blocking:** D-3, D-4, D-6 and D-7.

### Open (Info only)

- #52 does not catch a call to `visible_*` made through an invoker helper (item 5).
- The badge bound is close to 50 ms on a loaded machine (item 7).

### Housekeeping

- `kdb-t4qq` was removed (`removed kdb-t4qq`).
- Scratch files are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t4qq\`: `audit_r2.sql`, `explain_r2.sql`/`.out`, `R1..R4*.sql`, `H17_harness.test.sql`, `mut_r2.out`, `mut_l1_r2.out`, `perf_r2.out` and `all_r2.log`.
- Only this section of this report was written. Nothing was committed.

PASS

## Round 3 re-check (combined QA and security, delta)

Reviewer: qa-tester. Head `7d7e425`: p1-foundation with P1-T07 merged in (`b11d8d8`), plus 02e (`20261224210000_02e_rls_perf_portal_admin.sql`) and the 90_perf update.

Where each result came from:
- My own kdb, `kdb-t4qq`, on a fresh `up` (57 migrations). It has since been removed.
- CI run 51478793701.
- No shared stack, no local e2e.

### Gates

| Gate | Result |
|---|---|
| CI on `7d7e425` (run 51478793701) | all 4 jobs success. `Files=100, Tests=11090 ... Result: PASS`; e2e `107 passed`; web `1075 passed` |
| `kdb.sh all t4qq` on a fresh up | `kdb summary: files=100 tests=11090 failed_files=1`. The only failure is the known stand-in gap `auth/session_check #10`. `rls/90_perf` 53/53; `rls/43_role_portal_admin` 323/323 |

### 1. The three copies match P1-T07's rules, with no other change

*P1-T07's rules.* I compared each of P1-T07's four rules in `07_write_grants` with its previous definition (02c), line by line. The only change in each is the Portal Admin exclusion:
- `department_ids` and `unit_ids`: `private.me() m where m.role <> 'portal_admin'`;
- `reach_brands`: the same;
- `can_see_brand_row`: `when me.role = 'portal_admin' then false`.

No later migration redefines any of the four.

*The copies.* I compared each copy in 02e with 02d's:
- The header is identical: signature, `stable security definer`, `search_path = public, pg_temp`, `rows 10`.
- The body is 02d's text unchanged, wrapped as `select h.id from (<02d body>) h (id) join public.people x on x.id = h.id and x.role <> 'portal_admin'`. That is the exact inverse of "`me` is empty for the Portal Admin".
- The owner-only revoke is restated.

The copies built on these three follow without a change of their own:
- `work_department_holders` and `work_unit_holders`;
- `delivery_holders`, whose AM branch needs the AM role, and whose other branch goes through `brand_reach_holders`;
- `readers_of`.

`readers_of`'s brand branch lists only the all-brands roles and the AM, so the Portal Admin cannot come in through it.

*The drift pin.* The `90_perf` diff changes only `plan(53)`, the 7 hashes (4 rules, 3 copies), the new Portal Admin fixture and #35. No other pin or test was touched.

*Mutant.* I put back 02d's `department_holders`. The builder's two mutants had covered the brand and unit copies.

```
R5_dept_holders_back_to_02d  plan=1..53 ok=49 not_ok=[ 28 30 35 52 ]
```

### 2. Seed parity, plus a Portal Admin case: 0 differences

**Probe.** `seedparity.sql` as in rounds 1 and 2, plus `seedparity_pa_body.sql`, which adds the Portal Admin case. Everything is written as the owner before the comparison:
- live department (social media), unit (agency) and brand (b1) grants;
- a membership on b2;
- approvals covers from the social media TL and from the DMH who heads agency;
- a home department and unit of social media and agency.

```
plain seed:   BADGES 14 users differ 0 | READERS brand 6/0, opportunity 8/0, page 16/0, person 14/0, task 40/0 (records/differ) | CHILD TOTAL 294 pairs differ 0
PA case:      PA rows: 3 grants, 2 covers
              BADGES 14 users differ 0 | READERS brand 6/0, opportunity 8/0, page 16/0, person 14/0, task 40/0 | CHILD TOTAL 294 pairs differ 0 (rows seen 109)
              Portal Admin among the readers, set form / P1-T09 loop: brand 0/0, opportunity 0/0, page 1/1, person 0/0, task 1/1
```

**Reading it.**
- The Portal Admin still reads one page and one task. Both forms agree on them, so they come from rules P1-T07 did not change (that page's roles, and the Portal Admin's own task), not from the owner-written rows.
- None of the grants, the membership, the covers or the home department adds a reader in either form.

### 3. Other P1-T07 changes leave no mirrored copy stale

P1-T07's five migrations redefine these objects:
- `alerts_update` (a policy);
- `access.delegates_of`, `call_edge_function`, `column_guard_rules` and `cron_signature`;
- `department_ids`, `guard_attachment_insert`, `guard_message_attachments_checked` and `import_cell`;
- `reach_brands`, `unit_ids`, `can_decide_access_request` and `can_read_thread_file`;
- `can_see_brand_row`, `delegated_to_me` and `import_rows`.

Of these, only the four reach rules are among the rules 02d mirrors, and #52 pins all four.

*Delegations.* The delegation split (`delegated_to_me`, `delegates_of`, `can_decide_access_request`) is used by workflow guards, access requests and the people helpers. It is not used by any rule that `readers_of`, the `*_holders` or `readable_record_ids` invert:
- the holders' delegation branches copy the delegation branches of `department_ids` and `unit_ids`, which are unchanged apart from the exclusion;
- access-request records go through the P1-T09 loop, which uses the real rules.

*Revokes and grants.* P1-T07's revokes and grants touch notifications, the write grants of refusing tables, attachments, `import_cell`, `import_rows`, `column_guard_rules` and the cron functions. None of them touches `visible_*`, `reach_audit_tables`, `readable_record_ids`, `readers_of` or the holders. grep finds no mention of those names in P1-T07's files.

`can_read_thread_file` (storage) is not in any reader path that 02d copies.

### Security

**02e opens nothing.**
- **Scope.** It narrows three owner-only definer functions. No new function, grant, policy or path to a definer function.
- **Effect.** Visibility itself is unchanged, because policies and notify use the real rules. The readers list (pickers, promote's leak check) now agrees with `person_sees` for the Portal Admin.

### Housekeeping

- `kdb-t4qq` was removed.
- Scratch files are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t4qq\`: `seedparity_pa_body.sql`, `r3_seedparity_body.out`, `r3_seedparity_pa_body.out`, `R5_dept_holders_back_to_02d.sql` and `all_r3.log`.
- Only this section of this report was written. Nothing was committed.

PASS

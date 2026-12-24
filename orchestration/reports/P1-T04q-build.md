# P1-T04q build report (round 1)

Access check performance, round 2. Branch `p1-t04q` from `p1-foundation` at `0a5843c` (P1-T09 merged). Nothing is committed.

Where each result came from:
- the parity runs (§3) used a private scratch container, `p1t04q-scratch`, which has since been removed;
- the pgTAP files and the relative timings (§4, §5) used my kdb database, `kdb-p1t04q`, per the "Per-agent databases" rule;
- the final `bash scripts/perf.sh` on the shared stack was **not run** (follow-up F-1): the speed rules of 2026-12-23 keep the shared lock for gen types and CI e2e debugging only, and the coordinator asked me to wrap up.

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261223190000_02d_rls_perf.sql` | New. (A) The select policies of 21 child tables read their parent's visible ids once per statement. (B) A set-based content check, and thread badges built on it. (C) `threads.record_readers` built from the record's row, with no claim switching, for task, brand, project, page and person. (D) Indexes on audit_log (at, id), a planner cost on the per-row audit checks, and `private.reach_audit_tables()`. (E) No audit row is written for an update that changes only `last_read_at`. (F) Grants. |
| `supabase/tests/rls/90_perf.test.sql` | The 200 hidden rows now go in after the parity section. 26 new tests (19 to 45), in sections 4 to 7. The fixture moves b5 and b6 to the seed's AM (a08), so #14 (am=6) holds on either seed. Based on P1-T04b's version (b192f70, the second fictional AM), as the coordinator asked. |
| `supabase/perf/90_perf_timing.sql` | `analyze` is limited to brands, tasks and people. The hidden brands' AM is a second, fictional AM, so the file still runs after P1-T04b's AM guard. |
| `supabase/perf/91_thread_badges.sql` | The worst case is now bounded at 50 ms. New phase: 50 task keys with remarks on every key, bounded at 50 ms. |
| `supabase/perf/92_readers_audit.sql` | New. Bounds for record_readers with 200 people, the audit_log pages and the child tables on the large fixture. |
| `scripts/perf.sh` | Refuses to run when DOCKER_HOST is set, when DOCKER_CONTEXT is anything but default, when the default context is not a local engine, or when the container is not this project's Supabase DB. It always uses `--context default`. A note says to hold the lock. |
| `orchestration/reports/P1-T04q-build.md` | This report. |

No other file changed: no merged migration, seed, spec, LOG.md, BUILD_PLAN.md or `web/`. No new dependency.

## 1. Result

| Acceptance item (BUILD_PLAN P1-T04q) | State | Evidence |
|---|---|---|
| Identical RLS results before and after (P1-T04p QA method) | Met | §3. Small and large fixtures, 0 differences in rows, values, badges and readers |
| Child tables of the rebuilt parents through the parent's reach sets | Met | 02d A, 21 child policies. 90_perf #19 to #27 |
| Badges for 50 task keys, remarks on every key, under 50 ms for every seeded user | Much faster; bound not shown | On loaded kdb, medians 17.3 to 112.6 ms (P1-T09's function: 311 to 3,300 ms). The shared-stack run that decides the bound was not done (F-1). §4 |
| Readers as a set, so record_readers needs no claim switching | Met for task, brand, project, page, person | 02d C. Other types keep the per-person loop (D-4) |
| record_readers for 200 people under 50 ms | Met on kdb for every bounded type | 14.9 to 31.6 ms (before: 748.8 to 7,668.0 ms). §4 |
| audit_log index on at, or id pagination | Met | (at, id) and (table_name, at, id) indexes, keyset pages, a planner cost on the per-row checks. Founder latest 50: 11,588 ms to 1.2 ms. §5 |
| Portal Admin audit branch set-based | Prepared, not applied | `private.reach_audit_tables()` is ready. The policy text belongs to P1-T04b's 05d (D-1). 240 ms to 1.9 ms measured. §5 |
| Stop auditing last_read_at-only updates (R2-L2) | Met | Mark-read writes 0 audit rows (before: 2). §6 |
| Audit volume review with a proposal | Done | §6, D-3 |
| 90_perf parity speed-up | Met | The 200 hidden rows are inserted at the start of section 3, after parity |
| perf.sh hygiene | Met | §7 |
| No timing oracle in search | Unchanged | 02d touches no search function and no brands, tasks or people policy |
| Each bound met in `bash scripts/perf.sh` | **Not shown** | kdb runs fail bounds under machine load. 90_perf_timing, which 02d does not touch, also fails there. F-1. §4 |

## 2. What changed (`20261223190000_02d_rls_perf.sql`)

**Version.** The file was first numbered 170000, which clashed with P1-T14's `20261223170000_06_triggers_work.sql` (PR #12). I renamed it to 190000 at the coordinator's request. It now sorts after every Phase 1 migration in flight: T11 170200, T15 175000, T16 176000, T17 175900/180000, and P1-T04b's 05d 160000.

**Check against the in-flight worktrees.** I read their migration files, uncommitted ones included.
- None of them alters any of the 21 child policies 02d rebuilds.
- None alters the tasks, brands, projects, opportunities or audit_log select policies.
- None redefines thread_badges_for, record_readers or can_read_record_content.
- P1-T16's 176000 *calls* `threads.record_readers`. 02d returns the same set (§3).
- P1-T15's 175000 adds record types via `threads.record_types()`. For types other than task, brand and project, 02d's set check falls back to `can_read_record_content` id by id, and `readers_of` falls back to the loop, so new types compose.
- T15, T16 and T17 carry P1-T13's `08_alerts_engine` (`audit.ignored_columns`). See §6.

**A. Child tables.**
- `private.visible_brands/tasks/projects/opportunities()` are SECURITY INVOKER: each selects the parent's ids under the caller's own parent policy.
- 21 child select policies use `x in (select private.visible_*())`, a hashed subplan built once per statement, in place of a `can_see_*` call per row.
- They read through the parent's policy, so they follow any later change to it.
- alerts, attachments and reviews are unchanged (D-5).

**B. Badges.**
- `private.readable_record_ids(type, ids[])` is the set form of `can_read_record_content`. Tasks, brands and projects use 02c's set expressions; other types use the per-id check.
- `thread_badges_for` is rebuilt on top of it, with the same signature, grants and output.

**C. Readers.**
- "Holder" sets invert each reach rule: signed in with access and not banned; department, unit, brand reach, delivery, project and line (6 levels), plus delegations.
- `private.readers_of()` builds a task's, brand's, project's, page's or person's readers from them.
- `threads.record_readers` uses it, and P1-T09's loop otherwise.

**D. Audit reads.**
- The two indexes.
- `alter function ... cost 10000` on `can_see_thread_audit_row`, `can_see_audit_row` and, when present, P1-T04b's `can_read_audit_content`. This is a planner hint only; the answers are unchanged.
- `private.reach_audit_tables()`.
- `audit_log_select` is **not** changed.

**E. Audit volume.**
- `audit.ignored_columns()` keeps P1-T13's name and contract, plus `thread_participants.last_read_at`.
- `audit.log_row_change()` is byte-identical to P1-T13's.

**F. Grants.**
- visible_* and reach_audit_tables go to authenticated and service_role.
- The other new private functions are owner only.

## 3. Visibility parity (P1-T04p QA method, private scratch container, since removed)

The small fixture: 32 users, the seed plus child rows and remarks. Before snapshot, 02d applied, after snapshot, all in one rolled-back transaction:

```
REACH   | 219 | 0
SETCHK  | 224 | 0
ROWS    | 4128 same | 0 differ | 28532 | 28532 | 0 err
VALS    | 21796 | 0
BADGES  | 32 | 0 differ | 0 errs | 241153 chars | 25 distinct
READERS | 228 | 0 differ | 1655 readers | 152 distinct lists
```

The large fixture (4,000 hidden brands and 1,000 hidden tasks):

```
SETCHK  | 70 | 0
ROWS    | 243 | 0 | 25211 | 25211 | 0
VALS    | 3725 | 0
BADGES  | 32 | 0 | 267153 chars
READERS | 228 | 0 | 1655
```

The snapshots themselves sped up:
- small fixture: 14:52 to 12:52, and 6:10 to 31 s;
- large fixture: 6:44 to 4:02, and 9:39 to 15.9 s.

90_perf holds the same equalities as tests:
- #19 to #27: children;
- #28 to #33: readers equal P1-T09's loop, edge people, zero person_sees calls;
- #34 to #39: badges;
- #40 to #45: audit.

**Mutants** (kdb, each applied inside 90_perf's transaction). I ran 7 before the "at most 4" rule reached me, then stopped. M8 and M9 did not run. All 7 were killed:

```
M1_no_ban: killed by tests [28 30 32 ]
M2_no_dept_delegation: killed by tests [28 30 ]
M3_line_5: killed by tests [28 ]
M4_task_no_projects: killed by tests [34 37 ]
M5_visible_brands_definer: killed by tests [20 22 23 26 ]
M6_ignore_muted: killed by tests [43 45 ]
M7_delivery_no_role_filter: killed by tests [28 ]
```

## 4. Timings (kdb only, relative; the machine was heavily loaded)

`docker stats` during the after-run:
- kdb-p1t04q 114%, kdb-p1t15 101%, kdb-t17 99%, kdb-be13 89%;
- kdb-t04b 41%, kdb-t11 39%, the shared DB 38%.

90_perf_timing (queries 02d does not change) measured 218.8 ms worst here, against 30.2 ms on the shared stack in P1-T04p. So the absolute kdb numbers do not decide the bounds; the interleaved A/B below does.

**Badges A/B.** P1-T09's function against 02d's, interleaved in one transaction. 50 task keys, each with a remark. 10 runs each, in ms:

```
 founder        | old min 175.5  med 311.4  | new min 3.4  med 17.3  | same t
 business_head  | old min 199.6  med 381.2  | new min 3.1  med 17.3  | same t
 dig_mkt_head   | old min 856.9  med 1205.3 | new min 21.1 med 80.6  | same t
 operations_head| old min 2126.4 med 3197.3 | new min 22.0 med 66.0  | same t
 sales_head     | old min 1030.4 med 2042.3 | new min 23.4 med 82.2  | same t
 sales_exec     | old min 1725.2 med 2741.2 | new min 47.0 med 112.6 | same t
 sales_ops      | old min 1268.2 med 1904.4 | new min 46.1 med 64.3  | same t
 account_mgr    | old min 1446.6 med 2458.7 | new min 48.7 med 111.4 | same t
 team_lead      | old min 759.8  med 1415.6 | new min 43.1 med 88.9  | same t
 employee       | old min 1176.4 med 1534.3 | new min 48.2 med 63.9  | same t
 hr             | old min 1623.3 med 2146.4 | new min 47.7 med 71.8  | same t
 talent         | old min 1643.1 med 2611.5 | new min 49.0 med 78.4  | same t
 finance        | old min 1210.9 med 2114.7 | new min 36.8 med 59.7  | same t
 portal_admin   | old min 1513.1 med 3300.3 | new min 49.3 med 81.2  | same t
```

That is 18 to 48 times faster with identical output. Every minimum is under 50 ms; the medians on this load are not.

91's seed-page phase (40 tasks, 6 brands, 4 opportunities) was noisy:
- before 02d: 4.7 to 112.2 ms;
- after 02d: 3.9 to 513.6 ms, on a separate run.

An interleaved A/B of that phase is ready but was not run (F-2).

**record_readers, 200 people with access** (92, median of 5, ms):

| what | before | after | bound |
|---|---|---|---|
| task KG-1001 (8 readers) | 7,668.0 | 31.3 | 50 |
| brand Demo Foods (8) | 1,798.3 | 14.9 | 50 |
| project PERF-P1 (28) | 6,714.2 | 31.6 | 50 |
| page people (3) | 811.2 | 16.3 | 50 |
| page tasks (196) | 1,220.0 | 18.1 | 50 |
| person, the Employee (1) | 748.8 | 31.4 | 50 |
| opportunity (4), still the loop | 818.8 | 1,612.0 | none |

**Child tables, large fixture, full read** (worst user, ms; the before-run used 4 users, the after-run all 14):

| table | before | after | bound |
|---|---|---|---|
| brand_members | 3,281.2 | 48.4 | 100 |
| calls | 4,392.3 | 93.1 | 100 |
| task_events | 19,461.2 | 144.3 (dmh), 129.4 (oh) | 100 |

## 5. audit_log reads

The 92 fixture has 10,266 audit rows: 1,500 on remark tables and 133 that the Portal Admin can see. Before 02d, on kdb: Founder latest 50 6,248 ms, keyset page 7,964 ms, count 5,080 ms.

`EXPLAIN ANALYZE` on kdb, 4,058 rows (1,250 on remark tables):

```
Founder latest 50, indexes, default cost:        Seq Scan + top-N heapsort   Execution Time: 11588.380 ms
  same after ANALYZE:                            Seq Scan + top-N heapsort   Execution Time: 13408.919 ms
  cost 1000:                                     Seq Scan                    Execution Time: 14770.050 ms
  cost 10000 (02d), latest + keyset page:        Index Scan using audit_log_at_id_idx (rows=50)   Execution Time: 1.221 ms
Portal Admin, own tables, current policy:        Bitmap Index Scan on audit_log_table_at_id_idx   Execution Time: 240.196 ms
Portal Admin, own tables, D-1 policy:                                                             Execution Time: 1.874 ms
Portal Admin, no table filter, D-1 policy:                                                        Execution Time: 2.462 ms
```

The indexes alone do not help. The planner walks the index only when it knows the per-row check is expensive, so 02d sets the cost to 10000, and 90_perf #40 pins it. A later `create or replace` of these functions without COST would quietly reset the cost to 100; #40 catches that.

**What is left.**
- `count(*)` still checks every row: 12.4 s for the Founder and 22.0 s for the Admin, on loaded kdb (D-6).
- The Admin's page stays at about 200 ms until D-1.

**Composition with P1-T04b's 05d.**
- 02d sorts after 05d and leaves `audit_log_select` alone. It only adds indexes, a COST (including on 05d's `can_read_audit_content` when present) and a new function.
- I checked by reading: 05c and 05d change nothing that 02d changes. The only overlap is the brands AM column. The 90_perf fixture now sets b5 and b6 to a08, as P1-T04b's seed does, so #14 (am=6) holds on either seed.
- The run on a merged tree was **not done** (F-3). The scratch tree is ready: `scratchpad/p1t04q/comp`, p1-t04b's 8051701 plus my files. 02d must be renamed to 190000 there first.

## 6. Audit volume (R2-L2, P1-T09 decision 8)

`vol.sql` on kdb, audit rows written per step, before and after 02d:

```
before: start_thread | thread_messages=1, thread_participants=2, threads=2
        five replies | thread_messages=5, threads=5
        mark read    | thread_participants=2
        mute         | thread_participants=1
after:  start_thread | thread_messages=1, thread_participants=2, threads=2
        five replies | thread_messages=5, threads=5
        mute         | thread_participants=1        (mark read writes nothing)
```

An update that changes both muted and last_read_at is still recorded, with both columns (90_perf #45).

**Proposal (D-3).** The rest of the volume is the counter update on `threads` (last_message_at, message_count): one row per message, duplicating that message's own insert row.
- (a) Add both columns to `ignored_columns()`. I recommend this: it is derived data, and the message row already records who wrote what and when.
- (b) Keep them, and purge audit rows of remark tables older than 180 days through an approved retention job.

I did not apply either; the brief named only last_read_at.

**Composition with P1-T13** (`08_alerts_engine`, 140000, carried by T15, T16 and T17). 02d sorts later, so its `ignored_columns()` wins and keeps T13's `alerts.last_seen_at` row. At merge, T13's pin `alerts/03_audit_ignore.test.sql` (about line 89, `'{alerts.last_seen_at}'`) must expect `'{alerts.last_seen_at,thread_participants.last_read_at}'` (D-2). That file is not on this branch, so I did not edit it.

## 7. perf.sh

```
$ DOCKER_HOST=tcp://1.2.3.4:2375 bash scripts/perf.sh   -> perf.sh: refusing to run: DOCKER_HOST is set (only the local Docker engine is allowed)   rc=2
$ DOCKER_CONTEXT=desktop-linux bash scripts/perf.sh     -> perf.sh: refusing to run: DOCKER_CONTEXT is 'desktop-linux', not the default context   rc=2
```

- The script always uses `docker --context default` (npipe:// here). It refuses when the default context is not a local engine, or when the container lacks the project's Supabase CLI label (unless PERF_DB_CONTAINER is set).
- It checks that docker is on PATH; without that, a shell missing PATH printed a misleading message.
- 90_perf_timing's `analyze` now names only brands, tasks and people.

## 8. Tests run (kdb)

- `rls/90_perf.test.sql`, before the cost pin was added: `ok rls/90_perf.test.sql plan=44 ok=44 not_ok=0 errors=0`.
- The full suite on a fresh `up` of the final tree (02d at 190000):

```
$ bash kdb.sh up p1t04q <worktree>   ->  kdb kdb-p1t04q ready: 32 migrations
$ bash kdb.sh all p1t04q <worktree>
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=48 tests=4647 failed_files=1
(the one failure is the known stand-in gap auth/session_check #10; every other file passes, 90_perf plan 45 included)
```

- `python spec/spec.py`: `ok: 113 tables, 1561 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2477 schema tests`. No generated file changed (git status below).
- No `web/` file changed, so web typecheck and lint were not run.

## 9. Decisions needed

- **D-1** (P1-T04b, owner of 05d). In `audit_log_select`, replace `(select public.can_see_audit_row(table_name))` with `table_name in (select private.reach_audit_tables())`, in a migration that sorts after 02d. It gives the same rows (90_perf holds the two equal for every user) and takes the Admin's page from 240 ms to 1.9 ms.
- **D-2** (P1-T13 merge). `alerts/03_audit_ignore.test.sql` must expect the second row.
- **D-3.** Thread counter updates in the audit log: exclude them (recommended) or keep them with a 180-day retention.
- **D-4.** Extend `readers_of` to opportunity and the remaining types (an opportunity with 200 people takes 1.6 s).
- **D-5.** alerts, attachments and reviews still check `can_see_record` row by row: convert them later, or accept that.
- **D-6.** The audit page should not show an exact count.

## 10. Follow-ups (not done; the coordinator asked me to wrap up)

- **F-1.** `bash scripts/perf.sh` on a quiet shared stack, which decides the 50 ms badge bound and the 100 ms child bounds (task_events was 144 ms on loaded kdb). The new rules keep the shared lock for gen types and CI e2e only, so the coordinator must say where this run happens.
- **F-2.** The interleaved A/B of 91's seed-page phase, `scratchpad/p1t04q/ab_mix.sql`. 02d has a fixed per-statement cost for the reach sets, which may matter when there are few keys.
- **F-3.** The composition run on `scratchpad/p1t04q/comp`: 90_perf, threads/10_security_r2, the audit tests, the shape pins, rls/27 and 28.
- **F-4.** Mutants M8 (project holders, any role) and M9 (badges ignore visibility) did not run (the cap is 4).

## 11. Containers, shared stack, git

- The scratch container `p1t04q-scratch` was removed. `kdb-p1t04q` was taken down after the `all` run.
- The shared stack was not used.
- Nothing was committed, pushed or touched remotely.

```
$ git status --short
M scripts/perf.sh
 M supabase/perf/90_perf_timing.sql
 M supabase/perf/91_thread_badges.sql
 M supabase/tests/rls/90_perf.test.sql
?? orchestration/reports/P1-T04q-build.md
?? supabase/migrations/20261223190000_02d_rls_perf.sql
?? supabase/perf/92_readers_audit.sql
```

## Round 2

Round 1 was security PASS and QA FAIL. This round fixes QA defects 1 to 3 and applies the coordinator's
decisions: D-1 now, L-1, the 90_perf #17 flake, L-2 and I-2. Nothing is committed. Before the final runs I
merged p1-foundation at `5397fe0` (P1-T14, P1-T15, P1-T16, P1-T19) into the worktree, as the coordinator
asked: `git merge --no-commit --no-ff p1-foundation`. It merged cleanly with no conflicts. The merge is
staged, not committed (MERGE_HEAD is set), so the coordinator can commit it with this round.
`web/src/types/database.ts` came in from p1-foundation unchanged, and nothing else on this branch touches
it. `python spec/spec.py` left no diff.

Where each result came from: everything ran on my own kdb, `kdb-t4qb`. I did not use the shared stack, ran no
local e2e and touched nothing remote.

### R2.1 Changed files (this round)

| File | What |
|---|---|
| `supabase/migrations/20261223190000_02d_rls_perf.sql` (edited in place, not merged) | Section D (4): `audit_log_select` restated with 05d's three parts. `(select can_see_audit_row(table_name))` becomes `table_name in (select private.reach_audit_tables())` (D-1). The `my_role() = 'portal_admin' and` in front of it is dropped, because the set is empty for everyone else (the fix for defect 1). Header comments updated. |
| `supabase/tests/rls/90_perf.test.sql` | QA's proposed L-1 rows and spot test (#34), applied verbatim. #2 now expects audit_log among the reach-set users. #17 is interleaved. New #47 to #52. `plan(52)`. |
| `supabase/tests/threads/10_security_r2.test.sql` | **Outside my write list.** One pin, H-1 (the exact text of `audit_log_select`), now expects the restated policy. The rule is "if you change a behaviour another file pins, update that file in the same round". |
| `supabase/tests/triggers/qa_p1t16_r2_probes.test.sql` | **Outside my write list.** This is P1-T16's QA probe, which came in with the merge. Tests #8 and #9 inject a failure into the reader lists by replacing `threads.person_sees`. Since 02d, `record_readers` builds task readers in `private.readers_of` and never calls person_sees for a task, so the failure never fired and #8 and #9 failed on the merged tree. The probe now replaces `private.readers_of` with the same raising body as well. The intent is unchanged: an error inside the reader lists comes out, and a swallowed sentinel stops the call. 10/10 pass. P1-T16's `promote_close` leak check still works with the set form: its stand-in logins are in `signed_in_people` (a login, access, not banned), and its refusal test (#7) passes. |
| `supabase/perf/92_readers_audit.sql` | Header comment only. |
| `orchestration/reports/P1-T04q-build.md` | This section. |

The second-AM fix in `supabase/perf/90_perf_timing.sql`, which QA confirmed, is kept unchanged.

**Re-diff of every `create or replace` in 02d against the latest bodies** (on the merged tree):
- 02d replaces only `public.thread_badges_for`, `threads.record_readers`, `audit.ignored_columns` and `audit.log_row_change`. Its other functions are new.
- The latest earlier definitions are still in 07_threads (badges, readers) and P1-T13's 08_alerts_engine (the audit pair).
- `diff` against 08: only 02d's extra `thread_participants.last_read_at` row and comments differ. The trigger body is identical.
- No P1-T11, T14, T15, T16, T17 or T19 migration redefines any of these four.
- None of them redefines a reach helper that 02d mirrors: department_ids, unit_ids, work_*_ids, reach_*, delivery_brand, in_project*, in_line_of, can_see_*_row, can_read_record_content, can_see_page, can_see_thread_record, person_sees, person_has_access or current_person_id.
- None of them alters tasks_select, brands_select, projects_select, audit_log_select or any of the 21 child select policies.
  - P1-T17 changed only the delegations policies, guards and notify. A grant is revoked by setting `expires_at = now()`, which the holder functions already treat as lapsed.
  - P1-T14 changed only the `task_events_insert` and `reviews_insert/update` write policies.
  - P1-T15 adds record types through `threads.record_types()`. For those types `readers_of` returns null (the loop is used) and `readable_record_ids` checks per id.
- The new md5 pin (#51) now holds every one of these bodies, so a later change fails CI.

### R2.2 Defect 1: the Founder's audit page (index walk, content check only on returned rows)

**Cause.** 05d's text has two `(select my_role()) = <role>` terms. The planner gives each one the default
selectivity of 0.5%. So the Founder's policy was estimated at well under 1% of the table, and how many rows that meant depended on the
statistics:
- QA saw rows=4 out of 10,266. A LIMIT 50 walk of `audit_log_at_id_idx` then looked like a full scan, so the planner chose a seq scan with
  1,500 content checks and a sort.
- On my kdb the same text was estimated at 37 to 112 rows. Then the walk was chosen and took 2 ms.

The estimate is that unstable because a rolled-back ANALYZE updates `reltuples`/`relpages` in place. It
survives the rollback, so kdb and CI see stale densities.

**Fix.** The role part is now `(select my_role()) = 'founder' or table_name in (select private.reach_audit_tables())`.
- The `x in (subplan)` term is costed at 0.5, so the policy is estimated at about half the table whatever the statistics: 2,458 to 7,548 rows of 10,266 in my plans.
- The Founder's page always walks the index and stops after 50 visible rows.
- The AND/OR order keeps the table-name test before `can_read_audit_content`, so the content check runs only on remark rows that the walk passes.

**EXPLAIN (ANALYZE), merged tree, 92 fixture (10,266 rows, 1,500 remark rows):**
```
OLD (05d) founder latest 50: Index Scan using audit_log_at_id_idx (rows=37 est) actual 50   Execution Time: 2.012 ms   (stats-dependent; QA's run: Seq Scan, 4102.5 ms)
NEW founder latest 50:       Index Scan using audit_log_at_id_idx (rows=2458 est) actual 50 Execution Time: 0.363 ms
NEW founder next 50:         Index Scan using audit_log_at_id_idx, Index Cond: (ROW(at, id) < ROW((InitPlan 4).col1, (InitPlan 4).col2)) (rows=819 est)  Execution Time: 0.740 ms
NEW admin own tables 50:     Index Scan using audit_log_at_id_idx (rows=601 est) actual 50  Execution Time: 4.435 ms
```
I compared plans across statistics states, before and after an in-transaction ANALYZE of audit_log (`probe_plans.sql`):
- The new text always gives an index walk for the Founder's latest and keyset pages.
- The old text's estimate moved between 25 and 112 rows.

**Same rows: hash compare against the old form** (merged tree, 92 fixture). I ran each query under 05d's text and then under the new text, in one rolled-back transaction (`probe_audit2.sql`):
```
 who     | page          | old (05d)                                     | new                                         | same
 founder | latest 50     | 50:265dc6a2cc02a80e52842fd4066365af cpi=1     | 50:265dc6a2cc02a80e52842fd4066365af cpi=1   | t
 founder | next 50       | 50:129ce453e53890f230282efeed85e5c3 cpi=2     | 50:129ce453e53890f230282efeed85e5c3 cpi=2   | t
 founder | whole         | 10266:6698889df3266790b15870a706b77e80        | 10266:6698889df3266790b15870a706b77e80      | t
 admin   | latest 50     | 50:a711096c... cpi=10068 ms=3485.1            | 50:a711096c... cpi=2 ms=5.8                 | t
 admin   | next 50       | 50:731fcc0c... cpi=10237 ms=4508.5            | 50:731fcc0c... cpi=4 ms=6.2                 | t
 admin   | own tables 50 | 50:a711096c... cpi=135 ms=33.5                | 50:a711096c... cpi=2 ms=4.7                 | t
 admin   | whole         | 133:cb0a74329ef8cfacb92188aa26ee30e1 cpi=10268| 133:cb0a74329ef8cfacb92188aa26ee30e1 cpi=2  | t
 emp     | all 5 pages   | 0 rows                                        | 0 rows                                      | t
```
The same 133 Portal Admin rows (`cb0a7432`, as in QA's seed probe). On the full read the Founder makes 1,500 content checks in both forms: every remark row has to be checked.

**Deterministic pins (90_perf §7):**
- **#47.** `audit_log_select` gives every user exactly the rows of 05d's text, evaluated as postgres with the user's claims, over every audit row.
- **#48.** Non-vacuity: the Founder reads remark-table rows and the Portal Admin reads rows of its tables.
- **#49.** The 120 newest rows are `calls` rows. ANALYZE of audit_log runs first, so the planner sees the real size. With that setup:
  - the Founder's latest 50 makes **0** `can_read_audit_content` calls;
  - the keyset next 50 also makes **0**;
  - a whole read makes at least 1;
  - plan shape, independent of statistics: the planner's row estimate for the Founder's read is at least 25% of the unfiltered estimate (05d's text: under 1%).

  Without the ANALYZE, one run of the then-current file (in the M2 mutant run) made 88 content checks on the keyset page. By then the table's density was stale after many rolled-back runs: reltuples 157, relpages 38, 3,031 rows on 313 pages. The ANALYZE fixes the planner's inputs and changes only statistics.
- **#50.** The Portal Admin's whole-table read and own-tables page make no `can_see_audit_row` and no `can_read_audit_content` call, and at most 4 `current_person_id` calls.

**Red before green.** I ran the file with 05d's policy text put back (`B0_old_policy`, the round-1 tree, not a mutant). Three tests fail:
- #2: the shape;
- #49: the Founder;
- #50: the Admin.

On the new text all 52 pass.

### R2.3 D-1: the Portal Admin's audit branch as a set

This is the same change as R2.2. With 05d's text the Portal Admin's 133 rows cost 10,268 `current_person_id` calls and 3,070 ms on the 92 fixture. With the new text they cost 2 calls and 14.6 ms, with identical rows (hash above). On the seed, QA's `audit_d1.sql` measured the identical D-1 text at 3 calls and 4.6 ms. In 92, "latest 50 of its tables" now takes 1.0 ms (round 1: 166.6 ms).

### R2.4 L-1: QA's 90_perf rows

I applied QA's proposed file verbatim: 3 lapsed grants (department, unit, brand), the exited TL as SEO lead, and spot test #34. QA's 4 mutants, rerun on my kdb, each inserted at the top of 90_perf's transaction:
```
none                                   plan=1..52 ok=52 not_ok=[ ]
M1_dept_grant_never_expires            plan=1..52 ok=48 not_ok=[ 28 30 34 51 ]
M2_unit_grant_never_expires            plan=1..52 ok=48 not_ok=[ 28 34 49 51 ]   (49: the stale-statistics flip described above, fixed since; 28/34/51 are the kills)
M3_brand_grant_never_expires           plan=1..52 ok=49 not_ok=[ 28 34 51 ]
M4_dept_delegation_lead_access_ignored plan=1..52 ok=49 not_ok=[ 28 34 51 ]
```
All 4 are killed by the readers parity (#28) and the spot test (#34). The new md5 pin (#51) also kills each of them, independently.
These are the round's 4 mutants. `B0_old_policy` is the round-1 baseline, not a mutant.

After the #49 fix, two more unmutated runs and one more B0 run on the same, by then stale, kdb:
```
none           plan=1..52 ok=52 not_ok=[ ]
B0_old_policy  plan=1..52 ok=49 not_ok=[ 2 49 50 ]
none           plan=1..52 ok=52 not_ok=[ ]
```

### R2.5 90_perf #17 (the P1-T07 CI one-off on Talent)

The two searches now run interleaved, A B A B, per user (`pg_temp.oracle_pairs()`). A user fails only when **both** pairs differ:
- a needle-dependent call count shows in every pair;
- a plan change inside the helpers' own queries between two statements (auto-analyze, a relcache invalidation) moves at most one pair.

The failure row prints the differing call map per pair, in the format `<who>: pair 1 {<function> <hidden calls>/<no-match calls>, ...} pair 2 {...}`. It did not fail in any of my runs, so there is no real example to show.

### R2.6 L-2: md5 drift pin (#51)

- **What it pins.** It hashes the body (carriage returns removed), volatility, security and settings of:
  - the 11 set-form copies: `readers_of`, `readable_record_ids`, `signed_in_people` and the eight `*_holders`;
  - the 25 rules they copy: can_see_task/brand/project_row, department_ids, unit_ids, work_department_ids, work_unit_ids, the 7 reach_* sets, delivery_brand, in_project, in_project_team, in_line_of, can_see_page, can_see_thread_record, can_read_record_content, threads.person_sees, person_has_access, current_person_id and private.me.

  It also hashes the expressions of `tasks_select`, `brands_select` and `projects_select`.
- **On a change.** Any change to either side fails CI. The failure row names each function or policy, with its current md5 and its pinned md5. The message says to update `readers_of`, the `*_holders` or `readable_record_ids` to match, and then the pin.
- **Why hash the body and not `pg_get_functiondef`.** The body hash does not depend on how the server formats function headers.

### R2.7 I-2: pin #52

The pin requires all three of these:
- no SECURITY DEFINER function body mentions `visible_(brands|tasks|projects|opportunities)`;
- no view mentions them;
- no table whose select policy uses them has FORCE ROW LEVEL SECURITY.

The allowed definer list is empty.

### R2.8 Same RLS results on the merged seed (coordinator item 4)

QA's `seedparity.sql`, unchanged, on a fresh `up` of the merged tree (51 migrations):
```
 BADGES  | 14 users | differ 0 | distinct_outputs 14 | chars 54474 | nonzero_open 384 | nonzero_unread 189
 READERS | brand 6 differ 0 | opportunity 8 differ 0 | page 16 differ 0 | person 14 differ 0 | task 40 differ 0
 CHILD TOTAL | 294 pairs | differ 0 | rows_seen 101
```
These are identical to QA's round-1 numbers. 90_perf §4 to §6 (child tables, readers, badges on the fixtures) pass on the merged tree (52/52).

### R2.9 `bash scripts/perf.sh` once on kdb-t4qb (merged tree)

The machine was loaded: `docker stats` showed kdb-t20 at 102% and kdb-t07 at 76%. kdb-t4qb itself was idle before the run.
```
== 90_perf_timing.sql: PERF PASS: all 112 timings within their bounds   (worst: seed 56.9 ms oh / 100; large 77.0 ms hr / 1000)   ok in 22 s
== 91_thread_badges.sql: every timing under its bound
   50 task keys, remarks on every key   max 48.31 (dmh) / 50
   seed                                 max 29.51 (hos) / 50
   worst case (86 remarks)              max 27.41 (tl)  / 50                                            ok in 7 s
== 92_readers_audit.sql (10266 audit rows, 1500 remark-table rows, 133 Portal Admin rows)
   record_readers: brand 5.2 | page people 3.3 | page tasks 3.6 | person 3.0 | project 10.5 | task 15.2 (bound 50); opportunity 348.3 (loop, no bound)
   audit_log: founder latest 50 0.6 | founder next 50 (keyset) 1.3 | admin latest 50 of its tables 1.0   (bound 100)
              founder count 3460.9 | admin count 4.1 | admin latest 50 (no table filter) 14.0   (no bound)
   children: brand_members worst 9.1 | calls worst 17.7 | task_events worst 38.3 (bound 100)
   PERF PASS: all 51 bounded timings within their bounds                                            ok in 37 s
rc=0
```
Every bound is met in this run, including the 50 ms badge bound (F-1). The worst badge median, 48.3 ms, is close to the bound on a loaded machine.

### R2.10 Gates

- `python spec/spec.py` (merged tree): `ok: 113 tables, 1581 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2501 schema tests`. No diff.
- Web gates: not run. This round changes no file under `web/`; the web files in the staged merge are p1-foundation's.
- Files I ran individually before the merge: `rls/90_perf`, `threads/10_security_r2`, `rls/qa_p1t04b_probes`, `rls/03_policy_shape_t04`, `rls/02_policy_shape` and `rls/01_grants`. All passed, after the #2 expectation was updated.
- `kdb.sh all` on a fresh `up` of the merged tree: see R2.12.

### R2.11 Notes and open items

- **A remark-filtered audit page is still slow.** For example `where table_name in ('threads', 'thread_messages') order by at desc limit 50`:
  - the planner prefers the (table_name, ...) bitmap and a sort, so it checks every remark row: 1,250 checks, about 2.4 s on 92, the same under 05d's text;
  - the planner costs each qual on every row and does not model the OR short-circuit, so I left it;
  - if the audit page offers a remark-table filter, it should page by keyset on `audit_log_at_id_idx` with the filter as a plain predicate, or the filter should be dropped. **Decision D-7** for the audit-page task.
- **The Founder's whole-table count** is still 3.5 s (1,500 content checks). That is D-6: show no exact count.
- **Opportunity readers:** 348 ms, still the loop (D-4).
- **ANALYZE in #49.** An in-transaction ANALYZE updates `reltuples`/`relpages` in place, and the rollback does not undo that (as with 90_perf's existing ANALYZE of brands, tasks and people). Later files may then overestimate audit_log's density. That only pushes plans towards index walks. Planner statistics only, no data.

### R2.12 Full suite and housekeeping

The first `all` on the merged tree found `triggers/qa_p1t16_r2_probes` #8 and #9 failing; R2.1 has the cause and the fix. The final run, on a fresh `up` of the final merged tree (timeout 2700 s), with the result lines for the files this round touched:
```
kdb kdb-t4qb ready: 51 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t04q
ok alerts/03_audit_ignore.test.sql plan=13 ok=13 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
ok rls/90_perf.test.sql plan=52 ok=52 not_ok=0 errors=0
ok threads/10_security_r2.test.sql plan=31 ok=31 not_ok=0 errors=0
ok triggers/qa_p1t16_r2_probes.test.sql plan=10 ok=10 not_ok=0 errors=0
kdb summary: files=84 tests=6559 failed_files=1
```
The only failure is the known stand-in gap, `auth/session_check` #10.

Housekeeping:
- `kdb-t4qb` was removed (`removed kdb-t4qb`). No other container was used.
- Scratch probes are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t4qb\`: `probe_audit2.sql`/`.out`, `probe_plans.sql`/`.out`, `mut.sh`, `M*.sql`, `B0_old_policy.sql`, `mut.out`, `mut2.out`, `seedparity_merged.out`, `perf.out`, `all.log` and `all2.log`.

`git status --short`: the staged p1-foundation merge (`M ` and `A ` entries, 151 files) plus these unstaged entries:
```
 M orchestration/reports/P1-T04q-build.md
 M supabase/migrations/20261223190000_02d_rls_perf.sql
 M supabase/perf/92_readers_audit.sql
 M supabase/tests/rls/90_perf.test.sql
 M supabase/tests/threads/10_security_r2.test.sql
AM supabase/tests/triggers/qa_p1t16_r2_probes.test.sql
```
The `A` on the P1-T16 probe is from the staged merge; the `M` is my edit.

## Round 3

Tree: p1-t04q at b11d8d8 (p1-foundation with P1-T07 merged by the coordinator), plus the changes below. Not committed.

### R3.1 Changed files
- NEW `supabase/migrations/20261224210000_02e_rls_perf_portal_admin.sql` (reserved range). 02d is not edited.
- `supabase/tests/rls/90_perf.test.sql`: plan 52 to 53; a Portal Admin fixture in section 5 and new test #35; the #51 md5 pins updated (the old #51 and #52 are now #52 and #53).

### R3.2 Diff against the latest rules (P1-T07)
`20261224203000_07_write_grants` redefines four rules that 02d's set form inverts. In each, the only change is the Portal Admin exclusion:

| rule (latest = 07_write_grants) | change | 02d copy that inverts it |
|---|---|---|
| private.department_ids | `me ... where m.role <> 'portal_admin'` | department_holders (and work_department_holders through it) |
| private.unit_ids | same | unit_holders (and work_unit_holders) |
| public.can_see_brand_row | `when me.role = 'portal_admin' then false` | brand_reach_holders |
| private.reach_brands | `me ... where m.role <> 'portal_admin'` | brand_reach_holders, and delivery_holders through it |

None of the copies uses the other functions P1-T07 changed: `delegated_to_me` (back to the raw predicate in 07_delegation_split), `access.delegates_of`, `can_decide_access_request` and the `alerts_update` policy. I checked that no latest body of any pinned rule or copy mentions `delegat*` (the delegation branches copy department_ids and unit_ids, not delegated_to_me), so these are not added to #51. `readable_record_ids` calls the `private.reach_*` sets and copies the policy text of tasks, brands and projects. That text did not change (the policy md5s still match), so it needs no change.

Did #51 catch the drift? Yes. On the merged tree before 02e, 90_perf gave `not ok 51` with exactly the four rules: can_see_brand_row f515c874..., department_ids f8373f29..., reach_brands bf2062bb..., unit_ids a58c7532... (pinned c43db437, 95e5fbc5, dde1c9bf, 6657a624). Nothing else failed: the seed fixture had no Portal Admin rows, so #28 had nothing to show.

### R3.3 The fix (02e)
`department_holders`, `unit_holders` and `brand_reach_holders` keep 02d's body text unchanged. Each is wrapped as `select h.id from (<02d body>) h (id) join public.people x on x.id = h.id and x.role <> 'portal_admin'`, with a comment naming the P1-T07 rule it follows. This is the inverse of the "`me` has no rows for the Portal Admin" change. The holders built on them (work_department_holders, work_unit_holders, delivery_holders, readers_of) follow without a change.

Signature, `stable`, `security definer`, `search_path = public, pg_temp` and `rows 10` are unchanged. The owner-only execute is restated (`revoke all ... from public, anon, authenticated`).

New md5 values: department_holders f8f637fd9e47ed29288f4716af224f92, unit_holders b0d505e0f0ae9da89f2ec287fb6507f2, brand_reach_holders b09d4ad9a6893433d7c84589d75ebe4d. They are pinned in #52 with the four new rule hashes and a comment saying where each comes from.

### R3.4 Red before green, and the new Portal Admin test (#35)
Fixture, all written as the owner:
- the Portal Admin (a…14) holds live department (social media), unit (agency) and brand (b1) grants;
- a brand membership on b2;
- approvals covers from the social media TL (a…09) and from the DMH who heads agency (a…03);
- a home department of social media.

#35 checks that, for 2 tasks, b1, b2, b5 and a project, the Portal Admin is in neither `record_readers` nor P1-T09's `person_sees` loop. #28 (set form equals the loop for every fixture record) covers the rest.

| tree | 90_perf result |
|---|---|
| merged, before 02e | `not ok 28` (the Portal Admin listed by the set form on 30+ tasks, not by the loop); `not ok 35` (have `{{t,f},{t,f},{t,f},{t,f},{t,f},{t,f}}`); `not ok 52` (md5) |
| with 02e | 53/53 |

Mutants (2 used, 4 allowed):
- R3M1 restores 02d's brand_reach_holders: fails [28 35 52].
- R3M2 restores 02d's unit_holders: fails [28 35 52].

### R3.5 Equivalence on the merged seed (QA's seedparity.sql, all 14 users)

| run | BADGES (14 users) | READERS brand / opportunity / page / person / task | CHILD TOTAL |
|---|---|---|---|
| QA's file unchanged | differ 0 | 6 / 8 / 16 / 14 / 40 records, each differ 0 | 294 pairs, differ 0 |
| plus the Portal Admin case (3 owner-written grants, a membership, 2 covers, home department; scratch `seedparity_pa.sql`) | differ 0 | each differ 0 | 294 pairs, differ 0 |

So the set form gives the same readers as the real rules, with no extra Portal Admin. The child-table row count changes (101 to 109) but there are still no differences. The extra rows are the Portal Admin's own grant and delegation rows, which the old and new policies agree on.

### R3.6 P1-T07's files on this tree
These passed in the full run (they ran with 02e):
- rls/01_grants: 35/35 (M-1 revokes and the attachments column list);
- rls/43_role_portal_admin: 323/323 (including §7b, owner-written grants and cover);
- rls/40_role_hr: 322/322; rls/41_role_talent: 339/339; rls/42_role_finance: 315/315;
- access/01_requests: 91/91; access/02_delegations: 63/63.

Every other role file also passed.

### R3.7 Gates
- `python spec/spec.py`: `ok: 113 tables, 1582 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2502 schema tests`, with no generated-file diff. Web is not touched.
- `kdb.sh all` on a fresh `up` (57 migrations, 02e applied, checked through prosrc): `kdb summary: files=100 tests=11090 failed_files=1`. The only failure is the known `auth/session_check.test.sql` #10.

### R3.8 `bash scripts/perf.sh` once on kdb-t4qb (rc=0; the machine is loaded)
- 90_perf_timing: PERF PASS, all 112 timings within bounds.
- 91_thread_badges: every timing under bound. Max 23.88 ms (50 keys), 28.53 ms (seed), 30.75 ms (86 remarks); bound 50.
- 92_reach_growth: PERF PASS (56).
- 92_readers_audit: PERF PASS (51 bounded).
  - record_readers: 2.3 to 8.4 ms; opportunity (unbounded, person by person) 392.1 ms.
  - audit: Founder latest 50 0.5 ms, next 50 1.0 ms; Admin own tables 5.3 ms.
  - children: worst 47.5 ms (task_events, Employee), bound 100.

### R3.9 Housekeeping
kdb-t4qb is removed (`docker ps` shows no t4q container). `git status`: ` M supabase/tests/rls/90_perf.test.sql`, `?? supabase/migrations/20261224210000_02e_rls_perf_portal_admin.sql`, plus this report. Scratch (not in the repo) is `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t4qb\`: r3_pre.out, r3_red.out, r3_green.out, mut3.out, sp_plain.out, sp_pa.out, all3.log, perf3.out.

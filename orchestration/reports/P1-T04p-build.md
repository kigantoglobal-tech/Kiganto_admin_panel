# P1-T04p build report, draft (round 1)

Access check performance, read side. Branch `p1-t04p` from `p1-foundation` at `88a45d5` (P1-T04 merged). §1 to §10 are the draft phase: they ran in private scratch containers, not on the shared database (`supabase_db_kiganto-os`) and not under the lock. §Apply is the run on the shared stack, under the lock, after the go (LOG.md, af0b9e1).

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261223022442_02c_rls_perf.sql` | New. Per-statement caller values in 7 helper bodies; 7 set-based reach functions (`private.reach_*`); the select policies of `tasks`, `brands`, `projects`, `opportunities` and `audit_log` rewritten from the sets. |
| `supabase/tests/rls/90_perf.test.sql` | New. The deterministic checks: shape, row-by-row parity with the row helpers, per-statement call counts, no oracle (19 tests). Its wall-clock section moved out after decision 3 (§10). |
| `supabase/perf/90_perf_timing.sql` | New (decision 3). The wall-clock bounds: every search and the 50-row list as each of the 14 users, on the seed and with 4,000 hidden brands and 1,000 tasks. One transaction, rolled back; it ends with an error if a bound is missed. |
| `scripts/perf.sh` | New (decision 3). Runs `supabase/perf/*.sql` through `psql` in the local database container and exits 1 on a missed bound. Run on demand and before releases with `bash scripts/perf.sh`; it is not part of `supabase test db`. |
| `supabase/tests/rls/24_security_r2.test.sql` | One query of parity pass 3 reads the person once per statement, `(select public.current_person_id())`; 3 comment lines. Same rows, same assertion, identical TAP output; 108 s to 29 s (§6). **Not in the row's write paths (G-01)**: the BUILD_PLAN criterion asks for the speed-up, and the brief allowed it with every assertion kept. |
| `orchestration/reports/P1-T04p-build.md` | This report. |

Not changed: every merged migration, the seeds, LOG.md, BUILD_PLAN.md, `web/`. No new dependency. Types are not regenerated: the migration adds no table or column and no `public` function (the new functions are in `private`, which the Data API does not expose).

## 1. Profile: where the time went

**Setup.** Scratch container `p1t04p-scratch` (and later `p1t04p-after`), image `public.ecr.aws/supabase/postgres:17.12.0.009`, `--rm`, no published port, a random password generated into a scratch file and never printed. Built like P1-T09's drafter (§6.1 there): the storage, realtime and auth stand-ins (scratch only), `auth.uid()` reading `request.jwt.claims`, then this branch's migrations in order and both seeds. Seeded people linked to fake auth ids inside each rolled-back transaction, as the pgTAP files do. Scripts: `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\p1t04p\` (`rebuild.sh`, `prof1.sql`, `calls.sql`, `survey.sql`, `bench.sql`, `explain.sql`, `parity*.sql`, `runtests.sh`).

**Statistics matter.** P1-T08 timed right after `supabase db reset`, before autovacuum had analysed the seed. Once the tables have statistics (about a minute later, and always in production), the same reads get about ten times slower, because the planner then reads the 14-row `people` table by a sequential scan:

```
explain (analyze, costs off, timing off, summary off)
  select p.role from public.people p where p.id = public.current_person_id();   -- my_role() and private.me()
 Seq Scan on people p (actual rows=1 loops=1)
   Filter: (id = current_person_id())
   Rows Removed by Filter: 13
```

The filter calls `current_person_id()` once per people row: every `private.me()` (48 helpers start with `from private.me() me`) and every `my_role()` costs 14 `current_person_id()` calls, each with an `auth_hooks.person_has_access()` (IST date maths).

**Where one Account Manager read of the 40 seeded tasks goes** (before, with statistics, `pg_stat_xact_user_functions`, `calls.sql`):

| Function | Calls | Total ms |
|---|---|---|
| auth_hooks.person_has_access | 19,462 | 2,000 |
| public.current_person_id | 18,412 | 2,679 |
| private.me | 1,214 | 2,809 |
| private.today / work.local_date / work.time_zone | 1,129 each | 179 |
| private.work_unit_ids, private.unit_ids | 525 each | 3,143 |
| public.can_see_task_row | 40 | 3,652 |
| private.work_department_ids, department_ids, delivery_brand, in_line_of | 35 each | |

So about 460 `current_person_id()` calls per task row. Three causes:
1. **`current_person_id()` per people row** inside `private.me()` and `my_role()` (above).
2. **`private.work_department_ids()` called `work_unit_ids()` once per departments row:** `where d.unit_id = any (private.work_unit_ids())` is a filter on a 14-row scan. That is 14 `unit_ids()` and 15 `me()` per call: 110 ms per `work_department_ids()` call with statistics (4 ms without).
3. **Row-by-row policies on big tables.** `tasks_select` and `brands_select` call the row helper for every row, and the helper rebuilds the caller's whole reach (line, work departments, delivery brands, projects) each time, though none of it depends on the row. Every helper is `SECURITY DEFINER` with its own `search_path`, so Postgres never inlines it.

Not causes: missing indexes (every join and filter column the helpers use has an index, from P1-T03/T04's FK indexes), and `search_records` itself (one `LIKE` per table after RLS).

**Per-call costs on the seed, AM, as postgres with the AM's claims, 40 calls, median of 5 (`prof1.sql`):**

| Call ×40 | Before, no statistics | Before, with statistics |
|---|---|---|
| current_person_id() | 6.8 ms | 6.0 ms |
| my_role() | 9.8 ms | 64.0 ms |
| work_department_ids() | 158.0 ms | 4,402.7 ms |
| can_see_task_row(...) | 309.9 ms | 3,673.9 ms |
| RLS `select count(*) from tasks` (18 of 40) | 303.2 ms | 3,914.5 ms |
| `search_records('te', 5)` | 320.5 ms | 3,898.8 ms |

**Every table, every user, before** (`survey.sql`: `select count(*)` per table as each of the 14 users, median of 3, seed with statistics). The tables over 15 ms:

| Table | Sum of the 14 users | Worst user |
|---|---|---|
| tasks | 42,721 ms | oh 4,245 ms (1 row) |
| audit_log | 17,116 ms | bh 1,350 ms (0 rows; 544 rows in the table) |
| brand_members | 563 ms | fin 44 ms |
| opportunities | 246 ms | fin 22 ms |
| brands | 222 ms | founder 33 ms |

Every other table: under 3 ms for every user.

## 2. What changed (`02c_rls_perf.sql`)

**A. Caller values once per statement inside the helpers.** Bodies otherwise byte for byte as merged (checked by a script that diffs each replaced function against its last definition: only these lines differ). `CREATE OR REPLACE` keeps signatures, owners, grants, comments, volatility, `SECURITY DEFINER` and `search_path`.

| Function | Change |
|---|---|
| `public.my_role()`, `private.me()`, `public.me()` | `where p.id = (select public.current_person_id())` |
| `private.department_ids(bool)`, `private.unit_ids(bool)` | `me as materialized`; `(select private.today())` in the delegation filter |
| `private.work_department_ids()` | `d.unit_id = any ((select private.work_unit_ids())::uuid[])` |
| `public.can_see_brand_row(uuid, uuid)` | `(select private.today())` in the membership and contract-line filters |

A `STABLE` function returns the same value for the whole statement, so evaluating it once (an initplan) instead of once per scanned row changes no answer.

**B. The caller's reach as sets, once per statement.** Seven new functions in `private`, no arguments, `returns setof uuid`, `SECURITY DEFINER`, `STABLE`, `search_path = public, pg_temp`, `ROWS` estimates set. They are executable by `authenticated` (and `service_role`), not by `anon` or `PUBLIC`, because the policies call them as the querying user. Each returns only ids the caller can already read, so they add no reach; `private` is not exposed through the Data API.

| Set | Same as |
|---|---|
| `reach_line_people()` | the x with `in_line_of(x)`: me, and the people whose level-k manager is me, k = 1..6 (walking down instead of up; same depth bound, so a manager_id cycle stops) |
| `reach_work_departments()`, `reach_work_units()` | `unnest(work_department_ids())`, `unnest(work_unit_ids())` |
| `reach_brands()` | the part of `can_see_brand_row` that does not come from the brand row: active membership, live brand grant, live contract service in a department or unit I reach (arrays computed once, `materialized`). Never reads `brands`, so `INSERT ... RETURNING` keeps working |
| `reach_delivery_brands()` | the brands `private.delivery_brand(id)` is true for: my AM brands (AM role), plus, for roles outside the all-brands readers, existing brands in `reach_brands()` |
| `reach_project_teams()` | the projects `private.in_project_team(id)` is true for (members, live project grants; project roles only). Never reads `projects` |
| `reach_projects()` | the projects `private.in_project(id)` is true for: owned (looked up), plus `reach_project_teams()` |

**C. Select policies from the sets** (`alter policy`, same names, roles and commands). Each is the row helper it replaces, branch by branch (the migration comments list the mapping):

```sql
tasks_select:  (select my_role()) in ('founder','business_head')
            or (select current_person_id()) in (assignee_id, reviewer_id, assigned_by)
            or assignee_id   in (select private.reach_line_people())
            or department_id in (select private.reach_work_departments())
            or brand_id      in (select private.reach_delivery_brands())
            or project_id    in (select private.reach_projects())
brands_select: (select my_role()) in ('founder','business_head','sales_head','sales_ops','finance')
            or ((select my_role()) = 'account_manager' and account_manager_id = (select current_person_id()))
            or id in (select private.reach_brands())
projects_select:       the same pattern over can_see_project_row's six branches
opportunities_select:  can_see_opportunity_row inline: role, or sales_exec and owner_id = me, or AM and account_manager_id = me
audit_log_select:      (select my_role()) = 'founder'
                    or ((select my_role()) = 'portal_admin' and (select can_see_audit_row(table_name)))
```

A NULL from `x in (set)` leaves the row out, as `false` did. The uncorrelated `IN (select ...)` lists become hashed subplans, built once per statement; the plans below show `loops=1`.

The row helpers (`can_see_task_row`, `can_see_brand_row`, `can_see_project_row`, `can_see_opportunity_row`, `can_see_audit_row`) stay, unchanged in meaning, for the lookup forms (`can_see_task`, `can_see_brand`, ...), the child tables and `private.can_read_record_content`. The content check still names the same helpers, so the two `03_policy_shape_t04` H-2 checks hold, and 90_perf tests 11 to 13 check that `can_see_record` still gives exactly the policy's rows.

**Considered and not done:**
- **plpgsql instead of SQL** for `department_ids`/`unit_ids`, to keep their plans across nested calls: measured no gain on `can_see_task_row` (244 vs 251 ms for 40 calls), so they stay `language sql`. Inlining is not possible for any of these helpers: `SECURITY DEFINER` and `SET search_path` both prevent it.
- **New indexes**: none needed. Every column the sets and policies join or filter on already has one.
- **A `search_records` rewrite**: not needed. With set-based policies, its cost is one `LIKE` per table plus about 8 ms of reach sets (§4).
- **A per-transaction cache** (GUC or temp table) of the caller's reach: rejected. A caller can write a GUC, and a temp table can be pre-created, so either would be forgeable, and either goes stale when data changes inside the transaction.

## 3. Visibility parity: identical before and after

### 3.1 Snapshot of everything each user sees (scratch, same container before and after)

**Method** (`parity.sh`, built from P1-T04 round 3 QA's `reach_check.sql`):
- **Fixtures.** The 24_security_r2 harness and fixtures, QA round 3's rows in every mapped table the seed leaves empty, and a P1-T04p fixture (`parity_fixture.sql`) for the reach paths nothing else uses:
  - contract services: a live department line, a live unit line, a line that ended yesterday, a line ending today, a cancelled contract, a draft contract;
  - brand grants: live, expired, expiring tomorrow; memberships: ended yesterday, ending today;
  - projects: owned by a project role and by the Portal Admin (not a project role); members (one of them HR, not a project role); project grants, live and expired;
  - a 7-person manager chain below the Employee (so the 6-level bound is tested from the TL, the Employee and the DMH), and a manager_id cycle;
  - 16 tasks over all of these.
- **Users.** 16: the 14 seeded, tl2 from 24's fixtures, and someone signed in without a person.
- **What is recorded per user:**
  - every row they can select, in all 113 public tables (primary key; audit_log by table/record/action/actor, since its ids come from a sequence);
  - `can_see_record(type, id)` for every record of the 53 mapped types and 'person';
  - every hidden-column accessor (`private.<table>_hidden`, `people_private_hidden`) for every record.
- **Two sizes:**
  - "small": the fixtures above;
  - "big": plus 400 brands hidden from the AM and 100 tasks on them, the large fixture's shape at a tenth of the size, so that the before run finishes. Before 02c it took 314 s.
- **Order.** `p1t04p-scratch` was built without 02c, both snapshots were taken, 02c was applied in place (`--single-transaction`, rc=0), and both were taken again. The same database means the same random ids in the reference seed.

**Result: byte for byte identical.**

| Snapshot | Lines | Before | After |
|---|---|---|---|
| small, rows visible (16 users x 113 tables) | 9,118 | md5 `7e3ef9ebfa71` | identical (`cmp`) |
| small, can_see_record (16 x 160 records) | 2,560 | `33fccf74eca0` | identical |
| small, hidden-column accessors | 800 | `b011ace8f6f9` | identical |
| big, rows visible | 12,118 | `00a9517478f5` | identical |
| big, can_see_record (16 x 660 records) | 10,560 | `885209ff3bd5` | identical |
| big, hidden-column accessors | 800 | `b011ace8f6f9` | identical |

Rows per user (big): founder 2375, bh 1154, dmh 670, oh 509, hos 959, exec 504, ops 921, am 555, tl 686, emp 557, hr 518, talent 501, fin 935, admin 633, tl2 641, nobody 0. Snapshot errors 0, accessor errors 0.

The fixture reaches what it should (before, from the snapshot):
- **contract reach:** DMH b1 and b5 (agency unit), OH b3 and b6 (studio and tech grants), TL b5 (social media);
- **line bound:** the TL sees chain people 1 to 5 and the Employee 1 to 6, not 7;
- **memberships and grants:** HR's ended membership gives nothing; Talent gets b2 (grant until tomorrow) and b5 (membership ending today);
- **projects:** the Portal Admin's project grant gives nothing.

### 3.2 The full pgTAP suite: identical results

`runtests.sh` runs every file through `psql` (pgTAP TAP lines; the same files `supabase test db` runs) and keeps the TAP lines for a line-by-line comparison.

- **before**: `p1t04p-scratch` without 02c (with the 24 edit of §6, which changes no TAP line, see below);
- **after**: `p1t04p-after`, built fresh with all 26 migrations (as `supabase db reset` would), with 24 unedited.

```
$ ./cmp_suites.sh before after-fresh
only in before: rls_90_perf.test.sql.tap
files identical: 33, differing: 0; TAP lines before=4125 after-fresh=4121
```

All 33 existing files give the same TAP lines, test for test: 4,088 tests (P1-T08 had 4,088) plus 33 plan lines. The 4 extra lines before are 90_perf on the before database, where it fails as it should, because its reach functions do not exist.

One `not ok` in both runs, the same line: `auth/session_check` #10 "sign-out: the session's refresh tokens went with it" (have 1, want 0). It is a scratch artefact: my stand-in `auth.refresh_tokens` has no `ON DELETE CASCADE` from `auth.sessions`, which the real auth schema has. P1-T09's scratch had the same stand-in. It passes on the real stack (P1-T06r).

| Run | Files | ok | not ok | Total seconds |
|---|---|---|---|---|
| before (no 02c) | 33 (+90_perf erroring) | 4,087 | 1 (scratch) | 991 |
| after, fresh build | 33 | 4,087 | 1 (scratch) | 170 |
| after, 90_perf | 1 | 22 | 0 | 88; 76 after the §4 list fix (TAP identical) |
| after, 90_perf split (decision 3) | 1 | 19 | 0 | 65; the timing file runs separately, 13 s |

Slowest files before → after: 24_security_r2 318 → 108 s (29 s with §6), search_rpc 225 → 2 s, 16_agency 192 → 8 s, 15_work 111 → 6 s.

### 3.3 90_perf catches a wrong set (mutation check)

Five mutants, each applied inside the transaction before sections 1 and 2 of 90_perf (scratch, `p1t04p-after`, the file itself unchanged):

| Mutant | Fails |
|---|---|
| M1 `tasks_select` without the project branch | #5, #10, #11, #14 |
| M2 `reach_line_people` one level deeper (7) | #5, #10, #11, #14 |
| M3 `brands_select` without `reach_brands()` | #2, #6, #12 |
| M4 `opportunities_select` without the Sales executive branch | #8 |
| M5 `reach_brands` without the contract-service branch and the membership dates | #5, #6, #7, #10, #11, #12, #13, #14 |

Every mutant fails at least one parity test.

## 4. Before and after: timings, plans, targets

**How.** `bench.sql`, in one rolled-back transaction per run, as `authenticated` with each person's claims. Seed with statistics (`analyze`).
- Large fixture, as the BUILD_PLAN row describes it: 4,000 active brands whose AM is the Founder, so hidden from the AM, and 1,000 tasks on them (Founder to Founder, social media department). That gives 4,006 brands and 1,040 tasks.
- Searches call `search_records(q, 5)` as the palette does, or `(q, 10)` for the large-fixture needles.
- The 50-row tasks list is tasks plus brand name plus assignee name, `order by due_at, id limit 50`.
- Runs per figure: after, the median of 15 (seed) or 5 (large), after warm-up. Before, the median of 3 (seed). On the large fixture before, **one run** and only 8 of the searches: every run took 100 s or more.

| Measure | Target | Before | After |
|---|---|---|---|
| Seed: 11 searches (Founder, HoS, AM, TL, Employee, Portal Admin) | < 100 ms | 127 to 4,304 ms (AM "te" 3,748) | **2.8 to 19.4 ms** |
| Seed: "qqnomatchqq", each of the 14 users | < 100 ms | 114 to 4,472 ms | **2.5 to 17.5 ms** |
| Seed: 50-row tasks list, each of the 14 users | < 100 ms | 95 to 3,910 ms | **1.4 to 20.2 ms** |
| Large: AM searches (kg-1017, qqnomatchqq, zzh hidden) | < 1 s | 109,550 to 117,503 ms | **18.5 to 22.9 ms** |
| Large: TL searches | < 1 s | 100,017 to 100,369 ms | **19.3 to 22.8 ms** |
| Large: Founder searches | < 1 s | 10,578 to 11,127 ms | **10.1 to 10.7 ms** |
| Large: "qqnomatchqq", each of the 14 users | < 1 s | not run (about 25 min) | **13.6 to 25.3 ms** |
| Large: 50-row tasks list | < 500 ms | AM 100,214, TL 113,400, Founder 13,932 ms (EXPLAIN ANALYZE, one run) | **AM 16.2, TL 16.2, Founder 4.4 ms**; all 14 users 3.6 to 16.3 ms |

**The list is timed as `select count(x) from (... limit 50) x`.** My first timings, and the first version of 90_perf #21, wrapped it in `count(*)`. With the names unused, Postgres removes both left joins, since they are on unique keys, so the brands policy never ran (checked with EXPLAIN: only `Seq Scan on tasks` is left). Those first numbers are not used here. The list figures above come from `count(x)`, which keeps the joins (EXPLAIN shows both `Hash Left Join`s and the brands scan with its policy). For the large fixture before, they come from EXPLAIN ANALYZE of the plain select.

Every target is met by more than 10x, and also on the shared machine under load: 90_perf §4 asserts < 1 s and < 500 ms for every role, and it passed (22/22) while the before benchmark was running beside it. Those bounds now live in `supabase/perf/90_perf_timing.sql` (decision 3); §Apply has its run on the shared stack.

**Whole-table reads** (`select count(*)`):

| Read | Before (seed) | After (seed) | After (large) |
|---|---|---|---|
| tasks, AM / TL / Founder | 3,257 / 2,728 / 80 ms | 11.0 / 11.2 / 0.4 ms | 13.0 / 15.9 (1,020 rows) / 0.6 ms |
| audit_log, AM / TL / Founder | 1,137 / 1,103 / 1,202 ms | 0.7 / 0.6 / 0.4 ms | 2.2 / 1.7 / 1.6 ms (5,558 rows) |
| brands, AM / TL / Founder | 13.1 / 13.1 / 13.7 ms | 2.3 / 1.8 / 0.3 ms | 3.2 / 3.0 / 1.4 ms |
| opportunities, AM / TL / Founder | 17.1 / 15.6 / 16.6 ms | 0.9 / 0.9 / 0.4 ms | 0.9 / 0.9 / 0.4 ms |

**`current_person_id()` calls per statement** (`pg_stat_xact_user_functions`):

| Statement | Before | After |
|---|---|---|
| AM: read the 40 seeded tasks | 18,412 | 16 |
| AM / TL / Founder: `search_records('te', 5)`, seed | not counted | 26 / 24 / 4 |

90_perf #15 checks that the count does not grow with 800 more hidden brands and tasks, for all 14 users; #16 checks that a search makes at most 40 calls.

**Plans after** (large fixture, AM, `EXPLAIN (ANALYZE, BUFFERS)`, `explain2.sql`). These are the scans of `search_records` taken out as plain statements, because the function is not inlined, plus the 50-row list.
- **Search, brands part (6.3 ms).** `Seq Scan on brands`: Rows Removed by Filter 4,006. InitPlans 1 to 3 (`my_role`, `current_person_id`) and `hashed SubPlan 4` (`reach_brands`) each run once (`loops=1`).
- **Search, tasks part (16.3 ms).** `Seq Scan on tasks`: Rows Removed by Filter 1,040, Buffers shared hit 692. Its four reach sets run once each, as `hashed SubPlan 5` to `8`.
- **50-row list (20.6 ms).** `Limit` over `Sort` (top-N heapsort, 36 kB) over two `Hash Left Join`s over that `Seq Scan on tasks`.
- **Where the remaining time goes:** the reach sets themselves, each 1 to 5 ms, nearly all of it the nested helper chain. For example, `SubPlan 7` (`reach_work_departments`) is a 4.9 ms ProjectSet. The scans are not the cost.
- **TL:** 5.1 / 19.4 / 20.0 ms. **Founder:** 7.9 / 2.2 / 5.4 ms. The Founder's brands part tests the needle on all 4,006 visible rows.

**Plans before** (same statements, `p1t04p-scratch` without 02c):
- **Search, brands part (AM, 8,812 ms).** `Seq Scan on brands`, Filter: `((SubPlan 1) AND ((lower(name) ~~ '%qqnomatchqq%') OR ...))`, Rows Removed by Filter 4,006, Buffers shared hit 132,870. `SubPlan 1` is the policy's `(select can_see_brand_row(id, account_manager_id))`: it is correlated, so it runs once per row, before the `LIKE`.
- **Search, tasks part (AM, 103,439 ms).** The same shape over tasks: Rows Removed 1,040, Buffers shared hit 1,353,289, about 1,300 buffer hits and 100 ms per row.
- **50-row list (AM, 100,214 ms).**
- **TL:** 8,630 / 96,487 / 113,400 ms. **Founder:** 9,883 / 2,413 / 13,932 ms.
- **The Founder pays too.** The Founder's brands policy short-circuits on the role, but only inside each per-row call, so it still costs about 2.5 ms per brand row.

**No timing oracle.**
- 90_perf #17 checks call counts: for each of the 14 users, a search whose needle matches only rows hidden from them ("zzh hidden" against 1,000 brands and 1,000 tasks hidden from the AM) makes exactly the same function calls, with the same counts, as one that matches nothing.
- That holds because the reach sets are computed once, before any row is looked at, and the policy filter runs before the `LIKE`: RLS quals come first, since `LIKE` is not leakproof.
- Wall clock agrees. AM, large fixture: "zzh hidden" 18.8 and 18.5 ms against "qqnomatchqq" 18.6 and 22.9 ms (medians of 5; the spread is machine noise).
- The TL's "zzh hidden" finds 10 rows (22.8 ms) because the hidden tasks are in the TL's own department. They are not hidden from the TL.
- #18 checks that signed out, the hidden needle finds nothing; #22 that the AM finds none of the hidden rows.

## 5. Every table after (seed)

`survey.sql` again on `p1t04p-after`: `select count(*)` per table as each of the 14 users, median of 3, seed with statistics. The tables over 8 ms summed over the 14 users:

| Table | Sum before | Sum after | Worst user after |
|---|---|---|---|
| tasks | 42,721 ms | 152 ms | emp 24.6 ms |
| audit_log | 17,116 ms | 148 ms | admin 133.6 ms (133 of 558 rows: the Portal Admin's rows still call `can_see_audit_row` per row) |
| brand_members | 563 ms | 178 ms | admin 14.2 ms (`can_see_brand(brand_id)` per row) |
| brands | 222 ms | 21 ms | oh 2.9 ms |
| opportunities | 246 ms | 9 ms | emp 0.9 ms |

Every other table: under 1 ms for every user.

**Still row by row (follow-ups, not needed for this task's targets):**
- 9 child-table select policies are exactly `(select can_see_brand(brand_id))` (brand_members among them), 2 more use it with other terms, 7 use `can_see_task`/`can_see_project`, and 3 use `can_see_record`.
- A `reach_visible_brands()` set (all brands for the five all-brands roles, otherwise `reach_delivery_brands()`) would turn the 9 into `brand_id in (select ...)` with the same answer, since both require the brand row to exist.
- The Portal Admin's audit_log branch could use a `setof text` list in the same way, though the constant list function is not executable by authenticated today (pinned by 03_policy_shape_t04).
- Each would need the §3 parity run again.

## 6. Suite speed: 24_security_r2

**Where its time went** (`psql -e` with `\timing`, after state, unedited file: 216 statements, 144 s):

| Statement | ms |
|---|---|
| parity pass 3: `pg_temp.matrix($q$ select 1 from pg_temp.expect e where e.u = public.current_person_id() and public.can_see_record(e.t, e.id) is distinct from e.want $q$)` | 116,065 |
| parity pass 1 (each user's RLS answer for every record) | 14,911 |
| parity pass 2 (`can_read_record_content` with claims switched) | 9,297 |
| everything else (213 statements) | under 900 each |

Pass 3 runs once per user, over `expect`, which holds every user's rows (14 x about 200). Both quals are function calls of the same cost, so Postgres evaluates `can_see_record()` on every user's rows before the cheap person filter: 14 times the work of pass 2.

**The edit** (`supabase/tests/rls/24_security_r2.test.sql`, one condition and 3 comment lines):

```diff
-                             where e.u = public.current_person_id() and public.can_see_record(e.t, e.id) is distinct from e.want $q$),
+                             where e.u = (select public.current_person_id()) and public.can_see_record(e.t, e.id) is distinct from e.want $q$),
```

The person is read once per statement (an initplan), so `e.u = $1` is a plain comparison, which Postgres evaluates first. Each user checks only their own rows. The rows compared, the assertion and its description are unchanged.

| 24_security_r2 | Seconds | TAP |
|---|---|---|
| before 02c, edited file | 318 | 114/114 |
| after 02c, unedited file | 108 | 114/114 |
| after 02c, edited file | 29 | 114/114, TAP lines identical to the unedited run (`diff`: no output, 115 lines) |

P1-T08 measured about 330 s for the unedited file before 02c on the shared stack. Together, 02c and the edit take it from about 330 s to about 30 s, so no split is needed. The whole suite goes from 991 s to about 90 s here (170 s fresh, minus the 79 s the edit saves), plus 88 s for 90_perf.

**90_perf: 65 s after the split, and my first estimate was wrong.** I had written that most of its 88 s was the timing section. Timing each statement (`psql -e` with `	iming`, scratch, after the split) shows otherwise:
- **The timing section was about 13 s**, the same as `scripts/perf.sh` takes now.
- **Three parity tests take 54 of the remaining 68 s.** These are #10 `can_see_task`, #11 `can_see_record('task')` and #5 `can_see_task_row`, about 18 s each.
- **Why they are slow:** each calls a per-row helper (about 4.5 ms a call) on each of about 280 tasks, for 16 users. Most of those tasks are the 200 hidden tasks of the T90 fixture.
- **Two ways to make it faster:**
  - Insert those 200 hidden rows after section 2, keeping a handful for the parity tests. That would take the file to about 15 s with the same assertions.
  - Make the helpers set-based in round 2 (§7).
- I have not changed it in this round.

## 7. Waiting for P1-T09 (noted, not done)

From the BUILD_PLAN row. These need P1-T09's threads code on the branch:
- **Thread badges for 50 task keys under 50 ms for every seeded user** (P1-T09 draft: 380 to 503 ms).
  - `thread_badges_for` calls `can_see_record` once per key. After 02c a single `can_see_task_row` still costs about 5 ms, nearly all of it the nested helper chain: about 11 `current_person_id()` calls and two `department_ids()`/`unit_ids()` per call (`calls.sql`, after).
  - 50 keys would be about 250 ms. The way to the target is a set-based content check: `private.readable_records(record_type, ids uuid[])`, which tests the ids against the same `reach_*` sets once (for 'task': `id = any(ids)` and the tasks_select expression). P1-T09's `thread_badges_for` would call it once.
- **`threads.record_readers` under 50 ms for 200 people, and `person_sees` without claim switching** (P1-T09 draft: 155 ms for 14 people).
  - This needs the reach sets taking the person as a parameter, `private.reach_*_of(p_person uuid)`, with the `current_person_id()` versions as thin wrappers, so that answers cannot drift.
  - `record_readers` then becomes one query over people x the record's row.
- **audit_log volume from read-state and counter updates** (P1-T09 decision 8), with a retention or exclusion proposal. It needs P1-T09's `thread_participants.last_read_at` and counter writes to measure.
- `can_see_record` is redefined by P1-T09's 07_threads; 02c does not touch it (nor `can_read_record_content`), so the merge does not conflict. P1-T04m's 03c touches only write helpers and guards, none of the 14 functions or 5 policies 02c replaces.

## 8. Commands run (real output, scratch only)

```
$ supabase migration new 02c_rls_perf          (worktree; no database touched)
Created new migration at supabase/migrations/20261223022442_02c_rls_perf.sql

$ sh rebuild.sh                                 (p1t04p-scratch, before: the 25 merged migrations)
migrations ok (25 + 0 extra)
seeds ok
real 0m52.861s

$ C=p1t04p-after sh rebuild.sh                  (first try)
FAIL 20261223022442_02c_rls_perf.sql
ERROR:  operator does not exist: uuid = uuid[]
LINE 6: ...ct d.id from public.departments d where d.unit_id = any ((se...
```

`= any ((select f()))` parses as `ANY (subquery)`, so the comparison is uuid against the array. Fixed as `= any ((select private.work_unit_ids())::uuid[])`, which is a scalar initplan.

```
$ C=p1t04p-after sh rebuild.sh                  (all 26)
migrations ok (26 + 0 extra)
seeds ok

$ (apply 02c in place on p1t04p-scratch, psql --single-transaction)
apply 02c in place rc=0
```

The parity, suite, mutation, profile and timing outputs are quoted in §1 to §6. Their raw files are in the scratch `out/` folder:
- `parity_*`, `tests_*/summary.txt`, `bench_*.txt`, `explain2_*.txt`;
- `survey-before.csv`, `survey-after.csv`, `t24_timing_after.txt`.

**Not run in this draft:**
- `supabase db reset`, `supabase test db` and `supabase gen types` on the shared stack. Those come at apply, with your go and under the lock.
- `python spec/spec.py`: the spec is unchanged, since no table or column was added.
- The web gates: `web/` is unchanged.

The scratch containers are removed at the end (§9).

## 9. Scratch containers and the shared stack

- **Containers.** Everything ran in `p1t04p-scratch` and `p1t04p-after`, both `--rm` with no published port. Both are now removed:

```
$ docker rm -f p1t04p-scratch p1t04p-after
p1t04p-scratch
p1t04p-after
$ docker ps -a --filter "name=p1t04p" --format "{{.Names}}" | wc -l
0
```

After the decisions I rebuilt `p1t04p-after` once more, to test the split 90_perf (19/19, 65 s) and `scripts/perf.sh` with `PERF_DB_CONTAINER=p1t04p-after` (PASS; and FAIL with exit 1 when a bound was lowered to 5 ms; brands back to 6 afterwards, so the rollback works). Then I removed it again with `docker rm -f p1t04p-after`.
- **No database access to the shared stack, with one slip.** Early on I ran `docker exec supabase_db_kiganto-os true` by mistake, meaning to address my scratch container. It runs the shell no-op `true` in that container: no `psql`, no connection, nothing read or written. After that I used only the scratch container names.
- **Not done:** no lock taken, no `supabase db reset`, nothing remote, no commit, no `.env` read.
- **Timings are from a shared machine.** Other agents' containers were running, and several numbers moved by ±30 % between runs. The bounds in §4 hold with a margin of more than 10x, so that noise does not matter for them.

## 10. Decisions (taken: LOG.md, af0b9e1)

1. **`private.reach_*` stay executable by `authenticated`.** The policies need them, each returns only the caller's own reach, and `private` is not exposed. Security is to confirm.
2. **The 24_security_r2 edit is approved:** the same assertion with identical output, and suite speed is in this row's criteria.
3. **90_perf is split.** The deterministic checks stay in the suite (`90_perf.test.sql`, 19 tests). The wall-clock bounds and the 4,000-brand fixture are in `supabase/perf/90_perf_timing.sql`, run with `bash scripts/perf.sh`, on demand and before releases.
4. **Moved to P1-T04p round 2,** with the P1-T09 items (§7): the 9 child tables, the Portal Admin's audit_log branch, and, from §6, the faster 90_perf fixture.
5. **Apply under the lock:** see §Apply.

## Apply (shared stack, under the lock, after the go)

**How it ran.** Two lock periods, `bash $S/dblock.sh take "P1-T04p apply"`, released in between. Each period began with `supabase db reset` from this worktree (branch `p1-t04p`, not committed). Every database command went through `bash $S/dblock.sh run <token>`. The stack was never stopped or started.

| Period | Taken (UTC) | Held | What |
|---|---|---|---|
| 1 | 04:52:47, after waiting for P1-T04m QA and P1-T09 apply | 245 s | reset (40 s), full `supabase test db` (203 s) |
| 2 | 05:29:34 | 90 s | reset (74 s), `bash scripts/perf.sh` (13 s), `supabase gen types` (2 s) |

### Period 1: reset and the full suite

```
$ bash $S/dblock.sh run <token> supabase db reset        (cwd: the p1-t04p worktree)
Target: local stack (127.0.0.1:54322)
Resetting local database...
Recreating database...
...                                                       (26 "Applying migration" lines, the last 20261223022442_02c_rls_perf.sql)
Finished supabase db reset on branch p1-t04p.

$ bash $S/dblock.sh run <token> supabase test db
Target: local stack (127.0.0.1:54322)
supabase/tests/auth/auth_hook.test.sql ............ ok
supabase/tests/auth/ban_check.test.sql ............ ok
supabase/tests/auth/session_check.test.sql ........ ok
supabase/tests/helpers/00_search_path.test.sql .... ok
supabase/tests/helpers/01_identity.test.sql ....... ok
supabase/tests/helpers/02_working_time.test.sql ... ok
supabase/tests/helpers/qa_p1t02_probes.test.sql ... ok
supabase/tests/rls/00_rls_guard.test.sql .......... ok
supabase/tests/rls/01_grants.test.sql ............. ok
supabase/tests/rls/02_policy_shape.test.sql ....... ok
supabase/tests/rls/03_policy_shape_t04.test.sql ... ok
supabase/tests/rls/10_org.test.sql ................ ok
supabase/tests/rls/11_clients.test.sql ............ ok
supabase/tests/rls/12_catalogue.test.sql .......... ok
supabase/tests/rls/13_sales.test.sql .............. ok
supabase/tests/rls/14_billing.test.sql ............ ok
supabase/tests/rls/15_work.test.sql ............... ok
supabase/tests/rls/16_agency.test.sql ............. ok
supabase/tests/rls/17_studio.test.sql ............. ok
supabase/tests/rls/18_tech.test.sql ............... ok
supabase/tests/rls/19_insight.test.sql ............ ok
supabase/tests/rls/20_management.test.sql ......... ok
supabase/tests/rls/21_people.test.sql ............. ok
supabase/tests/rls/22_collab.test.sql ............. ok
supabase/tests/rls/23_platform.test.sql ........... ok
supabase/tests/rls/24_security_r2.test.sql ........ ok
supabase/tests/rls/26_security_r3.test.sql ........ ok
supabase/tests/rls/90_perf.test.sql ............... ok
supabase/tests/schema/00_spec_columns.test.sql .... ok
supabase/tests/search/search_rpc.test.sql ......... ok
supabase/tests/seed/seed_shape.test.sql ........... ok
supabase/tests/triggers/audit.test.sql ............ ok
supabase/tests/triggers/audit_hardening.test.sql .. ok
supabase/tests/triggers/qa_p1t05_probes.test.sql .. ok
All tests successful.
Files=34, Tests=4107, 200 wallclock secs ( 1.51 usr  0.30 sys +  0.94 cusr  1.24 csys =  3.99 CPU)
Result: PASS
```

- **All 34 files pass, 4,107 tests:** P1-T08's 4,088, plus 90_perf's 19.
- **`auth/session_check` passes on the real stack, #10 included.** That confirms the one not-ok in the scratch runs came from my auth stand-in.
- **The whole suite takes 200 s here.**

### Period 2: the perf script, once, on the shared stack

```
$ bash $S/dblock.sh run <token> bash scripts/perf.sh
== 90_perf_timing.sql on supabase_db_kiganto-os
                    large_fixture                    
-----------------------------------------------------
 brands 4006 (hidden 4000), tasks 1040 (hidden 1000)
(1 row)
== Median ms per user (seed | large fixture)
   who   | seed zzh | seed none | seed te | seed list | large zzh | large none | large te | large list 
---------+----------+-----------+---------+-----------+-----------+------------+----------+------------
 founder |      2.6 |       2.4 |     2.8 |       1.3 |      19.3 |        9.0 |     11.1 |        3.2
 bh      |      2.5 |       2.4 |     2.6 |       1.4 |      19.2 |        9.8 |      9.4 |        3.0
 dmh     |     14.4 |      24.6 |    21.0 |      30.2 |      19.9 |       16.6 |     17.1 |       14.3
 oh      |     19.4 |      13.0 |    14.4 |      11.9 |      15.0 |       14.7 |     19.8 |       14.7
 hos     |     11.6 |      21.3 |    11.4 |       8.8 |      22.9 |       16.4 |     16.2 |       12.5
 exec    |     14.5 |      13.8 |    13.5 |      11.7 |      14.8 |       15.6 |     16.8 |       13.9
 ops     |     10.3 |      10.0 |    10.5 |       9.9 |      31.0 |       16.2 |     16.4 |       11.1
 am      |     14.5 |      14.1 |    13.9 |      11.8 |      16.4 |       16.2 |     18.1 |       14.6
 tl      |     14.0 |      19.3 |    13.9 |      11.9 |      19.7 |       17.6 |     16.9 |       13.9
 emp     |     13.0 |      13.3 |    15.1 |      13.4 |      15.2 |       15.3 |     15.4 |       14.7
 hr      |     13.0 |      13.3 |    13.6 |      12.5 |      14.6 |       14.9 |     15.7 |       12.8
 talent  |     12.7 |      13.2 |    13.6 |      11.3 |      18.8 |       17.6 |     15.6 |       13.2
 fin     |     10.2 |      10.5 |    10.2 |       9.3 |      25.3 |       16.9 |     16.2 |       12.9
 admin   |     12.9 |      13.6 |    13.4 |      11.8 |      15.0 |       14.5 |     16.7 |       16.8
(14 rows)
== Bounds
 phase |        what        | bound_ms | worst_ms | worst_user | result 
-------+--------------------+----------+----------+------------+--------
 seed  | list               |      100 |     30.2 | dmh        | ok
 seed  | search qqnomatchqq |      100 |     24.6 | dmh        | ok
 seed  | search te          |      100 |     21.0 | dmh        | ok
 seed  | search zzh hidden  |      100 |     19.4 | oh         | ok
 large | list               |      500 |     16.8 | admin      | ok
 large | search qqnomatchqq |     1000 |     17.6 | tl         | ok
 large | search te          |     1000 |     19.8 | oh         | ok
 large | search zzh hidden  |     1000 |     31.0 | ops        | ok
(8 rows)
NOTICE:  PERF PASS: all 112 timings within their bounds (rolled back, nothing kept)
== 90_perf_timing.sql: ok in 13 s
```

Every bound holds. The worst values:
- seed: 30.2 ms (DMH's list) against a 100 ms bound;
- large fixture: 31.0 ms (Ops "zzh hidden") against 1,000 ms, and 16.8 ms for a list against 500 ms.

The rollback worked: `select count(*) from public.brands` afterwards gave `6`, the seed.

### Types and spec

```
$ bash $S/dblock.sh run <token> supabase gen types typescript --local > <scratch>/p2_database.ts
Warning: --local isn't needed (local is the default) and will be removed in v4
Target: local stack (127.0.0.1:54322)
Connecting to 127.0.0.1 54322
$ cmp web/src/types/database.ts <scratch>/p2_database.ts && echo "types identical"
types identical (5363 lines)

$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
$ git status --short
 M supabase/tests/rls/24_security_r2.test.sql
?? orchestration/reports/P1-T04p-build.md
?? scripts/
?? supabase/migrations/20261223022442_02c_rls_perf.sql
?? supabase/perf/
?? supabase/tests/rls/90_perf.test.sql
```

- **Types:** no diff. I generated them to a scratch file and compared, so `web/src/types/database.ts` was not rewritten.
- **Spec:** `python spec/spec.py` leaves no diff; `git status` shows only this task's files.
- **Nothing committed.**
- **The shared stack is left reset to `p1-t04p`.** Whoever takes the lock next resets to their own branch, as usual.

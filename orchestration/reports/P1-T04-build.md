# P1-T04 build report, round 1

This is the apply phase of P1-T04, on branch `p1-t04` (worktree `admin_panel-p1-t04`, taken from p1-foundation `3b4723f`). That commit holds P1-T03 after 3 rounds and P1-T06 after 2. The draft decisions are in LOG.md under "P1-T04 | - | DECISION" and "P1-T04 | - | RECONCILED".

- Nothing is committed or pushed.
- No `.env` file was read, and nothing remote was used.
- Every database command ran through the lock helper. I held the lock twice: 17:32:24 to 17:36:32Z, and 17:38:16 to 17:51:43Z. I never stopped or started the stack.

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261222172907_02b_rls_helpers_more.sql` | 77 public helpers. 9 private building blocks: 6 definer and stable, and 3 immutable invoker constant lists. 8 hidden-column accessors. EXECUTE grants. |
| `supabase/migrations/20261222172909_03_rls_work.sql` | 42 policies on 14 tables. 3 views: `daily_updates_public`, `daily_update_status` and `meeting_participants_public`. |
| `supabase/migrations/20261222172911_03_rls_agency.sql` | 57 policies on 19 tables. View `creators_public`. |
| `supabase/migrations/20261222172913_03_rls_studio.sql` | 3 policies on 1 table |
| `supabase/migrations/20261222172915_03_rls_tech.sql` | 12 policies on 4 tables |
| `supabase/migrations/20261222172918_03_rls_insight.sql` | 15 policies on 5 tables |
| `supabase/migrations/20261222172920_03_rls_management.sql` | 15 policies on 5 tables |
| `supabase/migrations/20261222172922_03_rls_people.sql` | 45 policies on 15 tables. 5 views. Column UPDATE grants on `leave_requests` and `hr_requests`, without `person_id`. |
| `supabase/migrations/20261222172924_03_rls_collab.sql` | 36 policies on 12 tables. The thread tables deny everything until P1-T09. Column UPDATE grants on `access_requests`, without `person_id`. |
| `supabase/migrations/20261222172926_03_rls_platform.sql` | 21 policies on 7 tables. `audit.secret_columns()` gains `people.auth_user_id` and `people_private.documents_due_on`, then `audit.attach_all()` runs. |
| `supabase/tests/rls/03_policy_shape_t04.test.sql` | 36 assertions: helpers, policy shape, whole-schema checks, hidden columns and the audit lists |
| `supabase/tests/rls/15_work.test.sql` .. `23_platform.test.sql` | 9 files with 427 assertions, as the 14 seeded users: 78, 78, 13, 22, 22, 30, 83, 52 and 49 |
| `supabase/tests/rls/01_grants.test.sql` | P1-T03 file, edit approved. The `*_public` view list goes from 7 to 15 names, and the `private.*_hidden` accessor count from 7 to 15. |
| `supabase/tests/triggers/audit.test.sql` | P1-T05 file, edit approved. The secret-column list goes from 4 to 6 (`people.auth_user_id`, `people_private.documents_due_on`). |
| `supabase/tests/triggers/qa_p1t05_probes.test.sql` | P1-T05 QA probe, not pre-approved. See "Pinned counts that P1-T04 changes". Test 6's masked-column list gains `people:id,auth_user_id` and `documents_due_on` on people_private. |
| `web/src/types/database.ts` | Regenerated raw: 568 lines added. The one "removed" line is diff realignment. Nothing was removed: 77 functions and 9 views were added. |
| `orchestration/reports/P1-T04-build.md` | This report |

Totals:

| | P1-T04 | All of public |
|---|---|---|
| Tables | 82 | 113 |
| Policies | 246 | 339 |
| Views | 9 (8 are `*_public`) | 15 `*_public` views |
| Hidden columns | 15 | 34 |
| Functions | 95: 77 public, 9 private, 8 accessors, plus `audit.secret_columns` | |
| Assertions | 463 | 3702 in the suite |

I made the ten migration names with `supabase migration new` (CLI 3.7.0). They sort after `20261222150000_13_auth_hook`. The worktree files are byte-identical to my scratch sources (checked with `cmp`). LOG.md is not in my write paths, so I left its entry to the coordinator.

## What was done (short)

1. **Reconciled again with the final P1-T03 (round 3).** I read the round 3 changes in `git log -p` for 02_rls_helpers and 03_rls_org since 2ac2f58:
   - delegations are written only by the delegator or is_top();
   - HR changes a role only within employee, sales_exec and talent, both old and new;
   - HR changes work_email only for unlinked base-role people;
   - `private.department_ids` and `unit_ids` call `auth_hooks.person_has_access()`.

   **No hand count changed.** My tests never write delegations, `people.role` or `people.work_email` as a user. The one delegation fixture (TL to OH, in 15_work) is inserted as postgres, and the TL has access, so the new `person_has_access` check in department_ids and unit_ids keeps every count. The exit_on blocks already expected those helpers to return nothing after exit, and they pass.

2. **Closed a request-moving route, found while applying.** The round 2 self-approval rules on `leave_requests`, `hr_requests` and `access_requests` judge only the new row (`person_id = me`).
   - **The problem:** `person_id` was still updatable. A decider could rewrite a request into another person's name: HR could move their own leave to someone else and approve it in the same statement.
   - **The fix:** authenticated loses table-level UPDATE on the three tables and gets UPDATE on every other column. So `id`, `person_id`, `created_at` and `created_by` cannot be updated, and a request of one's own stays one's own.
   - **Why not a policy:** a policy that looks up the old row recurses ("infinite recursion detected in policy"), so I used column grants.
   - **Tests:**
     - "moving to another person" refused for all 14 users on LR3, HQ3 and AR3 (21 #29 and #39, 22 #45);
     - the 12 columns pinned (shape #25).

   `setup_requests` needs no grant change: only HR writes it, and its status stays pending for everyone (the approver decides through the RPC).
3. **Made the approved edits** to 01_grants and audit.test, and the one further pin edit my objects change (qa_p1t05_probes test 6).
4. **Ran the suite.** I fixed three test-side slips the real database showed, listed under "Hand-count and fixture corrections". No 14-user matrix count needed a change, and no policy was loosened.
5. **Ran the mutation check.** Twelve rules were loosened one at a time, one or more per module. The suite catches every one, and the unmutated baselines pass.
6. **Regenerated the types and ran the gates:** spec check, web lint, typecheck and unit tests all pass.

## Commands run and real output

### Final reset (run a3, 17:48:23Z)

```
$ bash $S/dblock.sh run <token> supabase db reset        (cwd: the p1-t04 worktree)
Target: local stack (127.0.0.1:54322)
Resetting local database...
Recreating database...
Initialising schema...
Seeding globals from roles.sql...
Applying migration 20261222125112_00_core_schema.sql...
Applying migration 20261222133231_01_helpers.sql...
Applying migration 20261222133534_05_audit.sql...
Applying migration 20261222143627_02_rls_helpers.sql...
Applying migration 20261222143629_03_rls_org.sql...
Applying migration 20261222143631_03_rls_clients.sql...
Applying migration 20261222143634_03_rls_catalogue.sql...
Applying migration 20261222143636_03_rls_sales.sql...
Applying migration 20261222143639_03_rls_billing.sql...
Applying migration 20261222143641_04_views.sql...
Applying migration 20261222150000_13_auth_hook.sql...
Applying migration 20261222172907_02b_rls_helpers_more.sql...
Applying migration 20261222172909_03_rls_work.sql...
Applying migration 20261222172911_03_rls_agency.sql...
Applying migration 20261222172913_03_rls_studio.sql...
Applying migration 20261222172915_03_rls_tech.sql...
Applying migration 20261222172918_03_rls_insight.sql...
Applying migration 20261222172920_03_rls_management.sql...
Applying migration 20261222172922_03_rls_people.sql...
Applying migration 20261222172924_03_rls_collab.sql...
Applying migration 20261222172926_03_rls_platform.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Restarting containers...
Finished supabase db reset on branch p1-t04.
{"version":"","message":"Reset local database.","target":{"kind":"local","host":"127.0.0.1","port":54322}}
reset exit 0
```

No NOTICE, WARNING or ERROR lines appeared during the reset.

### `supabase test db` (run a3, 17:49:07Z)

The worktree path prefix is removed from each line; nothing else is changed.

```
$ bash $S/dblock.sh run <token> supabase test db
Target: local stack (127.0.0.1:54322)
supabase/tests/auth/auth_hook.test.sql ............ ok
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
supabase/tests/schema/00_spec_columns.test.sql .... ok
supabase/tests/seed/seed_shape.test.sql ........... ok
supabase/tests/triggers/audit.test.sql ............ ok
supabase/tests/triggers/qa_p1t05_probes.test.sql .. ok
All tests successful.
Files=27, Tests=3702, 141 wallclock secs ( 0.85 usr  0.20 sys +  0.58 cusr  0.82 csys =  2.45 CPU)
Result: PASS
```

### Earlier runs (failures included)

**Run a1** (reset 17:32:45Z): `Files=27, Tests=3685 ... Result: FAIL`.

| Failing test | Result | Cause |
|---|---|---|
| `03_policy_shape_t04` #6 | "have: 6, want: 9", then stopped after 19 tests | The pin was wrong, and a collation error stopped the file |
| `15_work` #17–19, #23 and #24 | Permitted writers got 23502 | The fixture slip on `due_at` |
| `qa_p1t05_probes` #6 | Masked-column list changed | A legitimately changed pin |

All three are covered under "Hand-count and fixture corrections".

**Run a2** (reset 17:38:20Z): `Files=27, Tests=3686, 195 wallclock secs ... Result: FAIL`. Every file passed except `03_policy_shape_t04`, which stopped at test 20:

```
psql:.../03_policy_shape_t04.test.sql:198: ERROR:  could not determine which collation to use for string comparison
HINT:  Use the COLLATE clause to set the collation explicitly.
CONTEXT:  PL/pgSQL function results_eq(refcursor,refcursor,text) line 17 at IF
...
Parse errors: Bad plan.  You planned 36 tests but ran 20.
```

After the collation fix, the file passed alone (36 of 36, see the M0 baseline below) and in run a3.

### Types

```
$ bash $S/dblock.sh run <token> supabase gen types typescript --local > web/src/types/database.ts
Warning: --local isn't needed (local is the default) and will be removed in v4
Target: local stack (127.0.0.1:54322)
Connecting to 127.0.0.1 54322
Generated TypeScript is unformatted. Format it with:
  npx oxfmt <generated-file.ts>
$ git diff --stat web/src/types/database.ts
 web/src/types/database.ts | 569 +++++++++++++++++++++++++++++++++++++++++++++-
 1 file changed, 568 insertions(+), 1 deletion(-)
```

I kept the file raw, as asked; the committed file was raw too. A name comparison of the old and new files shows nothing removed and the 77 helpers added. All 9 views are present: `creators_public`, `daily_updates_public`, `daily_update_status`, `meeting_participants_public`, `candidates_public`, `leave_requests_public`, `hr_requests_public`, `joiner_setups_public` and `work_sheets_public`.

### Spec check (after the types)

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
$ git status --short
 M supabase/tests/rls/01_grants.test.sql
 M supabase/tests/triggers/audit.test.sql
 M supabase/tests/triggers/qa_p1t05_probes.test.sql
 M web/src/types/database.ts
?? orchestration/reports/P1-T04-build.md
?? supabase/migrations/20261222172907_02b_rls_helpers_more.sql
   ... (the other nine migrations and ten test files, all mine)
```

No generated file changed.

### Web (in the worktree, after `pnpm install --offline --frozen-lockfile`, which printed "Done in 48.5s")

```
$ pnpm lint
$ eslint
lint exit 0

$ pnpm typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
typecheck exit 0

$ pnpm test
 RUN  v5.1.2 C:/Users/ADMIN/Downloads/admin_panel-p1-t04/web
 Test Files  20 passed (20)
      Tests  411 passed (411)
   Duration  29.62s
test exit 0
```

The typecheck and unit tests gave the same result before the types regeneration (20 files, 411 tests). I did not run e2e: P1-T04 changes no UI.

## Matrix summary per module

Each table below shows the rows each user reads, seed plus test fixtures, as asserted in the module files. The tables come from `tools/matrix_summary.py` over the test sources, and every number in them was confirmed by run a3.

The user columns, in seed order, are:
- founder; bh = Business Head;
- dmh = Digital Marketing Head; oh = Operations Head;
- hos = Head of Sales; exec = Sales exec; ops = Sales Ops;
- am = Account Manager; tl = Team Lead; emp = Employee;
- hr; talent; fin = Finance;
- admin = Portal Admin.

**Work**

| table | founder | bh | dmh | oh | hos | exec | ops | am | tl | emp | hr | talent | fin | admin |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| tasks | 40 | 40 | 16 | 1 | 14 | 4 | 3 | 18 | 20 | 15 | 4 | 2 | 2 | 1 |
| projects | 3 | 3 | 1 | 2 | 0 | 0 | 0 | 1 | 1 | 2 | 0 | 0 | 0 | 0 |
| project_members | 2 | 2 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| milestones | 2 | 2 | 1 | 1 | 0 | 0 | 0 | 1 | 1 | 2 | 0 | 0 | 0 | 0 |
| task_events | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 |
| task_templates | 2 | 2 | 2 | 1 | 1 | 1 | 1 | 1 | 2 | 2 | 1 | 1 | 1 | 1 |
| blockers | 3 | 3 | 2 | 1 | 1 | 0 | 0 | 1 | 2 | 3 | 0 | 0 | 0 | 0 |
| handoffs | 1 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 | 0 |
| reviews | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 |
| daily_updates | 4 | 4 | 2 | 0 | 2 | 1 | 0 | 0 | 2 | 1 | 4 | 0 | 0 | 0 |
| daily_update_status | 4 | 4 | 2 | 0 | 2 | 1 | 0 | 0 | 2 | 1 | 4 | 0 | 0 | 0 |
| daily_update_items | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 | 0 |
| department_summaries | 2 | 2 | 1 | 0 | 1 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| meetings | 2 | 2 | 1 | 0 | 1 | 0 | 0 | 1 | 1 | 0 | 1 | 1 | 0 | 0 |
| meeting_participants | 3 | 3 | 2 | 0 | 2 | 0 | 0 | 2 | 2 | 0 | 1 | 1 | 0 | 0 |

**Agency**

| table | founder | bh | dmh | oh | hos | exec | ops | am | tl | emp | hr | talent | fin | admin |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ad_accounts | 2 | 2 | 2 | 0 | 2 | 0 | 0 | 2 | 1 | 1 | 0 | 0 | 0 | 0 |
| ad_campaigns | 2 | 2 | 2 | 0 | 2 | 0 | 0 | 2 | 1 | 1 | 0 | 0 | 0 | 0 |
| ad_metrics_daily | 2 | 2 | 2 | 0 | 2 | 0 | 0 | 2 | 1 | 1 | 0 | 0 | 0 | 0 |
| ad_spend_intraday | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 |
| ad_creatives | 2 | 2 | 2 | 1 | 2 | 0 | 0 | 2 | 1 | 1 | 0 | 0 | 0 | 0 |
| ad_change_log | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 |
| tracking_checks | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| social_accounts | 2 | 2 | 2 | 0 | 2 | 0 | 0 | 1 | 2 | 1 | 0 | 0 | 0 | 0 |
| social_metrics_daily | 2 | 2 | 2 | 0 | 2 | 0 | 0 | 1 | 2 | 1 | 0 | 0 | 0 | 0 |
| content_items | 2 | 2 | 2 | 1 | 2 | 0 | 0 | 2 | 2 | 2 | 0 | 0 | 0 | 0 |
| qc_templates | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
| seo_sites | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| seo_metrics_daily | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| seo_keywords | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| seo_issues | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| influencer_campaigns | 2 | 2 | 2 | 0 | 2 | 0 | 0 | 1 | 2 | 2 | 0 | 0 | 0 | 0 |
| campaign_creators | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 |
| creators | 2 | 2 | 2 | 0 | 2 | 0 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 |
| creators_public | 2 | 2 | 2 | 0 | 2 | 0 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 |
| creator_outreach | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

**Studio**

| table | founder | bh | dmh | oh | hos | exec | ops | am | tl | emp | hr | talent | fin | admin |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| studio_items | 4 | 4 | 1 | 4 | 4 | 0 | 0 | 2 | 3 | 2 | 0 | 0 | 0 | 0 |

**Tech**

| table | founder | bh | dmh | oh | hos | exec | ops | am | tl | emp | hr | talent | fin | admin |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| defects | 2 | 2 | 0 | 2 | 0 | 1 | 0 | 1 | 1 | 2 | 0 | 0 | 0 | 0 |
| releases | 2 | 2 | 0 | 2 | 0 | 1 | 0 | 1 | 1 | 2 | 0 | 0 | 0 | 0 |
| incidents | 1 | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| evaluations | 1 | 1 | 0 | 1 | 0 | 1 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 |

**Insight**

| table | founder | bh | dmh | oh | hos | exec | ops | am | tl | emp | hr | talent | fin | admin |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| competitors | 2 | 2 | 1 | 0 | 2 | 0 | 2 | 1 | 2 | 2 | 0 | 0 | 2 | 0 |
| competitor_snapshots | 2 | 2 | 1 | 0 | 2 | 0 | 2 | 1 | 2 | 2 | 0 | 0 | 2 | 0 |
| recommendations | 1 | 1 | 0 | 0 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | 0 |
| budget_plans | 1 | 1 | 0 | 0 | 1 | 0 | 1 | 1 | 1 | 1 | 0 | 0 | 1 | 0 |
| client_reports | 1 | 1 | 1 | 0 | 1 | 0 | 1 | 0 | 1 | 1 | 0 | 0 | 1 | 0 |

**Management**

| table | founder | bh | dmh | oh | hos | exec | ops | am | tl | emp | hr | talent | fin | admin |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| kpi_definitions | 117 | 117 | 117 | 117 | 117 | 117 | 117 | 117 | 117 | 117 | 117 | 117 | 117 | 117 |
| decisions | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| kpi_targets | 4 | 4 | 3 | 0 | 0 | 0 | 0 | 0 | 2 | 1 | 4 | 0 | 0 | 0 |
| kpi_measurements | 2 | 2 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | 1 | 2 | 0 | 0 | 0 |
| performance_reviews | 3 | 3 | 1 | 0 | 1 | 1 | 0 | 0 | 1 | 0 | 3 | 1 | 0 | 0 |

**People**

| table | founder | bh | dmh | oh | hos | exec | ops | am | tl | emp | hr | talent | fin | admin |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| role_profiles | 14 | 14 | 14 | 14 | 14 | 14 | 14 | 14 | 14 | 14 | 14 | 14 | 14 | 14 |
| sheet_templates | 19 | 19 | 19 | 19 | 19 | 19 | 19 | 19 | 19 | 19 | 19 | 19 | 19 | 19 |
| sheet_template_columns | 192 | 192 | 192 | 192 | 192 | 192 | 192 | 192 | 192 | 192 | 192 | 192 | 192 | 192 |
| requisitions | 2 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 2 | 2 | 0 | 0 |
| candidates | 2 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 2 | 2 | 0 | 0 |
| leave_requests | 2 | 2 | 1 | 0 | 1 | 0 | 0 | 0 | 1 | 1 | 2 | 0 | 0 | 0 |
| hr_requests | 2 | 2 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 1 | 2 | 0 | 0 | 0 |
| employee_onboarding_items | 2 | 2 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 2 | 1 | 1 | 1 |
| policy_acknowledgements | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 2 | 0 | 0 | 1 |
| joiner_setups | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 3 | 0 | 0 | 0 |
| setup_requests | 2 | 2 | 1 | 0 | 1 | 0 | 0 | 1 | 1 | 0 | 2 | 0 | 0 | 0 |
| work_sheets | 2 | 2 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 2 | 0 | 0 | 2 |
| work_sheet_columns | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 0 | 0 | 0 |
| work_sheet_rows | 2 | 2 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 2 | 0 | 0 | 1 |
| person_setup_steps | 2 | 2 | 1 | 0 | 1 | 0 | 0 | 0 | 1 | 1 | 2 | 0 | 0 | 0 |

**Collaboration**

| table | founder | bh | dmh | oh | hos | exec | ops | am | tl | emp | hr | talent | fin | admin |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| alert_rules | 45 | 45 | 45 | 45 | 45 | 45 | 45 | 45 | 45 | 45 | 45 | 45 | 45 | 45 |
| notifications | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 | 0 |
| notification_preferences | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| person_settings | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| push_subscriptions | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| alerts | 3 | 3 | 1 | 0 | 1 | 0 | 1 | 1 | 1 | 1 | 1 | 0 | 1 | 1 |
| alert_events | 2 | 2 | 1 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 1 | 0 | 0 | 1 |
| access_requests | 2 | 2 | 1 | 0 | 1 | 1 | 0 | 0 | 1 | 1 | 0 | 0 | 0 | 2 |

The thread tables (threads, thread_messages, thread_participants, message_reactions) read 0 for everyone until P1-T09.

**Platform**

| table | founder | bh | dmh | oh | hos | exec | ops | am | tl | emp | hr | talent | fin | admin |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| settings | 22 | 22 | 22 | 22 | 22 | 22 | 22 | 22 | 22 | 22 | 22 | 22 | 22 | 22 |
| attachments | 2 | 2 | 1 | 0 | 1 | 0 | 0 | 1 | 1 | 1 | 1 | 0 | 0 | 0 |
| integration_connections | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| sync_runs | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| imports | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | 2 |
| saved_views | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 1 | 2 | 0 | 0 | 0 | 0 |

The audit_log reads are in 23_platform #31–34: the Founder reads all 13 fixture rows, the Portal Admin 5, and everyone else 0. Each module file also holds:
- insert and update matrices for all 14 users;
- an insert…RETURNING case for every permitted writer (58 cases);
- delete refused for all 14 (G-02);
- the three exit_on cases: today keeps access, passed with status unchanged reads 0 and writes 0, exited reads 0.

## Hand-count and fixture corrections

**The real seed confirmed every 14-user matrix as drafted.** No read, insert or update count changed between the draft and the passing run. The slips were in test technique and fixtures:

1. **`15_work` #17–19, #23 and #24 (fixture slip, not a count slip).**
   - **Symptom:** in run a1 every permitted task writer got `23502` where the test expected `1`, and every refused user already got `42501`. For example, #17 had BH, AM, TL and Employee at 23502 and the other ten at 42501, exactly the drafted writer set.
   - **Cause:** `tasks.due_at` is NOT NULL with no default, and the eight T04-K inserts left it out. The RLS check runs before the NOT NULL check, so the refusals were right and the counts were right.
   - **Fix:** I added `due_at = now() + interval '3 days'` to all eight inserts. Run a2 passed with every count unchanged.
2. **`03_policy_shape_t04` #6 (pin slip).**
   - **Symptom:** "have: 6, want: 9".
   - **Cause:** the test expected all 9 private functions to be definer and stable. By design, the 3 constant lists (`portal_admin_audit_tables`, `portal_admin_setting_keys`, `integration_alert_rules`) are immutable and invoker: they read no table, so they need no definer.
   - **Fix:** I split the pin into 6 definer building blocks (#6) and 3 immutable invoker constant lists (#7). The plan went from 35 to 36, so the P1-T04 total is 463 (462 at reconciliation).
3. **`03_policy_shape_t04` #20 (test technique).**
   - **Symptom:** pgTAP `results_eq` on `pg_policies` failed with "could not determine which collation to use".
   - **Cause:** `tablename` is `name` (collation C), and `pg_get_expr` text (`qual`, `with_check`) also comes back with collation C, while the expected literals use the default collation.
   - **Fix:** all three columns get `collate "default"`, with a comment on why. Because of this error, run a1 stopped the file after 19 tests and run a2 after 20. Tests #21–36 first ran in the M0 baseline and in run a3, and they passed on the first try.
4. **`qa_p1t05_probes` #6 (legitimately changed pin).** The masked-column list per audit trigger now includes `people:id,auth_user_id`, and `people_private` gains `documents_due_on`. This is the result of the approved audit-masking decision; see "Pinned counts that P1-T04 changes".

No policy was loosened to fit a test. No test showed a policy wrong against docs/04, so no policy logic changed during the apply phase. The one policy-side change is the column grants in "What was done" item 2, which tighten.

## Pinned counts that P1-T04 changes

| File (owner) | Assertion | Before | After | Approved |
|---|---|---|---|---|
| `supabase/tests/rls/01_grants.test.sql` (P1-T03) | the `*_public` views, security_invoker | 7 names | 15 names (adds candidates, creators, daily_updates, hr_requests, joiner_setups, leave_requests, meeting_participants, work_sheets) | yes |
| `supabase/tests/rls/01_grants.test.sql` (P1-T03) | accessors `private.*_hidden` | 7 | 15 | yes |
| `supabase/tests/triggers/audit.test.sql` (P1-T05) | `audit.secret_columns()` | 4 entries | 6 (adds `people.auth_user_id` and `people_private.documents_due_on`) | yes |
| `supabase/tests/triggers/qa_p1t05_probes.test.sql` (P1-T05 QA probe) | #6: masked columns per audit trigger | without `people` | adds `people:id,auth_user_id`; `people_private:...,emergency_contact,documents_due_on` | **no, for you to confirm** |

Every other pinned count still passes unchanged, including 00_rls_guard, 02_policy_shape, seed_shape and 00_spec_columns.

## Mutation check

**Method:**
- Each mutation is a set of SQL statements inserted right after `begin;` in a copy of the test file. It rolls back with the test.
- Each copy also creates pgtap inside the same transaction, as `supabase test db` does. Running a file alone otherwise fails with "function plan(integer) does not exist".
- Every copy ran through psql under the lock.
- **M0** is the same files with no mutation, and it passed in full. Each mutation file caught its mutation with zero SQL errors.
- Run a3 reset the database afterwards.
- Tools: `mut/make_mut.py` and `mut/run_mut.sh` in my scratch folder.

```
M0_baseline__03_policy_shape_t04.test: plan 1..36 | ok 36 | not ok 0 | errors 0
M0_baseline__15_work.test: plan 1..78 | ok 78 | not ok 0 | errors 0
M0_baseline__16_agency.test: plan 1..78 | ok 78 | not ok 0 | errors 0
M0_baseline__17_studio.test: plan 1..13 | ok 13 | not ok 0 | errors 0
M0_baseline__18_tech.test: plan 1..22 | ok 22 | not ok 0 | errors 0
M0_baseline__19_insight.test: plan 1..22 | ok 22 | not ok 0 | errors 0
M0_baseline__20_management.test: plan 1..30 | ok 30 | not ok 0 | errors 0
M0_baseline__21_people.test: plan 1..83 | ok 83 | not ok 0 | errors 0
M0_baseline__22_collab.test: plan 1..52 | ok 52 | not ok 0 | errors 0
M0_baseline__23_platform.test: plan 1..49 | ok 49 | not ok 0 | errors 0
M0_baseline__audit.test: plan 1..90 | ok 90 | not ok 0 | errors 0
M1_work_task_assigner__15_work.test: plan 1..78 | ok 77 | not ok 1 | errors 0
M10_collab_self_approval_access__22_collab.test: plan 1..52 | ok 51 | not ok 1 | errors 0
M11_platform_audit_masking__23_platform.test: plan 1..49 | ok 43 | not ok 6 | errors 0
M11_platform_audit_masking__audit.test: plan 1..90 | ok 89 | not ok 1 | errors 0
M12_platform_settings_timezone__23_platform.test: plan 1..49 | ok 44 | not ok 5 | errors 0
M2_agency_readers_write__16_agency.test: plan 1..78 | ok 51 | not ok 27 | errors 0
M3_studio_readers_insert__17_studio.test: plan 1..13 | ok 10 | not ok 3 | errors 0
M4_tech_readers_insert__18_tech.test: plan 1..22 | ok 21 | not ok 1 | errors 0
M5_insight_brand_readers_edit__19_insight.test: plan 1..22 | ok 21 | not ok 1 | errors 0
M6_management_reviews_open__20_management.test: plan 1..30 | ok 29 | not ok 1 | errors 0
M7_people_self_approval_leave__21_people.test: plan 1..83 | ok 81 | not ok 2 | errors 0
M8_people_hidden_reason__03_policy_shape_t04.test: plan 1..36 | ok 34 | not ok 2 | errors 0
M8_people_hidden_reason__21_people.test: plan 1..83 | ok 82 | not ok 1 | errors 0
M9_collab_record_alert__03_policy_shape_t04.test: plan 1..36 | ok 35 | not ok 1 | errors 0
M9_collab_record_alert__22_collab.test: plan 1..52 | ok 49 | not ok 3 | errors 0
```

| # | Module | Rule loosened | Caught by | What the failing assertion shows |
|---|---|---|---|---|
| M1 | work | `tasks_insert` without `assigned_by = me` | 15 #19 | 11 more users could insert a task naming the Business Head as assigner (want: BH only) |
| M2 | agency | `can_edit_brand_work` returns `can_see_brand_work` (readers write) | 16 #4, 5, 6, 9, 18, 19, 21, 24, 26, 27, 29, 30, 35, 37, 38, 43, 44, 49, 50, 52, 53, 55–57, 59–61 | The Founder, the Business Head and the Head of Sales (27 assertions each) and the AM (19) write ad, social, SEO and influencer rows they only read |
| M3 | studio | `studio_items_insert` check = `can_see_brand_work` | 17 #4–6 | The Founder, BH, OH, Head of Sales and AM (readers) insert studio items; the cross-SOW item is no longer refused to the TL and the Employee |
| M4 | tech | `defects_insert` check = `can_see_project` | 18 #4 | The Founder, who reads TP1 but does not work on it, files a defect |
| M5 | insight | `budget_plans_update` = `can_see_brand` | 19 #15 | The Founder, Head of Sales, Sales Ops, Employee and Finance edit a budget they only read |
| M6 | management | `performance_reviews_select` = signed in | 20 #21 | The 11 users outside the review audience (all but the Founder, BH and HR) read every review (docs/04 §6) |
| M7 | people, **self-approval** | leave update check without the status rule | 21 #26, #28 | The Employee approves own LR1; HR approves own LR3 (have 1, want 42501) |
| M8 | people, hidden column | `grant select (reason) on leave_requests` | shape #22, #23; 21 #21 | The hidden-column and pii pins break; `reason` becomes selectable for all 14 users |
| M9 | collab, **`can_see_record` on `'alert'`** | refusal removed, `'alert'` mapped to alerts | shape #20; 22 #36–38 | `can_see_record('alert', AL1)` true for 6 users (want false for all 14); AL4 and its events widen to the DMH, AM, TL and Employee |
| M10 | collab, **self-approval** | access update check without the pending clause | 22 #44 | The Business Head approves own AR3 (have 1, want 42501) |
| M11 | platform, **audit masking** | `secret_columns()` without the 2 additions, then `attach_all()` | 23 #37–42; audit.test #9 | The Founder sees 14 `auth_user_id` values and the `documents_due_on` dates (`null -> 2027-01-02`) in the trail |
| M12 | platform | `settings_update` lets the Portal Admin change any key | 23 #5, 6, 7, 10, 11 | The Portal Admin changes working_hours, timezone and billing_rules |

## Acceptance criteria: each one with evidence

| Criterion (BUILD_PLAN P1-T04) | Evidence |
|---|---|
| "Same as T03": docs/04 §3 rows hold in pgTAP for the 14 seeded users | 15–23 pass in run a3 (427 assertions); matrices above |
| Same as T03: grants cut back, hidden columns via column grants or views, pinned | shape #22–28, plus 01_grants (15 views, 15 accessors), pass in a3 |
| Same as T03: policies call helpers as `(select fn())`; anon cannot execute | shape #17, #5, #9 |
| No table without select, insert and update policies (`pg_policies`) | shape #10, #11 (82 tables, one of each, 246 policies), #14, #15, #16 (113 tables, 339 policies); G-02 by #13 |
| audit_log: Founder reads every row | 23 #31, #32 |
| audit_log: Portal Admin only an explicit, pinned list, never attachments or saved_views | shape #29–31; 23 #31–33 |
| audit_log insert and update refuse everyone | 23 #35, #36 |
| Only the Founder and the Business Head change `settings.working_hours` and `settings.timezone` | 23 #5, #6, #10, #11; shape #34; mutation M12 caught |
| `joiner_setups` follows docs/09: HR sees the private step, others do not | 21 #49–53 (`draft` not selectable on the table; `joiner_setups_public` shows it to HR only) |
| `authenticated` never gets UPDATE on `people.auth_user_id` | shape #26 (no UPDATE, INSERT or SELECT) |
| No table with personal-data or hidden columns keeps table-level SELECT | shape #23, #24 (16 tables); mutation M8 caught |
| audit_log never shows a hidden column's value to a reader who cannot read it | 23 #37–42 (`auth_user_id` and `documents_due_on` masked in the trigger); shape #32, #33 (fees, daily update content and sheet links left to the Founder allowlist); mutation M11 caught |
| Definition of done: lint, typecheck, unit tests, `supabase test db`, spec check | all pass; output above |
| Types regenerated | `web/src/types/database.ts` regenerated raw |

## TODO(Q-xx) defaults used

| Question | Default used | Where |
|---|---|---|
| Q-35, Operations Head's remit | The OH oversees Studio, AI Studio and Tech, and sees cross-department handoffs everywhere | `02b_rls_helpers_more.sql` (comment at line 648, `can_oversee_department` and the handoff helpers); `03_rls_work.sql` handoffs; `03_rls_studio.sql` |
| Q-19, cover when a Team Lead is away | The TL's manager covers, then the Business Head | `02b_rls_helpers_more.sql` (line 1068, leave decisions in `can_manage_person`) |

Other open points, marked "open question" in comments, are not in QUESTIONS.md. Each takes the narrower reading:
- `blockers.needed_from_id` does not widen reach (02b, line 447);
- `ad_creatives`: "Studio sees creatives of brands it serves" is drafted as the readers of the linked studio item;
- insight readers follow `can_see_brand` literally, so Sales Ops and Finance read insight;
- "who is away" without the leave reason needs a view; it is not drafted;
- the Portal Admin's `role_profiles.home_page` waits for P1-T04b;
- the Head of Sales and the Portal Admin have no home department in the seed (15_work).

## Anything outside the write paths that is needed

- **Edited P1-T03 and P1-T05 tests:** 01_grants and audit.test, both approved. Also `supabase/tests/triggers/qa_p1t05_probes.test.sql` test 6, which I edited because the approved audit masking changes it, though it was not on the approved list. Please confirm.
- **`web/src/types/database.ts`:** regenerated, as asked.
- **LOG.md:** I did not add the entry. That is for the coordinator.
- **For P1-T04b:**
  - the column UPDATE grants on `leave_requests`, `hr_requests` and `access_requests` are column guards in effect. P1-T04b may keep them or take them over with its trigger;
  - the P1-T04b draft column list in BUILD_PLAN already names the remaining column cases.
- **For P1-T09:**
  - it replaces the deny-all policies on the four thread tables;
  - it adds 'thread', 'page' and 'kpi' to `can_see_record`, which must keep refusing 'alert' and any table whose select policy calls it (pinned by shape #20).

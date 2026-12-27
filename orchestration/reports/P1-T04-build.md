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

# Round 2

This section is by the round 2 finisher. The round 2 builder wrote the fixes for security H-1 to M-3 and L-3 but did not run them (LOG.md line 103). I verified them, added QA D-2 to D-6 and the 'person' change from the coordinator's decisions, and ran everything below.

- Nothing is committed or pushed. No `.env*` file was read, and nothing remote was used.
- Every database command ran through the lock helper. Lock periods: 20:26:26 to 20:41:09Z, 20:59:48 to 21:12:52Z, 21:30:27 to 21:40:59Z and 21:41:04 to 21:45:26Z. Each was under 15 minutes, and I released the lock between them. I never stopped or started the stack.
- Branch `p1-t04` at `d64d6b7` (the QA report commit on top of `9cc7cbe`, the P1-T05b merge). The round 2 work is uncommitted in the worktree.

## Changed files (round 2)

| File | What |
|---|---|
| `20261222172907_02b_rls_helpers_more.sql` | H-2: `private.can_read_record_content(record_type, record_id)` (definer, stable, from `current_person_id()`; the 10 hidden-column types through their accessor; 'person' for HR only; 'alert', unknown types and a null id false) and `public.can_see_record` as its definer alias. M-1: `can_decide_request_of`. M-2: `can_write_task`, `can_review` and `can_write_handoff` check the outcome columns. L-3. D-3, D-4, D-5 (below). D-6: new `public.can_edit_alert_rule(code)`. 79 public helpers (was 77). |
| `20261222172909_03_rls_work.sql` | tasks and handoffs pass the outcome columns to the helpers (M-2, L-3); reviews header |
| `20261222172920_03_rls_management.sql` | M-3: review insert check, and `guard_performance_reviews` (before update) |
| `20261222172922_03_rls_people.sql` | H-1: `guard_people` replaced (the manager rule). D-4: a comment only; the leave policies are unchanged |
| `20261222172924_03_rls_collab.sql` | M-1: access request update through `can_decide_request_of`. D-6: `alert_rules_update` through `can_edit_alert_rule`, and `guard_alert_rules` |
| `20261222172926_03_rls_platform.sql` | D-2: imports read and upload per docs/04 §3; attachments header (H-2) |
| `supabase/tests/rls/24_security_r2.test.sql` | new, 114 assertions. #1 to #82, by the round 2 builder, cover H-1 to M-3 and L-3; I corrected two of them (#43, #47). #83 to #113, mine, cover 'person' and D-2 to D-6. #114 is the M-3 gap that the mutation check found. |
| `02_policy_shape`, `03_policy_shape_t04`, `10_org`, `12_catalogue`, `20_management`, `21_people`, `22_collab`, `23_platform` | see "Changed expectations" |
| `web/src/types/database.ts` | regenerated raw: `can_decide_request_of` and `can_edit_alert_rule` added; `can_write_handoff` and `can_write_task` gain the M-2 arguments (8 lines added, 2 changed) |
| `orchestration/reports/P1-T04-build.md` | this section |

## Findings and fixes

| Finding | Fix | Tests (24 = `24_security_r2`) |
|---|---|---|
| H-1 (High): HR sets `manager_id` under its own report and gains line reach | `guard_people`: below the top, only the manager of an employee, sales executive or talent changes, never one's own; the new manager must hold a managing post (founder, BH, DMH, OH, Head of Sales, TL) and must not be the caller or below the caller. The AM is not a managing post (decision 2). | 24 #3 to #15; 10_org and 12_catalogue M-R2-1 |
| H-2 (High): `can_see_record` is row-level, so files, alerts and reviews leak hidden content | `private.can_read_record_content`: each mapped table's select rule by hand, plus the accessor for the 10 types with hidden columns; `can_see_record` is its definer alias. Content = the row plus its hidden columns (decision 1). | 24 #16 to #50; 03_policy_shape_t04 #3, #4, #20 to #23 |
| QA D-1 (Medium): HR reads records attached to a daily update | the same flaw as H-2, same fix. Confirmed covered: 24 #16 (review note), #18 (attachment), #22 and #23 (alert and its events), #24 (rpc), #32 (content check), all with HR = 0 | 24 #16, #18, #22 to #24, #32 |
| 'person' (coordinator's change to H-2) | `v := my_role() = 'hr' and the person exists`: the readers of `people_private`'s content, not `can_see_person` | 24 #43, #83 to #85; 23_platform #13 |
| M-1 (Medium): a Team Lead picks who approves its own request (peer delegation) | `can_decide_request_of(person)`: the decider's normal rule, and never through a delegation from that person (literal reading, decision 2) | 24 #51 to #57 |
| M-2 (Medium): the assignee approves their own work; self-review; handoffs accepted by the requester | `can_write_task`: the assignee cannot approve, cannot close unless approved, cannot set `first_pass` or `approved_at`. `can_review`: six record types with a review flow, never the subject. `can_write_handoff`: filed as requested; accepted only by the receiving side. These are the policy parts. The column parts (`due_at`, and `daily_updates.submitted_at` and `is_late`) go to P1-T04b (LOG.md line 96). | 24 #58 to #69 |
| L-3 (Low): handoffs filed in someone else's name | `requested_by` = the caller on insert, frozen on update | 24 #70 to #72 |
| M-3 (Medium): the subject rewrites a submitted review; HR writes its own review | review policies plus `guard_performance_reviews`: after submission only the reviewer changes score and status, the subject only acknowledges; nobody reviews themself; HR does not read or write its own | 24 #39, #40, #73 to #82, #114; 20_management PR2 |
| QA D-2 (Medium): Finance cannot import; roles outside §3 can | docs/04 §3 "Integrations, imports, sync runs": read by the Founder and the BH (R), the Portal Admin and the uploader; upload by the Portal Admin (any sheet), Finance ("import billing": `invoices`, `payments`) and HR ("import people": `people`, `people_private`); the sheet rule holds on update too. **HR: see "For the coordinator".** | 24 #86 to #92; 23_platform #22 to #24 |
| QA D-3 (Low): handoffs filed by roles without Tasks write | the insert branch of `can_write_handoff` needs a Tasks-and-projects writer per §3 (BH RW, DMH S W, OH S W, AM S W, TL S W, Employee O W), inside the existing department rules. Not the Founder (R), the Head of Sales (S), the Sales executive or Sales Ops (O), HR, Talent, Finance or the Portal Admin. | 24 #93 |
| QA D-4 (Low): the Founder decides every leave and access request | `can_decide_request_of`: the Founder decides only as the person's direct manager, or as the manager of the person's Team Lead (the Q-19 cover chain). The BH and DMH are unchanged. HR requests were already HR-only. | 24 #94 to #101; 21_people #26 to #28; 22_collab #42 |
| QA D-5 (Low): the Head of Sales cannot read Sales KPI targets | `can_see_kpi_scope`: a DMH, OH or Head of Sales reads the department scope of a department it leads (`lead_person_id`). Targets and measurements; editing unchanged; the team_lead-only parts of P1-T03 H2 elsewhere untouched. | 24 #102 to #105 |
| QA D-6 (Low): the Portal Admin cannot change the integration alert rules | `can_edit_alert_rule(code)`: the Founder and the BH any rule, the Portal Admin the three in `private.integration_alert_rules()`. `guard_alert_rules`: below the top, only `enabled` and `params` (the thresholds) change. | 24 #106 to #113; 03_policy_shape_t04 #2, #25, #26; 02_policy_shape #14 |
| QA D-7 (Low): 02b outside the write paths | accepted after the fact (decision 10); nothing to change | none |

## Control runs

**Round 1 code** (the round 2 builder's run, `run/control_round1_24.out` in its scratch folder, test 24 as it then stood): plan 62, ok 16, not ok 46. The 16 that passed are the setup checks (#1 to #3) and the 13 controls; every other assertion failed.

I did not run the current test 24 against round 1 code; the snapshot control below covers my additions.

**Snapshot of the round 2 builder's code, before my changes** (a copy of `supabase/` taken before I edited anything; `supabase db reset --workdir <snapshot>`, then the worktree tests through psql with the pgTAP prelude; test 24 then had 113 assertions, and #114 came later). 20:26:36 to 20:30:30Z:

```
24_security_r2: plan 1..113 ok 90 not_ok 23 errors 0
21_people: plan 1..83 ok 80 not_ok 3 errors 0
22_collab: plan 1..52 ok 51 not_ok 1 errors 0
23_platform: plan 1..49 ok 45 not_ok 4 errors 0
20_management: plan 1..30 ok 30 not_ok 0 errors 0
15_work: plan 1..78 ok 78 not_ok 0 errors 0
03_policy_shape_t04: plan 1..42 ok 40 not_ok 2 errors 0
02_policy_shape: plan 1..16 ok 15 not_ok 1 errors 0
```

Every failure is one of mine, and every one of mine that is not a control fails:
- 24: #43, #83 to #85 ('person'); #86 to #90, #92 (D-2); #93 (D-3); #94, #96, #101 (D-4); #102, #103 (D-5); #106, #108 to #112 (D-6); and #47, the coverage count, which was a wrong hand estimate (see below). The controls #91, #95, #97 to #100, #104, #105, #107, #113 pass on the snapshot, as they should.
- 21_people #26 to #28 and 22_collab #42 (D-4); 23_platform #13 ('person'), #22 to #24 (D-2); 03_policy_shape_t04 #2 (helper count 79) and #25 (`guard_alert_rules`); 02_policy_shape #14 (the guard list).
- The H-1 to M-3 assertions (24 #3 to #82 but #43 and #47) all pass on the snapshot: the round 2 builder's fixes hold.

Some of the real values on the snapshot, for the record: Finance got 42501 on `invoices.csv` while the AM, the TL, Sales Ops and HR got 1 (#86); the Founder approved the Employee's leave (#94) and access request (#96); the Head of Sales read 0 sales targets (#102); the Portal Admin changed 0 alert rules (#108).

## Full suite

**Run f1** (20:30:37Z reset from the worktree, 20:31:21Z `supabase test db`): one failure, 24 #47.

```
# Failed test 47: "parity coverage: 28 of the 53 mapped tables hold rows (seed and fixtures); the other 25 are empty in the seed"
#         have: 39
#         want: 25
# Looks like you failed 1 test of 113
Files=29, Tests=3876, 549 wallclock secs ( 1.03 usr  0.20 sys +  0.72 cusr  0.97 csys =  2.92 CPU)
Result: FAIL
```

I counted the rows (below), corrected #47 to 39, and ran again.

**Run f2** (20:59:57Z `supabase db reset` from the worktree: 22 migrations applied, "Finished supabase db reset on branch p1-t04.", exit 0; then `supabase test db` at 21:00:54Z):

```
/Users/ADMIN/Downloads/admin_panel-p1-t04/supabase/tests/rls/24_security_r2.test.sql ........ ok
...
All tests successful.
Files=29, Tests=3876, 350 wallclock secs ( 1.02 usr  0.24 sys +  0.74 cusr  1.09 csys =  3.09 CPU)
Result: PASS
```

**Run f3, the final run.** The mutation check found a gap (R10, below), so I added 24 #114 and ran again: `supabase db reset` from the worktree at 21:41:27Z (22 migrations, exit 0), then `supabase test db` at 21:42:11Z.

```
/Users/ADMIN/Downloads/admin_panel-p1-t04/supabase/tests/rls/24_security_r2.test.sql ........ ok
All tests successful.
Files=29, Tests=3877, 183 wallclock secs ( 0.63 usr  0.16 sys +  0.57 cusr  0.68 csys =  2.04 CPU)
Result: PASS
```

All 29 files pass. The round 1 total was 3702. Round 2 adds 175:
- 114 in 24_security_r2;
- 6 in 03_policy_shape_t04;
- 55 in `triggers/audit_hardening.test.sql`, from the P1-T05b merge.

The P1-T04 files now hold 583 assertions:
- 03_policy_shape_t04: 42;
- 15_work to 23_platform: 427 (78, 78, 13, 22, 22, 30, 83, 52 and 49, the round 1 counts);
- 24_security_r2: 114.

## Changed expectations, old against new

| Test | Old | New | Reason |
|---|---|---|---|
| 10_org M-R2-1 (QA C15) | `1 42501 0` | `42501 42501 0` | H-1: HR can no longer put the TL under Talent (approved, decision 3) |
| 10_org M-R2-1 (security A4b) | `1 42501 0` | `42501 42501 0` | H-1 (approved) |
| 12_catalogue M-R2-1 (QA C15) | `1 42501 0` | `42501 42501 0` | H-1 (approved) |
| 02_policy_shape #14, the guard triggers | 4 guards | + `performance_reviews.guard_performance_reviews` (M-3, approved) and + `alert_rules.guard_alert_rules` (D-6, **mine, please confirm**: same P1-T03 file, same kind of change) | new guards |
| 03_policy_shape_t04 #2 | 77 helpers | 79 | `can_decide_request_of` (M-1), `can_edit_alert_rule` (D-6) |
| 03_policy_shape_t04 #3, #4 | `can_see_record` security invoker on purpose | every helper definer, `can_see_record` included; `private.can_read_record_content` definer and not executable by anon or authenticated | H-2 |
| 03_policy_shape_t04 #20 | the no-recursion check read `can_see_record` | it reads `private.can_read_record_content` | H-2 |
| 03_policy_shape_t04, plan | 36 | 42: + 3 H-2 content checks (#21 to #23), + the two guard pins (#24, #25), + the guard function check (#26) | M-3, D-6, H-2 |
| 20_management PR2 submitted, to acknowledged | HR `1` | HR `42501` | M-3: after submission only the reviewer, and the subject's acknowledgement |
| 20_management PR2, back to draft | HR `1` | HR `42501` | M-3 |
| 21_people #26, LR1 to approved | `1 1 1 0 0 0 0 0 1 42501 1 0 0 0` | `42501 1 1 0 0 0 0 0 1 42501 1 0 0 0` | D-4: the Founder is not the Employee's manager or its TL's manager |
| 21_people #27, LR1 to cancelled | `1 1 1 0 0 0 0 0 1 1 1 0 0 0` | `42501 1 1 0 0 0 0 0 1 1 1 0 0 0` | D-4 ("otherwise the Founder only reads") |
| 21_people #28, HR's own LR3 | `1 1 0 0 0 0 0 0 0 0 42501 0 0 0` | `42501 1 0 0 0 0 0 0 0 0 42501 0 0 0` | D-4: HR reports to the BH, not the Founder |
| 22_collab #42, AR1 | `1 1 1 0 0 0 0 0 1 0 0 0 0 0` | `0 1 1 0 0 0 0 0 1 0 0 0 0 0` | D-4. 0, not 42501: the access request update's USING clause already calls `can_decide_request_of`; the leave USING clause does not, so there the Founder reaches the row and the check refuses (42501) |
| 23_platform #13, attachments | `2 2 1 0 1 0 0 1 1 1 1 0 0 0` | `1 1 1 0 0 0 0 1 1 1 1 0 0 0` | 'person': AT2, on the Head of Sales's person record, is now HR only (the Founder, the BH and the Head of Sales lose it) |
| 23_platform #22, imports read | `2 0 0 0 0 0 0 1 0 0 1 0 0 2` | `2 2 0 0 0 0 0 1 0 0 1 0 0 2` | D-2: the BH reads (§3 R) |
| 23_platform #23, `tasks.csv` in one's own name | `42501 ×6, 1 1 1, 42501, 1, 42501 42501, 1` | `42501 ×13, 1` | D-2: `tasks.csv` is neither billing nor people, so only the Portal Admin |
| 23_platform #24, `tasks.csv` naming HR | round 1 `42501 ×10, 1, 42501 ×3` ("only HR"); LOG.md line 92 approved the own-name result after P1-T05b | `42501 ×13, 1` | see "The imports in HR's name vector" |
| 24 #43, 'person' content | `1 1 1 0 0 0 0 0 1 1 1 0 0 0` (the round 2 builder's `can_see_person`) | HR only | the coordinator's 'person' decision |
| 24 #47, parity coverage | 25 empty of 53 | 39 empty of 53 | real data, see below |

### The imports "in HR's name" vector (decision 11)

Since P1-T05b, `_stamp_actor` sets `created_by` to the caller before RLS checks the row, so an insert that names HR is stored in the caller's own name. The result is therefore the own-name result for `tasks.csv`, which under D-2 is the Portal Admin only. The assertion now also checks the stored value (`returning created_by`, then `where created_by = current_person_id()`), so the Portal Admin's 1 shows the row was stored in the Portal Admin's name, never HR's. Recomputed: `42501` for 13 users, `1` for the Portal Admin. Real run f1: 23_platform passed, #24 included.

### Hand estimates corrected from real data

- **24 #47, parity coverage.** The round 2 builder wrote "28 of the 53 mapped tables hold rows; the other 25 are empty". Real counts after a reset from the worktree (`select count(*)` on each mapped table): the seed fills 3 (`brands` 6, `opportunities` 8, `tasks` 40); the file's own fixtures fill 11 more (`daily_updates`, `hr_requests`, `joiner_setups`, `work_sheets`, `requisitions`, `candidates`, `access_requests`, `leave_requests`, `handoffs`, `meetings`, `performance_reviews`). So 14 hold rows and 39 are empty, and the run said `have: 39, want: 25`. I changed the expectation to 39. For the 39 empty tables only the shape checks (03_policy_shape_t04 #21 to #23) hold the branch, not the row-by-row parity. That is weaker, and a P1-T04b or QA fixture would close it.
- No matrix value was wrong. Apart from #47, the first full run passed every assertion.

## Mutation check (round 2)

**Method**, as in round 1:
- Each mutation is SQL inserted right after `begin;` in a copy of a test file, so it rolls back with the test. `make_mut_r2b.py` holds the round 2 builder's 13 prepared mutations (R1 to R12, with R2 in two forms) and my 8 (R13 to R20).
- Each copy creates pgTAP in the same transaction and runs through psql under the lock. The database was reset from the worktree at the start of each lock period.
- **Trimmed copies of test 24.** A full copy of 24 took 250 s through psql, and 21 of them would have held the shared lock for over 80 minutes. So, apart from the full R0 baseline, each mutated copy of 24 keeps the setup (harness and fixtures, lines 1 to 284) plus only the sections that hold the mutated rule, with `plan(113)` replaced by `no_plan()`. The sections do not depend on each other (H-1 puts the seed line back before H-2 starts). A trimmed baseline of the later sections passed in full, and every mutated run had zero SQL errors.
- Trimmed numbers are given below in the full file's numbering: the H-2 sections are #16 to #50, M-1 #51 to #57, M-2 #58 to #69, L-3 #70 to #72, M-3 #73 to #82, the finisher's part #83 to #114.
- Tools, all in my scratch folder `p1t04/fin/mut/`: `make_mut_r2b.py`, `trim24.py`, `run_mutphase.sh`.

Baselines (no mutation), 21:07Z to 21:12Z, and 21:30Z:

```
R0_baseline__10_org.test: plan 1..98 | ok 98 | not ok 0 | errors 0 | 4s
R0_baseline__15_work.test: plan 1..78 | ok 78 | not ok 0 | errors 0 | 35s
R0_baseline__20_management.test: plan 1..30 | ok 30 | not ok 0 | errors 0 | 3s
R0_baseline__21_people.test: plan 1..83 | ok 83 | not ok 0 | errors 0 | 6s
R0_baseline__22_collab.test: plan 1..52 | ok 52 | not ok 0 | errors 0 | 5s
R0_baseline__23_platform.test: plan 1..49 | ok 49 | not ok 0 | errors 0 | 27s
R0_baseline__24_security_r2.test: plan 1..113 | ok 113 | not ok 0 | errors 0 | 250s
R0t_baseline_trimmed__24t_M1+M2+L3+M3+FIN: plan 1..65 | ok 65 | not ok 0 | errors 0 | 2s
```

Mutations, 21:30Z to 21:40Z (test 24 at 113 assertions):

```
R1_H1_manager_id__10_org.test: plan 1..98 | ok 96 | not ok 2 | errors 0 | 3s
R1_H1_manager_id__24t_H1: plan 1..15 | ok 6 | not ok 9 | errors 0 | 2s
R2a_H2_daily_update_row_only__24t_H2a+H2b: plan 1..37 | ok 28 | not ok 9 | errors 0 | 246s
R2b_H2_rls_based_check__22_collab.test: plan 1..52 | ok 50 | not ok 2 | errors 0 | 3s
R2b_H2_rls_based_check__24t_H2a+H2b: plan 1..37 | ok 8 | not ok 29 | errors 0 | 23s
R3_M1_delegate_decides__24t_M1: plan 1..9 | ok 6 | not ok 3 | errors 0 | 1s
R4_M1_tl_decides_post_holders__24t_M1: plan 1..9 | ok 8 | not ok 1 | errors 0 | 0s
R5_M2_assignee_outcome__24t_M2: plan 1..14 | ok 10 | not ok 4 | errors 0 | 1s
R6_M2_review_role_only__15_work.test: plan 1..78 | ok 78 | not ok 0 | errors 0 | 11s
R6_M2_review_role_only__24t_M2: plan 1..14 | ok 11 | not ok 3 | errors 0 | 1s
R7_M2_handoff_accept_any_writer__15_work.test: plan 1..78 | ok 78 | not ok 0 | errors 0 | 11s
R7_M2_handoff_accept_any_writer__24t_M2: plan 1..14 | ok 13 | not ok 1 | errors 0 | 2s
R8_L3_handoff_requester_free__15_work.test: plan 1..78 | ok 78 | not ok 0 | errors 0 | 11s
R8_L3_handoff_requester_free__24t_L3: plan 1..5 | ok 3 | not ok 2 | errors 0 | 1s
R9_M3_no_column_guard__20_management.test: plan 1..30 | ok 28 | not ok 2 | errors 0 | 2s
R9_M3_no_column_guard__24t_M3: plan 1..12 | ok 8 | not ok 4 | errors 0 | 1s
R10_M3_hr_writes_own_review__20_management.test: plan 1..30 | ok 30 | not ok 0 | errors 0 | 1s
R10_M3_hr_writes_own_review__24t_M3: plan 1..12 | ok 12 | not ok 0 | errors 0 | 1s
R11_M3_reads_own_draft__20_management.test: plan 1..30 | ok 29 | not ok 1 | errors 0 | 1s
R11_M3_reads_own_draft__24t_M3: plan 1..12 | ok 11 | not ok 1 | errors 0 | 1s
R12_M3_insert_own_review__20_management.test: plan 1..30 | ok 30 | not ok 0 | errors 0 | 2s
R12_M3_insert_own_review__24t_M3: plan 1..12 | ok 10 | not ok 2 | errors 0 | 1s
R13_D2_imports_any_sheet__23_platform.test: plan 1..49 | ok 47 | not ok 2 | errors 0 | 5s
R13_D2_imports_any_sheet__24t_FIN: plan 1..33 | ok 29 | not ok 4 | errors 0 | 2s
R14_D2_imports_update_sheet_free__24t_FIN: plan 1..33 | ok 32 | not ok 1 | errors 0 | 2s
R15_D3_handoff_any_role__15_work.test: plan 1..78 | ok 78 | not ok 0 | errors 0 | 12s
R15_D3_handoff_any_role__24t_FIN: plan 1..33 | ok 32 | not ok 1 | errors 0 | 1s
R16_D4_founder_decides_all__21_people.test: plan 1..83 | ok 80 | not ok 3 | errors 0 | 2s
R16_D4_founder_decides_all__22_collab.test: plan 1..52 | ok 51 | not ok 1 | errors 0 | 2s
R16_D4_founder_decides_all__24t_FIN: plan 1..33 | ok 30 | not ok 3 | errors 0 | 2s
R17_D5_led_department_any_role__20_management.test: plan 1..30 | ok 30 | not ok 0 | errors 0 | 2s
R17_D5_led_department_any_role__24t_FIN: plan 1..33 | ok 32 | not ok 1 | errors 0 | 2s
R18_D6_admin_every_rule__22_collab.test: plan 1..52 | ok 51 | not ok 1 | errors 0 | 3s
R18_D6_admin_every_rule__24t_FIN: plan 1..33 | ok 31 | not ok 2 | errors 0 | 2s
R19_D6_no_alert_rule_guard__24t_FIN: plan 1..33 | ok 30 | not ok 3 | errors 0 | 2s
R20_person_as_can_see_person__23_platform.test: plan 1..49 | ok 48 | not ok 1 | errors 0 | 6s
R20_person_as_can_see_person__24t_H2b+FIN: plan 1..53 | ok 49 | not ok 4 | errors 0 | 171s
```

**R10 was not caught.** Its loosened rule lets HR write any review, its own included. Two other layers mask it for every vector the suite had: the select rule hides HR's own draft from HR (so its update reaches 0 rows), and `guard_performance_reviews` refuses the subject everything after submission except the acknowledgement. One part of HR's write rule has no second layer: "nobody is the reviewer of their own review" on update (#79 tests it on insert only). I added **24 #114**, an update matrix that sets `reviewer_id = person_id` on the Employee's draft PE1. Expected and real: `0 0 0 0 0 0 0 0 42501 0 42501 0 0 0`. Rerun at 21:40Z, against a trimmed copy with M-3 and the finisher's part:

```
R0t_baseline_trimmed__24t_M3+FIN: plan 1..44 | ok 44 | not ok 0 | errors 0
R10_M3_hr_writes_own_review__24t_M3+FIN: plan 1..44 | ok 43 | not ok 1 | errors 0
 not ok 44 - M-3: nobody makes the subject the reviewer of their own review on update (HR and the TL refused)
 #         have: founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 0 | hr 1 | talent 0 | fin 0 | admin 0
 #         want: founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0
```

| # | Finding | Rule loosened | Caught by (24 in full numbering) |
|---|---|---|---|
| R1 | H-1 | `guard_people` back to round 1's manager rule | 24 #4 to #8, #11 to #14; 10_org M-R2-1 (both) |
| R2a | H-2 | daily update checked by its row (HR passes), not its content | 24 #16, #18, #22, #23, #24, #29, #32, #49, #50 |
| R2b | H-2 | an RLS-based check (round 1's form), which answers true as postgres with the claims switched | 24 #16 to #30, #32 to #43, #49, #50 (29); 22_collab alerts, alert_events |
| R3 | M-1 | a delegate decides the delegator's requests | 24 #53, #54, #56 |
| R4 | M-1 | the TL decides access requests of post holders | 24 #57 |
| R5 | M-2 | the assignee sets the outcome | 24 #58 to #61 |
| R6 | M-2 | `can_review` by role only (round 1) | 24 #63, #65, #66 (not 15_work) |
| R7 | M-2 | handoffs accepted by any writer | 24 #67 (not 15_work) |
| R8 | L-3 | `requested_by` free | 24 #70, #71 (not 15_work) |
| R9 | M-3 | `guard_performance_reviews` dropped | 24 #73, #74, #80, #82; 20_management PR2 (2) |
| R10 | M-3 | HR writes any review, its own included | **24 #114 (new)**; nothing before it |
| R11 | M-3 | HR reads its own draft | 24 #76; 20_management #21 |
| R12 | M-3 | insert check `my_role() = 'hr'` only | 24 #78, #79 (not 20_management) |
| R13 | D-2 | imports insert: Portal Admin, Finance or HR, any sheet | 24 #86 to #89; 23_platform #23, #24 |
| R14 | D-2 | imports update without the sheet rule | 24 #90 |
| R15 | D-3 | handoffs filed by any role inside the department rules | 24 #93 (not 15_work) |
| R16 | D-4 | the Founder decides every request again | 24 #94, #96, #101; 21_people #26 to #28; 22_collab #42 |
| R17 | D-5 | a led department's KPIs for any role | 24 #104 (Finance, which leads finance, then reads its targets) |
| R18 | D-6 | the Portal Admin edits every alert rule | 24 #107, #108; 22_collab alert_rules update |
| R19 | D-6 | `guard_alert_rules` dropped (inside the rolled-back test transaction) | 24 #110 to #112 |
| R20 | 'person' | 'person' back to `can_see_person` | 24 #43, #83 to #85; 23_platform #13 |

All 21 mutations are caught, R10 only since #114. Each mutated file ran with zero SQL errors.

## Types, spec, web

- `supabase gen types typescript --local > web/src/types/database.ts` (under the lock, stderr kept apart). Exit 0. stderr: "Warning: --local isn't needed (local is the default) and will be removed in v4", then "Generated TypeScript is unformatted. Format it with: npx oxfmt". Raw output kept, as in round 1 (`.prettierignore` lists the file). `git diff --stat`: `1 file changed, 8 insertions(+), 2 deletions(-)`.
- `python spec/spec.py`: `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`. Then `git diff --exit-code --stat -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema`: no output, exit 0.
- In `web/`: `pnpm install --offline --frozen-lockfile` ("Done in 814ms using pnpm v12.30.1"). Then `pnpm lint` exit 0; `pnpm typecheck` exit 0 ("Types generated successfully", tsc clean); `pnpm test` exit 0, "Tests  411 passed (411)".

## For the coordinator

1. **D-2 and HR (possible conflict, my call).** The decision said "the Portal Admin any sheet; Finance the billing sheets only; nobody else", and also "check §3's exact wording for every role and implement exactly that". docs/04 §3 gives HR "import people". I followed §3: HR may upload `people.csv` and `people_private.csv`. If "nobody else" was meant, drop the HR branch in `imports_insert` and `imports_update` (one line each, `03_rls_platform.sql`), and change 24 #88 to the Portal Admin only. 23_platform #22 (HR reads its own IM1, sheet `people`) holds either way. #25 (HR cancels its own IM1, today `1` for HR) would turn to 42501 for HR, because the update check repeats the upload rule.
2. **Which sheets are "billing" and "people"** is my reading: billing = `invoices`, `payments`; people = `people`, `people_private`. Not included: `people_costs` (Finance's table in docs/04 §1, but a cost, not billing), `contracts`, `holidays`, `delegations`, `departments`. These stay Portal Admin only.
3. **D-4, 42501 against 0.** Both refuse the Founder, in two different ways. On leave the Founder gets 42501: the leave update USING clause (`person_id = me or HR or can_manage_person(person_id)`) still lets the Founder reach the row, and the WITH CHECK, which calls `can_decide_request_of`, refuses it. On access requests the Founder gets 0 rows, because that USING clause already calls `can_decide_request_of`. I left the leave policies as the round 2 builder wrote them. If you want 0 on leave too, add `can_decide_request_of` to the leave USING clause (it is a narrowing).
4. **D-3 and the DMH.** The DMH is a writer (S W) but has no home department in the seed, so 24 #93 shows 0 for the DMH (no row to insert), not a positive result. The R15 mutation is still caught.
5. **The 02_policy_shape guard list** gains `guard_alert_rules` (D-6), beside the approved `guard_performance_reviews`. Please confirm, as it is a P1-T03 file.
6. **'person' consequence.** Alerts and threads on a person record now reach others only through the record owner path, not through `can_see_person`.
7. **M-2 residuals.** These stay with P1-T04b, as LOG.md lines 96 and 103 say: reassign, then approve; and the column parts, which are `due_at` and the assignee's self-certified `daily_updates.submitted_at` and `is_late`.
8. **LOG.md**: I did not add the entry.

## Not done

- I did not rerun the current test 24 against round 1 code. The controls are the round 2 builder's run (62 assertions) and my snapshot control. The control for #114 is the R10 mutation, which puts back the round 1 form of HR's write rule.
- The mutated copies of test 24 are trimmed, apart from the full baseline (see "Mutation check (round 2)").
- The parity check (24 #49, #50) compares row by row only for the 14 mapped tables that hold rows here. For the other 39, only the shape checks hold the branch.
- I did not run e2e (`pnpm e2e`); this task changes no UI.
- I did not add the LOG.md entry, and I committed nothing.

## Round 3 (tests only)

QA round 2 failed on test coverage only (D-8, D-9): the code was correct, but 10 of QA's 43 mutants survived. Round 3 adds tests and changes no migration (`git diff 663f306 -- supabase/migrations` is empty). Written by a db-engineer agent; the final full-suite run and this section were finished by the coordinator after the agent ran out of room.

**D-8: new file `supabase/tests/rls/26_security_r3.test.sql`, 38 assertions** (same harness as 24; fictional fixtures, @kigantoglobal.test emails)
- N01, H-1 rule (c): tl4 (a TL reporting to HR) and tl5 (reporting to tl4). HR is refused moving the Employee under tl4 or tl5, moving Talent under tl4, or creating a person reporting to tl4. Controls: the HoS as manager is allowed; once tl4 reports to the BH, tl4 and tl5 are allowed.
- N17, M-1: the Employee delegates to the TL; the TL cannot approve or decline the Employee's leave (42501) or decide the access request (0 rows), also with a remarks-only delegation. Controls: the DMH approves; after the delegation ends the TL decides.
- N20, M-2: the assignee cannot close task 1 (in progress) or task 2 (submitted); the TL cannot close its own task 9. Controls: the TL closes task 1, the AM closes approved task 18, the Employee closes task 1 once approved.
- N22, M-2: accepting a handoff naming the Employee as accepted_by gives `0 42501 42501 42501 0 0 0 0 42501 0 0 0 0 0`; in one's own name `0 1 42501 1 0 0 0 0 42501 0 0 0 0 0`; after the OH accepts, nobody re-points accepted_by.
- N23, M-3: HR cannot make itself reviewer of a submitted review (with or without a score change) or of an acknowledged one with a strengths change, nor hand a submitted review to the DMH with a new score; after submission only the stored reviewer changes the score: `0 0 0 0 0 0 0 0 1 42501 42501 0 0 0`.
- N27, D-2: Finance cannot upload people_costs; across all 41 templates x 14 users, the Portal Admin uploads all, Finance only invoices and payments, HR only people and people_private, nobody else any.

**D-9: `24_security_r2.test.sql`, still 114 assertions**
- The setup adds one fictional row to each of the 39 empty mapped tables, each chosen to give nobody new reach (the contract on b5, whose fees the AM does not see; the invoice on b1, whose fees Sales Ops, the TL and the Employee do not see; a proposal and a creator), and a people_private row for every person.
- The parity map gains ('person', 'people'), expected from private.people_private_hidden.
- #47 now asserts the list of empty types is empty (was a hard-coded 39). Real counts: 54 types, 0 empty, 127 records.

**Mutants** (from QA's mut_sql.json, injected after `begin;` in copies of the target files; every run 0 SQL errors)

```
p1base B00_baseline__26_security_r3: ok=37 not_ok=1 errors=0 plan=1..38 rc=0 secs=3 at=23:33:01Z
p1 B00_baseline__26_security_r3: ok=38 not_ok=0 errors=0 plan=1..38 rc=0 secs=3 at=23:33:16Z
p1 N01_H1c_manager_below_caller__26_security_r3: ok=34 not_ok=4 errors=0 plan=1..38 rc=0 secs=3 at=23:33:19Z
p1 N17_M1_tl_delegate_decides__26_security_r3: ok=34 not_ok=4 errors=0 plan=1..38 rc=0 secs=3 at=23:33:22Z
p1 N20_M2_assignee_closes_unapproved__26_security_r3: ok=35 not_ok=3 errors=0 plan=1..38 rc=0 secs=3 at=23:33:25Z
p1 N22_M2_handoff_accepted_by_free__26_security_r3: ok=35 not_ok=3 errors=0 plan=1..38 rc=0 secs=2 at=23:33:27Z
p1 N23_M3_guard_new_reviewer__26_security_r3: ok=35 not_ok=3 errors=0 plan=1..38 rc=0 secs=2 at=23:33:30Z
p1 N27_D2_finance_people_costs__26_security_r3: ok=35 not_ok=3 errors=0 plan=1..38 rc=0 secs=3 at=23:33:33Z
p1 B00_baseline__24_security_r2: ok=114 not_ok=0 errors=0 plan=1..114 rc=0 secs=327 at=23:39:06Z
p2 N09_H2_proposal_exec_ops__24_security_r2: ok=111 not_ok=3 errors=0 plan=1..114 rc=0 secs=139 at=23:42:40Z
p2 N10_H2_creator_brand_readers__24_security_r2: ok=111 not_ok=3 errors=0 plan=1..114 rc=0 secs=139 at=23:45:00Z
p3 N12_H2_contract_any_am__24_security_r2: ok=112 not_ok=2 errors=0 plan=1..114 rc=0 secs=145 at=23:48:40Z
p3 N14_H2_invoice_brand_readers__24_security_r2: ok=112 not_ok=2 errors=0 plan=1..114 rc=0 secs=143 at=23:51:04Z
```

All 10 of QA's survivors now fail. The only failure on real code was a fixture slip in the first run of 26 (#3 printed `t t`); a `::text` cast fixed it.

**Gates**
- `python spec/spec.py`: `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`; no diff.
- Full suite on a clean reset from p1-t04 (lock 23:54:24Z to 00:03:29Z):

```
Files=30, Tests=3915, 505 wallclock secs ( 0.59 usr  0.14 sys +  0.58 cusr  0.65 csys =  1.96 CPU)
Result: PASS
```

Note: test 24 now takes about 330 s, most of the suite's 505 s. Splitting or speeding it up goes to P1-T04p.

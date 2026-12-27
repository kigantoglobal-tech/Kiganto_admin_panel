# P1-T01 build report, round 1

Builder: db-engineer. Date: 2026-12-22. Worktree `admin_panel-p1`, branch `p1-foundation`. Nothing committed.

## Changed files

| File | Change |
|---|---|
| `supabase/migrations/20261222125112_00_core_schema.sql` | New, from `supabase migration new 00_core_schema`, content = `spec/schema.sql` byte for byte (`cmp` identical, sha256 `979857c5…acf211` for both) |
| `supabase/config.jsonc` | One line: `db.seed.sql_paths` = `["./seed/reference.sql", "./seed.sql"]` (was `["./seed.sql"]`) |
| `supabase/seed.sql` | New. Fictional seed |
| `web/src/types/database.ts` | New, from `supabase gen types typescript --local`, then `prettier --write` (see "Outside the write paths") |

Other changes in this worktree are **not mine**: `BUILD_PLAN.md` (modified) and the untracked `web/src/lib/{deeplink,format,nav}{,.test}.ts`, written by other agents working at the same time.

## What was done (short)

- **Migration.** The core schema migration is an exact copy of the generated `spec/schema.sql`: 113 tables, 73 enums, FKs, indexes and RLS turned on. It applied with no hand edits.
- **Seed order.** `reference.sql` loads first (units, departments, services, settings, role profiles, KPIs, alert rules), then `seed.sql`.
- **`seed.sql`.** Fictional data only (G-13). Every person is "<Name> Test". Emails are `@kigantoglobal.test`, prospect emails are `@*.test` and links are `*.example`. There are no phone numbers, GSTINs or other real-looking identifiers.
  - `allowed_email_domains`: `kigantoglobal.test`.
  - **14 people, one for each `app_role`.** All are `active` and `full_time`, with `auth_user_id` null (P1-T06 links it). `daily_update_required` and `capacity_points_per_week` come from `role_profiles`. Employee codes run `KG-0001` to `KG-0014`. Reporting lines (`manager_id`):
    - The Founder reports to no one; the Business Head reports to the Founder.
    - Six people report to the Business Head: the DMH, Operations Head, Head of Sales, HR, Finance and Portal Admin.
    - DMH → Team Lead (social media) → Employee.
    - Sales executive, Sales Ops and Account Manager report to the Head of Sales.
    - Talent reports to HR.
  - **Posts.** The DMH is head of the Agency unit (`business_units.head_person_id`). Department leads (`departments.lead_person_id`) are set for management, sales, social_media, hr, talent and finance.
  - **6 brands: 5 client and 1 internal.** Client statuses: 3 `active`, 1 `onboarding`, 1 `paused`. The internal brand is `active`. Health is green, amber or red, and every amber or red brand has a `health_reason`. The Account Manager owns 4 client brands, the Head of Sales owns the paused one, and the DMH owns the internal brand. That gives the RLS tests an "own brands" difference to check.
  - **8 opportunities, one per stage:** lead (unassigned), contacted, c1, c2, growth_plan, proposal, lost (`lost_at_stage = proposal` plus `lost_reason`) and nurture (`nurture_until`). From c1 on, the Account Manager is set. Values are in paise.
  - **40 tasks** (`KG-1001`..`KG-1040`):
    - Assigned to all 14 people: Employee 8, Team Lead 5, AM 5, Sales exec 4, DMH 3, Sales Ops 3, and 1 or 2 for each of the others.
    - All 6 brands plus 19 tasks with no brand.
    - All 11 statuses appear.
    - Due dates run from 25 days ago to 10 days ahead: 16 in the past (8 still open), 6 due today, 18 in the future.
    - Status timestamps run in order (acknowledged ≤ started ≤ submitted ≤ reviewed ≤ approved ≤ closed).
    - Every `blocked` task has a reason and a person who can unblock it, and every `cancelled` task has a reason.
    - `unit_id` is the department's unit. `first_pass` is set only on approved and closed tasks.
  - **Small additions so the role reach in docs/04 is not empty:**
    - 13 `brand_members`: the AM on each brand, the Team Lead on 4 brands and the Employee on 3.
    - 2 `access_grants`: the Operations Head gets the Studio and Tech units. docs/04 §1 says that role's reach comes only from grants.
- **Determinism.** Ids are fixed UUIDs, grouped by first character: `a…` people, `b…` brands, `c…` opportunities, `d…` tasks, `e…` brand_members, `f…` access_grants. Codes and keys are fixed too. Every insert is `on conflict do nothing`, so the file can run twice (checked below).
- **Dates are offsets from "today in Asia/Kolkata" when the seed runs** (`d0 = (now() at time zone 'Asia/Kolkata')::date`). Event times are 11:00 IST and due times 18:30 IST, stored as timestamptz.
  - **Why today and not a fixed date like `2027-01-04`:** the seed is for local and staging use. Home pages ("my tasks today"), overdue work, days in stage and the date-based alerts must look the same after every reset. With a fixed date, every task would be in the future today and overdue a few weeks from now.
  - Ids, counts and relative positions never change. Any test that needs exact dates should build its own rows.
  - Past events use offsets of −1 day or earlier, so no event time is ever in the future (checked below).
- **Types.** `supabase gen types typescript --local > web/src/types/database.ts`: 113 table `Row` types. Formatted with the repo's Prettier so CI's `format:check` passes on this file.

## Commands run and real output

Waited for `admin_panel/orchestration/reports/P0-T03-qa.md` before touching Docker. It existed at the first check after the file work, ending in `PASS`. `supabase status` → exit 0.

```
$ supabase migration new 00_core_schema
{"path":"C:\\Users\\ADMIN\\Downloads\\admin_panel-p1\\supabase\\migrations\\20261222125112_00_core_schema.sql","message":"Migration created"}
$ cp spec/schema.sql supabase/migrations/20261222125112_00_core_schema.sql && cmp ... && echo IDENTICAL
IDENTICAL
979857c571e6a9633fa94406f7e45c8e0c8ab2b6d7f800b180dcc1c4e8acf211 *spec/schema.sql
979857c571e6a9633fa94406f7e45c8e0c8ab2b6d7f800b180dcc1c4e8acf211 *supabase/migrations/20261222125112_00_core_schema.sql
```

`supabase db reset` (final run; the first run printed the same):
```
Target: local stack (127.0.0.1:54322)
Resetting local database...
Recreating database...
Initialising schema...
Seeding globals from roles.sql...
Applying migration 20261222125112_00_core_schema.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Restarting containers...
Finished supabase db reset on branch p1-foundation.
{"version":"","message":"Reset local database.","target":{"kind":"local","host":"127.0.0.1","port":54322}}
reset exit: 0
```
No errors, warnings or notices.

`supabase test db`. The first run also pulled the `pg_prove:3.36` image; that run gave the same result.
```
Target: local stack (127.0.0.1:54322)
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/schema/00_spec_columns.test.sql .. ok
All tests successful.
Files=1, Tests=2460,  7 wallclock secs ( 0.47 usr  0.15 sys +  0.13 cusr  0.37 csys =  1.12 CPU)
Result: PASS
test exit: 0
```

Sanity queries (`docker exec supabase_db_kiganto-os psql -U postgres -At …`):
```
== roles in enum without a person
(no rows)
== people: auth_user_id null / active / @kigantoglobal.test
14 | 14 | 14
allowed_email_domains: kigantoglobal.test
== people, manager, unit, dept, code, daily_update_required, capacity
founder | Asha Test | (none) | management | management | KG-0001 | f | 10
business_head | Bharat Test | Asha Test | management | management | KG-0002 | f | 10
digital_marketing_head | Chitra Test | Bharat Test | agency | - | KG-0003 | t | 10
operations_head | Dev Test | Bharat Test | management | management | KG-0004 | t | 10
sales_head | Esha Test | Bharat Test | shared | sales | KG-0005 | t | 10
sales_exec | Farhan Test | Esha Test | shared | sales | KG-0006 | t | 20
sales_ops | Gauri Test | Esha Test | shared | sales_ops | KG-0007 | t | 20
account_manager | Harish Test | Esha Test | shared | account_management | KG-0008 | t | 20
team_lead | Isha Test | Chitra Test | agency | social_media | KG-0009 | t | 20
employee | Jai Test | Isha Test | agency | social_media | KG-0010 | t | 20
hr | Kavya Test | Bharat Test | shared | hr | KG-0011 | t | 20
talent | Lokesh Test | Kavya Test | shared | talent | KG-0012 | t | 20
finance | Meera Test | Bharat Test | shared | finance | KG-0013 | t | 20
portal_admin | Nikhil Test | Bharat Test | shared | - | KG-0014 | t | 20
== brands by kind/status/health
client | onboarding | green | 1 | Sample Skincare
client | active | green | 1 | Demo Foods
client | active | amber | 1 | Test Threads
client | active | red | 1 | Mock Motors
client | paused | amber | 1 | Placeholder Fitness
internal | active | green | 1 | Demo Internal Lab
total 6 | internal 1
== opportunities per stage
lead | 1 | OPP-0001 | Trial Tea Company | (unassigned)
contacted | 1 | OPP-0002 | Example Electronics | Farhan Test
c1 | 1 | OPP-0003 | Fixture Furniture | Farhan Test
c2 | 1 | OPP-0004 | Stub Apparel | Farhan Test
growth_plan | 1 | OPP-0005 | Mockup Jewels | Esha Test
proposal | 1 | OPP-0006 | Sandbox Organics | Farhan Test
lost | 1 | OPP-0007 | Dummy Dental Care | Farhan Test
nurture | 1 | OPP-0008 | Pretend Pets | Farhan Test
== tasks total / per status
40
draft 2 | assigned 6 | acknowledged 4 | in_progress 8 | blocked 3 | submitted 3 | under_review 3 | changes_requested 2 | approved 2 | closed 6 | cancelled 1
== tasks per assignee role
employee 8 | account_manager 5 | team_lead 5 | sales_exec 4 | digital_marketing_head 3 | sales_ops 3 | sales_head 2 | hr 2 | talent 2 | finance 2 | founder 1 | business_head 1 | operations_head 1 | portal_admin 1
== tasks per brand
(no brand) 19 | Demo Foods 7 | Demo Internal Lab 2 | Mock Motors 3 | Placeholder Fitness 1 | Sample Skincare 2 | Test Threads 6
== tasks by due bucket (Asia/Kolkata today): bucket | total | still open
future | 18 | 17
past | 16 | 8
today | 6 | 6
== brand_members 13 | access_grants 2
unit head: agency | Chitra Test
dept leads: finance Meera Test | hr Kavya Test | management Asha Test | sales Esha Test | social_media Isha Test | talent Lokesh Test
== reference counts (from reference.sql)
business_units 6 | departments 14 | services 23 | settings 22 | role_profiles 14 | kpi_definitions 117 | alert_rules 45
== consistency checks (all must be 0)
future events | 0
out of order | 0
blocked w/o reason | 0
cancelled w/o reason | 0
amber/red w/o reason | 0
opp future events | 0
task unit<>dept unit | 0
```
(Some multi-row outputs above are joined onto one line with `|` to save space. The values are as printed.)

Re-running the seed on top of the seeded database (idempotency check):
```
$ docker exec -i supabase_db_kiganto-os psql -U postgres -v ON_ERROR_STOP=1 -q < supabase/seed.sql
rerun exit: 0
people | brands | opps | tasks | brand_members | access_grants | domains
14 | 6 | 8 | 40 | 13 | 2 | 1
```
The final `db reset` above ran after this check, so the local database is back to a clean reset.

Types:
```
$ supabase gen types typescript --local > web/src/types/database.ts
exit: 0
stderr: Warning: --local isn't needed (local is the default) and will be removed in v4
        Target: local stack (127.0.0.1:54322)
        Connecting to 127.0.0.1 54322
        Generated TypeScript is unformatted. Format it with:
          npx oxfmt <generated-file.ts>
113 "Row: {" blocks
$ pnpm -C web exec prettier --check src/types/database.ts   (before formatting)
[warn] src/types/database.ts ... exit 1
$ pnpm -C web exec prettier --write src/types/database.ts
$ pnpm -C web exec prettier --check src/types/database.ts
All matched files use Prettier code style!  exit 0
```

Web checks (only `database.ts` changed on the web side):
```
$ pnpm -C web lint        -> exit 0
$ pnpm -C web typecheck   -> ✓ Types generated successfully, exit 0
$ pnpm -C web test        -> Tests 82 passed (82), exit 0
$ pnpm -C web format:check -> exit 1: warns on src/lib/{deeplink,format,nav}{,.test}.ts only
```
Those six files are untracked work in progress by another agent in this worktree, not part of this task. `database.ts` passes.

Spec check:
```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
$ git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
git diff exit: 0
```

e2e: not run (no UI change).

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| Core schema migration from `spec/schema.sql` | `supabase/migrations/20261222125112_00_core_schema.sql`, `cmp` identical, same sha256 |
| `reference.sql` wired, loads before `seed.sql` | `config.jsonc` `sql_paths`; reset log shows `reference.sql` then `seed.sql`; reference counts present |
| 14 people, one per role | 14 rows; "roles in enum without a person" returns no rows; reporting lines listed above |
| 6 brands incl. 1 internal | total 6, internal 1 |
| 8 opportunities across stages | 8 rows in 8 different stages |
| 40 tasks | 40 rows, all 11 statuses, all 14 assignees, 6 brands plus no-brand, past, today and future due dates |
| Fictional data only (G-13) | Names "<Name> Test"; `@kigantoglobal.test` and `.test` / `.example` domains; no phones, GSTINs or real brands |
| `supabase db reset` clean | exit 0, no errors, warnings or notices |
| `00_spec_columns` passes (2460) | `Files=1, Tests=2460 … Result: PASS` |
| Types regenerated | `web/src/types/database.ts`, 113 tables; lint and typecheck pass |
| Spec regeneration leaves no diff | `git diff exit: 0` |

## TODO(Q-xx) defaults used

- `TODO(Q-41)`: employee codes use the default `KG-####` format. The marker is in `seed.sql`.
- Q-01 (sign-in domain): not decided here. Seeded people use the reserved `kigantoglobal.test`, added to `allowed_email_domains` in `seed.sql` only. `reference.sql` seeds no allowed domain, so the real default `kigantoglobal.com` still needs adding by whichever task owns that (P1-T06 / Admin).
- Q-14 (internal brands): the default list names real internal brands, so the seed uses a fictional internal brand, "Demo Internal Lab" (G-13).

## Anything outside the write paths that is needed

1. **Formatting of `web/src/types/database.ts` (architect decision).** CI runs `pnpm format:check`. Raw `supabase gen types` output fails it, so I formatted the file with the repo's Prettier; that stays inside my write path. Without a fix, every later task that regenerates types will hit the same failure. Options:
   - (a) add `src/types/database.ts` to `web/.prettierignore`;
   - (b) document the command as `supabase gen types typescript > web/src/types/database.ts && pnpm -C web exec prettier --write src/types/database.ts` in CLAUDE.md and `db-engineer.md`.
   Also, CLI 3.7 warns that `--local` is the default and will be removed in v4. The documented command should drop it at some point.
2. **Seed coverage for later RLS work (P1-T03, P1-T07).** `can_see_brand` (docs/04 §4) also grants reach through "a contract service whose department is mine" and "DMH and the brand has an Agency service". This seed has no `contracts`, `contract_services` or `sows`. The task row did not ask for them, and they would pull in billing rules (F4) before those triggers exist. So Team Lead and DMH reach currently comes only from `brand_members`, department leads and home department. If P1-T07 wants those paths tested from the seed, a later task should add contracts to `seed.sql`. Also not seeded: `opportunity_stage_history`, `reviews`, `task_events`, `people_private` and `sectors`. `brands.sector_id` and `opportunities.sector_id` are null because no sector list exists yet.
3. **Shared local stack.** Both worktrees use `project_id = kiganto-os`, so they share one local database. My `db reset` loaded the P1 schema and seed into it. A `supabase db reset` run from the `admin_panel` worktree, which has no migrations, would replace it with an empty schema. Only one worktree should reset at a time.
4. **Future triggers.** The seed is written to satisfy the docs/02 rules that later triggers will enforce:
   - amber and red health carry a reason;
   - blocked and cancelled tasks carry reasons;
   - lost and nurture opportunities carry their fields;
   - the AM is set from c1;
   - no opportunity is at sow or onboarding, so the "SOW signed" gate cannot be hit.

   If a later trigger adds a rule on insert, that task must keep `supabase db reset` clean by adjusting `seed.sql`.

---

## Architect note (after QA)

- `web/src/types/database.ts` is committed as the raw `supabase gen types` output, not Prettier-formatted as written above: the architect added it to `web/.prettierignore` so regenerations never leave a diff (commit b43dfba).
- The task was committed by the architect in b43dfba; "nothing committed" above describes the state when the builder finished.
- The web test counts quoted above include another builder's files; QA measured this task alone (see P1-T01-qa.md).

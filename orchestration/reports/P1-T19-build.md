# P1-T19 build: role home pages v1 (work data only), Founder and Business Head four-unit grid skeleton

Branch `p1-t19` (worktree `admin_panel-p1-t19`), built on p1-t15 with p1-t16 and p1-t13 merged in. Not committed.

## Changed files

```
 M supabase/tests/rls/29_column_guards.test.sql
 M web/src/app/(app)/page.test.tsx
 M web/src/app/(app)/page.tsx
 M web/src/components/layout/Sidebar.tsx
?? orchestration/reports/P1-T19-build.md
?? supabase/migrations/20261224100000_19_home_page_check.sql
?? supabase/tests/schema/19_home_page_check.test.sql
?? web/e2e/f19-homes.spec.ts
?? web/src/components/home/
```

New:
- `supabase/migrations/20261224100000_19_home_page_check.sql`: the two role_profiles checks (P1-T04b security R2-L3).
- `supabase/tests/schema/19_home_page_check.test.sql`: 31 assertions on those checks.
- `web/src/components/home/` (one component per role group):
  - `LeadershipHome.tsx` (Founder, Business Head)
  - `ManagerHome.tsx` (Team Lead, Operations Head, Digital Marketing Head, Head of Sales)
  - `PersonalHome.tsx` (Employee, Sales executive, Sales Ops, Account Manager, HR, Talent, Finance)
  - `AdminHome.tsx` (Portal Admin)
  - `UnitGrid.tsx`: the four-unit grid, and the placeholder for the unit KPI scorecards.
  - `sections.tsx`: the home sections, each a Server Component that reads its own data.
  - `parts.tsx`: the section frame, count tiles, placeholders, and task and alert rows.
  - `data.ts`: the loaders.
  - `model.ts`: the pure rules (home_page to layout, counting, alert links).
  - Tests: `model.test.ts` and `home.test.tsx`.
- `web/e2e/f19-homes.spec.ts`: written, lint-checked and type-checked. Not run locally (speed rule 1).

Changed:
- `web/src/app/(app)/page.tsx`: the role home router.
- `web/src/app/(app)/page.test.tsx`: rewritten for the router.
- Outside my write paths: `supabase/tests/rls/29_column_guards.test.sql` and `web/src/components/layout/Sidebar.tsx`. Both are covered in the last section.

## What was done (short)

### The home router

`/` reads `role_profiles.home_page` for the person's role. `homeLayoutFor` in `model.ts` maps `home/<role>`, or a layout name, to one of four layouts:

| Layout | Roles |
|---|---|
| leadership | founder, business_head |
| manager | team_lead, operations_head, digital_marketing_head, sales_head |
| personal | employee, sales_exec, sales_ops, account_manager, hr, talent, finance |
| admin | portal_admin |

The value is never used as a URL. If it is missing, malformed or unknown, the person gets the personal home with a note. The personal home shows only their own work, so it widens nothing. If the database read fails, the page shows the error state and no numbers. The h1 stays "Home", so `shell.spec.ts` still passes.

### The home sections (`sections.tsx`)

Each section is a Server Component. It calls `requireMe()` first and reads as the person, so RLS decides.

- **My tasks**: overdue, due later today, waiting for approval and open. Overdue and open follow the alert engine's `task_overdue` rule: "open" means not approved, closed or cancelled. "Due later today" runs from now to the next IST midnight. Below the counts, the five nearest-due tasks, each with its ThreadBadge (task) and AlertBadge.
- **Today's update**: the person's cell of `daily_update_board(today, today)`, with `people.daily_update_required` for the exemptions. The words come from P1-T15's `STATUS_WORDS`, so "Update not submitted" reads the same everywhere. Today's update, if there is one, shows its ThreadBadge (daily_update).
- **My open alerts**: alerts with `owner_id = me` in state open, acknowledged or snoozed, counted by severity. Plain tiles, because alerts have no page yet. Up to five rows, highest severity first, each with a ThreadBadge (`alert`). `link_path` is followed only if it is an app path.
- **Blockers, handoffs and decisions**: read through P1-T16's own loaders, so the numbers equal its pages:
  - `loadBlockers` with mine (as `/blockers?mine=1`) or all;
  - `loadHandoffs` with waiting and all;
  - `loadDecisions` with open and decider, or open and owner.
  Their badges are P1-T16's `BlockerBadges`, `HandoffBadges` and `DecisionBadges` (`remarkKey` and `loadDecisionRemarkKeys`).
- **Team updates**: `daily_update_board(today-6, today)` without the person: submitted, late, due, "Update not submitted" today, and "Update not submitted" over the last 7 days. HR gets the same counts as "Updates today, everyone" (status only).
- **Team work** (managers and leadership): exact counts and the first five rows of two lists, both as `/tasks` shows them:
  - other people's overdue tasks (team view);
  - other people's tasks that are submitted or under review (review queue).
- **Your KPIs**: P1-T10's Overview, unchanged. `data-kpi-tile` is kept, so N19 in `n-threads.spec.ts` still works.

### The Founder and Business Head grid (`UnitGrid.tsx`)

Four unit cards (Agency, Studio, AI Studio, Tech), in `business_units.sort` order. Each card has:

- real work counts: overdue tasks (`tasks.unit_id`) and open alerts by severity (`alerts.department_id`, then `departments.unit_id`);
- placeholders for Health, Pipeline and Revenue booked, which say "Not available yet" and never show a number;
- a ThreadBadge on page `reviews`, anchored `unit:<code>`. A unit is not a remark record type; `reviews` is the Founder and Business Head's own page, with link "/".

Alerts outside the four units are counted in one line under the grid. Below the grid is a placeholder for "KPI scorecards by unit" (P4).

### States, keyboard and names

- **Error**: a section that cannot read its data says "<X> could not be loaded", never 0 (G-10). A count that could not be read shows "Not loaded".
- **Empty**: every list has an empty sentence that says what will appear.
- **No access**: the Portal Admin home has no tasks or updates (docs/04 §1, the same as `tasksAccess`), only their alerts and the imports link.
- **Names and keyboard**: every count tile is a link named by its visible text, for example "3 Overdue". Lists carry `aria-label`s, and the sections are labelled by their h2. Everything is reachable with Tab.

### Database: `20261224100000_19_home_page_check.sql`

Two checks, both added not valid and then validated. Both use inline `jsonb_path_exists` and regex, with no helper function, so they need no grants.

- **`role_profiles_home_page_check`**: `home_page ~ '^home/[a-z_]+$'`. All 14 seeded `home/<role>` values pass.
- **`role_profiles_get_started_steps_check`**:
  - `get_started_steps` is an array;
  - every step is an object with a string `link_path`;
  - `link_path` matches `^/[A-Za-z0-9._~&+,;=:@%?#/-]*$`. That allows one leading "/" and no scheme, backslash, space or control character. Browsers read "/\\x" and "/<tab>/x" as "//x", which is why those are refused;
  - `link_path` never contains "//" or "javascript:" (any case).

spec.py is unchanged. No column type, default or nullability changes: these are checks on values the spec already describes (G-03). Types were not regenerated, because check constraints do not change `supabase gen types` output, so the shared lock was not needed.

### Sidebar Inbox unread dot

No RPC or view on this branch gives the person's unread notification count. P1-T11's NotificationsProvider is not merged, and `thread_badges_for` counts per record, not per person. As instructed, the dot is left out, with a `TODO(P1-T11)` in `Sidebar.tsx`.

## Decisions

1. **Reuse of P1-T13/14/15/16 code.** I only import from it and change none of it:
   - P1-T16's register loaders and badge parts (`BlockerData`, `HandoffData`, `decisions/_lib/data`, `BlockerList`, `HandoffList`, `DecisionTable`, `registers.loadRecordAlerts`);
   - the task `AlertBadge` and `loadAlertBadges`;
   - P1-T15's `STATUS_WORDS`, `isDayStatus`, `addDays` and `istToday`.
   This keeps the home numbers and words equal to those pages. If their fix rounds rename any of these, the merge shows it as a typecheck error.
2. **"My open alerts" means alerts I own** (`owner_id = me`). Alerts that reached me through escalation are not counted there. Leadership sees them in the unit grid, because the grid counts every open alert RLS returns.
3. **Due later today and overdue do not overlap.** A task due at 10:00 today, seen at 15:00, counts as overdue only. "Waiting for approval" is a separate dimension, so an overdue submitted task counts in both.
4. **The unit grid reads up to 5000 rows** (overdue tasks and open alerts) and groups them in JS. If it hits the limit, the numbers show "+".
5. **Alert remarks started on the home use page key "home".** `threads.page_key` is free text for record threads.

## Commands run and real output

All run in `C:\Users\ADMIN\Downloads\admin_panel-p1-t19`. `pnpm install` was needed first, because the worktree had no `node_modules`. It ran from the lockfile ("Lockfile is up to date") and changed no files.

**`python spec/spec.py`**: no diff afterwards. `git status` shows no generated file.
```
ok: 113 tables, 1563 columns, 73 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2480 schema tests
```

**`pnpm typecheck`**:
```
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
```

**`pnpm lint`**: clean, no output.
```
$ eslint
```

**`pnpm format:check`**:
```
$ prettier --check .
Checking formatting...
All matched files use Prettier code style!
```

**`pnpm test`**:
```
      Tests  867 passed (867)
   Duration  366.19s
```
The new tests: `model.test.ts`, `home.test.tsx` and `page.test.tsx`, 58 tests. `home.test.tsx` includes a source scan: every exported async function in `components/home` starts with `await requireMe()`.

**`pnpm build`**: exit 0. Excerpt:
```
✓ Generating static pages using 3 workers (32/32) in 3.7s
Route (app)
┌ ◐ /
...
└ ◐ /updates/weekly
exit 0
```

**`kdb.sh all t19`**, on a fresh `kdb.sh up t19` of the final tree (40 migrations, timeout 2700 s). All results below come from kdb.
```
kdb kdb-t19 ready: 40 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t19
...
ok rls/21_people.test.sql plan=83 ok=83 not_ok=0 errors=0
ok schema/19_home_page_check.test.sql plan=31 ok=31 not_ok=0 errors=0
...
kdb summary: files=68 tests=5642 failed_files=5
```

The five failing files:
- `auth/session_check.test.sql` #10: the known stand-in gap.
- `rls/28_column_guards.test.sql` #5 and #6.
- `rls/29_column_guards.test.sql` #33.
- `triggers/work_tasks.test.sql` #25, #26, #30 and #40.

The last three files fail the same way without P1-T19. The suite ran at 19:00-19:30 UTC, which is 00:30-01:00 IST: the IST day had already moved on while UTC `current_date` had not. These tests mix `current_date` and `now()` with IST dates, so they fail in that window.

To show it, I rebuilt kdb from `git archive HEAD` (the base commit, 39 migrations, without my migration or test edits) and ran the three files:
```
kdb kdb-t19 ready: 39 migrations from .../scratchpad/t19base
FAIL rls/28_column_guards.test.sql plan=31 ok=29 not_ok=2   (#5, #6)
FAIL rls/29_column_guards.test.sql plan=59 ok=58 not_ok=1   (#33)
FAIL triggers/work_tasks.test.sql plan=77 ok=73 not_ok=4    (#25, #26, #30, #40)
kdb summary: files=3 tests=167 failed_files=3
```

These are the same failures, so they are not from P1-T19. They should pass in CI during IST daytime. P1-T04b and P1-T14 own them: those tests need IST dates in that window.

**The final `19_home_page_check.test.sql`**: one assertion was tightened after the `all` run started, so I ran it again against the final migration: 31 of 31 ok.

**Mutants** (4):

| # | Mutant | Result |
|---|---|---|
| 1 | `loadMyUpdateToday` without `requireMe()` | killed by the `home.test.tsx` scan |
| 2 | the get_started_steps check without its "//" and javascript: clause | killed: 19_home_page_check #12, #13, #19 and #27 fail |
| 3 | the home_page check loosened to `^home/` | killed: #29 fails |
| 4 | `alertHref` without its "//" check | killed by `model.test.ts` "/a//b" |

All four mutants were restored. `kdb.sh down t19` was run, and no container is left.

**e2e** (`web/e2e/f19-homes.spec.ts`): written, typecheck and lint clean. Not run (speed rule 1).
- Every role lands on its home and layout: 14 tests, plus three number tests (Founder, Operations Head, HR).
- Each of those compares page counts (`data-count` / `data-value`) with the same SQL run as that person.
- Seeded people are used for founder, business_head, operations_head, sales_head, hr and talent. `threads.page_owner` wants exactly one person with those roles, so a fixture there would break other specs running in parallel.
- Fixtures (ids `e2e19000-...`) cover the other eight roles. Identities start with "e2e19-".
- The describe block runs in serial mode.
- axe runs on the Founder, Operations Head and HR homes.

## SQL check per role (for QA)

This is one query per person, run as that person (role authenticated, their JWT subject), so RLS applies as on the page. The same script works for every role: it calls `pg_temp.check_as(<person id>)`. Run it on kdb with `kdb.sh psql <name> < t19_sqlcheck.sql`. Everything is rolled back. Setup inside the transaction: the seeded people are linked (`auth_user_id = id`) and `alerts.run()` runs once.

```sql
-- P1-T19 SQL check: one row of home numbers per seeded person, computed AS that person (role
-- authenticated, their JWT subject), so RLS applies exactly as on the page. Rolled back.
-- Setup (inside the transaction): link every seeded person (auth_user_id = id, as the pgTAP tests do)
-- and run the alert engine once so alerts exist.
begin;
update public.people set auth_user_id = id where id::text like 'a0000000-%';
select alerts.run() is not null as alerts_ran \gset

create temp table home_check (person text, role text, layout text,
  my_open int, my_overdue int, my_due_today int, my_waiting int,
  my_alerts_crit int, my_alerts_high int, my_alerts_med int, my_alerts_low int,
  my_blockers int, handoffs_req int, decisions_decider int, decisions_owner int,
  team_overdue int, team_review int, blockers_all int,
  board_submitted int, board_late int, board_due int, board_missing int, board_missing_7d int,
  my_update text,
  units text);
grant all on home_check to authenticated;

create function pg_temp.check_as(p uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into home_check
  with me as (select p as id, (select role::text from public.people where id = p) as role),
  today as (select work.local_date(now()) as d),
  -- the home's IST "end of today": the next IST midnight
  day_end as (select ((select d from today) + 1)::timestamp at time zone 'Asia/Kolkata' as t),
  mine as (select * from public.tasks where assignee_id = p and status not in ('approved','closed','cancelled')),
  board as (select * from public.daily_update_board((select d from today) - 6, (select d from today)) where person_id <> p),
  my_alerts as (select * from public.alerts where owner_id = p and state in ('open','acknowledged','snoozed'))
  select (select full_name from public.people where id = p), (select role from me),
    (select home_page from public.role_profiles where role::text = (select role from me)),
    (select count(*) from mine),
    (select count(*) from mine where due_at < now()),
    (select count(*) from mine where due_at >= now() and due_at < (select t from day_end)),
    (select count(*) from mine where status in ('submitted','under_review')),
    (select count(*) from my_alerts where severity = 'critical'),
    (select count(*) from my_alerts where severity = 'high'),
    (select count(*) from my_alerts where severity = 'medium'),
    (select count(*) from my_alerts where severity = 'low'),
    (select count(*) from public.blockers where status = 'open' and (raised_by = p or owner_id = p or needed_from_id = p)),
    (select count(*) from public.handoffs where status = 'requested'),
    (select count(*) from public.decisions where decider_id = p and status = 'open'),
    (select count(*) from public.decisions where owner_id = p and status = 'open'),
    (select count(*) from public.tasks where assignee_id <> p and status not in ('approved','closed','cancelled') and due_at < now()),
    (select count(*) from public.tasks where assignee_id <> p and status in ('submitted','under_review')),
    (select count(*) from public.blockers where status = 'open'),
    (select count(*) from board where day = (select d from today) and status = 'submitted'),
    (select count(*) from board where day = (select d from today) and status = 'late'),
    (select count(*) from board where day = (select d from today) and status = 'due'),
    (select count(*) from board where day = (select d from today) and status = 'missing'),
    (select count(*) from board where status = 'missing'),
    coalesce((select b.status from public.daily_update_board((select d from today), (select d from today)) b where b.person_id = p), 'no cell'),
    (select string_agg(u.code || ' overdue ' ||
        (select count(*) from public.tasks t where t.unit_id = u.id and t.status not in ('approved','closed','cancelled') and t.due_at < now())
        || ' alerts ' ||
        (select count(*) from public.alerts a join public.departments d on d.id = a.department_id
          where d.unit_id = u.id and a.state in ('open','acknowledged','snoozed')), '; ' order by u.sort)
     from public.business_units u where u.code in ('agency','studio','ai_studio','tech'));
  reset role;
end $f$;

select pg_temp.check_as(id) from public.people where id::text like 'a0000000-%' order by id;
\x on
select * from home_check order by role;
rollback;
```

**Column to home tile**

| Column | Tile (`data-count`) |
|---|---|
| my_open | my-open |
| my_overdue | my-overdue |
| my_due_today | my-due-today |
| my_waiting | my-waiting-approval |
| my_alerts_* | my-alerts-critical / -high / -medium / -low |
| my_blockers | blockers-mine-open |
| decisions_decider | decisions-decider-open |
| decisions_owner | decisions-owner-open |
| team_overdue | team-overdue |
| team_review | team-review |
| blockers_all | blockers-all-open |
| board_* (today) | board-submitted / -late / -due / -missing |
| board_missing_7d | board-missing-7d |
| units | unit-<code>-overdue and unit-<code>-alerts |
| my_update | the today's-update sentence (`data-my-update`) |

`handoffs_req` is the count of requested handoffs as RLS shows them, which is the "Waiting for acceptance" tile (`handoffs-requested`). "Past the agreed date" (`handoffs-overdue`) is requested or accepted with `due_on` before today (IST).

**Results on kdb**: run 2026-12-24 at 00:30 IST, on the final tree before the last fresh up, with seed data and `alerts.run()`.

| Role | open | overdue | due later today | waiting | alerts c/h/m/l | team overdue | team review | board today s/l/due/missing, missing 7d | my update |
|---|---|---|---|---|---|---|---|---|---|
| founder | 1 | 0 | 0 | 0 | 0/0/0/0 | 8 | 6 | 0/0/12/0, 0 | no cell (exempt) |
| business_head | 1 | 0 | 0 | 0 | 0/0/3/0 | 8 | 6 | 0/0/12/0, 0 | no cell (exempt) |
| digital_marketing_head | 3 | 1 | 1 | 1 | 0/0/1/0 | 3 | 2 | 0/0/2/0, 0 | due |
| operations_head | 1 | 0 | 0 | 0 | 0/0/0/0 | 0 | 0 | 0/0/0/0, 0 | due |
| sales_head | 0 | 0 | 0 | 0 | 0/0/0/0 | 2 | 2 | 0/0/3/0, 0 | due |
| sales_exec | 3 | 1 | 1 | 1 | 0/0/1/0 | - | - | - | due |
| sales_ops | 2 | 0 | 1 | 1 | 0/0/0/0 | - | - | - | due |
| account_manager | 4 | 1 | 1 | 0 | 0/0/1/0 | - | - | - | due |
| team_lead | 4 | 1 | 1 | 0 | 0/0/2/0 | 4 | 3 | 0/0/1/0, 0 | due |
| employee | 7 | 2 | 1 | 2 | 0/0/2/0 | - | - | - | due |
| hr | 1 | 1 | 0 | 0 | 0/0/1/0 | - | - | 0/0/11/0, 0 (status board) | due |
| talent | 1 | 0 | 0 | 0 | 0/0/0/0 | - | - | - | due |
| finance | 2 | 1 | 0 | 1 | 0/0/1/0 | - | - | - | due |
| portal_admin | (no tasks shown, docs/04 §1) | | | | 0/0/0/0 | - | - | - | - |

"-" means the tile is not on that role's home.

- **Founder and Business Head units**: agency overdue 4 and alerts 6; studio, ai_studio and tech 0 and 0.
- **The seed has no blockers, handoffs or decisions**, so those counts are 0 for everyone.
- **The board's 7-day missing count is 0** because the seeded people were created today, so earlier days are not due.

The page itself was not rendered against this database: no local stack, per the speed rules. The numbers on the page are checked against the same SQL by `f19-homes.spec.ts` in CI.

## Acceptance criteria

- [x] **Each seeded role lands on its home.**
  - The router follows `role_profiles.home_page`: `page.test.tsx` covers 7 roles, the fallback and the error state.
  - All 14 seeded `home/<role>` values map to a layout without the fallback (`model.test.ts`).
  - The e2e covers all 14 roles (CI).
- [x] **Numbers match a SQL check.** See the per-role script and results above. The e2e compares page and SQL for the Founder, Operations Head, HR and every role's open-task count.
- [x] **R2-L3, home_page check constraint before any page reads it.** The migration and 19_home_page_check, 31/31.
- [x] **get_started_steps link_path refuses `javascript:` and every non-app path.** The same migration and test, killed by mutant 2.
- [x] **Every record shows its ThreadBadge (G-15).** Tasks, alerts, blockers, handoffs, decisions, today's update and the unit cards. KPI tiles keep their KpiRemarkButton.
- [x] **Missing shown as missing (G-10).** "Could not be loaded", "Not loaded", "Not available yet" and "Update not submitted", never 0.
- [x] **Empty, error and no-access states; keyboard; accessible names.** Unit tests cover them. axe runs in the e2e (CI).
- [x] **Founder and Business Head four-unit grid skeleton.** Units as cards, P4 placeholders, no invented numbers.
- [x] **Sidebar Inbox dot.** There is no RPC or view for it, so it has a TODO(P1-T11) and is left out.

## TODO(Q-xx) defaults used

None new. `TODO(P1-T11)` in `Sidebar.tsx` is a task dependency, not a question.

## Anything outside the write paths

- **`supabase/tests/rls/29_column_guards.test.sql`** (P1-T04b, merged): one line. Its home_page guard test wrote `home_page || '?v=2'`, which the new check now refuses with 23514. It now writes `'home/employee_alt'`. The assertion and the expected matrix are unchanged. Kept per AGENT_RULES ("update the file that pins a behaviour you change").
- **`web/src/components/layout/Sidebar.tsx`**: comment only, the `TODO(P1-T11)` for the Inbox unread dot that P1-T19 picked up.
- **Requests for later tasks:**
  - P1-T11: expose the person's unread count (RPC or provider) so the sidebar dot can be added.
  - P1-T20: `person_setup_steps.link_path` (copied from `get_started_steps`) could carry the same app-path check.
  - P1-T04b/P1-T14 owners: the IST-midnight failures above.


## Round 2

Review: `orchestration/reports/P1-T19-review.md` (QA FAIL with M-1 and M-2; security PASS). Base: 4589758 (P1-T14 round 2b D9, P1-T16 e11f8a3 `handoffsAccess`). During the round the coordinator asked for `git merge p1-foundation` (P1-T11 at 55b82c7) and the sidebar unread dot. The merge commit is 6d3efe5: no conflicts, `python spec/spec.py` leaves no diff. Nothing else was committed.

### Fixes

| Item | Fix | Pinned by |
|---|---|---|
| **M-1** | `ManagerHome` renders `TeamWorkSection` only when `tasksAccess(role) !== "own"`, so the Head of Sales no longer gets it. `LeadershipHome` has the same check: the Founder ("read") and the BH ("work") keep it. | `homes.test.tsx`: Head of Sales without team work; TL, OH and DMH with it; Founder and BH with it; HR on the manager layout without it |
| **M-2** | `PersonalHome` renders `BlockersSection` and `HandoffsSection` only when `handoffsAccess(role)`, so HR, Talent and Finance no longer get them. Manager and Leadership have the same check, in case a Portal Admin points a role at another layout (I-4). | `homes.test.tsx`: HR, Talent and Finance without them; employee, Sales executive, Sales Ops and AM with them |
| **I-2** | `lib/nav.ts`: Tasks goes to every role (`roles: ALL`). Under D9, `tasksAccess()` gives every role "work", "own" or "read". For an "own" role, `/tasks` opens My tasks, its only view and the page default. Projects stays on `WORK_ROLES`, which equals `projectsAccess`. | `nav.test.ts` checks that every role sees `/tasks` and that `tasksAccess` is defined for each; Projects is unchanged |
| **I-3** | `AdminHome` shows `MyTasksSection` next to `MyAlertsSection`; on the seed that is 1 open task. The unit card's "Overdue tasks" tile is no longer a link: `/tasks` has no unit filter, so the team view showed every unit's tasks under one unit's number. It is marked `TODO(P1-T14)` to link `/tasks?view=team&unit=<code>` once the list filters by unit. The `data.ts` header now names `home.test.tsx`. | `homes.test.tsx` (admin home = my tasks plus my alerts); `home.test.tsx` (unit overdue tile is a DIV) |
| **L-1** | New `data.test.ts`, with a recording query builder: `loadMyAlerts` reads `alerts`, has `.eq("owner_id", me.person.id)` and `.in("state", [open, acknowledged, snoozed])`, no other `eq`, and returns null on error. `loadMyTasks` filters `assignee_id = me`. | mutant 2 below |
| **L-2** | New `sections.test.tsx` covers the "could not be loaded" state (no count tiles) and the empty state of Blockers (mine, all), Handoffs, Decisions (decider, owner), Team updates (team, status only) and Team work. P1-T16's loaders, `loadBoardRows` and `loadTeamTasks` are mocked. | 16 tests |
| **I-1** | `HomeKpis` always renders its "Your KPIs" section. A null scorecard shows "Your KPIs could not be loaded. Try again in a moment."; a role with no KPI definitions gets "No KPIs are defined for your role yet. ..." `loadScorecard` returns null for both an error and "not allowed", but for one's own scorecard "not allowed" does not happen. | `sections.test.tsx`, mutant 4 |
| **Sidebar unread dot** (after the merge) | `Sidebar.tsx` reads `useUnreadCount()` from `@/components/notifications` and shows a count pill on the Inbox link only when it is above 0. It shows nothing when the count is null or 0 (G-10). The hook caps at 100, so 100 shows as "100+". The accessible name is "Inbox 3 unread": the visible number is aria-hidden and an sr-only "3 unread" follows it. When the sidebar is folded, it is a dot on the icon and the title reads "Inbox, 3 unread". This replaces the TODO(P1-T11). | `Sidebar.test.tsx`: null, 0, 3, 100 and folded |

The e2e `web/e2e/f19-homes.spec.ts` was updated but not run (speed rule 1). For every role it now checks:
- `my-open` equals the SQL count, including the Portal Admin;
- `team-work` is present only for "work"/"read" roles on the manager or leadership layout;
- `handoffs` and one `blockers-*` section are present only when `handoffsAccess`, and never on the admin home;
- the admin home has no `team-updates`.

The spec imports `tasksAccess`/`handoffsAccess` and types `Person.role` as `AppRole`.

### SQL check, round 2 changes

The SQL behind every tile is unchanged; only which sections show changed. On the seed (round 1 script):
- the Portal Admin's home now shows `my-open` = 1;
- the Head of Sales loses the team tiles (2/2);
- HR, Talent and Finance lose the blocker and handoff tiles.

### Commands and output

All were run on the final tree (after the merge, 6d3efe5 plus the working-tree changes):

| Check | Result |
|---|---|
| `python spec/spec.py` | `ok: 113 tables, 1578 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2498 schema tests`; `git status` shows no change under spec, supabase, docs or types |
| `pnpm typecheck` | clean ("Types generated successfully", exit 0) |
| `pnpm lint` | clean (exit 0) |
| `pnpm format:check` | "All matched files use Prettier code style!" |
| `pnpm test` | "Test Files 69 passed (69)", "Tests 1027 passed (1027)" |
| `pnpm build` | exit 0, "Compiled successfully in 18.6s", route `/` is ◐ |
| `kdb.sh up t19` (fresh) + `kdb.sh all t19` | "kdb kdb-t19 ready: 48 migrations"; **"kdb summary: files=82 tests=6355 failed_files=1"**. The one failure is `auth/session_check.test.sql` #10 (40 of 41), the known stand-in gap. `schema/19_home_page_check` 31/31, `rls/28_column_guards` 31/31, `rls/29_column_guards` 59/59, `triggers/work_tasks` 134/134. The round 1 IST-midnight failures do not show here. |

`kdb.sh down t19` was run afterwards, and no t19 container is left. An earlier `kdb all` run on the pre-merge tree was stopped when the merge was asked for, and it is not counted. No e2e was run locally. No `supabase gen types` was run, because the schema is unchanged in this round.

### Mutants (4, all killed, files restored)

| # | Mutant | Result |
|---|---|---|
| 1 | `PersonalHome`: `handoffsAccess(role)` → `true` | killed: `homes.test.tsx` 3 failed (HR, Talent, Finance) |
| 2 | `data.ts`: `.eq("owner_id", me.person.id)` removed from `loadMyAlerts` | killed: `data.test.ts` "reads only the open alerts the signed-in person owns" |
| 3 | `ManagerHome`: `tasksAccess(role) !== "own"` → `true` | killed: `homes.test.tsx` 2 failed (Head of Sales; HR on the manager layout) |
| 4 | `HomeKpis`: `if (!scorecard) return null;` added back | killed: `sections.test.tsx` "says the KPIs could not be loaded instead of vanishing" |

### Files changed in round 2

- **In my paths:** `web/src/components/home/{AdminHome,LeadershipHome,ManagerHome,PersonalHome,UnitGrid}.tsx`, `data.ts`, `sections.tsx`, `home.test.tsx`; new `data.test.ts`, `homes.test.tsx`, `sections.test.tsx`; `web/e2e/f19-homes.spec.ts`; this report.
- **Outside my paths:**
  - `web/src/lib/nav.ts`: Tasks to every role (I-2, decided by the coordinator).
  - `web/src/lib/nav.test.ts`: Tasks to every role; Projects pinned to its old list; Portal Admin's list gains `/tasks`; HR, Talent and Finance see Tasks and not Projects.
  - `web/src/components/layout/Sidebar.test.tsx`: the Portal Admin check now uses `/projects` instead of `/tasks`, plus the unread dot tests.
  - `web/src/components/layout/MobileNav.test.tsx`: the Portal Admin's quick links now include Tasks.
  - `web/src/components/layout/Sidebar.tsx`: the unread dot.
  - `web/src/components/layout/app-layout.test.tsx`: the `NotificationsProvider` mock also returns `useUnreadCount: () => null`, because the sidebar now imports it.
- **Not changed:** P1-T13, P1-T14, P1-T15 and P1-T16 files and migrations.

### Notes and requests

- **P1-T14:** a unit filter on `/tasks` (`?unit=<code>`), so the unit card's overdue tile can link to it (`TODO(P1-T14)` in `UnitGrid.tsx`).
- **Tasks for HR and Talent (threads.pages):** HR and Talent now see Tasks in the sidebar. The page-remark reach of `tasks` in `threads.pages()` still follows docs/04 §3, so they get no page remarks on `/tasks`. That is a DB decision, not changed here.
- **MobileNav:** quick links follow `navForRole`, so the Portal Admin, HR, Talent and Finance now get Tasks in the bottom bar. The unread count is shown in the sidebar only, as asked.

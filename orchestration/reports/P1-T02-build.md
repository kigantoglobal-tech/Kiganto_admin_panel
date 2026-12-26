# P1-T02 build report, round 1

Builder: db-engineer. Date: 2026-12-22. Worktree `admin_panel-p1`, branch `p1-foundation`. Built at `a2edf06`; while I worked, others committed up to `11506ae` (P1-T01 close, P1-T06a), none of it touching my files. Nothing of mine is committed.

Started after `orchestration/reports/P1-T01-qa.md` existed and ended in `PASS` (the security report had already passed). The plan example was corrected by the architect before the build (LOG.md 2026-12-22, P1-T02 DECISION): with the Q-12 default hours 09:30 to 18:30, 17:00 + 4 working h = next day 12:00.

## Changed files

| File | Change |
|---|---|
| `supabase/migrations/20261222133231_01_helpers.sql` | New, from `supabase migration new 01_helpers` |
| `supabase/tests/helpers/01_identity.test.sql` | New: 45 assertions (current_person_id, my_role, is_top, in_line_of) |
| `supabase/tests/helpers/02_working_time.test.sql` | New: 39 assertions (working days and hours) |
| `web/src/types/database.ts` | Regenerated with `supabase gen types typescript` (raw output, not formatted). Diff: +9 lines for `in_line_of`, `is_top`, `my_role`. The `work` schema is not exposed, so it is not in the types |

When I built, the worktree also held other agents' changes: P1-T06a's web files, the P1-T01 QA report, and qa-tester's `supabase/tests/rls/` and `supabase/tests/seed/`. All of these have since been committed by others (`0bfb7f0`, `11506ae`). P1-T05's files (`*_05_audit.sql`, `supabase/tests/triggers/`) are kept separate and listed in `P1-T05-build.md`. The `database.ts` diff above is P1-T02's only; P1-T05 leaves the types unchanged.

## What was done (short)

**Who am I (public, docs/04 §4).** All are `security definer`, `stable`, `set search_path = public`. Execute is revoked from `public` and `anon` and granted to `authenticated` and `service_role`.
- `current_person_id()`: the body from `00_core_schema` is unchanged; it already matches docs/04 (null when signed out, unlinked or exited). Only its grants changed: execute was revoked from `public` and `anon`, following P1-T01 security finding L1. `search_path` stays `public` (project rule; architect decision).
- `my_role()`: `people.role` of `current_person_id()`. Null when signed out or exited. Never `user_metadata` (G-04).
- `is_top()`: true for `founder` and `business_head`. False when signed out or exited.
- `in_line_of(p_person_id)`: true if I am that person, or above them in the `manager_id` chain, walking at most 6 levels up (docs/04).
  - The depth limit also ends a `manager_id` cycle.
  - The chain is walked whatever the status of the people in it, so a manager keeps the line over an exited report (handover, F24).
  - An exited caller gets false.

**Working time (schema `work`, docs/07 §6, G-09).**
- The schema is not in `api.schemas`, so it is not reachable through the Data API. Usage is granted to `authenticated` and `service_role`. Every function is `security definer`, `stable`, `search_path = public`, except the constant `default_working_days()`. Execute is revoked from `public` and `anon`.
- **Rules.**
  - A day is a working day when its ISO weekday (Mon = 1) is in `people.working_days` and the day is not in `holidays`. The `holidays` table has no unit or person scope, so holidays apply company-wide.
  - Office hours come from `settings.working_hours` (`{"start": "09:30", "end": "18:30"}`), in the company time zone `settings.timezone` (`Asia/Kolkata`; G-09 is the fallback). There is one window a day and no lunch break, because the spec has none.
  - A missing or malformed `working_hours` raises a readable error instead of a guessed value.
- **Functions.**

  | Function | What it does |
  |---|---|
  | `add_working_hours(ts, hours, person default null)` | Skips nights, non-working days and holidays. A start outside hours counts from the next opening. Ending exactly at closing stays on that day. 0 h returns `ts`. Negative hours raise an error |
  | `working_hours_between(from_ts, to_ts, person default null)` | Numeric hours; negative when reversed |
  | `is_working_day(day, person default null)` | |
  | `add_working_days(day, n, person default null)` | Returns the n-th working day after `day` |
  | `working_days_between(from_day, to_day, person default null)` | Counts working days d with from < d ≤ to; negative when reversed |
  | `working_day_end(day)` | Closing time on `day`, for "end of next working day" |
  | `day_hours()` | Length of a working day: 9 h |
  | `local_date(ts)` | The IST date of `ts` |
  | `time_zone()`, `day_window()` | Read `settings.timezone` and `settings.working_hours` |
  | `person_working_days(person)` | The person's weekdays |
  | `default_working_days()` | The company default |

- "N working days" on a timestamp is `add_working_hours(ts, N * day_hours())`. That matches `settings.client_issue_sla_hours`, where 9 h = 1 working day.
- With no person given, the company default `work.default_working_days()` = Mon to Sat applies (`TODO(Q-12)`). A test keeps it equal to the `people.working_days` column default.
- An unknown person, or a person with no working weekday, raises a readable error instead of looping.

## Commands run and real output (lint, typecheck, unit, supabase test db, spec check, e2e)

Shell: Git Bash with the PATH from the brief. Before touching Docker, I waited (30 s checks) for `orchestration/reports/P1-T01-qa.md`. It appeared after 24 checks and ends in `PASS`. `supabase status` exit 0 (output not printed: it contains keys).

```
$ supabase migration new 01_helpers
{"path":"C:\\Users\\ADMIN\\Downloads\\admin_panel-p1\\supabase\\migrations\\20261222133231_01_helpers.sql","message":"Migration created"}
```

```
$ supabase db reset
Target: local stack (127.0.0.1:54322)
Resetting local database...
Recreating database...
Initialising schema...
Seeding globals from roles.sql...
Applying migration 20261222125112_00_core_schema.sql...
Applying migration 20261222133231_01_helpers.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Restarting containers...
Finished supabase db reset on branch p1-foundation.
{"version":"","message":"Reset local database.","target":{"kind":"local","host":"127.0.0.1","port":54322}}
```

```
$ supabase test db
Target: local stack (127.0.0.1:54322)
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/helpers/01_identity.test.sql ...... ok
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/helpers/02_working_time.test.sql .. ok
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/rls/00_rls_guard.test.sql ......... ok
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/schema/00_spec_columns.test.sql ... ok
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/seed/seed_shape.test.sql .......... ok
All tests successful.
Files=5, Tests=2570,  3 wallclock secs ( 0.36 usr  0.08 sys +  0.18 cusr  0.28 csys =  0.90 CPU)
Result: PASS
```

2570 = 2460 schema + 45 identity + 39 working time + 2 RLS guard + 24 seed shape.

The same two files, run through `psql` in the db container to show each assertion's name. Each run is wrapped in a transaction that creates pgTAP and is rolled back by the file's own `rollback`. Afterwards `select count(*) from pg_extension where extname='pgtap'` → `0`.

```
== supabase/tests/helpers/01_identity.test.sql
1..45
ok 1 - current_person_id is security definer
ok 2 - in_line_of is security definer
ok 3 - is_top is security definer
ok 4 - my_role is security definer
ok 5 - current_person_id is stable
ok 6 - in_line_of is stable
ok 7 - is_top is stable
ok 8 - my_role is stable
ok 9 - current_person_id sets search_path = public
ok 10 - in_line_of sets search_path = public
ok 11 - is_top sets search_path = public
ok 12 - my_role sets search_path = public
ok 13 - authenticated may call in_line_of
ok 14 - anon may not call in_line_of
ok 15 - anon may not call my_role
ok 16 - signed out: current_person_id is null
ok 17 - signed out: my_role is null
ok 18 - signed out: is_top is false
ok 19 - signed out: in_line_of is false
ok 20 - founder: current_person_id
ok 21 - founder: my_role
ok 22 - founder: is_top
ok 23 - founder: in line of self
ok 24 - founder: in line of the employee (4 levels down)
ok 25 - founder: in_line_of(null) is false
ok 26 - founder: in_line_of(unknown id) is false
ok 27 - business head: is_top
ok 28 - business head: in line of the sales exec
ok 29 - business head: not in line of the founder
ok 30 - team lead: my_role
ok 31 - team lead: not top
ok 32 - team lead: in line of own report
ok 33 - team lead: not in line of own manager
ok 34 - team lead: not in line of another branch
ok 35 - employee: in line of self
ok 36 - employee: not in line of own manager
ok 37 - team lead: still in line of an exited report
ok 38 - exited: current_person_id is null
ok 39 - exited: my_role is null
ok 40 - exited: is_top is false
ok 41 - exited: not even in line of self
ok 42 - exited founder: is_top is false
ok 43 - founder: in line 6 levels down
ok 44 - founder: not in line 7 levels down (depth 6)
ok 45 - cycle: founder not in line, and the walk ends
== supabase/tests/helpers/02_working_time.test.sql
1..39
ok 1 - every work.* function reading tables is security definer, stable, search_path = public
ok 2 - authenticated may call work.add_working_hours
ok 3 - anon may not call work.add_working_hours
ok 4 - company default working days equal the people.working_days column default
ok 5 - a working day is 9 hours (09:30 to 18:30)
ok 6 - Sunday is not a working day
ok 7 - Monday is a working day
ok 8 - Saturday is a working day by default (Mon to Sat)
ok 9 - Saturday is not a working day for a Mon to Fri person
ok 10 - a holiday is not a working day
ok 11 - a holiday is not a working day for anyone
ok 12 - null day gives null
ok 13 - Saturday + 1 working day = Monday (Sunday skipped)
ok 14 - Wednesday + 1 = Friday (Thursday holiday skipped)
ok 15 - Friday + 1 = Monday for a Mon to Fri person
ok 16 - + 0 working days is the same day
ok 17 - negative working days raise
ok 18 - Fri to Mon = 2 (Sat, Mon; Sunday skipped)
ok 19 - Fri to Mon = 1 for a Mon to Fri person
ok 20 - Wed to Fri = 1 (Thursday holiday skipped)
ok 21 - reversed range is negative
ok 22 - same day = 0
ok 23 - end of the working day is 18:30 IST
ok 24 - Mon 17:00 + 4 working h = Tue 12:00 (acceptance example)
ok 25 - Sat 17:00 + 4 working h = Mon 12:00 (Sunday skipped)
ok 26 - Wed 17:00 + 4 working h = Fri 12:00 (Thursday holiday skipped)
ok 27 - Fri 17:00 + 4 working h = Mon 12:00 for a Mon to Fri person (Saturday skipped)
ok 28 - a start on Sunday counts from Monday 09:30
ok 29 - a start before opening counts from 09:30
ok 30 - a start after closing counts from the next morning
ok 31 - ending exactly at closing stays on the same day
ok 32 - 2 working days from Mon 11:00 = Wed 11:00
ok 33 - + 0 h is unchanged
ok 34 - null start gives null
ok 35 - negative hours raise
ok 36 - Mon 17:00 to Tue 12:00 = 4 working h
ok 37 - Sat 17:00 to Mon 12:00 = 4 working h (Sunday skipped)
ok 38 - reversed range is negative
ok 39 - with office hours 10:00 to 18:30, Mon 17:00 + 4 working h = Tue 12:30
```

Role probe (read-only transactions, `docker exec ... psql -U postgres`):

```
set local role authenticated; select work.add_working_hours('2027-01-04 17:00+05:30', 4) at time zone 'Asia/Kolkata';
authenticated add_working_hours|2027-01-05 12:00:00
authenticated my_role (no claims)|null
set local role anon; select work.add_working_hours(now(), 1);
ERROR:  permission denied for schema work
set local role anon; select public.my_role();
ERROR:  permission denied for function my_role
```

```
$ supabase gen types typescript > web/src/types/database.ts      (stderr: "Generated TypeScript is unformatted..." notice)
exit 0
$ git diff --stat -- web/src/types/database.ts
 web/src/types/database.ts | 9 +++++++++
$ (web) pnpm exec tsc --noEmit --strict --skipLibCheck --target es2022 --module esnext --moduleResolution bundler src/types/database.ts
tsc exit 0
```

```
$ python spec/spec.py && git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
spec check exit 0
```

**Not run:** `pnpm -C web lint`, `typecheck`, `test` and e2e.
- This task changes no web code except the generated `database.ts`, which is checked above on its own.
- The web tree currently holds another builder's uncommitted P1-T06a work, and the brief says not to touch it. A full web run would mostly test their files.

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| pgTAP: Sunday or holiday skipped | `02_working_time` ok 6, 10, 11, 13, 14, 18, 20, 25, 26, 28, 37 |
| With the Q-12 default hours (09:30 to 18:30), 17:00 + 4 working h = next day 12:00 | `02_working_time` ok 24. Also ok 39: with 10:00 to 18:30 it gives 12:30, which shows the result comes from `settings.working_hours` |
| Exited → null | `01_identity` ok 38 and 39 (`current_person_id`, `my_role` null); ok 40 to 42 (`is_top`, `in_line_of` false) |
| Helpers `current_person_id`, `my_role`, `is_top`, `in_line_of` | `01_identity` ok 1 to 37, 43 to 45 |
| Working days per person (`people.working_days`) | `02_working_time` ok 9, 15, 19, 27 |
| `supabase test db` green, spec check clean | Output above: 2570 tests, PASS; spec diff exit 0 |

## TODO(Q-xx) defaults used

- `TODO(Q-12)` in `work.default_working_days()`: the company default working days are Mon to Sat until Q-12 is answered. Office hours come from `settings.working_hours`, already seeded with the Q-12 default 09:30 to 18:30. When Q-12 is answered, change the setting, the `people.working_days` default in the spec, and this function. The test fails if the last two disagree.

## Anything outside the write paths that is needed

- `web/src/types/database.ts` was regenerated: allowed by the brief and by `.claude/agents/db-engineer.md`. No other path was written.
- **For P1-T03 policies:** call `(select public.current_person_id())`, `(select public.my_role())` and `(select public.is_top())` inside policies, so each runs once per statement (security L1).
- **For P1-T06:** if the auth hook (role `supabase_auth_admin`) writes rows whose `created_by` and `updated_by` defaults call `current_person_id()`, P1-T06 grants it execute. `public` no longer has it.
- **For P1-T09:** reply-by needs follow the docs/03 table:
  - "end of next working day" = `work.working_day_end(work.add_working_days(work.local_date(now()), 1, owner))`;
  - "2 working days" = `work.add_working_hours(now(), 2 * work.day_hours(), owner)`;
  - "4 working hours" = `work.add_working_hours(now(), 4, owner)`.

---

# Round 2

Inputs:
- QA FAIL on two Low defects: D-1 (definer functions without `pg_temp` last) and D-2 (`work.default_working_days()` without a fixed `search_path`).
- Security review P1-T02 L1 (same as D-1) and L2 (`working_days_between` had no range cap).

The migration was edited in place: it exists only on this branch and has only been applied locally (coordinator's instruction; logged by the coordinator). Started at HEAD `32dddf2`. The coordinator's commits `c03d00e` and `720423d`, made while I worked, touch no file of mine.

## Changed files (round 2)

| File | Change |
|---|---|
| `supabase/migrations/20261222133231_01_helpers.sql` | edited in place: see below |
| `supabase/tests/helpers/00_search_path.test.sql` | new, 9 tests |
| `supabase/tests/helpers/01_identity.test.sql` | the 4 shape checks now expect `search_path=public, pg_temp` (plan unchanged, 45) |
| `supabase/tests/helpers/02_working_time.test.sql` | the shape check now expects `search_path=public, pg_temp` (plan unchanged, 39) |
| `web/src/types/database.ts` | regenerated, byte-identical (no exposed signature changed) |

## What was done

- **D-1:**
  - Every security definer function now has `set search_path = public, pg_temp`: `my_role`, `is_top`, `in_line_of`, and the 11 definer functions in `work`.
  - `public.current_person_id()` (core schema) gets `alter function public.current_person_id() set search_path = public, pg_temp;` in 01_helpers. Its body is unchanged.
  - The header comment explains why `pg_temp` goes last.
- **D-2:**
  - `work.default_working_days()` gets `set search_path = public, pg_temp`.
  - Every function in `public` and `work` now has one (listing below).
- **Security L2:** `work.working_days_between` raises for a range over 3660 days, like `add_working_days`. It is now plpgsql. Results are unchanged: QA's year-boundary and 3-day cases pass.
- **Pinned in pgTAP** (`00_search_path.test.sql`). Functions that belong to an extension, such as pgTAP while the suite runs, are skipped through `pg_depend` deptype `e`.
  1. Every function in `public` and `work` has `search_path=` in `proconfig`.
  2. Every security definer one ends with `pg_temp`.
  3. `current_person_id` and `default_working_days` each have exactly `search_path=public, pg_temp`.
  4. QA's D-1 replayed:
     - temp domains `pg_temp.date` and `pg_temp.uuid` have a CHECK that records `current_user` in a temp table;
     - every helper is called as `authenticated`;
     - no row may appear.
  5. `working_days_between` refuses a range over 10 years.
- **A mistake I caught and fixed:** my first version of the D-1 replay recorded the payload through `set_config`, and it passed even on the round 1 settings. That made it a blind test, for two reasons:
  - A function with a `SET` clause undoes every setting changed inside it when it returns.
  - My probe also wrapped the stable helpers in `count(*) from (select ...)`, so the planner never called them.

  The test now records into a temp table. The control run below proves it catches D-1.

## Commands run and real output

Function settings after `supabase db reset` (non-extension functions in public, work and audit):

```
public.current_person_id definer=true search_path=public, pg_temp
public.in_line_of definer=true search_path=public, pg_temp
public.is_top definer=true search_path=public, pg_temp
public.my_role definer=true search_path=public, pg_temp
work.add_working_days definer=true search_path=public, pg_temp
work.add_working_hours definer=true search_path=public, pg_temp
work.day_hours definer=true search_path=public, pg_temp
work.day_window definer=true search_path=public, pg_temp
work.default_working_days definer=false search_path=public, pg_temp
work.is_working_day definer=true search_path=public, pg_temp
work.local_date definer=true search_path=public, pg_temp
work.person_working_days definer=true search_path=public, pg_temp
work.time_zone definer=true search_path=public, pg_temp
work.working_day_end definer=true search_path=public, pg_temp
work.working_days_between definer=true search_path=public, pg_temp
work.working_hours_between definer=true search_path=public, pg_temp
```

`00_search_path.test.sql` (psql, inside its own rolled-back transaction):

```
1..9
ok 1 - public has the identity helpers
ok 2 - work has the working-time functions
ok 3 - every function in public and work has a fixed search_path
ok 4 - every security definer function in public and work ends its search_path with pg_temp
ok 5 - current_person_id (from the core schema) now has search_path = public, pg_temp
ok 6 - the constant work.default_working_days() has a fixed search_path too
ok 7 - the helpers run as authenticated while temp domains named date and uuid exist in the session
ok 8 - a temp domain shadowing date or uuid is never used by the definer helpers (no code runs as the owner)
ok 9 - working_days_between refuses a range over 10 years
```

Control: the same file after first resetting every definer function in public and work to the round 1 `search_path = public` (rolled back):

```
not ok 4 - every security definer function in public and work ends its search_path with pg_temp
#         have: {current_person_id(),in_line_of(uuid),is_top(),my_role(),"work.add_working_days(date,integer,uuid)", ... 15 functions}
not ok 5 - current_person_id (from the core schema) now has search_path = public, pg_temp
#         have: search_path=public
not ok 8 - a temp domain shadowing date or uuid is never used by the definer helpers (no code runs as the owner)
#         have: {postgres}
#         want: {}
# Looks like you failed 3 tests of 9
```

QA's exact D-1 steps from P1-T02-qa.md:
- the temp domain `pg_temp.date` is created as `authenticated`;
- its CHECK writes a holiday;
- `work.add_working_days('2027-01-04', 1)` is called.

Run once on the round 1 settings and once on the round 2 settings, each rolled back:

```
2027-01-05
R1: written as postgres
2027-01-05
R2: (no row)
```

Updated shape checks:

```
01_identity:     ok 9 - current_person_id sets search_path = public, pg_temp
                 ok 10 - in_line_of sets search_path = public, pg_temp
                 ok 11 - is_top sets search_path = public, pg_temp
                 ok 12 - my_role sets search_path = public, pg_temp
02_working_time: ok 1 - every work.* function reading tables is security definer, stable, search_path = public, pg_temp
```

`supabase db reset`, then `supabase test db` (all files, shared with P1-T05 round 2):

```
Applying migration 20261222125112_00_core_schema.sql...
Applying migration 20261222133231_01_helpers.sql...
Applying migration 20261222133534_05_audit.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Finished supabase db reset on branch p1-foundation.

supabase/tests/helpers/00_search_path.test.sql .... ok
supabase/tests/helpers/01_identity.test.sql ....... ok
supabase/tests/helpers/02_working_time.test.sql ... ok
supabase/tests/helpers/qa_p1t02_probes.test.sql ... ok
supabase/tests/rls/00_rls_guard.test.sql .......... ok
supabase/tests/schema/00_spec_columns.test.sql .... ok
supabase/tests/seed/seed_shape.test.sql ........... ok
supabase/tests/triggers/audit.test.sql ............ ok
supabase/tests/triggers/qa_p1t05_probes.test.sql .. Failed 2/27 subtests (tests 3 and 11)
Files=9, Tests=2758
Result: FAIL
```

Every P1-T02 file passes, QA's `qa_p1t02_probes` (46) included. The two failures are in QA's P1-T05 probe file. They are the intended effect of the P1-T05 round 2 changes; see P1-T05-build.md, Round 2.

Spec check and types:

```
$ python spec/spec.py && git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
spec check exit 0
$ supabase gen types typescript --local > web/src/types/database.ts
gen types exit 0
database.ts unchanged by round 2      (diff against the round 1 file: empty)
```

## Acceptance criteria

Unchanged from round 1 and still passing (`02_working_time`, 39 tests; `01_identity`, 45 tests): Sunday and holiday skipped; 17:00 + 4 working hours = next day 12:00; exited person gives null.

## Anything outside the write paths

Nothing. All P1-T02 files are within `*_01_helpers.sql` and `supabase/tests/helpers/*.test.sql`. I did not edit QA's `qa_p1t02_probes.test.sql`; it passes as committed.

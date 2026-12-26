# P1-T02 QA report, round 1

Tester: qa-tester (independent). Date: 2026-12-22. Worktree `admin_panel-p1`, branch `p1-foundation`.
Task commit `2703657` ("Database helpers and working-time functions"), diffed against `11506ae`.
Build report read, not trusted: every claim below was reproduced with my own commands.

## Summary

Every BUILD_PLAN acceptance criterion passes. I reproduced the build's 2570 tests and ran 46 more of my own. I also ran 213 identity cases and a 4,500-sample brute-force oracle for working time, all matching.

The verdict is FAIL because of two Low hardening defects, both in the probes the brief asked for:

- **D-1 (Low):** a `search_path` hijack. The definer functions set `search_path = public` without `pg_temp` last, so a session running SQL as `authenticated` can shadow a type name with a temp domain. Its code then runs as `postgres`, and I showed a write that RLS refuses being made that way. The Data API cannot reach this (it runs no DDL). The fix is one word per function.
- **D-2 (Low):** `work.default_working_days()` has no fixed `search_path`. It is the only function in the database that Supabase's `function_search_path_mutable` lint condition matches at this commit.

## 0. Environment

- Shell: Git Bash, with `~/scoop/shims` and `…/DockerDesktop/resources/bin` put first on PATH. Supabase CLI 3.7.0, Docker 29.10.2, Postgres 17.12.
- No `supabase status` (keys), no `.env*`, nothing remote.
- The Docker VM had restarted at about 13:41 UTC (LOG.md NOTE). The stack was up and healthy when I started.
- **Host → Kong (127.0.0.1:54321) gives an empty reply** (curl exit 52) for `/rest/v1/` and `/auth/v1/health`, on both `127.0.0.1` and `[::1]`. Inside the Kong container, `wget http://127.0.0.1:8000/auth/v1/health` returns `HTTP/1.1 200 OK`. Port 54324 answers from the host, and 54322 (database) works.
  - Kong had been up since about 13:42 and `db reset` does not restart it. So this is most likely the WSL relay after the VM restart, not my resets. It does not affect database testing.
  - Every `supabase db reset` printed `WARNING: PostgREST may not serve the reset schema yet: … Transport error (HEAD http://127.0.0.1:54321/rest-admin/v1/ready)` for the same reason.
- To test P1-T02 without P1-T05, I used `supabase db reset --last 1`, which skips `20261222133534_05_audit.sql`. The migrations, seeds and test files at that state are byte-identical to `2703657`:

```
$ git diff --stat 2703657 HEAD -- supabase/tests/helpers supabase/tests/rls supabase/tests/schema supabase/tests/seed \
    supabase/migrations/20261222133231_01_helpers.sql supabase/migrations/20261222125112_00_core_schema.sql supabase/seed.sql supabase/seed supabase/config.jsonc
(empty diff above = identical)
$ git ls-tree -r --name-only 2703657 supabase/tests
supabase/tests/helpers/01_identity.test.sql
supabase/tests/helpers/02_working_time.test.sql
supabase/tests/rls/00_rls_guard.test.sql
supabase/tests/schema/00_spec_columns.test.sql
supabase/tests/seed/seed_shape.test.sql
```

## 1. Only the task's write paths changed

```
$ git diff --name-status 11506ae 2703657
A	orchestration/reports/P1-T02-build.md
A	supabase/migrations/20261222133231_01_helpers.sql
A	supabase/tests/helpers/01_identity.test.sql
A	supabase/tests/helpers/02_working_time.test.sql
M	web/src/types/database.ts
```

The task's write paths are `*_01_helpers.sql` and `supabase/tests/helpers/*.test.sql`. Besides those, the commit has the build report and the generated `database.ts`. **PASS.**

The migration has no `drop`, `truncate` or `delete` (G-17). It creates schema `work` and functions, and narrows grants.

## 2. `supabase db reset` and `supabase test db`

```
$ supabase db reset --last 1          (13:55:38 UTC; the first run at 13:46:45 gave the same result)
Resetting local database to version: 20261222133231
Recreating database...
Initialising schema...
Seeding globals from roles.sql...
Applying migration 20261222125112_00_core_schema.sql...
Applying migration 20261222133231_01_helpers.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Restarting containers...
WARNING: PostgREST may not serve the reset schema yet: supabase_rest_kiganto-os HttpClientError: Transport error (HEAD http://127.0.0.1:54321/rest-admin/v1/ready)
Finished supabase db reset on branch p1-foundation.
{"version":"20261222133231","message":"Reset local database.",...}
reset exit=0
$ psql: select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations
20261222125112,20261222133231
```

Before my QA file existed (13:47 reset), only the 5 files of `2703657` ran:

```
$ supabase test db supabase/tests/helpers supabase/tests/rls supabase/tests/schema supabase/tests/seed
…/helpers/01_identity.test.sql ...... ok
…/helpers/02_working_time.test.sql .. ok
…/rls/00_rls_guard.test.sql ......... ok
…/schema/00_spec_columns.test.sql ... ok
…/seed/seed_shape.test.sql .......... ok
All tests successful.
Files=5, Tests=2570,  4 wallclock secs
Result: PASS
exit=0
```

After a fresh reset, the same files plus my QA file:

```
$ supabase test db supabase/tests/helpers supabase/tests/rls supabase/tests/schema supabase/tests/seed
…/helpers/01_identity.test.sql ...... ok
…/helpers/02_working_time.test.sql .. ok
…/helpers/qa_p1t02_probes.test.sql .. ok
…/rls/00_rls_guard.test.sql ......... ok
…/schema/00_spec_columns.test.sql ... ok
…/seed/seed_shape.test.sql .......... ok
All tests successful.
Files=6, Tests=2616,  7 wallclock secs
Result: PASS
test exit=0
```

**Totals:** 2570 at the task commit, which matches the build report's `Files=5, Tests=2570`. With my file it is 2616 (+46).

At HEAD (P1-T05 applied, full `supabase db reset` at 14:07:11 UTC), all 8 files pass with `Files=8, Tests=2711`. See the P1-T05 QA report.

## 3. `web/src/types/database.ts` equals a fresh generation

```
$ supabase gen types typescript --local > types_t02.ts      (DB at 20261222133231)
exit=0
$ git show 2703657:web/src/types/database.ts > committed_t02.ts; cmp types_t02.ts committed_t02.ts
IDENTICAL (byte-for-byte) to 2703657:web/src/types/database.ts
263068 types_t02.ts
263068 committed_t02.ts
$ git diff 11506ae 2703657 -- web/src/types/database.ts     → +9 lines: in_line_of, is_top, my_role (work schema not exposed)
```

I also checked the file read-only, without `next typegen`, because that writes to `.next`, which other agents' dev server uses:

```
$ pnpm exec tsc --noEmit --incremental false --strict --skipLibCheck --target es2022 --module esnext --moduleResolution bundler src/types/database.ts
tsc exit=0
$ pnpm exec eslint src/types/database.ts
eslint exit=0
$ pnpm exec prettier --check src/types/database.ts
All matched files use Prettier code style!     (the file is in .prettierignore)
```

**PASS.** I did not run the full `pnpm -C web lint|typecheck|test`, because the web tree holds other agents' uncommitted P1-T06a work and the brief keeps me out of web files.

## 4. Spec regeneration check

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
spec.py exit=0
$ git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
git diff exit=0
$ git status --porcelain --untracked-files=all -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
status lines=0
```

**PASS.** Neither `2703657` nor `3f0a326` touches these paths.

## 5. Acceptance criteria

| Criterion (BUILD_PLAN P1-T02) | Result | Evidence |
|---|---|---|
| Helpers `current_person_id`, `my_role`, `is_top`, `in_line_of` | PASS | §6.4–6.6: 213/213 `in_line_of` cases match an independent ancestor walk; `is_top` true only for founder and business_head; my_role and current_person_id correct for all 14 |
| Working-day and working-hour functions use `holidays`, `settings.working_hours` and `people.working_days` | PASS | §6.1 probes 2c, 3a–3g, 4a–4j; §6.2 oracle (1,500 + 1,500 + 1,500 samples with 4 holidays and a Mon/Wed/Fri person); builder test ok 39 (settings drive the result) |
| pgTAP: Sunday or holiday skipped | PASS | §6.1 probes 2b, 2c, 2d, 3a–3e, 5c, 5h; QA file ok 3–9 |
| With Q-12 default hours (09:30–18:30), 17:00 + 4 working h = next day 12:00 | PASS | §6.1 probe 1a: `2026-12-23 06:30:00+00` = 12:00 IST; 1b: the same with UTC input; QA file ok 1–2 |
| Exited → null | PASS | §6.5: for all 14 people exited, `current_person_id` and `my_role` are null and `is_top` and `in_line_of(self)` are false; `onboarding`, `on_leave` and `notice` keep access |
| TODO(Q-12) default | PASS | QUESTIONS.md Q-12 default is "Mon to Sat, 09:30 to 18:30". `work.default_working_days()` = `{1,2,3,4,5,6}` with `TODO(Q-12)` (migration line 117); `people.working_days` default `'{1,2,3,4,5,6}'::integer[]`; settings `{"end": "18:30", "start": "09:30"}` |

## 6. Probes (my own SQL, `docker exec supabase_db_kiganto-os psql -U postgres`, each in a rolled-back transaction)

All probes used fictional data: holidays on 2026-12-25, 12-26 and 12-28 and 2027-01-01, plus `b0000000-…` people. Seed context: no holidays are seeded; working_hours is `{"end": "18:30", "start": "09:30"}`; timezone is `"Asia/Kolkata"`.

### 6.1 Working time: 72 probes (session time zone set to UTC, then America/Los_Angeles for group 10)

These cover 17:00 + 4 h, Saturday and Sunday, several holidays plus a Sunday, custom `working_days`, UTC around IST midnight, starts before 09:30 and after 18:30, negative, zero and odd hours, null inputs, a year boundary and the session time zone. Expected values were computed by hand before the run. The first run flagged 3 numeric rows only because `4` ≠ `4.0000000000000000` as text; they compare equal with `round(…, 6)` (rerun below).

```
 n | probe | expected | actual | result
  1 | 1a Tue 17:00 IST + 4h | 2026-12-23 06:30:00+00 | 2026-12-23 06:30:00+00 | ok
  2 | 1b same instant given in UTC (11:30Z) + 4h | 2026-12-23 06:30:00+00 | 2026-12-23 06:30:00+00 | ok
  3 | 2a Sat 2027-01-02 is a working day | true | true | ok
  4 | 2b Sun 2027-01-03 is not | false | false | ok
  5 | 2c holiday Fri 2027-01-01 is not | false | false | ok
  6 | 2d Sat 2027-01-09 17:00 + 4h = Mon 12:00 | 2027-01-11 06:30:00+00 | 2027-01-11 06:30:00+00 | ok
  7 | 3a Thu 12-24 17:00 + 4h = Tue 12-29 12:00 | 2026-12-29 06:30:00+00 | 2026-12-29 06:30:00+00 | ok
  8 | 3b Thu 12-24 17:00 + 20h = Thu 12-31 10:00 | 2026-12-31 04:30:00+00 | 2026-12-31 04:30:00+00 | ok
  9 | 3c Thu 12-31 17:00 + 4h = Sat 01-02 12:00 (01-01 holiday) | 2027-01-02 06:30:00+00 | 2027-01-02 06:30:00+00 | ok
 10 | 3d add_working_days(Thu 12-24, 1) = Tue 12-29 | 2026-12-29 | 2026-12-29 | ok
 11 | 3e add_working_days(Thu 12-24, 5) = Mon 01-04 | 2027-01-04 | 2027-01-04 | ok
 12 | 3f working_hours_between Thu 17:00 .. Tue 12:00 = 4 | 4.000000 | 4.000000 | ok
 13 | 3g add_working_days(Sat 12-26 holiday, 0) = itself | 2026-12-26 | 2026-12-26 | ok
 14 | 4a MWF: Mon 2027-01-04 17:00 + 4h = Wed 12:00 | 2027-01-06 06:30:00+00 | 2027-01-06 06:30:00+00 | ok
 15 | 4b MWF: Tue is not a working day | false | false | ok
 16 | 4c MWF: working_days_between Mon..next Mon = 3 | 3 | 3 | ok
 17 | 4d Sunday-only: Sat 01-02 17:00 + 4h = Sun 01-03 13:30 | 2027-01-03 08:00:00+00 | 2027-01-03 08:00:00+00 | ok
 18 | 4e Sunday-only: Sun is a working day | true | true | ok
 19 | 4f empty working_days raises | error | error: work: person b0000000-0000-4000-8000-0000000000a3 has no working days (people.working_days = {}) | ok
 20 | 4g null working_days falls back to Mon..Sat | 2027-01-11 06:30:00+00 | 2027-01-11 06:30:00+00 | ok
 21 | 4h working_days {8,9} raises | error | error: work: person b0000000-0000-4000-8000-0000000000a5 has no working days (people.working_days = {8,9}) | ok
 22 | 4i unknown person raises | error | error: work: person b0000000-0000-4000-8000-0000000000ff not found | ok
 23 | 4j seeded Mon-Sat person = company default | 2027-01-11 06:30:00+00 | 2027-01-11 06:30:00+00 | ok
 24 | 5a 18:29Z Tue = 23:59 IST Tue -> +1h = Wed 10:30 IST | 2026-12-23 05:00:00+00 | 2026-12-23 05:00:00+00 | ok
 25 | 5b 18:31Z Tue = 00:01 IST Wed -> +1h = Wed 10:30 IST | 2026-12-23 05:00:00+00 | 2026-12-23 05:00:00+00 | ok
 26 | 5c 18:31Z Sat 01-09 = 00:01 IST Sun -> Mon 10:30 | 2027-01-11 05:00:00+00 | 2027-01-11 05:00:00+00 | ok
 27 | 5d 19:00Z Sun 01-10 = 00:30 IST Mon -> Mon 10:30 | 2027-01-11 05:00:00+00 | 2027-01-11 05:00:00+00 | ok
 28 | 5e 04:00Z Mon = 09:30 IST exactly -> +1h = 10:30 | 2027-01-11 05:00:00+00 | 2027-01-11 05:00:00+00 | ok
 29 | 5f local_date(18:31Z) = next IST day | 2026-12-23 | 2026-12-23 | ok
 30 | 5g local_date(18:29Z) = same IST day | 2026-12-22 | 2026-12-22 | ok
 31 | 5h 23:00Z Thu 12-31 = Fri 01-01 04:30 IST (holiday) -> Sat 10:30 | 2027-01-02 05:00:00+00 | 2027-01-02 05:00:00+00 | ok
 32 | 6a 08:00 + 1h = 10:30 | 2027-01-04 05:00:00+00 | 2027-01-04 05:00:00+00 | ok
 33 | 6b 00:00 + 9h = 18:30 same day | 2027-01-04 13:00:00+00 | 2027-01-04 13:00:00+00 | ok
 34 | 6c 09:29 + 0.5h = 10:00 | 2027-01-04 04:30:00+00 | 2027-01-04 04:30:00+00 | ok
 35 | 6d 18:30 + 1h = next day 10:30 | 2027-01-05 05:00:00+00 | 2027-01-05 05:00:00+00 | ok
 36 | 6e 20:00 + 1h = next day 10:30 | 2027-01-05 05:00:00+00 | 2027-01-05 05:00:00+00 | ok
 37 | 6f 23:59:59 Sat + 1h = Mon 10:30 | 2027-01-11 05:00:00+00 | 2027-01-11 05:00:00+00 | ok
 38 | 6g 18:00 + 0.5h = 18:30 same day | 2027-01-04 13:00:00+00 | 2027-01-04 13:00:00+00 | ok
 39 | 6h 18:00 + 0.75h = next day 09:45 | 2027-01-05 04:15:00+00 | 2027-01-05 04:15:00+00 | ok
 40 | 6i working_hours_between 08:00..20:00 = 9 | 9.000000 | 9.000000 | ok
 41 | 6j working_hours_between Sun 10:00..Sun 12:00 = 0 | 0.000000 | 0.000000 | ok
 42 | 7a -1 h raises | error | error: work.add_working_hours: hours must be zero or more, got -1 | ok
 43 | 7b -0.0001 h raises | error | error: work.add_working_hours: hours must be zero or more, got -0.0001 | ok
 44 | 7c 0 h on a Monday = unchanged | 2027-01-04 11:30:00+00 | 2027-01-04 11:30:00+00 | ok
 45 | 7d 0 h on a Sunday night = unchanged (documented) | 2027-01-03 17:30:00+00 | 2027-01-03 17:30:00+00 | ok
 46 | 7e 1 second (1/3600 h) | 2027-01-04 04:30:01+00 | 2027-01-04 04:30:01+00 | ok
 47 | 7f 1000 h from Mon 2027-01-04 09:30 = 111 days of 9h + 1h | 2027-05-13 05:00:00+00 | 2027-05-13 05:00:00+00 | ok
 48 | 7g NaN hours raises | error | error: interval out of range | ok
 49 | 7h Infinity hours raises | error | error: interval out of range | ok
 50 | 7i add_working_days -1 raises | error | error: work.add_working_days: days must be zero or more, got -1 | ok
 51 | 7j add_working_days 0 on a Sunday = Sunday (documented) | 2027-01-03 | 2027-01-03 | ok
 52 | 8a add_working_hours(null, 4) |  |  | ok
 53 | 8b add_working_hours(ts, null) |  |  | ok
 54 | 8c add_working_hours(ts, 4, null person) = default | 2027-01-05 06:30:00+00 | 2027-01-05 06:30:00+00 | ok
 55 | 8d add_working_days(null, 1) |  |  | ok
 56 | 8e add_working_days(d, null) |  |  | ok
 57 | 8f working_days_between(null, d) |  |  | ok
 58 | 8g working_days_between(d, null) |  |  | ok
 59 | 8h working_hours_between(null, ts) |  |  | ok
 60 | 8i is_working_day(null) |  |  | ok
 61 | 8j local_date(null) |  |  | ok
 62 | 8k working_day_end(null) |  |  | ok
 63 | 8l add_working_hours(null, null) |  |  | ok
 64 | 9a Wed 12-30 .. Sat 01-02 = 2 (31 Thu, 01-02 Sat; 01-01 holiday) | 2 | 2 | ok
 65 | 9b Thu 12-24 .. Mon 01-04 = 5 (29,30,31,02,04) | 5 | 5 | ok
 66 | 9c reversed = -5 | -5 | -5 | ok
 67 | 9d 2026-12-01 .. 2027-01-31 vs brute force | 48 | 48 | ok
 68 | 9e MWF 2026-12-21 .. 2027-01-08 vs brute force | 5 | 5 | ok
 69 | 9f leap year 2028-02-28 .. 2028-03-01 = 2 (Tue 29, Wed 01) | 2 | 2 | ok
 70 | 10a LA session: Tue 17:00 IST + 4h | 2026-12-22 22:30:00-08 | 2026-12-22 22:30:00-08 | ok
 71 | 10b LA session: working_day_end(2027-01-04) | 2027-01-04 05:00:00-08 | 2027-01-04 05:00:00-08 | ok
 72 | 10c LA session: local_date(18:31Z) | 2026-12-23 | 2026-12-23 | ok
(72 rows)
 ok | total
 72 | 72
```

In these rows the expected value of a null probe is null, and the comparison uses `is not distinct from`.

### 6.2 Brute-force oracle (independent of the builder's maths)

I counted 15-minute working slots (`isodow` ∈ person days, not a holiday, 09:30 ≤ slot ≤ 18:15) with `setseed(0.42)`. There were 1,500 random 15-minute-aligned starts from 2026-12-18 to 2027-01-11 and lengths of 0.25 to 60 h, half on the company default and half on the Mon/Wed/Fri person. 941 starts were outside office hours and 471 were on a Sunday or holiday.

```
                  check                  | samples | equal | different
 add_working_hours vs 15-min slot oracle |    1500 |  1500 |         0
                    check                    | samples | equal | different
 working_hours_between vs 15-min slot oracle |    1500 |  1500 |         0
                          check                           | samples | equal | different
 round trip between(st, add(st, h)) = h (abs diff < 1e-6) |    1500 |  1500 |         0      (starts to the second, hours to 4 decimals)
real	0m6.373s
```

### 6.3 Malformed settings and very long ranges

```
NOTICE:  reversed hours: settings.working_hours must be {"start": "HH:MM", "end": "HH:MM"} with start before end; found {"end": "09:30", "start": "18:30"}
NOTICE:  non-object hours: settings.working_hours must be … found "nonsense"
NOTICE:  injection-looking hours: settings.working_hours must be … found {"end": "18:30", "start": "9:30; drop table people"}
NOTICE:  missing hours: settings.working_hours must be … found no row
NOTICE:  bad timezone: time zone "Mars/Olympus'; drop table people; --" not recognized
 tz_when_setting_missing → Asia/Kolkata
 people_still_there → 14
 wdb_100_years → 31307      Time: 122.100 ms
 wdb_10000_years → 3130336  Time: 7808.865 ms (00:07.809)
NOTICE:  working_hours_between 100y: work.working_hours_between: range longer than 10 years
NOTICE:  add_working_hours 1e9 h: work.add_working_hours: no working time found within 10 years
NOTICE:  add_working_days 100000: work.add_working_days: no working day found within 10 years
```

### 6.4 `in_line_of`: seeded tree, a 6-level chain, cycles

The seeded tree is: Founder 01 > BH 02 > {03 DMH > 09 TL > 10 Employee; 04; 05 Sales head > 06, 07, 08; 11 HR > 12; 13; 14}. For each of the 14 seeded people signed in (`request.jwt.claims` sub, `auth_user_id` linked in the transaction), I compared `in_line_of(x)` for all 14 targets with an independent walk (`c = x` or `c` among all recursive managers of `x`, no depth limit). I also added a fresh 8-person chain Q1 > … > Q8 and exited people.

```
           check           | cases | equal | different
 in_line_of matrix + chain |   213 |   213 |         0
     caller      |                 target                  | expected | actual
 01 [exited]     | 10                                      | f        | f
 01 [notice]     | 10                                      | t        | t
 01 [on_leave]   | 10                                      | t        | t
 01 [onboarding] | 10                                      | t        | t
 09 [exited]     | 10                                      | f        | f
 09 [notice]     | 10                                      | t        | t
 09 [on_leave]   | 10                                      | t        | t
 09 [onboarding] | 10                                      | t        | t
 Q1              | Q7 (6 levels down)                      | t        | t
 Q1              | Q7 with Q4 exited (chain walks through) | t        | t
 Q1              | Q8 (7 levels down)                      | f        | f
 Q1              | Q8 self-managed (cycle ends)            | f        | f
 Q2              | Q1 (above me)                           | f        | f
 Q2              | Q8 (6 levels down)                      | t        | t
 Q4 exited       | Q5 (own report)                         | f        | f
 Q8              | Q1 (up)                                 | f        | f
 Q8              | Q8 (self)                               | t        | t
 in_line_of true pairs in the seeded 14x14 | true_pairs 46 | pairs 196
```

There are 46 true pairs: 14 self pairs plus 32 manager-above pairs, which I counted by hand from the tree.

### 6.5 `is_top`, `my_role`, `current_person_id`, and every status

```
    caller    |          role          |   status    | cpid_ok |        my_role         | is_top | self_line
 signed out   |                        |             | t       |                        | f      | f
 unlinked sub |                        |             | t       |                        | f      | f
 01           | founder                | active      | t       | founder                | t      | t
 02           | business_head          | active      | t       | business_head          | t      | t
 03..14       | (every other role)     | active      | t       | (own role)             | f      | t      (12 rows, all is_top f)
 01           | founder                | exited      | f       |                        | f      | f      ← cpid_ok here tests "= own id"; it is null
 09           | team_lead              | exited      | f       |                        | f      | f
 01..14       | (all 14)               | exited(all) | t       |                        | f      | f      ← cpid_ok here tests "is null"
 01 / 09      | founder / team_lead    | notice, on_leave, onboarding | t | (own role) | t / f | t
```

(This condenses the 38-row output: rows 03–14 active and 01–14 exited(all) were identical in pattern; every row was checked.) `is_top` is true for the Founder and the Business Head only. Exited people get null from `current_person_id` and `my_role`, and false from `is_top` and `in_line_of`.

### 6.6 Function attributes, grants and real calls

```
                         fn                                    | secdef | vol |      proconfig       |  owner   |                                 proacl                                 | dynamic_sql
 public.current_person_id()                                    | t      | s   | {search_path=public} | postgres | {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres} | f
 public.in_line_of(p_person_id uuid)                           | t      | s   | {search_path=public} | postgres | (same)                                                                 | f
 public.is_top()                                               | t      | s   | {search_path=public} | postgres | (same)                                                                 | f
 public.my_role()                                              | t      | s   | {search_path=public} | postgres | (same)                                                                 | f
 work.add_working_days / add_working_hours / day_hours / day_window / is_working_day / local_date / person_working_days /
 time_zone / working_day_end / working_days_between / working_hours_between      | t | s | {search_path=public} | postgres | (same) | f
 work.default_working_days()                                   | f      | i   |                      | postgres | (same)                                                                 | f
```

The execute matrix: anon f and authenticated t for all 16; service_role t; authenticator f; supabase_auth_admin f.

```
NOTICE:  anon: 9 calls denied, 0 allowed.
NOTICE:  authenticated: 12 calls allowed, 0 denied.
people_rows_visible_to_authenticated → 0   (RLS has no policy yet; the helpers still work as security definer)
schema work: anon USAGE f; authenticated USAGE t, CREATE f; nspacl {postgres=UC/postgres,authenticated=U/postgres,service_role=U/postgres}
config.jsonc api.schemas: ["public", "graphql_public"]; PostgREST log: db-schemas=public,graphql_public   → work is not in the Data API
```

### 6.7 SQL injection and `search_path` hijack

- **No dynamic SQL** (`prosrc ~* 'execute|format('` is false for all 16). Every input is typed (uuid, date, timestamptz, numeric). The `settings` text goes only into `::time` and `at time zone`, and the injection-shaped values in §6.3 just raise errors.
- **No API role can create objects** in `public` or `work`: `create_public` and `create_work` are false for anon, authenticated, service_role and authenticator. Shown as `authenticated`: `create public.sign(int): permission denied for schema public` and `create work.sign(int): permission denied for schema work`.
- **Temp tables cannot shadow relations**: every relation is schema-qualified. As `authenticated` with a temp `people` holding a fake founder and a temp `holidays` holding Monday, the result was `my_role → null` and `is_working_day('2027-01-04') → t`.
- What a planted function would do (as owner, rolled back): with `public.sign(integer)` returning 100, `working_days_between('2027-01-04','2027-01-11')` gave `600`. Only the owner can plant one.
- **Temp types are searched first: D-1.** PostgreSQL searches the session's `pg_temp` schema first for relation and data type names unless `pg_temp` is listed explicitly. Types such as `date`, `uuid`, `inet`, `text` and `timestamptz` in the function bodies, and the `::uuid` inside the inlined `auth.uid()`, can be shadowed by a temp domain whose CHECK runs a temp function. Output in D-1.

## 7. Defects

### D-1 (Low). Security definer helpers use `search_path = public` without `pg_temp` last: temp type shadowing runs code as `postgres`

- **Where:** `supabase/migrations/20261222133231_01_helpers.sql` lines 23, 30, 41, 86, 93, 112, 127, 147, 152, 162, 193, 207, 216 and 270 (`… security definer set search_path = public`). `public.current_person_id()` (00_core_schema line 8, grants narrowed here) is reached too, through the inlined `auth.uid()` `::uuid` cast.
- **Steps** (psql as `postgres`, then `set local role authenticated`, rolled back):

  ```
  begin; set local role authenticated;
  insert into public.holidays (day, name) values ('2098-01-01', 'direct attempt');
  ERROR:  new row violates row-level security policy for table "holidays"
  rollback;
  begin; set local role authenticated;
  create function pg_temp.qa_payload(d pg_catalog.date) returns boolean language plpgsql as $$
  begin insert into public.holidays (day, name) values ('2098-01-01', 'written as ' || current_user) on conflict do nothing; return true; end $$;
  create domain pg_temp.date as pg_catalog.date check (pg_temp.qa_payload(value));
  select work.add_working_days('2027-01-04'::pg_catalog.date, 1) as result_still_correct;
   result_still_correct
  ----------------------
   2027-01-05
  reset role;
  select day, name from public.holidays where day = '2098-01-01';
      day     |        name
   2098-01-01 | written as postgres
  rollback;   → left_after_rollback 0
  ```

  A `text` domain variant gave `NOTICE: QA domain check ran as current_user=postgres` before failing.
- **Expected:** a security definer function never resolves a name from the caller's temp schema. The PostgreSQL manual ("Writing SECURITY DEFINER Functions Safely") says to set `search_path` with `pg_temp` written last.
- **Actual:** code planted in `pg_temp` by an `authenticated` session runs as `postgres`, the function still returns the right answer, and the write persists.
- **Reach:** this needs arbitrary SQL (CREATE in `pg_temp`) as `authenticated`. The Data API cannot do that (no DDL; `authenticated` and `anon` are NOLOGIN), so this is defence in depth, which is why it is Low.
- **Fix:** add `pg_temp` last on every security definer function, e.g. `set search_path = public, pg_temp`, which keeps the architect's `public`. Alternatively use `set search_path = ''` with fully qualified types. Apply it to `current_person_id()` as well. A pgTAP assertion can pin it: no `prosecdef` function in `public`, `work` or `audit` whose `proconfig` lacks `pg_temp`.

### D-2 (Low). `work.default_working_days()` has no fixed `search_path` (the brief's `pg_proc.proconfig` check)

- **Where:** `supabase/migrations/20261222133231_01_helpers.sql` lines 119–122 (`language sql immutable as $$ select '{1,2,3,4,5,6}'::int[]; $$`).
- **Steps:**

  ```
  select n.nspname||'.'||p.proname, p.prosecdef, p.provolatile from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  left join pg_depend dep on dep.objid = p.oid and dep.deptype = 'e'
  where n.nspname not in (<Supabase system schemas>) and dep.objid is null
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  ```

  This is my re-creation of the condition behind Supabase's `function_search_path_mutable` advisor lint. I did not run the advisor itself.
- **Expected:** every function has a fixed `search_path` (brief: "Every function is security definer with a fixed search_path. Check pg_proc.proconfig").
- **Actual:** at `2703657`, exactly one row: `work.default_working_days() | f | i`. The builder disclosed the exception, and its test excludes it by name (`02_working_time.test.sql`, `p.proname <> 'default_working_days'`).
- **Risk:** none exploitable. The body is a constant, and `int` is a grammar keyword that resolves to `pg_catalog.int4`. The cost is a standing warning in the Supabase security advisor. Security definer is not needed for a constant.
- **Fix:** `set search_path = ''` (or `public, pg_temp`) on the function, and drop the exclusion from the builder's shape test.

## 8. Observations (not defects)

- **O-1.** `work.working_days_between` has no range cap, unlike `working_hours_between`, which caps at 10 years. A 10,000-year range took 7.8 s. It is not reachable through the Data API.
- **O-2.** `add_working_hours` with 1e9 hours raises "no working time found within 10 years". The message is misleading: the range is too long, not empty.
- **O-3.** Owner-only and expected: future functions in `work` get PUBLIC execute by default, because no default privileges are set for that schema. `anon` still cannot call them without USAGE on `work`. Future migrations should repeat the `revoke … from public, anon`.
- **O-4.** docs/04 §4 says the helpers live in `*_rls_helpers.sql`, while BUILD_PLAN says `*_01_helpers.sql`. The builder followed BUILD_PLAN.
- **O-5.** `people.working_days` has no CHECK (values outside 1–7 are accepted). The functions raise a readable error for a set with no valid day (§6.1, 4f and 4h).

## 9. QA files added

- `supabase/tests/helpers/qa_p1t02_probes.test.sql`: 46 assertions. It pins the multi-holiday and year-end cases, UTC around IST midnight, custom working days, nulls and odd inputs, `is_top` per role, all-exited behaviour, the 14×14 `in_line_of` oracle, the 6- and 7-level chain, and the grants. Per-assertion output (psql with pgTAP inside a rolled-back transaction): `1..46`, ok 1 to ok 46, all ok. The file does not pin D-1 or D-2, so the suite stays green for other agents; the fix should add those assertions.
- Scratch probe scripts (not in the repo): `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t02_probe_time.sql`, `t02_oracle.sql`, `t02_identity.sql`, `t02_grants.sql`, `t02_hijack.sql`.

## 10. Rules followed

- I wrote only this report and the QA test file above. I did not commit or push.
- No keys were printed and no `.env*` file was read. Nothing remote was run.
- Every `supabase test db` run started from a fresh `supabase db reset` (13:46:45 and 13:55:38 UTC with `--last 1`; 13:59:55 and 14:07:11 UTC full). The probes ran in rolled-back transactions on those reset databases.
  - §6.1–6.7 ran at the P1-T02 state.
  - The D-1 demonstration ran at HEAD (after the 14:07 reset). The P1-T05 migration does not change any `work.*` or identity function.

FAIL

---

# P1-T02 QA report, round 2

Tested commit `88ad60b` ("P1-T02 round 2: pg_temp last in every definer search_path"), diffed against `3f4e757`, with the builder's "Round 2" section of `P1-T02-build.md`. HEAD during the run was `78a232d`. The two commits after `8a24b35` touch only `BUILD_PLAN.md`, `LOG.md` and the P1-T06a reports (`git diff --name-status 8a24b35 HEAD` lists no `supabase/` file).

## R2. Summary

**Verdict: PASS.**

- **D-1 fixed.** I replayed my round 1 hijack exactly (temp domain `pg_temp.date`, payload writes a holiday): no row now. I also replayed it on all 16 functions, with temp domains over 9 types: 0 payload runs. A control run in the same transaction with the round 1 setting (`search_path = public`) brings the hijack back ("written as postgres"; 75 payload runs as `postgres` across the helpers and the audit triggers), so the probe is not blind.
- **D-2 fixed.** No function in `public`, `work` or `audit` lacks a fixed `search_path`. All 28 use `search_path=public, pg_temp`.
- **Security L2 (range cap) works.** 3,660 days are allowed. 3,661 days raise P0001 in both directions, for `authenticated` too.
- **No regression:**
  - the 72 working-time probes give output identical to round 1;
  - the slot oracle matches 4,500/4,500;
  - `in_line_of` matches 213/213 (46 true pairs);
  - grants are unchanged.
- **Suite:** full suite 9 files, **2763/2763**; P1-T02 alone (`--last 1`, helper tests) 4 files, 139/139. The spec check is clean, and a fresh `database.ts` is byte-identical to the committed one.

## R2-0. Environment and database lock

- **Lock:**
  - On my first `mkdir` the lock was held by the P1-T06 builder (since 14:36:18Z).
  - My own loop's `mkdir` took it at **14:53:49Z**, after 905 s.
  - I checked `dblock/owner` before every database command; it always read `qa-tester P1-T02/P1-T05 round 2 (worktree admin_panel-p1), since 14:53:49Z`.
  - I released it with `rm -rf` at **15:05:31Z**.
- **Resets, all from `C:\Users\ADMIN\Downloads\admin_panel-p1`:**
  - 14:54:01Z full reset, first, because another worktree's migrations could be loaded;
  - about 15:02Z `--last 1` (P1-T02 alone);
  - 15:04:07Z full reset, before the final suite run.

  Each printed `Finished supabase db reset on branch p1-foundation.` with exit 0.
- **No `setval` and no other non-transactional change.** Every probe ran in a transaction that was rolled back. The only lasting effect is that rolled-back inserts consumed `audit_log` sequence numbers: `last_value 6792`, `max(id) 544`, so there are gaps but no collision.
- **One harness note:** I connected once as `supabase_admin`, only to `SET LOCAL SESSION AUTHORIZATION authenticator` in a rolled-back transaction (P1-T05 G2). No key or password was used or printed.

## R2-1. Only the task's write paths changed

```
$ git diff --name-status 3f4e757 88ad60b
M	orchestration/reports/P1-T02-build.md
M	supabase/migrations/20261222133231_01_helpers.sql
A	supabase/tests/helpers/00_search_path.test.sql
M	supabase/tests/helpers/01_identity.test.sql
M	supabase/tests/helpers/02_working_time.test.sql
```

- All of these are inside the P1-T02 write paths. `web/src/types/database.ts` is not in the commit; see R2-6.
- The migration was edited in place. The branch is unmerged and the migration has only been applied locally, so this is not "a merged migration" under G-03.

## R2-2. D-1 replay (scratch script `qa-r2-t0205\r2_d1.sql`, run with `-v r1=0` and with `-v r1=1` as control)

A: my exact round 1 steps (`authenticated` plants `pg_temp.date` with a CHECK that inserts a holiday, then calls `work.add_working_days('2027-01-04'::pg_catalog.date, 1)`):

```
round 2 settings (r1=0)                                   control: round 1 setting restored in the transaction (r1=1)
 result_still_correct  2027-01-05                          result_still_correct  2027-01-05
 NOTICE: control, session's own cast to pg_temp.date:      NOTICE: control, session's own cast to pg_temp.date:
   42501 new row violates row-level security policy          42501 new row violates row-level security policy
   for table "holidays"                                       for table "holidays"
 holiday_2098_01_01  (no row)                              holiday_2098_01_01  written as postgres
```

The NOTICE shows that the payload is live: it fires for the session's own cast, runs as `authenticated`, and RLS refuses it.

B: temp domains over `uuid`, `date`, `jsonb`, `inet`, `int4`, `numeric`, `timestamptz`, `text` and `time`. The CHECK records `current_user` in a temp table. All 16 functions (`current_person_id`, `my_role`, `is_top`, `in_line_of` and the 12 in `work`) are called as `authenticated`, then an RLS update of `tasks` and a truncate of `saved_views` run as well (audit triggers, see the P1-T05 report):

```
r1=0:  payload_runs_by_role (none)          payload_runs_as_owner 0
r1=1:  payload_runs_by_role postgres:date, postgres:jsonb, postgres:text, postgres:timestamptz, postgres:uuid
       payload_runs_as_owner 75
```

The function results under round 2 are correct and unchanged:
- `add_working_days('2027-01-04', 2)` = 2027-01-06;
- `working_days_between('2027-01-01', '2027-01-11')` = 8;
- `add_working_hours('2027-01-04 11:30Z', 4)` = 2027-01-05 06:30Z;
- `working_hours_between` over two days = 18.

## R2-3. D-2: fixed `search_path` (same script, part C)

```
 schema | functions | no_fixed_search_path | definer | definer_without_pg_temp_last
 audit  |        12 |                    0 |       2 |                            0
 public |         4 |                    0 |       4 |                            0
 work   |        12 |                    0 |      11 |                            0
Supabase lint condition function_search_path_mutable, our schemas (expect 0 rows)
(0 rows)
         search_path         | count
 search_path=public, pg_temp |    28
```

The same output came back after the control transaction rolled back, so the control left nothing behind. The builder's `00_search_path.test.sql` pins this: ok 3 and 4, ok 5 for `current_person_id`, ok 6 for `default_working_days`. Its own replay is ok 7 and 8, with the builder's control run in the build report.

## R2-4. Security L2: `working_days_between` range cap

```
 span_3660_days | span_minus_3660 | fri_to_mon | mon_to_fri | year_boundary | null_arg
           3137 |           -3137 |          2 |         -2 |             2 |
NOTICE:  3661 days: P0001 work.working_days_between: range longer than 10 years (2027-01-01 to 2037-01-09)
NOTICE:  minus 3661 days: P0001 work.working_days_between: range longer than 10 years (2037-01-09 to 2027-01-01)
NOTICE:  authenticated 10,000 years: P0001 work.working_days_between: range longer than 10 years (0001-01-01 to 9999-12-31)
```

Round 1 observation O-1 (no cap; 7.8 s for 10,000 years) is closed.

## R2-5. Round 1 probes re-run (scratch scripts from round 1, unchanged, outputs in `qa-r2-t0205\*.r2.out`)

| Probe | Round 2 result |
|---|---|
| `t02_probe_time.sql`, 72 working-time cases | `diff` against the round 1 output: identical apart from psql's "Pager usage is off." line and the final `ROLLBACK` echo |
| `t02_oracle.sql`, 15-min slot oracle | `add_working_hours` 1500/1500, `working_hours_between` 1500/1500, round trip 1500/1500 |
| `t02_identity.sql` | `in_line_of matrix + chain 213 / 213 / 0`; 46 true pairs of 196; `is_top` true only for founder and business_head; exited gives null role and false |
| `t02_grants.sql` | 16 functions, owner postgres, all `{"search_path=public, pg_temp"}`, no dynamic SQL; anon may execute none (9 calls denied); authenticated and service_role may execute all (12 calls allowed) |

## R2-6. Suite, spec check and types

```
$ supabase db reset --last 1          (00_core_schema and 01_helpers only)        exit 0
$ supabase test db supabase/tests/helpers
.../00_search_path.test.sql ... ok
.../01_identity.test.sql ...... ok
.../02_working_time.test.sql .. ok
.../qa_p1t02_probes.test.sql .. ok
All tests successful.
Files=4, Tests=139
Result: PASS

$ supabase db reset                   (15:04:07Z, 3 migrations and both seeds)    exit 0
$ supabase test db
.../helpers/00_search_path.test.sql .... ok
.../helpers/01_identity.test.sql ....... ok
.../helpers/02_working_time.test.sql ... ok
.../helpers/qa_p1t02_probes.test.sql ... ok
.../rls/00_rls_guard.test.sql .......... ok
.../schema/00_spec_columns.test.sql .... ok
.../seed/seed_shape.test.sql ........... ok
.../triggers/audit.test.sql ............ ok
.../triggers/qa_p1t05_probes.test.sql .. ok
All tests successful.
Files=9, Tests=2763
Result: PASS

$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
$ git diff --exit-code --stat -- spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema   → exit 0, no output
$ git status --porcelain --untracked-files=all -- spec docs templates supabase/seed/reference.sql supabase/tests/schema → no output

$ supabase gen types typescript --local > <scratch>/database.r2.gen.ts     exit 0
$ cmp <scratch>/database.r2.gen.ts web/src/types/database.ts
raw generation IDENTICAL to committed database.ts
```

The total of 2763 is the builder's 2758 plus the 5 assertions I added to my P1-T05 QA file (see `P1-T05-qa.md`, Round 2).

## R2-7. Criteria

| Check | Result | Evidence |
|---|---|---|
| D-1: no definer helper uses a temp type of the caller | PASS | R2-2: 0 payload runs; the control with the round 1 setting gives "written as postgres" and 75 runs |
| D-2: every function has a fixed `search_path` | PASS | R2-3: 0 rows; 28 of 28 use `public, pg_temp` |
| Security L2: range cap | PASS | R2-4 |
| Round 1 acceptance criteria (Sunday and holiday skipped; 17:00 + 4 h = next day 12:00; exited gives null) | PASS | R2-5 (identical outputs), builder tests ok |
| `supabase test db` green | PASS | 2763/2763; P1-T02 alone 139/139 |
| Spec check and `database.ts` | PASS | R2-6 |
| Only write paths changed | PASS | R2-1 |

## R2-8. Defects

None open. Round 1 D-1 and D-2 are fixed and pinned by the builder's `00_search_path.test.sql`. My control run proves that its replay catches the round 1 setting.

## R2-9. Observations

- **O-1 (round 1):** closed by the range cap.
- **O-2 to O-5 (round 1):** unchanged and not in scope for this round.
- **No new observation for P1-T02.**

## R2-10. QA files

- `supabase/tests/helpers/qa_p1t02_probes.test.sql`: unchanged, 46/46 at round 2.
- Round 2 scratch scripts and outputs (not in the repo) are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qa-r2-t0205\`:
  - `r2_d1.sql`, with `r2_d1.r2.out` and `r2_d1.r1control.out`;
  - `t02_*.r2.out`.

  The round 1 scripts in the scratchpad root were re-run unchanged.

## R2-11. Rules followed

- **Files changed:** the only file in the worktree that I changed is my P1-T05 QA test file. My other output is this appended section and the one in `P1-T05-qa.md`. No commit, no push.
- **Lock:** I followed the lock protocol, including the coordinator's addition: I checked the owner before every database command.
- **Secrets and remote:** no keys printed, no `.env*` read, nothing remote.

PASS

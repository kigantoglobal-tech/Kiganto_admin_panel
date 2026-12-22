# P1-T06r QA report, round 1

QA: qa-tester. Date: 2026-12-23 (database work 20:41 to 22:02 UTC on 2026-12-22). Branch `p1-t06r`, code tested at `9088916`. HEAD is now `153cea2`, which adds only `orchestration/reports/P1-T06r-security.md`, so `supabase/` and `web/` are identical to what I tested. I did not read the security report before writing this one.

My expectations were written to the scratchpad before I read the build report (`qa-p1t06r/expectations.txt`). Every probe, script, mutant and benchmark below is my own. I did not run the builder's scripts.

Lock periods (dblock.sh, one token each):

| # | Held (UTC) | What |
|---|---|---|
| 1 | 20:41:13 to 20:50:20 | reset from p1-t06r, full suite, SQL probe, API flows, timing |
| 2 | 20:50:27 to 20:57:04 | mutation run 1 (base was my reset plus API-run residue, see the incident note); reset; baseline suite |
| 3 | 21:12:52 to 21:17:28 | mutation run 2: **invalid, discarded** (see the incident note) |
| 4 | 21:49:18 to 21:55:21 | clean mutation pass: reset from p1-t06r first, base fingerprint checked, baseline suite, 13 mutants |
| 5 | 21:57:42 to 22:01:46 | stop and start from p1-t06r, db reset, CI-like e2e; then stop, start and db reset from admin_panel-p1, auth health 200, release |

Scratch evidence is in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qa-p1t06r\`: `probe.sql` and `probe_out.txt`, `api_qa.mjs` and `api_out.txt`, `bench.sql` and `bench_out.txt`, `mut\*.sql`, `mutrun.sh` and `mut_summary.txt`, `e2e_out.txt`, `suite1.txt`, `suite2.txt`.

## 1. Write paths (G-01)

```
$ git diff --name-only e1a5f6f 9088916
orchestration/reports/P1-T06r-build.md
supabase/migrations/20261222195930_13b_session_check.sql
supabase/tests/auth/session_check.test.sql
```
These are only the task's paths and the report. `13_auth_hook.sql` is untouched. There is no spec change and no web change.

## 2. Full check (BUILD_PLAN rule 7)

**Clean reset from p1-t06r, then the suite** (period 1):
```
Applying migration 20261222173754_05b_hardening.sql...
Applying migration 20261222195930_13b_session_check.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Finished supabase db reset on branch p1-t06r.
auth/auth_hook.test.sql ............ ok
auth/session_check.test.sql ........ ok
helpers/00_search_path.test.sql .... ok
... (all 19 files ok)
triggers/qa_p1t05_probes.test.sql .. ok
Files=19, Tests=3335, 17 wallclock secs
Result: PASS
```
I got the same result again after the reset in period 2 and as the baseline of period 4: `Files=19 Tests=3335 Result: PASS`.

**Existing tests that set request.jwt.claims without a session_id.** The 13 other files that set `request.jwt.claims` build their claims as `{"sub": ..., "role": "authenticated"}` (no session_id). `session_id` occurs in tests only in `session_check.test.sql` and, as a `refresh_tokens` column, in `auth_hook.test.sql`. All 18 of those other files pass unchanged.

**Web** (scratch copy made with `git archive 9088916 web spec/schema.json supabase`, then `pnpm install --offline --frozen-lockfile`):
```
typecheck: ✓ Types generated successfully   typecheck exit=0
test:      Test Files  20 passed (20)   Tests  411 passed (411)   test exit=0
lint:      eslint   lint exit=0
format:    All matched files use Prettier code style!
build:     next build ran as the e2e web server (CI=1), see §9
```
**Spec regeneration.** I ran `python spec/spec.py` in a full `git archive 9088916` copy and diffed it against a second, untouched copy:
```
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
spec diff lines: 0
```

## 3. The database, case by case (my probe, rolled back)

Fixtures:
- The AM (08), the founder (01) and the employee (10) are each linked to a fresh auth user. The auth ids deliberately differ from the person ids.
- Sessions are made directly in `auth.sessions`.
- `see()` runs as `authenticated` and reports `current_person_id()`, `me()`, `my_role()` and the brand and people counts.
- With the full scan, it also counts the rows visible in **every** relation in `public` that `authenticated` may select from (tables and views).

```
A1 AM no session_id     : person=…08 me=…08 role=account_manager brands=4 people=14 visible_relations=8 visible_rows=80
A2 AM live am1          : person=…08 me=…08 role=account_manager brands=4 people=14 visible_relations=8 visible_rows=80
A2 vis map: {"brands": 4, "people": 14, "services": 23, "departments": 14, "brand_members": 9, "opportunities": 5, "business_units": 6, "opportunities_public": 5}
A4 F live f1            : person=…01 me=…01 role=founder brands=6 people=14 visible_relations=10 visible_rows=96
A5 F no session_id      : person=…01 me=…01 role=founder brands=6 people=14 visible_relations=10 visible_rows=96
A6 AM live UPPERCASE id : person=…08 … brands=4 people=14
B1 unlinked user + live session: person=null me=null role=null brands=0 people=0 visible_relations=0 visible_rows=0
B2 no claims at all            : person=null me=null role=null brands=0 people=0 visible_relations=0 visible_rows=0
=== sign-out of this device (delete am1)
C1 AM dead am1          : person=null me=null role=null brands=0 people=0 visible_relations=0 visible_rows=0
C1 vis map: {}
C2 AM other device am2  : person=…08 me=…08 role=account_manager brands=4 people=14
=== not_after
D1 not_after past       : person=null me=null role=null brands=0 people=0
D2 not_after = now()    : person=null me=null role=null brands=0 people=0
D3 not_after future     : person=…08 me=…08 role=account_manager brands=4 people=14
=== another user's session
E1 AM sub + F session   : person=null …    E2 F sub + AM session : person=null …
E3 AM sub + unknown id  : person=null …    E4 AM sub + emp session: person=null …
=== malformed session_id (all null)
F1 json null, F2 "", F3 123, F4 true, F5 {}, F6 [live id], F7 "junk", F8 " ", F9 "<live id> ",
F10 zero uuid, F11 "x' or 1=1 --", F12 1.5, F13 {"id": live id}   -> every one: person=null me=null role=null brands=0 people=0
=== claims shapes
G1 sub only, no session_id, am1 dead: person=…08 … brands=4   (as today)
G2 claims "[]" / G3 claims "\"session_id\"" / G4 claims ["session_id"] / G5 no sub, live session: person=null …
=== sign out everywhere (delete all AM sessions)
H1 AM am2 after global  : person=null …   H2 AM am_fut after global: person=null …
H3 F f1 untouched       : person=…01 me=…01 role=founder brands=6 people=14
```
What this shows:
- A live session reads exactly as a token without session_id does, in all 8 or 10 visible relations and their row counts.
- A dead session sees **nothing in any public relation**, the same as the no-person baseline. So no policy or view reaches data without going through `current_person_id()`.

**Helpers called directly**, and a write, by the founder with a live session versus a deleted one:
```
founder LIVE session : my_unit_ids=1 my_department_ids=1 is_top=true in_line_of(emp)=true can_see_person(emp)=true can_see_brand(b1)=true can_edit_brand(b1)=true …
founder DEAD session : my_unit_ids=0 my_department_ids=0 is_top=false in_line_of(emp)=false can_see_person(emp)=false can_see_brand(b1)=false can_edit_brand(b1)=false …
dead founder: update public.brands set notes = notes where true;  ->  UPDATE 0
```
`K1 storage/realtime policies: none`: there are no Storage or Realtime policies on this branch that could bypass the check.

## 4. Through the API, end to end (`api_qa.mjs`)

Method:
- Fictional seed accounts are used, signed in through the local test path: `POST /auth/v1/signup`, then the password grant.
- A verified Google identity is added with psql, as the F1 e2e does, so the linking trigger links the person.
- The script prints no keys, tokens or passwords.
- Afterwards the person is unlinked and the account deleted.

```
   478 ms POST /auth/v1/signup asha.test -> 200
   994 ms linked by the trigger: true
  1262 ms token A: session_id present=true sub=user:true exp_in=3600 s; sessions A/B/C distinct=true
  1974 ms A before sign-out: brands=6 … business_units=6 departments=14 … | me(200)=a0000000-0000-4000-8000-000000000001 | my_role(200)="founder"
  2011 ms refresh A -> 200; same session_id=true
  2250 ms POST /auth/v1/logout?scope=local with A -> 204; session A rows now 0
  2303 ms A after local sign-out (same token): brands=0 … business_units=0 departments=0 … | me(200)=null | my_role(200)=null
  2303 ms   ...read finished 198 ms after the logout response
  2351 ms A2 after local sign-out (refreshed token, same session): brands=0 … | me(200)=null | my_role(200)=null
  2450 ms B after A's local sign-out (other device): brands=6 … | me(200)=…001 | my_role(200)="founder"
  2455 ms GET /auth/v1/user with A -> 403 session_not_found
  2459 ms refresh with A's refresh token after sign-out -> 400 refresh_token_not_found
  2626 ms POST /auth/v1/logout?scope=global with B -> 204; sessions of the user now 0
  2675 ms B after global sign-out: brands=0 … | me(200)=null | my_role(200)=null
  2796 ms C after global sign-out (another session of the same user): brands=0 … | me(200)=null | my_role(200)=null
  2796 ms   ...reads finished 321 ms after the global logout response
  3169 ms D new sign-in after global sign-out: brands=6 … | me(200)=…001
  3286 ms POST /auth/v1/logout?scope=others with D -> 204
  3354 ms D after scope=others (caller): brands=6 … | me(200)=…001
  3409 ms E after scope=others (other session): brands=0 … | me(200)=null
  3905 ms cleanup asha.test: people.auth_user_id=null, auth users left=0
  3943 ms D after the account is removed: brands=0 … | me(200)=null
```
(`people`, `opportunities` and `contracts` answer `select=*` with 403 both before and after, because of their column grants. `brands`, `business_units`, `departments` and the RPCs carry the evidence. §3 covers every relation in SQL.)

## 5. revoke_exited_sessions() and the exit flow

API run, with the employee Jai (seed 10):
```
  5040 ms J1 employee before exit: brands=3 … | me(200)=…010 | my_role(200)="employee"
  5416 ms HR: exit_on = yesterday (IST); sessions of the user now 0
  5454 ms J1 after exit_on passed: brands=0 … | me(200)=null
  5650 ms J1 after access returns (exit_on cleared): brands=0 … | me(200)=null
  6198 ms J2 sign-in while exit_on passed: session row 1
  6279 ms J2 (exit_on passed, session present): brands=0 … | me(200)=null
  6616 ms revoke_exited_sessions(): a0000000-0000-4000-8000-000000000010:1; J2 rows 0
  6821 ms J2 after exit_on moved forward: brands=0 … | me(200)=null
  7026 ms J3 new sign-in after access returns: brands=3 … | me(200)=…010
  7509 ms status exited: banned=true sessions=0
  7546 ms J3 after status exited: brands=0 … | me(200)=null
  7550 ms password grant while banned -> 400 user_banned
  7771 ms J3 after re-hire and unban: brands=0 … | me(200)=null
  7928 ms J4 new sign-in after re-hire: brands=3 … | me(200)=…010
  8579 ms cleanup jai.test: people.auth_user_id=null, auth users left=0
```
The same flow in SQL (probe §8):
```
I2 emp e1 after exit_on: null …   I3 after access back: null …   I4 no session_id (control): …010
I6 sweep: a0000000-0000-4000-8000-000000000010:1   I7 sweep again (idempotent): none
I8 emp e2 after exit_on moved forward: null …   I9 new sign-in e3: …010
I10 banned: true sessions: 0   I11 emp e3 after re-hire: null …
```
An exited person's token is dead and stays dead after access returns. Only a new sign-in reads again.

## 6. Shape and grants of current_person_id()

```
J1 acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres} definer=true vol=s config={"search_path=public, pg_temp"} owner=postgres lang=plpgsql args= returns=uuid
J2 can_execute anon=false authenticated=true service_role=true supabase_auth_admin=false authenticator=false supabase_storage_admin=false supabase_realtime_admin=false pgbouncer=false
J3 acl entries: postgres:EXECUTE by postgres, authenticated:EXECUTE by postgres, service_role:EXECUTE by postgres
```
These are the same as `13_auth_hook` left them: owner postgres, security definer, stable, plpgsql, `search_path = public, pg_temp`. The latest migration row is `20261222195930 13b_session_check`. The check's query plan is `Index Scan using sessions_pkey on sessions s / Index Cond: (id = …) / Filter: ((user_id = …) AND ((not_after IS NULL) OR (not_after > now())))` with 5,001 sessions in the table.

## 7. Mutation check (period 4: reset from p1-t06r, base fingerprint `f3d82e6b…` checked, baseline 3335 PASS)

Each mutant replaces only `public.current_person_id()`. The whole suite is then run, and the migration's own body is put back. The fingerprint was checked after every restore: `restored OK` 13 out of 13 times.

| Mutant | Change | Suite | Caught by (session_check.test.sql) |
|---|---|---|---|
| M1 | drop `s.user_id = v_user` | FAIL | 22-23 |
| M2 | drop the not_after condition | FAIL | 19-20 |
| M3 | malformed session_id treated as absent | FAIL | 27-30 |
| M4 | skip the session check entirely | FAIL | 3, 11-13, 16-17, 19-20, 22-24, 27-30, 38-39 |
| M5a | wrong column: `s.user_id = session_id` instead of `s.id` | FAIL | 3, 7-9, 14-15, 18, 21, 25, 33, 40 |
| M5b | wrong column: `refreshed_at` instead of `not_after` | FAIL | 19-20 |
| M5c | wrong column: user match against the person id instead of the auth uid | FAIL | 7-9, 14-15, 18, 21, 25, 33, 40 |
| M6 | drop the id match (any live session of the user counts) | FAIL | 3, 11-13, 19-20, 22-24 |
| M7 | `not_after >= now()` (boundary) | FAIL | 20 |
| M8 | null not_after treated as expired | FAIL | 7-9, 14-15, 18, 25, 33, 40 |
| M9 | JSON null session_id treated as absent | FAIL | 29 |
| M10 | drop the `jsonb_typeof = 'string'` test (keep pg_input_is_valid) | **PASS (survives)** | none; see note N-1 |
| M11 | read key `sid` instead of `session_id` | FAIL | 3, 11-13, 16-17, 19-20, 22-24, 27-30, 38-39 |

12 of 13 are caught, including all 5 asked for (user match, not_after, malformed as absent, skip, wrong column). In every caught mutant, the only failing file is `session_check.test.sql`.

## 8. Performance (rolled back; 5,001 sessions in auth.sessions; 50,000 calls a run, alternating old and new bodies in one transaction)

```
OLD  with session_id   r1 141.64 us/call   r2 137.08   r3 144.36
OLD  no session_id     r1 134.42           r2 140.16   r3 135.61
NEW  with session_id   r1 143.80           r2 141.97   r3 142.94
NEW  no session_id     r1 122.95           r2 118.39   r3 120.32
RLS reads as the AM, 2000 x (count brands + count opportunities):
OLD 32783.2 / 33562.9 us per iteration    NEW 35486.0 / 33659.2 us per iteration
```
Against the old function, the new one with a session_id averages +1.9 µs a call (about 1%, within run-to-run noise). The session lookup itself costs about 22 µs over the new function's no-session path. Part of that is won back because `auth.uid()` is now read once into a variable. At the RLS level the difference is within noise (old 32.8 and 33.6 ms, new 35.5 and 33.7 ms). The AM's 33 ms for two counts is the existing access-check cost (P1-T04p), not this task's.

## 9. e2e, CI-like, on a freshly reset database (period 5)

- `supabase stop` and `supabase start` from p1-t06r, then `supabase db reset`: 13b applied, `auth health 200`.
- Run from the scratch copy with `CI=1` and `KIGANTO_TEST_SIGN_IN=on`, a fresh `E2E_TEST_PASSWORD`, `E2E_DATABASE_URL` local, and `E2E_PSQL` through `docker exec`. Webserver: `next build` then `next start`.
```
Running 28 tests using 2 workers
  ✓  11 … f1-sign-in.spec.ts:156:5 › the test sign-in › where it is switched on › signs a test account in and goes to the deep link (1.5s)
  ✓  18 … f1-sign-in.spec.ts:375:3 › an exited person › loses access within one minute (2.2s)
  ✓  19 … f1-sign-in.spec.ts:484:3 › a person whose exit_on has passed › loses access after the last working day and gets it back when exit_on moves (3.8s)
  ✓  25 … smoke.spec.ts:137:1 › the sign-out form works from a page of the app (438ms)
  -  10 … f1-sign-in.spec.ts:143:3 › the test sign-in › is a 404 page where it is switched off
  … (every other test ✓)
  1 skipped
  27 passed (38.8s)
e2e exit=0
```
The F1 sign-in e2e passes in full, and nothing was flaky or retried. The one skip is the switched-off case, which skips when the test sign-in is on. That is the same 27 + 1 as P1-T06.

**Restore.** I then ran `supabase stop`, `supabase start` and `supabase db reset` from admin_panel-p1 (`Finished supabase db reset on branch p1-foundation`, last migration 05b), got `auth health 200`, and released the lock at 22:01:46Z.

## 10. Acceptance criteria

| Criterion | Verdict and my evidence |
|---|---|
| After sign-out (session row gone), the old access token reads nothing through RLS and me() returns null, within the same second, through SQL | Met. §3 C1: 0 rows in every public relation, me null. |
| … through the API | Met. §4: logout 204, then the same unexpired token reads 0 rows and gets `me` null **198 ms** later. The refreshed token of the same session is also dead. |
| … after revoke-sessions | Met. §5: the sweep ends the session, and the old token is dead even after exit_on moves forward or the person is re-hired. The exit trigger path behaves the same. Sign-out everywhere: §4 (global, 321 ms) and §3 H1-H2. |
| A token with a live session is unaffected | Met. §3 A1 = A2, A4 = A5 in every relation. §4: another device after a local sign-out, and the caller after scope=others. |
| Tokens without session_id behave as today | Met. §3 A1, G1, I4. The 18 other test files pass unchanged (§2). |
| The check is a primary-key lookup | Met. §6 plan: `Index Scan using sessions_pkey`. Mutants M5a and M6 are caught (test 3 also pins the scan). |
| The full suite stays green | Met. 19 files and 3335 tests, PASS, on clean resets three times. |
| The shell (P1-T08 requireMe) sends such a caller away | Met by composition only. requireMe is not on this branch. Read-only check of `admin_panel-p1-t08/web/src/lib/auth/require-me.ts`: it redirects whenever `getMe()` is null, and `getMe()` reads `rpc/me`, which §4 shows is null for a signed-out token. P1-T08 QA should confirm this end to end after the merge. |
| LOG records that the 1-hour gap from P1-T06 is closed | Not yet: LOG.md is the orchestrator's file and is outside this task's write paths. To be added at merge. |
| Fail-closed rule for a malformed session_id | Met. §3 F1-F13 all return nothing. Caught mutants M3 and M9 pin it. |
| Grants, owner, definer and search_path unchanged | Met. §6. |

## 11. Defects

None.

## 12. Notes (not defects)

- **N-1 (Info)**: mutant M10 survives. Dropping the `jsonb_typeof(...) = 'string'` test changes behaviour only for a session id made of 32 decimal digits and sent as a JSON number. `pg_input_is_valid` accepts that number's text as a uuid. Only the JWT secret can mint such a token, and Supabase Auth's session ids are random v4 uuids. So the type test is defence in depth that no test pins. A test is optional.
- **N-2 (Low, for P1-T09, not this branch)**: the unmerged P1-T09 policy `attachments_bucket_select` on `storage.objects` (`20261222185354_07_threads.sql` around line 1708) admits `owner_id = (select auth.uid())::text` directly. A signed-out or exited uploader's still-unexpired token would keep reading their own uploaded files through Storage, because that branch bypasses `current_person_id()` and therefore this session check and the access rule. Suggest routing it through `current_person_id()` (for example `owner_id = auth.uid()::text and current_person_id() is not null`) when P1-T09 is reviewed.
- **N-3 (Info)**: duplicate `session_id` keys in the claims resolve to the last one (jsonb rules; probe G6 and G7). PostgREST hands over the claims it verified, so this is consistent, and only the secret holder can mint such a token.
- **N-4 (Info)**: no other in-flight migration (P1-T04, P1-T08, P1-T09, P1-T05b, P1-T03 worktrees) redefines `current_person_id()` or sorts after `20261222195930`, so a merge does not silently drop the check. Any later task that re-creates the function must keep it, and test 3 and the 41 tests here will catch a regression.

## 13. Incident (my own, database lock)

- **Residue.** My period-1 API run, by design, committed `people.first_sign_in_at` and `sign_in` audit rows for the seed people Asha (01) and Jai (10). It cleaned up the accounts and links but not those rows. Mutation run 1 (period 2) therefore also failed `auth_hook.test.sql` 82, 83 and 86 in every run. I reset at 20:56. Run 1 is not used as evidence.
- **Invalid run.** In period 3 (21:12:52 to 21:17:28), my mutation script did not reset first. Another holder had reset the database from its own worktree between 20:57 and 21:12, so the 13 mutants ran against a foreign base (fingerprint `32662614…`, not the 13b body). At the end, my restore step left `public.current_person_id()` with the **p1-t06r 13b body** on that database. I did not restore the previous holder's body. I released at 21:17:28, and `qa-tester P1-T08 round 2` took the lock at 21:17:29.
  - If that holder tested without resetting first, its database had the 13b function. The only effect is that tokens whose session row is gone read nothing; live sessions are unaffected.
  - Run 2 is discarded. I fixed the runner (it now resets from p1-t06r and aborts unless the base fingerprint is the 13b body) and redid the pass cleanly in period 4.
  - The stack was last restored from admin_panel-p1 (period 5).

## Verdict

Every criterion that can be checked on this branch is met with my own evidence, and there are no defects. Still open, but not caused by the build: the end-to-end shell redirect, to be confirmed after P1-T08 merges, and the LOG.md line for the orchestrator. Notes N-1 to N-4 and the incident are for the orchestrator.

PASS

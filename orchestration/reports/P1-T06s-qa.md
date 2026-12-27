# P1-T06s QA report, round 1

QA: qa-tester. Date: 2026-12-23 (database work 22:31 to 22:57 UTC on 2026-12-22). Branch `p1-t06s`, code tested at `78bb3b1` (from `p1-foundation` `332975f`). The worktree was clean at that commit.

I wrote my expectations to the scratchpad before I read the build report (`qa-p1t06s/expectations.txt`). Every probe, script, mutant and benchmark below is my own. I did not run the builder's scripts.

Lock periods (dblock.sh, one token each; every database and API command went through `dblock.sh run`):

| # | Held (UTC) | What |
|---|---|---|
| 1 | 22:31:52 to 22:40:07 | reset from p1-t06s, body check, full suite, shape, SQL probe, benchmark, API flows, reset again (removes the API run's sign-in residue) |
| 2 | 22:50:06 to 22:57:06 | reset from p1-t06s, body check, baseline suite, 14 mutants on the full suite, 2 more on ban_check only, plan check after ANALYZE |

- Body check: `md5(prosrc)` of `public.current_person_id()` against the body in `13c_ban_check.sql`, which is `159d95b2…`. It matched after each reset and after each mutant was restored, and it was the value I left: `final md5=159d95b237414c800ae8744be455af05`.
- I left the database reset from p1-t06s, with every migration through 13c and the seed, and no auth users.
- I did not stop or start the stack.

Scratch evidence is in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qa-p1t06s\`:
- `probe.sql` and `probe_out.txt`;
- `shape.sql`;
- `api_qa.mjs` and `api_out.txt`;
- `bench.sql` and `bench_out.txt`;
- `scandbg2.sql` and `scandbg2_out.txt`;
- `mut\`, `mut2\`, `period2.sh`, `mut_summary.txt` and `mut_out\*.txt`;
- `suite1.txt`, `reset1.txt`, `reset1b.txt` and `reset2.txt`;
- `web_typecheck.txt`, `web_test.txt` and `web_lint.txt`.

## 1. Write paths (G-01)

```
$ git diff --name-only 332975f 78bb3b1
orchestration/reports/P1-T06s-build.md
supabase/migrations/20261222220622_13c_ban_check.sql
supabase/tests/auth/ban_check.test.sql
```
These are only the task's two paths and the build report.
- No merged migration was edited.
- No spec change and no `web/` change: `git diff --stat 332975f 78bb3b1 -- web spec` is empty.
- The function body differs from 13b only by the ban clause and comments. The grants block is identical except for its comment line (`diff` of the two `create or replace` statements and grant blocks).

## 2. Full check (BUILD_PLAN rule 7)

**Clean reset from p1-t06s, then the suite** (period 1):
```
Applying migration 20261222195930_13b_session_check.sql...
Applying migration 20261222220622_13c_ban_check.sql...
Finished supabase db reset on branch p1-t06s.
body md5=159d95b237414c800ae8744be455af05 IS-13c
auth/auth_hook.test.sql ............ ok
auth/ban_check.test.sql ............ ok
auth/session_check.test.sql ........ ok
helpers/00_search_path.test.sql .... ok
... (all 20 files ok)
triggers/qa_p1t05_probes.test.sql .. ok
Files=20, Tests=3364, 16 wallclock secs
Result: PASS
```
Again after the reset in period 2: `BASELINE | Files=20, Tests=3364 | Result: PASS`. P1-T06r's `session_check.test.sql` (41 tests) passes both times.

**Web.** Scratch copy from `git archive 78bb3b1 web spec/schema.json supabase`, then `pnpm install --offline --frozen-lockfile` (`install exit=0`):
```
typecheck: ✓ Types generated successfully      typecheck exit=0
test:      Test Files  20 passed (20)   Tests  411 passed (411)   test exit=0
lint:      eslint                             lint exit=0
```
I skipped e2e because nothing in `web/` changed. The function's signature and return type are unchanged (§6), so the generated types cannot change either.

**Spec regeneration.** I ran `python spec/spec.py` in a full `git archive 78bb3b1` copy and diffed it against a second, untouched copy:
```
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
diff lines: 0
```

## 3. The database, case by case (`probe.sql`, one transaction, rolled back)

Fixtures:
- The AM (08), the founder (01) and Jai (10) are each linked to a fresh `auth.users` row whose id differs from the person id. Sessions are made in `auth.sessions`.
- With `full`, `see()` counts the rows visible as `authenticated` in **every** relation in `public` that `authenticated` may select from: 120 relations.

Below, `nothing` means `person=null me=null me_is_null=t role=null brands=0 people=0`. Where a full scan ran, it also means `visible=0 rows=0 errors=0` across all 120 relations.

```
A1 AM live am1         : person=008 me=008 role=account_manager brands=4 people=14 | relations=120 visible=8 rows=80 errors=0
A2 AM no session_id    : (same as A1)
A3 AM legacy claim.sub : (same as A1)
A4 F live f1           : person=001 me=001 role=founder brands=6 people=14 | relations=120 visible=10 rows=96 errors=0
A5 F helpers           : is_top=t units=1 depts=1 in_line_of(emp)=t can_see_person(emp)=t can_see_brand=t can_edit_brand=t fees=t contacts=t | update brands rows=6
=== B. AM banned 24h (banned_until = now() + 24 h, as ban_duration "24h" writes it)
B0 AM sessions kept    : 2
B1 AM live am1         : nothing (full scan: 0 of 120 relations)
B2 AM no session_id    : nothing (full scan)
B3 AM legacy claim.sub : nothing (full scan)       (request.jwt.claims empty, request.jwt.claim.sub set)
B4 AM other device am2 : nothing
B5 F live f1 (untouched): same_as_A4=true
=== C. banned_until values (AM, live am1)
now() + 1 microsecond, + 1 second, + 1 minute, + 876000 hours, 'infinity'   -> nothing
now(), now() - 1 microsecond, - 1 second, - 100 years, '-infinity', null   -> AS BEFORE (identical to A1)
=== D. founder banned
D1 F live f1           : nothing (full scan)
D2 F helpers           : is_top=f units=0 depts=0 in_line_of(emp)=f can_see_person(emp)=f can_see_brand=f can_edit_brand=f manages_brand=f fees=f contacts=f delegated=f | update brands rows=0
D3 AM (unbanned) live  : same_as_A1=true
D4 F after lift        : same_as_A4=true
=== E. sub with no auth.users row (AM linked to a fictional auth id)
E1 no auth row, no sid : person=008 me=008 role=account_manager brands=4 people=14 | visible=8 rows=80   (as before)
E2 no auth row, random sid / E3 another user's live session : nothing (13b)
=== F. 13b still holds (AM unbanned)
F1 dead session        : nothing (full scan)     F2 not_after passed : nothing     F3 not_after = now() : nothing
F4 not_after future    : person=008 ... brands=4
F5 AM sub + F session  : nothing                 F6 AM sub + unknown id : nothing
F7 malformed session_id: null, "", 123, true, {}, [id], "junk", " ", "id ", zero uuid, "x' or 1=1 --", 1.5, {"id": id} -> nothing (all 13)
   upper-case live id  : person=008 (a valid uuid, as in P1-T06r)
F8 banned + dead session / banned + other user's session / banned + not_after future : nothing
   unbanned + not_after future : person=008
```
What this shows:
- A future ban gives nothing, and `me()` is SQL null rather than an empty object.
  - This holds with a session_id, without one, and with only the legacy `request.jwt.claim.sub`.
  - It holds in every readable relation and for every helper, and an update touches 0 rows.
- The boundary matches Supabase Auth's "banned while now < banned_until". `banned_until = now()` is not banned, and `now() + 1 µs` is banned.
- An expired ban, a lifted ban, no ban, and a sub with no `auth.users` row all read exactly as before.
- Another user's ban touches no one else.
- Every P1-T06r case (dead session, passed or equal not_after, another user's session, 13 malformed ids) still gives nothing.

## 4. Through the API (`api_qa.mjs`)

Method:
- I used the fictional seed AM `harish.test@kigantoglobal.test` through the local test path: `POST /auth/v1/signup`, a verified Google identity added with psql (as the F1 e2e does) so the link trigger links the person, then the password grant.
- I banned and unbanned with `PUT /auth/v1/admin/users/{id}`, using the service key from `supabase status -o json`.
- No key, token or password is printed.
- Afterwards the person is unlinked and the account removed with `DELETE /auth/v1/admin/users/{id}`.

```
   502 ms POST /auth/v1/signup harish.test (AM) -> 200
  1018 ms harish.test (AM) linked by the trigger: true
  1212 ms token A: status 200 session_id present=true sub is user=true exp_in=3600 s; second session B distinct=true
  1372 ms A before the ban: brands=4 business_units=6 departments=14 services=23 brand_members=9 | me(200)=person …008 my_role(200)="account_manager" current_person_id(200)=…008 is_top(200)=false
  1536 ms PUT /auth/v1/admin/users/{id} {"ban_duration":"24h"} -> 200; banned now / sessions: true sessions=3
  1604 ms A banned (same token): brands=0 business_units=0 departments=0 services=0 brand_members=0 | me(200)=null my_role(200)=null current_person_id(200)=null is_top(200)=false
  1604 ms    ...read finished 220 ms after the ban response
  1697 ms B banned (other session): brands=0 ... | me(200)=null my_role(200)=null current_person_id(200)=null
  1705 ms GET /auth/v1/user with A -> 403 user_banned
  1711 ms refresh A while banned -> 400 user_banned
  1718 ms password grant while banned -> 400 user_banned
  2038 ms PUT {"ban_duration":"none"} -> 200; banned now / sessions: null sessions=3; banned_until null=true
  2141 ms A ban lifted (same token): brands=4 business_units=6 departments=14 services=23 brand_members=9 | me(200)=person …008 my_role(200)="account_manager" current_person_id(200)=…008
  2141 ms A after lift equals A before: true
  2308 ms PUT {"ban_duration":"3s"} -> 200; banned now / sessions: true sessions=3
  2376 ms A during the 3 s ban: brands=0 ... | me(200)=null my_role(200)=null current_person_id(200)=null
  6569 ms after 4 s: banned now / sessions: false sessions=3
  6679 ms A after the 3 s ban ran out (same token): brands=4 ... | me(200)=person …008 my_role(200)="account_manager"
  6679 ms A after expiry equals A before: true; token still unexpired: true
  7160 ms cleanup harish.test (AM): DELETE /auth/v1/admin/users/{id} -> 200; auth users left=0 linked=false
```
- The admin-API ban keeps the session rows (3: sign-up plus A and B).
- The same unexpired token then reads 0 rows, and `me`, `my_role` and `current_person_id` are null. This applies to both sessions and is already true on the first read after the ban response.
- Lifting the ban restores the same token exactly. So does a ban that runs out in real time (`3s`), which is the expired case with an account created before the ban.

## 5. The exit flow (100-year ban) and re-hire

Through the API, with the employee Jai (seed 10), in the same script:
```
  8109 ms J1: status 200 session_id present=true
  8230 ms J1 before exit: brands=3 business_units=6 departments=14 ... | me(200)=person …010 my_role(200)="employee"
  8689 ms HR: status exited -> sessions=0 banned_until>now()+99y=true
  8770 ms J1 after exit (same token): brands=0 ... | me(200)=null my_role(200)=null current_person_id(200)=null
  8776 ms password grant while exited -> 400 user_banned
  9135 ms HR: re-hired (active, exit_on null), ban not lifted -> banned now / sessions: true sessions=0
  9140 ms password grant after re-hire, ban still on -> 400 user_banned
  9198 ms J1 after re-hire, ban still on (same token): brands=0 ... | me(200)=null
  9357 ms PUT {"ban_duration":"none"} -> 200; banned now / sessions: null sessions=0
  9414 ms J1 after the ban is lifted (old token, session gone): brands=0 ... | me(200)=null
  9502 ms new sign-in J2 after re-hire and lift -> 200 session_id present=true distinct from J1=true
  9623 ms J2 new sign-in after re-hire and lift: brands=3 ... | me(200)=person …010 my_role(200)="employee" current_person_id(200)=…010
  9681 ms J1 still (old token): brands=0 ... | me(200)=null
 10490 ms cleanup jai.test (employee): DELETE /auth/v1/admin/users/{id} -> 200; auth users left=0 linked=false
```
The same flow in SQL (probe §H), including the session-less token that only SQL can make:
```
H1 Jai live j1         : person=010 me=010 role=employee brands=3 people=14
H2 exited: sessions=0 refresh_tokens=0 banned_until-now()=36524 days (>99y: true)
H3 Jai old j1 / H4 Jai no session_id : nothing
H5 re-hired, ban kept: still banned=true
H6 old j1 / H7 no session_id / H8 a new session made by hand (GoTrue would refuse) : nothing
H9 ban lifted, old j1  : nothing
H10 ban lifted, new j3 : person=010 me=010 role=employee brands=3
H11 ban lifted, no sid : person=010 ...
H12 revoke_exited_sessions(): none banned=false        (the sweep does not re-ban a re-hired person)
H13 exit_on passed (no ban): sessions=0 banned=false, no sid: nothing
H14 exit_on cleared, no sid: person=010 ...            (a passed exit_on still never bans, as in P1-T06)
```
This confirms the behaviour change in the build report:
- A re-hired person whose exit ban has not been lifted now reads nothing, even with a token that has no session_id. Under 13b such a token read as the person.
- Supabase Auth refuses that person's sign-in anyway (`400 user_banned`), so no real token changes behaviour.
- Lifting the ban, clearing the exit and signing in again restores access. The old token stays dead.

## 6. Shape and grants of current_person_id()

```
J1 acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres} definer=true vol=s config={"search_path=public, pg_temp"} owner=postgres lang=plpgsql args= returns=uuid leakproof=false parallel=u strict=false
J2 can_execute anon=false authenticated=true authenticator=false pgbouncer=false service_role=true supabase_auth_admin=false supabase_realtime_admin=false supabase_storage_admin=false
J3 overloads named current_person_id: 1
J5 last migrations: 20261222220622 13c_ban_check, 20261222195930 13b_session_check, 20261222173754 05b_hardening
J6 auth_hooks functions=13      J7 public functions with PUBLIC execute=0
J8 storage.objects policies=0   J9 realtime policies=0
```
J1 is character for character what P1-T06r QA recorded for 13b: same ACL, owner, security definer, stable, plpgsql, search_path, signature and return type. The `auth_hooks` function count is still 13 (P1-T05b's pin). There are no Storage or Realtime policies on this branch that could bypass the function.

**Plan.** The generic plan of the function's last query, with 5,001 accounts and statistics (`bench.sql`):
```
Result
  One-Time Filter: (NOT (InitPlan 1).col1)
  InitPlan 1
    ->  Index Scan using users_pkey on users u
          Index Cond: (id = $1)
          Filter: (banned_until > now())
  ->  Index Scan using people_auth_user_id_key on people p
        Index Cond: (auth_user_id = $1)
SCANS 13c with_sid=f, per 100 calls: auth.users seq=0 users_pkey=100
```
- The ban check is one `users_pkey` lookup per call, run once as an InitPlan gate.
- On the freshly reset database (3 auth users, no statistics), the planner reads the one-page table with a sequential scan instead. That is cheaper there, and it is the same for 13b's session lookup.

## 7. Mutation check (period 2: reset from p1-t06s, body checked, baseline 3364 PASS)

How each mutant ran:
1. The mutant replaces only `public.current_person_id()`.
2. The **full suite** runs.
3. The 13c migration is re-applied, and the body md5 is checked: `restored=OK` 16 out of 16 times.

M03f and M03g ran against `ban_check.test.sql` only.

| Mutant | Change | Suite | Caught by (ban_check.test.sql unless named) |
|---|---|---|---|
| M01 | `banned_until >= now()` | FAIL | 20 (exactly now) |
| M02 | ban check dropped | FAIL | 3-4, 10-16, 21, 23, 28 |
| M03a | wrong time: `> now() + 1 hour` | FAIL | 15 (one more second) |
| M03b | wrong time: `> now() - 1 hour` | FAIL | 18-20 |
| M03c | wrong time: `> u.created_at` | **PASS (survives)** | none; see N-1 |
| M03d | any ban value: `banned_until is not null` | FAIL | 18-20 |
| M03e | inverted: `< now()` | FAIL | 10-16, 18-19, 21, 23, 28 |
| M03f | wrong time: `> u.updated_at` (ban_check only) | **PASS (survives)** | none; see N-1 |
| M03g | wrong time: `> to_timestamp(claims.iat)` (ban_check only) | FAIL | 20 (only because the fixture's iat is cut to whole seconds) |
| M04a | early return of the person for tokens without session_id, before the ban check | FAIL | 3, 13-14, 28 |
| M04b | ban check moved inside the session_id branch | FAIL | 3, 13-14, 28 |
| M04c | early return when `request.jwt.claims` is empty (legacy `claim.sub` only) | **PASS (survives)** | none; see N-2 |
| M05 | `exists (unbanned auth user)` instead of `not exists (banned)` | FAIL | 230 tests in 10 files: ban_check 25, auth_hook 90-99, 01_identity, qa_p1t02_probes, rls/10-14, audit_hardening |
| M06 | wrong id: `u.id = p.id` (person id, not the auth uid) | FAIL | 10-16, 21, 23, 28 |
| M07 | not a key lookup: `u.id::text = v_user::text` | FAIL | 3-4 |
| M08 | 13b's session check dropped (on the 13c base) | FAIL | ban_check 4; session_check 3, 11-13, 16-17, 19-20, 22-24, 38 |

Every category the task names is caught:
- `>=` (M01);
- the dropped check (M02);
- the wrong time (M03a, b, d, e, g);
- the check placed after an early-return path (M04a, b).

The suite also keeps P1-T06r's protection (M08). Three variants survive. None of them loosens access through a real Supabase path (N-1, N-2).

## 8. Performance (`bench.sql`, rolled back)

Setup:
- 5,001 accounts and 5,001 sessions, analysed.
- 50,000 calls a run as `authenticated`.
- The 13b and 13c bodies were swapped in one transaction in the order c, b, c, b, b, c.

```
            with session_id      without session_id    RLS count(brands) as the AM (2,000 x)
13b  r2/r4/r5  138.35 138.04 142.52   116.41 118.74 119.37   14390.4 14800.8 14658.1 us
13c  r1/r3/r6  146.51 150.01 152.91   130.96 135.15 133.17   15363.8 15616.0 15713.8 us
mean 13b -> 13c   139.6 -> 149.8 us (+10 us, +7%)   118.2 -> 133.1 us (+15 us, +13%)   14616 -> 15565 us (+0.95 ms, +6.5%)
```
The cost is real but small. In all three alternating rounds 13c is slower and the ranges do not overlap. So it is not run-to-run noise, as the build report (§8) says. It is still one key lookup, about 10 to 15 µs a call. At the RLS level it adds about 1 ms to the AM's brands count, which is about 15 ms of P1-T04p's existing access-check cost. See N-3.

## 9. Acceptance criteria

| Criterion | Verdict and my evidence |
|---|---|
| A banned user's unexpired token reads nothing and me() is null, through SQL | Met. §3 B1-B4 and D1-D2: 0 rows in all 120 relations, `me()` SQL null, every helper false, an update touches 0 rows. This holds with and without a session_id, and from a 1 µs ban to 'infinity' (C). |
| ... through the API | Met. §4: after the admin-API ban (200, session rows kept) the same unexpired token reads 0 rows and gets `me`, `my_role` and `current_person_id` null on both sessions. GoTrue agrees (`/user` 403, refresh and password grant 400 `user_banned`). |
| An unbanned user is unaffected | Met. §3 A, B5, D3 (the other user during a ban), C (expired, exactly now, lifted, null), E1 (no `auth.users` row); §4 lift and 3 s expiry give the same token back, identical to before. |
| One primary-key lookup | Met. §6 plan: `Index Scan using users_pkey`, `Index Cond: (id = $1)`, one per call (100 per 100 calls). M07 is caught by tests 3-4. |
| The full suite stays green | Met. 20 files, 3364 tests, PASS on two clean resets. |
| (task brief) Exit flow and re-hire | Met. §5: the exit ban is 100 years, the old token is dead, sign-in is refused, and a re-hire without lifting the ban stays refused. Lifting the ban, clearing the exit and signing in again restores access. |
| (task brief) Grants, owner, definer, stable, search_path unchanged | Met. §6. |
| (task brief) P1-T06r still holds | Met. §3 F (dead, expired, other user's and malformed session_ids); session_check 41/41; M08 caught. |

## 10. Defects

None.

## 11. Notes (not defects)

- **N-1 (Low, test gap; the code is correct):** two "wrong time" mutants survive, `banned_until > u.created_at` (M03c, full suite) and `> u.updated_at` (M03f).
  - **Why they survive.** `ban_check.test.sql` makes its accounts with `created_at = updated_at = now()` and sets every ban relative to `now()`. Inside the test transaction those timestamps are all equal, so the expired-ban tests 18-20 cannot tell them apart.
  - **Direction.** Both mutants fail closed: an expired ban would keep blocking until someone lifts it. Neither loosens access.
  - **Why the code is correct.** My probe §3 C and the API's 3 s ban that ran out in real time (§4) show the real code reads an expired ban as before.
  - **Suggested test** (one more assertion in `ban_check.test.sql` for a later round): an account created 30 days ago, banned until an hour ago, reads as before. I may not edit tests on this run.
- **N-2 (Info):** M04c survives: an early return when `request.jwt.claims` is empty and only the legacy `request.jwt.claim.sub` is set.
  - The real code handles that path (§3 B3: a banned AM with only `claim.sub` gets nothing).
  - No current service reaches it. PostgREST sets `request.jwt.claims`, and so do Storage and Realtime. Setting `claim.sub` alone needs a direct database connection.
  - A test is optional.
- **N-3 (Info, for P1-T04p):** the ban check costs about 10 µs a call with a session_id and 15 µs without (+7% and +13%), and about 1 ms (+6.5%) on the AM's brands count. This is consistent across alternating rounds (§8). The build report calls it noise, but it is small and within the criterion (one key lookup).
- **N-4 (Info, 13b, not this change):** with 5,001 sessions and fresh statistics (ANALYZE), the planner runs 13b's session lookup through `auth.sessions_user_id_idx` instead of `sessions_pkey` (`scandbg2_out.txt`: `auth.sessions_user_id_idx=100 auth.users_pkey=100`). It is still one indexed probe for a user's few sessions, and it is correct. But `session_check` test 3 and `ban_check` test 4 pin `sessions_pkey` only because their tables have no statistics when the tests plan. They could break after an ANALYZE without any code change.
- **N-5 (for P5-T03):** the P5-T03 row says a dashboard ban must go with ending the sessions "unless current_person_id() refuses banned users". With 13c it does, so a ban alone now ends database access. The re-hire step must still lift the exit ban (`ban_duration: "none"`). Until then, the database refuses the person as well as Supabase Auth (§5).
- **N-6 (Info):** no other worktree (p1-t03, t04, t05b, t06, t08, t09) has a migration that re-creates `current_person_id()` after 13c, so a merge does not silently drop the check.
- **N-7 (housekeeping):**
  - The build report says "Nothing is committed". The branch holds commit `78bb3b1` with exactly these three files, and that commit is what I tested.
  - The LOG.md line for P1-T06s (closing P1-T06r security L-1) is the orchestrator's to add.
- **Residue.** The API run wrote `first_sign_in_at` and sign-in audit rows for the seed people Harish and Jai. I reset the database before releasing period 1, and period 2 began with its own reset.

## Verdict

Every acceptance criterion and every check in the task brief is met with my own evidence: SQL, API, the exit and re-hire flow, regressions, mutation, performance and web. There are no defects. N-1 is a small test gap the orchestrator may want closed in a later round. The other notes are for P1-T04p, P5-T03 and the orchestrator.

PASS

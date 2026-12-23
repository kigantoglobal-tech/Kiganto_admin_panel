# P1-T18 QA report: imports, backend half

QA: qa-tester. Worktree `admin_panel-p1-t18`, branch `p1-t18`, head `6c3a23d` (no commits, nothing changed in the
worktree except this report). Scope: the backend half of BUILD_PLAN P1-T18 (`supabase/functions/import/**`, migration
`20261223100000_18_imports.sql`, `supabase/tests/imports/`), plus the coordinator's later `imp` flag on
`people_private.person_id` and the hand-edited `templates.ts`. `/admin/imports` (frontend half) is not in this round.

## Expectations, written from the docs before reading the build report

From BUILD_PLAN P1-T18, docs/02 F25, docs/07 §3 and §7, docs/04 §1 and §3, P1-T04 security R2-L3, H-1 (P1-T04 build):

| # | Expectation |
|---|---|
| E1 | people.csv with 1 bad row: every row checked; errors `[{row, column, message}]`; nothing written to people; not applicable |
| E2 | The fixed file checks to a ready state; Apply writes every row in one transaction; the import is `applied` with `applied_at` |
| E3 | Uploaders: Portal Admin any sheet; Finance invoices and payments only; HR people and people_private only; all others refused |
| E4 | Apply runs with the uploader's rights: HR cannot set a role outside employee, sales_exec, talent, nor a manager outside H-1; one refused row writes nothing; a changed file at apply is checked again |
| E5 | References by email (any case), slug or code; a hidden row and a missing row give the same message |
| E6 | Rupees to exact bigint paise; signs, commas, more than 2 decimals, exponents refused; no floats |
| E7 | R2-L3: a signed-in caller cannot write status (except cancel), rows_*, errors, applied_at, nor insert as applied; the apply path trusts none of them |
| E8 | Apply only from ready, and it checks every row again |
| E9 | Per-user rate limit: 429 with Retry-After |
| E10 | Unknown columns refused (templates/import/README.md) |
| E11 | `templates.ts` is what `templates.gen.ts` prints; the people_private template starts with `person_work_email` |

E1 to E10 match the build report's design. E3 note: README "Filled by" lists AM for invoices, but the P1-T04 round 2 upload rule (Finance only) is what the task row cites, and that is what I tested.

## Verdict summary

One acceptance defect: **HR cannot import `people_private.csv`** (and no one can import any column the spec marks pii,
which also blocks `people_costs.monthly_cost_inr`, `brand_contacts`, `opportunities` and `creators`). Everything else I
checked holds, live through the edge function and in the database.

## Defects

### D-1 (High, acceptance): every pii column is refused as "is set by the system", so people_private.csv cannot be imported

- **Where:** `supabase/migrations/20261223100000_18_imports.sql` line 193, `private.import_columns`:
  ```sql
  regexp_match(pg_catalog.col_description(p_table, a.attnum), '\[filled by: ([^\]]*)\]\s*$')
  ```
  The `\s*$` anchor wants `[filled by: …]` at the very end of the column comment. The spec writes pii columns as
  `Personal address [filled by: hr] [restricted personal data]`, so `v_fillers` is null and the header gets
  `is set by the system`.
- **Affected template columns** (comments read from the database): `people_private.personal_email`, `personal_phone`,
  `date_of_birth`, `emergency_contact`; `people_costs.monthly_cost` (`monthly_cost_inr`); `brand_contacts.email`,
  `phone`; `opportunities.contact_email`, `contact_phone`; `creators.contact_email`, `contact_phone`. 22 columns in
  `public` carry a trailing tag after `[filled by: …]` (the rest are `[computed]` system columns, rightly refused).
- **Steps (live, edge function, HR's own token):** POST `/import/validate` with sheet `people_private` and
  ```
  person_work_email,personal_email,personal_phone,date_of_birth,emergency_contact,documents_complete
  t18qa.one@kigantoglobal.test,one.personal@example.test,+910000000001,1995-05-06,Fictional contact,true
  T18QA.TWO@kigantoglobal.test,,,1990-01-31,,false
  ```
- **Expected:** `ready`, then apply writes 2 `people_private` rows (BUILD_PLAN P1-T18: HR imports people_private).
- **Actual:** `200 failed` with
  `[{row 1, personal_email, "is set by the system"}, {row 1, personal_phone, …}, {row 1, date_of_birth, …}, {row 1, emergency_contact, …}]`;
  apply `409`; 0 rows. Only the two non-pii columns (`person_work_email`, `documents_complete`) would pass.
- **Single cause, shown in my scratch DB:** same migrations. As HR, the real `import_rows` refuses
  `personal_email, date_of_birth` ("is set by the system"). With only the anchor removed (`'\[filled by: ([^\]]*)\]'`),
  the same call with `p_apply => true` returns `{"ok": true, "applied": true, "rows_ok": 1}`, and the row is stored
  (`jai.personal@example.test 1999-02-03 true`).
- **Why the tests missed it:** no pgTAP or live case imports a pii column. The build report says people_private was
  "not run live". The coordinator's `imp` fix on `person_id` was needed but is not enough.
- **Fix suggestion:** drop `\s*$` (or match the tag anywhere), and add a pgTAP case that applies people_private.csv
  as HR with every template column, plus one that converts `monthly_cost_inr`.

No other defect. My own test-setup slips are listed under "Not product defects".

## Gates (BUILD_PLAN rule 7), run by me

| Gate | Result |
|---|---|
| `supabase db reset` from this worktree, then `supabase test db` | All 34 files `ok`, none failing, but **not in one run**. The machine was heavily loaded by other agents' scratch containers (`supabase_db` at 108% CPU), and my `timeout` stopped both shared runs. Period 1 (reset exit 0 at 08:08:36Z, then `supabase test db`): 24 files `ok`, stopped at 900 s after `rls/21_people`. Period 3 (a fresh reset, exit 0 at 09:01:51Z, then `supabase test db` on the 10 files not yet run): `22_collab`, `23_platform`, `24_security_r2`, `26_security_r3` and `schema/00_spec_columns` `ok`, stopped at 1200 s. So 29 of 34 files passed on the shared stack, `imports/imports.test.sql` among them. The last 5 ran through psql in my private scratch DB (same migrations and seeds): `search_rpc` 103/103, `seed_shape` 24/24, `triggers/audit` 90/90, `audit_hardening` 55/55, `qa_p1t05_probes` 32/32, all with 0 errors. The imports file also passed there (69/69). I added no test files |
| `python spec/spec.py` | `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`; `git diff --exit-code --stat -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema` exit 0, and `git status --porcelain --untracked-files=all` on those paths is empty |
| Types | `supabase gen types typescript --local` after a fresh reset: 5372 lines, `diff -q --strip-trailing-cr` against `web/src/types/database.ts`: identical |
| Web (scratch copy of `web/` plus its sibling folders, `pnpm install --offline --frozen-lockfile`) | `pnpm typecheck` exit 0; `pnpm lint` exit 0; `pnpm test`: `Test Files 34 passed (34)`, `Tests 525 passed (525)` |
| Function tests | **Deno is not installed and I did not download it.** I ran the three Deno test files under Node v26.15.1 with my own shim (`Deno.test`, `Deno.readTextFile`, `Deno.readDir`; `@std/assert` mapped to `node:assert` deepStrictEqual), not the builder's: `32 passed, 0 failed (32 tests)`. `deno check` was not run (CI runs it) |
| `templates.ts` vs `templates.gen.ts` | `renderTemplates()` imported under Node (type stripping) and fed `templates/import/*.csv` and README.md; `.trimEnd() + "\n"` as `console.log` prints it: `equal: true gen bytes 6451 file bytes 6451`. `people_private.csv` header starts with `person_work_email` |

The first period-2 reset hit my 300 s `timeout` (exit 124) after the CLI had printed "Reset local database.". The
types generated right after were identical and the live run worked, so the schema was in place. The suite ran on a
separate, clean reset (exit 0).

### Write paths (G-01)

`git diff --name-only 88a45d5 6c3a23d`: the builder's files are the function folder, the migration, `supabase/tests/imports/imports.test.sql`, `.github/workflows/ci.yml` (one new `functions` step for `import`), `web/src/types/database.ts` and its report. The coordinator's `imp` change accounts for `spec/spec.py`, `spec/schema.json`, `docs/05`, `docs/06`, `templates/import/README.md` and `templates/import/people_private.csv`. The migration, tests and CI step are outside the task row's two paths. The build report lists them as part of its brief, so I flag them for the coordinator rather than count them as a defect.

## Live, through the edge function

**How.** I used my own edge-runtime container, `t18qa-edge`, with the stack's image (`edge-runtime:v1.82.0`), main service and env. It ran on `supabase_network_kiganto-os`, serving only `import` from this worktree with `verifyJWT: true`, on 127.0.0.1:54399. The secrets env file was deleted at once. I made real Auth users for the 14 seeded `*.test` people through the admin API, linked `people.auth_user_id`, and took password-grant tokens. Tokens stayed in memory and nothing printed them. The driver is my own (`scratchpad/t18qa/live.py`); it does not use the builder's script. Between sections, as test setup only, `postgres` aged a person's `imports.created_at` by 11 minutes, so the rate limit did not cut the run short. Fixtures were fictional `t18qa.*@kigantoglobal.test`. Afterwards the container was removed and the database reset (exit 0, 08:04:01Z).

Result: **72 of 79 checks ok.** Six of the 7 misses are D-1 (L3a to L3f). The seventh (L11b) is my setup, see below.

| Check | Result (real output, shortened) |
|---|---|
| L1 people.csv with 1 bad row (HR) | `200 failed total=2 ok=1 err=1`, errors `[{"row": 3, "column": "role", "message": "must be one of: founder, …"}]`; people written 0; apply of it `409 import_not_ready status failed`. A second file with `2026-02-30`: `[{"row": 3, "column": "joined_on", "message": "is not a real date (YYYY-MM-DD)"}]`, 0 written |
| L2 the fixed file applies | validate `ready` 2 ok, 0 written; apply `applied 2026-12-23T07:59:04.227+00:00`; stored `t18qa.one…|employee|isha.test@…|agency|social_media|…0011` for both rows (manager given as `ISHA.Test@KigantoGlobal.TEST`, unit and department by code, `created_by` = HR); apply again `409 status applied` |
| L3 people_private.csv as HR | **fails (D-1)**; L3g holds: HR's import applied by the Founder 403 `not_uploader`, by Finance 404 |
| L4 uploaders per sheet | people.csv by role: HR 200, Portal Admin 200, the 12 others 403. Finance `invoices 200, payments 200`, `people, people_private, people_costs, brands, contracts` 403. HR `people, people_private` 200, `invoices, payments, people_costs, holidays` 403. Portal Admin `sectors, invoices, payments, people_costs, brands` all 200. AM, Founder, BH 403. No imports row for any refused upload |
| L5 HR roles | 14 rows, one per role: refused exactly `team_lead, founder, business_head, hr, finance, portal_admin, account_manager, sales_head, operations_head, digital_marketing_head, sales_ops`, each in column `role` (`people.role team_lead: needs the Founder or the Business Head (docs/04 §7)`); `failed`, `rows_ok 3`, nothing written |
| L6 HR managers (H-1) | 14 rows: refused exactly `kavya` (self), `lokesh` (Talent, below HR), `jai`, `harish` (AM), `meera`, `nikhil`, `farhan`, `gauri`, all in `manager_work_email`; allowed TL, DMH, OH, Head of Sales, BH, Founder; nothing written |
| L7 apply with a changed file | validate a good file (`ready`), then apply it changed to `role team_lead`, `manager = HR herself`, `manager below HR` and `role business_head`. Each answered `failed` with the guard's message on row 2, and nothing was written. Re-sending the good file to that failed import answered 409 |
| L8 hidden vs missing | Portal Admin `brand_links`: `demo-foods` (exists, hidden) and `no-such-brand` both `brand_slug: no brands row with this slug that you can see`. Portal Admin `payments`: a real invoice id and a random uuid both `invoice_id: no invoices row with this id that you can see` |
| L9 rupees to paise (Finance, invoices.csv) | stored exactly `35000→3500000, 35000.50→3500050, 0.01→1, 9999999999999.99→999999999999999, " 7.5 "→750, 0→0, 100.00→10000, 0.29→29, 1.15→115`. Refused, each in `amount_inr`: `-100, +100, "1,000", 1.005, 1e3, ₹100, .5, 5., 10000000000000, 12.3.4, 1 000, ١٢, Infinity, NaN, 0x10`. A raw `amount` header (paise) is refused on row 1 (`Is not a column of the invoices template.`). Finance payments by invoice id: `35000.50 → 3500050` |
| L10 forged bookkeeping (R2-L3), Finance via REST | insert as `applied`, as `ready`, with `rows_ok`, with `errors []`, with `applied_at`: each 403 `42501`. A plain insert: 201 `validating`. On it, updates of status ready, applied and failed, `rows_ok`, `rows_total`, `errors`, `applied_at`, `sheet` and `file_name`: each 403 `42501`. Apply of that upload: `409 status validating`. Cancel: 200; reopen a cancelled one: 403; cancel an applied one: 403. Direct `import_rows` on HR's import: `import_not_found`; on its own cancelled one: `import_not_open`. A direct RPC check leaves the bookkeeping `validating - -` and writes no invoice |
| L11 apply only from ready | Portal Admin applying HR's ready import: 403 `not_uploader`. Three applies of one ready import at the same moment: `[200, 409, 409]`, one person row. Apply of a cancelled import: 409. Re-validation against changed data: see "Not product defects" |
| L12 rate limit | Portal Admin: 12 × 200, 13th `429` with `Retry-After: 598` and `retry_after_seconds: 598`. The refused one made no row (12 in the window). HR is not limited. A direct `import_start` RPC is limited too (`rate_limited`, `retry_after_seconds: 596`). **16 uploads at the same moment:** exactly 12 × 200 and 4 × 429, 12 rows (the advisory lock holds) |
| L13 callers | no token 401; anon key as token 401; forged JWT 401 |
| Function log | 69 `[import]` lines; 0 with `@`, 0 with `eyJ`; the 2 error lines are the main service refusing the forged JWT |

### Not product defects

- **L11b (my setup).** To change the data between check and apply, I had HR insert the person through REST. I left out `manager_id`, and the insert was refused (403), so the apply had nothing to collide with. I redid it in my scratch DB with HR's rights and the real `import_rows`. Check: `ok, rows_ok 1`. HR then inserts the person directly (1 row). Apply: `ok false`, `[{row 2, work_email, "already exists: another row has the same work_email"}]`, nothing written. L7 shows the same re-check through the function.

## Mutation testing

**SQL** (the migration's functions and trigger): 30 one-change mutants. Each was injected after `begin;` in a copy of
`supabase/tests/imports/imports.test.sql`, which rolls back. They ran in **my private scratch container**
(`t18qa-scratch`, `postgres:17.12.0.009`, `--rm`, no published port, random password never printed). It held every
migration and seed, plus stand-in storage, realtime and auth tables (copied from the builder's stubs, read first).
Baseline: 69/69 ok. Killed: 19 of 30.

| Mutant | Result | Note |
|---|---|---|
| S01 trigger off for everyone | killed (B1) | |
| S02 insert with any status allowed | **survived** | real gap: B1 forges status and applied_at together, so the applied_at check still refuses it. Live L10 (`insert as ready` alone) shows the real code refuses |
| S03 insert with `errors` allowed | **survived** | same gap (B2 forges counts and errors together); live L10 `errors []` alone refused |
| S04 insert with `applied_at` allowed | **survived** | same gap; live L10 `applied_at` alone refused |
| S05 update may change rows_ok | killed (B6) | |
| S06 cancel an applied import | killed (B7) | |
| S07 uploader may set ready | killed (B4) | |
| S08 money: 3 decimals | killed (E2) | |
| S09 money: sign allowed | killed (E2) | |
| S10 money: `trunc(text::float8 * 100)` | **survived** | real gap: E1's values happen to survive float. In scratch, the real code gives `0.29→29, 1.15→115` and the mutant `28, 114`. Live L9 now checks 0.29 and 1.15 against the real code |
| S11 money: commas stripped | killed (errors) | |
| S12 import_ref security definer | killed (A1) | |
| S13 import_ref without `extensions` (citext =) | killed (F4) | |
| S14 import_ref `limit 1` (duplicates undetected) | survived, **equivalent** | every key it looks up is unique (natural keys, ids, FK targets) |
| S15 boolean accepts `yes` (as false) | **survived** | gap; the real code refuses it (`must be true or false`, checked in scratch) |
| S16 system-filled columns accepted | killed (D18) | |
| S17 no INSERT-grant check on the header | survived, **equivalent in effect** | the insert is then refused by the grant (42501, "you may not add rows"), so nothing more is written; only the message changes |
| S18 `created_by` importable | survived, **equivalent** | `_stamp_actor` overwrites it, and its comment is `[filled by: sys]` |
| S19 partial apply | killed (D4) | |
| S20 no `created_by = v_me` on the claim update | survived, **equivalent** | RLS `imports_update` is `using (created_by = current_person_id())` (read from pg_policy), so G7 still sees not found |
| S21 closed import runs | killed (G3) | |
| S22 row limit 2001 | killed (D21) | |
| S23 a check commits | killed (D2) | |
| S24 whole-row refusal keeps a column | **survived** | cosmetic gap (the column shown for an RLS refusal) |
| S25 rate limit 13 | killed (C8) | |
| S26 rate limit counts everyone | killed (C7) | |
| S27 no advisory lock | survived, untestable in one pgTAP session | live L12e (16 at once → exactly 12) covers the real code |
| S28 sheet refusal raises | killed (C3) | |
| S29 times as UTC | killed (E3) | |
| S30 numeric scale not enforced | killed (E4) | |

D-1 itself survived all of the pgTAP suite: no test imports a pii column.

**handler.ts**: 20 one-change mutants, run with `csv.test.ts` and `handler.test.ts` under my Node shim. Killed 18.

| Mutant | Result |
|---|---|
| H02 uploader check removed, H03 claim result ignored, H04 validate applies, H05 apply only checks, H06 applied without the applied flag, H08 no Retry-After, H09 header not checked against the template, H10 row limit +1, H11 applied loses to a cancel, H12 ended session not refused, H13 validate outcome built as apply, H14 db_error recorded ready, H15 Finance may_upload people, H16 lost apply answer recorded failed, H17 duplicate header allowed, H18 bearer scheme optional, H19 CSV size limit doubled, H20 re-sent file not re-read | killed |
| H01 apply accepts any status but `failed` | **survived**. Equivalent in effect: the claim is a conditional update on `status = 'ready'` (index.ts), so a non-ready import still gets 409 (live L10, L11d). The unit test's fake claim hides the gap; the 409 body loses `status` |
| H07 `ready` without `r.ok` | survived, **equivalent**: `import_rows` returns `ok = false` only with at least one error listed |

## Observations (not blocking)

1. **Apply does not bind to the checked file.** Apply takes any CSV for a ready import. I validated one row, then applied a file with an extra valid row: `200 applied rows_total=2 file_name=people.csv`. Every row is still checked with the uploader's rights, so no rights are gained. But the import record names the checked file while holding a different one. A hash of the CSV kept at validate (needs a spec column) would bind them.
2. **Sheets nobody can apply.** The P1-T04 round 2 upload rule lets the Portal Admin load any sheet, but RLS lets it insert into few of them. For example, `people_costs` is inserted by Finance only, and Finance may not upload it. So `people_costs.csv` (README "Filled by: Finance") can be uploaded but never applied, even after D-1. This comes from the P1-T04 decision, not from this task; flag it to the architect.
3. **Direct RPC.** `import_rows` can be called through PostgREST on one's own open import (build report residual 6). I confirmed it writes no bookkeeping, and anything it writes is what the caller could insert directly.
4. **Test strength.** Each of these should get its own pgTAP assertion: a forged `status`, `errors` or `applied_at` on insert, each alone (S02 to S04); amounts that float gets wrong (0.29, 1.15: S10); `yes` for a boolean (S15); and the column on a whole-row refusal (S24).

## Commands (main ones; outputs above)

```
python spec/spec.py; git diff --exit-code --stat -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
node scratchpad/t18qa/render.mjs <worktree>                       # templates.ts vs renderTemplates
node scratchpad/t18qa/shim/run.mjs <fn dir> csv.test.ts handler.test.ts templates.test.ts
pnpm install --offline --frozen-lockfile; pnpm typecheck; pnpm lint; pnpm test    # in a scratch copy
dblock run <t> supabase db reset; dblock run <t> supabase gen types typescript --local
dblock run <t> python -I scratchpad/t18qa/live.py                 # with t18qa-edge up
dblock run <t> supabase db reset; dblock run <t> supabase test db
python -I scratchpad/t18qa/hmut/hmut.py; bash scratchpad/t18qa/smut/run.sh        # mutants (no shared DB)
```

Lock periods: 07:52:42Z to 08:04:01Z (reset, types, live, cleanup reset) 08:04:02Z to 08:23:37Z (reset, suite part 1) and 08:58:25Z to 09:21:52Z (reset, suite part 2). Each was released at once.

FAIL

## Round 2

QA: qa-tester. Worktree `admin_panel-p1-t18`, branch `p1-t18`. I started at head `3e00812`, which is round 2 `d9f2a67`, the README regeneration `228cfee` and a merge of p1-foundation. During my run the coordinator committed `c62bd33`, which adds only `orchestration/reports/P1-T18-security.md` (`git diff --stat 3e00812 c62bd33`: 1 file). So everything below ran on the same code. I committed nothing. The only worktree change is this section.

**Verdict: D-1 is closed and I found no new defect.**
- Live checks through the function: 71 of 71 ok.
- Affected pgTAP files on a fresh reset: 11 files, 3046 tests, PASS.
- Round 1 mutants S02, S03, S04, S10 and S15 are now killed. S24 survives, but it is equivalent (reason below).
- New mutants:
  - SQL: 11 of 12 killed.
  - The busy lock: 2 of 2 killed in a two-session harness.
  - handler.ts: 10 of 10 killed.
- Four observations, none blocking.

### Round 2 diff and write paths

`git diff --stat 092c6e0 d9f2a67` lists 19 files: the migration, `handler.ts`, `index.ts`, their tests, `imports.test.sql`, four P1-T04 RLS test files (10, 23, 24, 26), `spec/spec.py` with its generated files, `docs/04` and `web/src/types/database.ts`.
- `git show --stat HEAD~1` (`228cfee`) is `templates/import/README.md` only, 1 line.
- The build report lists the files outside the round 1 write paths under G-01: spec, docs/04 and the four RLS test files. The coordinator's brief and the user decision (HR on people_costs) asked for them, so I flag them and do not count them as defects.
- No merged migration was edited. Every override of P1-T04's policies and views is in the P1-T18 migration.

### CI

PR #6, run 51324605585 on `3e00812`, success. All four jobs passed:
- web: 525 tests;
- `supabase test db`: `Files=37, Tests=4371 ... Result: PASS`;
- e2e: 44 passed;
- edge functions: deno check and test;
- spec check.

Per the process change, the full pgTAP suite and the full e2e suite were not run locally.

### pgTAP, affected files only (shared stack, lock period 12:25:41Z to 12:27:20Z)

I ran `supabase db reset` from this worktree (exit 0), then `supabase test db` on exactly these 11 files:
- `imports/imports`;
- `rls/00_rls_guard`, `01_grants`, `02_policy_shape`, `03_policy_shape_t04`, `10_org`, `23_platform`, `24_security_r2`, `26_security_r3`;
- `schema/00_spec_columns`;
- `triggers/audit`.

```
.../imports/imports.test.sql .......... ok
.../rls/00_rls_guard.test.sql ......... ok
.../rls/01_grants.test.sql ............ ok
.../rls/02_policy_shape.test.sql ...... ok
.../rls/03_policy_shape_t04.test.sql .. ok
.../rls/10_org.test.sql ............... ok
.../rls/23_platform.test.sql .......... ok
.../rls/24_security_r2.test.sql ....... ok
.../rls/26_security_r3.test.sql ....... ok
.../schema/00_spec_columns.test.sql ... ok
.../triggers/audit.test.sql ........... ok
Files=11, Tests=3046, 45 wallclock secs
Result: PASS
```

### Live, through the edge function (lock period 12:20:50Z to 12:25:41Z)

**How I ran it**
- **The function.** It ran in my own container `t18qa-edge`, as in round 1: the stack's `edge-runtime:v1.82.0` image, its main service and env, and `supabase_network_kiganto-os`. It served only this worktree's `import`, with `verifyJWT: true`, on 127.0.0.1:54399. The env file was deleted at once.
- **New this round: a QA-only proxy.** `t18proxy` is a second function in the same container, with its code in my scratchpad and never in the repo. The function's `SUPABASE_URL` pointed at it.
  - It forwards every call to the stack's gateway.
  - It loses chosen answers, keyed on a marker cell in the file. So the lost-answer paths ran for real.
  - Its log shows: `forwarded apply (200), answer dropped` ×2, `dropped before forwarding` ×1, `dropped a PATCH of imports` ×3, `forwarded check (200), answer dropped` ×1.
- **Users and setup.**
  - Real Auth users for the 14 seeded people, with password-grant tokens held in memory only. My own driver is `scratchpad/t18qa2/live2.py`.
  - Test setup only, as postgres: aging uploads out of the 10-minute window; and in R5c/R5d changing a role between check and apply, restored at once.
  - Fixtures are fictional `t18qa.*@kigantoglobal.test`.
- **Afterwards.** The container was removed and the database reset (exit 0, 12:25:41Z).
- **Function log.** 75 `[import]` lines; 0 contain `@` and 0 contain `eyJ`. The only error line is the main service refusing my forged JWT (R12c).

Result: `LIVE: 71/71 ok`. Real output, shortened:

| Check | Result |
|---|---|
| **D-1, people_private (HR)** | Full template, 2 rows, every column: validate `200 ready []` 2/2, apply `200 applied`. Stored: `one.personal@example.test\|+910000000001\|1995-05-06\|Fictional contact one\|true` and `two.personal@…\|+910000000002\|1990-01-31\|…\|false` |
| **D-1, people_costs (Finance and HR)** | Finance `ready / applied`, HR `ready / applied`. Stored paise: `5000050` (50000.50) and `6100029` (61000.29) |
| **people_costs reads** | REST, per role, as (rows, monthly_cost values): founder (2,2), bh (2,2), hr (2,2), fin (2,2); dmh, oh, hos, exec, ops, am, tl, emp, talent and admin all (0,0). So Employee, TL, AM and Portal Admin read 0. A direct `select monthly_cost` from the table as HR gets 403 `42501`: it is still a hidden column |
| **audit_log** | `monthly_cost` of both inserts is `[masked]/finance [masked]/hr`. Audit rows carrying either paise value: 0 |
| **Other pii-bearing sheets (Portal Admin, their only uploader)** | Contact columns pass on all three; no problem names `contact_email`, `contact_phone`, `email` or `phone`. But no row can be written (O-1): creators and opportunities are refused for the whole row (`you may not add this row: it is outside what your role may write`), and brand_contacts gets `brand_slug: no brands row with this slug that you can see` |
| **R1: bad row writes nothing; the fixed file applies** | Bad file: `200 failed`, `[{row 3, role}]`, 0 people. Its apply: `409 import_not_ready status failed`. Fixed file: `ready` 2/2, 0 written; apply `200 applied`, 2 people, stored `applied 2 2 applied_at=true sha=true`. Apply again: `409 status applied` |
| **R4: uploaders per sheet** | people.csv: HR and Portal Admin 200, the 12 others 403. Finance: `invoices, payments, people_costs` 200; `people, people_private, brands, contracts` 403. HR: `people, people_private, people_costs` 200; `invoices, payments, holidays` 403. Portal Admin: every sheet tried 200. AM, Founder, BH, Employee and TL: 403 on everything tried, people_costs included. No imports rows exist for refused roles. `may_upload` is Finance `[invoices, payments, people_costs]`, HR `[people, people_costs, people_private]`, AM `[]` |
| **R5: HR limits** | **At check:** 14 roles, exactly the 11 beyond employee, sales_exec and talent refused in `role`. 14 managers, refused exactly `farhan, gauri, harish, jai, kavya, lokesh, meera, nikhil` in `manager_work_email`. **At apply (same file, data changed after the check):** the manager Isha stopped being a team lead, and the apply answered `200 failed [{row 2, manager_work_email, "people.manager_id: the new manager must hold a managing post…"}]`, 0 written. HR's own role changed: `403 sheet_not_allowed`, still `ready`, 0 written; back to HR, the same import applied |
| **R6: file binding** | One ready import. A changed row, an extra valid row, a damaged file, the header only and a blank line that moves the row: each `409 file_changed`. It stays `ready 1 1 applied_at=false sha=true`, 0 written. The checked file then applies (round 1 observation 1 is closed) |
| **R7: money (Finance, invoices.csv)** | Stored exactly `3500000 3500050 1 999999999999999 750 0 10000 29 115 57 435` for `35000, 35000.50, 0.01, 9999999999999.99, " 7.5 ", 0, 100.00, 0.29, 1.15, 0.57, 4.35`. All 15 bad forms of round 1 refused in `amount_inr` |
| **R8: direct REST insert into imports** | Finance with defaults, as applied, as ready, with file_sha256: each 403 `42501`. The Portal Admin with defaults: 403 |
| **R8: direct RPC (no function)** | `rpc import_start` gives `validating - - false false`. Apply before a check: `import_not_open`. The check records `ready 1 1` and its sha itself. A second check: `import_not_open status ready`. An apply with the row number moved: `file_changed`, still ready. An apply of the checked file: `applied 1 1 applied_at=true` in its own transaction, with no function and no service role. The function's apply afterwards: `409 status applied`. A direct re-apply: `import_not_open`, 1 invoice. A bad-header check is recorded `failed`; an apply of it: `import_not_open`. REST `status ready` on it: 403; cancel: 200 |
| **R9: busy** | While HR's 2,000-row check ran (19.3 s, `ready 2000/2000`), HR's second `rpc import_rows` got `{"ok": false, "reason": "busy"}` and recorded nothing (`validating - - false false`). It was checked fine afterwards. Finance at the same moment was not busy (`ready`). Through the function, two validates at once gave one `ready` and one `failed`: "Another import of yours was running. Upload the file again…". Three applies of one ready import at once: `[(200, applied), (409, import_not_ready), (409, import_not_ready)]`, 1 person row |
| **R10: lost answers (proxy)** | **Apply committed, answer lost:** `200 applied` (read back by `settle`), 1 row. Re-sent: `409 import_not_ready status applied`, still 1 row. **Apply never forwarded:** `502 apply_not_finished` with the import `ready`, 0 written; the next try `200 applied`. **Answer lost and the read-back PATCH lost too:** `502 outcome_unknown`, `import: null`, in 2.4 s. The database says `applied 1 1 true true`, and HR reloading through REST reads `applied`. So `outcome_unknown` comes only when the read-back fails. **Validate whose answer was lost after the check committed:** `200 ready`; the conditional `failed` write did not overwrite the check's own record |
| **R11: rate limit** | Portal Admin: 12 × 200, then the 13th `429` with `Retry-After: 599`. The refused one made no row. A direct `rpc import_start` is limited too (`rate_limited`, 598 s). 16 at once: exactly 12 × 200 and 4 × 429, 12 rows |
| **R12: callers** | No token, the anon key and a forged JWT: each 401 |

### Mutation testing

**SQL.**
- **Where it ran:** private scratch container `t18qa-scratch` (`postgres:17.12.0.009`, `--rm`, no published port, random password never printed).
- **What it held:** all 28 migrations of this head (p1-foundation's `02c_rls_perf` included), both seeds, and the builder's stand-in storage, realtime and auth tables, which I read first.
- **Baseline in scratch:**
  - imports 89/89, 00_rls_guard 2/2, 01_grants 30/30, 02_policy_shape 16/16;
  - 03_policy_shape_t04 42/42, 10_org 98/98, 23_platform 50/50, 26_security_r3 38/38;
  - triggers/audit 90/90.
- **How:** each mutant is applied after `begin;` in a copy of `imports.test.sql`, by my own runner (`scratchpad/t18qa2/mut/run.sh`), so it rolls back.

The round 1 S02 to S04 targeted the trigger's insert branch, which round 2 removed. I re-ran them faithfully: the insert path is reopened as in round 1 (the P1-T04 policy plus the trigger on insert), with the insert check missing one condition. S02c is the control: the full round 1 check. Real output:

```
S00 [imports]: ok=89 not_ok=0 errors=0 target_missing=0 failed:
S02c [imports]: ok=86 not_ok=3 errors=0 target_missing=0 failed: A4 B3 H7
S02 [imports]: ok=85 not_ok=4 errors=0 target_missing=0 failed: A4 B3 B3b H7
S03 [imports]: ok=85 not_ok=4 errors=0 target_missing=0 failed: A4 B3 B3b H7
S04 [imports]: ok=85 not_ok=4 errors=0 target_missing=0 failed: A4 B3 B3b H7
S10 [imports]: ok=88 not_ok=1 errors=0 target_missing=0 failed: E1
S15 [imports]: ok=88 not_ok=1 errors=0 target_missing=0 failed: E7
S24 [imports]: ok=89 not_ok=0 errors=0 target_missing=0 failed:
N01 [imports]: ok=86 not_ok=3 errors=0 target_missing=0 failed: C3 C4 C5
N02 [imports]: ok=87 not_ok=2 errors=0 target_missing=0 failed: H16 H17
N03 [imports]: ok=86 not_ok=3 errors=0 target_missing=0 failed: C3 G5 G6
N04 [imports]: ok=88 not_ok=1 errors=0 target_missing=0 failed: D15
N05 [imports]: ok=72 not_ok=17 errors=0 target_missing=0 failed: D13 D14 D15 D16 E5 E6 G10 H1 H2 H3 H4 H6 H9 H12 H15 H16 H17
N06 [imports]: ok=88 not_ok=1 errors=0 target_missing=0 failed: D15
N07 [imports]: ok=88 not_ok=1 errors=0 target_missing=0 failed: H8
N09 [imports]: ok=88 not_ok=1 errors=0 target_missing=0 failed: H11
N10 [imports]: ok=89 not_ok=0 errors=0 target_missing=0 failed:
N11 [imports]: ok=88 not_ok=1 errors=0 target_missing=0 failed: H8
N12 [imports]: ok=86 not_ok=3 errors=0 target_missing=0 failed: C3 C4 C5
N13 [imports]: ok=88 not_ok=1 errors=0 target_missing=0 failed: H11
```

| Mutant | Change | Result |
|---|---|---|
| S02 | Round 1 insert path; the check without `status` | **killed** by B3b, and by B3, H7 and A4 |
| S03 | The same, without `errors` | **killed** by B3b |
| S04 | The same, without `applied_at` | **killed** by B3b |
| S02c | The control: the full round 1 check | A4, B3 and H7 fail, and B3b holds. So B3b is what catches each forged field on its own |
| S10 | Money through `trunc(float8 * 100)` | **killed** by E1 |
| S15 | `yes` accepted as a boolean | **killed** by E7 |
| S24 | `v_column := v_column` on a whole-row refusal | Survived, but **equivalent**. Line 716 resets `v_column` to null for every refusal, and only a column name sets it. A row-level-security 42501 carries none, and no `raise … column =` exists in any migration. Round 1 wanted a whole-row refusal to name no column; H6 now pins that, and it kills the builder's stronger m4b |
| N01 | `import_may_load`: Finance also loads `people` | killed |
| N02 | `import_may_load`: HR loses `people_costs` | killed |
| N03 | `import_may_load`: every other role may load any sheet | killed |
| N04 | `import_record`: `applied_at` never set | killed |
| N05 | `import_record`: the check does not store `file_sha256` | killed |
| N06 | `import_record`: `rows_ok` and `rows_error` swapped | killed |
| N07 | `import_rows`: a header-failed check is not recorded, so it could be re-checked without limit | killed |
| N09 | `import_file_hash`: header only | killed |
| N10 | `import_file_hash`: row values only, row numbers ignored | **survived**, a test gap (O-2) |
| N11 | `import_rows`: apply allowed from `validating` | killed |
| N12 | `import_start`: sheet rule removed | killed |
| N13 | `import_rows`: sha compared only for files of 2 or more rows | killed |

**The busy lock** cannot be tested in one pgTAP session: an advisory lock is re-entrant within its own session.
- **Harness:** my own two-session script, `mut/busy.sh`, in the scratch DB.
  - Session A, as HR, runs `import_rows` in an open transaction and sleeps 6 s.
  - 2 s later, session B (HR, another upload) and session C (Finance) each call `import_rows`.
  - Each mutant is committed for its run and the original function restored afterwards.
- **Result:**
  - Baseline: B `busy`, C ran. The same again after the mutants.
  - **N08a** (no lock): B ran, so it is **killed**.
  - **N08b** (one global key instead of one per person): C `busy`, so it is **killed**.
- No pgTAP file pins this lock (O-3). Live R9 shows the real behaviour.

**handler.ts.**
- Run with `csv.test.ts` and `handler.test.ts` under my Node shim; Deno is not installed and I did not download it.
- Baseline: `37 passed, 0 failed (37 tests)`, with templates.test.ts included.
- **10 of 10 killed.** Each mutant has one failing test (R06 has 3, R09 has 2). The mutants:
  - R01 settle skipped (always outcome_unknown);
  - R02 a read-back still ready reported 200;
  - R03 file_changed answered 200;
  - R04 busy answered import_not_ready;
  - R05 a damaged file at apply recorded failed;
  - R06 a passing check recorded by the service role;
  - R07 a refused check left validating;
  - R08 HR's may_upload without people_costs;
  - R09 the up-front ready check dropped;
  - R10 an apply db_error answered 200.

The scratch container was removed (`docker rm -f t18qa-scratch`). No `t18qa*` container is left.

### Observations (not blocking)

1. **O-1: some sheets cannot be applied by anyone.** This is round 1 observation 2, still open, and it comes from the P1-T04 upload rule, not from this task.
   - The Portal Admin is the only uploader of `creators`, `opportunities` and `brand_contacts`.
   - RLS refuses its rows: the whole row for creators and opportunities, and hidden brands for brand_contacts.
   - So their contact columns now pass the column check (D-1 is fixed), but no one can load those files.
   - Flag to the architect: either the upload rule or the README "Filled by" column should change.
2. **O-2: no test isolates row numbers in the file hash (N10).** The real code does bind them: live R6 (a blank line) and R8g (a moved row number) both gave `file_changed`. But H11's "moved row" case also changes `full_name` (`'P1T18 ' || n`). One assertion with the same values under another row number would pin it.
3. **O-3: no pgTAP file pins the per-person busy lock.** Its shape could be pinned by a source check (`pg_try_advisory_xact_lock` with `v_me` in the key) in `imports.test.sql`. Live R9 and my harness cover the behaviour.
4. **O-4: a stale comment.** `index.ts` says "index.test.ts reads this file and checks that", but there is no `index.test.ts` in `supabase/functions/import/`.

### Commands (main ones; output above)

```
git diff --stat 092c6e0 d9f2a67; git show --stat HEAD~1; git diff --stat 3e00812 c62bd33
sh scratchpad/t18qa2/rebuild.sh                       # private scratch DB (all migrations, seeds, stand-ins)
sh scratchpad/t18qa2/mut/run.sh S00 S02c S02 S03 S04 S10 S15 S24 N01 ... N13
bash scratchpad/t18qa2/mut/busy.sh baseline | N08a N08a.sql | N08b N08b.sql
python -I scratchpad/t18qa2/hmut/hmut.py              # handler.ts mutants, Node shim
bash scratchpad/t18qa2/waitrun2.sh pB.sh live         # reset, t18qa-edge + QA proxy, live2.py, cleanup reset
bash scratchpad/t18qa2/waitrun2.sh pA.sh pgtap        # reset, supabase test db <the 11 files>
gh run list --branch p1-t18; gh run view 51324605585 --log
```

Lock periods: 12:20:50Z to 12:25:41Z (reset, live checks, cleanup reset) and 12:25:41Z to 12:27:20Z (reset, the 11 pgTAP files). I released each one as soon as it ended.

PASS

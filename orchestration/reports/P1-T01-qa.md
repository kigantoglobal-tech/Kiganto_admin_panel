# P1-T01 QA report

Tester: qa-tester (independent). Date: 2026-12-22. Worktree `admin_panel-p1`, branch `p1-foundation`.
Under test: commit `b43dfba` ("Core schema migration and fictional seed (P1-T01)"), diffed against `3d5c566`.
I did not commit or push anything. Every output below is real and was copied from my own runs.

## Environment notes

- `supabase`, `docker`, `node` and `pnpm` were not on this agent's shell PATH. I put the user PATH entries in front of it (`~/scoop/shims`, `AppData/Local/Programs/DockerDesktop/resources/bin`, `AppData/Roaming/npm`, `C:/Program Files/nodejs`). Versions: Supabase CLI 3.7.0, Docker 29.10.2, Node v26.15.1, pnpm 12.30.1. Local DB image: `public.ecr.aws/supabase/postgres:17.12.0.009`.
- I never ran `supabase status`, so no keys were printed (G-06). I used `docker ps` to see the stack. I read no `.env*` file. I ran nothing remote.
- **Other agents committed to this branch while I was testing.** HEAD moved from `b43dfba` to `16aba06` (18:38), then `c2da922`, a merge titled "P1-T01 security follow-ups" (18:44), then `1f46697` (18:48) and `a2edf06`. Here is how that affects this task's files:
  - `16aba06` touches only `LOG.md`, the P1-T08a report and `web/src/lib/{deeplink,format,nav}*`. Its `supabase/` folder is identical to `b43dfba`.
  - `c2da922` changes only `supabase/config.jsonc`, and only in storage: `file_size_limit` 50MiB → 25MiB and `s3_protocol.enabled` true → false. `db.seed.sql_paths` is unchanged.
  - `a2edf06` touches no `supabase/`, types or lockfile path.
  - Reset+test runs 1 and 2 finished before 18:40:30 IST, which is when my throwaway container started (13:10:30 UTC). They therefore ran on `b43dfba`'s `supabase/` content. Run 3 ran on the tip `1f46697`.

## 1. Only the write paths changed

```
$ git diff --name-status 3d5c566 b43dfba
A	orchestration/reports/P1-T01-build.md
M	supabase/config.jsonc
A	supabase/migrations/20261222125112_00_core_schema.sql
A	supabase/seed.sql
M	web/.prettierignore
A	web/src/types/database.ts
$ git diff 3d5c566 b43dfba -- supabase/config.jsonc web/.prettierignore
-      "sql_paths": ["./seed.sql"]
+      "sql_paths": ["./seed/reference.sql", "./seed.sql"]
...
 src/components/ui
+src/types/database.ts
```
Result: the three task paths, the two architect-approved files and the build report. The `config.jsonc` change is the seed-paths line only. **PASS.**

## 2. Migration is byte-identical to `spec/schema.sql`

```
$ cmp spec/schema.sql supabase/migrations/20261222125112_00_core_schema.sql && echo CMP_IDENTICAL
CMP_IDENTICAL
$ sha256sum spec/schema.sql supabase/migrations/*.sql
979857c571e6a9633fa94406f7e45c8e0c8ab2b6d7f800b180dcc1c4e8acf211 *spec/schema.sql
979857c571e6a9633fa94406f7e45c8e0c8ab2b6d7f800b180dcc1c4e8acf211 *supabase/migrations/20261222125112_00_core_schema.sql
```
The file name matches `*_00_core_schema.sql` and it is the only migration. After `python spec/spec.py` (section 6), `cmp` still reports them identical. **PASS.**

## 3. `supabase db reset` and `supabase test db`, three times

Run 1 (on `b43dfba` content):
```
$ supabase db reset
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
$ supabase test db
Target: local stack (127.0.0.1:54322)
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/schema/00_spec_columns.test.sql .. ok
All tests successful.
Files=1, Tests=2460,  8 wallclock secs ( 0.73 usr  0.15 sys +  0.22 cusr  0.69 csys =  1.79 CPU)
Result: PASS
test exit: 0
```
Run 2 (on `b43dfba` content). `grep -n "plan(" 00_spec_columns.test.sql` gives `3:select plan(2460);`.
```
(reset output identical to run 1)
reset exit: 0
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/schema/00_spec_columns.test.sql .. ok
All tests successful.
Files=1, Tests=2460,  5 wallclock secs ( 0.49 usr  0.07 sys +  0.16 cusr  0.38 csys =  1.10 CPU)
Result: PASS
test exit: 0
```
Run 3 (branch tip `1f46697`, at 18:55 IST, with my two new test files):
```
(reset output identical to run 1)
reset exit: 0
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/rls/00_rls_guard.test.sql ........ ok
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/schema/00_spec_columns.test.sql .. ok
/Users/ADMIN/Downloads/admin_panel-p1/supabase/tests/seed/seed_shape.test.sql ......... ok
All tests successful.
Files=3, Tests=2486,  9 wallclock secs ( 0.55 usr  0.15 sys +  0.30 cusr  0.61 csys =  1.61 CPU)
Result: PASS
test exit: 0
```
2486 = 2460 (`00_spec_columns`) + 2 (`00_rls_guard`) + 24 (`seed_shape`).

**Notices.** The CLI printed no notice, warning or error. The CLI may not relay Postgres NOTICEs, so I also replayed the same three files with `psql` in a throwaway container from the same image. It had no published port and never touched the shared stack, and I removed it afterwards.
```
$ docker run -d --rm --name qa_p1t01_scratch ... public.ecr.aws/supabase/postgres:17.12.0.009   (waited for auth schema + anon/authenticated/service_role)
=== supabase/migrations/20261222125112_00_core_schema.sql
exit: 0                       <- psql -v ON_ERROR_STOP=1 -q -X, stdout+stderr captured: empty
=== supabase/seed/reference.sql
exit: 0                       <- empty
=== supabase/seed.sql
exit: 0                       <- empty
=== seed.sql second run (idempotency)
exit: 0
14|6|8|40|13|2|1              <- people|brands|opps|tasks|brand_members|access_grants|domains, unchanged
control: do $$ begin raise notice 'probe-notice'; end $$; create extension if not exists citext ...
NOTICE:  probe-notice
NOTICE:  extension "citext" already exists, skipping
```
So the same `psql` settings do show notices, and the replay produced none. The one notice-prone statement, `create extension if not exists citext`, is silent on a fresh DB because citext is not preinstalled. The seed file can also be re-run safely.

The DB container log for the reset window contains only Supabase stack internals, nothing from this migration or seed:
- `FATAL: role "postgres" does not exist`: the startup healthcheck;
- `relation "realtime.schema_migrations" does not exist`: realtime starting on a fresh DB;
- `relation "supabase_migrations.seed_files" does not exist`: the CLI's seed bookkeeping before the table exists.

**PASS.**

## 4. Seed content (SQL against the reset DB)

All queries ran as `docker exec -i supabase_db_kiganto-os psql -U postgres -At -X`.

People, one per role (compared against `enum_range(null::app_role)`):
```
== A1 people total | distinct roles | app_role enum size
14|14|14
== A2 enum roles with no person (expect none)
== A3 roles held by more than one person (expect none)
== A4 people role -> manager role
KG-0001|founder|Asha Test|(none)|asha.test@kigantoglobal.test
KG-0002|business_head|Bharat Test|founder|bharat.test@kigantoglobal.test
KG-0003|digital_marketing_head|Chitra Test|business_head|chitra.test@kigantoglobal.test
KG-0004|operations_head|Dev Test|business_head|dev.test@kigantoglobal.test
KG-0005|sales_head|Esha Test|business_head|esha.test@kigantoglobal.test
KG-0006|sales_exec|Farhan Test|sales_head|farhan.test@kigantoglobal.test
KG-0007|sales_ops|Gauri Test|sales_head|gauri.test@kigantoglobal.test
KG-0008|account_manager|Harish Test|sales_head|harish.test@kigantoglobal.test
KG-0009|team_lead|Isha Test|digital_marketing_head|isha.test@kigantoglobal.test
KG-0010|employee|Jai Test|team_lead|jai.test@kigantoglobal.test
KG-0011|hr|Kavya Test|business_head|kavya.test@kigantoglobal.test
KG-0012|talent|Lokesh Test|hr|lokesh.test@kigantoglobal.test
KG-0013|finance|Meera Test|business_head|meera.test@kigantoglobal.test
KG-0014|portal_admin|Nikhil Test|business_head|nikhil.test@kigantoglobal.test
```
Brands, opportunities, tasks:
```
== B1 brands total | internal | client
6|1|5
== B2 brands
client|active|green|Demo Foods|demo-foods|https://demo-foods.example|Demo Foods Private Limited (fictional)
client|active|red|Mock Motors|mock-motors|https://mock-motors.example|Mock Motors Private Limited (fictional)
client|paused|amber|Placeholder Fitness|placeholder-fitness|https://placeholder-fitness.example|Placeholder Fitness LLP (fictional)
client|onboarding|green|Sample Skincare|sample-skincare|https://sample-skincare.example|Sample Skincare Private Limited (fictional)
client|active|amber|Test Threads|test-threads|https://test-threads.example|Test Threads LLP (fictional)
internal|active|green|Demo Internal Lab|demo-internal-lab|-|-
== C1 opportunities total | distinct stages
8|8
== C2 opportunities
OPP-0001|lead|Trial Tea Company|Riya Sample|riya.sample@trial-tea.test|5000000|bigint
OPP-0002|contacted|Example Electronics|Kabir Sample|kabir.sample@example-elec.test|8000000|bigint
OPP-0003|c1|Fixture Furniture|Neha Sample|neha.sample@fixture-furniture.test|9000000|bigint
OPP-0004|c2|Stub Apparel|Arjun Sample|arjun.sample@stub-apparel.test|6000000|bigint
OPP-0005|growth_plan|Mockup Jewels|Tara Sample|tara.sample@mockup-jewels.test|12000000|bigint
OPP-0006|proposal|Sandbox Organics|Vikram Sample|vikram.sample@sandbox-organics.test|15000000|bigint
OPP-0007|lost|Dummy Dental Care|Pooja Sample|pooja.sample@dummy-dental.test|7000000|bigint
OPP-0008|nurture|Pretend Pets|Rohan Sample|rohan.sample@pretend-pets.test|4000000|bigint
== D1 tasks total | distinct statuses | task_status enum size | distinct assignees
40|11|11|14
```
FK integrity. Every public FK is validated, no trigger is disabled, and an orphan scan over all 436 FKs finds no orphan rows:
```
== E1 FK constraints not validated (expect 0)
0
== E2 disabled triggers on public tables (expect 0)
0
== E3 FK orphan scan over every public FK
NOTICE:  fks_checked 436 orphan_rows 0
```
Reporting lines. Only the founder has no manager, there are no cycles, and everyone reaches the founder:
```
== F1 people with null manager (expect only founder)
founder
== F2 self-managed (expect 0)
0
== F3 reporting-line cycles (expect 0) and max depth
0|4
== F4 every person reaches the founder (expect 14 | 14)
14|14
== F5 managers inactive or exited (expect 0)
0
```
auth_user_id and emails:
```
== G1 auth_user_id set (expect 0)
0
== G2 people emails outside kigantoglobal.test (expect 0) | allowed domains
0
kigantoglobal.test
```
Money (G-08). The only money column in the seeded tables is `opportunities.expected_monthly_value`, a bigint holding paise. Values run from ₹40,000 to ₹1,50,000 a month, all in whole rupees:
```
== M2 money-like columns in seeded tables: name | type
opportunities|expected_monthly_value|bigint
== M3 opportunity money values: non-null | not multiple of 100 paise | min | max (rupees)
8|0|40000|150000
```
(The schema's `numeric` columns hold rates, counts, positions and scores, such as `gst_rate`, `ctr_28d` and `hours`. None holds money, and all come from the spec.)

Times (G-09). Times are stored as timestamptz and built from IST wall-clock times. Every due time is 18:30 IST and every event time is 11:00 IST, and nothing lies in the future:
```
== T1 task due_at wall clock in IST (expect only 18:30)
18:30|40
== T2 task event times wall clock in IST (expect only 11:00)
11:00
== T3 any task/opp/brand event time in the future (expect 0 0 0)
0|0|0
== T4 task due offset from IST today: min | max | past | today | future
-25|10|16|6|18
== T5 task timestamps out of order (expect 0)
0
== T6 status vs timestamps: status | n | ack | started | submitted | reviewed | approved | closed | first_pass set
draft|2|0|0|0|0|0|0|0
assigned|6|0|0|0|0|0|0|0
acknowledged|4|4|0|0|0|0|0|0
in_progress|8|8|8|0|0|0|0|0
blocked|3|3|3|0|0|0|0|0
submitted|3|3|3|3|0|0|0|0
under_review|3|3|3|3|0|0|0|0
changes_requested|2|2|2|2|2|0|0|0
approved|2|2|2|2|2|2|0|2
closed|6|6|6|6|6|6|6|6
cancelled|1|1|0|0|0|0|0|0
== T7 tasks: blocked without reason/needed_from | cancelled without reason | key pattern bad
0|0|0
```
Consistency:
```
== U1 people whose unit differs from their department unit (expect 0)
(no rows)
== U2 tasks whose unit differs from department unit (expect 0)
0
== U3 brand AM without a matching brand_members account_manager row (expect 0)
0
== U4 amber/red brands without health_reason (expect 0) | brands without AM
0|0
== U5 opportunities: stage | owner role | AM role | lost_at_stage | lost_reason? | nurture_until offset
lead|-|-|-|f|-
contacted|sales_exec|-|-|f|-
c1|sales_exec|account_manager|-|f|-
c2|sales_exec|account_manager|-|f|-
growth_plan|sales_head|account_manager|-|f|-
proposal|sales_exec|account_manager|-|f|-
lost|sales_exec|account_manager|proposal|t|-
nurture|sales_exec|-|-|f|90
== U7 rows in public tables: only reference tables + the seed's own tables
access_grants 2, alert_rules 45, allowed_email_domains 1, brand_members 13, brands 6, business_units 6, departments 14,
kpi_definitions 117, opportunities 8, people 14, role_profiles 14, services 23, settings 22, sheet_template_columns 192,
sheet_templates 19, tasks 40
```

**G-13 (fictional data).** `docs/00-company-profile.md` names the real identifiers that must not appear: Kiganto Global / Kiganto Agency / Kiganto AI Studio, Biganto EdTech, `kiganto.com`, `biganto.org`, `hello@kiganto.com`, `+91 91676 06763`, the Udyog Vihar / Gurugram 122001 address, and `@kiganto.agency` / `@kiganto.ai_studio`. I regex-scanned every seeded row (`row_to_json`) of people, brands, opportunities, tasks, brand_members, access_grants and allowed_email_domains. I checked each pattern against a positive control first:
```
== P1 people.work_phone set (expect 0)
0
controls|t|f|t|t|t|t   (kiganto.com hit | kigantoglobal.test not hit | +91 phone hit | 10-digit hit | PAN hit | .com URL hit)
patterns with hits: none, except my first "@kiganto" handle pattern, which matched the approved
  @kigantoglobal.test emails (false positive); the tightened '@kiganto\.(agency|ai_studio)' -> 0
== P3 every email/url domain used in seeded rows
demo-foods.example, drive.example, dummy-dental.test, example-elec.test, fixture-furniture.test, kigantoglobal.test,
mock-motors.example, mockup-jewels.test, placeholder-fitness.example, pretend-pets.test, sample-skincare.example,
sandbox-organics.test, stub-apparel.test, test-threads.example, trial-tea.test
$ grep -n -i -E "biganto|kiganto\.com|kiganto\.agency|ai_studio|91676|udyog|gurugram|gmail|\+91|\.com\b|\.in\b" supabase/seed.sql
(no matches)
```
- Every domain is a reserved `.test` or `.example` domain.
- Person names are "<first name> Test" and contacts are "<first name> Sample".
- Brand names are built from placeholder words (Demo, Test, Mock, Sample, Placeholder, Trial, Example, Fixture, Stub, Mockup, Sandbox, Dummy, Pretend), and legal names carry "(fictional)". This is the convention in FILE_STRUCTURE.md line 152 ("names like "Asha Test" and brands like "Demo Foods"").
- No phone, PAN, GSTIN or Aadhaar-like value appears.
- The internal brand is fictional ("Demo Internal Lab"), not one of the real internal brands from Q-14.

**PASS.**

## 5. RLS enabled on every table

```
$ ... -c "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity"
0
(public tables: 113; no partitioned, foreign, view or matview relations in public; policies: 0)
```
Probe as the API roles (inside a transaction, rolled back):
```
anon sees people/brands/tasks/opps|0|0|0|0
authenticated sees people/brands/tasks/opps|0|0|0|0
insert into public.brands ... as authenticated -> ERROR:  new row violates row-level security policy for table "brands"
update public.people set full_name = 'X' where true as authenticated -> UPDATE 0
table privileges anon|authenticated on public.people|anon:DELETE, anon:INSERT, anon:REFERENCES, anon:SELECT, anon:TRIGGER, anon:TRUNCATE, anon:UPDATE, authenticated:(same seven)
```
RLS is on everywhere, and with no policies yet it refuses all rows to `anon` and `authenticated`. The Supabase default table privileges, TRUNCATE included, are already tracked as P1-T01 security finding M2 (LOG.md line 45). They are moved into P1-T03's acceptance criteria and are not a P1-T01 defect. **PASS.**

## 6. Web checks and spec regeneration

Spec check (after run 3):
```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
spec.py exit: 0
$ git diff --exit-code -- spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema
git diff exit: 0
$ git status --porcelain --untracked-files=all -- (same paths)     # CI's untracked guard
(empty)
```
Generated types match the schema:
```
$ supabase gen types typescript --local > <scratch>/database.gen.ts      (exit 0; CLI warns --local is the default)
$ cmp <scratch>/database.gen.ts web/src/types/database.ts && echo "RAW == committed"
RAW == committed
$ grep -c "Row: {" web/src/types/database.ts
113
```

**The commit in isolation** (`git archive b43dfba web` into my scratch folder, with `node_modules` borrowed through a junction; see observation 1 for a side effect):
```
$ pnpm lint          -> lint exit: 0
$ pnpm format:check  -> All matched files use Prettier code style!  format:check exit: 0
$ pnpm typecheck     -> ✓ Types generated successfully  typecheck exit: 0
$ pnpm test          -> Test Files 1 passed (1) / Tests 1 passed (1)  test exit: 0
```

**The real worktree** (contains other agents' untracked and modified files):
```
$ pnpm -C web typecheck  -> ✓ Types generated successfully, exit 0
$ pnpm -C web lint       -> exit 0
$ pnpm -C web test       -> Test Files 6 failed | 10 passed (16); Tests 27 failed | 220 passed (247); exit 1
```
All six failing files were untracked work of other agents, not part of P1-T01: `src/app/(auth)/login/google-sign-in-button.test.tsx`, `src/app/(auth)/login/login-error.test.tsx`, `src/lib/__qa__/qa-deeplink.test.ts`, `src/lib/supabase/callback.test.ts`, `src/lib/supabase/proxy.test.ts` and `src/lib/supabase/signout.test.ts`. They come from the P1-T06a and P1-T08a work in progress. At that moment `format:check` also failed, but only on the untracked `src/lib/__qa__/*` files.

The tracked tests only, at the latest tip (`a2edf06`), after the shared `node_modules` settled:
```
$ pnpm -C web lint       -> exit 0
$ pnpm -C web typecheck  -> exit 0
$ pnpm -C web exec vitest run src/app/page.test.tsx src/lib/deeplink.test.ts src/lib/format.test.ts src/lib/nav.test.ts
 Test Files  4 passed (4)
      Tests  88 passed (88)
$ pnpm -C web format:check -> All matched files use Prettier code style!  exit 0   (the __qa__ files had gone by then)
```
P1-T01 changes only `web/src/types/database.ts` (types, no runtime code) and one `.prettierignore` line on the web side. **PASS** for P1-T01. The unit test failures belong to the P1-T06a work in progress and are reported here separately.

## Tests I added (kept)

- `supabase/tests/rls/00_rls_guard.test.sql` (2 assertions, G-02, durable): every public table has RLS enabled; no `DELETE` or `FOR ALL` policy exists (FOR ALL also covers delete).
- `supabase/tests/seed/seed_shape.test.sql` (24 assertions) pins the P1-T01 seed contract that the P1-T07 role files will count against:
  - 14 people, one per `app_role`; only the founder has no manager; everyone reaches the founder; managers are active;
  - `auth_user_id` is null; emails use `@kigantoglobal.test`; no phones; unit matches department;
  - 6 brands with exactly 1 internal; amber and red brands have a reason;
  - 8 opportunities in 8 stages; 40 tasks; blocked and cancelled tasks have their reasons; no future event times; timestamps in order; task unit matches department;
  - G-13 regexes; every email and link domain is `.test` or `.example`; every FK is validated.

  If a later task changes the seed shape, it updates the numbers here with the architect's note in LOG.md.

Negative controls. Each fault was injected in a psql transaction that I rolled back, and the rollback was verified afterwards:
```
RLS off on brands + FOR ALL policy on tasks:
not ok 1 - G-02: every public table has RLS enabled
not ok 2 - G-02: no DELETE or FOR ALL policy on any public table
founder->employee cycle, gmail address, null cancelled_reason, https://real-brand.com, auth_user_id set:
not ok 4 - seed: only the founder has no manager
not ok 5 - seed: every person reaches the founder through manager_id (no cycles, no broken lines)
not ok 7 - seed: people.auth_user_id is left null (linked at first sign-in)
not ok 8 - seed: work emails use the reserved kigantoglobal.test domain
not ok 18 - seed: cancelled tasks say why
not ok 22 - seed: no real company domain, handle, address, personal mail or phone (G-13)
not ok 23 - seed: every email and link uses a reserved .test or .example domain (G-13)
# Looks like you failed 7 tests of 24
after rollback: founder manager null = t | employee email jai.test@kigantoglobal.test | cancelled w/o reason 0 | demo-foods website https://demo-foods.example | auth_user_id set 0
```

## Acceptance criteria

| Criterion | Result | Evidence |
|---|---|---|
| Core schema migration from `spec/schema.sql` | PASS | §2: `cmp` identical, same sha256 |
| `reference.sql` wired before `seed.sql` | PASS | §1 config diff; reset log order; §4 U7 reference rows present |
| Fictional `seed.sql`: 14 people, one per role | PASS | §4 A1–A4 |
| 6 brands incl. 1 internal | PASS | §4 B1–B2 |
| 8 opportunities across stages | PASS | §4 C1–C2 (8 distinct stages) |
| 40 tasks | PASS | §4 D1 |
| `supabase db reset` clean | PASS | §3: exit 0 three times; no notices through psql either |
| `00_spec_columns` passes (2460) | PASS | §3: 2460/2460, three times |
| FK integrity, reporting lines, no `auth_user_id`, paise, IST, G-13 | PASS | §4 E, F, G, M, T, P |
| RLS on every table | PASS | §5 |
| BUILD_PLAN rule 7 check for this commit | PASS | §6 (isolated commit + spec check); real-worktree test failures belong to other tasks |

## Defects

None against P1-T01.

## Observations (not defects)

1. **Side effect of my isolated web run (process note for the architect).**
   - What happened: I ran `pnpm` in the scratch copy with `node_modules` borrowed through a junction. pnpm 12 records the project path in `node_modules/.modules.yaml`, so it re-linked the shared `web/node_modules` from the scratch path. The real worktree's next `pnpm` run then re-linked it back.
   - Which files changed: every entry in `web/node_modules/.pnpm` now has an 18:52–18:53 IST timestamp. Same lockfile and same packages; `git diff b43dfba -- web/package.json web/pnpm-lock.yaml` is empty.
   - What went wrong: one scratch lint run in that window failed with `Cannot find module '@babel/core'`. Another agent running web commands in this worktree between about 18:50 and 18:53 IST could also have seen modules go missing for a moment.
   - Current state: `.modules.yaml` points at the real path again and has not changed since 18:53:13. In the real worktree, lint, typecheck, `format:check` and the 88 tracked tests all pass. I removed the junction and the scratch copy.
   - For next time: isolated web checks should use their own `pnpm install --offline`, not a borrowed `node_modules`.
2. **Build report accuracy (G-19, minor).**
   - The report says `database.ts` was formatted with Prettier. The committed file is the raw `supabase gen types` output (byte-identical to my fresh run), and the architect's `.prettierignore` line keeps it out of `format:check`.
   - The report says "Nothing committed"; `b43dfba` was committed afterwards.
   - Its `pnpm -C web test` figure of "82 passed" included the other builder's files, which were untracked at the time. At `b43dfba` the commit alone has 1 test.

   None of these changes the result.
3. `people.auth_user_id` is `unique` but has no FK to `auth.users`. A deleted auth user would leave a dangling id. This comes from the spec (`spec/spec.py:179`), not from this task. The P1-T06 owner should decide whether the spec needs a reference.
4. Already tracked elsewhere, and confirmed by my probes:
   - `anon` and `authenticated` default privileges, including TRUNCATE → P1-T03 (LOG.md line 45, M2);
   - the guard that keeps `seed.sql` out of production → P1-T23 and P5-T06 (M1).
5. The seed has no contracts, SOWs, sectors or stage history; the builder flagged this. P1-T07 role files that need the contract-service reach path of `can_see_brand` will need those rows added by a later task.
6. Seed dates are relative to IST today, by architect decision. KPI tests that need fixed values must build their own rows, as the build report says.

PASS

# P1-T03 build report, round 1

Apply phase of P1-T03, on branch `p1-t03` (worktree `admin_panel-p1-t03`, from p1-foundation `3f4e757`, then
fast-forwarded to `8a24b35` by `git merge p1-foundation` for P1-T02 and P1-T05 round 2). Draft decisions
applied from LOG.md "P1-T03 | - | DECISION" and the coordinator's apply message. No commit, no push.

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261222143627_02_rls_helpers.sql` | A: grants cutback (P1-T01 M2). B: hidden-column column grants, people column grants (auth_user_id neither readable nor writable). C: schema `private` (4 building blocks). D: 23 helpers, all `security definer`, `stable`, `search_path = public, pg_temp`, revoked from `public` and `anon` |
| `supabase/migrations/20261222143629_03_rls_org.sql` | 33 policies on 11 tables |
| `supabase/migrations/20261222143631_03_rls_clients.sql` | 15 policies on 5 tables |
| `supabase/migrations/20261222143634_03_rls_catalogue.sql` | 18 policies on 6 tables |
| `supabase/migrations/20261222143636_03_rls_sales.sql` | 21 policies on 7 tables |
| `supabase/migrations/20261222143639_03_rls_billing.sql` | 6 policies on 2 tables |
| `supabase/migrations/20261222143641_04_views.sql` | 7 definer accessors in `private`, 7 `security_invoker` views `*_public` |
| `supabase/tests/rls/01_grants.test.sql` | 30 assertions: anon, authenticated, default privileges, hidden columns, people columns, views, accessors |
| `supabase/tests/rls/02_policy_shape.test.sql` | 12 assertions: helpers, policies per table, no DELETE or ALL policy, `(select fn())` wrapping, no JWT or user_metadata |
| `supabase/tests/rls/10_org.test.sql` | 56 assertions (55 matrices for the 14 users) |
| `supabase/tests/rls/11_clients.test.sql` | 26 (25 matrices) |
| `supabase/tests/rls/12_catalogue.test.sql` | 34 (33 matrices) |
| `supabase/tests/rls/13_sales.test.sql` | 34 (33 matrices) |
| `supabase/tests/rls/14_billing.test.sql` | 12 (11 matrices) |
| `web/src/types/database.ts` | Regenerated raw (`supabase gen types typescript --local`): +397 −2, the 7 views and 23 helpers |
| `orchestration/reports/P1-T03-build.md` | This report |

Migration names come from `supabase migration new` (CLI 3.7.0); every timestamp is after `20261222133534_05_audit`.

## What was done (short)

- **Grants cutback** (02 section A): `anon` loses every privilege on tables, sequences and functions in
  `public`; `PUBLIC` loses table privileges and function EXECUTE; `authenticated` loses TRUNCATE, REFERENCES,
  TRIGGER, DELETE and MAINTAIN. `alter default privileges for role postgres in schema public` does the same
  for future objects. A per-schema statement cannot remove the global PUBLIC EXECUTE default on new
  functions, so every function revokes it explicitly and 01_grants fails on any function anon can run.
- **Hidden columns** (02 section B, 04): no table-level SELECT for `authenticated` on `people_private`,
  `people_costs`, `brand_contacts`, `contracts`, `contract_services`, `opportunities`, `proposals`; SELECT is
  granted on every other column. The hidden values are read through `*_public` views (security_invoker)
  that join a definer accessor in `private`, which re-checks access and returns null otherwise.
  `people` has no table-level SELECT either: every column but `auth_user_id` is granted (decision 6).
- **Policies**: 93 (31 tables × select, insert, update), all permissive and `to authenticated`; no DELETE
  or ALL policy; every helper call wrapped as `(select fn(...))`.
- **Draft decisions applied** (LOG.md P1-T03 DECISION and the coordinator's message):
  1. Finance sees email and phone of `brand_contacts` with `is_billing` (accessor `private.brand_contacts_hidden`).
  2. Whoever prepared a proposal (`proposals.prepared_by`) sees its value and monthly_value (`private.proposals_hidden`).
  3. Founder stays read-only on contracts and proposals.
  4. Row policies follow docs/04 §3 where the draft followed the spec's filled-by or rls note:
     - `people` insert and update: HR only (§3 People directory: HR RW, everyone else R), with the guards
       (never the Founder's or Business Head's rows or roles, never HR's own row). The Founder and the
       Business Head lose the write the spec note gave them.
     - `brand_members`, `brand_links`, `client_issues`, `onboarding_items`: the Team Lead write paths are
       removed; the brand's writers only (§3 Brands: Team Lead S).
     - `payments`: Finance and the AM of the invoice's brand (§3 S W), through the new helper
       `can_edit_invoice` (23 helpers now).
     - `monthly_deliverables` update: the SOW's AM and the line's Team Lead (`can_edit_sow_item`; §3 SOW AM
       and Team Lead S W), instead of the Team Lead only.
  5. `people.auth_user_id`: not readable (column grants), and never inserted or updated by authenticated.
- **search_path**: the draft's `search_path = public` became `public, pg_temp`, which P1-T02 round 2's
  `helpers/00_search_path.test.sql` requires for every definer function in `public`.

### Changes during the apply phase, and why

| Change | Kind | Reason |
|---|---|---|
| `studio_categories` policies: `d.id = any ((select public.my_department_ids())::uuid[])` | migration fix, same rule | The first reset failed: `operator does not exist: uuid = uuid[]` (Postgres read `any ((select ...))` as a subquery). The cast makes it an array expression; the call stays wrapped |
| 01_grants: sequence check wrapped in `case when c.relkind = 'S' then has_sequence_privilege(...) end` | test fix | First test run: `"access_grants" is not a sequence` (the planner evaluated the privilege before the relkind filter); 01_grants stopped after 2 of 30 |
| Expectations in 10, 11, 12, 13, 14 | decided policy changes | Only the rows touched by decisions 1 to 5 above (listed per file below). No expectation was changed because of a counting slip: every hand-counted expectation from the draft matched the real seed on the first run |

Expectation changes, all from the decisions, none from the seed:
- 10_org: people insert `founder 42501 | bh 42501` (was 1, 1); people updates: Founder and Business Head now 0
  everywhere; "make someone Business Head/Founder" now only HR 42501; new: `select auth_user_id` refused
  for all 14.
- 11_clients: one fixture contact marked `is_billing`; email and phone `fin 1` (was 0); brand_members and
  brand_links inserts `tl 42501` (was 1); client_issues update `tl 0` (was 1).
- 12_catalogue: monthly_deliverables update `am 1` on both lines (was 0).
- 13_sales: proposal value and monthly_value `exec 1 | tl 1` (was 0, 0); onboarding_items update `tl 0` (was 1).
- 14_billing: payments insert `hos 1` (the AM of that brand), payments update `am 1` (were 42501 and 0).

## Commands run and real output

### Incident: database reset under my lock (results re-run)

I took `dblock` at 14:46:47Z (after waiting about 8 minutes for P1-T06). At about 14:51Z the P1-T06
builder reset the shared database from its own worktree while I held the lock. That reset stopped partway
and left only migrations 00, 01 and 05 with no seed. My first set of results (reset at about 14:47Z, test
run, type generation, matrix and mutation probes) came before it. Two checks I ran around 14:51Z read the
blank database and were thrown away. **Everything below was re-run after the incident**: reset at
14:52:08Z, `supabase test db` at 14:52:49Z, state probe, all five matrix probes, mutation probe, and type
generation (identical byte for byte to the first one). The lock was released at 14:53:34Z.

### supabase db reset (from admin_panel-p1-t03, 14:52:08Z to 14:52:49Z)

```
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
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Restarting containers...
Finished supabase db reset on branch p1-t03.
{"version":"","message":"Reset local database.","target":{"kind":"local","host":"127.0.0.1","port":54322}}
```

First reset attempt, before the fix (output kept for the record):

```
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
{"target":{"kind":"local","host":"127.0.0.1","port":54322},"_tag":"Error","error":{"code":"MigrationApplyError","message":"ERROR: operator does not exist: uuid = uuid[] (SQLSTATE 42883)\nAt statement: 31\ncreate policy studio_categories_insert on public.studio_categories for insert to authenticated\n  with check (\n    (select public.my_role()) = 'team_lead'\n    and exists (select 1 from public.departments d\n                where d.code = 'studio' and d.id = any ((select public.my_department_ids()))))"}}
```

### supabase test db (14:52:49Z to 14:53:02Z)

```
Target: local stack (127.0.0.1:54322)
supabase/tests/helpers/00_search_path.test.sql .... ok
supabase/tests/helpers/01_identity.test.sql ....... ok
supabase/tests/helpers/02_working_time.test.sql ... ok
supabase/tests/helpers/qa_p1t02_probes.test.sql ... ok
supabase/tests/rls/00_rls_guard.test.sql .......... ok
supabase/tests/rls/01_grants.test.sql ............. ok
supabase/tests/rls/02_policy_shape.test.sql ....... ok
supabase/tests/rls/10_org.test.sql ................ ok
supabase/tests/rls/11_clients.test.sql ............ ok
supabase/tests/rls/12_catalogue.test.sql .......... ok
supabase/tests/rls/13_sales.test.sql .............. ok
supabase/tests/rls/14_billing.test.sql ............ ok
supabase/tests/schema/00_spec_columns.test.sql .... ok
supabase/tests/seed/seed_shape.test.sql ........... ok
supabase/tests/triggers/audit.test.sql ............ ok
supabase/tests/triggers/qa_p1t05_probes.test.sql .. 
# Failed test 3: "masked columns per table match spec/schema.json pii flags plus the secret-like list"
#         have: {"brand_contacts:id,email,phone","candidates:id,email","creators:id,contact_email,contact_phone","hr_requests:id,summary","integration_connections:id,secret_ref","joiner_setups:id,draft","leave_requests:id,reason","meeting_participants:id,external_email","opportunities:id,contact_email,contact_phone","people_costs:id,monthly_cost","people_private:person_id,personal_email,personal_phone,date_of_birth,emergency_contact","push_subscriptions:id,auth,p256dh"}
#         want: {"brand_contacts:id,email,phone","candidates:id,email","creators:id,contact_email,contact_phone","hr_requests:id,summary","integration_connections:id,secret_ref","leave_requests:id,reason","meeting_participants:id,external_email","opportunities:id,contact_email,contact_phone","people_costs:id,monthly_cost","people_private:person_id,personal_email,personal_phone,date_of_birth,emergency_contact","push_subscriptions:id,auth,p256dh"}
# Failed test 11: "only postgres and service_role may insert into audit_log; authenticated and anon may not"
#         have: {"anon=refused 42501","authenticated=refused 42501","postgres=refused 42501","service_role=refused 42501"}
#         want: {"anon=refused 42501","authenticated=refused 42501",postgres=allowed,service_role=allowed}
# Looks like you failed 2 tests of 27
Failed 2/27 subtests 

Test Summary Report
-------------------
supabase/tests/triggers/qa_p1t05_probes.test.sql (Wstat: 0 Tests: 27 Failed: 2)
  Failed tests:  3, 11
Files=16, Tests=2962,  9 wallclock secs ( 0.53 usr  0.08 sys +  0.38 cusr  0.38 csys =  1.37 CPU)
Result: FAIL
error running container: exit 1
```

The only failures are in `supabase/tests/triggers/qa_p1t05_probes.test.sql`, tests 3 and 11. The coordinator
said they fail by design until QA's round 2 (the P1-T05 round 2 changes for joiner_setups masking and the
audit_log insert guard). I did not edit that file. Every other file passes: 2962 tests in 16 files, of which
my new rls files add 204 (30 + 12 + 56 + 26 + 34 + 34 + 12).

First run, before the 01_grants fix:

```
psql:supabase/tests/rls/01_grants.test.sql:22: ERROR:  "access_grants" is not a sequence
supabase/tests/rls/01_grants.test.sql ............. 
supabase/tests/rls/01_grants.test.sql           (Wstat: 768 (exited 3) Tests: 2 Failed: 0)
  Parse errors: Bad plan.  You planned 30 tests but ran 2.
```

### State of the database after the reset (psql as postgres, read only)

```
-- migrations loaded
string_agg
20261222125112_00_core_schema, 20261222133231_01_helpers, 20261222133534_05_audit, 20261222143627_02_rls_helpers, 20261222143629_03_rls_org, 20261222143631_03_rls_clients, 20261222143634_03_rls_catalogue, 20261222143636_03_rls_sales, 20261222143639_03_rls_billing, 20261222143641_04_views
(1 row)
-- policies on the 31 P1-T03 tables, by command
cmd | count
INSERT | 31
SELECT | 31
UPDATE | 31
(3 rows)
-- DELETE or ALL policies anywhere in public
count
0
(1 row)
-- anon: relations and functions in public with any privilege
relations | functions
0 | 0
(1 row)
-- authenticated: (relation, privilege) pairs in public with DELETE, TRUNCATE, REFERENCES, TRIGGER or MAINTAIN
count
0
(1 row)
-- default privileges of postgres in public (future objects)
defaclobjtype | defaclacl
S | {postgres=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres}
f | {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
r | {postgres=arwdDxtm/postgres,authenticated=arw/postgres,service_role=arwdDxtm/postgres}
(3 rows)
-- tables without table-level SELECT for authenticated
string_agg
brand_contacts, contract_services, contracts, opportunities, people, people_costs, people_private, proposals
(1 row)
-- the *_public views
string_agg
brand_contacts_public security_invoker=true; contract_services_public security_invoker=true; contracts_public security_invoker=true; opportunities_public security_invoker=true; people_costs_public security_invoker=true; people_private_public security_invoker=true; proposals_public security_invoker=true
(1 row)
-- one policy as Postgres prints it (helper calls wrapped)
qual
( SELECT can_edit_invoice(payments.invoice_id) AS can_edit_invoice)
(1 row)
```

The default privileges show `authenticated=arw` on new tables (no d, D, x, t, m) and no `anon` entry for tables,
sequences or functions.

### Spec check

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
$ git diff --exit-code --stat -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
(no output, exit 0)
$ git status --porcelain --untracked-files=all -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
(no output)
```

### Types

```
$ supabase gen types typescript --local > web/src/types/database.ts
Connecting to 127.0.0.1 54322
Generated TypeScript is unformatted. Format it with:
  npx oxfmt <generated-file.ts>
$ git diff --stat -- web/src/types/database.ts
 web/src/types/database.ts | 399 +++++++++++++++++++++++++++++++++++++++++++++-
 1 file changed, 397 insertions(+), 2 deletions(-)
```

Left raw (unformatted), as asked. The regeneration after the incident was compared with `cmp`: identical.

### Not run (at first), now run

The web gates were not run in the first pass (no `web/node_modules`, pnpm not on PATH). They were run after the
commit, with the coordinator's PATH and an offline install: see "Web gates" at the end. All pass.

## Matrix per module (real output, the 14 seeded users)

Each block is one test: its description, then the result per user in the order founder, bh (Business
Head), dmh (Digital Marketing Head), oh (Operations Head), hos (Head of Sales), exec (Sales executive), ops
(Sales Ops), am (Account Manager), tl (Team Lead, social media), emp (Employee), hr, talent, fin (Finance),
admin (Portal Admin). A number is the rows read or changed; 42501 is refused. Produced by running each test
file with every `is(pg_temp.matrix(...), want, ...)` replaced by a function that prints the matrix and
`DIFF want:` when it differs; no DIFF line appeared in any module (157 matrices).

Sign-in method (used by every module test): inside the test transaction, as postgres,
`update public.people set auth_user_id = id` for the 14 seeded ids; `pg_temp.run_as(id, sql)` sets
`request.jwt.claims` to `{"sub": id, "role": "authenticated"}`, runs `set local role authenticated`,
executes the statement, always rolls it back (SQLSTATE XT003), resets the role and clears the claims.

### Organisation (11 tables): supabase/tests/rls/10_org.test.sql

```
business_units: everyone reads every unit
    founder 6 | bh 6 | dmh 6 | oh 6 | hos 6 | exec 6 | ops 6 | am 6 | tl 6 | emp 6 | hr 6 | talent 6 | fin 6 | admin 6
departments: everyone reads every department
    founder 14 | bh 14 | dmh 14 | oh 14 | hos 14 | exec 14 | ops 14 | am 14 | tl 14 | emp 14 | hr 14 | talent 14 | fin 14 | admin 14
people: everyone reads the directory
    founder 14 | bh 14 | dmh 14 | oh 14 | hos 14 | exec 14 | ops 14 | am 14 | tl 14 | emp 14 | hr 14 | talent 14 | fin 14 | admin 14
people_private rows: HR and the Founder only
    founder 2 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0
people_private.personal_email: HR only
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0
people_private.personal_phone: HR only
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0
people_private.date_of_birth: HR only
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0
people_private.emergency_contact: HR only
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0
people_private.documents_due_on: HR only
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0
people_private.documents_complete: HR and the Founder (the Founder's only field)
    founder 2 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0
people_costs rows: Founder, Business Head, Finance
    founder 2 | bh 2 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0
people_costs.monthly_cost: Founder, Business Head, Finance
    founder 2 | bh 2 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0
access_grants: own grants; Founder, Business Head, Portal Admin read all
    founder 3 | bh 3 | dmh 0 | oh 2 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 1 | hr 0 | talent 0 | fin 0 | admin 3
delegations: both people, their managers, HR, Founder, Business Head
    founder 2 | bh 2 | dmh 1 | oh 0 | hos 1 | exec 1 | ops 0 | am 0 | tl 1 | emp 1 | hr 2 | talent 1 | fin 0 | admin 0
allowed_email_domains: Portal Admin and Founder
    founder 2 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 2
holidays: everyone reads
    founder 1 | bh 1 | dmh 1 | oh 1 | hos 1 | exec 1 | ops 1 | am 1 | tl 1 | emp 1 | hr 1 | talent 1 | fin 1 | admin 1
sectors: everyone reads
    founder 1 | bh 1 | dmh 1 | oh 1 | hos 1 | exec 1 | ops 1 | am 1 | tl 1 | emp 1 | hr 1 | talent 1 | fin 1 | admin 1
studio_categories: everyone reads
    founder 1 | bh 1 | dmh 1 | oh 1 | hos 1 | exec 1 | ops 1 | am 1 | tl 1 | emp 1 | hr 1 | talent 1 | fin 1 | admin 1
people_private.personal_email: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
people_private.personal_phone: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
people_private.date_of_birth: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
people_private.emergency_contact: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
people_private.documents_due_on: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
people_costs.monthly_cost: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
people.auth_user_id: not readable by any of the 14 (LOG.md P1-T03 decision 6)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
business_units insert: Founder, Business Head, Portal Admin
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 1
business_units update: Founder, Business Head, Portal Admin
    founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 1
departments insert: Founder, Business Head, HR, Portal Admin
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 1
departments update: Founder, Business Head, HR, Portal Admin
    founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 1 | talent 0 | fin 0 | admin 1
people insert: HR only (docs/04 §3 People directory)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501
people update (an employee): HR only; nobody edits their own row through the directory
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 1 | talent 0 | fin 0 | admin 0
people update (HR's own row): not by HR, nor anyone else
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
people update (the Business Head's row): nobody, HR included
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
people update (the Founder's row): nobody, the Founder included
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
people update (make someone Business Head): HR refused by the check, nobody else reaches the row
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0
people update (make someone Founder): HR refused by the check, nobody else reaches the row
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0
people update of auth_user_id: refused for all 14 (only the P1-T06 trigger links accounts)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
people insert with auth_user_id: refused for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
people_private insert: HR only
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501
people_private update: HR only (the Founder reads, never writes)
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 1 | talent 0 | fin 0 | admin 0
people_costs insert: Finance only
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501
people_costs update: Finance only
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0
access_grants insert: nobody directly (approved access requests only)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
access_grants update: nobody directly
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
delegations insert (from the Team Lead): the Team Lead, their line, HR, Founder, Business Head
    founder 1 | bh 1 | dmh 1 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 1 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501
delegations update: not the person it is delegated to
    founder 1 | bh 1 | dmh 1 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 0 | hr 1 | talent 0 | fin 0 | admin 0
allowed_email_domains insert: Portal Admin and Founder
    founder 1 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 1
holidays insert: HR only
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501
sectors insert: Portal Admin only
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 1
studio_categories insert: nobody while no seeded Team Lead reaches Studio
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
studio_categories insert: the Team Lead once they lead Studio
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 1 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
studio_categories update: the Studio Team Lead only
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
people delete: refused for all 14 (G-02)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
business_units: the exited Employee reads nothing
    founder 6 | bh 6 | dmh 6 | oh 6 | hos 6 | exec 6 | ops 6 | am 6 | tl 6 | emp 0 | hr 6 | talent 6 | fin 6 | admin 6
people: the exited Employee reads nothing
    founder 14 | bh 14 | dmh 14 | oh 14 | hos 14 | exec 14 | ops 14 | am 14 | tl 14 | emp 0 | hr 14 | talent 14 | fin 14 | admin 14
```

### Clients (5 tables): supabase/tests/rls/11_clients.test.sql

```
brands, seed only: Founder, Business Head, Head of Sales, Sales Ops, Finance all; AM own; members their brands
    founder 6 | bh 6 | dmh 1 | oh 0 | hos 6 | exec 0 | ops 6 | am 4 | tl 4 | emp 3 | hr 0 | talent 0 | fin 6 | admin 0
brands with contracts: DMH adds Agency-served brands, OH Studio and Tech (grants), the Team Lead social media brands; not the ended contract's brand; the Employee's home department adds nothing
    founder 6 | bh 6 | dmh 3 | oh 2 | hos 6 | exec 0 | ops 6 | am 4 | tl 5 | emp 3 | hr 0 | talent 0 | fin 6 | admin 0
brands with exceptions: the observer and the live grant see their brand; the expired grant and the ended membership give nothing
    founder 6 | bh 6 | dmh 3 | oh 2 | hos 6 | exec 0 | ops 6 | am 4 | tl 5 | emp 3 | hr 1 | talent 1 | fin 6 | admin 0
brand_contacts rows: same as the brand
    founder 3 | bh 3 | dmh 2 | oh 1 | hos 3 | exec 0 | ops 3 | am 2 | tl 3 | emp 2 | hr 1 | talent 1 | fin 3 | admin 0
brand_contacts.email: members except observers, the brand's AM, Head of Sales, Founder, Business Head; Finance the billing contact only
    founder 3 | bh 3 | dmh 1 | oh 0 | hos 3 | exec 0 | ops 0 | am 2 | tl 3 | emp 2 | hr 0 | talent 0 | fin 1 | admin 0
brand_contacts.phone: members except observers, the brand's AM, Head of Sales, Founder, Business Head; Finance the billing contact only
    founder 3 | bh 3 | dmh 1 | oh 0 | hos 3 | exec 0 | ops 0 | am 2 | tl 3 | emp 2 | hr 0 | talent 0 | fin 1 | admin 0
brand_contacts.email: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brand_contacts.phone: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brand_members: same as the brand (ended memberships stay visible as history)
    founder 15 | bh 15 | dmh 8 | oh 5 | hos 15 | exec 0 | ops 15 | am 11 | tl 14 | emp 10 | hr 3 | talent 4 | fin 15 | admin 0
brand_links: same as the brand
    founder 2 | bh 2 | dmh 1 | oh 1 | hos 2 | exec 0 | ops 2 | am 1 | tl 1 | emp 1 | hr 0 | talent 1 | fin 2 | admin 0
client_issues: same as the brand
    founder 2 | bh 2 | dmh 1 | oh 0 | hos 2 | exec 0 | ops 2 | am 1 | tl 2 | emp 2 | hr 0 | talent 0 | fin 2 | admin 0
brands insert: Founder, Business Head, Head of Sales
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brands update (demo-foods): Founder, Business Head, Head of Sales, its AM; readers cannot
    founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
brands update (demo-internal-lab): its AM is the DMH; the other AM cannot
    founder 1 | bh 1 | dmh 1 | oh 0 | hos 1 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
brands update (hand the brand to another AM): not by the AM
    founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 42501 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
brand_contacts insert: the brand's writers
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brand_contacts update: the brand's writers
    founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
brand_members insert (a social media executor on mock-motors): the brand's writers only (§3 Brands: Team Lead S, read)
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brand_members insert (someone from another department): the brand's writers only
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brand_links insert (demo-foods): the brand's writers only; the Team Lead who sees it cannot
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brand_links insert (placeholder-fitness): its AM is the Head of Sales; nobody else
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
client_issues insert: the brand's writers
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
client_issues update (demo-internal-lab): its writers (its AM is the DMH); the Team Lead who sees it cannot
    founder 1 | bh 1 | dmh 1 | oh 0 | hos 1 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
brands delete: refused for all 14 (G-02)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brands: the exited Employee reads nothing
    founder 6 | bh 6 | dmh 3 | oh 2 | hos 6 | exec 0 | ops 6 | am 4 | tl 5 | emp 0 | hr 1 | talent 1 | fin 6 | admin 0
```

### Catalogue (6 tables): supabase/tests/rls/12_catalogue.test.sql

```
services: everyone reads the catalogue
    founder 23 | bh 23 | dmh 23 | oh 23 | hos 23 | exec 23 | ops 23 | am 23 | tl 23 | emp 23 | hr 23 | talent 23 | fin 23 | admin 23
contracts rows: Founder, Business Head, Head of Sales, Finance, the brand's AM
    founder 3 | bh 3 | dmh 0 | oh 0 | hos 3 | exec 0 | ops 0 | am 2 | tl 0 | emp 0 | hr 0 | talent 0 | fin 3 | admin 0
contracts.monthly_fee: the fee audience
    founder 3 | bh 3 | dmh 0 | oh 0 | hos 3 | exec 0 | ops 0 | am 2 | tl 0 | emp 0 | hr 0 | talent 0 | fin 3 | admin 0
contracts.one_time_fee: the fee audience
    founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0
contracts.performance_terms: the fee audience
    founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0
contract_services rows: the fee audience plus the delivery teams of the brand; not Sales Ops
    founder 6 | bh 6 | dmh 5 | oh 5 | hos 6 | exec 0 | ops 0 | am 5 | tl 5 | emp 2 | hr 0 | talent 0 | fin 6 | admin 0
contract_services_public: delivery teams see the brand and the service names
    founder 6 | bh 6 | dmh 5 | oh 5 | hos 6 | exec 0 | ops 0 | am 5 | tl 5 | emp 2 | hr 0 | talent 0 | fin 6 | admin 0
contract_services.monthly_fee: the fee audience only
    founder 5 | bh 5 | dmh 0 | oh 0 | hos 5 | exec 0 | ops 0 | am 4 | tl 0 | emp 0 | hr 0 | talent 0 | fin 5 | admin 0
contract_services.one_time_fee: the fee audience only
    founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0
sows: Founder, Business Head, Head of Sales, Finance all; DMH, OH, AM, Team Lead, Employee scoped; Sales none
    founder 2 | bh 2 | dmh 1 | oh 2 | hos 2 | exec 0 | ops 0 | am 2 | tl 1 | emp 1 | hr 0 | talent 0 | fin 2 | admin 0
sow_items: same as the SOW
    founder 3 | bh 3 | dmh 2 | oh 3 | hos 3 | exec 0 | ops 0 | am 3 | tl 2 | emp 2 | hr 0 | talent 0 | fin 3 | admin 0
monthly_deliverables: same as the brand
    founder 2 | bh 2 | dmh 2 | oh 2 | hos 2 | exec 0 | ops 2 | am 2 | tl 2 | emp 2 | hr 0 | talent 0 | fin 2 | admin 0
contracts.monthly_fee: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
contracts.one_time_fee: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
contracts.performance_terms: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
contract_services.monthly_fee: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
contract_services.one_time_fee: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
services update: Business Head and Portal Admin
    founder 0 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 1
contracts insert: Business Head, Head of Sales, Finance (Founder and AM read only)
    founder 42501 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501
contracts update: Business Head, Head of Sales, Finance
    founder 0 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0
contract_services insert: Business Head, Head of Sales, Finance
    founder 42501 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501
contract_services update: Business Head, Head of Sales, Finance
    founder 0 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0
sows insert (for OPP-0004): the opportunity's AM only
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
sows update: the brand's AM only
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
sow_items insert (a social media line): the AM and the social media Team Lead
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 1 | tl 1 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
sow_items insert (a Tech line): the AM, not the social media Team Lead
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
sow_items update (the social media line): the AM and the social media Team Lead
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
sow_items update (the Studio line): the AM, not the social media Team Lead
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
monthly_deliverables update (the social media line): the SOW's AM and the line's Team Lead (§3 SOW: AM and Team Lead S W)
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
monthly_deliverables update (the Studio line): the SOW's AM; not the social media Team Lead
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
monthly_deliverables insert: nobody signed in (the monthly job writes them)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
contracts delete: refused for all 14 (G-02)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
sows: the exited Employee reads nothing
    founder 2 | bh 2 | dmh 1 | oh 2 | hos 2 | exec 0 | ops 0 | am 2 | tl 1 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0
```

### Sales (7 tables): supabase/tests/rls/13_sales.test.sql

```
opportunities: Founder, Business Head, Head of Sales, Sales Ops, Finance all; Sales executive own; AM assigned; Team Lead none
    founder 8 | bh 8 | dmh 0 | oh 0 | hos 8 | exec 6 | ops 8 | am 5 | tl 0 | emp 0 | hr 0 | talent 0 | fin 8 | admin 0
opportunities.contact_email: the people who work the lead; not Finance
    founder 8 | bh 8 | dmh 0 | oh 0 | hos 8 | exec 6 | ops 8 | am 5 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
opportunities.contact_phone: the people who work the lead; not Finance
    founder 8 | bh 8 | dmh 0 | oh 0 | hos 8 | exec 6 | ops 8 | am 5 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
opportunity_stage_history: same as the opportunity
    founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 1 | ops 2 | am 2 | tl 0 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0
calls: same as the opportunity (sales call) or the brand (account review)
    founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 1 | ops 2 | am 1 | tl 1 | emp 1 | hr 0 | talent 0 | fin 2 | admin 0
growth_plans: same as the opportunity, plus the Team Lead who prepares it
    founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 1 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0
proposals: same as the opportunity, plus whoever prepares it
    founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 2 | ops 2 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0
proposals.value: Founder, Business Head, Head of Sales, Finance, the AM, and whoever prepared it (the Sales executive P2, the Team Lead P1)
    founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 1 | ops 0 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0
proposals.monthly_value: Founder, Business Head, Head of Sales, Finance, the AM, and whoever prepared it
    founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 1 | ops 0 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0
proposal_follow_ups: same as the proposal
    founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 1 | ops 1 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0
onboarding_items: same as the brand
    founder 2 | bh 2 | dmh 1 | oh 0 | hos 2 | exec 0 | ops 2 | am 1 | tl 1 | emp 1 | hr 0 | talent 0 | fin 2 | admin 0
opportunities.contact_email: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
opportunities.contact_phone: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
proposals.value: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
proposals.monthly_value: refused on the base table for all 14
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
opportunities insert (a lead owned by the Sales executive): Business Head, Head of Sales, Sales Ops, that executive
    founder 42501 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 1 | ops 1 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
opportunities insert (an upsell assigned to the AM): Business Head, Head of Sales, Sales Ops, that AM
    founder 42501 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 1 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
opportunities update (OPP-0003): Business Head, Head of Sales, Sales Ops, owner, AM; Founder and Finance read only
    founder 0 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 1 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
opportunities update (OPP-0005, owned by the Head of Sales): not the Sales executive
    founder 0 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
opportunities update (hand OPP-0003 to another owner): refused to the owner, who would lose it
    founder 0 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 42501 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
opportunity_stage_history insert: nobody signed in (the stage trigger writes it)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
opportunity_stage_history update (the note): who edits the opportunity
    founder 0 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 1 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
calls insert (account review on test-threads): the brand's writers
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
calls insert (C1 on OPP-0002): who edits the opportunity
    founder 42501 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 1 | ops 1 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
growth_plans update: who edits the opportunity; the preparing Team Lead reads only
    founder 0 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
proposals insert (OPP-0006): who edits the opportunity
    founder 42501 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 1 | ops 1 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
proposals update: who edits the opportunity; the Founder reads only
    founder 0 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 1 | ops 1 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
proposal_follow_ups insert: who edits the opportunity
    founder 42501 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 1 | ops 1 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
onboarding_items update (sample-skincare): the brand's writers
    founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
onboarding_items update (demo-internal-lab): its writers (its AM is the DMH); the Team Lead who sees it cannot (§3 Brands)
    founder 1 | bh 1 | dmh 1 | oh 0 | hos 1 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
onboarding_items insert: nobody signed in (generated when onboarding starts)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
opportunities delete: refused for all 14 (G-02)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
opportunities: the exited Sales executive reads nothing
    founder 8 | bh 8 | dmh 0 | oh 0 | hos 8 | exec 0 | ops 8 | am 5 | tl 0 | emp 0 | hr 0 | talent 0 | fin 8 | admin 0
```

### Billing (2 tables): supabase/tests/rls/14_billing.test.sql

```
invoices: Founder, Business Head, Head of Sales, Finance, the brand's AM
    founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0
payments: same as the invoice
    founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0
invoices insert (demo-foods): Finance and the brand's AM
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501
invoices insert (placeholder-fitness): Finance and its AM (the Head of Sales), not another AM
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501
invoices update (demo-foods): Finance and the brand's AM; the readers cannot
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0
invoices update (move it to a brand the AM does not manage): refused to the AM
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 42501 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0
payments insert (placeholder-fitness invoice): Finance and the brand's AM (the Head of Sales), not another AM (§3 S W)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501
payments update (demo-foods invoice): Finance and the brand's AM; the readers cannot
    founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0
invoices delete: refused for all 14 (G-02)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
payments delete: refused for all 14 (G-02)
    founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
invoices: the exited Finance user reads nothing
    founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0
```

### The tests catch a loosened rule (mutation probe)

The clients probe again, after three deliberate weakenings inside the same rolled-back transaction:
`brands_select using (true)`, `grant select on brand_contacts to authenticated`, and a Team Lead path on
`brand_links_insert`. 8 matrices report DIFF:

```
brands, seed only: Founder, Business Head, Head of Sales, Sales Ops, Finance all; AM own; members their brands
    founder 6 | bh 6 | dmh 6 | oh 6 | hos 6 | exec 6 | ops 6 | am 6 | tl 6 | emp 6 | hr 6 | talent 6 | fin 6 | admin 6
    DIFF want: founder 6 | bh 6 | dmh 1 | oh 0 | hos 6 | exec 0 | ops 6 | am 4 | tl 4 | emp 3 | hr 0 | talent 0 | fin 6 | admin 0
brands with contracts: DMH adds Agency-served brands, OH Studio and Tech (grants), the Team Lead social media brands; not the ended contract's brand; the Employee's home department adds nothing
    founder 6 | bh 6 | dmh 6 | oh 6 | hos 6 | exec 6 | ops 6 | am 6 | tl 6 | emp 6 | hr 6 | talent 6 | fin 6 | admin 6
    DIFF want: founder 6 | bh 6 | dmh 3 | oh 2 | hos 6 | exec 0 | ops 6 | am 4 | tl 5 | emp 3 | hr 0 | talent 0 | fin 6 | admin 0
brands with exceptions: the observer and the live grant see their brand; the expired grant and the ended membership give nothing
    founder 6 | bh 6 | dmh 6 | oh 6 | hos 6 | exec 6 | ops 6 | am 6 | tl 6 | emp 6 | hr 6 | talent 6 | fin 6 | admin 6
    DIFF want: founder 6 | bh 6 | dmh 3 | oh 2 | hos 6 | exec 0 | ops 6 | am 4 | tl 5 | emp 3 | hr 1 | talent 1 | fin 6 | admin 0
brand_contacts.email: refused on the base table for all 14
    founder 3 | bh 3 | dmh 2 | oh 1 | hos 3 | exec 0 | ops 3 | am 2 | tl 3 | emp 2 | hr 1 | talent 1 | fin 3 | admin 0
    DIFF want: founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brand_contacts.phone: refused on the base table for all 14
    founder 3 | bh 3 | dmh 2 | oh 1 | hos 3 | exec 0 | ops 3 | am 2 | tl 3 | emp 2 | hr 1 | talent 1 | fin 3 | admin 0
    DIFF want: founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brand_links insert (demo-foods): the brand's writers only; the Team Lead who sees it cannot
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 1 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
    DIFF want: founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brand_links insert (placeholder-fitness): its AM is the Head of Sales; nobody else
    founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 1 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
    DIFF want: founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501
brands: the exited Employee reads nothing
    founder 6 | bh 6 | dmh 6 | oh 6 | hos 6 | exec 6 | ops 6 | am 6 | tl 6 | emp 6 | hr 6 | talent 6 | fin 6 | admin 6
    DIFF want: founder 6 | bh 6 | dmh 3 | oh 2 | hos 6 | exec 0 | ops 6 | am 4 | tl 5 | emp 0 | hr 1 | talent 1 | fin 6 | admin 0
```

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| 04 §3 rows for these modules hold in pgTAP for the 14 seeded users | 10_org to 14_billing pass (162 assertions, 157 of them per-user matrices); matrices above; the mutation probe shows a loosened rule fails them |
| Grants cut back: `anon` has no table privileges | 01_grants tests 1 to 5 (tables and views, columns, sequences, functions in public, private, work, audit; no usage on private); state probe: anon 0 relations, 0 functions |
| `authenticated` has no TRUNCATE, REFERENCES, TRIGGER or DELETE | 01_grants tests 6 and 7 (MAINTAIN too, column REFERENCES too); state probe: 0 pairs |
| Default privileges for future tables match | 01_grants tests 8 to 13 (`pg_default_acl`, and a probe table and sequence created in the test); state probe: `authenticated=arw`, no anon |
| Tables with hidden columns have no table-level SELECT (column grants or views) | 01_grants tests 14 to 24 (no table-level SELECT, exact non-selectable list per table, people's SELECT, INSERT and UPDATE columns), 25 to 28 (views exist, security_invoker, read-only, selectable), 29 and 30 (accessors); the module tests read each hidden column through its view and are refused on the base table for all 14 |
| Policies call helpers as `(select fn())` | 02_policy_shape test 11 (regex over `pg_policies`: every helper call is a `SELECT fn(` call); example from the database: `( SELECT can_edit_invoice(payments.invoice_id) AS can_edit_invoice)` |
| `anon` cannot execute them | 02_policy_shape test 3 (the 23 helpers plus current_person_id, my_role, is_top, in_line_of); 01_grants test 4 (every function) |
| G-02: no delete policy | 02_policy_shape tests 8 and 10 (exactly INSERT, SELECT, UPDATE per table; no DELETE or ALL in public); delete refused for all 14 in each module test |
| Helpers: security definer, stable, search_path | 02_policy_shape tests 2 and 4; helpers/00_search_path passes (pg_temp last) |

## TODO(Q-xx) defaults used

- **TODO(Q-35)**, Operations Head's units (`can_see_brand` in 02): the Operations Head reaches units through
  `access_grants` (seed: Studio and Tech). The safe default also names AI Studio, which needs one more grant
  row, not code.
- **TODO(Q-34)**, SOW owner (`sows` policies in 03_rls_catalogue): the AM writes SOW headers and Team Leads
  write lines for their departments.
- **TODO(Q-28)**, people costs (`people_costs` policies in 03_rls_org): the Founder, Business Head and Finance
  read; Finance writes.

## Anything outside the write paths that is needed

- No file outside the write paths was changed. `web/src/types/database.ts` was regenerated as the coordinator
  asked. LOG.md was not touched (the architect writes the entry).
- **P1-T06 and P1-T08**: authenticated can no longer read `people.auth_user_id`, and `select *` on `people`
  through PostgREST is refused (column grants). Code that looks up the signed-in person by `auth_user_id`
  as the user must use `current_person_id()` or a definer function (decision 6 says `me()`).
- **P1-T08 and the web app**: hidden-column tables (and `people`) must be written with
  `Prefer: return=minimal` and read through the `*_public` views or explicit column lists (decision 8).
- **P1-T04b**: the writes taken out here because §3 rules the rows: the Founder and Business Head on
  `people`, the Team Lead on brand_members, brand_links, client_issues and onboarding_items, and column
  limits (for example the AM on payments, which the spec fills by finance).
- **Shared stack**: in Git Bash, `docker` is not on PATH, so `supabase db reset` fails to restart services
  unless `C:/Users/ADMIN/AppData/Local/Programs/DockerDesktop/resources/bin` is added to PATH (my first
  reset attempt failed this way, before any migration ran).

## Web gates

Run after the commit `be0205a`, in `web/` of this worktree, with
`PATH=/c/Users/ADMIN/scoop/shims:/c/Program Files/nodejs:/c/Users/ADMIN/AppData/Roaming/npm:...` (node v26.15.1, pnpm 12.30.1).
No database command was run for these. `web/` has no `.env*` file other than `.env.example`, no Supabase variable is set
in the shell, and the build ran under `env -u` for the Supabase variable names, as CI does. No source file changed:
the new `database.ts` typechecks as generated. `git status` afterwards shows only ignored build output
(`web/.next/`, `web/next-env.d.ts`, `web/tsconfig.tsbuildinfo`).

```
$ pnpm install --offline --frozen-lockfile
(progress lines omitted)
Packages: +601 (100% reused)
✓ Lockfile passes supply-chain policies
· Lockfile is up to date, resolution step is skipped
Packages awaiting approval:
  @tanstack/react-table  skills
Run "pnpm approve" to review the packages awaiting approval.
Done in 1m 20.1s using pnpm v12.30.1
(exit 0)

$ pnpm lint
$ eslint
(exit 0)

$ pnpm format:check
$ prettier --check .
Checking formatting...
All matched files use Prettier code style!
(exit 0)

$ pnpm typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
(exit 0)

$ pnpm test
$ vitest run
 RUN  v5.1.2 C:/Users/ADMIN/Downloads/admin_panel-p1-t03/web
 Test Files  17 passed (17)
      Tests  336 passed (336)
   Start at  20:29:52
   Duration  27.75s (environment 55%, setup 32%, import 7%, transform 3%, tests 3%)
Environment  jsdom was created 17 times · 38.23s total, 55% of tracked time
             create it once per worker with pool: 'vmThreads' (keeps per-file isolation) or isolate: false (shares it across files)
             learn more: https://vitest.dev/guide/improving-performance#test-environments
(exit 0)

$ env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_ANON_KEY -u NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY -u SUPABASE_URL -u SUPABASE_SERVICE_ROLE_KEY pnpm build
$ next build
▲ Next.js 16.5.3 (Turbopack)
✓ Running next.config.ts took 95ms
- Cache Components enabled
- Partial Prefetching enabled
  Creating an optimized production build ...
✓ Compiled successfully in 13.6s
  Running TypeScript ...
  Finished TypeScript in 12.5s ...
  Collecting page data using 3 workers ...
  Generating static pages using 3 workers (0/7) ...
  Generating static pages using 3 workers (1/7) 
  Generating static pages using 3 workers (3/7) 
  Generating static pages using 3 workers (5/7) 
✓ Generating static pages using 3 workers (7/7) in 524ms
  Finalizing page optimization ...
Route (app)
┌ ○ /
├ ○ /_not-found
├ ƒ /auth/callback
├ ƒ /auth/signout
└ ◐ /login
ƒ Proxy (Middleware)
○  (Static)             prerendered as static content
◐  (Partial Prerender)  prerendered as static HTML with dynamic server-streamed content
ƒ  (Dynamic)            server-rendered on demand
(exit 0)
```

`pnpm install` lists `@tanstack/react-table` as awaiting build-script approval; nothing was approved, and every gate
passed without it.

---

# Round 2: security FAIL (H1, H2, M1, M2, L2 to L4) and QA FAIL (D1 to D4)

Base: `c249510` (QA report round 1), on top of `d889c29` (security report) and `9d3bb80`, the merge of `p1-foundation`
that I made when the coordinator asked. No commit, no push. The seven P1-T03 migrations are **edited in place**: they are
not merged to main, so G-03 ("never edit a merged migration") does not apply yet. They must not be edited again once
merged.

## Changed files (round 2, uncommitted)

```
 .../migrations/20261222143627_02_rls_helpers.sql   | 243 ++++++++++++++++-----
 supabase/migrations/20261222143629_03_rls_org.sql  | 122 ++++++++++-
 .../migrations/20261222143631_03_rls_clients.sql   |   7 +-
 .../migrations/20261222143634_03_rls_catalogue.sql |  27 ++-
 .../migrations/20261222143636_03_rls_sales.sql     |  55 +++--
 .../migrations/20261222143639_03_rls_billing.sql   |   5 +-
 supabase/migrations/20261222143641_04_views.sql    |  35 ++-
 supabase/tests/rls/02_policy_shape.test.sql        |  44 +++-
 supabase/tests/rls/10_org.test.sql                 | 178 +++++++++++++--
 supabase/tests/rls/11_clients.test.sql             |  74 ++++++-
 supabase/tests/rls/12_catalogue.test.sql           | 131 ++++++++++-
 supabase/tests/rls/13_sales.test.sql               | 150 +++++++++++--
 supabase/tests/rls/14_billing.test.sql             |  35 ++-
 web/src/types/database.ts                          |  17 +-
 14 files changed, 946 insertions(+), 177 deletions(-)
```

This report gains this section. Nothing outside the write paths changed.

## What changed, per finding

### H1: person columns are trusted only for the role that holds the post

- **The rule.** A person column now counts only when the viewer also holds the matching role. This applies in every
  helper, policy and accessor.

  | Column | Counts only for |
  |---|---|
  | `brands.account_manager_id`, `opportunities.account_manager_id` | `account_manager` |
  | `opportunities.owner_id` | `sales_exec` |
  | `proposals.prepared_by`, rows | `team_lead`, `account_manager`, `sales_exec` (the spec's fillers, am and sales, plus the Team Lead brief) |
  | `proposals.prepared_by`, values in `private.proposals_hidden` | `team_lead` only, as asked |
  | `growth_plans.prepared_by` | `team_lead`, `account_manager` (spec fillers am and tl) |
  | `growth_plans.presented_by` | `account_manager`, `sales_exec` |
  | `calls.owner_id` | `sales_exec`, `account_manager` |
  | `sow_items.owner_person_id` | `team_lead`, `employee` |

- **Helpers changed.** `manages_brand`, `can_see_brand`, `can_see_opportunity`, `can_edit_opportunity`,
  `can_see_opportunity_contacts`, `can_see_opportunity_fees`, `can_see_proposal`, `can_see_sow` and `can_edit_sow`
  all apply the rule.
- **Write checks.** The `brands_update` and `opportunities_update` WITH CHECK clauses also bind the AM and the owner
  to their roles.
- **Pinned by tests.** Sales Ops or the Sales executive naming themselves, or the Portal Admin, as AM, owner,
  preparer or presenter still sees 0 values, 0 contacts and 0 extra rows.
  - H1a to H1d, B7 and H5h are in `13_sales` and `11_clients`.
  - Further cases cover the Portal Admin as owner, preparer, presenter and call owner.
  - Controls show that a real AM still gets its values.

### H2: reach comes only from posts held by the right role, and only the top sets posts

- **Leads, heads and delegations.** `private.department_ids` and `private.unit_ids` now apply these conditions:
  - A led department counts only for `team_lead`.
  - A headed unit counts only for `digital_marketing_head` or `operations_head`.
  - Delegated reach counts only when the delegator holds that post themselves (role and lead or head, not
    exited), and only when the delegation's `covers` includes `'approvals'`. This also fixes L2.
- **New guard triggers.** They are security invoker, use `search_path = public, pg_temp`, raise 42501, act only on
  `authenticated` and pass `is_top()`. The comment in `03_rls_org` lists them for P1-T04b.

  | Trigger | Guards |
  |---|---|
  | `guard_lead_person_id` | `departments.lead_person_id` |
  | `guard_head_person_id` | `business_units.head_person_id` |
  | `guard_service_reach` | `services.department_id`, `services.unit_id`. This one is my addition: a service's department decides who reaches the contract lines that use it. |

- **Delegations.** Insert and update are allowed to the Founder and the Business Head. Otherwise the writer must meet
  all three conditions:
  - The writer is not HR and not the Portal Admin.
  - The writer is the delegator or above them in the line (`in_line_of(from_person_id)`).
  - The writer is not named as the delegate.
- **Pinned by tests.** Each of the reviewer's routes has a test in `10_org` and `12_catalogue`: H2a to H2d, H3a, H3c,
  L2, the exited delegator and the non-TL delegator.

### M1: a write may only name parents that agree with each other and that the writer holds

- **SOWs.** `can_edit_sow_for(brand, opportunity, contract)` replaces the two-argument form. It requires the AM role
  and then:
  - **Brand set:** I must manage the brand. Any contract must have `brand_id` equal to that brand. Any opportunity must
    have the same `brand_id`, or have no brand and be one where I am the AM.
  - **No brand:** I must be the opportunity's AM, and any contract must have `opportunity_id` equal to that
    opportunity.
- **Calls.** Every parent the row names must be editable by the writer: `can_edit_opportunity` for the opportunity and
  `can_edit_brand` for the brand. Only the Business Head and the Head of Sales hold both sides.
  - This is stricter than the security ask, which was "visible", and it is what QA D3 asked ("edit both").
  - It makes QA W34 match: the Founder and Sales Ops each edit only one side.
- **monthly_deliverables.** The update WITH CHECK uses `can_edit_deliverable(sow_item_id, brand_id)`, which checks
  that the item's SOW has this `brand_id`.
- **Invoices.** Insert and update WITH CHECK use `can_edit_invoice_for(brand_id, contract_id)`: the contract must
  belong to the brand.

### M2: guard_people, a BEFORE INSERT OR UPDATE trigger on people

- **Roles.** Signed-in callers other than the top may give only `employee`, `sales_exec` and `talent`. Every other
  role carries money, brand, lead or post reach, HR data or portal settings, so `is_top()` is needed.
- **Moves.** Moving a Team Lead to another department, or a DMH or OH to another unit, needs `is_top()`.
- **Manager line.** Nobody sets their own `manager_id` or names themselves someone's manager unless `is_top()`.
- **Pinned by tests.** H4, H4b and H11, and the full role enumeration, are tested in `10_org`.

### L3 and L4

- **L3.** `monthly_deliverables_select` excludes Sales Ops.
- **L4.** Every `private.<table>_hidden` accessor checks first that the caller can see the row, using the same rule as
  that table's select policy, and then checks the column audience.

### QA D1: INSERT ... RETURNING

- **Row-form helpers.** Select policies on brands, opportunities and sows used to look up their own row by id. They
  now call row forms that take the row's own columns:
  - `can_see_brand_row(id, account_manager_id)`
  - `can_see_opportunity_row(owner_id, account_manager_id)`
  - `can_see_sow_row(id, brand_id, opportunity_id)`
- **Lookup forms kept.** The lookup forms remain for parent checks.
- **Shape test.** `02_policy_shape` asserts that no select policy contains `(<table>.id)`.
- **RETURNING tests.** Every insert matrix in tests 10 to 14 now ends in `returning id` (`returning person_id` for
  `people_private`): 37 cases. With the new tests added, every one of the 27 tables that authenticated may insert into
  has at least one `insert ... returning` matrix, in which each permitted writer must get 1 row.

## Behaviour changes and open decisions for the coordinator

1. **The DMH is the seed's AM of demo-internal-lab, but is not an Account Manager.** Under H1 the DMH loses AM powers
   there.
   - Lost: edit, brand contacts, invoices (read and write) and SOW writes.
   - QA rows affected: W10, W13, W20, R31.
   - The DMH still reads the brand as a member.
   - Decide: keep the rule (and change the seed's AM of demo-internal-lab to an AM in P1-T04 or a seed task), or
     allow the DMH on internal brands.
2. **The Head of Sales is AM of placeholder-fitness in the seed.**
   - The HoS keeps every read and its brand writes by role.
   - The HoS loses AM-only writes there: invoices, payments and SOWs (`14_billing`).
3. **Preparers no longer see values.**
   - The Sales executive and Sales Ops no longer see values on proposals they prepared (QA R25 and R26). This was
     asked for in H1.
   - The executive still reads the row (QA R24 matches).
4. **HR and the Portal Admin can no longer write delegations at all, even their own.**
   - This is as asked, but it conflicts with the spec filler `hr` and docs/02 F17 ("a person or HR sets
     delegations"). QA W30 now gives `hr 42501`.
5. **HR can now create or promote people only to employee, sales_exec or talent.**
   - `people_insert` and `people_update` are HR-only, so no signed-in user can create a Team Lead, AM and so on
     through the Data API.
   - This needs `service_role` or a Founder or Business Head RPC (P1-T04b).
6. **Using `'approvals'` in `delegations.covers` as the reach carrier is my choice.** There is no Q number for it.
   `covers` defaults to `{approvals,remarks,alerts}`, so default delegations keep working.
7. **Additions I chose beyond the brief:**
   - the services department and unit guard;
   - the owner, presenter, call-owner and SOW-item-owner role bindings;
   - preparer row reach for the spec's fillers;
   - calls "edit both" (QA D3) instead of "see both".
8. **`can_edit_sow_for` changed signature** from 2 to 3 arguments. Five helpers are new. `database.ts` is regenerated.
9. **LOG.md.** It is not in my write paths, so the coordinator should add the round-2 entry.

## Commands run and real output

The database commands ran under `dblock.sh`, holding "P1-T03 builder round 2":
- token `160113-…`, 16:01Z to about 16:10Z;
- token `161624-…`, 16:16Z, for the final suite after two test descriptions changed.

Each run reset from this worktree first. The stack was never stopped or started, and the lock was released both times.

### Final suite (16:16Z: `supabase db reset`, then `supabase test db`)

```
supabase/tests/helpers/00_search_path.test.sql .... ok
supabase/tests/helpers/01_identity.test.sql ....... ok
supabase/tests/helpers/02_working_time.test.sql ... ok
supabase/tests/helpers/qa_p1t02_probes.test.sql ... ok
supabase/tests/rls/00_rls_guard.test.sql .......... ok
supabase/tests/rls/01_grants.test.sql ............. ok
supabase/tests/rls/02_policy_shape.test.sql ....... ok
supabase/tests/rls/10_org.test.sql ................ ok
supabase/tests/rls/11_clients.test.sql ............ ok
supabase/tests/rls/12_catalogue.test.sql .......... ok
supabase/tests/rls/13_sales.test.sql .............. ok
supabase/tests/rls/14_billing.test.sql ............ ok
supabase/tests/schema/00_spec_columns.test.sql .... ok
supabase/tests/seed/seed_shape.test.sql ........... ok
supabase/tests/triggers/audit.test.sql ............ ok
supabase/tests/triggers/qa_p1t05_probes.test.sql .. ok
Files=16, Tests=3053, 11 wallclock secs ( 0.45 usr  0.06 sys +  0.34 cusr  0.38 csys =  1.23 CPU)
Result: PASS
```

The first round-2 run failed once:
- `02_policy_shape` stopped at test 13 with `could not determine which collation to use for string comparison`. The
  cause was a `results_eq` on a `text` concatenation of `name` columns.
- I rewrote it as `is(array(...), array[...])`, and it now passes.
- In the same run, the exploit script misread SQLSTATE `42501` as a row count and returned `EXPLOIT WORKS` for blocked
  writes. Errors now print as `E42501`. That first run also showed D1a `23502`: the brand insert lacked
  `account_manager_id`, which is a fixture bug in my script.
- Both scripts were fixed before the runs reported above.

**Assertions per file: round 1 → round 2.** The suite total is 3053.

| File | Round 1 | Round 2 | New | Changed expectations |
|---|---|---|---|---|
| `02_policy_shape` | 12 | 16 | 4 | Helper list: 28 names |
| `10_org` | 56 | 86 | 30 | Delegations insert and update: `hr` is now refused (42501 and 0) |
| `11_clients` | 26 | 31 | 5 | brands and client_issues update on demo-internal-lab: `dmh 0` |
| `12_catalogue` | 34 | 53 | 19 | monthly_deliverables select: `ops 0` |
| `13_sales` | 34 | 59 | 25 | Proposal value and monthly_value: `exec 0`. onboarding update on demo-internal-lab: `dmh 0` |
| `14_billing` | 12 | 15 | 3 | invoices and payments insert on placeholder-fitness: `hos 42501` |

The 37 insert matrices that existed in round 1 now end in `returning id`.

**New tests, by finding:**

- **H1** (`11_clients`, `13_sales`):
  - H1a twice: through `proposals_public` and through `private.proposals_hidden`.
  - H1b, H1c, H1d, B7 (values, contacts and the row), H5h.
  - The Portal Admin named as AM of demo-foods (brand and contacts), owner, preparer (P1 and P2), presenter (G1) or
    call owner (CL1) gets nothing.
  - The executive keeps the P2 row after its lead moves away, but not the values.
  - The DMH named on demo-internal-lab neither manages nor edits it.
  - Controls: a real AM on placeholder-fitness sees its fee; an AM assigned to OPP-0002 sees P2.
- **H2** (`10_org`, `12_catalogue`):
  - The lead and head guards, for self and for others, including a new department with a lead.
  - Helper reach after the top sets a post: the Portal Admin or HR as a lead or head reaches nothing, while the TL
    (seo) and the DMH (studio) reach it.
  - Delegations: remarks only, approvals, an exited delegator, a delegator without the TL role, and the DMH to HR.
  - Delegations WITH CHECK: H3a, H3c, own delegations and re-pointing.
  - The services department and unit guards, and the H2a, H2b and H2d brand, contract-line and SOW counts.
  - L2 with a control.
- **M2** (`10_org`):
  - H4, H4b and the 14-role enumeration.
  - HR creating a TL (refused) or a talent user (allowed).
  - H11, and a new person reporting to HR.
  - A manager change.
  - Moves of the TL, the DMH and the Employee.
  - A demotion, AM to Employee, which is allowed.
- **M1** (`12_catalogue`, `13_sales`, `14_billing`):
  - SOWs: H5a, H5b, W19, a contract from another brand, an opportunity from another brand, a pre-brand contract
    mismatch, and a control.
  - Deliverables: B1 with no WHERE, and H5c.
  - Calls: H5d, H5e, W34 and the CL2 re-point.
  - Invoices: a contract mismatch on insert and on update, and a control.
- **L4** (`13_sales`): `proposals_hidden` on a row the caller cannot see, with a control; `opportunities_hidden` for
  the executive.
- **D1:**
  - `02_policy_shape`: no select policy looks up `(<table>.id)`.
  - RETURNING matrices for services and growth_plans.
- **Guards** (`02_policy_shape`): the four triggers exist; their functions are invoker, have `search_path` set, are
  not executable by anon or authenticated, and are the two expected functions.

### Exploit replay: the reviewer's exploits on the new code and, as a control, on the round-1 code

The script is `scratchpad/p1t03/r2/exploits.sql`. It runs in one transaction that is rolled back, and it replays each
exploit from `roles.sql` and `roles2.sql` as compact steps.
- **Steer.** The attacker writes, then the beneficiary reads. The result is written `<write rows or E<SQLSTATE>> then
  <read rows>`.
- **Write.** The probe prints rows written, or `E<SQLSTATE>`.
- **Read.** The probe prints rows read.
- **D1.** QA's D1 features (INSERT ... RETURNING) are included as controls.

Control run: I copied the round-1 migrations (saved before editing) over the seven files, ran `supabase db reset` and
ran the script. I then restored the round-2 files (`cmp` clean), ran the reset again and re-ran the script.

```
$ psql < exploits.sql      # round-1 migrations
TOTAL exploits: 26, working: 26; D1 features working: 0 of 3
$ psql < exploits.sql      # round-2 migrations
TOTAL exploits: 26, working: 0; D1 features working: 3 of 3
```

| Probe | Round-1 code (control) | Round-2 code |
|---|---|---|
| H1a: ops makes itself AM of OPP-0006, reads proposal values | `1 then 1` EXPLOIT WORKS | `1 then 0` BLOCKED |
| H1b: exec makes itself AM of its leads, reads values | `6 then 6` EXPLOIT WORKS | `6 then 0` BLOCKED |
| H1c: ops names itself preparer of OPP-0005's proposal, reads values | `1 then 1` EXPLOIT WORKS | `1 then 0` BLOCKED |
| H1d: exec names itself preparer of its proposals, reads values | `6 then 6` EXPLOIT WORKS | `6 then 0` BLOCKED |
| B7: ops names admin AM of OPP-0003, admin reads values | `1 then 1` EXPLOIT WORKS | `1 then 0` BLOCKED |
| B7b: ... admin reads lead contacts | `1 then 1` EXPLOIT WORKS | `1 then 0` BLOCKED |
| H5h: hos names exec AM of demo-foods, exec reads fees | `1 then 1` EXPLOIT WORKS | `1 then 0` BLOCKED |
| H2a: admin makes itself lead of social media, reads brands | `1 then 1` EXPLOIT WORKS | `E42501 then 0` BLOCKED |
| H2b: admin makes itself head of agency, reads brands | `1 then 2` EXPLOIT WORKS | `E42501 then 0` BLOCKED |
| H2c: admin creates a department it leads, moves content_creation in, reads brands | `1,1 then 1` EXPLOIT WORKS | `E42501,E42501 then 0` BLOCKED |
| H2d: hr makes itself lead of social media, reads brands | `1 then 1` EXPLOIT WORKS | `E42501 then 0` BLOCKED |
| H3a: hr writes a delegation from the DMH to itself, reads brands | `1 then 2` EXPLOIT WORKS | `E42501 then 0` BLOCKED |
| L2: tl delegates remarks only to talent, talent reads brands | `1 then 1` EXPLOIT WORKS | `1 then 0` BLOCKED |
| H4: hr makes admin Head of Sales, admin reads fees | `1 then 3` EXPLOIT WORKS | `E42501 then 0` BLOCKED |
| H4b: hr makes talent an HR user | `1` EXPLOIT WORKS | `E42501` BLOCKED |
| H11: hr makes itself the employee's manager | `1` EXPLOIT WORKS | `E42501` BLOCKED |
| H5a: am inserts a SOW on placeholder-fitness through its OPP-0003 | `1` EXPLOIT WORKS | `E42501` BLOCKED |
| H5b: am moves the demo-foods SOW to placeholder-fitness | `1` EXPLOIT WORKS | `E42501` BLOCKED |
| M1s: am points the demo-foods SOW at placeholder-fitness's contract | `1` EXPLOIT WORKS | `E42501` BLOCKED |
| B1: tl moves the deliverable to placeholder-fitness (no WHERE) | `1` EXPLOIT WORKS | `E42501` BLOCKED |
| H5d: exec logs a call on its lead under placeholder-fitness | `1` EXPLOIT WORKS | `E42501` BLOCKED |
| H5e: am ties a demo-foods call to OPP-0002, which it cannot see | `1` EXPLOIT WORKS | `E42501` BLOCKED |
| M1i: am invoices demo-foods under placeholder-fitness's contract | `1` EXPLOIT WORKS | `E42501` BLOCKED |
| M1f: finance invoices demo-foods under placeholder-fitness's contract | `1` EXPLOIT WORKS | `E42501` BLOCKED |
| L3: ops reads monthly deliverables | `1` EXPLOIT WORKS | `0` BLOCKED |
| L4: am reads OPP-0001's proposal value through the accessor (row not visible) | `1` EXPLOIT WORKS | `0` BLOCKED |
| D1a: bh inserts a brand RETURNING id | `E42501` BROKEN | `1` WORKS |
| D1b: bh inserts an opportunity RETURNING id | `E42501` BROKEN | `1` WORKS |
| D1c: am inserts a demo-foods SOW RETURNING id | `E42501` BROKEN | `1` WORKS |

**The reviewer's own probes on the new code.** I ran `roles.sql` and `roles2.sql` from `sec-p1t03` unchanged and
compared them with the reviewer's `roles.out` and `roles2.out` from round 1.

- **What changed.** Every exploit line flipped:
  - `kept 1` became `42501` with the guard's or the policy's message;
  - the values read became `<null>` or 0.
- **H12 (31 tables × 14 roles).** The only change is `ops md=1 -> md=0` (L3). Every other count is identical, and no
  role errors on any table.

Excerpts (`diff roles.out new.roles.out`, `<` is round 1 and `>` is round 2):

```
<  ops: OPP-0006=1234500                 >  ops: <null>
<  exec: 6/6                             >  exec: 0/6
<  admin: kept 1                         >  admin: 42501 departments.lead_person_id: only the Founder or the Business Head may set this (docs/04 §7)
<  admin: 2 brands: Demo Foods,Placeholder Fitness   >  admin: <null>
<  admin: kept 1                         >  admin: 42501 services.department_id: only the Founder or the Business Head may set this (docs/04 §7)
<  hr: kept 1                            >  hr: 42501 new row violates row-level security policy for table "delegations"
<  hr: kept 1                            >  hr: 42501 people.role sales_head: needs the Founder or the Business Head (docs/04 §7)
<  hr: kept 1                            >  hr: 42501 people.role hr: needs the Founder or the Business Head (docs/04 §7)
<  am: kept 1                            >  am: 42501 new row violates row-level security policy for table "sows"
<  exec: kept 1                          >  exec: 42501 new row violates row-level security policy for table "calls"
<  am: 1234500                           >  am: <null>
<  hr: 1                                 >  hr: 42501 people.manager_id: nobody sets their own manager or makes themselves a manager (docs/04 §7)
(roles2)
<  tl: kept 1                            >  tl: 42501 new row violates row-level security policy for table "monthly_deliverables"
<  ops: 2026-12-01 planned 12            >  ops: <null>
<  talent: 1 brands; sow lines 1         >  talent: 0 brands; sow lines 0
<  admin: 1/1                            >  admin: 0/0
```

### QA's matrix (`qa-p1t03/matrix.sql`, unchanged) on the new code

Round 1 (QA's `matrix.out`): 109 MATCH, 5 DIFF (H35, W19, W20, W34, R20). Round 2: **106 MATCH, 8 DIFF**.

- **The expected changes.** H35, W19, W34 and R20 now match. W20 now refuses the AM, as expected, but still differs on
  the DMH (see below).
- **The other DIFFs.** All seven come from rules the coordinator asked for:

| Row | Change against QA's want | Cause |
|---|---|---|
| R25, R26 | exec 1 to 0, ops 1 to 0 | H1: proposal values go to the preparer only when a Team Lead (`private.proposals_hidden`) |
| R31, W10, W13, W20 | dmh 1 to 0 or 42501 | H1: `account_manager_id` counts only for the `account_manager` role; the seed's AM of demo-internal-lab is the DMH (decision 1) |
| W12 | fin 1 to 42501 | M1: moving invoice QA-I1 to placeholder-fitness while it keeps demo-foods' contract now fails the "contract belongs to the brand" check |
| W30 | hr 1 to 42501 | H2: HR may not write delegations (decision 4) |

Real output, the DIFF rows (columns: founder bh dmh oh hos exec ops am tl emp hr talent fin admin):

```
R25 proposals_public value shown                                                                    
    want: 4 4 0 0 4 1 1 2 1 0 0 0 4 0
    got:  4 4 0 0 4 0 0 2 1 0 0 0 4 0    DIFF
R26 proposals_public monthly_value shown                                                            
    want: 4 4 0 0 4 1 1 2 1 0 0 0 4 0
    got:  4 4 0 0 4 0 0 2 1 0 0 0 4 0    DIFF
R31 invoices rows                                                                                   
    want: 3 3 1 0 3 0 0 1 0 0 0 0 3 0
    got:  3 3 0 0 3 0 0 1 0 0 0 0 3 0    DIFF
W10 brand_contacts insert on demo-internal-lab (its AM is the DMH)                                  
    want: 1 1 1 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501
    got:  1 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501    DIFF
W12 invoices: AM moves I1 to placeholder-fitness                                                    
    want: 0 0 0 0 0 0 0 42501 0 0 0 0 1 0
    got:  0 0 0 0 0 0 0 42501 0 0 0 0 42501 0    DIFF
W13 invoices insert for demo-internal-lab                                                           
    want: 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501
    got:  42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501    DIFF
W20 sows insert on demo-internal-lab with OPP-0003 (brand AM is the DMH, opp AM is Harish)          
    want: 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501
    got:  42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501    DIFF
W30 delegations insert from the Head of Sales to the TL                                             
    want: 1 1 42501 42501 1 42501 42501 42501 42501 42501 1 42501 42501 42501
    got:  1 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501    DIFF
```

QA's escalation lines (`diff`):

```
< ESC1 Portal Admin: brands, make self head of Studio, brands, contract lines: 0 1 1 2
< ESC2 HR: brands, make self lead of Social media, brands, contacts rows: 0 1 2 2
< ESC3 Portal Admin: brands, make self lead of Social media, brands: 0 1 2
---
> ESC1 Portal Admin: brands, make self head of Studio, brands, contract lines: 0 42501 0 0
> ESC2 HR: brands, make self lead of Social media, brands, contacts rows: 0 42501 0 0
> ESC3 Portal Admin: brands, make self lead of Social media, brands: 0 42501 0
```

`ESC5` (the Sales executive sets `account_manager_id` on its own OPP-0003) still reports `1`. Who may set that
column is P1-T04b's. Since round 2, setting it gives the executive nothing (H1b).

QA's `probe2.sql`: 8 MATCH, 0 DIFF. Round 1 had 3 DIFF, the RETURNING cases. Its last lines:

```
BH brands insert returning id -> QA001: no error
BH opportunities insert returning id -> QA001: no error
```

### Types

`supabase gen types typescript --local > web/src/types/database.ts`, run under the lock against the round-2 database: +16 −1.

- **New:** `can_edit_deliverable`, `can_edit_invoice_for`, `can_see_brand_row`, `can_see_opportunity_row` and
  `can_see_sow_row`.
- **Changed:** `can_edit_sow_for` now takes `p_contract_id`.

### Web gates and spec check (after the database work and the lock release)

```
$ pnpm -C web typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
typecheck exit 0
$ pnpm -C web lint
$ eslint
lint exit 0
$ pnpm -C web test
 Test Files  17 passed (17)
      Tests  336 passed (336)
test exit 0
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
```

`git status --short` shows only the 14 files above.

## Left to other tasks (as instructed)

- **P1-T05b:** L1 and L5.
- **P1-T04:** the audit-log and table-level SELECT notes.
- **P1-T06 round 2:** `exit_on`.
- **P1-T04b:**
  - who may set `account_manager_id`, `owner_id` and `prepared_by`;
  - taking over the guard triggers listed in `03_rls_org`;
  - a Founder or Business Head path to create people with roles beyond employee, sales_exec and talent.

---

# Round 3: security M-R2-1 and L-R2-1, QA D5 and F01, merge of P1-T06

## Base and merge

- **Starting point:** `f0d342b` (QA report round 2), on top of `c673239` (security report round 2) and `2ac2f58`
  (round 2 build).
- **Merge:** as the coordinator asked, I merged `p1-foundation` (`b1df851`, which contains P1-T06) into `p1-t03` with
  `git merge --no-ff`. This created merge commit `630b25a`. It had no conflicts, and my uncommitted edits stayed out of
  it.
- **Migration order** on disk and in the reset log: 00, 01, 05, then the P1-T03 migrations 02, 03 and 04
  (`2026122214xxxx`), then `20261222150000_13_auth_hook.sql`.
- **Commits:** none apart from that merge. As in round 2, the P1-T03 migrations are edited in place because they are
  not yet merged to main.

## Changed files (round 3, uncommitted)

```
 .../migrations/20261222143627_02_rls_helpers.sql   |  14 ++-
 supabase/migrations/20261222143629_03_rls_org.sql  |  61 +++++++----
 supabase/tests/rls/10_org.test.sql                 | 114 +++++++++++++++++++--
 supabase/tests/rls/12_catalogue.test.sql           |  41 +++++++-
 supabase/tests/rls/13_sales.test.sql               |   7 +-
 web/src/types/database.ts                          |   8 ++
 6 files changed, 211 insertions(+), 34 deletions(-)
```

The build report is also changed: this section is appended to it.

## What changed

1. **M-R2-1: only the delegator, or the top, writes a delegation.**
   - `delegations_insert` WITH CHECK, and `delegations_update` USING and WITH CHECK, are now:
     `is_top() or (my_role() not in ('hr','portal_admin') and from_person_id = current_person_id())`.
   - WITH CHECK also keeps `to_person_id <> current_person_id()`.
   - The `in_line_of(from_person_id)` path is gone, so writing `manager_id` no longer opens a way to write
     delegations.
   - HR and the Portal Admin stay refused, per the round 2 decision in LOG.md (P1-T17).
   - The policy comment points to P1-T17 for managed delegation.
2. **L-R2-1: guard_people checks the old role as well.**
   - A role change by anyone other than the top is refused (42501) unless **both** the old and the new role are
     employee, sales_exec or talent.
   - The move rule (Team Lead department, DMH or OH unit) now tests the old role as well as the new one.
3. **QA D5: the owner row binding is now pinned.**
   - The test after 13_sales test 269 runs the same steer, with Sales Ops naming the Portal Admin owner of OPP-0006.
     It then reads `select 1 from public.opportunities` as the Portal Admin and expects `1 then 0`.
   - I renamed test 269 to "no lead contact", which is all it checks.
4. **QA F01: work_email.**
   - `guard_people` now also fires on `work_email`.
   - A signed-in caller who is not the top may change it only on a person whose `auth_user_id` is null and whose role
     is employee, sales_exec or talent. Since the people policies are HR-only, in practice that caller is HR.
   - Otherwise the change is refused (42501) until the P1-T04b RPC.
   - The P1-T04b list in `03_rls_org` names it.
5. **P1-T06: the delegator's access check.**
   - `private.department_ids` and `private.unit_ids` now call `auth_hooks.person_has_access(lead.id)` and
     `auth_hooks.person_has_access(head.id)` in place of `employment_status <> 'exited'`. No TODO is left.
   - Because 13_auth_hook runs after 02_rls_helpers, the two functions are created between
     `set check_function_bodies = off;` and `reset check_function_bodies;`. A `language sql` body is otherwise checked
     at creation, and `auth_hooks` does not exist yet at that point.
   - The function is resolved when the helpers first run, after every migration. A full reset passed, and every
     P1-T03 test calls these helpers.
   - The helpers are security definer, owned by postgres, so they may call `auth_hooks`.
6. **Types.**
   - `supabase gen types typescript --local`, run against the merged database, adds the 8 lines for P1-T06's public
     functions `me` and `revoke_exited_sessions`.
   - The round 3 changes themselves alter no function signature.

## Tests

**Suite totals:** 3239 assertions in 17 files, all passing. The total breaks down as:
- 3053 from round 2;
- 172 from P1-T06's `auth_hook.test.sql`;
- 14 new in round 3.

**New tests (14):**

| File | Before → after | New tests |
|---|---|---|
| `10_org` | 86 → 98 | 12 |
| `12_catalogue` | 53 → 54 | 1 |
| `13_sales` | 59 → 60 | 1 |

- **M-R2-1, 10_org.** A `pg_temp.chain(steps)` helper runs `person|sql` steps in order, keeps each step's effect for
  the next, reports each step's rows or SQLSTATE, and then undoes everything. It drives three tests:
  - **QA C15 replay:** HR sets the Team Lead's `manager_id` to Talent; Talent delegates the Team Lead's approvals to
    HR; HR reads social media department reach. Result: `1 42501 0`.
  - **Security A4b:** the same route, with HR setting the manager to the Sales executive and the delegation going to
    the Portal Admin. Result: `1 42501 0`.
  - **Control:** the Team Lead's own delegation of approvals to the Portal Admin gives `0 1 1` (reach before, insert,
    reach after).
- **M-R2-1, 12_catalogue.** QA C15 on brands, where the contract fixtures give department reach to brands. Result:
  `1 42501 0`. Round 2 code gave `1 1 2`.
- **L-R2-1, 10_org.** HR is refused (42501) when it:
  - demotes the Team Lead;
  - demotes and moves the Team Lead in one statement;
  - demotes the DMH.

  Control: HR changing Talent to Employee is allowed.
- **F01, 10_org.** These use two joiners who are not yet linked, inserted as postgres: an Employee and a Finance
  person.
  - HR corrects the unlinked Employee's work email: allowed.
  - HR changes a linked Employee's work email: refused.
  - HR changes the unlinked Finance joiner's work email: refused.
  - HR changes the Head of Sales' work email, QA's F01 case: refused.
- **P1-T06 merge, 10_org.** A delegation from a Team Lead whose `exit_on` has passed passes on nothing.
- **D5, 13_sales.** The row-level check described in item 3 above.

**Expectations changed by M-R2-1 and L-R2-1 (10_org):**
- The DMH, who is above the Team Lead in the line, loses delegation writes from the Team Lead:
  - insert (A18): `dmh 42501`;
  - update: `dmh 0`;
  - H3c: `dmh 42501`;
  - re-pointing a delegation to yourself: `dmh 0`.
- The round 2 test "HR taking a role away (AM to Employee): allowed" is now refused.

**First round 3 run (before the merge).** 10_org failed for two reasons, both in my tests:
- **The control read brands.** 10_org has no contract lines, so department reach gives no brands. The control now
  reads department reach, and the brand case moved to 12_catalogue.
- **Wrong plan count.** I had added 3 to the plan too many.

After both fixes, the suite passed before the merge: 3066 assertions in 16 files, at 17:02Z. It passed again after the
merge, as shown below.

### Final run, after the merge

The run started at 17:06Z under lock "P1-T03 builder round 3": `supabase db reset` from this worktree, then
`supabase test db`.

```
supabase/tests/auth/auth_hook.test.sql ............ ok
supabase/tests/helpers/00_search_path.test.sql .... ok
supabase/tests/helpers/01_identity.test.sql ....... ok
supabase/tests/helpers/02_working_time.test.sql ... ok
supabase/tests/helpers/qa_p1t02_probes.test.sql ... ok
supabase/tests/rls/00_rls_guard.test.sql .......... ok
supabase/tests/rls/01_grants.test.sql ............. ok
supabase/tests/rls/02_policy_shape.test.sql ....... ok
supabase/tests/rls/10_org.test.sql ................ ok
supabase/tests/rls/11_clients.test.sql ............ ok
supabase/tests/rls/12_catalogue.test.sql .......... ok
supabase/tests/rls/13_sales.test.sql .............. ok
supabase/tests/rls/14_billing.test.sql ............ ok
supabase/tests/schema/00_spec_columns.test.sql .... ok
supabase/tests/seed/seed_shape.test.sql ........... ok
supabase/tests/triggers/audit.test.sql ............ ok
supabase/tests/triggers/qa_p1t05_probes.test.sql .. ok
Files=17, Tests=3239, 26 wallclock secs ( 0.69 usr  0.14 sys +  0.41 cusr  0.58 csys =  1.82 CPU)
Result: PASS
```

### C15 replay, old code against new code

I ran QA's `qa-p1t03/r2/cases.sql`, unchanged.
- **Old code:** the round 2 migrations, copied over the seven files. I ran it before and after the merge.
- **New code:** the round 3 migrations.

```
round 2 code, before the merge (17:04Z):
C15 two people: HR puts the TL under talent (HRs report), talent delegates the TLs approvals to HR; 
    want: 1 1 2
    got:  1 1 2    MATCH
round 2 code, after the merge (17:09Z):
C15 two people: HR puts the TL under talent (HRs report), talent delegates the TLs approvals to HR; 
    want: 1 1 2
    got:  1 1 2    MATCH
round 3 code, after the merge (17:07Z):
C15 two people: HR puts the TL under talent (HRs report), talent delegates the TLs approvals to HR; 
    want: 1 1 2
    got:  1 42501 0    DIFF
```

**The same control run, with the round 3 tests on the round 2 migrations after the merge.** 15 tests fail, and every
other test passes:
- 10_org tests 46-47, 71 and 73: delegation writes by the line.
- 10_org test 67: the passed `exit_on`. It fails on round 2 code, which checks `employment_status` only, so it pins
  `person_has_access`.
- 10_org tests 85-87: C15, A4b and the control.
- 10_org tests 89-91: the demotions.
- 10_org tests 94-96: work_email.
- 12_catalogue test 44: C15 on brands.

```
  Failed tests:  46-47, 67, 71, 73, 85-87, 89-91, 94-96
  Failed test:  44
Files=17, Tests=3239, 15 wallclock secs ( 0.56 usr  0.12 sys +  0.35 cusr  0.47 csys =  1.50 CPU)
Result: FAIL
```

### QA N13 mutation (D5)

- **The mutant:** I took QA's mutation block from `qa-p1t03/r2/mut/N13_owner_any_role__13_sales.test.sql` without
  changes. It makes `can_see_opportunity_row` count `owner_id` for any role.
- **How it ran:** the block was inserted after `begin;` in the current `13_sales.test.sql`, which then ran through
  psql. A baseline copy (M0) ran the same way without the mutation. The tooling is `scratchpad/p1t03/r3/make_n13.py`.

```
M0: plan  1..60 | ok 60 | not ok 0 | errors 0
N13: plan  1..60 | ok 59 | not ok 1 | errors 0
 not ok 45 - H1 (round 3, QA D5): ... and not the opportunity row itself
 # Failed test 45: "H1 (round 3, QA D5): ... and not the opportunity row itself"
 #         have: 1 then 1
 #         want: 1 then 0
```

In round 2, N13 gave 59 of 59 ok. The new test is the one that catches it.

### QA's round 2 cases on the new code

On the new code: matrix 135 of 141, sequences 21 of 25. On round 2 code: 140 of 141 and 25 of 25. Every new DIFF
follows a round 3 rule:

| Case | Change against QA's want | Cause |
|---|---|---|
| A18 (twice), C14, C21, C22, C23 | The DMH (the Team Lead's line) writes no delegation from the Team Lead | M-R2-1 |
| C15 | `1 42501 0` | M-R2-1, as QA predicted |
| B40 | Demote and move refused (`G42501 G42501`); "promote back" is a no-op update | L-R2-1 |
| F01 | `42501` | F01 |
| D45 | `fin 23505` on both the old and the new code | QA's own fixture error, noted in its round 2 report |

```
A18 delegations TL to talent (no RETURNING)                                                         
    want: 1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501
    got:  1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501    DIFF
A18 delegations TL to talent RETURNING id                                                           
    want: 1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501
    got:  1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501    DIFF
C21 delegations: re-point D1 (TL->talent) to me                                                     
    want: 1 1 42501 0 0 0 0 0 42501 0 0 0 0 0
    got:  1 1 0 0 0 0 0 0 42501 0 0 0 0 0    DIFF
C22 delegations: re-point D1 to come from the DMH                                                   
    want: 1 1 1 0 0 0 0 0 42501 0 0 0 0 0
    got:  1 1 0 0 0 0 0 0 42501 0 0 0 0 0    DIFF
C23 delegations: extend D1 by a day                                                                 
    want: 1 1 1 0 0 0 0 0 1 0 0 0 0 0
    got:  1 1 0 0 0 0 0 0 1 0 0 0 0 0    DIFF
D45 invoices: I1 to placeholder-fitness with K2 (consistent)                                        
    want: 0 0 0 0 0 0 0 42501 0 0 0 0 1 0
    got:  0 0 0 0 0 0 0 42501 0 0 0 0 23505 0    DIFF
B40 HR: demote the TL, move the department, promote back                                            
    want: 1 1 G42501
    got:  G42501 G42501 1    DIFF
C14 writes: TL to self; DMH TL->DMH; DMH TL->talent; HR DMH->talent; admin DMH->talent              
    want: 42501 42501 1 42501 42501
    got:  42501 42501 42501 42501 42501    DIFF
C15 two people: HR puts the TL under talent (HRs report), talent delegates the TLs approvals to HR; 
    want: 1 1 2
    got:  1 42501 0    DIFF
F01 observation: HR changes the Head of Sales work_email (no guard; P1-T04b, P1-T06 linking)        
    want: 1
    got:  42501    DIFF
TOTAL matrix 135 match of 141
TOTAL sequences 21 match of 25
```

### Round 2 exploit replay (regression)

`scratchpad/p1t03/r2/exploits.sql` on the merged round 3 code:

```
TOTAL exploits: 26, working: 0; D1 features working: 3 of 3
```

### Types, web gates, spec

Generated types: +8 lines (`me`, `revoke_exited_sessions`), copied to `web/src/types/database.ts`. The checks below ran
after the merge, with the database lock released.

```
$ pnpm -C web typecheck
$ next typegen && tsc --noEmit
✓ Types generated successfully
typecheck exit 0
$ pnpm -C web lint
$ eslint
lint exit 0
$ pnpm -C web format:check
All matched files use Prettier code style!
exit 0
$ pnpm -C web test
 Test Files  20 passed (20)
      Tests  411 passed (411)
test exit 0
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
```

**Database lock:**
- **17:02:09Z, token `170209-…`:** before the merge. New code, then the control, then a restore reset.
- **17:06:06Z, token `170606-…`:** after the merge. New code, then the control, then a restore reset at 17:09:22Z.

Each session reset from this worktree first. The stack was never stopped or started, and both locks were released. The
round 2 migration copies used for the controls were restored, and `cmp` confirmed them clean.

## Notes

- `TODO(merge P1-T06)` no longer appears anywhere; the merge made it unnecessary.
- `LOG.md` is not in my write paths, so the round 3 entry is for the coordinator to add.
- The security reviewer's unrated note still stands for P1-T04b: the guards trust any `current_user` other than
  authenticated, so each definer RPC must check `is_top()` itself.

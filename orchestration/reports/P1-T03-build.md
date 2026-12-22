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

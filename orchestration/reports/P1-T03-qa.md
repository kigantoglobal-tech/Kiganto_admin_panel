# P1-T03 QA report, round 1

Independent QA of P1-T03 (first access rules) at commit `6784635`, branch `p1-t03`, worktree `admin_panel-p1-t03`. The change under test is `git diff 8a24b35 6784635`: 7 migrations, 7 test files in `supabase/tests/rls/`, and `web/src/types/database.ts`.

I did not reuse the builder's expectations. Every expectation below comes from docs/04 §3 and §6, the LOG.md P1-T03 decisions and the seed, applied to my own fixtures.

**Verdict: FAIL.** Two defects are Medium (D1, D2) and two are Low (D3, D4). Every criterion on these is met:
- grants and default privileges;
- policy shape and helper wrapping;
- anon on helpers;
- hidden columns and `people.auth_user_id`;
- exited people;
- the suite, the spec check, mutation and the web gates.

The failures are in "§3 rows hold" and in writes (WITH CHECK and RETURNING).

## Defects

| # | Severity | Kind | Summary |
|---|---|---|---|
| D1 | Medium | policy bug | `INSERT ... RETURNING` (any column, even `id`) is refused for every legitimate writer on `brands`, `opportunities` and `sows` |
| D2 | Medium | policy bug | `sows` WITH CHECK is "AM of the brand OR AM of the opportunity", so an AM can put a SOW on a brand they do not manage (insert and update) |
| D3 | Low | policy bug | `calls` insert and update check "edits the opportunity OR edits the brand", so a writer holding one scope can tie a call to the other |
| D4 | Low | policy bug, pending an architect call | Sales Ops reads `monthly_deliverables` through `can_see_brand`, though §3 SOW gives Sales Ops none and `can_see_sow` keeps them out of `sows` and `sow_items` |

### D1 (Medium): INSERT ... RETURNING refused on brands, opportunities and sows

**Steps.** In psql as postgres, inside a rolled-back transaction:
1. Link the seeded people: `update people set auth_user_id = id`.
2. Sign in as the Business Head: set `request.jwt.claims` to `{"sub": "<id>", "role": "authenticated"}`, then `set local role authenticated`.
3. Run `insert into public.brands (slug, name, account_manager_id) values ('qa-new', 'QA New', 'a0000000-0000-4000-8000-000000000008') returning id;`

**Expected.**
- `brands`: 1 row for the Founder, the Business Head and the Head of Sales.
- `opportunities`: 1 row for the Business Head, the Head of Sales, Sales Ops and the owning executive.
- `sows`: 1 row for the AM.

**Actual.** For all 14 users: `42501: new row violates row-level security policy for table "brands"`, and the same for `"opportunities"`. The same inserts without RETURNING work (X01, X04, X06), and so does `update ... returning id` (X03).

**Cause.** When RETURNING is used, Postgres checks the new row against the SELECT policy. `brands_select`, `opportunities_select` and `sows_select` call `can_see_brand(id)`, `can_see_opportunity(id)` and `can_see_sow(id)`. These stable definer helpers look the row up again by id, but the statement's snapshot cannot see the row being inserted, so they return false.

Tables whose SELECT policy reads a parent row are not affected: RETURNING id works on `brand_links` (X08), `brand_contacts` (H26), `contracts` (H28), `contract_services` (H31) and `people_private` (H37).

**Impact.** `supabase.from('brands').insert(row).select()` (PostgREST `return=representation`) fails for exactly the people who may create brands, leads and SOWs. This is functional, not a security issue.
- Decision (8) already requires `return=minimal` for hidden-column tables, which covers `opportunities`.
- Nothing covers `brands` or `sows`.

**Fix idea.** Test the row's own columns before the helper lookup, for example `brands_select using ((select my_role()) in (...) or account_manager_id = (select current_person_id()) or (select can_see_brand(id)))`. Do the same on `opportunities` (owner_id, account_manager_id) and on `sows`. Then add an INSERT RETURNING pgTAP case per table.

**Files.**
- `supabase/migrations/20261222143631_03_rls_clients.sql` (`brands_select`)
- `supabase/migrations/20261222143636_03_rls_sales.sql` (`opportunities_select`)
- `supabase/migrations/20261222143634_03_rls_catalogue.sql` (`sows_select`)

### D2 (Medium): an AM can write a SOW onto another AM's brand

**Steps.** QA fixture S2 is a SOW before its brand exists: `opportunity_id` is OPP-0004, whose AM is Harish Test, and `brand_id` is null. Signed in as Harish Test (AM):
- `update public.sows set brand_id = 'b0000000-0000-4000-8000-000000000005' where id = '97000000-0000-4000-8000-000000000002';` moves it to placeholder-fitness, whose AM is the Head of Sales.
- `insert into public.sows (brand_id, opportunity_id, version) values ('b0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000003', 7);` creates one on demo-internal-lab, whose AM is the Digital Marketing Head.

**Expected.** Both refused. §3 SOW gives the AM a scoped write ("S W"), and a write that moves a row into someone else's scope must fail WITH CHECK.

**Actual.** Both succeed (W19: `am 1`; W20: `am 1`).

**Cause.** `can_edit_sow_for(brand, opp)` is `manages_brand(brand) OR (opportunity's AM = me)`, and both the insert and update WITH CHECK use it. Being AM of any opportunity therefore lets you name any brand. The SOW's lines then drive that brand's monthly deliverables and the `deliverables_behind` alert. The AM gains no extra read access to the brand.

**Fix idea.** When `brand_id` is set, require `manages_brand(brand_id)`, or require that it equals the opportunity's `brand_id`.

**File.** `supabase/migrations/20261222143627_02_rls_helpers.sql`, used by `sows_insert` and `sows_update` in `20261222143634_03_rls_catalogue.sql`.

### D3 (Low): calls can be tied to a scope the writer does not hold

**Steps.** As the Sales executive: `insert into public.calls (opportunity_id, brand_id, kind, scheduled_at) values ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000006', 'sales_call', now());`

**Expected.** Allowed only for writers who may edit both the opportunity and the brand: the Business Head and the Head of Sales.

**Actual (W34).** `founder 1 | bh 1 | dmh 1 | hos 1 | exec 1 | ops 1`.
- The executive's call becomes readable by demo-internal-lab's Team Lead, Employee and DMH.
- The DMH can attach a call to the executive's opportunity.
- The Founder, who only reads the sales pipeline, can create sales calls on any opportunity.

**Cause.** `calls_insert` and `calls_update` use `can_edit_opportunity(opportunity_id) OR can_edit_brand(brand_id)`, in `20261222143636_03_rls_sales.sql`.

**Why Low.** The result is odd rows and exposure of notes the writer wrote themselves; it gives the writer no read access they did not have.

### D4 (Low): Sales Ops reads monthly_deliverables

**Steps.** As Sales Ops: `select 1 from public.monthly_deliverables;`

**Expected.** 0, from §3 SOW ("Sales ops —") and decision (4)+(5), under which §3 rules the row policies.

**Actual (R20).** 2, the same as the brand's readers.

**Is it a policy bug or an expectation error?**
- It is a policy bug if `monthly_deliverables` belongs to the §3 SOW row. The builder's own `can_see_sow` already excludes Sales Ops from `sows` and `sow_items`, so Sales Ops now sees planned and delivered quantities for lines it cannot name.
- It is my expectation error if the architect places it under Brands: the spec's rls note says "Same as the brand", and docs/02 F6 shows a "This month" strip on the brand page.

**Why Low.** Operational counts only, no fees or PII. Needs an architect call.

## Forwarded findings (outside P1-T03 scope, not counted in the verdict)

1. **Self-appointed reach (High if P1-T04b misses it).** `unit_ids` and `department_ids` include headed units and led departments for every role.
   - The Portal Admin may update `business_units` (§3 Settings RW). Setting `head_person_id` to themselves gives brand reach. ESC1: brands 0, update 1 row, brands 1, contract lines 2.
   - HR and the Portal Admin may update `departments`. Setting `lead_person_id` to themselves gives brand reach. ESC2 (HR): brands 0, then 2, and brand contacts rows 2. ESC3 (admin): brands 0, then 2.
   - docs/04 §7 says the Business Head approves department leads and the Founder approves unit heads.
   - These are per-column write limits, which decision (4)+(5) moves to P1-T04b. The P1-T04b row does not name `head_person_id` or `lead_person_id`; it should.
   - Also P1-T04b: the Sales executive can set `account_manager_id` on their own lead (ESC5: 1), which gives that person the lead.
2. **Future functions in `public`.** A new function is executable by anon, because the global default grants EXECUTE to PUBLIC and a per-schema default-privilege change cannot remove that (G4: `f_execute` true for anon). Test 4 in 01_grants pins it. Information only.
3. **Sequences.** `authenticated` keeps USAGE and UPDATE (`setval`) on sequences in `public`: `ad_metrics_daily_id_seq` today, and new ones by default (G4, G10). There is no Data API path to `setval`, and this is not in the criterion. Low.
4. **`supabase_admin` default privileges in `public`.** They still grant anon and authenticated everything (G3). Decision (11) accepts this.
5. **Worktree movement.** HEAD moved from `6784635` to `d889c29` during QA.
   - Between the two commits, the migrations, the RLS tests, the seed and `database.ts` are byte-identical (`git diff --quiet` exit 0); only `qa_p1t05_probes.test.sql` changed.
   - `02_rls_helpers.sql` was edited (uncommitted) at 15:40:15Z, after my reset at 15:33:42Z; the tree was clean at about 15:36Z.

## Acceptance criteria and evidence

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | §3 rows for org, clients, catalogue, sales and billing hold for the 14 users | **Not met** | Independent matrix: 109 of 114 match. Differences: D1 (H35), D2 (W19, W20), D3 (W34), D4 (R20). The builder's pgTAP passes but has no case for these |
| 2a | anon has no table privileges | Met | G1a–G1c: 0 relations, columns or sequences in public, private, work or audit with any anon or PUBLIC privilege. G11: anon refused on brands, services and `contracts_public` |
| 2b | authenticated has no TRUNCATE, REFERENCES, TRIGGER or DELETE | Met | G2: 0 pairs, MAINTAIN included, over 113 public tables plus private, work and audit. W32 and W33 refused for all 14 |
| 2c | Default privileges for future tables match | Met | G3: postgres in public, tables `authenticated=arw`, no anon entry for tables, sequences or functions. G4: a probe table gives anon nothing and authenticated only SELECT, INSERT and UPDATE |
| 2d | Hidden-column tables have no table-level SELECT | Met | G5: the 7 tables and `people` have no table-level SELECT; the non-selectable columns are exactly the hidden ones (and `auth_user_id`). The other 23 tables keep table-level SELECT |
| 3 | Helpers called as `(select fn())` | Met | G8: 124 expressions, 147 helper calls, 0 unwrapped; 6 expressions are the constant `false`. Mutation M6 is caught |
| 4 | anon cannot execute any helper | Met | G1d: 0 functions anon can run in public, private, work or audit. G9: all helpers have `anon_x=f`, are definer and stable, with `search_path=public, pg_temp`. G11: "permission denied" for anon on functions and on schema private. The private building blocks are not executable by authenticated either |
| 5 | No DELETE or ALL policy anywhere | Met | G7: 0 such rows in `pg_policies`, all schemas |
| 6 | One SELECT, INSERT and UPDATE policy per table on the 31 tables | Met | G7: the 31 tables match the spec's Organisation, Clients, Catalogue, Sales and Billing modules. None deviates from "RLS on, exactly one permissive SELECT, INSERT and UPDATE policy to authenticated". Totals 31/31/31; 0 other policies in public |
| 7 | Hidden columns unreadable from base tables; views reveal them only to the right people | Met | H01–H24 (`select *`, column, WHERE, ORDER BY, UPDATE…WHERE): 42501 for all 14. H25–H41: `returning *` refused for every writer, `returning id` works. Views: R08–R17, R23, R25, R26, R35–R39. G6: `security_invoker=true`, select only, no anon |
| 8 | `people.auth_user_id` unreadable | Met | H21–H23: 42501 for all 14. G5: not selectable, insertable or updatable |
| 9 | Writes: allowed ones work; moving out of scope or into another's is refused | **Partly met** | W01–W33 match except W19 and W20 (D2) and W34 (D3); D1 on RETURNING |
| 10 | An exited person sees nothing | Met | Founder, Finance and Employee: 31, 27 and 14 of 38 relations non-empty before exit, 0 of 38 after. Helpers deny; the exited Finance user's insert gives 42501 and update changes 0 rows |
| 11 | Full suite on a clean reset | Met | 2967 pass on `d889c29`. At `6784635`, `qa_p1t05_probes` run alone fails exactly tests 3 and 11 of 27, so the suite is 2962 tests with the 2 known failures |
| 12 | Spec check | Met | No diff and no untracked files |
| 13 | Mutation | Met | 10 mutations (4 helpers, 4 policies, 2 grants), each caught by at least one file; baseline clean before and after; state restored |
| 14 | Web gates | Met | Typecheck exit 0; vitest 17 files, 336 tests pass, run in a scratch copy |
| – | G-01 write paths | Met | Only the 7 migrations, the 7 RLS test files, `database.ts` and the build report; no merged migration edited |
| – | Types | Met | `supabase gen types` output after the reset is identical (`cmp`) to `database.ts` at `6784635` |

## Method

**Lock timeline.**
- 15:02:14Z: first status check (held by the P1-T02/P1-T05 QA).
- 15:15:34Z onward: `take` retried every 30 s.
- 15:33:15Z: acquired; `dblock.sh check` returned OK.
- Every database command ran through `dblock.sh run <token>`.
- 15:38:03Z: released.

**Harness.** All probes ran in transactions that were rolled back. `pg_temp.qa_as(person, sql)` sets `request.jwt.claims` and `set local role authenticated` inside a subtransaction that always ends in an exception, so each statement is undone. It returns the rows read or changed, or the SQLSTATE.

**Seed before fixtures.** people 14, brands 6, brand_members 13, opportunities 8, access_grants 2. No contracts, contacts, proposals, invoices, SOWs, calls, `people_private` or `people_costs`.

**Fixtures (mine, added as postgres).**
- Access:
  - the executive has a live brand grant on test-threads;
  - HR has an expired grant on sample-skincare;
  - Talent is an observer on mock-motors;
  - the admin's demo-foods membership ended yesterday.
- Contracts:
  - K1 demo-foods, active, with social media (Agency) and photography (Studio) lines;
  - K2 placeholder-fitness, paused, web development (Tech), with a one-time fee and performance terms;
  - K3 mock-motors, ended, SEO;
  - K4 sample-skincare, draft, social media and AI creative;
  - K5 test-threads, active, performance marketing, line ended yesterday.
- Contacts:
  - BC1 demo-foods;
  - BC2 demo-foods (billing);
  - BC3 mock-motors;
  - BC4 placeholder-fitness (billing);
  - BC5 demo-internal-lab.
- Proposals:
  - P1 on OPP-0006, prepared by the TL;
  - P2 on OPP-0005, prepared by the executive, not the owner;
  - P3 on OPP-0002, prepared by Sales Ops;
  - P4 on OPP-0001, no preparer.
- Other sales rows:
  - a follow-up on P1;
  - a growth plan on OPP-0005, prepared by the TL;
  - a sales call on OPP-0002;
  - an account review on test-threads;
  - an onboarding item on sample-skincare.
- Billing:
  - invoices I1 demo-foods, I2 placeholder-fitness (AM is the Head of Sales), I3 demo-internal-lab (AM is the DMH);
  - payments on I1 and I2.
- SOWs:
  - S1 demo-foods, with a social media line and a Studio photography line;
  - S2 before its brand, on OPP-0004, with an SEO line;
  - monthly deliverables on S1's lines.
- People: `people_private` for the Employee and the executive; `people_costs` for the TL and the Employee.

## Independent matrix: my expectation next to the real result

User order: founder, bh, dmh, oh, hos, exec, ops, am, tl, emp, hr, talent, fin, admin. A number is the rows read or changed; 42501 means refused.

```
R01 brands rows
    want=got 6 6 3 2 6 1 6 4 5 3 0 1 6 0  MATCH
R02 sample-skincare: TL and DMH through the draft contract's social media line; HR's grant expired
    want=got 1 1 1 0 1 0 1 1 1 0 0 0 1 0  MATCH
R03 mock-motors: ended contract gives DMH nothing; talent observer sees it
    want=got 1 1 0 0 1 0 1 1 1 0 0 1 1 0  MATCH
R04 test-threads: ended line gives nothing; exec's live grant
    want=got 1 1 0 0 1 1 1 1 1 1 0 0 1 0  MATCH
R05 demo-foods: admin's ended membership gives nothing; OH via Studio line
    want=got 1 1 1 1 1 0 1 1 1 1 0 0 1 0  MATCH
R06 placeholder-fitness: OH via Tech line on the paused contract
    want=got 1 1 0 1 1 0 1 0 0 0 0 0 1 0  MATCH
R07 brand_contacts rows (same as the brand)
    want=got 5 5 3 3 5 0 5 3 4 3 0 1 5 0  MATCH
R08 brand_contacts_public rows
    want=got 5 5 3 3 5 0 5 3 4 3 0 1 5 0  MATCH
R09 brand_contacts_public email shown
    want=got 5 5 1 0 5 0 0 3 4 3 0 0 2 0  MATCH
R10 brand_contacts_public phone shown
    want=got 5 5 1 0 5 0 0 3 4 3 0 0 2 0  MATCH
R11 email shown on NON-billing contacts (Finance must get 0)
    want=got 3 3 1 0 3 0 0 2 3 2 0 0 0 0  MATCH
R12 contracts rows
    want=got 5 5 0 0 5 0 0 4 0 0 0 0 5 0  MATCH
R13 contracts_public monthly_fee shown
    want=got 5 5 0 0 5 0 0 4 0 0 0 0 5 0  MATCH
R14 contracts_public one_time_fee and performance_terms shown (K2)
    want=got 1 1 0 0 1 0 0 0 0 0 0 0 1 0  MATCH
R15 contract_services rows (fee audience plus brand readers, not Sales Ops)
    want=got 7 7 4 3 7 1 0 6 6 3 0 1 7 0  MATCH
R16 contract_services_public rows with brand and service name
    want=got 7 7 4 3 7 1 0 6 6 3 0 1 7 0  MATCH
R17 contract_services_public monthly_fee shown
    want=got 7 7 0 0 7 0 0 6 0 0 0 0 7 0  MATCH
R18 sows rows
    want=got 2 2 2 1 2 0 0 2 1 1 0 0 2 0  MATCH
R19 sow_items rows
    want=got 3 3 3 2 3 0 0 3 2 2 0 0 3 0  MATCH
R20 monthly_deliverables rows (docs/04 §3 SOW: Sales Ops none)
    want 2 2 2 2 2 0 0 2 2 2 0 0 2 0
    got  2 2 2 2 2 0 2 2 2 2 0 0 2 0  DIFF   (D4)
R21 opportunities rows
    want=got 8 8 0 0 8 6 8 5 0 0 0 0 8 0  MATCH
R22 opportunities OPP-0001 and OPP-0005 (exec owns neither)
    want=got 2 2 0 0 2 0 2 1 0 0 0 0 2 0  MATCH
R23 opportunities_public contact_email shown
    want=got 8 8 0 0 8 6 8 5 0 0 0 0 0 0  MATCH
R24 proposals rows
    want=got 4 4 0 0 4 3 4 2 1 0 0 0 4 0  MATCH
R25 proposals_public value shown
    want=got 4 4 0 0 4 1 1 2 1 0 0 0 4 0  MATCH
R26 proposals_public monthly_value shown
    want=got 4 4 0 0 4 1 1 2 1 0 0 0 4 0  MATCH
R27 proposal_follow_ups rows
    want=got 1 1 0 0 1 1 1 1 1 0 0 0 1 0  MATCH
R28 growth_plans rows (TL prepared it)
    want=got 1 1 0 0 1 0 1 1 1 0 0 0 1 0  MATCH
R29 calls rows (sales call on OPP-0002, account review on test-threads)
    want=got 2 2 0 0 2 2 2 1 1 1 0 0 2 0  MATCH
R30 onboarding_items rows (sample-skincare)
    want=got 1 1 1 0 1 0 1 1 1 0 0 0 1 0  MATCH
R31 invoices rows
    want=got 3 3 1 0 3 0 0 1 0 0 0 0 3 0  MATCH
R32 payments rows
    want=got 2 2 0 0 2 0 0 1 0 0 0 0 2 0  MATCH
R33 people rows (directory)
    want=got 14 14 14 14 14 14 14 14 14 14 14 14 14 14  MATCH
R34 people_private rows
    want=got 2 0 0 0 0 0 0 0 0 0 2 0 0 0  MATCH
R35 people_private_public personal_email shown
    want=got 0 0 0 0 0 0 0 0 0 0 2 0 0 0  MATCH
R36 people_private_public date_of_birth or documents_due_on shown
    want=got 0 0 0 0 0 0 0 0 0 0 2 0 0 0  MATCH
R37 people_private documents_complete (Founder's one field)
    want=got 2 0 0 0 0 0 0 0 0 0 2 0 0 0  MATCH
R38 people_costs rows
    want=got 2 2 0 0 0 0 0 0 0 0 0 0 2 0  MATCH
R39 people_costs_public monthly_cost shown
    want=got 2 2 0 0 0 0 0 0 0 0 0 0 2 0  MATCH
H01-H24 select * / hidden column / WHERE / ORDER BY / UPDATE..WHERE on people_private, people_costs,
        brand_contacts, contracts, contract_services, opportunities, proposals; auth_user_id and select * on people
    want=got 42501 for all 14 in each of the 24 cases  MATCH (24 of 24)
H25 brand_contacts insert on demo-foods RETURNING *
    want=got 42501 x14  MATCH
H26 brand_contacts insert on demo-foods RETURNING id
    want=got 1 1 42501 42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501  MATCH
H27 contracts insert RETURNING *
    want=got 42501 x14  MATCH
H28 contracts insert RETURNING id
    want=got 42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 1 42501  MATCH
H29 contracts update RETURNING monthly_fee
    want=got 42501 x14  MATCH
H30 contract_services insert RETURNING *
    want=got 42501 x14  MATCH
H31 contract_services insert RETURNING id
    want=got 42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 1 42501  MATCH
H32 proposals update P1 RETURNING *
    want=got 42501 x14  MATCH
H33 proposals update P1 RETURNING id
    want=got 0 1 0 0 1 1 1 1 0 0 0 0 0 0  MATCH
H34 opportunities insert RETURNING *
    want=got 42501 x14  MATCH
H35 opportunities insert RETURNING id
    want 42501 1 42501 42501 1 1 1 42501 42501 42501 42501 42501 42501 42501
    got  42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501  DIFF   (D1)
H36 people_private insert RETURNING *
    want=got 42501 x14  MATCH
H37 people_private insert RETURNING person_id
    want=got 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501  MATCH
H38 people_costs update RETURNING *
    want=got 42501 x14  MATCH
H39 people insert RETURNING *
    want=got 42501 x14  MATCH
H40 people insert RETURNING id
    want=got 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501  MATCH
H41 people update RETURNING *
    want=got 42501 x14  MATCH
W01 contracts update (Founder and AM read only)
    want=got 0 5 0 0 5 0 0 0 0 0 0 0 5 0  MATCH
W02 contracts insert
    want=got 42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 1 42501  MATCH
W03 contract_services update (Founder read only)
    want=got 0 7 0 0 7 0 0 0 0 0 0 0 7 0  MATCH
W04 proposals update P1 (Founder read only; preparing TL cannot edit)
    want=got 0 1 0 0 1 1 1 1 0 0 0 0 0 0  MATCH
W05 proposals insert on OPP-0006
    want=got 42501 1 42501 42501 1 1 1 1 42501 42501 42501 42501 42501 42501  MATCH
W06 proposals: owner moves P1 to OPP-0005 (not theirs)
    want=got 0 1 0 0 1 42501 1 1 0 0 0 0 0 0  MATCH
W07 brands update city on demo-foods
    want=got 1 1 0 0 1 0 0 1 0 0 0 0 0 0  MATCH
W08 brands: hand demo-foods to the Head of Sales (AM refused)
    want=got 1 1 0 0 1 0 0 42501 0 0 0 0 0 0  MATCH
W09 brand_contacts: move BC1 to placeholder-fitness (AM refused)
    want=got 1 1 0 0 1 0 0 42501 0 0 0 0 0 0  MATCH
W10 brand_contacts insert on demo-internal-lab (its AM is the DMH)
    want=got 1 1 1 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501  MATCH
W11 brand_members insert on demo-foods (TL reads only)
    want=got 1 1 42501 42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501  MATCH
W12 invoices: AM moves I1 to placeholder-fitness
    want=got 0 0 0 0 0 0 0 42501 0 0 0 0 1 0  MATCH
W13 invoices insert for demo-internal-lab
    want=got 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501  MATCH
W14 payments: AM moves PY1 to I2 (placeholder-fitness)
    want=got 0 0 0 0 0 0 0 42501 0 0 0 0 1 0  MATCH
W15 opportunities: hand OPP-0003 to the Head of Sales
    want=got 0 1 0 0 1 42501 1 1 0 0 0 0 0 0  MATCH
W16 opportunities: edit OPP-0005 (exec does not own it)
    want=got 0 1 0 0 1 0 1 1 0 0 0 0 0 0  MATCH
W17 calls insert on OPP-0005
    want=got 42501 1 42501 42501 1 42501 1 1 42501 42501 42501 42501 42501 42501  MATCH
W18 sows: AM moves S1 to placeholder-fitness
    want=got 0 0 0 0 0 0 0 42501 0 0 0 0 0 0  MATCH
W19 sows: AM attaches the pre-brand S2 (OPP-0004) to placeholder-fitness, another AM's brand
    want 0 0 0 0 0 0 0 42501 0 0 0 0 0 0
    got  0 0 0 0 0 0 0 1 0 0 0 0 0 0  DIFF   (D2)
W20 sows insert on demo-internal-lab with OPP-0003 (brand AM is the DMH, opp AM is Harish)
    want 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501
    got  42501 42501 1 42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501  DIFF   (D2)
W21 sow_items: TL moves the social media line to Studio (service and owning department)
    want=got 0 0 0 0 0 0 0 1 42501 0 0 0 0 0  MATCH
W22 sow_items: edit the social media line
    want=got 0 0 0 0 0 0 0 1 1 0 0 0 0 0  MATCH
W23 sow_items: edit the photography line
    want=got 0 0 0 0 0 0 0 1 0 0 0 0 0 0  MATCH
W24 monthly_deliverables: correct the social media line
    want=got 0 0 0 0 0 0 0 1 1 0 0 0 0 0  MATCH
W25 people: HR promotes the Employee to Business Head
    want=got 0 0 0 0 0 0 0 0 0 0 42501 0 0 0  MATCH
W26 people: edit the Employee's designation
    want=got 0 0 0 0 0 0 0 0 0 0 1 0 0 0  MATCH
W27 people: HR edits own row
    want=got 0 0 0 0 0 0 0 0 0 0 0 0 0 0  MATCH
W28 people_private update (Founder reads only)
    want=got 0 0 0 0 0 0 0 0 0 0 2 0 0 0  MATCH
W29 people_costs insert
    want=got 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501  MATCH
W30 delegations insert from the Head of Sales to the TL
    want=got 1 1 42501 42501 1 42501 42501 42501 42501 42501 1 42501 42501 42501  MATCH
W31 access_grants insert (nobody directly)
    want=got 42501 x14  MATCH
W32 delete from brands (G-02)
    want=got 42501 x14  MATCH
W33 truncate payments
    want=got 42501 x14  MATCH
W34 calls insert tying the exec's OPP-0002 to demo-internal-lab (writer must hold both scopes)
    want 42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501
    got  1 1 1 42501 1 1 1 42501 42501 42501 42501 42501 42501 42501  DIFF   (D3)
TOTAL 109 match of 114 cases
```

H01–H24 are summarised in one line here; each was run and printed separately as 42501 for all 14 (see `matrix_compact.txt`).

**The cases the brief asked for:**
- **Founder read-only on contracts and proposals:** W01–W05. The Founder reads them all (R12, R24) but gets 0 or 42501 on every write.
- **Finance sees only billing contacts' email and phone:** R09 and R10 give `fin 2` (BC2 and BC4); R11 gives `fin 0`.
- **The preparer of a proposal sees its values:** R25 and R26. The exec sees P2, Sales Ops P3 and the TL P1, but none of the owner's other proposals.
- **A Sales executive sees only their own leads:** R21 gives `exec 6`; R22 gives `exec 0`; R23 shows contacts for own leads only.
- **A Team Lead reaches a brand through a contract line in their department:** R02. sample-skincare is visible only through the draft K4 social media line; the Employee of the same department does not get it, and the ended K3 line gives the DMH nothing (R03).
- **An exited person sees nothing:** see the next section.
- **The hidden-column views:** R08–R17, R23, R25, R26 and R35–R39.

**Exited people and escalation probes (real output):**
```
EXIT before founder: 31 of 38 relations non-empty (business_units=6, ..., proposals_public=4)
EXIT before fin:     27 of 38 relations non-empty
EXIT before emp:     14 of 38 relations non-empty
EXIT after founder:  0 of 38 relations non-empty: -
EXIT after fin:      0 of 38 relations non-empty: -
EXIT after emp:      0 of 38 relations non-empty: -
EXIT helpers founder: 1      (my_role and current_person_id null; can_see_*/can_edit_* false; my_department_ids and my_unit_ids empty)
EXIT write fin (insert invoice): 42501
EXIT write fin (update invoices): 0
ESC1 Portal Admin: brands, make self head of Studio, brands, contract lines: 0 1 1 2
ESC2 HR: brands, make self lead of Social media, brands, contacts rows: 0 1 2 2
ESC3 Portal Admin: brands, make self lead of Social media, brands: 0 1 2
ESC5 Sales exec: own OPP-0003 set account_manager_id to the DMH (column write, P1-T04b): 1
```

**Follow-up probe on D1 (`probe2.sql`, real output):**
```
X01 brands insert, no RETURNING            want 1 1 42501 42501 1 42501 ...  got same  MATCH
X02 brands insert RETURNING id             want 1 1 42501 42501 1 42501 ...  got 42501 x14  DIFF
X03 brands update RETURNING id             want=got 1 1 0 0 1 0 0 1 0 0 0 0 0 0  MATCH
X04 opportunities insert, no RETURNING     want=got 42501 1 42501 42501 1 1 1 42501 ...  MATCH
X05 opportunities insert RETURNING id      got 42501 x14  DIFF
X06 sows insert for demo-foods, no RETURNING  want=got am 1, others 42501  MATCH
X07 sows insert for demo-foods RETURNING id   got 42501 x14  DIFF
X08 brand_links insert RETURNING id        want=got 1 1 42501 42501 1 42501 42501 1 42501 ...  MATCH
BH brands insert returning id -> 42501: new row violates row-level security policy for table "brands"
BH opportunities insert returning id -> 42501: new row violates row-level security policy for table "opportunities"
```

## Real command output

`supabase db reset` (from admin_panel-p1-t03, 15:33:42Z):
```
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
Finished supabase db reset on branch p1-t03.
reset exit 0
```

`supabase test db` (15:34:24Z, worktree at d889c29):
```
.../helpers/00_search_path.test.sql .... ok
.../helpers/01_identity.test.sql ....... ok
.../helpers/02_working_time.test.sql ... ok
.../helpers/qa_p1t02_probes.test.sql ... ok
.../rls/00_rls_guard.test.sql .......... ok
.../rls/01_grants.test.sql ............. ok
.../rls/02_policy_shape.test.sql ....... ok
.../rls/10_org.test.sql ................ ok
.../rls/11_clients.test.sql ............ ok
.../rls/12_catalogue.test.sql .......... ok
.../rls/13_sales.test.sql .............. ok
.../rls/14_billing.test.sql ............ ok
.../schema/00_spec_columns.test.sql .... ok
.../seed/seed_shape.test.sql ........... ok
.../triggers/audit.test.sql ............ ok
.../triggers/qa_p1t05_probes.test.sql .. ok
All tests successful.
Files=16, Tests=2967,  9 wallclock secs
Result: PASS
```

`qa_p1t05_probes.test.sql` as of 6784635, run alone through psql. This is the only test file that differs between the two commits.
```
1..27
not ok 3 - masked columns per table match spec/schema.json pii flags plus the secret-like list
not ok 11 - only postgres and service_role may insert into audit_log; authenticated and anon may not
ok: 25 not ok: 2
```
So at 6784635 the suite is 2967 − 32 + 27 = 2962 tests, with exactly tests 3 and 11 of `qa_p1t05_probes` failing.

Types:
```
$ supabase gen types typescript --local > gen.ts
gen exit 0
$ cmp gen.ts <(git show 6784635:web/src/types/database.ts)
gen identical to committed database.ts
```

Grants (excerpts from `grants.out`):
```
G1a anon or PUBLIC table-level privileges (public, private, work, audit): (0 rows)
G1b anon or PUBLIC column-level privileges: (0 rows)
G1c anon_relations_with_any_privilege 0 | anon_sequences_with_any_privilege 0
G1d anon functions it can EXECUTE: (0 rows); anon_usage_private f
G2  authenticated TRUNCATE/REFERENCES/TRIGGER/DELETE/MAINTAIN: (0 rows); public_tables_checked 113
G3  postgres | public | r | {postgres=arwdDxtm/postgres,authenticated=arw/postgres,service_role=arwdDxtm/postgres}
    postgres | public | S | {postgres=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres}
    postgres | public | f | {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
    supabase_admin | public | r | {...,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,...}   (decision 11)
G4  probe objects:  anon: t_* all f, f_execute t | authenticated: select/insert/update t, delete/truncate/refs/trigger/maintain f, s_update t
G5  people f auth_user_id | people_private f personal_email,personal_phone,date_of_birth,emergency_contact,documents_due_on
    people_costs f monthly_cost | brand_contacts f email,phone | contracts f monthly_fee,one_time_fee,performance_terms
    contract_services f monthly_fee,one_time_fee | opportunities f contact_email,contact_phone | proposals f value,monthly_value
    other 23 P1-T03 tables: none without table SELECT
G6  7 views {security_invoker=true}, auth_select t, auth_write f, anon_select f
G7  31 tables; deviation rows: (0 rows); INSERT 31 / SELECT 31 / UPDATE 31; DELETE or ALL anywhere: (0 rows); other policies in public 0
G8  unwrapped helper calls: (0 rows); policy_expressions 124, helper_calls_total 147; 6 constant-false expressions
    sample: brands_update using ( SELECT can_edit_brand(brands.id) AS can_edit_brand)
G9  27 public helpers + 11 private: all definer, stable ('s'), search_path=public, pg_temp, anon_x f;
    private.me/today/department_ids/unit_ids: auth_x f
G10 ad_metrics_daily_id_seq: authenticated usage t, update t; audit_log_id_seq f f
G11 anon: permission denied for function can_see_brand / current_person_id / my_role / can_see_brand_fees;
    permission denied for table brands, services; for view contracts_public; for schema private;
    authenticated: permission denied for function me, department_ids; permission denied for table payments (truncate)
```

Mutations. Each was inserted right after the test file's own `begin;`, so the file's `rollback;` undoes it.

| Mutation | What was loosened |
|---|---|
| M1 | helper `can_see_brand_fees` adds `sales_ops` |
| M2 | policy `opportunities_select` becomes `using (true)` |
| M3 | grant `select (monthly_fee) on contracts to authenticated` |
| M4 | accessor `brand_contacts_hidden`: Finance sees every contact |
| M5 | policy `brands_update` gets `with check (true)` |
| M6 | policy `brands_select` with the helper call unwrapped |
| M7 | grant `execute on can_see_brand to anon` |
| M8 | a DELETE policy on payments |
| M9 | policy `people_update` drops its guards |
| M10 | accessor `proposals_hidden` shows values to every reader |

```
M0_baseline (all 8 rls files): 0 not ok
M1 12_catalogue: not ok 8 (tests 3-10) | M1 14_billing: not ok 3 (2, 3, 12)
M2 13_sales: not ok 2 (2, 34)
M3 01_grants: not ok 1 (19) | M3 12_catalogue: not ok 1 (14)
M4 11_clients: not ok 2 (6, 7)
M5 11_clients: not ok 1 (16)
M6 02_policy_shape: not ok 1 (11) | M6 11_clients: 0
M7 01_grants: not ok 1 (4) | M7 02_policy_shape: not ok 1 (3)
M8 02_policy_shape: not ok 2 (8, 10) | M8 14_billing: 0
M9 10_org: not ok 5 (33-37)
M10 13_sales: not ok 2 (9, 10)
M0_baseline again after all mutations: 0 not ok
post-state: 93 policies, delete_or_all 0, qa policy left 0; anon_can_see_brand f; auth_contract_fee f; fees_has_sales_ops f;
            contacts_keeps_is_billing t; proposals_keeps_prepared_by t; same 10 migrations
```

Spec check:
```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
$ git diff --exit-code --stat -- spec 'docs/*.generated.md' templates supabase/seed/reference.sql supabase/tests/schema   -> exit 0
$ git status --porcelain --untracked-files=all -- (same paths)   -> 0 lines
```

Web gates, in a scratch copy only:
```
$ git -C admin_panel-p1-t03 archive 6784635 web spec/schema.json | tar -x -C <scratch>/webgate
$ pnpm install --offline --frozen-lockfile   -> Packages: +601 (100% reused), Done, exit 0 (@tanstack/react-table build script left unapproved)
$ pnpm typecheck   -> next typegen && tsc --noEmit, Types generated successfully, exit 0
$ pnpm test        -> Test Files 17 passed (17), Tests 336 passed (336), exit 0
```

G-01:
```
$ git diff --name-status 8a24b35 6784635
A orchestration/reports/P1-T03-build.md
A supabase/migrations/20261222143627_02_rls_helpers.sql ... 20261222143641_04_views.sql (7)
A supabase/tests/rls/01_grants, 02_policy_shape, 10_org, 11_clients, 12_catalogue, 13_sales, 14_billing (7)
M web/src/types/database.ts
```
No merged migration was edited.

## Builder's claims, checked

| Builder's claim | What I found |
|---|---|
| 93 policies, no DELETE or ALL | Confirmed (G7) |
| 23 helpers: definer, stable, `public, pg_temp`, not executable by anon | Confirmed (G9) |
| 7 `security_invoker` views, read-only | Confirmed (G6) |
| Grants cutback and default privileges | Confirmed (G1–G4) |
| 2962 tests with the 2 known failures | Confirmed for 6784635 |
| Types identical | Confirmed |
| Mutation check | Confirmed with my own 10 mutations |
| 157 matrices match | True for the builder's own cases, but none of them exercises INSERT RETURNING (D1), cross-scope SOW writes (D2), cross-scope calls (D3) or Sales Ops on `monthly_deliverables` (D4) |

FAIL

---

# Round 2

Independent QA of P1-T03 round 2 at commit `2ac2f58`, branch `p1-t03`, compared with `6784635`. The builder's
"Round 2" section starts at line 773 of `P1-T03-build.md`.

- During this round HEAD moved to `c673239` (security report round 2). That commit adds only
  `orchestration/reports/P1-T03-security.md`.
- `git diff --quiet 2ac2f58 c673239 -- supabase web/src/types` exits 0, so both database runs below tested the
  round-2 code.

**Verdict: PASS.**
- Every round-1 defect (D1 to D4) is fixed.
- My round-1 matrix matches 114 of 114 rows, with eight rows updated to the coordinator's decisions.
- `probe2` matches 8 of 8.
- My new round-2 cases give 165 of 166 matches. The one difference is my own fixture error (details below).
- The full suite passes on a clean reset (3053 tests), the spec check is clean, and typecheck and test pass.
- One defect remains, and it is Low (D5): one of my 15 mutations is not caught by the suite.
- I reproduced the security reviewer's open M-R2-1 independently (C15). It is reported below but not counted in this
  verdict; the reasons are given there.

## Expectations I changed for the coordinator's decisions (LOG.md, P1-T03 round 2 entries)

I changed these eight rows of `matrix.sql` and labelled each one `[r2 want: coordinator decision]` in
`qa-p1t03/r2/matrix_r2.sql`. No other expectation changed. In each "Round 1 want" / "Round 2 want" pair below, only
the named users' values changed.

| Row | Decision | Round 1 want | Round 2 want |
|---|---|---|---|
| R25, R26 | Proposal values go only to a preparing Team Lead | exec 1, ops 1 | exec 0, ops 0 |
| R31 | AM powers need the `account_manager` role; the seed's AM of demo-internal-lab is the DMH | dmh 1 | dmh 0 |
| W10 | same | dmh 1 | dmh 42501 |
| W13 | same | dmh 1 | dmh 42501 |
| W20 | same | dmh 1 | dmh 42501 (everyone 42501) |
| W12 | Finance may not move I1 to another brand while it keeps demo-foods' contract | fin 1 | fin 42501 |
| W30 | HR writes no delegations until P1-T17 | hr 1 | hr 42501 |

## Defects

| # | Severity | Kind | Summary |
|---|---|---|---|
| D5 | Low | test gap | The suite does not pin the round-2 rule "`opportunities.owner_id` counts only for a Sales executive" (security H1). Mutation N13 removes that rule and all 59 tests in `13_sales` still pass. |

### D5 (Low): the owner role binding is not pinned

**Steps.**
1. Take `supabase/tests/rls/13_sales.test.sql` and insert this right after its `begin;`:
   `create or replace function public.can_see_opportunity_row(...)`, with the current body but with
   `(me.role = 'sales_exec' and p_owner_id = me.id)` changed to `(p_owner_id = me.id)`. The file is
   `qa-p1t03/r2/mut/N13_owner_any_role__13_sales.test.sql`.
2. Run the file through psql.
3. Result: `plan 1..59 | ok 59 | not ok 0`.

**Expected.** At least one failure.
- Test 269 ("Sales Ops names the Portal Admin owner of OPP-0006: no row and no contact") says "no row", but its query
  reads only `opportunities_public where contact_email is not null`.
- `can_see_opportunity_contacts` has its own role check, so contacts stay hidden under the mutation.
- The row itself becomes visible to the Portal Admin, and no test checks it.

**My case catches it.** H06: Sales Ops makes the Portal Admin owner of OPP-0003, then the admin reads opportunities.
- On the round-2 code: `1 0`.
- Under N13, in the same rolled-back transaction: `1 1`.

**Fix.** Change the read in test 269, or add a test: `select 1 from public.opportunities` as the admin after the
steer, expecting `1 then 0`.

**Why Low.** The code is correct today. Only the regression pin is missing. Under the mutation the leak would be lead
rows only: contacts and values have their own role checks.

### Not a defect: D45 is my fixture error

D45: Finance moves invoice I1 to placeholder-fitness together with K2, a consistent move.

| Run | Result |
|---|---|
| Want | `fin 1` |
| Got | `fin 23505` |

- The cause is the partial unique index `invoices_brand_id_contract_id_period_month_idx (brand_id, contract_id,
  period_month) where kind = 'tax_invoice' and status <> 'void'`. My fixture I2 already holds
  (placeholder-fitness, K2, this month). The 23505 is raised after the RLS check has passed.
- Follow-up D45b (`r2/followup.sql`), the same update with `period_month = null`:
  `0 0 0 0 0 0 0 42501 0 0 0 0 1 0`. This matches the want: Finance 1, the AM 42501.

## Round-1 defects re-checked

| Defect | Round 2 evidence | Status |
|---|---|---|
| D1: INSERT ... RETURNING | `probe2`: X02 brands, X05 opportunities and X07 sows RETURNING id now give 1 to every permitted writer (8 of 8 rows match). Matrix H35 matches. New A01 to A30 cover 30 tables (brands, opportunities, sows, calls, contracts, invoices, people, delegations and more): each table's insert gives the same 14-user vector with and without `RETURNING`, 30 of 30 pairs (`RETURNING property: 30 insert pairs, 30 identical`) | Fixed |
| D2: SOW onto another AM's brand | W19: am 42501. W20: everyone 42501. New D02, D04, D06, D08 to D14 and D17 are refused; D01, D03, D05, D07, D15 and D16 (consistent parents) are allowed | Fixed |
| D3: calls across scopes | W34: only bh and hos. New D30 to D35 | Fixed |
| D4: Sales Ops on monthly_deliverables | R20: ops 0. LOG line 75 records §3 SOW ("Sales Ops none") as the rule, so this was a policy bug | Fixed |

## Acceptance criteria and evidence (round 2)

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | §3 rows hold for the 14 users | Met | Matrix: 114 of 114 (`TOTAL 114 match of 114 cases`). Round-2 cases: 165 of 166, and the one DIFF is my fixture (D45). The builder's 3053 assertions pass |
| 2a | anon has no table privileges | Met | `grants.sql` re-run: G1a and G1b return 0 rows; G1c returns 0 relations and 0 sequences; G1d returns 0 functions |
| 2b | authenticated has no TRUNCATE, REFERENCES, TRIGGER or DELETE | Met | G2: 0 rows; 113 tables checked |
| 2c | Default privileges | Met | G3 and G4 are unchanged from round 1 |
| 2d | No table-level SELECT on hidden-column tables | Met | G5 is unchanged |
| 3 | `(select fn())` wrapping | Met | G8: 0 unwrapped calls; 124 expressions, 158 helper calls (147 in round 1) |
| 4 | anon executes no helper | Met | G9: the five new helpers are definer, stable, with `search_path=public, pg_temp`, anon_x f. The two guard functions are invoker and executable only by postgres (`{postgres=X/postgres}`). G11: anon gets permission denied |
| 5, 6 | No DELETE or ALL policy; 1/1/1 policies on the 31 tables | Met | G7: no deviation rows; 31/31/31; DELETE or ALL: 0 rows; 93 policies |
| 7, 8 | Hidden columns and `auth_user_id` | Met | H01 to H41 match |
| 9 | Writes: WITH CHECK keeps rows in scope; RETURNING works | Met | W01 to W34 match; A01 to A30 match; D01 to D54 match except D45 (fixture) |
| 10 | Exited people see nothing | Met | Before exit 31, 27 and 14 relations; after exit 0 of 38 each. The exited Finance user's insert gives 42501 and update gives 0 |
| 11 | New rules: guard triggers on departments, business_units, services and people | Met | B01 to B40 match (G42501 = refused by the guard; see the cases section) |
| 12 | New rules: delegations with and without `'approvals'` | Met | C01 to C14 and C20 to C23 match |
| 13 | New rules: scope consistency for SOWs, deliverables, calls, invoices and payments | Met | D01 to D54 match (D45: fixture) |
| 14 | Full suite on a clean reset | Met | `Files=16, Tests=3053`, `Result: PASS`, matching the builder's count |
| 15 | Spec check | Met | `ok: 113 tables, ...`, and `diff -rq` of a scratch copy before and after shows no change |
| 16 | Mutation (at least 4 new rules) | Met (D5 Low) | 15 mutations of round-2 rules; 14 caught; N13 not caught (D5) |
| 17 | Web gates | Met | Scratch copy of `2ac2f58`: typecheck exit 0; vitest 17 files, 336 tests pass |
| – | Types | Met | `supabase gen types` after the reset is byte-identical (`cmp`) to `database.ts` at `2ac2f58` |
| – | G-01 | Met | `git show --stat 2ac2f58`: the 7 migrations, 6 RLS test files, `database.ts` and the build report. The other files in `6784635..2ac2f58` come from the merge of p1-foundation and from coordinator commits. No merged migration was edited (`git diff 6784635 9d3bb80 -- supabase/migrations` is empty) |

## Round-2 cases (`qa-p1t03/r2/cases.sql`, generated by `gen_cases.py`)

**How the cases ran.**
- One rolled-back transaction holds the round-1 fixtures plus four more:
  - OPP-0006 is linked to demo-foods;
  - OPP-0007 is linked to placeholder-fitness;
  - K7 is a draft demo-foods contract from OPP-0004;
  - D1 is a remarks-only delegation from the TL to talent.
- `qa_as2` prints `G42501` when the 42501 comes from a guard trigger (its message cites docs/04 §7), so a guard
  refusal can be told apart from an RLS refusal.
- `qa_multi` runs steps as different people in sequence, then undoes them all.

**How to read the results.**
- Users are in the usual order: founder, bh, dmh, oh, hos, exec, ops, am, tl, emp, hr, talent, fin, admin.
- "1: founder bh; others 42501" means those users got 1 and everyone else got 42501.
- For insert matrices, "others 42501" is RLS refusing the row. For update matrices, "others 0" is the USING clause
  filtering the row out.

```
A01 brands (with and without RETURNING id)                   want=got  1: founder bh hos; others 42501
A02 brand_contacts on demo-foods                             want=got  1: founder bh hos am; others 42501
A03 brand_members on demo-foods                              want=got  1: founder bh hos am; others 42501
A04 brand_links on demo-foods                                want=got  1: founder bh hos am; others 42501
A05 client_issues on demo-foods                              want=got  1: founder bh hos am; others 42501
A06 opportunities (owner and AM = me)                        want=got  1: bh hos exec ops am; others 42501
A07 calls on OPP-0003 only                                   want=got  1: bh hos exec ops am; others 42501
A08 calls on demo-foods only                                 want=got  1: founder bh hos am; others 42501
A09 growth_plans on OPP-0003                                 want=got  1: bh hos exec ops am; others 42501
A10 proposals on OPP-0003                                    want=got  1: bh hos exec ops am; others 42501
A11 proposal_follow_ups on P1                                want=got  1: bh hos exec ops am; others 42501
A12 contracts on demo-foods                                  want=got  1: bh hos fin; others 42501
A13 contract_services on K1                                  want=got  1: bh hos fin; others 42501
A14 sows on demo-foods with K1                               want=got  1: am; others 42501
A15 sow_items on S1 (social media)                           want=got  1: am tl; others 42501
A16 invoices on demo-foods with K1                           want=got  1: am fin; others 42501
A17 payments on I1                                           want=got  1: am fin; others 42501
A18 delegations TL to talent                                 want=got  1: founder bh dmh tl; others 42501
A19 departments (no lead)                                    want=got  1: founder bh hr admin; others 42501
A20 business_units (no head)                                 want=got  1: founder bh admin; others 42501
A21 services                                                 want=got  1: bh admin; others 42501
A22 people (employee)                                        want=got  1: hr; others 42501
A23 people_private for the TL (RETURNING person_id)          want=got  1: hr; others 42501
A24 people_costs                                             want=got  1: fin; others 42501
A25 holidays                                                 want=got  1: hr; others 42501
A26 allowed_email_domains                                    want=got  1: founder admin; others 42501
A27 sectors                                                  want=got  1: admin; others 42501
A28 access_grants / A29 onboarding_items / A30 monthly_deliverables   want=got  others 42501
RETURNING property: 30 insert pairs, 30 identical with and without RETURNING
B01 departments: set social media lead to the Employee       want=got  1: founder bh; G42501: hr admin; others 0
B02 departments: clear the social media lead                 want=got  1: founder bh; G42501: hr admin; others 0
B03 departments: rename only                                 want=got  1: founder bh hr admin; others 0
B04 departments: lead_person_id set to its own value         want=got  1: founder bh hr admin; others 0
B05 departments: insert with a lead                          want=got  1: founder bh; others G42501
B06 departments: upsert onto social_media setting lead = me  want=got  1: founder bh; G42501: hr admin; others 42501
B07 business_units: Studio head = Portal Admin               want=got  1: founder bh; G42501: admin; others 0
B08 business_units: rename only                              want=got  1: founder bh admin; others 0
B09 business_units: insert with a head                       want=got  1: founder bh; others G42501
B10 business_units: upsert onto studio setting head = me     want=got  1: founder bh; G42501: admin; others 42501
B11 services: move content_creation to social media dept    want=got  1: bh; G42501: admin; others 0
B12 services: move content_creation to the Agency unit       want=got  1: bh; G42501: admin; others 0
B13 services: rename only                                    want=got  1: bh admin; others 0
B14 services: upsert onto content_creation moving its dept   want=got  1: bh; G42501: admin; others 42501
B15 people: move the TL to the SEO department                want=got  G42501: hr; others 0
B16 people: move the Employee to the SEO department          want=got  1: hr; others 0
B17 people: move the DMH to the Studio unit                  want=got  G42501: hr; others 0
B18 people: move the OH to the Studio unit                   want=got  G42501: hr; others 0
B19 people: give the DMH a department (no reach)             want=got  1: hr; others 0
B20 people: TL keeps the role, changes department            want=got  G42501: hr; others 0
B21 people: Employee reports to HR                           want=got  G42501: hr; others 0
B22 people: Employee reports to the DMH                      want=got  1: hr; others 0
B23 people: insert an employee reporting to HR               want=got  G42501: hr; others 42501
B24 people: insert a team_lead                               want=got  42501: founder bh; others G42501
B25 people: upsert the Employee to team_lead                 want=got  G42501: hr; others 42501
B30 people: Employee role -> each of the 14 roles            want=got  hr 1 for employee, sales_exec, talent;
                                                                       hr G42501 for the other 11; others 0
B40 HR: demote the TL, move the department, promote back     want=got  1 1 G42501
C01 TL delegates remarks only to talent; then talent reads brands and contract lines   want=got  1 1 1
C02 TL delegates alerts and remarks                          want=got  1 1 1
C03 TL delegates approvals                                   want=got  1 3 5
C04 TL delegates with the default covers                     want=got  1 3 5
C05 approvals, ended yesterday                               want=got  1 1 1
C06 approvals, starts tomorrow                               want=got  1 1 1
C07 approvals from a TL who then exits                       want=got  1 1 1 1
C08 approvals from a lead who is not a Team Lead             want=got  1 1 1 1
C09 approvals from a TL who no longer leads the department   want=got  1 1 1 1
C10 DMH (Agency head) delegates approvals                    want=got  1 3 5
C11 DMH delegates remarks only                               want=got  1 1 1
C12 OH delegates approvals (its units are grants)            want=got  1 1 1
C13 DMH no longer heads Agency, delegates approvals          want=got  1 1 1 1
C14 TL->TL by TL; TL->DMH by DMH; TL->talent by DMH; DMH->talent by HR; same by admin   want=got  42501 42501 1 42501 42501
C15 HR puts the TL under talent; talent delegates the TL's approvals to HR; HR reads brands   1 1 2  (see M-R2-1 below)
C20 delegations: from me to talent (approvals)               want=got  42501: hr talent admin; others 1
C21 delegations: re-point D1 (TL->talent) to me              want=got  1: founder bh; 42501: dmh tl; others 0
C22 delegations: re-point D1 to come from the DMH            want=got  1: founder bh dmh; 42501: tl; others 0
C23 delegations: extend D1 by a day                          want=got  1: founder bh dmh tl; others 0
D01 sows: demo-foods + K1 (its contract)                     want=got  1: am; others 42501
D02 sows: demo-foods + K2 (another brand's contract)         want=got  others 42501
D03 sows: demo-foods + OPP-0006 (brand demo-foods)           want=got  1: am; others 42501
D04 sows: demo-foods + OPP-0007 (brand placeholder-fitness)  want=got  others 42501
D05 sows: demo-foods + OPP-0003 (no brand, AM Harish)        want=got  1: am; others 42501
D06 sows: demo-foods + OPP-0001 (no brand, not Harish's)     want=got  others 42501
D07 sows: pre-brand OPP-0004 + K7 (OPP-0004's contract)      want=got  1: am; others 42501
D08 sows: pre-brand OPP-0004 + K1 (not OPP-0004's)           want=got  others 42501
D09 sows: pre-brand OPP-0001 (not Harish's)                  want=got  others 42501
D10 sows: no brand, no opportunity                           want=got  others 42501
D11 sows: placeholder-fitness (its AM is the Head of Sales)  want=got  others 42501
D12 sows: demo-internal-lab (its AM is the DMH)              want=got  others 42501
D13 sows: S1 contract -> K2                                  want=got  42501: am; others 0
D14 sows: S1 opportunity -> OPP-0007                         want=got  42501: am; others 0
D15 sows: S1 opportunity -> OPP-0006                         want=got  1: am; others 0
D16 sows: pre-brand S2 brand -> demo-foods (Harish's)        want=got  1: am; others 0
D17 sows: pre-brand S2 brand -> placeholder-fitness          want=got  42501: am; others 0
D20 monthly_deliverables: MD1 brand -> placeholder-fitness   want=got  42501: am tl; others 0
D21 monthly_deliverables: MD1 delivered_qty                  want=got  1: am tl; others 0
D22 monthly_deliverables: MD1 moved to the pre-brand line    want=got  42501: am tl; others 0
D23 monthly_deliverables: MD2 (Studio line) delivered_qty    want=got  1: am; others 0
D30 calls: OPP-0003 + demo-foods                             want=got  1: bh hos am; others 42501
D31 calls: OPP-0002 + demo-internal-lab                      want=got  1: bh hos; others 42501
D32 calls: CL1 (OPP-0002) filed under demo-foods             want=got  1: bh hos; 42501: exec ops; others 0
D33 calls: CL2 (test-threads review) tied to OPP-0002        want=got  42501: founder am; 1: bh hos; others 0
D34 calls: CL2 moved to placeholder-fitness                  want=got  1: founder bh hos; 42501: am; others 0
D35 calls: no parent                                         want=got  others 42501
D40 invoices: demo-foods + K2                                want=got  others 42501
D41 invoices: demo-foods + K1                                want=got  1: am fin; others 42501
D42 invoices: placeholder-fitness + K2                       want=got  1: fin; others 42501
D43 invoices: I1 contract -> K2                              want=got  42501: am fin; others 0
D44 invoices: I1 contract -> none                            want=got  1: am fin; others 0
D45 invoices: I1 -> placeholder-fitness with K2              want 42501: am; 1: fin; others 0
                                                             got  42501: am; 23505: fin; others 0   DIFF (fixture, see above)
D50 payments: on I2 (placeholder-fitness)                    want=got  1: fin; others 42501
D51 payments: on I3 (demo-internal-lab)                      want=got  1: fin; others 42501
D52 payments: PY1 moved to I2                                want=got  42501: am; 1: fin; others 0
D53 payments: PY2 moved to I1                                want=got  1: fin; others 0
D54 payments: PY1 amount                                     want=got  1: am fin; others 0
H01 ops names itself AM of OPP-0006, reads P1 value          want=got  1 0
H02 exec names itself AM of its 6 leads, reads values        want=got  6 0
H03 ops names itself preparer of P2, reads its value         want=got  1 0
H04 Head of Sales names the exec AM of demo-foods; exec reads the K1 fee            want=got  1 0
H05 control: Head of Sales names Harish AM of placeholder-fitness; Harish reads K2  want=got  1 1
H06 ops makes the Portal Admin owner of OPP-0003; admin reads opportunities         want=got  1 0
H07 ops names the TL preparer of P3; TL reads P3 value       want=got  1 1  (rule as decided; who sets prepared_by: P1-T04b)
H08 exec names the Employee owner of a call; Employee reads it   want=got  1 0
F01 HR changes the Head of Sales' work_email                 want=got  1  (observation, see forwarded)
TOTAL matrix 140 match of 141; TOTAL sequences 25 match of 25
```

What the talent counts in C01 to C13 mean:
- **Baseline: 1 brand, 1 contract line.** Talent is an observer on mock-motors.
- **3 brands, 5 lines with social-media reach.** The extra brands are demo-foods (live line L1) and sample-skincare
  (draft line L5). An ended contract or an ended line gives no reach.

## Mutation round (`qa-p1t03/r2/mut`, generated by `make_mut2.py` from the round-2 migrations)

Each mutation is inserted right after the test file's `begin;`, so the file's `rollback;` undoes it.

| Mutation | Rule loosened | Caught by (failing tests) |
|---|---|---|
| N1 | `private.department_ids`: a led department counts for any role | 10_org (59, 60); 12_catalogue (34 to 37) |
| N2 | delegated reach without `'approvals'` (`department_ids` and `unit_ids`) | 10_org (64, 68); 12_catalogue (41, 42) |
| N3 | `guard_top_only_columns` does nothing | 10_org (55 to 58); 12_catalogue (38, 39) |
| N4 | `guard_people` without the role check | 10_org (73 to 76) |
| N5 | `can_edit_sow_for` does not check the contract's brand | 12_catalogue (47) |
| N6 | `calls_insert` accepts either parent | 13_sales (54 to 56) |
| N7 | `can_edit_invoice_for` does not check the contract | 14_billing (12, 14) |
| N8 | `brands_select` back to the lookup form `can_see_brand(id)` | 02_policy_shape (13); 11_clients (13: insert returning) |
| N9 | `manages_brand` for any role | 11_clients (15, 24, 26, 30); 13_sales (31); 14_billing (5, 8) |
| N10 | `delegations_insert` lets HR write again | 10_org (46, 69 to 71) |
| N11 | `monthly_deliverables_select` lets Sales Ops read again | 12_catalogue (13) |
| N12 | proposal values for any preparer | 13_sales (9, 10, 36 to 38, 40) |
| N13 | `can_see_opportunity_row`: owner for any role | **not caught**: 13_sales 59 of 59 ok (D5) |
| N14 | `drop trigger guard_service_reach` | 02_policy_shape (14); 12_catalogue (38, 39) |
| N15 | `can_edit_deliverable` does not check the brand | 12_catalogue (51) |

**Baseline and restore.**
- The baseline (all 8 RLS files) passed before and after the mutations: 2, 30, 16, 86, 31, 53, 59 and 15 ok, 0 not
  ok.
- I took the same fingerprint before the cases and after the mutations: md5 of every function in public and private,
  md5 of `pg_policies` (93 policies), the guard triggers, and the migration versions. The two were identical:
  `functions_md5 05e1f46d59207e4f8abb550df622d93c`, `policies ba163b90f909095129382dbb9628e1c1|93`, `STATE identical
  before and after`.
- After the N13 probe, `functions_md5` was again `05e1f46d...`.

## Real command output

**`supabase db reset`.** Phase 1 ran at 16:23:44Z; phase 2 reset again at 16:42:57Z. Both runs applied the same 10
migrations, both seeds and exited 0:
```
Applying migration 20261222143627_02_rls_helpers.sql...
...
Applying migration 20261222143641_04_views.sql...
Seeding data from supabase/seed/reference.sql...
Seeding data from supabase/seed.sql...
Finished supabase db reset on branch p1-t03.
reset exit 0
```

**`supabase test db`** (16:24:21Z):
```
.../rls/01_grants.test.sql ............. ok
.../rls/02_policy_shape.test.sql ....... ok
.../rls/10_org.test.sql ................ ok
.../rls/11_clients.test.sql ............ ok
.../rls/12_catalogue.test.sql .......... ok
.../rls/13_sales.test.sql .............. ok
.../rls/14_billing.test.sql ............ ok
.../triggers/qa_p1t05_probes.test.sql .. ok
All tests successful.
Files=16, Tests=3053, 10 wallclock secs
Result: PASS
test db exit 0
```

**Types:**
```
gen exit 0
gen identical to committed database.ts        (cmp against git show 2ac2f58:web/src/types/database.ts)
```

**Matrix and probe2.**
- The full output is in `r2/matrix.out` and `r2/probe2.out`.
- `probe2` gave 8 MATCH and 0 DIFF; its last lines were `BH brands insert returning id -> QA001: no error` and
  `BH opportunities insert returning id -> QA001: no error`.
- Matrix output:
```
SEED access_grants=2 brand_contacts=0 brand_members=13 brands=6 ... opportunities=8 people=14 ...
R25 [r2 want: coordinator decision] proposals_public value shown
    want: 4 4 0 0 4 0 0 2 1 0 0 0 4 0
    got:  4 4 0 0 4 0 0 2 1 0 0 0 4 0    MATCH
R31 [r2 want: coordinator decision] invoices rows
    want: 3 3 0 0 3 0 0 1 0 0 0 0 3 0
    got:  3 3 0 0 3 0 0 1 0 0 0 0 3 0    MATCH
W12 [r2 want: coordinator decision] invoices: AM moves I1 to placeholder-fitness
    want: 0 0 0 0 0 0 0 42501 0 0 0 0 42501 0
    got:  0 0 0 0 0 0 0 42501 0 0 0 0 42501 0    MATCH
W30 [r2 want: coordinator decision] delegations insert from the Head of Sales to the TL
    want: 1 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501
    got:  1 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501    MATCH
R20 monthly_deliverables rows (docs/04 §3 SOW: Sales Ops none)
    got:  2 2 2 2 2 0 0 2 2 2 0 0 2 0    MATCH
W19 ... got:  0 0 0 0 0 0 0 42501 0 0 0 0 0 0    MATCH
W34 ... got:  42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501    MATCH
H35 ... got:  42501 1 42501 42501 1 1 1 42501 42501 42501 42501 42501 42501 42501    MATCH
TOTAL 114 match of 114 cases
ESC1 Portal Admin: brands, make self head of Studio, brands, contract lines: 0 42501 0 0
ESC2 HR: brands, make self lead of Social media, brands, contacts rows: 0 42501 0 0
ESC3 Portal Admin: brands, make self lead of Social media, brands: 0 42501 0
ESC5 Sales exec: own OPP-0003 set account_manager_id to the DMH (column write, P1-T04b): 1
EXIT after founder:  0 of 38 relations non-empty: -
EXIT after fin:      0 of 38 relations non-empty: -
EXIT after emp:      0 of 38 relations non-empty: -
```
- ESC5 still writes 1. Who may set that column belongs to P1-T04b, and under the round-2 rules (H02) setting it gives
  the executive no values.

**Grants and shape** (`grants.sql` re-run). Compared with round 1, the only differences are:
- the 5 new helpers;
- the 2 guard functions;
- the changed `can_edit_sow_for` signature;
- the helper-call count, now 158.

```
G1a/G1b anon or PUBLIC privileges: (0 rows)   G1c: 0 relations, 0 sequences   G1d anon functions: (0 rows)
G2 authenticated TRUNCATE/REFERENCES/TRIGGER/DELETE/MAINTAIN: (0 rows); public_tables_checked 113
G7 deviation rows: (0 rows); INSERT 31 / SELECT 31 / UPDATE 31; DELETE or ALL: (0 rows); other policies 0
G8 unwrapped helper calls: (0 rows); policy_expressions 124, helper_calls_total 158
G9 private.guard_people()            | f | v | search_path=public, pg_temp | f | f | {postgres=X/postgres}
   private.guard_top_only_columns()  | f | v | search_path=public, pg_temp | f | f | {postgres=X/postgres}
   public.can_edit_deliverable / can_edit_invoice_for / can_see_brand_row / can_see_opportunity_row /
   can_see_sow_row                   | t | s | search_path=public, pg_temp | f | t
```

**Spec check** (in a scratch copy of `2ac2f58`, to leave the worktree untouched):
```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
spec exit 0
$ diff -rq specgate.orig specgate
no differences (no changed or new files)
```

**Web gates** (scratch copy only: `git archive 2ac2f58 web spec/schema.json | tar -x`):
```
pnpm install --offline --frozen-lockfile   Packages: +601 (100% reused)   install exit 0
pnpm typecheck   next typegen && tsc --noEmit   ✓ Types generated successfully   typecheck exit 0
pnpm test        Test Files  17 passed (17)   Tests  336 passed (336)   test exit 0
```

## Forwarded findings (not counted in the verdict)

1. **M-R2-1 is reproduced independently (C15): HR plus one colleague can hand a Team Lead's reach to HR.**
   - Three steps:
     1. HR sets the TL's `manager_id` to talent, HR's own report. This is allowed, because `guard_people` blocks only
        naming yourself.
     2. Talent, now above the TL in `in_line_of`, writes a delegation from the TL to HR covering approvals.
     3. HR's brands go from 0 to 2.
   - Output: `1 1 2`.
   - This is the security reviewer's M-R2-1 (Medium, open for round 3).
   - I do not count it as a QA defect, for three reasons:
     - It needs two insiders.
     - Its first step is a `manager_id` write, a column limit that decision (4)+(5) gives to P1-T04b.
     - The delegations policy does implement the spec's "the delegating person or someone above them in the line".
   - If it is fixed in P1-T03, my C15 should then give `1 42501 0`.
2. **HR can change any non-top person's `work_email` (F01, here the Head of Sales).**
   - No guard covers this column.
   - If P1-T06 links a person who has no auth user yet by `work_email`, HR could aim that row at an address it
     controls.
   - This is for P1-T04b (column limits) and P1-T06 (linking).
3. **Delegated reach checks the delegator with `employment_status <> 'exited'` only.**
   - This branch does not yet have P1-T06 round 2's `exit_on` predicate.
   - When it merges, `private.department_ids` and `unit_ids` should use the same predicate for the delegator.
   - Low, for integration.
4. **The Founder may not update services.** `guard_service_reach` would let the Founder through, but
   `services_update` admits only the Business Head and the Portal Admin. This matches the spec's fillers (admin, bh).
   Information only.
5. **Security L-R2-1.** B40 shows that HR can demote a TL and then move it. Promoting it back is refused, so HR gains
   no reach.

## Method and lock timeline

All database commands ran through `dblock.sh run <token>`, holding "qa-tester P1-T03 r2". Each phase began with
`supabase db reset` from this worktree. The stack was never stopped or started. Every probe ran in a transaction that
was rolled back. No setval, no commit, and no key was printed.

| Phase | Lock | What ran |
|---|---|---|
| 1 | 16:23:40Z to 16:24:59Z | reset, suite, types, `grants.sql`, `matrix_r2.sql`, `probe2.sql` |
| 2 | acquired 16:42:49Z after 21 tries (held by the P1-T06 r2 security reviewer from 16:32:31Z); released 16:46:37Z | reset, `cases.sql`, mutations, state check, the D45b follow-up, the N13 check |

Scripts and outputs are in `scratchpad/qa-p1t03/r2/`:
- runners: `run1.sh`, `run2.sh`;
- case generators: `matrix_r2.sql`, `gen_cases.py` (generates `cases.sql`), `make_mut2.py`;
- probes: `followup.sql`, `n13_check.sql`;
- outputs: `*.out`, `*.log`, `cases_compact.txt`.

The web gates and the spec check ran in `qa-p1t03/webgate2` and `qa-p1t03/specgate`.

PASS

# Round 3

Focused QA re-check of P1-T03 round 3 at commit `8a9cdc3`, branch `p1-t03`. The round 3 diff is
`git diff 630b25a 8a9cdc3`; `630b25a` merges `p1-foundation`, which brings P1-T06. The builder's "Round 3" section
starts at line 1214 of `P1-T03-build.md`. HEAD stayed at `8a9cdc3` with a clean worktree for the whole database run
(`== HEAD 8a9cdc3 status: 0 changed`).

**Verdict: PASS.**
- D5 is fixed. Mutation N13 is now caught by 13_sales test 45, and the unmutated 13_sales passes 60 of 60.
- C15 gives `1 42501 0`, on both my round 2 file and my round 3 file.
- My round 2 cases, unchanged, give exactly the builder's numbers: 135 of 141 matrix rows and 21 of 25 sequences. All
  10 differences follow from the round 3 rules (table below). No other row moved.
- After those expectations were updated, and with 43 new round 3 cases added (32 matrix rows, 11 sequences), my round 3 cases give 173 of 173 matrix
  rows and 36 of 36 sequences. The RETURNING property holds on 30 of 30 insert pairs.
- My round 1 matrix gives 114 of 114 and `probe2` gives 8 of 8. Both outputs are byte-identical to round 2.
- On a clean reset the full suite passes: 17 files, 3239 tests. The spec check leaves no difference. Typecheck, lint
  and the web unit tests pass (20 files, 411 tests). The generated types are identical to `database.ts`.
- One new defect, Low (D6), a test gap: no test pins the new exit_on access check for a unit head delegator. Mutation
  R7 survives the suite, and my case X04 catches it.

## Differences on my unchanged round 2 cases, checked against the round 3 rules

The round 3 rules, as the coordinator decided them:
- delegations are written only by the delegator or `is_top()`;
- HR changes a role only when both the old and the new role are employee, sales_exec or talent;
- HR changes `work_email` only on an unlinked person in one of those roles.

The code that implements them:
- `delegations_insert` WITH CHECK is `is_top() or (my_role() not in ('hr','portal_admin') and from_person_id =
  current_person_id() and to_person_id <> current_person_id())`.
- `delegations_update` USING is the same without the `to_person_id` part; its WITH CHECK is the same as insert.
- `guard_people` adds an old-role check and a `work_email` check.

| Case | Round 2 want | Got on `8a9cdc3` | Why it follows from round 3 |
|---|---|---|---|
| A18 (with and without RETURNING), DMH inserts TL to talent | dmh 1 | dmh 42501 | `from_person_id` is the TL, not the DMH, and the `in_line_of` path is gone. Founder, BH and TL still get 1. |
| C14 step 3, DMH writes TL to talent | 1 | 42501 | Same as A18. The other four steps were already 42501. |
| C21, re-point D1 to me | dmh 42501 | dmh 0 | The DMH now fails the update USING clause (D1 is from the TL), so the row is filtered out: 0 rows, the same as for every other non-writer. TL 42501 is unchanged: it passes USING but fails `to_person_id <> me`. |
| C22, re-point D1 to come from the DMH | dmh 1 | dmh 0 | The DMH fails USING. The TL passes USING, but the new `from_person_id` is not the TL, so WITH CHECK gives 42501 (unchanged). |
| C23, extend D1 by a day | dmh 1 | dmh 0 | The DMH fails USING. Founder, BH and TL still get 1. |
| C15 | `1 1 2` | `1 42501 0` | Step 1: HR may still write `manager_id`. Step 2: talent is not the delegator, so 42501. Step 3: HR reads no brands. |
| B40 | `1 1 G42501` | `G42501 G42501 1` | Step 1: the old role `team_lead` is not one of HR's three roles, so the guard refuses. Step 2: the TL is still a TL, and the move rule refuses. Step 3: the role does not change (team_lead to team_lead), so the update changes nothing and returns 1 row. |
| F01, HR changes the HoS work_email | 1 | 42501 | The HoS is linked (the harness links all 14) and `sales_head` is not one of the three roles, so the `work_email` guard refuses. My round 3 harness prints this guard's refusals as W42501 (see note 1). |
| D45 | fin 1 | fin 23505 | My own fixture error from round 2: the unique index `invoices_brand_id_contract_id_period_month_idx`. In round 3 the row also sets `period_month = null` (as D45b did in round 2) and matches. |

## Expectations I changed for round 3

These are in `qa-p1t03/r3/gen_cases3.py`, each labelled `[r3 ...]`:
- A18: `vec(E, founder=1, bh=1, tl=1)`;
- C14: `42501` five times;
- C15: `1 42501 0`;
- C21 and C22: `vec(0, founder=1, bh=1, tl=E)`;
- C23: `vec(0, founder=1, bh=1, tl=1)`;
- B40: `G42501 G42501 1`;
- F01: `W42501`;
- D45: fixture fixed (`period_month = null`).

No other expectation changed. The harness change: a 42501 whose message starts `people.work_email:` prints as W42501,
so the `work_email` guard can be told apart from RLS and from the other guards (G42501).

## New round 3 cases (43: 32 matrix rows, 11 sequences)

**Fixtures.** Postgres inserts four unlinked joiners (`auth_user_id` null): U1 employee, U2 finance, U3 team_lead
(no post) and U4 sales_exec. The output line `R3 FIXTURES unlinked=4 of 4` confirms them. The 14 seeded people are
linked by the harness.

**The `work_email` guard (13 matrix rows, 3 sequences).** Only HR can write people, so every other user's value is 0
(or 42501 for the upsert and the unlink). Only HR's result is shown.

| Case | HR | Result |
|---|---|---|
| E01 to E04: linked Employee, TL, Talent, Sales executive | W42501 | MATCH |
| E05, E06: unlinked Employee U1, unlinked Sales executive U4 | 1 | MATCH |
| E07: unlinked Finance U2 | W42501 | MATCH |
| E08: unlinked TL U3 | W42501 | MATCH |
| E09: `work_email = work_email` on the linked Employee (no change) | 1 | MATCH |
| E10: role and `work_email` in one statement on U1 (employee to talent) | 1 | MATCH |
| E11: upsert onto the linked Employee, `do update set work_email` | W42501 (everyone else 42501) | MATCH |
| E12: `auth_user_id = null` on the linked Employee (unlink, then rewrite) | 42501 for everyone: the column has no UPDATE grant | MATCH |
| E13: `work_email` on every row in one statement | W42501 | MATCH |
| E20: postgres links U1, then HR changes its `work_email` | `1 W42501` | MATCH |
| E21: HR moves U2 (finance) to employee, then changes its `work_email` | `G42501 W42501` | MATCH |
| E22: HR changes U1's `work_email` twice | `1 1` | MATCH |

**Role changes (19 matrix rows).**
- B31 has HR set every seeded person's role to `employee`:
  - from employee, sales_exec or talent: 1;
  - from dmh, oh, hos, ops, am, tl, fin or admin: G42501;
  - the Founder, the BH and HR's own row: 0, because the people policy does not reach them.
- B32 (talent to sales_exec): 1. B33 (sales_exec to talent): 1.
- B34 (AM to sales_exec), B35 (unlinked TL U3 to employee) and B36 (unlinked finance U2 to talent): G42501.
- All match.

**Delegator whose `exit_on` has passed (8 sequences).** Talent's reads are brands and contract lines; base reach is
`1 1` and TL or Agency reach is `3 5`.

| Case | Steps | Want = got |
|---|---|---|
| X01 | TL delegates approvals; TL `exit_on` yesterday; talent reads | `1 1 1 1` |
| X02 | the same with `exit_on` today (not passed in IST) | `1 1 3 5` |
| X03 | the same with `exit_on` tomorrow | `1 1 3 5` |
| X04 | DMH delegates approvals; DMH `exit_on` yesterday | `1 1 1 1` |
| X05 | the same with `exit_on` today | `1 1 3 5` |
| X06 | TL `exit_on` yesterday, then the TL tries to delegate | `1 42501` (`current_person_id()` is null) |
| X07 | TL `exit_on` yesterday; the Founder writes the TL's delegation | `1 1 1 1` |
| X08 | control: TL delegates; `exit_on` set to yesterday, then cleared | `1 1 1 3 5` |

## Defects

| # | Severity | Kind | Summary |
|---|---|---|---|
| D6 | Low | test gap | No test pins `auth_hooks.person_has_access(head.id)` in `private.unit_ids`, the access check for a delegating unit head. Mutation R7 puts back `head.employment_status <> 'exited'`, and 10_org (98 of 98) and 12_catalogue (54 of 54) still pass. |

### D6 (Low): the unit head's `exit_on` check is not pinned

**Steps.**
1. Take `supabase/tests/rls/10_org.test.sql` and insert, right after its `begin;`,
   `private.unit_ids` with `and auth_hooks.person_has_access(head.id)` replaced by
   `and head.employment_status <> 'exited'`. The file is
   `qa-p1t03/r3/mut/R7_head_access_by_status_only__10_org.test.sql`.
2. Run it through psql. Do the same for 12_catalogue.

**Expected:** at least one test fails, because a DMH or OH whose `exit_on` has passed must pass on no unit reach.

**Actual:**
```
R7_head_access_by_status_only__10_org: plan 1..98 | ok 98 | not ok 0 | errors 0
R7_head_access_by_status_only__12_catalogue: plan 1..54 | ok 54 | not ok 0 | errors 0
```

**The code is right.** X04 gives `1 1 1 1` on `8a9cdc3`. Under the same mutation, applied inside my cases file, X04
gives `1 1 3 5` (DIFF) and nothing else moves:
```
== R7: TOTAL matrix 173 match of 173 TOTAL sequences 35 match of 36
X04 DMH delegates approvals; DMH exit_on yesterday
 want: 1 1 1 1
 got:  1 1 3 5    DIFF
```

**Fix:** add a 10_org test beside test 67, the TL `exit_on` case, for the DMH: the DMH delegates approvals, its
`exit_on` is set to yesterday, and the delegate reaches no Agency unit.

## D5 and the mutation round

I regenerated the mutations from the round 3 migrations and tests (`make_mut3.py`). All 15 round 2 mutations still
apply, and I added R1 to R8, each undoing one round 3 rule. Every baseline passes:
`10_org 98/98, 11_clients 31/31, 12_catalogue 54/54, 13_sales 60/60, 14_billing 15/15, 00 2/2, 01 30/30, 02 16/16`.

| Mutation | Rule loosened | Caught by (failing tests) |
|---|---|---|
| N13 (D5) | `can_see_opportunity_row`: owner for any role | **13_sales 45** ("H1 (round 3, QA D5): ... and not the opportunity row itself"); 59 of 60 ok. Round 2: 59 of 59 ok |
| N1 to N12, N14, N15 | the round 2 rules | all caught; failing test numbers in `r3/mutations.out` (for example N10: 10_org 46, 70 to 72, 86, 87) |
| R1 | delegation writes by the line again (`in_line_of`), insert and update | 10_org 46, 47, 71, 73, 86, 87; 12_catalogue 44 |
| R2 | `guard_people` without the old-role check | 10_org 85, 89, 91 |
| R3 | `guard_people` without the `work_email` check | 10_org 94, 95, 96 |
| R4 | `work_email` check without the linked test | 10_org 94 |
| R5 | `work_email` check without the role test | 10_org 95 |
| R6 | `department_ids`: TL delegator by `employment_status` only | 10_org 67 (12_catalogue 54 of 54 ok). My X01 and X07 also catch it |
| R7 | `unit_ids`: unit head delegator by `employment_status` only | **not caught** (D6). My X04 catches it |
| R8 | `delegations_update` USING by the line again (WITH CHECK kept) | 10_org 47, 73 |

I did not run one mutation, removing the old-role half of the move rule (`'team_lead' in (new.role, old.role)`),
because it is equivalent. A non-top caller can never reach that half: any role change away from team_lead, DMH or OH
is refused by the old-role check first, and a change to those roles by the new-role check. It is defence in depth,
and no test can observe it.

**State.** I took a fingerprint before the cases and after the mutations. It covers the functions in public, private
and auth_hooks, `pg_policies`, the guard triggers, the migrations, and the people, linked, delegations and invoices
counts. Both were identical:
```
f92119b3a9c97929a066b960f9988550|60
2875f0d6d98599909b572e01c296ec47|93
guard_head_person_id,guard_lead_person_id,guard_people,guard_service_reach
20261222125112,...,20261222143641,20261222150000
people=14 linked=0 delegations=0 invoices=0
STATE identical before and after
```
After the R6 and R7 runs of my cases file, `functions_md5` was again `f92119b3...`.

## Acceptance checks (round 3)

| Check | Result |
|---|---|
| `supabase db reset` from this worktree | exit 0; 11 migrations (the 10 of round 2 plus `20261222150000_13_auth_hook`), both seeds |
| `supabase test db` | `Files=17, Tests=3239 ... Result: PASS` |
| `supabase gen types typescript --local` | `gen identical to database.ts at 8a9cdc3` |
| `grants.sql` (G0 to G11) | Same as round 2, except G8: the list of distinct helper names grows from 46 to 47, because P1-T06 adds `public.revoke_exited_sessions`, and `public.me` shares its name with `private.me`. G8 still has 0 unwrapped calls (124 expressions, 158 calls). G1, G2 and the DELETE/ALL check: 0 rows. 31/31/31 policies. |
| Round 1 matrix (`r2/matrix_r2.sql`) | `TOTAL 114 match of 114 cases`; output byte-identical to round 2 (`diff` exit 0), ESC and EXIT included |
| `probe2.sql` | 8 of 8; byte-identical to round 2 |
| Round 2 cases, unchanged | `TOTAL matrix 135 match of 141`, `TOTAL sequences 21 match of 25`; the 10 differences are those in the table above |
| Round 3 cases | `TOTAL matrix 173 match of 173`, `TOTAL sequences 36 match of 36`, `RETURNING property: 30 insert pairs, 30 identical` |
| Spec check (`git archive 8a9cdc3` into `qa-p1t03/r3/specgate`, then `python spec/spec.py`) | `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests`; `diff -r` against an untouched copy: exit 0, no lines |
| Web, scratch copy `qa-p1t03/r3/webgate` | `pnpm install --offline --frozen-lockfile` exit 0; `typecheck exit 0`; `lint exit 0`; `Test Files 20 passed (20)`, `Tests 411 passed (411)`, `test exit 0` |

The first web test run in my scratch copy failed one test:
`callback.test.ts > matches the refusal text in the auth hook migration: ENOENT ... webgate\supabase\migrations`.
That P1-T06 test reads `supabase/migrations`, which I had not copied. With the migrations from `8a9cdc3` added, all
411 tests passed. This was my setup, not a defect.

## Notes (not counted in the verdict)

1. **The `work_email` guard's message does not cite docs/04 §7.** Every other guard message ends
   "(docs/04 §7)". This one reads "people.work_email: only on a person not yet linked, with role employee,
   sales_exec or talent (sign-in links by work_email)". The behaviour is right; only the wording differs. My round 2
   harness therefore printed F01 as a plain 42501.
2. **Migration order.** `02_rls_helpers` now calls `auth_hooks.person_has_access`, which `13_auth_hook` creates later.
   It is built with `check_function_bodies = off`. A full reset and every helper call work. The dependency means
   `13_auth_hook` must stay in the chain, and the function must keep its name and signature.
3. **`in_line_of` still governs reading delegations.** HR's `manager_id` writes can still let a colleague read a Team
   Lead's delegation rows: who, to whom, dates and covers, but no reach. This is outside the M-R2-1 fix, and the
   `manager_id` column limit belongs to P1-T04b.

## Method and lock timeline

All database commands ran through `dblock.sh run <token>`, holding "qa-tester P1-T03 r3":
- taken at 17:18:32Z on the first try;
- `supabase db reset` from this worktree at 17:18:35Z, before anything else;
- the R6 and R7 runs of my cases file ended at 17:23:31Z;
- released at 17:23:36Z.

The stack was never stopped or started. Every probe ran in a transaction that was rolled back. No setval and no
commit, and no key or token was printed.

Scripts and outputs are in `scratchpad/qa-p1t03/r3/`:
- runner: `run_r3.sh`;
- generators: `gen_cases3.py` (generates `cases.sql`; its additions are in `new_cases.txt`, applied by
  `patch_r3.py`) and `make_mut3.py` (generates `mut/`);
- mutation runs of my cases: `cases_R6.sql`, `cases_R7.sql`;
- outputs: `*.out`, `*.log`, `spec_diff.txt`, `web_*.log`.

PASS

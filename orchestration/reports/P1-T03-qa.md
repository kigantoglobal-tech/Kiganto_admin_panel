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

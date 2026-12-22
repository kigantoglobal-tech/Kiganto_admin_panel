# P1-T03 security review

Reviewer: security-reviewer (read-only). Change reviewed: `git diff 8a24b35 be0205a` on branch `p1-t03` (worktree
`admin_panel-p1-t03`). The worktree head during the probes was `6784635`, which differs from `be0205a` only in
`orchestration/reports/P1-T03-build.md`: same migrations.

Method:
1. Static review of the 7 migrations, the tests in `supabase/tests/rls/` and the types diff, against docs/04 §1, §3 to §7,
   the P1-T03 DECISION lines in LOG.md and the build report.
2. Live probes under the shared lock (taken 15:22:53Z, released about 15:28Z), after `supabase db reset` from this
   worktree (15:23:11Z, exit 0).
   - psql as postgres, one transaction that is rolled back. Inside it, the 14 seeded people are linked
     (`auth_user_id = id`) and each probe runs as `set local role authenticated` with `request.jwt.claims` for that
     person. Fictional fixtures are added for the tables the seed lacks: 3 contracts with lines, 3 brand contacts,
     8 proposals, 1 SOW with a line and a deliverable, 2 invoices, 1 people_private row and 1 people_costs row.
     After each run: `linked_people_after_rollback 0`, `fixture_contracts_after_rollback 0`.
   - PostgREST on 127.0.0.1:54321 with locally minted HS256 tokens (secret and anon key held only in shell variables,
     never printed).
3. Probe scripts, for re-running (all in
   `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\sec-p1t03\`): `grants.sql`, `roles.sql`,
   `roles2.sql`, `rest.sh`, `rest2.sh`, `mint.cjs`. Their outputs are next to them: `grants.out`, `roles.out`,
   `roles2.out`, `rest.out`.

Users in the outputs: founder, bh (Business Head), dmh (Digital Marketing Head), oh (Operations Head), hos (Head of
Sales), exec (Sales executive), ops (Sales Ops), am (Account Manager), tl (Team Lead, social media), emp (Employee),
hr, talent, fin (Finance), admin (Portal Admin).

Baseline with the fixtures (real output, `roles.out`); the findings below are measured against it:

```
brands visible             founder: 6 | bh: 6 | dmh: 3 | oh: 1 | hos: 6 | exec: 0 | ops: 6 | am: 4 | tl: 4 | emp: 3 | hr: 0 | talent: 0 | fin: 6 | admin: 0
proposal value / rows      founder: 8/8 | bh: 8/8 | dmh: 0/0 | oh: 0/0 | hos: 8/8 | exec: 0/6 | ops: 0/8 | am: 5/5 | tl: 0/0 | emp: 0/0 | hr: 0/0 | talent: 0/0 | fin: 8/8 | admin: 0/0
contract fee / rows        founder: 3/3 | bh: 3/3 | dmh: 0/0 | oh: 0/0 | hos: 3/3 | exec: 0/0 | ops: 0/0 | am: 2/2 | tl: 0/0 | emp: 0/0 | hr: 0/0 | talent: 0/0 | fin: 3/3 | admin: 0/0
contract line fee / rows   founder: 3/3 | bh: 3/3 | dmh: 0/2 | oh: 0/1 | hos: 3/3 | exec: 0/0 | ops: 0/0 | am: 2/2 | tl: 0/1 | emp: 0/1 | hr: 0/0 | talent: 0/0 | fin: 3/3 | admin: 0/0
contact email / rows       founder: 3/3 | bh: 3/3 | dmh: 0/3 | oh: 0/0 | hos: 3/3 | exec: 0/0 | ops: 0/3 | am: 2/2 | tl: 2/2 | emp: 2/2 | hr: 0/0 | talent: 0/0 | fin: 1/3 | admin: 0/0
lead contact email / rows  founder: 8/8 | bh: 8/8 | dmh: 0/0 | oh: 0/0 | hos: 8/8 | exec: 6/6 | ops: 8/8 | am: 5/5 | tl: 0/0 | emp: 0/0 | hr: 0/0 | talent: 0/0 | fin: 0/8 | admin: 0/0
```

## Findings

### H1 (High): Sales Ops and the Sales executive can reveal proposal values by rewriting the person columns that the fee helpers trust

docs/04 §6 limits contract and proposal fees (`value`, `monthly_value`) to the Founder, Business Head, Head of Sales,
Finance and the brand's AM. docs/04 §1 says Sales Ops sees "all opportunities (no contract fees)". Two columns that
these roles can write decide who sees the values:

- **`opportunities.account_manager_id`.** `can_see_opportunity_fees` (and `can_see_opportunity_contacts`,
  `can_see_opportunity`, `can_edit_opportunity`) grant access on `o.account_manager_id = me.id` without checking that
  the person is an Account Manager. `opportunities_update` lets Sales Ops set any value. Its WITH CHECK
  (`owner_id = me or account_manager_id = me`) also lets the owner set any value, including themselves.
- **`proposals.prepared_by`.** `private.proposals_hidden` shows the values to `prepared_by`. `proposals_update` lets
  every editor of the opportunity change that column (Business Head, Head of Sales, Sales Ops, owner, assigned AM).

Evidence (`roles.out` H1a to H1d, `roles2.out` B7):

```
ops: 0/8                                    -- before
ops: kept 1                                 -- update opportunities set account_manager_id = current_person_id() where code = 'OPP-0006'
ops: OPP-0006=1234500                       -- proposals_public.value now visible
ops: OPP-0006=234500                        -- monthly_value through private.proposals_hidden
exec: 0/6 -> exec: kept 6 -> exec: 6/6      -- owner sets account_manager_id = self on all own leads
ops: kept 1 -> ops: 1/8                     -- update proposals set prepared_by = current_person_id()
exec: kept 6 -> exec: 6/6                   -- same through prepared_by
ops: kept 1 -> admin: 1/1 | admin: 1/1      -- Sales Ops names the Portal Admin as AM: the Portal Admin reads the values and the lead's contact email
```

The same pattern exists for brands. `manages_brand` has no role check, so whoever the Head of Sales names as a
brand's AM gets the fees. `roles.out` H5h: the Head of Sales sets `brands.account_manager_id` to the Sales executive,
who then reads `contracts_public` with fees at 1/1. This is lower risk: the Head of Sales is in the fee audience and
the spec gives them that column.

Steps to reproduce:
1. Use the harness in `roles.sql` (link the people, `set local role authenticated`, claims `{"sub": "<ops id>"}`).
2. Run `update public.opportunities set account_manager_id = public.current_person_id() where code = 'OPP-0006'`.
3. Run `select value, monthly_value from public.proposals_public`.

Through the API, the same steps are `PATCH /rest/v1/opportunities?code=eq.OPP-0006` with
`{"account_manager_id": "<own person id>"}` and `Prefer: return=minimal`, then `GET /rest/v1/proposals_public`.

Fix (in P1-T03; this is helper design, not only a P1-T04b column limit):
1. Fee and contact helpers: bind the AM clauses to the role.
   - In `can_see_opportunity_fees`, use
     `me.role = 'account_manager' and (o.account_manager_id = me.id or public.manages_brand(o.brand_id))`.
   - Do the same in `can_see_opportunity_contacts`, and either in `manages_brand` itself or in a role-checked
     variant used by `can_see_brand_fees` and `can_see_brand_contacts`.
2. `opportunities` WITH CHECK: `account_manager_id` must be null or a person whose `people.role = 'account_manager'`
   (a definer helper `has_role(person_id, role)`). The owner (`owner_id`) must be null or a `sales_exec`, Sales Ops or
   Head of Sales person. The spec fills `account_manager_id` by the Head of Sales only.
3. `proposals.prepared_by`:
   - Narrow the preparer clause in `private.proposals_hidden` to the Team Lead case it was decided for: `prepared_by
     = me and me.role = 'team_lead'`.
   - Make `prepared_by` unchangeable after insert except by the fee audience (a BEFORE UPDATE trigger now, or a named
     P1-T04b guard).
   - With the clause narrowed, a Sales executive's own proposals stop showing values. Decide that explicitly: the
     spec fills `value` by am/sales, while §6 excludes the Sales executive.
4. Pin each of these in pgTAP. After each steering attempt, the value count for ops, exec and admin must stay at
   `0/n`.

### H2 (High): Writes to the org structure carry brand reach, so the Portal Admin and HR can give themselves client data

`private.department_ids` and `private.unit_ids` count led departments (`departments.lead_person_id`), headed units
(`business_units.head_person_id`) and delegated ones for every role. `can_see_brand` uses them through the services of
live contract lines. The policies let roles with no brand reach write exactly those columns:

| Path | Who can do it (policy) | Result (`roles.out`) |
|---|---|---|
| `update departments set lead_person_id = me where code = 'social_media'` | Portal Admin, HR (`departments_update`) | admin 0 → `1 brands; 1 lines; 1 sows; 3 members; names=Demo Foods`; hr 0 → `1 brands: Demo Foods` |
| `update business_units set head_person_id = me where code = 'agency'` | Portal Admin (`business_units_update`) | admin → `2 brands: Demo Foods,Placeholder Fitness` |
| insert a department led by me, then `update services set department_id = <it>` | Portal Admin (`departments_insert`, `services_update`) | admin → `1 brands: Sample Skincare` |
| `insert into delegations (from DMH, to me, covers '{remarks}')` | HR (`delegations_insert` role clause) | hr → `2 brands: Demo Foods,Placeholder Fitness` |

This contradicts:
- docs/04 §1: the Portal Admin sees "no business records beyond names", and HR has no Brands access (§3: —);
- docs/04 §7: "HR ... cannot by itself grant reach that belongs to others". A department lead is approved by the
  Business Head and a unit head by the Founder;
- the spec: `head_person_id` is filled by founder/bh, `lead_person_id` by founder/bh/hr, and services by admin/bh.

What leaks today: brands, brand_members, brand_links, client_issues, onboarding_items, sows, sow_items,
monthly_deliverables, the contract lines in `contract_services_public` (service names) and calls on those brands.
From P1-T04 on, every `can_see_project` or `can_see_task` built on `my_department_ids` and `my_unit_ids` widens the
same way.

The P1-T04b row does not name these columns, and the delegation path is a row rule rather than a column limit. So it
is not covered by the P1-T04b deferral as written.

Steps to reproduce:
1. Use the `roles.sql` harness as admin (or hr).
2. Run `update public.departments set lead_person_id = public.current_person_id() where code = 'social_media'`.
3. Run `select name from public.brands`. The fixture includes an active social media contract line for Demo Foods.

Fix (any one closes it today; the first is the most robust):
1. In the helpers, count reach only for the roles that hold it:
   - led departments only when `me.role = 'team_lead'`;
   - headed units only when `me.role in ('digital_marketing_head', 'operations_head')`;
   - delegated departments and units only when the delegate was named by the delegator or someone above them, and
     `covers` includes a reach item (see L2).
2. Remove `portal_admin` and `hr` from writing `departments.lead_person_id`, `business_units.head_person_id`,
   `services.unit_id` and `services.department_id`. Founder and Business Head only, per spec and §7; HR's spec
   right on `lead_person_id` goes through an approved setup request.
3. `delegations` WITH CHECK: `in_line_of(from_person_id) or my_role() in ('founder', 'business_head')`. If HR keeps
   writing delegations, add `and to_person_id <> current_person_id()` for HR, and require the delegate to be in the
   delegator's line or department.

Pin the probe in pgTAP: admin and hr brand counts stay 0 after each attempt.

### M1 (Medium): WITH CHECK lets writers attach rows to a parent outside their scope

- **`sows`.** `can_edit_sow_for(brand_id, opportunity_id)` is an OR, so the AM of any opportunity can write a SOW on
  any brand:
  - H5a: `am: false` for `can_see_brand(brand 5)`, then `am: kept 1` inserting a SOW on brand 5 through OPP-0003,
    `am: kept 1` for its line, and `hos: 1` (brand 5's AM now sees the injected SOW);
  - H5b: the AM moved the brand-1 SOW to brand 5 (`am: kept 1`).
- **`calls`.** WITH CHECK is an OR of two parents:
  - H5d: the Sales executive logged a call on its own lead against brand 5 (`exec: kept 1`, `hos: 1`);
  - H5e: the AM attached a call to OPP-0001, which it cannot see (`am: kept 1`, `can_see_opportunity` false).
- **`monthly_deliverables`.** WITH CHECK ignores `brand_id`. `roles2.out` B1: a Team Lead UPDATE without a WHERE
  clause moved the deliverable to brand 5 (`tl: kept 1`), and it disappeared for the Team Lead (`tl: 0`).
  - With a WHERE clause, Postgres refuses (H5c, 42501), because a column referenced in WHERE makes the new row pass
    the SELECT policy.
  - Through PostgREST, an unfiltered PATCH is refused by safeupdate (`rest2.sh`: 400 `21000 UPDATE requires a WHERE
    clause`).
  - So only plain SQL reaches it today, and the policy itself does not hold the rule.
- **`invoices`.** Static: `contract_id` is not tied to `brand_id`, so an AM can point an invoice of their own brand
  at another brand's contract.

Fix:
- `sows`: when `brand_id` is set, require `manages_brand(brand_id)` and, if `opportunity_id` is also set, the
  opportunity's `brand_id` is null or equal. Use the opportunity clause only when `brand_id` is null.
- `calls`: every non-null parent must be in the writer's scope, or `brand_id` must equal the opportunity's
  `brand_id`.
- `monthly_deliverables`: `brand_id` must equal the brand of `sow_item_id`'s SOW (or be set by a trigger).
- `invoices`: `contract_id` must belong to `brand_id`.
- Pin each in pgTAP.

### M2 (Medium): HR alone can raise anyone's reach through `people` rows

`people_update` lets HR set any non-top role, plus `manager_id`, `department_id` and `unit_id`, on everyone but
themselves and the two top roles. Evidence (`roles.out` H4, H11):
- HR made the Portal Admin a `sales_head`: `admin: 0/0` → `admin: 3/3` contract fees;
- HR made Talent an `hr`: `kept 1`;
- HR set an employee's `manager_id` to itself: `1`. From P1-T04, `in_line_of` will then give HR the daily update
  content that §6 limits HR to submitted-or-missing for.

The refusals hold: Founder or Business Head roles and rows `42501/0`, own row `0`. Roles are HR's to set at joining
(spec: role @hr/admin; LOG decision 1), but docs/04 §7 keeps reach beyond the role behind approvals.

Fix: make it a named P1-T04b guard.
- Changes into the fee or reach roles (`sales_head`, `finance`, `account_manager`, `digital_marketing_head`,
  `operations_head`, `portal_admin`, `hr`) go through an approved definer RPC.
- HR cannot set `manager_id` to itself.
- Pin it.

### L1 (Low): `created_by` and `updated_by` can be forged

`grants.out` G17: authenticated may insert `created_by` on 99 of 99 tables and update it on 98. No trigger stamps
them. `roles.out` H5f: the AM wrote a client issue and a brand update with `created_by` and `updated_by` set to the
Founder (`a0000000-...0001 | a0000000-...0001`).

`audit_log` still records the real actor (P1-T05), so this is attribution only. It becomes a hole if any later
policy trusts `created_by`.

Fix: a BEFORE INSERT/UPDATE trigger that sets `created_by`, `updated_by` and `updated_at` from
`current_person_id()` for `authenticated`, or revoke column INSERT and UPDATE on them. Until then, no policy may read
`created_by`.

### L2 (Low): Delegations ignore `covers`

`roles2.out` B6: a Team Lead delegation to Talent with `covers = '{remarks}'` gave Talent `1 brands; sow lines 1`.
`private.department_ids` and `private.unit_ids` never read `covers`. Fix: honour a delegation for reach only when
`covers` includes the item that carries it. See H2 fix 1.

### L3 (Low): Sales Ops reads monthly deliverables

`roles2.out` B4: `ops: 2026-12-01 planned 12`, while `ops: 0` SOWs. The §3 SOW row gives Sales Ops nothing.
`monthly_deliverables_select` uses `can_see_brand`, which includes Sales Ops and Finance; Finance is fine (§3 SOW
R). Fix: use `can_see_sow` of the line's SOW, or exclude `sales_ops` as `can_see_sow` does.

### L4 (Low): The definer accessors do not check that the caller can see the row

`roles.out` H7: OPP-0001 is linked to brand 1 with no AM. The AM of brand 1:
- gets `can_see_opportunity` false;
- gets `private.proposals_hidden(...)` = `1234500`;
- gets `can_see_opportunity_fees` true (an existence oracle).

This matches the §6 audience ("the brand's AM"). Schema `private` is not reachable through the Data API (PGRST106
for `Accept-Profile: private`), so only plain SQL reaches it.

Fix: in each accessor, add the row's own select test, for example `and public.can_see_proposal(pr.id)` and
`and public.can_see_brand(bc.brand_id)`, so it never answers for a row the caller cannot select.

### L5 (Low): supabase_admin's default privileges in `public` still give anon everything

`grants.out` G5: `supabase_admin | public | r | {...,anon=arwdDxtm/supabase_admin,...}` (likewise for `S` and
`f`). The cutback reverses only postgres's defaults, which is correct for migrations. Anything created in `public`
by `supabase_admin` (an extension installed into `public`, a platform-side object) would be open to anon.
`postgres` cannot alter those defaults. Fix: keep the 01_grants checks in CI as the guard, and never install an
extension into `public`.

### For later tasks (no severity here)

- **P1-T06:** a past `exit_on` with status still active keeps access (H9c: `am: 4`). It is already a P1-T06
  criterion.
- **P1-T04:**
  - `candidates`, `creators`, `hr_requests`, `leave_requests` and `meeting_participants` have pii columns and still
    hold table-level SELECT for authenticated (`grants.out` G10). docs/04 §6 creator contacts and the HR fields need
    the same column grants plus view treatment as here.
  - The audit images keep `people_private.documents_due_on` (and the fees) unmasked. If P1-T04 lets the Founder read
    every audit row, the Founder reads `documents_due_on`, which this task hides from them.
- **P1-T09:** the publication has no tables yet (G14). Re-check that Realtime honours the column grants.
- **pg_graphql** is not enabled (`/graphql/v1` answers "pg_graphql extension is not enabled"). If it is enabled
  later, re-check that it does not expose the accessors in `private` (authenticated has USAGE there).

## Checked and found sound

**Grants (`grants.out`).**
- anon and PUBLIC hold no privilege on any table, view, sequence or column in public, private, work or audit, and
  cannot execute any function there (G1, G1b, G2, G2b: 0 rows).
- authenticated holds no DELETE, TRUNCATE, REFERENCES, TRIGGER or MAINTAIN, including column REFERENCES (G3: 0 rows),
  and no privilege on any relation in private, work or audit (G3b).
- anon has no USAGE on private, work or audit. Nobody but owners has CREATE on public (G4). anon, authenticated and
  authenticator belong to no other role (G6).
- Default privileges for postgres in public: no anon; authenticated `arw` on tables, `rwU` on sequences, `X` on
  functions. New functions still get PUBLIC EXECUTE from the global default; every function in this change revokes
  it, and G2b finds none.
- Every object in the four schemas is owned by postgres (G7). No table in public has RLS off or FORCE; postgres has
  BYPASSRLS, so the definer helpers do not recurse into policies (G8).
- Hidden columns readable by authenticated on the 7 tables: 0 (G11). No public function returns one of those row
  types (G12). Every definer function in the four schemas has `search_path ... pg_temp` last (G13: 0 exceptions).

**Views.** All 7 `*_public` views are `security_invoker=true`, and authenticated holds SELECT only (G9). A write to a
view fails (55000, not automatically updatable). Filtering a view on a hidden value is not an oracle: as dmh,
`email = 'one@client.test'` gives 0 and `email is null` gives 3 (B3). Observers see the contact row with the email
hidden (H8).

**Hidden columns on the base tables.** Every one of these is refused with 42501, for the Founder, the AM, Head of
Sales, Finance, Sales Ops and HR (`roles.out` H6):
- `select email`, `select *`, a whole-row reference, `to_jsonb(bc)`, `bc::text like`;
- a WHERE, ORDER BY or GROUP BY on a hidden column;
- `update ... returning *` or `returning email`, `set phone = phone || ''`, `insert ... returning *`, and
  `on conflict ... set email = excluded.email`.
Through PostgREST (`rest.out` R1, R3), these all give 403/42501:
- `select=email`, `select=*`, the default select, `order=email`, `email=eq.`, `or=(phone.like.*)`, `email::text`;
- the embeds `brand_contacts(*)` and `(email)`, and an `!inner` filter on `email`;
- `contracts`, `contract_services`, `opportunities`, `proposals`, `people_costs` and `people_private` with hidden
  columns, plus the `people_private(*)` and `proposals(*)` embeds;
- POST and PATCH with `return=representation`.
The control `brand_contacts(id,name)` gives 200.

**`people.auth_user_id`.** Unreadable through `select`, `select *`, a whole-row reference, filters, `order=` and the
`people!brands_account_manager_id_fkey(*)` embed (all 42501). Not writable: PATCH gives 42501
`GRANT UPDATE ON public.people`, and HR update or insert with `auth_user_id` gives 42501.

**Accessors called directly (`roles.out` H7).** The wrong audience gets 0 rows or null:
- talent and tl for brand contacts; ops for proposals;
- tl for contracts (contract lines give the brand id with the fee null);
- ops for contract lines; Founder and Business Head for people_private; HR for people_costs; tl for lead contacts.
Finance gets the billing contact's email only (decision 1). The private building blocks `me()`, `department_ids()`
and `today()` give 42501 to authenticated.

**Policies, 31 tables × 14 roles (H12).** Every role reads all 31 tables without error or recursion. The counts match
docs/04 §3 apart from L3, for example:
- exec: 0 brands, 6 opportunities;
- hr, talent and admin: 0 brands;
- people_private rows only for the Founder and HR; people_costs rows only for the Founder, Business Head and Finance.
No-move checks refused with 42501 (H5g):
- the AM handing its brand away, moving a contact to brand 5, or adding itself to brand 5;
- the Sales executive passing its lead on;
- the AM moving an invoice to brand 5 or writing a payment on brand 5;
- the Team Lead writing a SOW line of another department.
HR cannot touch the Founder's row, its own row, or give a top role. Talent cannot create a delegation from the DMH.
Every UPDATE policy has a WITH CHECK, and there is no DELETE privilege or policy (DELETE gives 403/42501).

**Exits and claims (H9).**
- An exited AM sees 0 brands, contracts, people and services; `can_see_brand`, `manages_brand`, `my_role` and
  `my_department_ids` return false, null and `{}`, and the AM's writes are refused.
- An exited Team Lead who still leads a department sees 0 brands; an exited HR sees 0 people_private rows.
- No `sub`, an unknown `sub`, or a `sub` equal to a person id that is linked to another auth id gives 0 rows.
  `app_metadata` and `user_metadata` claiming founder give 0 rows.
- A non-uuid or empty `sub` fails closed (22P02).
Through PostgREST (`rest.out` R5):
- anon gets 401/42501 on tables, views and RPCs; the anon key used as a bearer token gets 401;
- a wrong signing key and `alg: none` get 401 PGRST301;
- a role claim of `postgres` or `supabase_admin` gets 403 "permission denied to set role";
- a token without a role claim falls back to anon (401);
- an unknown or missing `sub` gives `[]` and `false`/`null` from the helper RPCs.
`Accept-Profile: private`, `work` and `audit` give 406 PGRST106. The plan media type is disabled (406).

**Helper RPC oracles (H10).** For ids outside reach, talent gets false from `can_see_brand`, `can_see_brand_fees`,
`can_see_brand_contacts`, `can_see_opportunity`, `can_see_sow` and `can_see_invoice`. The employee gets false for
`can_see_person` of the Founder, `in_line_of` and `delegated_to_me`.

**Keys.** No `service_role` key, JWT, `sk_live`, `AIza`, `ya29.` or private key in the diff (grep of
`git diff 8a24b35 be0205a`). The types diff adds only the 7 views and the helpers.

**State after the probes.** Each psql run ended with `rollback`: linked people 0 and fixture contracts 0 afterwards.
REST writes were all refused, and the unfiltered PATCH was refused by safeupdate. No setval, no commit.

## Verdict

Two High findings: H1 (Sales Ops and the Sales executive read proposal fees by rewriting `account_manager_id` or
`prepared_by`) and H2 (the Portal Admin and HR give themselves brand reach through department leads, unit heads,
service departments and delegations). Both are exploitable with one UPDATE or INSERT through the Data API. The
grants cutback, the column hiding, the views, `auth_user_id`, exits and token handling hold.

FAIL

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

# Round 2

## Scope and method

**Change reviewed.** `git diff 6784635 2ac2f58` on `p1-t03`. It covers the 7 P1-T03 migrations (edited in place), the
tests and `database.ts`.
- The worktree head during the probes was `2ac2f58`, and `git status --porcelain` was empty.
- I read the build report's Round 2 section and the newest P1-T03 decision lines in LOG.md. I did not use the
  builder's `exploits.sql`.

**Method.**
1. **Static review.** I read the new helpers, the guard triggers and the changed policies and accessors.
2. **One lock period**, with token `162619-…`.
   - `supabase db reset` ran from this worktree at 16:26:22Z (exit 0), then the probe runs until 16:29:26Z, then
     the lock was released.
   - Earlier, a retry loop took token `161914-…` by mistake. I released it at once, before any database command.
   - The stack was never stopped or started.
3. **Probe scripts.**
   - My round 1 scripts were re-run unchanged: `grants.sql`, `roles.sql`, `roles2.sql`, `rest.sh` and `rest2.sh`.
   - The new attacks are in `roles_r2.sql`: the round 1 preamble and fixtures, then `r2post_new.sql`.
   - Outputs are `*.r2.out`, in the same scratch folder as round 1. The round 1 outputs are kept in `r1out\`.
4. **State afterwards.**
   - Every psql run ended with `rollback`.
   - A final query gave `linked=0 contracts=0 delegations=0 depts=14 opps=8`, which are the seed values.

## Round 1 findings, re-run with my own probes

| Route | Round 1 | Round 2 | Status |
|---|---|---|---|
| H1: Sales Ops makes itself AM of OPP-0006 | `proposals_hidden` 1234500 / 234500 | null / null | Closed |
| H1: Sales executive makes itself AM of its leads | values 6/6 | 0/6 | Closed |
| H1: `prepared_by` rewrite | ops 1/8, exec 6/6 | ops 0/8, exec 0/6 | Closed |
| H1 (B7): Portal Admin named AM of OPP-0003 | values 1/1, lead contacts 1/1 | 0/0, 0/0 | Closed |
| H1 (H5h): HoS makes the executive AM of brand 1 | exec contracts 1/1 | write kept, exec 0/0 | Closed |
| H2: admin sets the social_media lead | kept, 1 brand | 42501 (trigger) | Closed |
| H2: admin sets the agency head | kept, 2 brands | 42501 | Closed |
| H2: admin new department, then `services.department_id` | kept, 1 brand | 42501 on lead, 42501 on service | Closed |
| H2: hr sets the social_media lead | 1 brand | 42501 | Closed |
| H2: hr delegation from dmh to hr | 2 brands | 42501 (RLS, delegations) | Closed |
| M1 (H5a): AM SOW on brand 5 through OPP-0003 | SOW and line kept, hos sees 1 | 42501 sows, 42501 sow_items, hos 0 | Closed |
| M1 (H5b): AM moves the brand-1 SOW to brand 5 | kept | 42501 | Closed |
| M1 (H5d): executive's call filed against brand 5 | kept, hos 1 | 42501, hos 0 | Closed |
| M1 (B1): Team Lead moves a deliverable, no WHERE | kept, row on brand 5 | 42501, row still on brand 1 | Closed |
| M1: invoice contract not tied to the brand | static | D3: 42501 for am and fin (see below) | Closed |
| M2: HR makes admin a sales_head | admin contracts 3/3 | 42501 `people.role sales_head`, admin 0/0 | Closed |
| M2: HR makes talent an hr | kept | 42501 | Closed |
| M2: HR becomes emp's manager | 1 | 42501 `people.manager_id` | Closed |
| L2 (B6, H3c): delegation with covers `{remarks}` | talent 1 brand and 1 line, admin 1 | 0 and 0, admin 0 | Closed |
| L3 (B4): Sales Ops reads deliverables | `2026-12-01 planned 12` | null (`md=0`) | Closed |
| L4 (H7): AM accessor on OPP-0001 linked to brand 1 | 1234500 | null | Closed |

**Correction to the round 1 evidence for M1 (H5e).**
- That probe looked up OPP-0001 with a subquery run as the AM. The AM cannot see OPP-0001, so the call was
  inserted with `opportunity_id` null.
- The round 1 finding still stood on the policy text then (`can_edit_opportunity OR can_edit_brand`), but this
  probe did not show it.
- In round 2, probe D2 uses the literal id and gets `am: 42501` on calls.

**No regressions.**
- **Visibility matrix** (31 tables by 14 roles): identical to round 1 except Sales Ops `md=1` → `md=0` (L3).
- **Grant catalogue** (G1 to G17): identical, except that the new `guard_people` trigger appears in G17.
  Authenticated cannot execute the guard functions (G3c is unchanged).
- **PostgREST** (`rest.sh`): identical output to round 1. An unfiltered PATCH still gives 400 21000.

## New code attacked

### Role-bound reach

- **Posts given to the wrong role (A1).** The Founder named the Portal Admin lead of social_media, and the Business
  Head named HR head of agency. Both writes were kept. admin then sees 0 brands and hr 0 brands, so a post carries
  reach only for team_lead, digital_marketing_head and operations_head.
- **Baselines under the new rules (N0).** Brands are identical to round 1. Proposal values are identical except
  tl 1/1. That comes from my fixture, which makes tl the preparer of OPP-0005, and matches the decision.
- **Exited people (G).** I exited the AM, the executive and the Team Lead. They get 0 rows everywhere,
  `can_see_brand_row(…, me)` is false and `can_see_opportunity_row` is false.
- **Helper RPCs with crafted arguments (F).**
  - talent gets false from all five new helpers.
  - The AM's `can_see_brand_row(<unknown id>, me)` is true. It only echoes its own arguments and says nothing about
    stored rows.

### Guard triggers

**`departments.lead_person_id`**

| Attempt | Result |
|---|---|
| hr inserts a department with a lead | 42501 |
| admin inserts a department with lead null | 1 (allowed) |
| hr sets the lead to null | 42501 |
| admin changes the name and the lead in one statement | 42501 |
| admin `set lead_person_id = lead_person_id` | 1 (no change) |
| admin upsert, `on conflict (code) do update set lead_person_id` (literal value and `excluded`) | 42501 |

**`business_units.head_person_id`.** admin inserting with a head gives 42501. admin setting it to null gives 42501.

**`services`**

| Attempt | Result |
|---|---|
| admin moves a service to another department | 42501 |
| admin `set unit_id = unit_id` or `set name = name` | 1 (no change) |
| admin inserts a new service | 1 (as designed: a new service has no contract line yet) |
| bh `set department_id = department_id` | 1 |

**`people`**

| Attempt by hr | Result |
|---|---|
| set role to hr or account_manager | 42501 |
| insert with role finance, or `on conflict (id) do update set role = 'finance'` | 42501 |
| set role sales_exec on emp | 1 (allowed) |
| move the Team Lead to another department | 42501 |
| move the DMH or the OH to another unit | 42501 |
| set manager to hr, insert with manager hr, or upsert setting manager hr | 42501 |
| set emp's manager to talent | 1 (allowed) |
| update the Business Head's manager | 0 rows |
| demote the Team Lead to employee | 1 (see L-R2-1) |
| demote the Team Lead and move it in one statement | 1 (see L-R2-1) |

The Founder updating its own role gets 0 rows, and so does the Business Head updating its own manager.
`people_update` excludes the top rows and HR's own row.

**The `current_user <> 'authenticated'` skip.**
- A signed-in session cannot change `current_user`: authenticated has no role memberships (G6).
- No definer function in this change writes these tables.
- So only service_role and postgres reach the skip. This is noted below for P1-T04b.

### Delegations

| Covers | Talent's reach from a Team Lead delegation |
|---|---|
| null | 0 |
| `{APPROVALS, approvals ,remarks}` | 1. Postgres trims unquoted whitespace, so the second element is exactly `approvals`; case still counts. |
| `{approvals}` | 1 brand, 1 line (as designed) |

- **No chains.** talent re-delegated what it received to emp. The write was kept, but emp stays at its baseline of 3.
- **Dates and exits.** A delegation starting in the future gives 0. A delegator who has exited gives 0.
- **Writers.** These were refused with 42501:
  - the Team Lead delegating to itself;
  - the DMH naming itself as the delegate;
  - hr;
  - admin;
  - emp, who is not in the Team Lead's line.
- **Re-pointing.** The Team Lead or the DMH re-pointing an existing delegation at themselves gets 42501. The delegate
  (talent) editing the delegation it received gets 0 rows.
- **Two-person route.** HR with one colleague still gets through; see M-R2-1.

### Row-form select policies (INSERT … RETURNING)

- **Opportunity insert by the executive.** `returning id` gives 1. `returning *` gives 42501, so hidden columns stay
  hidden on RETURNING.
- **SOW insert by the AM.** `returning id` gives 1.
- **Crafted person columns.** ops inserted an opportunity naming the Portal Admin as owner and AM, with a contact
  email. The write was kept, and admin sees 0 rows in `opportunities_public`.
- **AM opportunity on another brand.** The AM inserted an opportunity on brand 5 naming itself AM. The write was kept
  (upsell; who sets `brand_id` is P1-T04b's).
  - A SOW through it on brand 5 or on brand 1 gets 42501.
  - A SOW with no brand gets 1. It is a pre-brand SOW on the AM's own opportunity and no new reader sees it.
- **Executive moves its lead onto brand 1.** Brand 1's AM still has values 5/5, and `proposals_hidden` for that lead
  returns null.
- **Brands.** Only the Founder, Business Head and HoS may insert, and all three read every brand, so a crafted brand
  row shows them nothing new. My HoS insert probe left out the NOT NULL `account_manager_id` and failed with 23502;
  I did not re-run it, for this reason.

**Conclusion.** The row forms read only columns the writer could already set for itself, and each person column counts
only for the matching role. A crafted row therefore reaches no one else's rows, and nobody sees other people's rows
just because the columns match.

### Scope checks

**SOWs (D1).** All refusals are 42501 unless a count is shown.

| AM attempt | Result |
|---|---|
| brand 5 with OPP-0003 | 42501 |
| brand 1 with a brand-5 contract | 42501 |
| brand 1 with a brand-1 contract | 1 (allowed) |
| OPP-0003 with a brand-5 contract and no brand | 42501 |
| neither brand nor opportunity | 42501 |
| move the brand-1 SOW to brand 5 | 42501 |
| set a brand-5 contract on the brand-1 SOW | 42501 |

The HoS writing a SOW on brand 5 also gets 42501, as decided: SOW writes are for the account_manager role.

**Calls (D2).**

| Attempt | Result |
|---|---|
| executive: own lead with brand 5 | 42501 |
| AM: OPP-0001 (literal id) with brand 1 | 42501 |
| AM: no parent | 42501 |
| AM: brand-1 call with the Portal Admin as owner | 1. admin is not a call-owner role, so it reads nothing. |
| ops: lead only | 1 |
| ops: lead with brand 1 | 42501 |

**Invoices and payments (D3).**
- An invoice whose contract belongs to another brand gets 42501 for both am and fin.
- am on brand 5 gets 42501. fin on an unknown brand gets 42501. am changing an invoice's contract gets 42501.
- A payment on the AM's own invoice gives 1. A payment on a brand-5 invoice gets 42501.

**Deliverables (D4).**
- A brand move by the TL or the AM gets 42501, with or without WHERE.
- A `delivered_qty` edit gives 1.
- ops reads 0 rows.

### Accessors (E)

| Caller and row | Result |
|---|---|
| AM, OPP-0001 linked to brand 1 | 0 rows (L4) |
| TL, proposal it prepared (OPP-0005) | 1234500/234500, `proposals_public` 1/1, as decided |
| TL, executive or ops, OPP-0006 | 0 |
| fin, non-billing brand contact | 0 |
| fin, billing brand contact | 1 |
| dmh, brand contact | 0 |
| talent, contract line | 0 |
| dmh, contract line | fee null, brand id shown (delivery view) |
| tl, `opportunities_hidden` | 0 |
| executive, HoS's lead | 0 |
| executive, own lead | 1 |
| founder, `people_private_hidden` | 0 |
| hr, `people_private_hidden` | 1 |

## Findings (round 2)

### M-R2-1 (Medium): HR and one colleague can still hand a post's reach to anyone, through `manager_id`

**The route.**
- The non-top delegation write check trusts `in_line_of(from_person_id)`, which follows `people.manager_id`.
- HR writes `manager_id` on every row except the top rows and its own. `guard_people` only stops HR from naming itself.
- So HR can put any non-HR colleague above a Team Lead. That colleague can then delegate the Team Lead's department
  reach to HR, to the Portal Admin or to a third person.

Evidence (`roles_r2.r2.out`, A4 and A4b):

```
hr: hr in_line_of(tl) before: false
hr: kept 1                       -- update people set manager_id = talent where id = tl
hr: hr in_line_of(tl) after: true
talent: kept 1                   -- insert delegation tl -> hr, covers {approvals}
hr: 1 brands: Demo Foods         -- baseline 0
hr: kept 1                       -- update people set manager_id = exec where id = tl
exec: kept 1                     -- insert delegation tl -> admin, covers {approvals}
admin: 1 brands: Demo Foods      -- baseline 0
```

**Reach and rating.**
- The same path gives unit reach through a DMH or OH (`private.unit_ids`). I did not run that case.
- Neither account had any brand reach before.
- One account cannot do it alone: HR writes no delegations, and the colleague cannot get into the line without HR.
  That is why this is Medium and not High.
- As a side effect, the Team Lead drops out of its real manager's line.

**Fix (preferred).** Base the non-top delegation writer on posts, not on `manager_id`. The writer must be one of:
- the delegator themselves (`from_person_id = current_person_id()`);
- the head of the unit of the department the delegator leads (`business_units.head_person_id`, a column only the top
  sets);
- `is_top()`.

**Alternative.** Make `manager_id` changes top-only for post holders and for everyone above them in the line. That rule
is harder to state and to keep right.

**Test to pin it.** HR re-points the Team Lead's manager to talent, and talent's delegation from the Team Lead is
refused.

If it is not fixed in P1-T03, it belongs with the delegation rework in P1-T17.

### L-R2-1 (Low): HR can take a post-holding role away, and the move rule checks only the new role

**The gap.**
- `guard_people` checks only `new.role`. HR can therefore demote anyone except the Founder and the Business Head to
  employee, sales_exec or talent with one UPDATE. That covers a Team Lead, DMH, OH, HoS, Finance, an AM and the
  Portal Admin.
- The move rule tests `new.role = 'team_lead'`, so demoting and moving in one statement passes.

Evidence (B3):

```
hr: 1      -- update people set role = 'employee' where id = tl
hr: 1      -- set role = 'employee', department_id = <tech> where id = tl
hr: 42501  -- set department_id = <tech> where id = tl (no role change)
```

**Why Low.** No one gains reach; the demoted person loses theirs. The harm is to integrity and availability. The
Founder and the Business Head have no update policy on `people`, so until the P1-T04b role RPC exists, only the
service role can undo a demotion.

**Fix.**
- Refuse a role change when `old.role` is not employee, sales_exec or talent.
- Apply the move rule to `old.role` as well as `new.role`.
- Or route both to P1-T04b together with the role RPC.

### Noted, not rated

- `guard_top_only_columns` and `guard_people` treat any `current_user` other than authenticated as trusted. Each later
  security definer function that writes these columns, such as the P1-T04b RPCs, must check `is_top()` itself.

## Not re-raised (accepted and routed)

- L1 and L5 go to P1-T05b.
- Who may set the AM, owner and preparer columns goes to P1-T04b. This includes Sales Ops setting
  `opportunities.account_manager_id`, and a writer naming a Team Lead in `proposals.prepared_by`.
- HR delegations go to P1-T17.
- `exit_on` goes to P1-T06.

## Verdict (round 2)

**Round 1 findings.** My own probes show that H1, H2, M1, M2, L2, L3 and L4 are closed. The baselines, the grant
catalogue and the PostgREST behaviour are unchanged, apart from the intended Sales Ops cut on deliverables.

**New code.** It holds against the attacks above: the role-bound helpers, the guards (insert, update, null, upsert and
combined columns), covers and dates, the row-form select policies, the scope checks and the accessor row checks.

**New findings.** There is one Medium (M-R2-1, which needs HR plus a second insider) and one Low (L-R2-1). There is no
High.

PASS

# Round 3

## Scope and method

**Change reviewed.** `git diff 630b25a 8a9cdc3` on `p1-t03`, where `630b25a` is the merge of `p1-foundation` (P1-T06).
- The round 3 changes are in `02_rls_helpers` (`department_ids` and `unit_ids` call
  `auth_hooks.person_has_access`) and `03_rls_org` (the delegation write policies, and `guard_people` for old roles
  and `work_email`), plus tests and types.
- I read the builder's Round 3 section from line 1214 of the build report and P1-T06's `13_auth_hook.sql` where these
  helpers depend on it.
- During the probes the worktree head was `8a9cdc3` and clean. Afterwards, `orchestration/reports/P1-T03-qa.md` shows
  as modified in the worktree; that is not my change.

**Lock and database.**
- One lock period with token `172401-…`, taken at 17:24:01Z after waiting for the P1-T08 builder.
- `supabase db reset` ran from this worktree at 17:24:08Z (exit 0). The probes ran from 17:24:58Z to 17:25:25Z, plus
  one read-only catalogue query, and the lock was released at 17:26:01Z.
- The stack was never stopped or started.

**Probe scripts** (scratch folder as before).
- The new probes are in `r3post.sql`, run as `roles_r3.sql` (round 1 preamble and fixtures first).
- I re-ran `grants.sql`, `roles.sql`, `roles2.sql`, `roles_r2.sql` and `rest.sh`. Outputs are `*.r3.out`.

**State.**
- Before the probes: `linked=0 delegations=0 audit=544 people=14`.
- After: `linked=0 delegations=0 audit=544 people=14 contracts=0`, and one `person_has_access` function. Every psql run
  ended with `rollback`.
- The P1-T06 linking still works in the harness: R0 shows `my_role()` correct for all 14 people.

## 1. M-R2-1 is closed

**The round 2 routes** (`roles_r3.r3.out`, A1 to A3b). HR may still change these managers; that write is kept and is
now harmless.

| Route | HR's write | Delegation | Reach |
|---|---|---|---|
| TL's manager → talent; talent delegates TL → hr | kept 1 | 42501 | hr 0 brands |
| TL's manager → exec; exec delegates TL → admin | kept 1 | 42501 | admin 0 brands |
| DMH's and OH's manager → talent; talent delegates DMH → hr and OH → hr | kept 2 | 42501, 42501 | hr 0 brands; units 1 (its home unit) |
| The TL's real manager (dmh) delegates for the TL | none | 42501 | none |

**An existing delegation TL → talent** (id `93…01`; control: talent has 1 brand and 2 departments).
- talent sets `from_person_id` to itself, re-points `to_person_id`, or runs an unfiltered `ends_on` update: 0 rows each.
- dmh re-points it: 0 rows. hr re-points it: 0 rows.
- The TL sets `from_person_id` to the DMH: 42501. The TL sets `to_person_id` to itself: 42501.
- The TL re-points it to hr: 1. This is allowed: the delegator chooses its delegate.

**Upserts on the same id.**

| Who | Attempt | Result |
|---|---|---|
| talent | own `from`, `on conflict (id) do update set to_person_id` | 42501 (USING expression) |
| talent | `from` = TL, same upsert | 42501 (WITH CHECK) |
| talent | `on conflict do nothing` | 0 |
| tl | `do update set from_person_id` = DMH | 42501 |
| tl | `do update set to_person_id` = itself | 42501 |

Afterwards the row is unchanged (`tl → talent`).

**Chains carry nothing.**
- talent wrote its own delegations to hr (`{approvals}`) and to admin (default covers). Both writes were kept.
- hr reads 0 brands; its 1 department is its home department. admin reads 0 brands.
- talent still has the 1 brand it received from the TL.
- Delegated reach requires the delegator to be the department's `lead_person_id` with role team_lead, or the unit's
  head with role DMH or OH. Only the top sets those.

## 2. L-R2-1 is closed

**Refused with 42501, "taking a post-holding role away":**
- the TL to employee;
- the TL to employee together with a department move;
- the TL's role set to NULL;
- the DMH to talent, alone and with a unit move;
- finance to sales_exec;
- the Portal Admin to employee;
- the AM to employee;
- the HoS to sales_exec;
- upserts on `id` and on `work_email` that set the TL's role.

**Other cases.**
- emp's role set to NULL gives 42501 from RLS, since `people_update` WITH CHECK is null on a null role.
- exec to team_lead gives 42501 "needs the Founder or the Business Head".
- Allowed: emp to sales_exec (1), exec to talent (1), and the TL with `department_id = department_id` (1).
- `roles_r2` B3 now gives 42501 where round 2 kept the demotion and the demote-and-move.

## 3. F01: `work_email` guard

**Linked people.**
- emp's email changed: 42501. A leading space added: 42501. The TL's email changed: 42501.
- `auth_user_id = null` together with a new email: 42501 "permission denied for table people", because the column is
  not granted.
- An upsert `on conflict (id) do update set work_email`: 42501.
- `roles_r2` B3, HR changing fin's email: now 42501 (it was 1 in round 2).

**Case-only change on the linked TL: 42501, and the stored value is unchanged.**
- `work_email` is citext, but the guard runs with `search_path = public, pg_temp`, and citext's operators live in
  `extensions`.
- So the comparison falls back to text equality and is case-sensitive. That makes the guard stricter, never looser,
  and linking compares `lower()` anyway.

**Unlinked people** (unlinked as postgres inside the transaction).

| Attempt | Result |
|---|---|
| TL email change | 42501 |
| TL demote together with email change | 42501 |
| finance email change | 42501 |
| emp email change | 1 (allowed) |
| exec set to employee with a new email (both base roles) | 1 (allowed) |
| one statement covering emp and the TL | 42501 |

## 4. `auth_hooks.person_has_access` from `department_ids` and `unit_ids`

**Resolution (D1 to D6).**
- `person_has_access(uuid)` is security definer, owned by postgres, with `search_path = pg_catalog, pg_temp`. Every
  name in its body is schema-qualified (`public.people`, `work.local_date`, `pg_catalog.now()`).
- `department_ids` and `unit_ids` are definer, owned by postgres, `search_path = public, pg_temp`, and call it
  schema-qualified. A qualified call never searches `pg_temp` or `public`.
- `work.local_date` and `work.time_zone` are definer with a fixed `search_path`, and qualify their names.
- Only one function named `person_has_access` exists in any schema.
- Only postgres may execute it. anon, authenticated, service_role, authenticator and supabase_auth_admin all get false,
  and the definer helpers run as postgres.

**Planting.**
- None of anon, authenticated, service_role, authenticator or supabase_auth_admin has CREATE on `auth_hooks`, `work`,
  `private` or `public`.
- `auth_hooks` is owned by postgres, with USAGE only for supabase_auth_admin. Every object in it is owned by postgres.
- As a signed-in user (D7), each of these was refused with 42501:
  - `create or replace auth_hooks.person_has_access`, and a `text` overload of it;
  - `create or replace work.local_date`;
  - `create function public.person_has_access`;
  - `create schema`;
  - calling `auth_hooks.person_has_access`;
  - `alter function … set search_path`.
- `update settings set value = <other time zone> where key = 'timezone'` touched 0 rows.
- As postgres, inside the transaction, I planted `pg_temp.person_has_access` and `public.person_has_access`, both
  returning true. With them present, a TL whose `exit_on` had passed still passed on nothing (talent 0 brands).

**`check_function_bodies = off`.**
- The setting is scoped: it is set before the two functions and reset straight after them.
- It only skips the check when the functions are created. If `auth_hooks.person_has_access` were missing at run time,
  the helpers would raise an error and the queries that use them would fail, not let rows through.

**`exit_on`** (dates by `work.local_date(now())`, IST).

| Delegator | `exit_on` | talent's reach |
|---|---|---|
| TL → talent | not set (control) | 1 brand, 2 departments |
| TL → talent | today | 1 brand, 2 departments: access runs through the last working day |
| TL → talent | yesterday | 0 brands, 1 department (talent's home); the TL itself has `my_role()` null and 0 brands |
| TL → talent | cleared again | 1 brand |
| DMH → talent | not set (control) | 2 brands, 2 units |
| DMH → talent | yesterday | 0 brands, 1 unit (home) |

My older probe `roles.sql` H9c (`exit_on` passed, status still active) gives am 0, where rounds 1 and 2 gave am 4.
That gap was left to P1-T06 and is now closed through `current_person_id()`.

## 5. The P1-T06 merge reopened nothing

- **`grants.sql`:** identical to round 2, except that P1-T06's `kiganto_end_sessions_on_exit` trigger on `people`
  appears in G17. G1 to G3c are unchanged, so the merge added no anon or PUBLIC privilege and no new private function
  executable by authenticated.
- **`roles.sql`:** identical except H9c, am 4 → 0, the improvement above.
- **`roles2.sql`** (B1 to B7) and **`rest.sh`:** identical.
- **`roles_r2.sql`:** identical except the intended changes:
  - A4 and A4b refused, with 0 brands;
  - B3 demotions refused;
  - fin's `work_email` refused;
  - the DMH re-pointing the TL's delegation now matches 0 rows instead of failing with 42501 (still refused).

  The baselines, the row-form policy probes, the scope checks (D1 to D4), the accessors and the exited-user probes are
  unchanged.

## Noted, not rated

- **Pre-link email changes stay open, as QA F01 decided.** HR may still re-point an unlinked base-role person's
  `work_email`. Whoever then signs in at that address gets that person's memberships. Using this needs a mailbox on an
  allowed sign-in domain (P1-T06's linking and domain rules), so I did not rate it.
- **P1-T06, outside this diff.** `13_auth_hook` runs
  `alter default privileges in schema auth_hooks revoke execute on functions from public`.
  - Per-schema default privileges cannot remove the global default PUBLIC EXECUTE, so the statement does nothing:
    `pg_default_acl` has no row for `auth_hooks`.
  - Nothing is exposed today: all 13 `auth_hooks` functions have explicit ACLs (postgres, plus supabase_auth_admin on
    `before_user_created`), and only supabase_auth_admin has USAGE on the schema.
  - A function added later would be executable by supabase_auth_admin unless it is revoked explicitly. This is for the
    P1-T06 owners or P1-T05b; the comment in that migration says otherwise.

## Verdict (round 3)

- M-R2-1 and L-R2-1 are closed. No route around them worked: update, upsert, chains, NULL role, demote-and-move, or
  role changes by HR.
- The `work_email` guard holds for linked people, post holders, demote-and-change in one statement, and case-only
  changes.
- `auth_hooks.person_has_access` resolves safely and cannot be planted or hijacked. A passed `exit_on` ends both led
  and delegated reach.
- The P1-T06 merge reopened nothing from rounds 1 and 2.
- There are no new findings.

PASS

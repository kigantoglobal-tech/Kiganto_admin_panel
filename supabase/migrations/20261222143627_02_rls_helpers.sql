-- P1-T03 (1 of 7): grants cutback and the RLS helper functions.
--
--   Section A  Grants cutback (P1-T01 security review M2)
--              anon keeps no privilege on any table, view, sequence or function in public; authenticated
--              loses TRUNCATE, REFERENCES, TRIGGER, DELETE and MAINTAIN everywhere; the default privileges
--              for objects created later by postgres in public match. Nothing here touches service_role
--              (edge functions, jobs) or supabase_auth_admin (P1-T06 grants what its hook needs).
--   Section B  Hidden columns (docs/04 §6) in org, clients, catalogue and sales
--              Seven tables lose table-level SELECT for authenticated and get column grants instead: the
--              hidden columns are not selectable from the base table by anyone signed in. They are read
--              only through the security_invoker views in 04_views (*_public), which reveal them per person.
--              This runs before any policy exists (03_*), so no hidden column is ever readable.
--   Section C  Schema private: internal building blocks, not exposed through the Data API.
--   Section D  Helpers (docs/04 §4): my_unit_ids, my_department_ids, delegated_to_me, can_see_*,
--              can_edit_*. All security definer, stable, set search_path = public, pg_temp (pg_temp last, P1-T02 round 2); anon cannot execute
--              them; policies call them as (select fn(...)).
--
-- Every helper returns false (or an empty array) when nobody is signed in or the person has exited,
-- because current_person_id() is null then (docs/04 §8 item 7).

-- =====================================================================================================
-- A. Grants cutback (M2)
-- =====================================================================================================
-- Every user signs in: anon needs nothing. TRUNCATE ignores RLS; DELETE goes against G-02 (no delete
-- policy exists, so only service_role deletes); REFERENCES, TRIGGER and MAINTAIN (PG 17: VACUUM, ANALYZE,
-- LOCK TABLE ...) are never needed by the API roles.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
revoke all on all tables in schema public from public;
revoke execute on all functions in schema public from public;
revoke truncate, references, trigger, delete, maintain on all tables in schema public from authenticated;

-- The same for everything later migrations create (they run as postgres). These reverse Supabase's
-- per-schema default grants. Functions still get EXECUTE for PUBLIC from the global default (a
-- per-schema statement cannot remove it), so every migration revokes it per function, as 01_helpers
-- does; 01_grants.test.sql fails on any function in public that anon can execute.
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke all on functions from anon;
alter default privileges for role postgres in schema public
  revoke truncate, references, trigger, delete, maintain on tables from authenticated;

-- =====================================================================================================
-- B. Hidden columns: no table-level SELECT, column grants instead (docs/04 §6, M2)
-- =====================================================================================================
-- Hidden column(s)                                    Who sees them (through the *_public view)
--   people_private: personal_email, personal_phone,     HR. The Founder reads documents_complete only
--     date_of_birth, emergency_contact,                 (docs/04 §5); everyone else gets no row.
--     documents_due_on
--   people_costs: monthly_cost                          Founder, Business Head, Finance (same as the rows)
--   brand_contacts: email, phone                        Founder, Business Head, Head of Sales, the brand's
--                                                       AM, brand members except observers; Finance for
--                                                       billing contacts (is_billing) only
--   contracts: monthly_fee, one_time_fee,               Founder, Business Head, Head of Sales, Finance,
--     performance_terms                                 the brand's AM (same as the rows)
--   contract_services: monthly_fee, one_time_fee        Founder, Business Head, Head of Sales, Finance,
--                                                       the brand's AM; delivery teams see names only
--   opportunities: contact_email, contact_phone         Founder, Business Head, Head of Sales, Sales Ops,
--                                                       the owner, the opportunity's AM
--   proposals: value, monthly_value                     Founder, Business Head, Head of Sales, Finance,
--                                                       the opportunity's (or its brand's) AM, and
--                                                       whoever prepared the proposal (prepared_by)
-- A column added to these tables later is hidden until a migration grants it (fail closed); the pgTAP
-- pin in supabase/tests/rls/01_grants.test.sql fails until the list below is updated.
-- INSERT and UPDATE stay table-level: writers fill hidden columns (AM writes contacts, HR writes
-- people_private, sales writes proposal values) under the row policies in 03_*. A write that returns
-- rows must return only granted columns (PostgREST: Prefer return=minimal, then read the view).
revoke select on public.people_private, public.people_costs, public.brand_contacts, public.contracts,
  public.contract_services, public.opportunities, public.proposals from authenticated;

grant select (person_id, documents_complete) on public.people_private to authenticated;

grant select (id, person_id, effective_from, created_at, created_by, updated_at, updated_by)
  on public.people_costs to authenticated;

grant select (id, brand_id, name, designation, is_primary, is_decision_maker, is_billing, is_approver,
              receives_daily_report, whatsapp_opt_in, whatsapp_opt_in_at,
              created_at, created_by, updated_at, updated_by)
  on public.brand_contacts to authenticated;

grant select (id, brand_id, opportunity_id, number, pricing_model, status, start_on, end_on, term_months,
              gst_rate, payment_terms_days, renewal_on, signed_on, signed_deed_url, approved_by,
              below_billing_rule, created_at, created_by, updated_at, updated_by)
  on public.contracts to authenticated;

grant select (id, contract_id, service_id, start_on, end_on, created_at, created_by, updated_at, updated_by)
  on public.contract_services to authenticated;

grant select (id, code, company_name, contact_name, source, source_detail, sector_id, city,
              services_interested, owner_id, owner_assigned_at, account_manager_id, stage, stage_entered_at,
              qualification, expected_monthly_value, expected_term_months, next_action, next_action_due_on,
              follow_up_on, first_contacted_at, duplicate_of, won_at, lost_at_stage, lost_reason,
              competitor_context, nurture_until, brand_id, crm_lead_id,
              created_at, created_by, updated_at, updated_by)
  on public.opportunities to authenticated;

grant select (id, opportunity_id, version, status, brief_sent_at, prepared_by, approver_id, approved_at,
              term_months, file_url, sent_at, valid_until, decision_due_on, follow_up_due_on,
              last_follow_up_at, created_at, created_by, updated_at, updated_by)
  on public.proposals to authenticated;

-- people.auth_user_id is linked only by the P1-T06 sign-in trigger (LOG.md P1-T06 decision 12, a
-- P1-T04 criterion) and is not readable by authenticated either (LOG.md P1-T03 decision 6; me()
-- returns what the app needs). 03_rls_org lets HR write people rows, so the column is taken out of
-- reach here: SELECT, INSERT and UPDATE become column grants without it (UPDATE also without id,
-- created_at and created_by). A column added to people later is neither readable nor writable until
-- a migration grants it; 01_grants.test.sql pins the three lists.
revoke select, insert, update on public.people from authenticated;
grant select (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, designation,
              employee_code, probation_ends_on, employment_status, employment_type, joined_on, exit_on,
              work_phone, location, daily_update_required, capacity_points_per_week, working_days, avatar_url,
              first_sign_in_at, welcome_sent_at, setup_completed_at, role_changed_at,
              created_at, created_by, updated_at, updated_by)
  on public.people to authenticated;
grant insert (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, designation,
              employee_code, probation_ends_on, employment_status, employment_type, joined_on, exit_on,
              work_phone, location, daily_update_required, capacity_points_per_week, working_days, avatar_url,
              first_sign_in_at, welcome_sent_at, setup_completed_at, role_changed_at,
              created_at, created_by, updated_at, updated_by)
  on public.people to authenticated;
grant update (work_email, full_name, display_name, role, unit_id, department_id, manager_id, designation,
              employee_code, probation_ends_on, employment_status, employment_type, joined_on, exit_on,
              work_phone, location, daily_update_required, capacity_points_per_week, working_days, avatar_url,
              first_sign_in_at, welcome_sent_at, setup_completed_at, role_changed_at, updated_at, updated_by)
  on public.people to authenticated;

-- =====================================================================================================
-- C. Schema private (not in api.schemas, so not reachable through the Data API)
-- =====================================================================================================
create schema if not exists private;
comment on schema private is
  'Internal RLS building blocks and the definer accessors behind the *_public views (P1-T03). Not exposed through the Data API.';
revoke all on schema private from public;
-- authenticated needs usage only for the accessors that the security_invoker views call (04_views).
grant usage on schema private to authenticated, service_role;
-- New functions get EXECUTE for PUBLIC from the global default, which a per-schema ALTER DEFAULT
-- PRIVILEGES cannot take back: every function below revokes it explicitly, and
-- supabase/tests/rls/01_grants.test.sql fails on any function in public or private that anon can run.

-- Today in the company time zone (G-09): delegations and memberships are dated in IST.
create or replace function private.today() returns date
  language sql stable security definer set search_path = public, pg_temp as $$
  select work.local_date(now());
$$;

-- The signed-in person: no row when signed out, unlinked or exited.
create or replace function private.me()
  returns table (id uuid, role public.app_role, unit_id uuid, department_id uuid)
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, p.role, p.unit_id, p.department_id
  from public.people p
  where p.id = public.current_person_id();
$$;

-- Reach that comes from a post (round 2, security H2 and L2). Only the role that holds the post gets
-- its reach, so writing departments.lead_person_id or business_units.head_person_id never gives reach
-- by itself:
--   led department  departments.lead_person_id = me, and I am a Team Lead;
--   headed unit     business_units.head_person_id = me, and I am the Digital Marketing Head or the
--                   Operations Head;
--   delegated       an active delegation to me, from a person who holds that reach (a Team Lead who
--                   leads the department, or a unit head who heads the unit, and who still has access by
--                   auth_hooks.person_has_access: not exited, exit_on not passed in IST), whose covers
--                   includes 'approvals'. A delegation for remarks or alerts only passes on no reach.
--                   The delegator's granted reach (access_grants) is never passed on.
-- Who may write those columns and delegations: the guards in 03_rls_org (lead and head: Founder or
-- Business Head only) and the delegations policies.

-- auth_hooks.person_has_access comes from 13_auth_hook (P1-T06), which runs after this migration. A
-- language sql body is checked at creation, so the check is off for these two functions only; the
-- names are resolved when they first run, after every migration (all P1-T03 tests call them).
set check_function_bodies = off;

-- Departments I reach: home (only when p_include_home), granted (access_grants, not expired), led and
-- delegated (see above).
create or replace function private.department_ids(p_include_home boolean) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  with me as (select * from private.me()),
  ids (id) as (
    select me.department_id from me where p_include_home
    union
    select g.scope_id from public.access_grants g join me on g.person_id = me.id
    where g.scope_type = 'department' and (g.expires_at is null or g.expires_at > now())
    union
    select d.id from public.departments d join me on d.lead_person_id = me.id
    where me.role = 'team_lead'
    union
    select d.id from public.departments d
    join public.people lead on lead.id = d.lead_person_id
                           and lead.role = 'team_lead' and auth_hooks.person_has_access(lead.id)
    join public.delegations dl on dl.from_person_id = lead.id
    join me on dl.to_person_id = me.id
    where private.today() between dl.starts_on and dl.ends_on
      and 'approvals' = any (coalesce(dl.covers, '{}'::text[]))
  )
  select coalesce(array_agg(ids.id order by ids.id) filter (where ids.id is not null), '{}'::uuid[]) from ids;
$$;

-- Units I reach: home (only when p_include_home), granted, headed and delegated (see above).
create or replace function private.unit_ids(p_include_home boolean) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  with me as (select * from private.me()),
  ids (id) as (
    select me.unit_id from me where p_include_home
    union
    select g.scope_id from public.access_grants g join me on g.person_id = me.id
    where g.scope_type = 'unit' and (g.expires_at is null or g.expires_at > now())
    union
    select u.id from public.business_units u join me on u.head_person_id = me.id
    where me.role in ('digital_marketing_head', 'operations_head')
    union
    select u.id from public.business_units u
    join public.people head on head.id = u.head_person_id
                           and head.role in ('digital_marketing_head', 'operations_head')
                           and auth_hooks.person_has_access(head.id)
    join public.delegations dl on dl.from_person_id = head.id
    join me on dl.to_person_id = me.id
    where private.today() between dl.starts_on and dl.ends_on
      and 'approvals' = any (coalesce(dl.covers, '{}'::text[]))
  )
  select coalesce(array_agg(ids.id order by ids.id) filter (where ids.id is not null), '{}'::uuid[]) from ids;
$$;

reset check_function_bodies;

-- =====================================================================================================
-- D. Helpers (docs/04 §4)
-- =====================================================================================================

-- ---- reach building blocks --------------------------------------------------------------------------

create or replace function public.my_department_ids() returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.department_ids(true);
$$;
comment on function public.my_department_ids() is
  'Departments I reach: home, granted (access_grants), led (Team Leads only) and delegated with approvals (docs/04 §4).';

create or replace function public.my_unit_ids() returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.unit_ids(true);
$$;
comment on function public.my_unit_ids() is
  'Units I reach: home, granted (access_grants), headed (unit heads only) and delegated with approvals (docs/04 §4).';

-- Active delegation from p_person_id to me, dated in IST, covering p_what (null = any of covers).
create or replace function public.delegated_to_me(p_person_id uuid, p_what text default null) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select exists (
      select 1 from public.delegations d
      where d.from_person_id = p_person_id and d.to_person_id = me.id
        and private.today() between d.starts_on and d.ends_on
        and (p_what is null or p_what = any (coalesce(d.covers, '{}'::text[]))))
    from private.me() me), false);
$$;
comment on function public.delegated_to_me(uuid, text) is
  'True when that person has an active delegation to me covering what (null = anything) (docs/04 §4).';

-- A person's own records (scorecards, delegations, reviews): the person, their line (in_line_of),
-- HR, the Founder and the Business Head. The directory row in people is readable by everyone signed in.
create or replace function public.can_see_person(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p_person_id is not null
       and (me.role in ('founder', 'business_head', 'hr') or public.in_line_of(p_person_id))
    from private.me() me), false);
$$;
comment on function public.can_see_person(uuid) is
  'The person''s own records: self, their line (in_line_of), HR, Founder, Business Head.';

-- ---- clients ------------------------------------------------------------------------------------------

-- I am the brand's Account Manager: brands.account_manager_id = me AND my role is account_manager.
-- Round 2 (security H1): a person column only gives what the post gives to the role that holds the
-- post. Whoever is named in account_manager_id without the AM role (the seed's Digital Marketing Head
-- on the internal brand, or anyone a writer names) gets nothing from it. The same rule binds every
-- person column the helpers below trust: opportunities.account_manager_id (AM), opportunities.owner_id
-- (Sales executive), proposals.prepared_by (rows: Team Lead, AM, Sales executive, the spec's fillers
-- plus the Team Lead brief; values: Team Lead only), growth_plans.prepared_by (Team Lead, AM),
-- growth_plans.presented_by (AM, Sales executive), sow_items.owner_person_id (Team Lead, Employee).
create or replace function public.manages_brand(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'account_manager'
       and exists (select 1 from public.brands b where b.id = p_brand_id and b.account_manager_id = me.id)
    from private.me() me), false);
$$;
comment on function public.manages_brand(uuid) is
  'I am the brand''s Account Manager (brands.account_manager_id, and my role is account_manager).';

-- docs/04 §4 can_see_brand, with the §3 Brands row:
--   all brands  Founder, Business Head, Head of Sales, Sales Ops (R), Finance (R);
--   own         the brand's AM (manages_brand: AM role only), an active brand member (any role_on_brand),
--               a brand grant;
--   department  the brand has a live contract service (contract draft, active or paused; line not
--               ended) whose service department I reach: home department for Team Leads only, plus
--               granted, led (Team Leads only) and delegated departments;
--   unit        the same through the service's unit: home unit for the Digital Marketing Head (Agency)
--               and the Operations Head only, plus granted, headed (unit heads only) and delegated units.
--               TODO(Q-35): the Operations Head's units come from access_grants (seed: Studio and
--               Tech; the safe default names AI Studio too, which needs one more grant row, not code).
-- An employee's home department does not widen reach: employees see the brands they are members of.
-- History is kept: a membership with to_date in the past and a contract line that ended no longer
-- give reach.
-- Two forms (round 2, QA D1). can_see_brand_row takes the brand row's own columns: brands_select uses
-- it, so INSERT ... RETURNING works (the statement's snapshot cannot see the new row, so a policy that
-- looks the same row up again by id refuses every insert that returns a column). can_see_brand(id)
-- looks the brand up and applies the same rule: policies of child tables use it on their brand_id.
create or replace function public.can_see_brand_row(p_brand_id uuid, p_account_manager_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case
      when p_brand_id is null then false
      when me.role in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance') then true
      else
        (me.role = 'account_manager' and p_account_manager_id = me.id)
        or exists (select 1 from public.brand_members m
                   where m.brand_id = p_brand_id and m.person_id = me.id
                     and (m.to_date is null or m.to_date >= private.today()))
        or exists (select 1 from public.access_grants g
                   where g.person_id = me.id and g.scope_type = 'brand' and g.scope_id = p_brand_id
                     and (g.expires_at is null or g.expires_at > now()))
        or exists (select 1
                   from public.contracts c
                   join public.contract_services cs on cs.contract_id = c.id
                   join public.services s on s.id = cs.service_id
                   where c.brand_id = p_brand_id
                     and c.status in ('draft', 'active', 'paused')
                     and (cs.end_on is null or cs.end_on >= private.today())
                     and (s.department_id = any (private.department_ids(me.role = 'team_lead'))
                          or s.unit_id = any (private.unit_ids(me.role in ('digital_marketing_head', 'operations_head')))))
    end
    from private.me() me), false);
$$;
comment on function public.can_see_brand_row(uuid, uuid) is
  'can_see_brand from the brand row''s own columns (id, account_manager_id): for brands_select (INSERT ... RETURNING).';

create or replace function public.can_see_brand(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_brand_row(b.id, b.account_manager_id) from public.brands b where b.id = p_brand_id), false);
$$;
comment on function public.can_see_brand(uuid) is
  'docs/04 §4 and §3 Brands: top, Head of Sales, Sales Ops, Finance; the brand''s AM; members; grants; departments and units serving it.';

-- Brand writes (§3 Brands W): Founder, Business Head, Head of Sales, the brand's AM.
create or replace function public.can_edit_brand(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select exists (select 1 from public.brands b where b.id = p_brand_id)
       and (me.role in ('founder', 'business_head', 'sales_head') or public.manages_brand(p_brand_id))
    from private.me() me), false);
$$;
comment on function public.can_edit_brand(uuid) is 'Founder, Business Head, Head of Sales, the brand''s AM (docs/04 §3 Brands W).';

-- Fees of the brand's contracts, contract lines and invoices (docs/04 §6): Founder, Business Head,
-- Head of Sales, Finance, the brand's AM.
create or replace function public.can_see_brand_fees(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select exists (select 1 from public.brands b where b.id = p_brand_id)
       and (me.role in ('founder', 'business_head', 'sales_head', 'finance') or public.manages_brand(p_brand_id))
    from private.me() me), false);
$$;
comment on function public.can_see_brand_fees(uuid) is
  'docs/04 §6 fees: Founder, Business Head, Head of Sales, Finance, the brand''s AM.';

-- Client contact email and phone (docs/04 §6): brand members except observers, the brand's AM, the
-- Head of Sales; plus the Founder and Business Head (docs/04 §1: everything but people_private).
create or replace function public.can_see_brand_contacts(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select exists (select 1 from public.brands b where b.id = p_brand_id)
       and (me.role in ('founder', 'business_head', 'sales_head')
            or public.manages_brand(p_brand_id)
            or exists (select 1 from public.brand_members m
                       where m.brand_id = p_brand_id and m.person_id = me.id
                         and m.role_on_brand <> 'observer'
                         and (m.to_date is null or m.to_date >= private.today())))
    from private.me() me), false);
$$;
comment on function public.can_see_brand_contacts(uuid) is
  'docs/04 §6 client contacts: members except observers, the brand''s AM, Head of Sales (+ Founder, Business Head).';

-- ---- sales --------------------------------------------------------------------------------------------

-- §3 Sales pipeline: Founder, Business Head, Head of Sales, Sales Ops and Finance read all; the Sales
-- executive reads own (owner_id); the AM reads assigned (account_manager_id). Team Leads get no
-- opportunity rows ("brief only"): they read the growth plans and proposals they prepare.
-- owner_id counts only for a Sales executive and account_manager_id only for an Account Manager
-- (round 2, security H1: Sales Ops writes both columns and must not hand reach to anyone else).
-- Row form for opportunities_select (INSERT ... RETURNING, QA D1) and lookup form for child tables.
create or replace function public.can_see_opportunity_row(p_owner_id uuid, p_account_manager_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance')
        or (me.role = 'sales_exec' and p_owner_id = me.id)
        or (me.role = 'account_manager' and p_account_manager_id = me.id)
    from private.me() me), false);
$$;
comment on function public.can_see_opportunity_row(uuid, uuid) is
  'can_see_opportunity from the row''s own columns (owner_id, account_manager_id): for opportunities_select.';

create or replace function public.can_see_opportunity(p_opportunity_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_opportunity_row(o.owner_id, o.account_manager_id)
    from public.opportunities o
    where o.id = p_opportunity_id), false);
$$;
comment on function public.can_see_opportunity(uuid) is
  'docs/04 §3 Sales pipeline R: top, Head of Sales, Sales Ops, Finance; owner; assigned AM.';

-- §3 Sales pipeline W: Business Head, Head of Sales, Sales Ops, the owner, the assigned AM.
create or replace function public.can_edit_opportunity(p_opportunity_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('business_head', 'sales_head', 'sales_ops')
        or (me.role = 'sales_exec' and o.owner_id = me.id)
        or (me.role = 'account_manager' and o.account_manager_id = me.id)
    from public.opportunities o, private.me() me
    where o.id = p_opportunity_id), false);
$$;
comment on function public.can_edit_opportunity(uuid) is
  'docs/04 §3 Sales pipeline W: Business Head, Head of Sales, Sales Ops, owner, assigned AM.';

-- Proposal fees (docs/04 §6): Founder, Business Head, Head of Sales, Finance, and the AM (of the
-- opportunity, or of its brand once it has one), who must hold the account_manager role (round 2, H1).
create or replace function public.can_see_opportunity_fees(p_opportunity_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'sales_head', 'finance')
        or (me.role = 'account_manager'
            and (o.account_manager_id = me.id
                 or (o.brand_id is not null and public.manages_brand(o.brand_id))))
    from public.opportunities o, private.me() me
    where o.id = p_opportunity_id), false);
$$;
comment on function public.can_see_opportunity_fees(uuid) is
  'docs/04 §6 proposal fees: Founder, Business Head, Head of Sales, Finance, the AM.';

-- Lead contact email and phone: the people who work the lead (the owning Sales executive, the assigned
-- AM), Sales Ops (routing and duplicates, F2), Head of Sales, Founder, Business Head.
create or replace function public.can_see_opportunity_contacts(p_opportunity_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'sales_head', 'sales_ops')
        or (me.role = 'sales_exec' and o.owner_id = me.id)
        or (me.role = 'account_manager' and o.account_manager_id = me.id)
    from public.opportunities o, private.me() me
    where o.id = p_opportunity_id), false);
$$;
comment on function public.can_see_opportunity_contacts(uuid) is
  'Lead contact details: Founder, Business Head, Head of Sales, Sales Ops, owner, assigned AM.';

-- The preparer clause: the Team Lead's "brief only" read (§3 Sales pipeline TL) and the spec's
-- fillers of prepared_by (am, sales: the commercial owner). It gives the row only; the values follow
-- the fee audience plus the preparing Team Lead (private.proposals_hidden). Anyone else named
-- preparer gets nothing (round 2, H1).
create or replace function public.can_see_proposal(p_proposal_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_opportunity(pr.opportunity_id)
        or (me.role in ('team_lead', 'account_manager', 'sales_exec') and pr.prepared_by = me.id)
    from public.proposals pr, private.me() me
    where pr.id = p_proposal_id), false);
$$;
comment on function public.can_see_proposal(uuid) is
  'Same as the opportunity, plus its preparer when a Team Lead, AM or Sales executive.';

create or replace function public.can_edit_proposal(p_proposal_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_edit_opportunity(pr.opportunity_id)
    from public.proposals pr
    where pr.id = p_proposal_id), false);
$$;
comment on function public.can_edit_proposal(uuid) is 'Same as editing the opportunity.';

-- ---- catalogue ----------------------------------------------------------------------------------------

-- Lines of a contract (contract_services): the fee audience of the brand, plus delivery teams that see
-- the brand (names only, fees stay hidden). Sales Ops is not a delivery team (§3 Contracts: —).
create or replace function public.can_see_contract_services(p_contract_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_brand_fees(c.brand_id)
        or (me.role <> 'sales_ops' and public.can_see_brand(c.brand_id))
    from public.contracts c, private.me() me
    where c.id = p_contract_id), false);
$$;
comment on function public.can_see_contract_services(uuid) is
  'Contract lines: the brand''s fee audience, plus delivery teams that see the brand (service names only).';

-- §3 SOW: Founder, Business Head, Head of Sales, Finance read all; DMH, Operations Head, AM, Team Lead,
-- Employee scoped (the brand, or the services in it); Sales executive and Sales Ops none.
-- A SOW can exist before its brand (brand_id null, opportunity_id set): then the opportunity's AM and
-- the Team Leads and units of the services in it see it. The opportunity's AM must hold the AM role,
-- and a line's named owner (sow_items.owner_person_id) counts only for a Team Lead or an Employee
-- (round 2, H1: person columns give reach only to the role they are meant for).
-- Row form for sows_select (INSERT ... RETURNING, QA D1): the SOW's own columns, its parents (brand,
-- opportunity) and its lines (sow_items of this SOW; a new SOW has none). Lookup form for sow_items.
create or replace function public.can_see_sow_row(p_sow_id uuid, p_brand_id uuid, p_opportunity_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'sales_head', 'finance')
        or (p_brand_id is not null and me.role <> 'sales_ops' and public.can_see_brand(p_brand_id))
        or (p_opportunity_id is not null and me.role = 'account_manager'
            and exists (select 1 from public.opportunities o
                        where o.id = p_opportunity_id and o.account_manager_id = me.id))
        or exists (
             select 1 from public.sow_items si
             left join public.services sv on sv.id = si.service_id
             where si.sow_id = p_sow_id
               and ((si.owner_person_id = me.id and me.role in ('team_lead', 'employee'))
                    or si.owner_department_id = any (private.department_ids(me.role = 'team_lead'))
                    or sv.department_id = any (private.department_ids(me.role = 'team_lead'))
                    or sv.unit_id = any (private.unit_ids(me.role in ('digital_marketing_head', 'operations_head'))))
               and me.role not in ('sales_exec', 'sales_ops'))
    from private.me() me), false);
$$;
comment on function public.can_see_sow_row(uuid, uuid, uuid) is
  'can_see_sow from the SOW row''s own columns (id, brand_id, opportunity_id): for sows_select.';

create or replace function public.can_see_sow(p_sow_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_sow_row(s.id, s.brand_id, s.opportunity_id) from public.sows s where s.id = p_sow_id), false);
$$;
comment on function public.can_see_sow(uuid) is
  'docs/04 §3 SOW: top, Head of Sales, Finance; the brand''s readers (not Sales Ops); the opportunity''s AM; Team Leads and units of its services.';

-- SOW header writes (§3 SOW, AM S W): the AM of the brand or, before the brand exists, of the
-- opportunity. Column-based so INSERT and UPDATE WITH CHECK can use it. Every parent the row names
-- must agree (round 2, security M1; before, any one parent was enough):
--   brand set        I am the brand's AM (manages_brand); the contract, if set, is the brand's; the
--                    opportunity, if set, is the brand's, or has no brand yet and I am its AM;
--   brand not set    I am the opportunity's AM; the contract, if set, is the opportunity's;
--   neither          nobody.
create or replace function public.can_edit_sow_for(p_brand_id uuid, p_opportunity_id uuid, p_contract_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'account_manager'
       and case
             when p_brand_id is not null then
               public.manages_brand(p_brand_id)
               and (p_contract_id is null
                    or exists (select 1 from public.contracts c
                               where c.id = p_contract_id and c.brand_id = p_brand_id))
               and (p_opportunity_id is null
                    or exists (select 1 from public.opportunities o
                               where o.id = p_opportunity_id
                                 and (o.brand_id = p_brand_id
                                      or (o.brand_id is null and o.account_manager_id = me.id))))
             when p_opportunity_id is not null then
               exists (select 1 from public.opportunities o
                       where o.id = p_opportunity_id and o.account_manager_id = me.id)
               and (p_contract_id is null
                    or exists (select 1 from public.contracts c
                               where c.id = p_contract_id and c.opportunity_id = p_opportunity_id))
             else false
           end
    from private.me() me), false);
$$;
comment on function public.can_edit_sow_for(uuid, uuid, uuid) is
  'The AM of the brand, or of the opportunity before the brand exists; brand, opportunity and contract must agree.';

create or replace function public.can_edit_sow(p_sow_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_edit_sow_for(s.brand_id, s.opportunity_id, s.contract_id)
    from public.sows s where s.id = p_sow_id), false);
$$;
comment on function public.can_edit_sow(uuid) is 'The SOW''s AM (see can_edit_sow_for).';

-- SOW line writes (§3 SOW, TL S W; sow_items filled by am, tl): the SOW's AM, or a Team Lead who sees
-- the SOW and whose department owns the line or delivers its service. Column-based for WITH CHECK.
create or replace function public.can_edit_sow_line(p_sow_id uuid, p_service_id uuid, p_owner_department_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_edit_sow(p_sow_id)
        or (me.role = 'team_lead'
            and public.can_see_sow(p_sow_id)
            and (p_owner_department_id = any (public.my_department_ids())
                 or exists (select 1 from public.services sv
                            where sv.id = p_service_id and sv.department_id = any (public.my_department_ids()))))
    from private.me() me), false);
$$;
comment on function public.can_edit_sow_line(uuid, uuid, uuid) is
  'The SOW''s AM, or a Team Lead whose department owns the line or delivers its service.';

create or replace function public.can_edit_sow_item(p_sow_item_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_edit_sow_line(si.sow_id, si.service_id, si.owner_department_id)
    from public.sow_items si where si.id = p_sow_item_id), false);
$$;
comment on function public.can_edit_sow_item(uuid) is 'can_edit_sow_line for an existing SOW line.';

-- A monthly deliverable row as written (round 2, security M1): I may edit its SOW line, and its brand_id
-- is the brand of that line's SOW, so an edit cannot move the row to another brand.
create or replace function public.can_edit_deliverable(p_sow_item_id uuid, p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_edit_sow_item(si.id) and s.brand_id = p_brand_id
    from public.sow_items si
    join public.sows s on s.id = si.sow_id
    where si.id = p_sow_item_id), false);
$$;
comment on function public.can_edit_deliverable(uuid, uuid) is
  'can_edit_sow_item, and brand_id is the brand of the line''s SOW (monthly_deliverables WITH CHECK).';

-- ---- billing ------------------------------------------------------------------------------------------

create or replace function public.can_see_invoice(p_invoice_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_brand_fees(i.brand_id) from public.invoices i where i.id = p_invoice_id), false);
$$;
comment on function public.can_see_invoice(uuid) is
  'docs/04 §3 Invoices and payments R: Founder, Business Head, Head of Sales, Finance, the brand''s AM.';

-- Payments against an invoice (§3 Invoices and payments W): Finance, and the AM of the invoice's brand.
create or replace function public.can_edit_invoice(p_invoice_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'finance' or public.manages_brand(i.brand_id)
    from public.invoices i, private.me() me
    where i.id = p_invoice_id), false);
$$;
comment on function public.can_edit_invoice(uuid) is
  'docs/04 §3 Invoices and payments W: Finance, the brand''s AM (S W).';

-- An invoice row as written (round 2, security M1): Finance or the brand's AM, and the contract, if
-- set, belongs to the invoice's brand.
create or replace function public.can_edit_invoice_for(p_brand_id uuid, p_contract_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select exists (select 1 from public.brands b where b.id = p_brand_id)
       and (me.role = 'finance' or public.manages_brand(p_brand_id))
       and (p_contract_id is null
            or exists (select 1 from public.contracts c where c.id = p_contract_id and c.brand_id = p_brand_id))
    from private.me() me), false);
$$;
comment on function public.can_edit_invoice_for(uuid, uuid) is
  'Finance or the brand''s AM, and the contract (if any) is the brand''s (invoices WITH CHECK).';

-- ---- grants on the helpers ----------------------------------------------------------------------------
-- Building blocks in private run only inside the public definer helpers (as their owner): no grant.
revoke all on function private.today(), private.me(), private.department_ids(boolean), private.unit_ids(boolean)
  from public, anon, authenticated;

revoke all on function
  public.my_department_ids(), public.my_unit_ids(), public.delegated_to_me(uuid, text),
  public.can_see_person(uuid), public.manages_brand(uuid), public.can_see_brand_row(uuid, uuid), public.can_see_brand(uuid),
  public.can_edit_brand(uuid), public.can_see_brand_fees(uuid), public.can_see_brand_contacts(uuid),
  public.can_see_opportunity_row(uuid, uuid), public.can_see_opportunity(uuid), public.can_edit_opportunity(uuid),
  public.can_see_opportunity_fees(uuid),
  public.can_see_opportunity_contacts(uuid), public.can_see_proposal(uuid), public.can_edit_proposal(uuid),
  public.can_see_contract_services(uuid), public.can_see_sow_row(uuid, uuid, uuid), public.can_see_sow(uuid),
  public.can_edit_sow_for(uuid, uuid, uuid),
  public.can_edit_sow(uuid), public.can_edit_sow_line(uuid, uuid, uuid), public.can_edit_sow_item(uuid),
  public.can_edit_deliverable(uuid, uuid), public.can_see_invoice(uuid), public.can_edit_invoice(uuid),
  public.can_edit_invoice_for(uuid, uuid)
  from public, anon;

grant execute on function
  public.my_department_ids(), public.my_unit_ids(), public.delegated_to_me(uuid, text),
  public.can_see_person(uuid), public.manages_brand(uuid), public.can_see_brand_row(uuid, uuid), public.can_see_brand(uuid),
  public.can_edit_brand(uuid), public.can_see_brand_fees(uuid), public.can_see_brand_contacts(uuid),
  public.can_see_opportunity_row(uuid, uuid), public.can_see_opportunity(uuid), public.can_edit_opportunity(uuid),
  public.can_see_opportunity_fees(uuid),
  public.can_see_opportunity_contacts(uuid), public.can_see_proposal(uuid), public.can_edit_proposal(uuid),
  public.can_see_contract_services(uuid), public.can_see_sow_row(uuid, uuid, uuid), public.can_see_sow(uuid),
  public.can_edit_sow_for(uuid, uuid, uuid),
  public.can_edit_sow(uuid), public.can_edit_sow_line(uuid, uuid, uuid), public.can_edit_sow_item(uuid),
  public.can_edit_deliverable(uuid, uuid), public.can_see_invoice(uuid), public.can_edit_invoice(uuid),
  public.can_edit_invoice_for(uuid, uuid)
  to authenticated, service_role;

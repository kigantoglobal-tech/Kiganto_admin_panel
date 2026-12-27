-- P1-T07 round 2 (P1-T07 security M-1, L-1): no write grant where RLS refuses every write; and (P1-T17
-- D-1 residual, N-3) no business reach for the Portal Admin from grants, delegations or home department.
--
-- M-1. These tables are written only by definer RPCs, triggers or service jobs: every INSERT policy on the
-- first list is `with check (false)`, and every UPDATE policy on the second is `using (false)`. Today RLS
-- refuses each such write, but a single permissive policy added later (for example `for all using
-- (can_see_x)`) would open it with no grant change to review. That is why notifications lost its INSERT in
-- 20261224200000_07_hardening. Definer functions run as their owner, and the service role and postgres are
-- untouched, so nothing that works today depends on these grants. Revoking the table privilege also revokes
-- the column privileges of the same kind. anon holds no write privilege on public (01_grants), so it is
-- named only for completeness.
--
-- L-1. attachments.checked_mime is the attachment-check function's (service role). A signed-in insert keeps
-- INSERT on every other column, so the panel's upload (record_type, record_id, storage_path, name,
-- size_bytes, mime) is unchanged; UPDATE on attachments goes with M-1 (attachments_update is false). A
-- column added to attachments later is not insertable by authenticated until a migration grants it (fails
-- closed); 01_grants pins the column list.
--
-- Pinned generically in supabase/tests/rls/01_grants.test.sql: any table in public whose INSERT (or UPDATE)
-- policies are all false, or that has none, holds no INSERT (or UPDATE) privilege for authenticated or anon,
-- table or column level. A table added later with refusing policies fails there until it is revoked here.

-- ---- M-1: INSERT (22 tables) ---------------------------------------------------------------------------------
revoke insert on
  public.access_grants, public.ad_campaigns, public.ad_creatives, public.ad_metrics_daily,
  public.ad_spend_intraday, public.alert_events, public.alert_rules, public.alerts, public.client_reports,
  public.imports, public.kpi_definitions, public.kpi_measurements, public.monthly_deliverables,
  public.onboarding_items, public.opportunity_stage_history, public.person_setup_steps, public.role_profiles,
  public.seo_metrics_daily, public.settings, public.social_metrics_daily, public.sync_runs,
  public.work_sheet_rows
from authenticated, anon;

-- ---- M-1: UPDATE (11 tables) ---------------------------------------------------------------------------------
revoke update on
  public.access_grants, public.ad_metrics_daily, public.ad_spend_intraday, public.alert_events,
  public.attachments, public.kpi_measurements, public.seo_metrics_daily, public.social_metrics_daily,
  public.sync_runs, public.task_events, public.work_sheet_rows
from authenticated, anon;

-- ---- L-1: attachments INSERT on every column but checked_mime --------------------------------------------------
revoke insert on public.attachments from authenticated, anon;
grant insert (id, record_type, record_id, storage_path, name, mime, size_bytes,
              created_at, created_by, updated_at, updated_by)
  on public.attachments to authenticated;

-- ---- P1-T17 D-1 residual and N-3: the Portal Admin gets no business reach from rows ------------------------
-- docs/04 §1: the Portal Admin runs the portal and reads no business records. P1-T17 refuses grants and
-- requests for the Portal Admin and ends their grants and delegations when the role changes, but a row
-- written by the owner or the service role (a migration, a repair) still counted, and their home
-- department_id (kept from before the move) still reached that department's work (P1-T17 re-check N-3).
-- Each helper below is p1-foundation's latest definition (02c_rls_perf; delegated_to_me from 02_rls_helpers;
-- delegates_of from 15_access_requests) with only the Portal Admin exclusion added:
--   department_ids, unit_ids   none (home, grants, led or headed, delegated), so work_department_ids,
--                              work_unit_ids, my_department_ids, my_unit_ids and every can_see_* that uses
--                              them give the Portal Admin nothing;
--   can_see_brand_row          false (brand membership, grant, contract service);
--   reach_brands               none (so reach_delivery_brands too);
--   delegated_to_me            false (no cover reaches the Portal Admin);
--   delegates_of               never the Portal Admin (no approvals copies routed to them).
-- in_project_team, in_project, reach_project_teams and reach_projects already require a project role, and
-- can_see_page a Team Lead or Employee for the department branch, so they need no change.
-- Pinned in supabase/tests/rls/43_role_portal_admin.test.sql (an owner-written live grant and delegation).
set check_function_bodies = off;  -- as in 02c: auth_hooks.person_has_access is resolved at run time

create or replace function private.department_ids(p_include_home boolean) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  with me as materialized (select * from private.me() m where m.role <> 'portal_admin'),  -- P1-T07 r2: none for the Portal Admin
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
    where (select private.today()) between dl.starts_on and dl.ends_on
      and 'approvals' = any (coalesce(dl.covers, '{}'::text[]))
  )
  select coalesce(array_agg(ids.id order by ids.id) filter (where ids.id is not null), '{}'::uuid[]) from ids;
$$;

create or replace function private.unit_ids(p_include_home boolean) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  with me as materialized (select * from private.me() m where m.role <> 'portal_admin'),  -- P1-T07 r2: none for the Portal Admin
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
    where (select private.today()) between dl.starts_on and dl.ends_on
      and 'approvals' = any (coalesce(dl.covers, '{}'::text[]))
  )
  select coalesce(array_agg(ids.id order by ids.id) filter (where ids.id is not null), '{}'::uuid[]) from ids;
$$;

create or replace function public.can_see_brand_row(p_brand_id uuid, p_account_manager_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case
      when p_brand_id is null then false
      when me.role = 'portal_admin' then false  -- P1-T07 r2: no brand reach, whatever rows say
      when me.role in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance') then true
      else
        (me.role = 'account_manager' and p_account_manager_id = me.id)
        or exists (select 1 from public.brand_members m
                   where m.brand_id = p_brand_id and m.person_id = me.id
                     and (m.to_date is null or m.to_date >= (select private.today())))
        or exists (select 1 from public.access_grants g
                   where g.person_id = me.id and g.scope_type = 'brand' and g.scope_id = p_brand_id
                     and (g.expires_at is null or g.expires_at > now()))
        or exists (select 1
                   from public.contracts c
                   join public.contract_services cs on cs.contract_id = c.id
                   join public.services s on s.id = cs.service_id
                   where c.brand_id = p_brand_id
                     and c.status in ('draft', 'active', 'paused')
                     and (cs.end_on is null or cs.end_on >= (select private.today()))
                     and (s.department_id = any (private.department_ids(me.role = 'team_lead'))
                          or s.unit_id = any (private.unit_ids(me.role in ('digital_marketing_head', 'operations_head')))))
    end
    from private.me() me), false);
$$;

create or replace function private.reach_brands() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 50 as $$
  with me as materialized (select m.id, m.role from private.me() m where m.role <> 'portal_admin'),  -- P1-T07 r2
  today as materialized (select private.today() as d),
  served as materialized (
    select private.department_ids(me.role = 'team_lead') as departments,
           private.unit_ids(me.role in ('digital_marketing_head', 'operations_head')) as units
    from me
    where exists (select 1 from public.contracts)
  )
  select m.brand_id
  from public.brand_members m join me on m.person_id = me.id, today
  where m.to_date is null or m.to_date >= today.d
  union
  select g.scope_id
  from public.access_grants g join me on g.person_id = me.id
  where g.scope_type = 'brand' and (g.expires_at is null or g.expires_at > now())
  union
  select c.brand_id
  from public.contracts c
  join public.contract_services cs on cs.contract_id = c.id
  join public.services s on s.id = cs.service_id
  cross join served
  cross join today
  where c.status in ('draft', 'active', 'paused')
    and (cs.end_on is null or cs.end_on >= today.d)
    and (s.department_id = any (served.departments) or s.unit_id = any (served.units));
$$;

create or replace function public.delegated_to_me(p_person_id uuid, p_what text default null) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role <> 'portal_admin' and exists (  -- P1-T07 r2: no cover reaches the Portal Admin
      select 1 from public.delegations d
      where d.from_person_id = p_person_id and d.to_person_id = me.id
        and private.today() between d.starts_on and d.ends_on
        and (p_what is null or p_what = any (coalesce(d.covers, '{}'::text[]))))
    from private.me() me), false);
$$;

create or replace function access.delegates_of(p_person uuid, p_cover text) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct d.to_person_id order by d.to_person_id), '{}'::uuid[])
  from public.delegations d
  where p_cover is not null and d.from_person_id = p_person and d.to_person_id <> p_person
    and work.local_date(now()) between d.starts_on and d.ends_on
    and p_cover = any (coalesce(d.covers, '{}'::text[]))
    and auth_hooks.person_has_access(d.to_person_id)
    -- P1-T07 r2: never route a cover's copies to the Portal Admin (a row written by the owner included).
    and not exists (select 1 from public.people p where p.id = d.to_person_id and p.role = 'portal_admin');
$$;

reset check_function_bodies;

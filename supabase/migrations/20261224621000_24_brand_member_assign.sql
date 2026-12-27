-- P1-T24 round 1b: the leads and heads assign people to brands in their own area (user decision
-- 2026-12-24, second message; docs/04 §3 note 4). An ACCESS CHANGE: it widens brand_members writes only.
--
-- The decision, for brand_members only (brands writes are not widened for anyone):
--   Founder, Business Head       full rights, as before (can_edit_brand);
--   Head of Sales, Account Mgr   as before (can_edit_brand: the AM for the brands it manages);
--   Operations Head, DMH         assign people to brands in the units they head or oversee;
--   Team Lead                    assign its own department's people to brands with a service of its
--                                department.
-- They never create or edit brands. In the panel and by uploading brand_members.csv (import_rows writes
-- every row as the uploader, so the same policy judges it). No delete policy (G-02): an assignment is
-- ended by setting to_date.
--
-- The scope, decided from the row's own columns (brand_id, person_id, department_id, role_on_brand):
--   Operations Head, DMH  the brand has a live contract line (contract draft, active or paused; line not
--                         ended) whose service's unit is one of private.unit_ids(true): the home unit,
--                         units headed, granted (access_grants unit) or delegated (approvals cover), the
--                         same unit reach as can_see_brand_row; the person's unit is one of them; the
--                         membership's department, if any, belongs to one of them;
--   Team Lead             the brand has a live contract line whose service's department is one of
--                         private.department_ids(true): the home department, departments led, granted or
--                         delegated, the same department reach as can_see_brand_row; the person's
--                         department is one of them; the membership names one of them;
--   all three             role_on_brand is not account_manager (a brand's AM is the Head of Sales's or
--                         the Business Head's to name, brands.account_manager_id; safe default).
-- Anything else is refused: a person outside the area, a brand outside it, or a department outside it.
-- An update must find the stored row in scope (using) and leave it in scope (with check), so a scoped
-- writer can end an assignment in its area (to_date) but cannot move one into or out of it.
--
-- public.can_edit_brand_members is a new policy helper (security definer, stable, search_path = public,
-- pg_temp, like the P1-T03 helpers: private.unit_ids and private.department_ids run only inside them).
-- The two policies are re-written with it; brand_members_select, every other policy, every grant and
-- every guard are unchanged. Pinned in supabase/tests/imports/brand_uploads.test.sql (section D).

create or replace function public.can_edit_brand_members(p_brand_id uuid, p_person_id uuid,
                                                         p_department_id uuid, p_role_on_brand public.member_role)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case
      when p_brand_id is null or p_person_id is null then false
      when public.can_edit_brand(p_brand_id) then true
      when p_role_on_brand is not distinct from 'account_manager'::public.member_role then false
      when me.role in ('digital_marketing_head', 'operations_head') then
        exists (select 1
                from public.contracts c
                join public.contract_services cs on cs.contract_id = c.id
                join public.services s on s.id = cs.service_id
                where c.brand_id = p_brand_id
                  and c.status in ('draft', 'active', 'paused')
                  and (cs.end_on is null or cs.end_on >= (select private.today()))
                  and s.unit_id = any (scope.units))
        and exists (select 1 from public.people p
                    where p.id = p_person_id and p.unit_id = any (scope.units))
        and (p_department_id is null
             or exists (select 1 from public.departments d
                        where d.id = p_department_id and d.unit_id = any (scope.units)))
      when me.role = 'team_lead' then
        p_department_id is not null and p_department_id = any (scope.departments)
        and exists (select 1
                    from public.contracts c
                    join public.contract_services cs on cs.contract_id = c.id
                    join public.services s on s.id = cs.service_id
                    where c.brand_id = p_brand_id
                      and c.status in ('draft', 'active', 'paused')
                      and (cs.end_on is null or cs.end_on >= (select private.today()))
                      and s.department_id = any (scope.departments))
        and exists (select 1 from public.people p
                    where p.id = p_person_id and p.department_id = any (scope.departments))
      else false
    end
    from private.me() me
    cross join lateral (
      select case when me.role in ('digital_marketing_head', 'operations_head') then private.unit_ids(true)
                  else '{}'::uuid[] end as units,
             case when me.role = 'team_lead' then private.department_ids(true)
                  else '{}'::uuid[] end as departments) scope), false);
$$;
comment on function public.can_edit_brand_members(uuid, uuid, uuid, public.member_role) is
  'P1-T24 (user decision 2026-12-24): who writes this brand_members row: can_edit_brand (Founder, Business Head, Head of Sales, the brand''s AM); the Operations Head and the DMH for a person and brand in the units they head or oversee; the Team Lead for its department''s people on brands with a service of its department; never as account_manager for the three scoped roles.';
revoke all on function public.can_edit_brand_members(uuid, uuid, uuid, public.member_role) from public, anon;
grant execute on function public.can_edit_brand_members(uuid, uuid, uuid, public.member_role) to authenticated;

alter policy brand_members_insert on public.brand_members
  with check ((select public.can_edit_brand_members(brand_id, person_id, department_id, role_on_brand)));
alter policy brand_members_update on public.brand_members
  using ((select public.can_edit_brand_members(brand_id, person_id, department_id, role_on_brand)))
  with check ((select public.can_edit_brand_members(brand_id, person_id, department_id, role_on_brand)));

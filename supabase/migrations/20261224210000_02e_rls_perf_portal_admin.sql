-- P1-T04q round 3: the set-form readers (02d Section C) follow P1-T07's Portal Admin exclusion.
--
-- P1-T07's 20261224203000_07_write_grants (P1-T17 D-1 residual, N-3) redefined four reach rules so that the
-- Portal Admin reaches no business record through rows written past the panel (an owner-written grant or
-- delegation) or through a home department:
--   private.department_ids, private.unit_ids   empty for the Portal Admin (home, granted, led or headed,
--                                               delegated);
--   public.can_see_brand_row                    false for the Portal Admin;
--   private.reach_brands                        empty for the Portal Admin (so reach_delivery_brands and,
--                                               through can_see_brand, delivery_brand too).
-- 02d's private.readers_of inverts these rules by hand (department_holders, unit_holders,
-- brand_reach_holders, and the holders built on them: work_department_holders, work_unit_holders,
-- delivery_holders), and those copies still counted the Portal Admin. The readers list (threads.record_readers:
-- mention and owner pickers, promote's leak check) could therefore name a Portal Admin that person_sees
-- refuses. Visibility itself never widened: the policies and notify use the real rules.
--
-- This file sorts after P1-T07's migrations (02d cannot be edited: they run after it). Each of the three
-- base holders keeps 02d's body text unchanged, wrapped so that its result never contains a Portal Admin,
-- which is the one change P1-T07 made to the rules they invert ("me ... where m.role <> 'portal_admin'",
-- "when me.role = 'portal_admin' then false"). The holders built on them follow without a change.
-- Not mirrored, because no copy uses them: P1-T07's public.delegated_to_me (back to the raw predicate in
-- 20261224204000_07_delegation_split), access.delegates_of, public.can_decide_access_request and the
-- alerts_update policy. private.readable_record_ids needs no change: it calls the private.reach_* sets and
-- copies the select policies of tasks, brands and projects, none of which P1-T07 changed in text.
-- Held by supabase/tests/rls/90_perf.test.sql section 5 (an owner-written Portal Admin grant on each scope,
-- an approvals cover and a home department: the same readers as person_sees) and the md5 pin (#52).
-- Signature, owner, volatility, security, search_path and grants are unchanged (create or replace keeps
-- the owner-only execute of 02d Section F; it is restated below).

set check_function_bodies = off;  -- auth_hooks.person_has_access is resolved at run time, as in 02d

create or replace function private.department_holders(p_department uuid) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
  select h.id from (
    select p.id from public.people p
    where p.role = 'team_lead' and p.department_id = p_department                       -- home (team leads)
    union
    select g.person_id from public.access_grants g
    where g.scope_type = 'department' and g.scope_id = p_department
      and (g.expires_at is null or g.expires_at > now())                                  -- granted
    union
    select lead.id from public.departments d
    join public.people lead on lead.id = d.lead_person_id and lead.role = 'team_lead'
    where d.id = p_department                                                             -- led
    union
    select dl.to_person_id from public.departments d
    join public.people lead on lead.id = d.lead_person_id
                           and lead.role = 'team_lead' and auth_hooks.person_has_access(lead.id)
    join public.delegations dl on dl.from_person_id = lead.id
    where d.id = p_department
      and (select private.today()) between dl.starts_on and dl.ends_on
      and 'approvals' = any (coalesce(dl.covers, '{}'::text[]))                         -- delegated
  ) h (id)
  join public.people x on x.id = h.id and x.role <> 'portal_admin';  -- P1-T07 r2 mirror (department_ids): never the Portal Admin
$$;

create or replace function private.unit_holders(p_unit uuid, p_home_roles public.app_role[]) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
  select h.id from (
    select p.id from public.people p
    where p.role = any (p_home_roles) and p.unit_id = p_unit                              -- home
    union
    select g.person_id from public.access_grants g
    where g.scope_type = 'unit' and g.scope_id = p_unit
      and (g.expires_at is null or g.expires_at > now())                                  -- granted
    union
    select head.id from public.business_units u
    join public.people head on head.id = u.head_person_id
                           and head.role in ('digital_marketing_head', 'operations_head')
    where u.id = p_unit                                                                   -- headed
    union
    select dl.to_person_id from public.business_units u
    join public.people head on head.id = u.head_person_id
                           and head.role in ('digital_marketing_head', 'operations_head')
                           and auth_hooks.person_has_access(head.id)
    join public.delegations dl on dl.from_person_id = head.id
    where u.id = p_unit
      and (select private.today()) between dl.starts_on and dl.ends_on
      and 'approvals' = any (coalesce(dl.covers, '{}'::text[]))                         -- delegated
  ) h (id)
  join public.people x on x.id = h.id and x.role <> 'portal_admin';  -- P1-T07 r2 mirror (unit_ids): never the Portal Admin
$$;

create or replace function private.brand_reach_holders(p_brand uuid) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
  select h.id from (
    with today as materialized (select private.today() as d)
    select m.person_id from public.brand_members m, today
    where m.brand_id = p_brand and (m.to_date is null or m.to_date >= today.d)
    union
    select g.person_id from public.access_grants g
    where g.scope_type = 'brand' and g.scope_id = p_brand and (g.expires_at is null or g.expires_at > now())
    union
    select h.id
    from public.contracts c
    join public.contract_services cs on cs.contract_id = c.id
    join public.services s on s.id = cs.service_id
    cross join today
    cross join lateral (
      select dh.id from private.department_holders(s.department_id) dh (id) where s.department_id is not null
      union
      select uh.id from private.unit_holders(s.unit_id, '{digital_marketing_head,operations_head}'::public.app_role[]) uh (id)
      where s.unit_id is not null) h
    where c.brand_id = p_brand
      and c.status in ('draft', 'active', 'paused')
      and (cs.end_on is null or cs.end_on >= today.d)
  ) h (id)
  join public.people x on x.id = h.id and x.role <> 'portal_admin';  -- P1-T07 r2 mirror (reach_brands and can_see_brand_row): never the Portal Admin
$$;

reset check_function_bodies;

revoke all on function private.department_holders(uuid), private.unit_holders(uuid, public.app_role[]),
  private.brand_reach_holders(uuid)
  from public, anon, authenticated;

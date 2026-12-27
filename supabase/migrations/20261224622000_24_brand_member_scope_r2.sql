-- P1-T24 round 2: the scoped brand_members writers, narrowed (security H-1, M-1, L-1; QA D2, D3;
-- architect decisions 2026-12-24). Replaces the scope of 20261224621000 (it stays applied; this one
-- re-defines public.can_edit_brand_members and adds one message trigger). Docs/04 §3 note 4.
--
-- Who writes a brand_members row (insert with check, update using and with check):
--   can_edit_brand writers   the Founder, the Business Head, the Head of Sales, the brand's AM: as before.
--                            Asked FIRST (QA D2), so a blank person_id reaches the NOT NULL constraint and
--                            the importer says "is required" again.
--   DMH, Operations Head     scope = the units it heads (business_units.head_person_id) plus its home unit
--                            unless that is management (L-1: the Operations Head's home is management);
--   Team Lead                scope = its home department plus the departments it leads
--                            (departments.lead_person_id);
--   all three                never themselves (H-1); never the Founder or the Business Head as the person;
--                            never role_on_brand account_manager; the person and a live contract line of
--                            the brand (contract draft, active or paused; line not ended) are in the SAME
--                            unit (DMH, Operations Head) or the SAME department (Team Lead) of the scope;
--                            for the Team Lead the row's department is that department; for the DMH and
--                            the Operations Head a department, if named, belongs to that unit.
--   Scope never reads access_grants or delegations (M-1): a read grant or a stand-in turn never lets a
--   head staff people, so reach written by these roles cannot outlive a grant or a delegation.
--
-- Contracts come first (QA D3, accepted): the scoped roles can assign only once a contract with a service
-- of their unit or department exists; at go-live the Business Head loads brand_members.csv. A BEFORE
-- trigger gives that refusal plain words. It refuses only rows the policy refuses too (no live line of the
-- caller's scope on the brand means can_edit_brand_members is false), so it narrows nothing and widens
-- nothing; it runs only for statements judged by RLS (current_user authenticated), so definer flows such as
-- the New joiner panel's approvals are untouched. It answers the same for a hidden brand id as for one
-- that does not exist (a brand with a live line of the caller's scope is always visible to it), so it is
-- no oracle. Not a guard_ trigger: it decides nothing RLS does not (the guard_ pins are unchanged).

-- The caller's own scope: home or led only. Definer; runs only inside the helpers below.
create or replace function private.brand_member_scope()
  returns table (units uuid[], departments uuid[])
  language sql stable security definer set search_path = public, pg_temp as $$
  select
    case when me.role in ('digital_marketing_head', 'operations_head') then
      coalesce((select array_agg(x.id order by x.id) from (
                  select u.id from public.business_units u where u.head_person_id = me.id
                  union
                  select u.id from public.business_units u where u.id = me.unit_id and u.code <> 'management') x),
               '{}'::uuid[])
    else '{}'::uuid[] end,
    case when me.role = 'team_lead' then
      coalesce((select array_agg(x.id order by x.id) from (
                  select me.department_id as id where me.department_id is not null
                  union
                  select d.id from public.departments d where d.lead_person_id = me.id) x),
               '{}'::uuid[])
    else '{}'::uuid[] end
  from private.me() me;
$$;
comment on function private.brand_member_scope() is
  'P1-T24 round 2: the units (DMH, Operations Head: headed, plus home unless management) or departments (Team Lead: home plus led) in which the caller may assign people to brands. Never grants or delegations.';
revoke all on function private.brand_member_scope() from public, anon, authenticated;

-- Does the brand have a live contract line of the caller's scope? Used by the message trigger.
create or replace function private.brand_member_line_in_scope(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select exists (select 1
                   from public.contracts c
                   join public.contract_services cs on cs.contract_id = c.id
                   join public.services s on s.id = cs.service_id
                   where c.brand_id = p_brand_id
                     and c.status in ('draft', 'active', 'paused')
                     and (cs.end_on is null or cs.end_on >= (select private.today()))
                     and (s.unit_id = any (sc.units) or s.department_id = any (sc.departments)))
    from private.brand_member_scope() sc), false);
$$;
comment on function private.brand_member_line_in_scope(uuid) is
  'P1-T24 round 2: true when the brand has a live contract line (contract draft, active or paused; line not ended) of the caller''s brand_member_scope.';
revoke all on function private.brand_member_line_in_scope(uuid) from public, anon;
grant execute on function private.brand_member_line_in_scope(uuid) to authenticated;

create or replace function public.can_edit_brand_members(p_brand_id uuid, p_person_id uuid,
                                                         p_department_id uuid, p_role_on_brand public.member_role)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case
      when p_brand_id is null then false
      when public.can_edit_brand(p_brand_id) then true
      when p_person_id is null then false
      when me.role not in ('digital_marketing_head', 'operations_head', 'team_lead') then false
      when p_person_id = me.id then false
      when p_role_on_brand is not distinct from 'account_manager'::public.member_role then false
      when exists (select 1 from public.people x
                   where x.id = p_person_id and x.role in ('founder', 'business_head')) then false
      when me.role in ('digital_marketing_head', 'operations_head') then
        exists (select 1
                from public.people p
                join public.services s on s.unit_id = p.unit_id
                join public.contract_services cs on cs.service_id = s.id
                join public.contracts c on c.id = cs.contract_id
                where p.id = p_person_id
                  and p.unit_id = any (sc.units)
                  and c.brand_id = p_brand_id
                  and c.status in ('draft', 'active', 'paused')
                  and (cs.end_on is null or cs.end_on >= (select private.today()))
                  and (p_department_id is null
                       or exists (select 1 from public.departments d
                                  where d.id = p_department_id and d.unit_id = p.unit_id)))
      else  -- team_lead
        exists (select 1
                from public.people p
                join public.services s on s.department_id = p.department_id
                join public.contract_services cs on cs.service_id = s.id
                join public.contracts c on c.id = cs.contract_id
                where p.id = p_person_id
                  and p.department_id = any (sc.departments)
                  and p_department_id = p.department_id
                  and c.brand_id = p_brand_id
                  and c.status in ('draft', 'active', 'paused')
                  and (cs.end_on is null or cs.end_on >= (select private.today())))
    end
    from private.me() me
    cross join private.brand_member_scope() sc), false);
$$;
comment on function public.can_edit_brand_members(uuid, uuid, uuid, public.member_role) is
  'P1-T24 (user decision 2026-12-24; round 2): who writes this brand_members row: can_edit_brand (Founder, Business Head, Head of Sales, the brand''s AM); the DMH and the Operations Head for a person of a unit they head (or their home unit, never management) on a brand with a live contract line of that same unit; the Team Lead for a person of its home or led department, for that department, on a brand with a live line of it. Never themselves, never the Founder or Business Head, never as account_manager; never through grants or delegations.';
revoke all on function public.can_edit_brand_members(uuid, uuid, uuid, public.member_role) from public, anon;
grant execute on function public.can_edit_brand_members(uuid, uuid, uuid, public.member_role) to authenticated;

-- The plain-words refusal (QA D3). Invoker: it acts only for statements RLS judges.
create or replace function private.brand_members_scope_message() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' or new.brand_id is null then
    return new;
  end if;
  if public.my_role()::text not in ('digital_marketing_head', 'operations_head', 'team_lead') then
    return new;
  end if;
  if public.can_edit_brand(new.brand_id) then
    return new;
  end if;
  if not private.brand_member_line_in_scope(new.brand_id) then
    raise exception using errcode = '42501',
      message = 'No live contract line of your unit or department on this brand yet. Ask the Business Head to add this person, or add the contract first.';
  end if;
  return new;
end;
$$;
comment on function private.brand_members_scope_message() is
  'P1-T24 round 2 (QA D3): for the DMH, Operations Head and Team Lead, says in plain words that a brand needs a live contract line of their unit or department first. Refuses only rows the brand_members policies refuse too.';
revoke all on function private.brand_members_scope_message() from public, anon, authenticated;

drop trigger if exists brand_members_scope_message on public.brand_members;
create trigger brand_members_scope_message before insert or update on public.brand_members
  for each row execute function private.brand_members_scope_message();

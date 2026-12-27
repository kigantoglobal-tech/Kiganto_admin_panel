-- P5 Operations Head (user decision, 27 Dec 2026, answer to Q-35): the role oversees all four units that work for clients (Agency,
-- Studio, AI Studio, Tech). Nobody adds a grant for it any more; the Digital Marketing Head keeps the Agency as before.
--
--   * For every active unit that works for clients the role gives what a row in access_grants for that unit gives an Operations
--     Head, in the same two places: private.unit_ids (what the caller reaches: the read sets, the functions per row and the write
--     rules all ask it) and private.unit_holders (who reaches a record: mentions, reviewers, alerts). Nothing else asks for unit
--     grants but the KPIs of the role (kpi.overseers), so nothing else is opened.
--   * Management and Shared functions (Sales, HR, Talent, Finance, Account management) are not among them. Their tasks,
--     summaries and scorecards stay closed to the role unless the Founder or the Business Head gives one, as before.
--   * Rows in access_grants keep working. What an Operations Head passes on to whoever covers for them does not change: only
--     the units they head, never granted ones and not these.
create function pg_temp.patch_ops_units(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
  v_old text := replace(p_old, chr(13), '');
begin
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'P5 Operations Head: "%" was not found once in %', v_old, p_fn;
  end if;
  execute replace(v_def, v_old, replace(p_new, chr(13), ''));
end $$;

create function private.works_for_clients(p_unit_code text) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select p_unit_code not in ('management', 'shared');
$$;
comment on function private.works_for_clients(text) is
  'P5 Operations Head: a unit that delivers work to clients: every one but Management and Shared functions.';

create function private.operations_unit_ids() returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(u.id order by u.id), '{}'::uuid[])
  from public.business_units u where coalesce(u.active, true) and private.works_for_clients(u.code);
$$;
comment on function private.operations_unit_ids() is
  'P5 Operations Head (Q-35): the units the role oversees without a grant. The same for every caller; private.unit_ids and private.unit_holders ask who is one.';

revoke all on function private.works_for_clients(text), private.operations_unit_ids() from public, anon, authenticated, service_role;
grant execute on function private.works_for_clients(text), private.operations_unit_ids() to authenticated, service_role;

do $$
begin
  perform pg_temp.patch_ops_units('private.unit_ids(boolean)'::regprocedure, '    select me.unit_id from me where p_include_home
    union
', '    select me.unit_id from me where p_include_home
    union
    select unnest(private.operations_unit_ids()) from me where me.role = ''operations_head''  -- by role (Q-35)
    union
');
  perform pg_temp.patch_ops_units('private.unit_holders(uuid,public.app_role[])'::regprocedure, '    union
    select g.person_id from public.access_grants g
', '    union
    select p.id from public.people p
    where p.role = ''operations_head'' and p_unit = any (private.operations_unit_ids())     -- by role (Q-35)
    union
    select g.person_id from public.access_grants g
');
  -- The scorecard of an Operations Head: the units that were in use at the end of the period.
  perform pg_temp.patch_ops_units('kpi.overseers(date,date)'::regprocedure, '    union
    select p.id, ''unit'', u.id
', '    union
    select p.id, ''unit'', u.id
    from kpi.people_of(''operations_head'', p_from, p_to) p(id) cross join public.business_units u
    where private.works_for_clients(u.code)
      and coalesce(kpi.was(''business_units'', u.id, ''active'', kpi.day_end(p_to), u.active::text)::boolean, true)
    union
    select p.id, ''unit'', u.id
');
  -- What is left to give is outside these units.
  perform pg_temp.patch_ops_units('public.grant_remit(uuid,public.scope_type,uuid,text)'::regprocedure, '  if exists (select 1 from public.access_grants g
', '  if coalesce((select d.unit_id from public.departments d where p_scope_type = ''department'' and d.id = p_scope_id), p_scope_id)
     = any (private.operations_unit_ids()) then
    raise exception using errcode = ''22023'', message = ''The role gives this already: an Operations Head oversees every unit that works for clients'';
  end if;
  if exists (select 1 from public.access_grants g
');
end $$;

comment on table public.access_grants is
  'Extra reach beyond a role''s default, e.g. an employee added to a brand. An Operations Head needs none for the units that work for clients.';

-- The role profile (spec/spec.py, supabase/seed/reference.sql): no joiner item about granting units, and a step that says what is so.
update public.role_profiles r
set joiner_items = coalesce((select jsonb_agg(x.v order by x.n) from jsonb_array_elements(r.joiner_items) with ordinality x (v, n)
                             where x.v ->> 'item' <> 'Grant the units and departments to oversee'), '[]'::jsonb),
    get_started_steps = (select jsonb_agg(case when x.v ->> 'code' = 'remit' then x.v || '{"label": "See which units you oversee"}'::jsonb else x.v end order by x.n)
                         from jsonb_array_elements(r.get_started_steps) with ordinality x (v, n))
where r.role = 'operations_head';
-- Whoever has them open already: the item is done, because the role gives it.
update public.employee_onboarding_items i set done_at = now()
from public.people p
where p.id = i.person_id and p.role = 'operations_head' and i.done_at is null and i.item = 'Grant the units and departments to oversee';
update public.person_setup_steps s set label = 'See which units you oversee'
where s.step_code = 'remit' and s.done_at is null and s.label = 'Confirm the units and departments you oversee';

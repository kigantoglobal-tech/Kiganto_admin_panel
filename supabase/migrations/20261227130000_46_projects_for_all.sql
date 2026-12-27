-- P5 Projects (audit S-6, A-6, L-3; answer to Q-33): every department that delivers work adds and changes its projects in the
-- panel, not only AI and Tech. No policy changes and nobody's rights are widened: projects_insert, projects_update,
-- milestones_insert and project_members_insert decide as before.
--
--   A. What P4-T08 checked on AI and Tech projects only now holds for all: a name, no secrets in the text, a reason for amber
--      and red, an end on or after the start, an owner who delivers projects. The proposal, its steps and the documentation
--      stay AI and Tech's.
--   B. What the New project form offers: the departments and brands the caller may write a project for.
--   C. public.create_project: the project and its steps in one go, as the caller.
--   D. settings.project_steps (the five steps; the seed holds them) has its limits on /admin/settings.
create function pg_temp.patch_projects_for_all(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
  v_old text := replace(p_old, chr(13), '');
begin
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'P5 Projects: "%" was not found once in %', v_old, p_fn;
  end if;
  execute replace(v_def, v_old, replace(p_new, chr(13), ''));
end $$;

-- ---- A ----------------------------------------------------------------------------------------------
do $$
begin
  perform pg_temp.patch_projects_for_all('private.tech_projects_flow()'::regprocedure, '    end if;
    return new;
  end if;

  if tg_op = ''INSERT'' and new.status not in (''proposal_drafting'', ''planning'') then
', '    end if;
  elsif tg_op = ''INSERT'' and new.status not in (''proposal_drafting'', ''planning'') then
');
  -- Only when a date changes: a loaded project with its dates the wrong way round can still move.
  perform pg_temp.patch_projects_for_all('private.tech_projects_flow()'::regprocedure, '  if new.target_end_on < new.start_on then
', '  if new.target_end_on < new.start_on
     and (tg_op = ''INSERT'' or (new.start_on, new.target_end_on) is distinct from (old.start_on, old.target_end_on)) then
');
  perform pg_temp.patch_projects_for_all('private.tech_projects_flow()'::regprocedure, '  if tg_op = ''INSERT'' then
    return new;
  end if;

  -- docs_complete', '  if tg_op = ''INSERT'' or not private.is_tech_unit(new.unit_id) then
    return new;
  end if;

  -- docs_complete');
end $$;
comment on function private.tech_projects_flow() is
  'P4-T08 BEFORE INSERT OR UPDATE on projects: code for all; for signed-in callers the name, the text, a reason for amber and red, the dates and the owner (every project since P5 Projects), and for AI and Tech units the steps, the internal approval and docs_complete by the lead side (docs/02 F8, F26).';

-- ---- B ----------------------------------------------------------------------------------------------
create function public.new_project_departments()
  returns table (department_id uuid, department_code text, department_name text, is_tech boolean, needs_brand boolean)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select d.id, d.code, d.name, private.is_tech_unit(d.unit_id), not w.without_brand
  from public.departments d
  join public.business_units u on u.id = d.unit_id
  cross join lateral (select public.can_write_project(null, d.unit_id, d.id, null) as without_brand) w
  where coalesce(d.active, true) and coalesce(u.active, true) and private.works_for_clients(u.code)
    and (w.without_brand
         or exists (select 1 from public.brands b where b.status <> 'churned' and public.manages_brand(b.id)))
  order by u.sort, d.name;
$$;
comment on function public.new_project_departments() is
  'P5 Projects: the departments that deliver work and for which the caller may add a project; needs_brand: only for a brand they manage. For the form; projects_insert decides.';

create function public.new_project_brands() returns table (brand_id uuid, brand_name text)
  language sql stable security invoker set search_path = public, pg_temp as $$
  -- The brand rule of can_write_project does not depend on which of these departments it is, so one is asked.
  with one as (
    select d.id, d.unit_id
    from public.new_project_departments() n join public.departments d on d.id = n.department_id
    order by n.needs_brand, d.id limit 1
  )
  select b.id, b.name from one cross join public.brands b
  where b.status <> 'churned' and public.can_write_project(null, one.unit_id, one.id, b.id)
  order by b.name, b.id;
$$;
comment on function public.new_project_brands() is
  'P5 Projects: the brands the caller may add a project for. For the form; projects_insert decides.';

-- ---- C ----------------------------------------------------------------------------------------------
-- As the caller (security invoker): the policies and triggers of projects and milestones decide. One statement of the caller,
-- so a step that is refused takes the project with it.
create function public.create_project(p_project jsonb, p_steps jsonb default '[]') returns text
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  v_department public.departments;
  v_id uuid;
  v_code text;
  s record;
begin
  select * into v_department from public.departments d where d.code = p_project ->> 'department';
  if v_department.id is null then
    raise exception using errcode = '22023', message = 'projects.department_id: choose a department';
  end if;
  if jsonb_typeof(p_steps) is distinct from 'array' or jsonb_array_length(p_steps) > 20 then
    raise exception using errcode = '22023', message = 'projects: the steps are a list of at most 20';
  end if;
  insert into public.projects (code, unit_id, department_id, brand_id, name, kind, owner_id, status, start_on, target_end_on, description)
  values ('', v_department.unit_id, v_department.id, (p_project ->> 'brand_id')::uuid, p_project ->> 'name',
          (p_project ->> 'kind')::public.project_kind, (p_project ->> 'owner_id')::uuid,
          coalesce((p_project ->> 'status')::public.project_status, 'planning'),
          (p_project ->> 'start_on')::date, (p_project ->> 'target_end_on')::date, p_project ->> 'description')
  returning id, code into v_id, v_code;
  for s in select e.v, e.n from jsonb_array_elements(p_steps) with ordinality e(v, n) order by e.n loop
    -- created_at by the clock, not the transaction: two steps due on one day keep their order.
    insert into public.milestones (project_id, name, due_on, created_at)
    values (v_id, s.v ->> 'name', (s.v ->> 'due_on')::date, clock_timestamp());
  end loop;
  return v_code;
end $$;
comment on function public.create_project(jsonb, jsonb) is
  'P5 Projects (Q-33): adds a project with its first milestones, or neither, as the caller; returns its code. p_project: department (code), brand_id, name, kind, owner_id, status, start_on, target_end_on, description. p_steps: [{name, due_on}].';

revoke all on function public.new_project_departments(), public.new_project_brands(), public.create_project(jsonb, jsonb)
  from public, anon;
grant execute on function public.new_project_departments(), public.new_project_brands(), public.create_project(jsonb, jsonb)
  to authenticated;

-- ---- D ----------------------------------------------------------------------------------------------
do $$
begin
  perform pg_temp.patch_projects_for_all('private.setting_rule(text)'::regprocedure, '    when ''review_sla_working_days'' then',
    '    when ''project_steps'' then ''{"type": "list", "max": 10, "item": {"type": "text", "max": 80}}''
    when ''review_sla_working_days'' then');
  -- A list whose rule names no unique part had "two entries the same" whatever was in it; this is the first such list.
  perform pg_temp.patch_projects_for_all('private.setting_problem(jsonb, jsonb, jsonb, text)'::regprocedure,
    '      if (select count(*) > count(distinct e ->> (p_rule ->> ''unique''))',
    '      if p_rule ? ''unique'' and (select count(*) > count(distinct e ->> (p_rule ->> ''unique''))');
end $$;

-- P1-T04p: access check performance (read side). Who sees what does not change.
--
-- Where the time went (orchestration/reports/P1-T04p-build.md §1). Every RLS helper is a SECURITY
-- DEFINER function with its own search_path, so Postgres never inlines it: each call is a separate
-- query, and a policy that calls a helper per row pays the whole chain per row.
--   1. current_person_id() per scanned row. private.me() and my_role() filter people with
--      `p.id = public.current_person_id()`. Once the tables have statistics, people (14 rows) is read by
--      a sequential scan and that filter runs once per people row, so every private.me() costs 14
--      current_person_id() calls, and each of those an auth_hooks.person_has_access() (IST date maths).
--      One Account Manager read of the 40 seeded tasks made 18,412 current_person_id() and 19,462
--      person_has_access() calls (3.9 s).
--   2. private.work_department_ids() called private.work_unit_ids() once per departments row
--      (`d.unit_id = any (private.work_unit_ids())`), and work_unit_ids() calls unit_ids() and me().
--   3. Row-by-row policies on large tables: tasks_select and brands_select ran the whole reach chain
--      (line, work departments, delivery brands, projects) for every row, though none of it depends on
--      the row. 4,000 brands and 1,000 tasks hidden from the AM: 11.8 s for one search.
--
-- What this migration does:
--   A. Per-statement caller values inside the helper bodies (the Supabase initplan pattern):
--      `(select public.current_person_id())`, `(select private.work_unit_ids())`,
--      `(select private.today())`. A STABLE function returns the same value for the whole statement, so
--      computing it once changes no answer. Bodies are otherwise unchanged; signatures, owners,
--      grants, volatility, SECURITY DEFINER and search_path stay as they were (CREATE OR REPLACE keeps
--      them; the shape tests pin them).
--   B. Set-based reach, computed once per statement: private.reach_* return the caller's own reach as
--      a set of ids (line people, work departments, work units, delivery brands, brand reach, project
--      teams and projects). The select policies of tasks, brands, projects and opportunities, and the
--      audit_log policy, test the row's own columns against those sets (hashed subplans) and against
--      `(select my_role())` / `(select current_person_id())` (initplans). Each policy is the same
--      boolean as the row helper it replaces, branch by branch (comments below); the row helpers
--      (can_see_task_row, can_see_brand_row, can_see_project_row, can_see_opportunity_row,
--      can_see_audit_row) stay, unchanged in meaning, for the lookup forms, the child tables and
--      private.can_read_record_content.
--      The reach_* functions are SECURITY DEFINER (they read reach tables across RLS) and executable by
--      authenticated, because the policies call them as the querying user. They take no argument and
--      return only ids the caller can already read (their own line in the people directory, the
--      departments and units they oversee, the brands and projects they see), so they add no reach.
--      The private schema is not exposed through the Data API.
--   Not here: the write-side helpers (can_write_task, can_write_handoff, can_review and the guards;
--   P1-T04m replaces them in 03c) and P1-T09's threads (thread badges, threads.record_readers).

-- =====================================================================================================
-- A. Caller values once per statement inside the helpers
-- =====================================================================================================

create or replace function public.my_role() returns public.app_role
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.role from public.people p where p.id = (select public.current_person_id());
$$;

create or replace function private.me()
  returns table (id uuid, role public.app_role, unit_id uuid, department_id uuid)
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, p.role, p.unit_id, p.department_id
  from public.people p
  where p.id = (select public.current_person_id());
$$;

-- auth_hooks.person_has_access is resolved at run time, as in 02_rls_helpers.
set check_function_bodies = off;

create or replace function private.department_ids(p_include_home boolean) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  with me as materialized (select * from private.me()),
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
  with me as materialized (select * from private.me()),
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

reset check_function_bodies;

create or replace function private.work_department_ids() returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  with ids (id) as (
    select unnest(private.department_ids(coalesce((select me.role = 'team_lead' from private.me() me), false)))
    union
    select d.id from public.departments d where d.unit_id = any ((select private.work_unit_ids())::uuid[])
  )
  select coalesce(array_agg(ids.id order by ids.id) filter (where ids.id is not null), '{}'::uuid[]) from ids;
$$;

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

-- The signed-in person for the app (13_auth_hook): the same lookup, current_person_id() once.
create or replace function public.me() returns jsonb
  language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object(
    'person', jsonb_build_object(
      'id', p.id,
      'work_email', p.work_email::text,
      'full_name', p.full_name,
      'display_name', p.display_name,
      'designation', p.designation,
      'employment_status', p.employment_status,
      'manager_id', p.manager_id,
      'avatar_url', p.avatar_url,
      'first_sign_in_at', p.first_sign_in_at),
    'role', p.role,
    'unit', jsonb_build_object('id', u.id, 'code', u.code, 'name', u.name),
    'department', case when d.id is null then null
                       else jsonb_build_object('id', d.id, 'code', d.code, 'name', d.name) end,
    'grants', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', g.id, 'scope_type', g.scope_type, 'scope_id', g.scope_id, 'expires_at', g.expires_at)
             order by g.scope_type, g.scope_id, g.id)
      from public.access_grants g
      where g.person_id = p.id and (g.expires_at is null or g.expires_at > now())), '[]'::jsonb))
  from public.people p
  join public.business_units u on u.id = p.unit_id
  left join public.departments d on d.id = p.department_id
  where p.id = (select public.current_person_id());
$$;

-- =====================================================================================================
-- B. The caller's reach as sets, once per statement
-- =====================================================================================================
-- Each returns ids only for a signed-in person with access (private.me() has a row); signed out, none.

-- My line: me and everyone up to 6 levels below me in the manager_id chain. public.in_line_of(x) walks
-- up from x: x's manager (level 1), that person's manager (level 2) and so on to level 6, and is true
-- when I am x or one of them. Walking down from me, level k is the people whose level-k manager is me,
-- so x is in this set exactly when in_line_of(x). The same depth bound stops a manager_id cycle.
create or replace function private.reach_line_people() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 20 as $$
  with recursive
  me as materialized (select public.current_person_id() as id),
  down (id, depth) as (
    select p.id, 1 from public.people p join me on p.manager_id = me.id
    union all
    select p.id, d.depth + 1
    from down d
    join public.people p on p.manager_id = d.id
    where d.depth < 6
  )
  select me.id from me where me.id is not null
  union
  select down.id from down;
$$;

-- Departments and units whose work I oversee: private.work_department_ids() and work_unit_ids().
create or replace function private.reach_work_departments() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
  select unnest(private.work_department_ids());
$$;

create or replace function private.reach_work_units() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 5 as $$
  select unnest(private.work_unit_ids());
$$;

-- The brand reach of can_see_brand_row that does not come from the brand row itself: an active brand
-- membership, a live brand grant, and a live contract service whose department or unit I reach. It reads
-- brand_members, access_grants and contracts only, never brands, so brands_select can use it for INSERT
-- ... RETURNING (the new row is not in the statement's snapshot). The two arrays are computed once.
create or replace function private.reach_brands() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 50 as $$
  with me as materialized (select m.id, m.role from private.me() m),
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

-- My delivery brands: the brands private.delivery_brand(id) is true for. That is manages_brand (I am
-- the brand's AM and my role is account_manager), or, when my role is none of the all-brands readers
-- (Founder, Business Head, Head of Sales, Sales Ops, Finance), can_see_brand: the brand exists and I am
-- its AM (AM role) or reach it (private.reach_brands). For the all-brands readers it is empty: their
-- role is not account_manager, so manages_brand is false, and the second branch is closed to them.
create or replace function private.reach_delivery_brands() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 50 as $$
  with me as materialized (select m.id, m.role from private.me() m)
  select b.id
  from public.brands b join me on b.account_manager_id = me.id
  where me.role = 'account_manager'
  union
  select b.id
  from public.brands b, me
  where me.role not in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance')
    and b.id in (select r.id from private.reach_brands() r (id));
$$;

-- Projects whose team I am in (private.in_project_team): a project_members row or a live project grant,
-- when my role is a project role (R1). It never reads projects, so projects_select can use it.
create or replace function private.reach_project_teams() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 20 as $$
  with me as materialized (select m.id, m.role from private.me() m
                           where m.role in ('business_head', 'digital_marketing_head', 'operations_head',
                                            'sales_head', 'sales_exec', 'sales_ops', 'account_manager',
                                            'team_lead', 'employee'))
  select pm.project_id
  from public.project_members pm join me on pm.person_id = me.id
  union
  select g.scope_id
  from public.access_grants g join me on g.person_id = me.id
  where g.scope_type = 'project' and (g.expires_at is null or g.expires_at > now());
$$;

-- Projects I am in (private.in_project): the projects I own (looked up), plus reach_project_teams, for a
-- project role (R1). For tasks.
create or replace function private.reach_projects() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 20 as $$
  with me as materialized (select m.id, m.role from private.me() m
                           where m.role in ('business_head', 'digital_marketing_head', 'operations_head',
                                            'sales_head', 'sales_exec', 'sales_ops', 'account_manager',
                                            'team_lead', 'employee'))
  select p.id
  from public.projects p join me on p.owner_id = me.id
  union
  select t.id from private.reach_project_teams() t (id);
$$;

revoke all on function private.reach_line_people() from public, anon;
revoke all on function private.reach_work_departments() from public, anon;
revoke all on function private.reach_work_units() from public, anon;
revoke all on function private.reach_brands() from public, anon;
revoke all on function private.reach_delivery_brands() from public, anon;
revoke all on function private.reach_project_teams() from public, anon;
revoke all on function private.reach_projects() from public, anon;
grant execute on function private.reach_line_people() to authenticated, service_role;
grant execute on function private.reach_work_departments() to authenticated, service_role;
grant execute on function private.reach_work_units() to authenticated, service_role;
grant execute on function private.reach_brands() to authenticated, service_role;
grant execute on function private.reach_delivery_brands() to authenticated, service_role;
grant execute on function private.reach_project_teams() to authenticated, service_role;
grant execute on function private.reach_projects() to authenticated, service_role;

comment on function private.reach_line_people() is
  'P1-T04p: the people x for whom in_line_of(x) is true (me and up to 6 levels below me), once per statement. For select policies.';
comment on function private.reach_work_departments() is
  'P1-T04p: private.work_department_ids() as a set, once per statement. For select policies.';
comment on function private.reach_work_units() is
  'P1-T04p: private.work_unit_ids() as a set, once per statement. For select policies.';
comment on function private.reach_brands() is
  'P1-T04p: brand ids can_see_brand_row reaches through brand_members, access_grants and live contract services (not the AM column, not the all-brands roles); never reads brands. For brands_select.';
comment on function private.reach_delivery_brands() is
  'P1-T04p: the brands private.delivery_brand(id) is true for, once per statement. For the tasks and projects select policies.';
comment on function private.reach_project_teams() is
  'P1-T04p: the projects private.in_project_team(id) is true for (members, live project grants; project roles); never reads projects.';
comment on function private.reach_projects() is
  'P1-T04p: the projects private.in_project(id) is true for (owned, members, live grants; project roles).';

-- =====================================================================================================
-- C. Select policies from the sets (same answer as the row helper, branch by branch)
-- =====================================================================================================
-- A NULL from `x in (set)` or `x = (select ...)` leaves the row out, as false did in the helper.

-- tasks: can_see_task_row(assignee_id, reviewer_id, assigned_by, department_id, brand_id, project_id)
--   me.role in (founder, business_head)                  -> (select my_role()) in (...)
--   me.id in (assignee, reviewer, assigner)              -> (select current_person_id()) in (...)
--   assignee is not null and in_line_of(assignee)        -> assignee_id in reach_line_people()
--   department_id = any (work_department_ids())          -> department_id in reach_work_departments()
--   delivery_brand(brand_id)                             -> brand_id in reach_delivery_brands()
--   project_id is not null and in_project(project_id)    -> project_id in reach_projects()
alter policy tasks_select on public.tasks
  using (
    (select public.my_role()) in ('founder', 'business_head')
    or (select public.current_person_id()) in (assignee_id, reviewer_id, assigned_by)
    or assignee_id in (select private.reach_line_people())
    or department_id in (select private.reach_work_departments())
    or brand_id in (select private.reach_delivery_brands())
    or project_id in (select private.reach_projects()));

-- brands: can_see_brand_row(id, account_manager_id), from the row's own columns (INSERT ... RETURNING)
--   role in (founder, business_head, sales_head, sales_ops, finance)   -> (select my_role()) in (...)
--   role account_manager and account_manager_id = me                   -> the same, from the row
--   membership, brand grant, contract service I reach                  -> id in reach_brands()
alter policy brands_select on public.brands
  using (
    (select public.my_role()) in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance')
    or ((select public.my_role()) = 'account_manager' and account_manager_id = (select public.current_person_id()))
    or id in (select private.reach_brands()));

-- projects: can_see_project_row(id, owner_id, brand_id, department_id, unit_id), from the row's columns
--   role in (founder, business_head)                  -> (select my_role()) in (...)
--   owner_id = me and my role is a project role        -> the same, from the row
--   in_project_team(id)                               -> id in reach_project_teams() (never reads projects)
--   delivery_brand(brand_id)                          -> brand_id in reach_delivery_brands()
--   department_id = any (work_department_ids())       -> department_id in reach_work_departments()
--   unit_id = any (work_unit_ids())                   -> unit_id in reach_work_units()
alter policy projects_select on public.projects
  using (
    (select public.my_role()) in ('founder', 'business_head')
    or (owner_id = (select public.current_person_id())
        and (select public.my_role()) in ('business_head', 'digital_marketing_head', 'operations_head', 'sales_head',
                                          'sales_exec', 'sales_ops', 'account_manager', 'team_lead', 'employee'))
    or id in (select private.reach_project_teams())
    or brand_id in (select private.reach_delivery_brands())
    or department_id in (select private.reach_work_departments())
    or unit_id in (select private.reach_work_units()));

-- opportunities: can_see_opportunity_row(owner_id, account_manager_id), inline
alter policy opportunities_select on public.opportunities
  using (
    (select public.my_role()) in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance')
    or ((select public.my_role()) = 'sales_exec' and owner_id = (select public.current_person_id()))
    or ((select public.my_role()) = 'account_manager' and account_manager_id = (select public.current_person_id())));

-- audit_log: can_see_audit_row(table_name) is "founder, or portal_admin and a listed table". The Founder
-- and everyone else are decided once per statement; only the Portal Admin's rows call the helper.
alter policy audit_log_select on public.audit_log
  using (
    (select public.my_role()) = 'founder'
    or ((select public.my_role()) = 'portal_admin' and (select public.can_see_audit_row(table_name))));

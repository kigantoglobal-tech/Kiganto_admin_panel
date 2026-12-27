-- P1-T04q: access check performance, round 2 (BUILD_PLAN P1-T04q; P1-T04p decision 4). Who sees what
-- does not change. Measured before and after in orchestration/reports/P1-T04q-build.md.
--
--   Section A  The child tables of the rebuilt parents (brands, tasks, projects, opportunities) test
--              their parent id against the parent's visible ids, read once per statement, instead of a
--              lookup helper per row (can_see_brand(brand_id), can_see_task(task_id), ...).
--   Section B  A set-based content check for many records of one type (private.readable_record_ids),
--              and thread_badges_for using it: one reach computation per call instead of one content
--              check per key.
--   Section C  threads.record_readers without claim switching for the record types that matter most
--              (task, brand, project, page, person): the readers are computed as a set, from the
--              record's own row, by the inverse of each reach rule (private.readers_of). Other types
--              keep P1-T09's person-by-person check, unchanged.
--   Section D  audit_log reads: an index on (at, id) for the latest-first page and keyset pagination by
--              (at, id), an index on (table_name, at, id) for the Portal Admin's tables, the Portal
--              Admin's tables as a set read once per statement (private.reach_audit_tables), and
--              audit_log_select restated with that set (round 2: the planner then walks the index for
--              the Founder's page and runs the content check only on the rows it returns).
--   Section E  Audit: an update that changes only thread_participants.last_read_at (a person's own
--              read state, P1-T09 security R2-L2) writes no audit row. Same function name, contract and
--              trigger text as P1-T13's audit.ignored_columns() (branch p1-t13), with one more row.
--   Section F  Grants.
--
-- audit_log_select is restated in Section D (round 2, coordinator decision D-1): P1-T04b's 05d
-- (20261223160000) composed it last; this file sorts after 05d and restates all three of its parts, with
-- the same rows (90_perf section 7 holds the two forms equal for every user). Nothing is dropped. Every function this file replaces keeps its signature, owner, volatility, security and
-- search_path; grants are restated where a function is new.

-- =====================================================================================================
-- A. Child tables: the parent's visible ids, once per statement
-- =====================================================================================================
-- private.visible_<parent>() returns the ids of the parent table that the CALLER can select: it is a
-- SECURITY INVOKER function, so the read runs under the caller's own select policy of the parent
-- (brands_select, tasks_select, projects_select, opportunities_select, the set-based policies of 02c).
-- So `brand_id in (select private.visible_brands())` is true exactly when the caller can select the
-- brand row, which is what can_see_brand(brand_id) decides (the brand exists and can_see_brand_row
-- holds; 90_perf #2 holds brands_select to can_see_brand_row). The same for tasks (can_see_task), projects
-- (can_see_project) and opportunities (can_see_opportunity). Because it reads through the policy and not
-- a copy of it, the child answer cannot drift from the parent's.
--   * Only for select policies, which Postgres evaluates as the querying role. Inside a definer function
--     (current_user the owner, who bypasses RLS) a select on a child table applies no policy at all, so
--     these functions are never evaluated as the owner from a policy. Definer code must not call them.
--   * A NULL parent id is in no set: the row is left out, as can_see_*(null) is false.
--   * The uncorrelated `x in (select f())` is a hashed subplan, built once per statement.
--   * They return only ids the caller can already select; private is not exposed through the Data API.
create or replace function private.visible_brands() returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp rows 50 as $$
  select b.id from public.brands b;
$$;
create or replace function private.visible_tasks() returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp rows 100 as $$
  select t.id from public.tasks t;
$$;
create or replace function private.visible_projects() returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp rows 20 as $$
  select p.id from public.projects p;
$$;
create or replace function private.visible_opportunities() returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp rows 20 as $$
  select o.id from public.opportunities o;
$$;
comment on function private.visible_brands() is
  'P1-T04q: brand ids the caller can select (invoker: brands_select applies). For child select policies only.';
comment on function private.visible_tasks() is
  'P1-T04q: task ids the caller can select (invoker: tasks_select applies). For child select policies only.';
comment on function private.visible_projects() is
  'P1-T04q: project ids the caller can select (invoker: projects_select applies). For child select policies only.';
comment on function private.visible_opportunities() is
  'P1-T04q: opportunity ids the caller can select (invoker: opportunities_select applies). For child select policies only.';

-- Brand children: exactly (select can_see_brand(brand_id)) before.
alter policy brand_contacts_select on public.brand_contacts using (brand_id in (select private.visible_brands()));
alter policy brand_links_select on public.brand_links using (brand_id in (select private.visible_brands()));
alter policy brand_members_select on public.brand_members using (brand_id in (select private.visible_brands()));
alter policy client_issues_select on public.client_issues using (brand_id in (select private.visible_brands()));
alter policy onboarding_items_select on public.onboarding_items using (brand_id in (select private.visible_brands()));
alter policy competitors_select on public.competitors using (brand_id in (select private.visible_brands()));
alter policy recommendations_select on public.recommendations using (brand_id in (select private.visible_brands()));
alter policy budget_plans_select on public.budget_plans using (brand_id in (select private.visible_brands()));
alter policy client_reports_select on public.client_reports using (brand_id in (select private.visible_brands()));
-- Was: my_role() <> 'sales_ops' and can_see_brand(brand_id).
alter policy monthly_deliverables_select on public.monthly_deliverables
  using ((select public.my_role()) <> 'sales_ops' and brand_id in (select private.visible_brands()));
-- Was: can_see_opportunity(opportunity_id) or can_see_brand(brand_id) or (exec/AM and own call).
alter policy calls_select on public.calls
  using (
    opportunity_id in (select private.visible_opportunities())
    or brand_id in (select private.visible_brands())
    or ((select public.my_role()) in ('sales_exec', 'account_manager')
        and owner_id = (select public.current_person_id())));
-- Opportunity children: exactly (select can_see_opportunity(opportunity_id)) before, other terms kept.
alter policy opportunity_stage_history_select on public.opportunity_stage_history
  using (opportunity_id in (select private.visible_opportunities()));
alter policy growth_plans_select on public.growth_plans
  using (
    opportunity_id in (select private.visible_opportunities())
    or ((select public.my_role()) in ('team_lead', 'account_manager') and prepared_by = (select public.current_person_id()))
    or ((select public.my_role()) in ('account_manager', 'sales_exec') and presented_by = (select public.current_person_id())));
alter policy proposals_select on public.proposals
  using (
    opportunity_id in (select private.visible_opportunities())
    or ((select public.my_role()) in ('team_lead', 'account_manager', 'sales_exec')
        and prepared_by = (select public.current_person_id())));
-- Project children and the task child: exactly (select can_see_project(project_id)) / can_see_task(task_id).
alter policy project_members_select on public.project_members using (project_id in (select private.visible_projects()));
alter policy milestones_select on public.milestones using (project_id in (select private.visible_projects()));
alter policy defects_select on public.defects using (project_id in (select private.visible_projects()));
alter policy releases_select on public.releases using (project_id in (select private.visible_projects()));
alter policy incidents_select on public.incidents using (project_id in (select private.visible_projects()));
alter policy evaluations_select on public.evaluations using (project_id in (select private.visible_projects()));
alter policy task_events_select on public.task_events using (task_id in (select private.visible_tasks()));
-- Not changed: alerts, attachments and reviews (can_see_record(record_type, record_id): the parent is a
-- different table per row) and every write policy.

-- =====================================================================================================
-- B. Set-based content check, and thread badges
-- =====================================================================================================
-- private.readable_record_ids(type, ids): the ids among p_ids whose content the signed-in person may read,
-- the same answer as private.can_read_record_content(type, id) for each id (P1-T04's content check), in
-- one statement:
--   task, brand, project  the record's select policy (tasks_select, brands_select, projects_select of
--                         02c, from the private.reach_* sets, computed once), which 90_perf holds equal
--                         to can_see_task_row, can_see_brand_row and can_see_project_row, the helpers
--                         can_read_record_content uses for these types; ids that are not a row: no.
--   any other type        can_read_record_content per id (no set form yet; hidden-column types and
--                         person among them).
-- Definer (it reads under no RLS, like can_read_record_content), so it can run inside definer RPCs and
-- decides from current_person_id(): signed out, nothing. Not executable by authenticated.
create or replace function private.readable_record_ids(p_record_type text, p_ids uuid[]) returns setof uuid
  language plpgsql stable security definer set search_path = public, pg_temp rows 50 as $$
begin
  if p_record_type is null or p_ids is null or public.current_person_id() is null then
    return;
  end if;
  case p_record_type
    when 'task' then
      return query
      select t.id from public.tasks t
      where t.id = any (p_ids)
        and ((select public.my_role()) in ('founder', 'business_head')
             or (select public.current_person_id()) in (t.assignee_id, t.reviewer_id, t.assigned_by)
             or t.assignee_id in (select private.reach_line_people())
             or t.department_id in (select private.reach_work_departments())
             or t.brand_id in (select private.reach_delivery_brands())
             or t.project_id in (select private.reach_projects()));
    when 'brand' then
      return query
      select b.id from public.brands b
      where b.id = any (p_ids)
        and ((select public.my_role()) in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance')
             or ((select public.my_role()) = 'account_manager' and b.account_manager_id = (select public.current_person_id()))
             or b.id in (select private.reach_brands()));
    when 'project' then
      return query
      select p.id from public.projects p
      where p.id = any (p_ids)
        and ((select public.my_role()) in ('founder', 'business_head')
             or (p.owner_id = (select public.current_person_id())
                 and (select public.my_role()) in ('business_head', 'digital_marketing_head', 'operations_head', 'sales_head',
                                                   'sales_exec', 'sales_ops', 'account_manager', 'team_lead', 'employee'))
             or p.id in (select private.reach_project_teams())
             or p.brand_id in (select private.reach_delivery_brands())
             or p.department_id in (select private.reach_work_departments())
             or p.unit_id in (select private.reach_work_units()));
    else
      return query
      select x.id from (select distinct u.id from unnest(p_ids) u (id) where u.id is not null) x
      where private.can_read_record_content(p_record_type, x.id);
  end case;
end $$;
comment on function private.readable_record_ids(text, uuid[]) is
  'P1-T04q: the ids among p_ids whose content the signed-in person may read (as can_read_record_content per id); set-based for task, brand and project. Definer; not for authenticated.';

-- thread_badges_for (P1-T09), the same counts, with the visibility of a key decided per record type in
-- one call to readable_record_ids (task, brand and project keys) instead of one content check per key.
-- Other keys (page, kpi, alert and the other record types) keep can_see_thread_record per key, as before.
-- For the ten record types can_see_thread_record IS can_read_record_content (07_threads, after the
-- signed-out check, which the function makes first); so each key's answer is the same.
create or replace function public.thread_badges_for(p_keys jsonb)
  returns table (record_type text, record_id uuid, anchor text, page_key text, open_count int,
                 unread_for_me int, overdue boolean, escalation boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_me uuid := public.current_person_id();
begin
  if v_me is null or p_keys is null or jsonb_typeof(p_keys) <> 'array' then
    return;
  end if;
  if jsonb_array_length(p_keys) > 500 then
    raise exception using errcode = '22023', message = 'thread_badges_for: at most 500 keys per call';
  end if;
  return query
  with k as materialized (
    select distinct x.record_type as k_type, x.record_id as k_id, x.anchor as k_anchor, x.page_key as k_page
    from jsonb_to_recordset(p_keys) as x(record_type text, record_id uuid, anchor text, page_key text)
    where x.record_type is not null
  ),
  -- Visibility is checked only for keys that have a remark: a key without one returns zeros whoever
  -- asks, so most keys of a page cost one index probe.
  kr as materialized (
    select k.*,
           exists (select 1 from public.threads th
                   where th.record_type = k.k_type and th.status <> 'cancelled'
                     and ((k.k_type <> 'page' and th.record_id = k.k_id)
                          or (k.k_type = 'page' and th.record_id is null and th.page_key = k.k_page))
                     and (k.k_anchor is null or th.anchor = k.k_anchor)) as has_remark
    from k
  ),
  -- The readable task, brand and project ids among those keys: one set per type (P1-T04q).
  rd as materialized (
    select s.t, r.id
    from (values ('task'), ('brand'), ('project')) s (t)
    cross join lateral private.readable_record_ids(
      s.t, array(select kr.k_id from kr where kr.has_remark and kr.k_type = s.t and kr.k_id is not null)) r (id)
  ),
  kv as materialized (
    select kr.k_type, kr.k_id, kr.k_anchor, kr.k_page,
           kr.has_remark
           and case when kr.k_type in ('task', 'brand', 'project')
                    then exists (select 1 from rd where rd.t = kr.k_type and rd.id = kr.k_id)
                    else public.can_see_thread_record(kr.k_type, kr.k_id, kr.k_page) end as visible
    from kr
  ),
  t as (
    select kv.k_type, kv.k_id, kv.k_anchor, kv.k_page, th.id as t_id, th.status as t_status,
           th.type as t_kind, th.due_at as t_due, tp.last_read_at as t_read, tp.person_id is not null as t_mine
    from kv
    join public.threads th
      on th.record_type = kv.k_type
     and ((kv.k_type <> 'page' and th.record_id = kv.k_id)
          or (kv.k_type = 'page' and th.record_id is null and th.page_key = kv.k_page))
     and (kv.k_anchor is null or th.anchor = kv.k_anchor)
    left join public.thread_participants tp on tp.thread_id = th.id and tp.person_id = v_me
    where kv.visible and th.status <> 'cancelled'
  )
  select kv.k_type, kv.k_id, kv.k_anchor, kv.k_page,
         (count(t.t_id) filter (where t.t_status in ('open', 'answered', 'done_check', 'reopened')))::int,
         (count(t.t_id) filter (where t.t_mine and exists (
            select 1 from public.thread_messages m
            where m.thread_id = t.t_id and m.author_id <> v_me
              and m.created_at > coalesce(t.t_read, '-infinity'::timestamptz))))::int,
         coalesce(bool_or(t.t_kind <> 'note' and t.t_status in ('open', 'reopened') and t.t_due < now()), false),
         coalesce(bool_or(t.t_kind = 'escalation' and t.t_status in ('open', 'answered', 'done_check', 'reopened')), false)
  from kv
  left join t on t.k_type = kv.k_type and t.k_id is not distinct from kv.k_id
             and t.k_anchor is not distinct from kv.k_anchor and t.k_page is not distinct from kv.k_page
  group by kv.k_type, kv.k_id, kv.k_anchor, kv.k_page;
end $$;

-- =====================================================================================================
-- C. Readers of a record as a set (threads.record_readers without claim switching)
-- =====================================================================================================
-- P1-T09's record_readers asks threads.person_sees for every person with access: it puts that person's
-- claims on and runs the content check as them (about 25 ms a person, 5 s for 200 people on a task).
-- Here the question is turned round: from the record's own row, who reaches it? Each building block below
-- is the inverse of one P1-T03/P1-T04 reach rule, evaluated for everyone at once:
--   x in department_holders(d)   iff  d = any (private.department_ids(<x is a team lead>)) for x
--   x in unit_holders(u, roles)  iff  u = any (private.unit_ids(<x's role in roles>)) for x
--   x in brand_reach_holders(b)  iff  b in private.reach_brands() for x
--   x in delivery_holders(b)     iff  private.delivery_brand(b) for x
--   x in project_holders(p, own) iff  private.in_project(p) (own) / in_project_team(p) (not own) for x
--   x in line_holders(a)         iff  public.in_line_of(a) for x
-- where "for x" means with x signed in: private.me() is x's people row, so x's role, unit and department.
-- private.signed_in_people() is everyone person_sees would evaluate and find signed in: a login
-- (auth_user_id), access (auth_hooks.person_has_access) and not banned now (13c), which is exactly when
-- current_person_id() under x's own claims (sub only, no session_id) returns x.
-- The answers are held to person_sees, person by person, for every record of the 90_perf fixtures
-- (supabase/tests/rls/90_perf.test.sql section 5). A change to a reach rule must change its inverse here
-- too; that test fails until it does.
-- All of these are definer (they read the reach tables across RLS), stable, owner only.

set check_function_bodies = off;  -- auth_hooks.person_has_access is resolved at run time, as in 02_rls_helpers

create or replace function private.signed_in_people()
  returns table (id uuid, role public.app_role, unit_id uuid, department_id uuid)
  language sql stable security definer set search_path = public, pg_temp rows 200 as $$
  select p.id, p.role, p.unit_id, p.department_id
  from public.people p
  where p.auth_user_id is not null
    and auth_hooks.person_has_access(p.id)
    and not exists (select 1 from auth.users u where u.id = p.auth_user_id and u.banned_until > now());
$$;

-- department_ids(include_home) for x, with include_home = (x's role is team_lead), which is how
-- work_department_ids, reach_brands and can_see_brand_row call it.
create or replace function private.department_holders(p_department uuid) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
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
    and 'approvals' = any (coalesce(dl.covers, '{}'::text[]));                         -- delegated
$$;

-- unit_ids(include_home) for x, with include_home = (x's role is one of p_home_roles): work_unit_ids uses
-- {digital_marketing_head}; reach_brands and can_see_brand_row use {digital_marketing_head,operations_head}.
create or replace function private.unit_holders(p_unit uuid, p_home_roles public.app_role[]) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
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
    and 'approvals' = any (coalesce(dl.covers, '{}'::text[]));                         -- delegated
$$;

reset check_function_bodies;

-- work_department_ids() for x: department_ids(team lead) plus every department of x's work units.
create or replace function private.work_department_holders(p_department uuid) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
  select h.id from private.department_holders(p_department) h (id)
  union
  select h.id from public.departments d
  cross join lateral private.unit_holders(d.unit_id, '{digital_marketing_head}'::public.app_role[]) h (id)
  where d.id = p_department and d.unit_id is not null;
$$;

-- work_unit_ids() for x: unit_ids(x is the Digital Marketing Head).
create or replace function private.work_unit_holders(p_unit uuid) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
  select h.id from private.unit_holders(p_unit, '{digital_marketing_head}'::public.app_role[]) h (id);
$$;

-- reach_brands() for x: an active membership, a live brand grant, or a live contract service of the brand
-- whose department is in department_ids(team lead) or whose unit is in unit_ids(DMH or OH).
create or replace function private.brand_reach_holders(p_brand uuid) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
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
    and (cs.end_on is null or cs.end_on >= today.d);
$$;

-- delivery_brand(b) for x: the brand exists, and x is its AM with the AM role, or x's role is none of the
-- all-brands readers and the brand is in x's brand reach (reach_delivery_brands, 02c).
create or replace function private.delivery_holders(p_brand uuid) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
  select p.id from public.brands b join public.people p on p.id = b.account_manager_id
  where b.id = p_brand and p.role = 'account_manager'
  union
  select p.id from public.brands b
  join private.brand_reach_holders(p_brand) h (id) on true
  join public.people p on p.id = h.id
  where b.id = p_brand and p.role not in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance');
$$;

-- in_project(p) (p_with_owner) or in_project_team(p) for x: a project role, and the owner of the project
-- (looked up; in_project only), a member, or a live project grant.
create or replace function private.project_holders(p_project uuid, p_with_owner boolean) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
  select x.id from (
    select pr.owner_id as id from public.projects pr where p_with_owner and pr.id = p_project
    union
    select pm.person_id from public.project_members pm where pm.project_id = p_project
    union
    select g.person_id from public.access_grants g
    where g.scope_type = 'project' and g.scope_id = p_project and (g.expires_at is null or g.expires_at > now())
  ) x
  join public.people p on p.id = x.id
  where p.role in ('business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'sales_exec',
                   'sales_ops', 'account_manager', 'team_lead', 'employee');
$$;

-- in_line_of(a) for x: x is a, or one of a's managers up to 6 levels (the same walk as in_line_of, so a
-- manager_id cycle stops at the same depth).
create or replace function private.line_holders(p_person uuid) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 7 as $$
  with recursive chain (manager_id, depth) as (
    select p.manager_id, 1 from public.people p where p.id = p_person
    union all
    select p.manager_id, c.depth + 1
    from chain c
    join public.people p on p.id = c.manager_id
    where c.depth < 6
  )
  select p_person where p_person is not null
  union
  select chain.manager_id from chain where chain.manager_id is not null;
$$;

-- The readers of a record or page, sorted by id, as threads.record_readers returns them: null when this
-- type has no set form here (the caller then asks person_sees for each person, as P1-T09 does).
--   task     can_see_task_row for x (its six branches)
--   brand    can_see_brand_row for x (all-brands roles; the AM column with the AM role; brand reach)
--   project  can_see_project_row for x (its six branches)
--   page     can_see_page for x, and only with no record id (can_see_thread_record 'page')
--   person   can_read_record_content 'person' for x: HR, when the person exists
-- A record that does not exist has no readers.
create or replace function private.readers_of(p_record_type text, p_record_id uuid, p_page_key text) returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  t public.tasks;
  b public.brands;
  j public.projects;
  v uuid[];
begin
  if p_record_type is null then
    return null;
  end if;
  case p_record_type
    when 'task' then
      select * into t from public.tasks x where x.id = p_record_id;
      if not found then
        return '{}';
      end if;
      select array_agg(sp.id order by sp.id) into v
      from private.signed_in_people() sp
      where sp.role in ('founder', 'business_head')
         or sp.id in (t.assignee_id, t.reviewer_id, t.assigned_by)
         or sp.id in (select h.id from private.line_holders(t.assignee_id) h (id))
         or sp.id in (select h.id from private.work_department_holders(t.department_id) h (id))
         or sp.id in (select h.id from private.delivery_holders(t.brand_id) h (id))
         or sp.id in (select h.id from private.project_holders(t.project_id, true) h (id));
    when 'brand' then
      select * into b from public.brands x where x.id = p_record_id;
      if not found then
        return '{}';
      end if;
      select array_agg(sp.id order by sp.id) into v
      from private.signed_in_people() sp
      where sp.role in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance')
         or (sp.role = 'account_manager' and sp.id = b.account_manager_id)
         or sp.id in (select h.id from private.brand_reach_holders(b.id) h (id));
    when 'project' then
      select * into j from public.projects x where x.id = p_record_id;
      if not found then
        return '{}';
      end if;
      select array_agg(sp.id order by sp.id) into v
      from private.signed_in_people() sp
      where sp.role in ('founder', 'business_head')
         or (sp.id = j.owner_id
             and sp.role in ('business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'sales_exec',
                             'sales_ops', 'account_manager', 'team_lead', 'employee'))
         or sp.id in (select h.id from private.project_holders(j.id, false) h (id))
         or sp.id in (select h.id from private.delivery_holders(j.brand_id) h (id))
         or sp.id in (select h.id from private.work_department_holders(j.department_id) h (id))
         or sp.id in (select h.id from private.work_unit_holders(j.unit_id) h (id));
    when 'page' then
      if p_record_id is not null then
        return '{}';
      end if;
      select array_agg(sp.id order by sp.id) into v
      from private.signed_in_people() sp, threads.pages() pg
      where pg.page_key = p_page_key
        and (sp.role in ('founder', 'business_head')
             or sp.role = any (pg.roles)
             or (sp.role in ('team_lead', 'employee')
                 and exists (select 1 from public.departments d
                             where d.id = sp.department_id and d.code = any (pg.departments))));
    when 'person' then
      if not exists (select 1 from public.people x where x.id = p_record_id) then
        return '{}';
      end if;
      select array_agg(sp.id order by sp.id) into v
      from private.signed_in_people() sp
      where sp.role = 'hr';
    else
      return null;
  end case;
  return coalesce(v, '{}');
end $$;
comment on function private.readers_of(text, uuid, text) is
  'P1-T04q: everyone signed in who can read the record or page, sorted, computed as a set from the record (task, brand, project, page, person); null for other types. Owner only.';

-- record_readers (P1-T09): the set form above when the type has one, else P1-T09's loop, unchanged.
-- The list evaluated is still everyone with access, computed here, never chosen by an API caller.
create or replace function threads.record_readers(p_record_type text, p_record_id uuid, p_page_key text)
  returns uuid[]
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_readers uuid[] := private.readers_of(p_record_type, p_record_id, p_page_key);
  r uuid;
begin
  if v_readers is not null then
    return v_readers;  -- P1-T04q: no claim switching for task, brand, project, page and person
  end if;
  v_readers := '{}';
  for r in
    select p.id from public.people p
    where p.auth_user_id is not null and auth_hooks.person_has_access(p.id)
    order by p.id
  loop
    if threads.person_sees(r, p_record_type, p_record_id, p_page_key) then
      v_readers := v_readers || r;
    end if;
  end loop;
  return v_readers;
end $$;

-- =====================================================================================================
-- D. audit_log reads
-- =====================================================================================================
-- (1) Latest first. audit_log had no index on at, so "the latest 50" sorted the whole table and the select
--     policy ran on every row (P1-T09 security R2-L2). With this index, `order by at desc, id desc limit n`
--     walks the index and the policy runs only on the rows it passes until n are visible; the next page is
--     `where (at, id) < ($last_at, $last_id)` (keyset pagination, no offset).
create index if not exists audit_log_at_id_idx on public.audit_log (at desc, id desc);
-- (2) The Portal Admin's rows are those of a few configuration tables. Their page filters on table_name
--     (the list below), which this index serves in the same order.
create index if not exists audit_log_table_at_id_idx on public.audit_log (table_name, at desc, id desc);
-- (2b) The planner walks the index only if it knows the policy's per-row checks are dear. At the default
--     cost (100) it read the whole table, ran the remark check on every remark-table row and then sorted:
--     11.6 s for the Founder's latest 50 with 1,250 remark-table rows among 4,058 (kdb, P1-T04q report).
--     At 10000 it walks audit_log_at_id_idx and stops after 50 rows: 1.2 ms. Planner hint only; the
--     functions' answers are unchanged. can_read_audit_content(bigint) is P1-T04b's (05d, which sorts
--     before this file once merged); it gets the same cost when it is there.
alter function public.can_see_thread_audit_row(text, uuid, jsonb, jsonb) cost 10000;
alter function public.can_see_audit_row(text) cost 10000;
do $$
begin
  if to_regprocedure('public.can_read_audit_content(bigint)') is not null then
    alter function public.can_read_audit_content(bigint) cost 10000;
  end if;
end $$;

-- (3) The Portal Admin's branch of audit_log_select called can_see_audit_row(table_name) once per row,
--     and each call read the caller again (private.me()): 748 current_person_id() calls on the seed, 5,807
--     with the large fixture. private.reach_audit_tables() is the same answer as a set, read once per
--     statement (a hashed subplan): the configuration tables for the Portal Admin, empty for everyone else.
--     90_perf holds it equal to can_see_audit_row for every user.
create or replace function private.reach_audit_tables() returns setof text
  language sql stable security definer set search_path = public, pg_temp rows 10 as $$
  select t::text from unnest(private.portal_admin_audit_tables()) t
  where (select public.my_role()) = 'portal_admin';
$$;
comment on function private.reach_audit_tables() is
  'P1-T04q: the audit_log table names the Portal Admin reads (private.portal_admin_audit_tables), once per statement; empty for everyone else. Used by audit_log_select.';

-- (4) audit_log_select, restated (round 2; QA defects 1 and 2, coordinator decision D-1). 05d's three parts:
--       role part (02c)       the Founder every row; the Portal Admin the rows of its configuration tables;
--       remark part (07c) and content part (05d)
--                             for the rows of the five remark tables and reviews, can_read_audit_content(id),
--                             which holds 07c's remark check and P1-T04b's reviews and attachments check.
--     Two changes, the same rows (90_perf section 7: this policy against 05d's text, every user, every row;
--     hash compare on the 92 fixture in the P1-T04q build report, round 2):
--       * (select can_see_audit_row(table_name)), one call per row, becomes
--         table_name in (select private.reach_audit_tables()), one set per statement (decision D-1);
--       * the "my_role() = 'portal_admin' and" in front of it goes: the set is empty unless the caller is
--         the Portal Admin, so the term means the same without it. That is the planner fix for the
--         Founder's page (QA defect 1). The planner gives each "(select my_role()) = <role>" term a
--         selectivity of 0.5%, so 05d's text was estimated at a handful of the 10,266 rows of the 92
--         fixture (rows=4 in the QA plan). A LIMIT 50 walk of audit_log_at_id_idx then looks like a scan of
--         the whole table, and the planner read every row, ran the content check on all 1,500 remark rows
--         and sorted (3.5 s for the Founder's latest 50). With an "x in (subplan)" term in the OR the
--         estimate is about half the table whatever the statistics, so the page walks the index, stops
--         after 50 visible rows, and runs the content check only on remark rows among them: 0 calls when
--         the newest rows are not remark rows (90_perf section 7, pg_stat_xact_user_functions).
--     The AND keeps the cheap part first and the OR keeps the table-name test before the content check, so
--     a row of any other table never pays for can_read_audit_content. A later task that changes this
--     policy must restate all three parts again (05d's rule) and keep that shape; threads/10_security_r2
--     pins the text.
alter policy audit_log_select on public.audit_log
  using (((select public.my_role()) = 'founder'
          or table_name in (select private.reach_audit_tables()))
         and (coalesce(table_name, '') <> all (array['threads', 'thread_messages', 'thread_participants',
                                                     'message_reactions', 'attachments', 'reviews'])
              or (select public.can_read_audit_content(id))));

-- =====================================================================================================
-- E. Audit: updates that change only a person's read state are not recorded
-- =====================================================================================================
-- P1-T13 (branch p1-t13, 20261223140000_08_alerts_engine Section A, not on p1-foundation yet) adds
-- audit.ignored_columns() and teaches audit.log_row_change() to skip an UPDATE that changes only those
-- columns. This file defines the same function with the same name, signature, contract (immutable,
-- invoker, search_path = public, pg_temp) and the same trigger text, with one more row:
--   thread_participants.last_read_at  a person's own "read up to" stamp, written by mark_threads_read
--                         every time someone opens a remark (P1-T09 security R2-L2). It is the reader's
--                         inbox state, like notifications (not audited at all); it records no decision.
--                         An update that also changes muted (or anything else) is recorded in full.
--   alerts.last_seen_at   P1-T13's row, kept so the two files give the same list in either order.
-- This file sorts after P1-T13's, so after both are merged this definition wins; its list is P1-T13's
-- plus one row and its trigger is P1-T13's text unchanged. P1-T13's pin (alerts/03_audit_ignore #1, the
-- list) then needs the second row; see the build report.
create or replace function audit.ignored_columns() returns table (table_name name, column_name name)
  language sql immutable set search_path = public, pg_temp as $$
  values ('alerts'::name, 'last_seen_at'::name),
         ('thread_participants'::name, 'last_read_at'::name);
$$;
comment on function audit.ignored_columns() is
  'Columns whose change alone writes no audit row: alerts.last_seen_at (P1-T13, the alert engine''s refresh) and thread_participants.last_read_at (P1-T04q, a person''s read state; P1-T09 security R2-L2).';

-- P1-T05's trigger with P1-T13's added step (text as in P1-T13's 08_alerts_engine): an update that changed
-- only ignored columns is not recorded.
create or replace function audit.log_row_change() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_key text := nullif(tg_argv[0], '');
  v_masked text[] := coalesce(tg_argv[1:tg_nargs - 1], '{}');  -- pii + secret-like columns
  v_old jsonb;
  v_new jsonb;
  v_after jsonb;
  v_actor uuid;
  v_role public.app_role;
  v_ignored text[];
  c text;
begin
  if tg_op <> 'INSERT' then
    v_old := to_jsonb(old);
  end if;
  if tg_op <> 'DELETE' then
    v_new := to_jsonb(new);
  end if;
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;  -- nothing changed, nothing to record
  end if;
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(i.column_name::text), '{}') into v_ignored
    from audit.ignored_columns() i where i.table_name = tg_table_name;
    if v_ignored <> '{}' and (v_old - v_ignored) = (v_new - v_ignored) then
      return null;  -- only ignored columns changed (P1-T13)
    end if;
  end if;

  v_after := audit.mask(v_new, v_masked);
  if tg_op = 'UPDATE' then
    foreach c in array v_masked loop
      if jsonb_typeof(v_after -> c) = 'string' and (v_old -> c) is distinct from (v_new -> c) then
        v_after := jsonb_set(v_after, array[c], '"[masked, changed]"');
      end if;
    end loop;
  end if;

  select p.id, p.role into v_actor, v_role from public.people p where p.auth_user_id = auth.uid();

  insert into public.audit_log (actor_id, actor_role, action, table_name, record_id, before, after, ip)
  values (v_actor, v_role, lower(tg_op), tg_table_name,
          case when v_key is null then null else (coalesce(v_new, v_old) ->> v_key)::uuid end,
          audit.mask(v_old, v_masked), v_after, audit.request_ip());
  return null;
end $$;

revoke all on function audit.ignored_columns(), audit.log_row_change() from public;

-- =====================================================================================================
-- F. Grants
-- =====================================================================================================
-- The child-policy sets and the audit set are called by policies as the querying user: authenticated (and
-- service_role) only. Everything else here is owner only (definer callers: thread_badges_for,
-- record_readers). Nobody else: not PUBLIC, not anon.
revoke all on function private.visible_brands(), private.visible_tasks(), private.visible_projects(),
  private.visible_opportunities(), private.reach_audit_tables() from public, anon;
grant execute on function private.visible_brands(), private.visible_tasks(), private.visible_projects(),
  private.visible_opportunities(), private.reach_audit_tables() to authenticated, service_role;

revoke all on function private.readable_record_ids(text, uuid[]), private.signed_in_people(),
  private.department_holders(uuid), private.unit_holders(uuid, public.app_role[]),
  private.work_department_holders(uuid), private.work_unit_holders(uuid), private.brand_reach_holders(uuid),
  private.delivery_holders(uuid), private.project_holders(uuid, boolean), private.line_holders(uuid),
  private.readers_of(text, uuid, text)
  from public, anon, authenticated;

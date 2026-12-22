-- P1-T04 (1 of 10): more RLS helpers for the work, agency, studio, tech, insight, management, people,
-- collab and platform modules (docs/04 §4). The policies are in the nine *_03_rls_<module> files after
-- this one.
-- These ten migrations (20261222172907 .. 20261222172926, made with `supabase migration new`) run after
-- P1-T03 (last 20261222143641_04_views) and P1-T06 (20261222150000_13_auth_hook).
--
--   Section A  Private building blocks (schema private). They run only inside the public definer helpers.
--   Section B  Public helpers, called from the policies as (select public.fn(...)). They are security
--              definer, stable, set search_path = public, pg_temp (pg_temp last, P1-T02 round 2), and
--              anon cannot execute them. One exception: can_see_record is security INVOKER on purpose
--              (see its comment).
--
-- Rules from the P1-T03 security review (round 1, FAIL), applied throughout:
--   R1  A column the writer controls gives reach only to the roles that may hold it. These person columns
--       grant reach, each only for the roles listed beside it: project owner and members, content and
--       studio owners, blocker raiser and owner, decision owner, review reviewer, setup approver and
--       joiner manager. Led departments and headed units come from P1-T03's private.department_ids and
--       private.unit_ids. In P1-T03 round 2 these give led reach to Team Leads only and headed reach to
--       the DMH and the OH only, and count delegations only when covers includes approvals. Nothing in
--       this file reads delegations directly.
--   R2  WITH CHECK is an AND across every scope column. Each parent (department, unit, brand, project,
--       milestone, task, ad account, campaign, studio item, SOW line, requisition ...) must be one the
--       writer reaches. Child and parent must agree: a task's project belongs to the task's brand, its
--       milestone to its project, and its unit is its department's unit. The can_write_* and can_link_*
--       helpers hold these rules.
--       Some writers may keep working a row whose scope they do not fully reach: the assignee of a task,
--       a reviewer, the receiving Team Lead of a handoff. For them the helper compares the new values
--       with the stored row and requires the scope columns to be unchanged. It reads the stored row by
--       id, and a STABLE function sees the row as it was before the statement. On INSERT there is no
--       stored row, so that path is closed.
--   R3  Hidden-column accessors (in the module files) check that the caller can see the row as well as
--       the column.
--   R4  No policy reads created_by or updated_by, because they can be forged until P1-T05b stamps them.
--       The one exception is imports: its insert and update policies pin created_by to the caller
--       (03_rls_platform).
--
--   R5  (P1-T03 round 2, QA D1) A select policy decides from the row's own columns and its parents, never
--       by looking the same row up again by id: the statement's snapshot cannot see a row being inserted,
--       so such a policy refuses INSERT ... RETURNING. The row-form helpers (can_see_*_row) take the
--       row's columns; private.in_project_team reads members and grants without the project row.
--
-- Reused by NAME from P1-T02 and P1-T03 (reconciled with P1-T03 round 2, commit 2ac2f58): public.
-- current_person_id, in_line_of, can_see_person, manages_brand (AM role only), can_see_brand (lookup
-- form of can_see_brand_row), can_see_opportunity (owner counts for a Sales executive, the assigned AM
-- for an AM); private.me, today, department_ids, unit_ids (led: Team Leads only; headed: DMH and OH only;
-- delegated: covers must include approvals). Nothing here copies their bodies. No helper here calls
-- the changed SOW, invoice or deliverable helpers (can_edit_sow_for and others).
-- P1-T03 round 2 guard triggers (departments.lead_person_id, business_units.head_person_id, services
-- department and unit, people role, post-holder moves and manager_id) protect the columns that this
-- file's reach comes from; nothing here writes them.
--
-- Every helper returns false (or an empty array) when nobody is signed in or the person has no access.
-- In that case current_person_id() is null and private.me() returns no row (docs/04 §8 item 7). Since
-- P1-T06 round 2 (commit 4f8949e), current_person_id() also ends access once exit_on has passed in IST
-- (auth_hooks.person_has_access), so the same holds the day after a person's last working day, whatever
-- their status. Nothing more is needed here.
--
-- Words used below
--   delivery brand    A brand I work on, as opposed to the all-brands commercial read. Either I am its AM
--                     (manages_brand), or my role is none of Founder, Business Head, Head of Sales, Sales
--                     Ops and Finance and can_see_brand gives me the brand (as a member, through a grant,
--                     or through a department or unit that serves it).
--   work units        Units whose work I oversee: the home unit for the DMH, plus granted, headed and
--                     delegated units (P1-T03 unit_ids). The Operations Head's home unit (management)
--                     does not count (docs/04 §1: their reach is the units they are granted).
--   work departments  Departments whose work I oversee: the home department for Team Leads, plus granted,
--                     led and delegated departments (P1-T03 department_ids), plus every department of my
--                     work units. An employee's home department does not widen reach (the same rule as in
--                     can_see_brand).
--   project roles     The roles that §3 "Tasks and projects" gives a cell to, except the Founder, who reads
--                     everything: business_head, digital_marketing_head, operations_head, sales_head,
--                     sales_exec, sales_ops, account_manager, team_lead, employee. HR, Talent, Finance
--                     and the Portal Admin get no project reach from a person column (R1).

-- =====================================================================================================
-- A. Private building blocks
-- =====================================================================================================

create or replace function private.delivery_brand(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p_brand_id is not null
       and (public.manages_brand(p_brand_id)
            or (me.role not in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance')
                and public.can_see_brand(p_brand_id)))
    from private.me() me), false);
$$;

-- True when I am a member of the project or hold a live project grant, and my role is a project role
-- (R1). It reads project_members and access_grants only, never the project row, so the row form
-- can_see_project_row (projects_select) can use it (P1-T03 round 2: a select policy decides from the
-- row's own columns, never by looking the same row up by id, so INSERT ... RETURNING works).
create or replace function private.in_project_team(p_project_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'sales_exec',
                       'sales_ops', 'account_manager', 'team_lead', 'employee')
       and (exists (select 1 from public.project_members pm
                    where pm.project_id = p_project_id and pm.person_id = me.id)
            or exists (select 1 from public.access_grants g
                       where g.person_id = me.id and g.scope_type = 'project' and g.scope_id = p_project_id
                         and (g.expires_at is null or g.expires_at > now())))
    from private.me() me), false);
$$;

-- True when I own the project (looked up by id), am a member, or hold a live project grant, and my role
-- is a project role (R1). For the child tables of a project and for tasks.
create or replace function private.in_project(p_project_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select (me.role in ('business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'sales_exec',
                        'sales_ops', 'account_manager', 'team_lead', 'employee')
            and exists (select 1 from public.projects p where p.id = p_project_id and p.owner_id = me.id))
        or private.in_project_team(p_project_id)
    from private.me() me), false);
$$;

create or replace function private.work_unit_ids() returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.unit_ids(coalesce((select me.role = 'digital_marketing_head' from private.me() me), false));
$$;

create or replace function private.work_department_ids() returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  with ids (id) as (
    select unnest(private.department_ids(coalesce((select me.role = 'team_lead' from private.me() me), false)))
    union
    select d.id from public.departments d where d.unit_id = any (private.work_unit_ids())
  )
  select coalesce(array_agg(ids.id order by ids.id) filter (where ids.id is not null), '{}'::uuid[]) from ids;
$$;

-- "The X department", for department resources that belong to no brand (the creator database and its
-- outreach log). Counts the home, granted, led, delegated and overseen departments. The home department
-- counts for every role here, otherwise no influencer executive could keep the creator list they fill
-- (spec: filled by emp and tl).
create or replace function private.in_department(p_code text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.departments d
    where d.code = p_code
      and (d.id = any (private.department_ids(true)) or d.id = any (private.work_department_ids())));
$$;

-- The single list of tables whose audit rows the Portal Admin reads (BUILD_PLAN P1-T04; P1-T05
-- security M2). It holds:
--   * the Portal Admin's own administration: settings, integration_connections and imports (docs/04 §3
--     "Settings, alert thresholds" and "Integrations, imports, sync runs");
--   * the reference lists it writes: allowed_email_domains, business_units, departments, sectors and
--     services (P1-T03), role_profiles.home_page (spec), and alert_rules.
-- None of these tables has a hidden or personal-data column (pinned in 03_policy_shape_t04).
-- It never includes attachments or saved_views (they name business records), nor people or any
-- business table. Audit events without a table (sign_in, export, impersonate_view) belong to the
-- Founder. sync_runs is not audited (05_audit), so it is not listed.
create or replace function private.portal_admin_audit_tables() returns name[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{alert_rules,allowed_email_domains,business_units,departments,imports,integration_connections,role_profiles,sectors,services,settings}'::name[];
$$;

-- Settings the Portal Admin may change (docs/04 §3 "Settings, alert thresholds: Admin RW (no business
-- thresholds)"): platform plumbing only. Every other key belongs to the Founder and the Business Head
-- (BUILD_PLAN P1-T04): working_hours, timezone, cut-offs, SLAs, billing rules, page owners and so on.
create or replace function private.portal_admin_setting_keys() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{joiner_tools,notification_email_delay_min,people_sheets_folder,sheet_sync_minutes}'::text[];
$$;

-- Alerts the Portal Admin reads (docs/04 §3 Alerts: "integration only"): the spec/alert_rules.json
-- rules whose first responder is the Portal Admin.
create or replace function private.integration_alert_rules() returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select '{ad_account_disconnected,integration_stale,work_sheet_sync_failed}'::text[];
$$;

-- =====================================================================================================
-- B. Public helpers
-- =====================================================================================================

-- ---- departments ------------------------------------------------------------------------------------

create or replace function public.can_oversee_department(p_department_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_department_id = any (private.work_department_ids()), false);
$$;
comment on function public.can_oversee_department(uuid) is
  'The department is one whose work I oversee (work departments).';

-- A Team Lead of the department (docs/04 §3 "TL S W"): weekly summaries, task templates and hiring.
create or replace function public.can_lead_department(p_department_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'team_lead' and p_department_id = any (private.work_department_ids())
    from private.me() me), false);
$$;
comment on function public.can_lead_department(uuid) is 'I am a Team Lead and oversee the department.';

-- "Department reads" (task templates): top, the department's members, and those who oversee it.
create or replace function public.can_see_department(p_department_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or p_department_id = any (private.department_ids(true))
        or p_department_id = any (private.work_department_ids())
    from private.me() me), false);
$$;
comment on function public.can_see_department(uuid) is 'Department reads: top, members of the department, those who oversee it.';

-- ---- delivery data of a brand (agency, studio; brand-only blockers; link checks) ---------------------

-- docs/04 §3 "Content, ads, SEO, influencer, studio":
--   * Founder, Business Head and Head of Sales read everything;
--   * DMH, OH, AM, Team Lead and Employee are scoped;
--   * Sales executive, Sales Ops, HR, Talent, Finance and the Portal Admin get nothing.
-- The scope is either the brand (can_see_brand, without the commercial all-brands read of Sales Ops and
-- Finance) or the module's department among my work departments (spec rls notes, e.g. "Performance Ads
-- department"). p_department_code is performance_ads, social_media, seo, influencer, studio, or null.
create or replace function public.can_see_brand_work(p_brand_id uuid, p_department_code text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p_brand_id is not null and (
         me.role in ('founder', 'business_head', 'sales_head')
      or (me.role not in ('sales_ops', 'finance') and public.can_see_brand(p_brand_id))
      or exists (select 1 from public.departments d
                 where d.code = p_department_code and d.id = any (private.work_department_ids())))
    from private.me() me), false);
$$;
comment on function public.can_see_brand_work(uuid, text) is
  'docs/04 §3 Content, ads, SEO, influencer, studio R: Founder, BH, Head of Sales; the brand''s scoped readers; the module department.';

-- Writers (§3 W): the DMH, Team Leads and Employees within the same scope. The Founder, BH, OH, Head of
-- Sales and the AM only read (§3 R, S).
create or replace function public.can_edit_brand_work(p_brand_id uuid, p_department_code text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p_brand_id is not null
       and me.role in ('digital_marketing_head', 'team_lead', 'employee')
       and (public.can_see_brand(p_brand_id)
            or exists (select 1 from public.departments d
                       where d.code = p_department_code and d.id = any (private.work_department_ids())))
    from private.me() me), false);
$$;
comment on function public.can_edit_brand_work(uuid, text) is
  'docs/04 §3 Content, ads, SEO, influencer, studio W: DMH, TL, Employee in scope.';

-- ---- work: projects ----------------------------------------------------------------------------------

-- Spec rls note (projects): the brand visibility rules plus project_members; internal projects go by
-- unit and department. "Brand visibility" means the delivery part (delivery brands), not the commercial
-- all-brands read of Sales Ops and Finance (§3 Tasks and projects: Sales Ops O, Finance none).
-- Row form, for projects_select. It reads the row's own columns, so INSERT ... RETURNING and the new row
-- of an UPDATE are judged on their new values (P1-T03 QA D1 and round 2). The owner counts from the
-- column; members and grants are looked up in their own tables (private.in_project_team). The project
-- row itself is never looked up.
create or replace function public.can_see_project_row(p_id uuid, p_owner_id uuid, p_brand_id uuid,
                                                      p_department_id uuid, p_unit_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or (p_owner_id = me.id
            and me.role in ('business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'sales_exec',
                            'sales_ops', 'account_manager', 'team_lead', 'employee'))
        or private.in_project_team(p_id)
        or private.delivery_brand(p_brand_id)
        or p_department_id = any (private.work_department_ids())
        or p_unit_id = any (private.work_unit_ids())
    from private.me() me), false);
$$;
comment on function public.can_see_project_row(uuid, uuid, uuid, uuid, uuid) is
  'Projects (row form): top; owner, members, grants (project roles); delivery brands; work departments and units.';

-- Lookup form, for child tables.
create or replace function public.can_see_project(p_project_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_project_row(p.id, p.owner_id, p.brand_id, p.department_id, p.unit_id)
    from public.projects p
    where p.id = p_project_id), false);
$$;
comment on function public.can_see_project(uuid) is
  'Projects: top; owner, members, grants (project roles); delivery brands; work departments and units.';

-- Who may change an existing project (UPDATE USING):
--   * the Business Head;
--   * the DMH, OH or a Team Lead whose work departments hold the project's department (or, when it has
--     no department, whose work units hold its unit);
--   * the brand's AM.
create or replace function public.can_edit_project(p_project_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'business_head'
        or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
            and (p.department_id = any (private.work_department_ids())
                 or (p.department_id is null and p.unit_id = any (private.work_unit_ids()))))
        or (p.brand_id is not null and public.manages_brand(p.brand_id))
    from public.projects p, private.me() me
    where p.id = p_project_id), false);
$$;
comment on function public.can_edit_project(uuid) is 'Project writers: BH; DMH, OH, TL over its department or unit; the brand''s AM.';

-- The new row of a project, for INSERT and UPDATE WITH CHECK (p_id is null on insert). R2:
--   * the department belongs to the unit;
--   * the Business Head may write any consistent row;
--   * the DMH, OH or a Team Lead: the department is a work department (or, when it is null, the unit is a
--     work unit), AND the brand is null, a delivery brand, or unchanged from the stored row;
--   * the AM: the brand is theirs.
create or replace function public.can_write_project(p_id uuid, p_unit_id uuid, p_department_id uuid, p_brand_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select (p_department_id is null
            or exists (select 1 from public.departments d where d.id = p_department_id and d.unit_id = p_unit_id))
       and (me.role = 'business_head'
            or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
                and (p_department_id = any (private.work_department_ids())
                     or (p_department_id is null and p_unit_id = any (private.work_unit_ids())))
                and (p_brand_id is null or private.delivery_brand(p_brand_id) or p_brand_id = old.brand_id))
            or (p_brand_id is not null and public.manages_brand(p_brand_id)))
    from private.me() me
    left join public.projects old on old.id = p_id), false);
$$;
comment on function public.can_write_project(uuid, uuid, uuid, uuid) is
  'New project row: department in unit; BH; DMH, OH, TL in scope with a reachable (or unchanged) brand; the brand''s AM.';

-- Delivery records of a project (milestone work, defects, releases, incidents, evaluations): the
-- project's writers and the people in it (owner, members, grants; project roles only).
create or replace function public.can_work_on_project(p_project_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.can_edit_project(p_project_id) or private.in_project(p_project_id), false);
$$;
comment on function public.can_work_on_project(uuid) is 'Project writers and the people in the project.';

-- A release named on an incident or an evaluation belongs to the same project (R2).
create or replace function public.can_link_release(p_project_id uuid, p_release_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_release_id is null
    or exists (select 1 from public.releases r where r.id = p_release_id and r.project_id = p_project_id), false);
$$;
comment on function public.can_link_release(uuid, uuid) is 'The release, if set, belongs to the same project.';

-- ---- work: tasks -------------------------------------------------------------------------------------

-- Spec rls note (tasks): the assignee, reviewer and assigner; the department's Team Lead; managers up the
-- line; the Founder and the Business Head; brand members see the brand's tasks. docs/04 §3 adds:
--   * DMH, OH and Team Leads scoped (work departments);
--   * the AM scoped (own brands);
--   * employees see their own tasks, plus tasks of their delivery brands and their projects.
-- The people named on a task are its audience by design, whatever their role, so HR, Finance and the
-- Portal Admin get tasks too. Who may change those columns belongs to P1-T04b (column guards).
-- Row form, for tasks_select (see can_see_project_row).
create or replace function public.can_see_task_row(p_assignee_id uuid, p_reviewer_id uuid, p_assigned_by uuid,
                                                   p_department_id uuid, p_brand_id uuid, p_project_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or me.id in (p_assignee_id, p_reviewer_id, p_assigned_by)
        or (p_assignee_id is not null and public.in_line_of(p_assignee_id))
        or p_department_id = any (private.work_department_ids())
        or private.delivery_brand(p_brand_id)
        or (p_project_id is not null and private.in_project(p_project_id))
    from private.me() me), false);
$$;
comment on function public.can_see_task_row(uuid, uuid, uuid, uuid, uuid, uuid) is
  'Tasks (row form): top; assignee, reviewer, assigner; managers of the assignee; work departments; delivery brands; projects I am in.';

-- Lookup form, for child tables.
create or replace function public.can_see_task(p_task_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_task_row(t.assignee_id, t.reviewer_id, t.assigned_by, t.department_id, t.brand_id, t.project_id)
    from public.tasks t
    where t.id = p_task_id), false);
$$;
comment on function public.can_see_task(uuid) is
  'Tasks: top; assignee, reviewer, assigner; managers of the assignee; work departments; delivery brands; projects I am in.';

-- Who may change an existing task (UPDATE USING):
--   * the Business Head;
--   * the DMH, OH or a Team Lead over its department;
--   * the brand's AM;
--   * the assignee and the reviewer.
create or replace function public.can_edit_task(p_task_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'business_head'
        or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
            and t.department_id = any (private.work_department_ids()))
        or (t.brand_id is not null and public.manages_brand(t.brand_id))
        or me.id in (t.assignee_id, t.reviewer_id)
    from public.tasks t, private.me() me
    where t.id = p_task_id), false);
$$;
comment on function public.can_edit_task(uuid) is 'Task writers: BH; DMH, OH, TL over its department; the brand''s AM; assignee; reviewer.';

-- The new row of a task, for INSERT and UPDATE WITH CHECK (p_id is null on insert). R2:
--   The parents agree:
--     * the unit is the department's unit;
--     * the project is readable and belongs to the task's brand (or has no brand);
--     * the milestone is in the task's project.
--   And the writer reaches the scope:
--     * Business Head: any consistent row;
--     * DMH, OH, Team Lead: a work department AND a brand that is null, a delivery brand, or unchanged;
--     * the AM: their brand (docs/02 F8 "the AM on their brands"), any department;
--     * a task for oneself, on insert only: one of my departments and a null or delivery brand (F8);
--     * the assignee or reviewer moving the task along: department, brand, project, milestone, unit,
--       assignee and reviewer all unchanged.
create or replace function public.can_write_task(p_id uuid, p_department_id uuid, p_brand_id uuid,
                                                 p_project_id uuid, p_milestone_id uuid, p_unit_id uuid,
                                                 p_assignee_id uuid, p_reviewer_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select (p_unit_id is null
            or exists (select 1 from public.departments d where d.id = p_department_id and d.unit_id = p_unit_id))
       and (p_project_id is null
            or (public.can_see_project(p_project_id)
                and exists (select 1 from public.projects pr
                            where pr.id = p_project_id
                              and (pr.brand_id is null or pr.brand_id is not distinct from p_brand_id))))
       and (p_milestone_id is null
            or exists (select 1 from public.milestones m
                       where m.id = p_milestone_id and m.project_id is not distinct from p_project_id))
       and (me.role = 'business_head'
            or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
                and p_department_id = any (private.work_department_ids())
                and (p_brand_id is null or private.delivery_brand(p_brand_id) or p_brand_id = old.brand_id))
            or (p_brand_id is not null and public.manages_brand(p_brand_id))
            or (p_id is null and p_assignee_id = me.id
                and (p_department_id = any (private.department_ids(true))
                     or p_department_id = any (private.work_department_ids()))
                and (p_brand_id is null or private.delivery_brand(p_brand_id)))
            or (old.id is not null and me.id in (old.assignee_id, old.reviewer_id)
                and (old.department_id, old.brand_id, old.project_id, old.milestone_id, old.unit_id,
                     old.assignee_id, old.reviewer_id)
                    is not distinct from
                    (p_department_id, p_brand_id, p_project_id, p_milestone_id, p_unit_id,
                     p_assignee_id, p_reviewer_id)))
    from private.me() me
    left join public.tasks old on old.id = p_id), false);
$$;
comment on function public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid) is
  'New task row: parents agree; BH; DMH, OH, TL in scope; the brand''s AM; own task; assignee or reviewer with scope unchanged.';

-- ---- work: blockers ----------------------------------------------------------------------------------

-- Spec rls note (blockers): the same audience as the task or project. A blocker on a brand alone follows
-- the brand's delivery readers. The raiser and the owner read it when their role is a project role (R1).
-- needed_from_id does not widen reach (open question, like tasks.blocked_needed_from).
create or replace function public.can_see_blocker_for(p_task_id uuid, p_project_id uuid, p_brand_id uuid,
                                                      p_raised_by uuid, p_owner_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select (me.id in (p_raised_by, p_owner_id)
            and me.role in ('business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'sales_exec',
                            'sales_ops', 'account_manager', 'team_lead', 'employee'))
        or (p_task_id is not null and public.can_see_task(p_task_id))
        or (p_project_id is not null and public.can_see_project(p_project_id))
        or (p_task_id is null and p_project_id is null and public.can_see_brand_work(p_brand_id, null))
    from private.me() me), false);
$$;
comment on function public.can_see_blocker_for(uuid, uuid, uuid, uuid, uuid) is
  'Blockers: readers of the task or project (or the brand''s delivery readers); the raiser and owner (project roles).';

-- The scope of a blocker's new row (R2; p_id is null on insert). Either the scope (task, project, brand)
-- is unchanged from the stored row, or:
--   * with a task: the task is readable, and the project and brand, if set, are the task's;
--   * with a project and no task: I work on the project, and the brand, if set, is the project's;
--   * with a brand only: I write delivery data of the brand.
-- The policy also requires can_edit_blocker_for on the new row.
create or replace function public.can_raise_blocker_for(p_id uuid, p_task_id uuid, p_project_id uuid, p_brand_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    case
      when exists (select 1 from public.blockers b
                   where b.id = p_id
                     and (b.task_id, b.project_id, b.brand_id) is not distinct from (p_task_id, p_project_id, p_brand_id))
        then true
      when p_task_id is not null then
        public.can_see_task(p_task_id)
        and exists (select 1 from public.tasks t
                    where t.id = p_task_id
                      and (p_project_id is null or t.project_id = p_project_id)
                      and (p_brand_id is null or t.brand_id = p_brand_id))
      when p_project_id is not null then
        public.can_work_on_project(p_project_id)
        and (p_brand_id is null
             or exists (select 1 from public.projects pr where pr.id = p_project_id and pr.brand_id = p_brand_id))
      else public.can_edit_brand_work(p_brand_id, null)
    end, false);
$$;
comment on function public.can_raise_blocker_for(uuid, uuid, uuid, uuid) is
  'Blocker scope: unchanged, or a readable task (project and brand agree), a project I work on (brand agrees), or a brand I write for.';

-- Who may work an existing blocker (UPDATE USING): the raiser and owner (project roles), the task's or
-- project's writers, and the brand's writers for brand-only blockers.
create or replace function public.can_edit_blocker_for(p_task_id uuid, p_project_id uuid, p_brand_id uuid,
                                                       p_raised_by uuid, p_owner_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select (me.id in (p_raised_by, p_owner_id)
            and me.role in ('business_head', 'digital_marketing_head', 'operations_head', 'sales_head', 'sales_exec',
                            'sales_ops', 'account_manager', 'team_lead', 'employee'))
        or (p_task_id is not null and public.can_edit_task(p_task_id))
        or (p_task_id is null and p_project_id is not null and public.can_edit_project(p_project_id))
        or (p_task_id is null and p_project_id is null and public.can_edit_brand_work(p_brand_id, null))
    from private.me() me), false);
$$;
comment on function public.can_edit_blocker_for(uuid, uuid, uuid, uuid, uuid) is
  'Blocker writers: raiser and owner (project roles), the task''s or project''s writers, brand writers.';

-- ---- work: weekly department summaries -----------------------------------------------------------------

-- docs/04 §3 Weekly summaries:
--   * Founder and Business Head: R;
--   * DMH, OH and Team Leads: S, for their work departments;
--   * Head of Sales: S, for their own departments (home and granted);
--   * nobody else.
create or replace function public.can_see_department_summary(p_department_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
            and p_department_id = any (private.work_department_ids()))
        or (me.role = 'sales_head' and p_department_id = any (private.department_ids(true)))
    from private.me() me), false);
$$;
comment on function public.can_see_department_summary(uuid) is
  'docs/04 §3 Weekly summaries: Founder, BH; DMH, OH, TL for work departments; Head of Sales for their departments.';

-- ---- work: a person's daily work ---------------------------------------------------------------------

-- Content of a person's daily work (docs/04 §6 Daily update content; docs/02 F10): the person, their line
-- (in_line_of), the Founder and the Business Head. HR is not included: HR gets submitted_at and is_late
-- only.
create or replace function public.can_see_person_work(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p_person_id is not null and (me.role in ('founder', 'business_head') or public.in_line_of(p_person_id))
    from private.me() me), false);
$$;
comment on function public.can_see_person_work(uuid) is
  'Daily work content: the person, their line, Founder, Business Head (not HR, docs/04 §6).';

create or replace function public.can_see_daily_update(p_daily_update_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_person_work(du.person_id) from public.daily_updates du where du.id = p_daily_update_id), false);
$$;
comment on function public.can_see_daily_update(uuid) is 'The content of this daily update (see can_see_person_work).';

create or replace function public.can_edit_daily_update(p_daily_update_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select du.person_id = me.id from public.daily_updates du, private.me() me where du.id = p_daily_update_id), false);
$$;
comment on function public.can_edit_daily_update(uuid) is 'The author of this daily update (docs/04 §3 Daily updates O W).';

-- A daily update line (R2): the task, if set, is readable; the brand, if set, is the task's brand or one
-- of my delivery brands.
create or replace function public.can_log_daily_item(p_task_id uuid, p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
        (p_task_id is null or public.can_see_task(p_task_id))
    and (p_brand_id is null
         or exists (select 1 from public.tasks t where t.id = p_task_id and t.brand_id = p_brand_id)
         or private.delivery_brand(p_brand_id)), false);
$$;
comment on function public.can_log_daily_item(uuid, uuid) is
  'Daily update line: a readable task; a brand that is the task''s or one I deliver for.';

-- ---- work: meetings ----------------------------------------------------------------------------------

-- Spec rls note (meetings): participants; the organiser; the Head of Sales for client calls; managers of
-- the participants; the Founder and the Business Head. in_line_of covers the participant themself and
-- their line.
-- Row form, for meetings_select (see can_see_project_row). Participants are looked up by id.
create or replace function public.can_see_meeting_row(p_id uuid, p_kind public.meeting_kind, p_organizer_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or p_organizer_id = me.id
        or (me.role = 'sales_head' and p_kind = 'client_call')
        or (p_organizer_id is not null and public.in_line_of(p_organizer_id))
        or exists (select 1 from public.meeting_participants mp
                   where mp.meeting_id = p_id and mp.person_id is not null and public.in_line_of(mp.person_id))
    from private.me() me), false);
$$;
comment on function public.can_see_meeting_row(uuid, public.meeting_kind, uuid) is
  'Meetings (row form): top; organiser and participants and their line; Head of Sales for client calls.';

-- Lookup form, for meeting_participants and the dispatcher.
create or replace function public.can_see_meeting(p_meeting_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_meeting_row(m.id, m.kind, m.organizer_id) from public.meetings m where m.id = p_meeting_id), false);
$$;
comment on function public.can_see_meeting(uuid) is
  'Meetings: top; organiser and participants and their line; Head of Sales for client calls.';

-- The organiser writes the meeting and its participant list (calendar ownership, docs/02 F16).
create or replace function public.can_edit_meeting(p_meeting_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select m.organizer_id = me.id from public.meetings m, private.me() me where m.id = p_meeting_id), false);
$$;
comment on function public.can_edit_meeting(uuid) is 'The meeting''s organiser.';

-- External guests' email addresses (pii): the organiser, internal participants, the Founder, the Business
-- Head, and the Head of Sales on client calls. The participants' managers see the row but not the address.
create or replace function public.can_see_meeting_guests(p_meeting_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or m.organizer_id = me.id
        or (me.role = 'sales_head' and m.kind = 'client_call')
        or exists (select 1 from public.meeting_participants mp where mp.meeting_id = m.id and mp.person_id = me.id)
    from public.meetings m, private.me() me
    where m.id = p_meeting_id), false);
$$;
comment on function public.can_see_meeting_guests(uuid) is
  'External guest emails: organiser, internal participants, Founder, BH, Head of Sales on client calls.';

-- A meeting's parents (R2): each parent that is set is readable, and the opportunity and the project
-- agree with the brand when both are set.
create or replace function public.can_link_meeting(p_brand_id uuid, p_opportunity_id uuid, p_project_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
        (p_brand_id is null or public.can_see_brand(p_brand_id))
    and (p_opportunity_id is null
         or (public.can_see_opportunity(p_opportunity_id)
             and (p_brand_id is null
                  or exists (select 1 from public.opportunities o
                             where o.id = p_opportunity_id and o.brand_id is not distinct from p_brand_id))))
    and (p_project_id is null
         or (public.can_see_project(p_project_id)
             and (p_brand_id is null
                  or exists (select 1 from public.projects pr
                             where pr.id = p_project_id and pr.brand_id is not distinct from p_brand_id)))), false);
$$;
comment on function public.can_link_meeting(uuid, uuid, uuid) is
  'Meeting parents: readable brand, opportunity and project, agreeing on the brand.';

-- ---- work: handoffs ----------------------------------------------------------------------------------

-- Spec rls note (handoffs): both departments, their managers, the Operations Head, the Founder and the
-- Business Head. TODO(Q-35) default: the Operations Head sees cross-department handoffs everywhere.
-- "Both departments" means their members (home, granted, led, delegated) and those who oversee them.
-- The requester (pinned to the caller on insert) and their line also read it.
create or replace function public.can_see_handoff_for(p_from uuid, p_to uuid, p_requested_by uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'operations_head')
        or (p_requested_by is not null and public.in_line_of(p_requested_by))
        or p_from = any (private.department_ids(true)) or p_to = any (private.department_ids(true))
        or p_from = any (private.work_department_ids()) or p_to = any (private.work_department_ids())
    from private.me() me), false);
$$;
comment on function public.can_see_handoff_for(uuid, uuid, uuid) is
  'Handoffs: top, Operations Head, both departments and those who oversee them, the requester and their line.';

-- Who may change an existing handoff (UPDATE USING: accept, decline, done; docs/02 F9): the Business
-- Head, the Operations Head, the requester, and the DMH or a Team Lead overseeing either department.
create or replace function public.can_edit_handoff_for(p_from uuid, p_to uuid, p_requested_by uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('business_head', 'operations_head')
        or p_requested_by = me.id
        or (me.role in ('digital_marketing_head', 'team_lead')
            and (p_from = any (private.work_department_ids()) or p_to = any (private.work_department_ids())))
    from private.me() me), false);
$$;
comment on function public.can_edit_handoff_for(uuid, uuid, uuid) is
  'Handoff writers: Business Head, Operations Head, the requester, DMH or TL overseeing either department.';

-- The new row of a handoff (R2; p_id is null on insert).
-- Parents: either the task and brand are unchanged from the stored row, or the task, if set, is readable
-- and the brand, if set, is the task's brand or a brand whose delivery I read. (The Operations Head sees
-- every handoff but not every task, so a handoff they only move along keeps its task as it is.)
-- And one of these holds:
--   * Business Head or Operations Head: any departments;
--   * a new request: I am the requester and the from-department is mine;
--   * an existing handoff (the requester, or the DMH or a TL over either department): departments,
--     brand, task and requester are all unchanged.
create or replace function public.can_write_handoff(p_id uuid, p_from uuid, p_to uuid, p_brand_id uuid,
                                                    p_task_id uuid, p_requested_by uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select ((old.id is not null and (old.task_id, old.brand_id) is not distinct from (p_task_id, p_brand_id))
            or ((p_task_id is null or public.can_see_task(p_task_id))
                and (p_brand_id is null
                     or exists (select 1 from public.tasks t where t.id = p_task_id and t.brand_id = p_brand_id)
                     or public.can_see_brand_work(p_brand_id, null))))
       and (me.role in ('business_head', 'operations_head')
            or (p_id is null and p_requested_by = me.id
                and (p_from = any (private.department_ids(true)) or p_from = any (private.work_department_ids())))
            or (old.id is not null
                and (old.from_department_id, old.to_department_id, old.brand_id, old.task_id, old.requested_by)
                    is not distinct from (p_from, p_to, p_brand_id, p_task_id, p_requested_by)
                and public.can_edit_handoff_for(old.from_department_id, old.to_department_id, old.requested_by)))
    from private.me() me
    left join public.handoffs old on old.id = p_id), false);
$$;
comment on function public.can_write_handoff(uuid, uuid, uuid, uuid, uuid, uuid) is
  'New handoff row: readable task, agreeing brand; BH, OH; a request from my department; others keep the scope unchanged.';

-- ---- work: reviews -----------------------------------------------------------------------------------

-- Who may record a review decision: the reviewer roles (reviews.reviewer_id and decision are filled by tl
-- and am; docs/04 §3 S W roles), or the reviewer named on the task. The policy also requires
-- can_see_record on the reviewed record, checked as the caller (see can_see_record).
create or replace function public.can_review(p_record_type text, p_record_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('business_head', 'digital_marketing_head', 'operations_head', 'account_manager', 'team_lead')
        or (p_record_type = 'task'
            and exists (select 1 from public.tasks t where t.id = p_record_id and t.reviewer_id = me.id))
    from private.me() me), false);
$$;
comment on function public.can_review(text, uuid) is
  'Reviewers: BH, DMH, OH, AM, TL, or the reviewer named on the task.';

-- ---- studio ------------------------------------------------------------------------------------------

-- Studio items: the brand's studio readers, plus the owner when the owner's role does studio work (R1).
create or replace function public.can_see_studio_item_row(p_brand_id uuid, p_owner_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_brand_work(p_brand_id, 'studio')
        or (p_owner_id = me.id and me.role in ('digital_marketing_head', 'operations_head', 'team_lead', 'employee'))
    from private.me() me), false);
$$;
comment on function public.can_see_studio_item_row(uuid, uuid) is
  'Studio items (row form): readers of the brand''s studio work; the owner (delivery roles).';

create or replace function public.can_see_studio_item(p_studio_item_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_studio_item_row(s.brand_id, s.owner_id) from public.studio_items s where s.id = p_studio_item_id), false);
$$;
comment on function public.can_see_studio_item(uuid) is 'Readers of the studio item''s brand (studio); its owner (delivery roles).';

-- A studio item's SOW line belongs to a SOW of the item's brand (R2).
create or replace function public.can_link_studio_item(p_brand_id uuid, p_sow_item_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_sow_item_id is null
    or exists (select 1 from public.sow_items si join public.sows s on s.id = si.sow_id
               where si.id = p_sow_item_id and s.brand_id = p_brand_id), false);
$$;
comment on function public.can_link_studio_item(uuid, uuid) is 'The SOW line, if set, is in a SOW of the same brand.';

-- ---- agency: performance ads -------------------------------------------------------------------------

create or replace function public.can_see_ad_account(p_ad_account_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_brand_work(a.brand_id, 'performance_ads') from public.ad_accounts a where a.id = p_ad_account_id), false);
$$;
comment on function public.can_see_ad_account(uuid) is 'Same as the ad account''s brand (performance ads).';

create or replace function public.can_edit_ad_account(p_ad_account_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_edit_brand_work(a.brand_id, 'performance_ads') from public.ad_accounts a where a.id = p_ad_account_id), false);
$$;
comment on function public.can_edit_ad_account(uuid) is 'Writers of the ad account''s brand (performance ads).';

-- An ad record's campaign belongs to its ad account (R2).
create or replace function public.can_link_ad_campaign(p_ad_account_id uuid, p_campaign_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_campaign_id is null
    or exists (select 1 from public.ad_campaigns c where c.id = p_campaign_id and c.ad_account_id = p_ad_account_id), false);
$$;
comment on function public.can_link_ad_campaign(uuid, uuid) is 'The campaign, if set, belongs to the ad account.';

-- An ad creative's studio item is readable and belongs to the ad account's brand (R2).
create or replace function public.can_link_ad_creative(p_ad_account_id uuid, p_studio_item_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_studio_item_id is null
    or (public.can_see_studio_item(p_studio_item_id)
        and exists (select 1 from public.studio_items s join public.ad_accounts a on a.brand_id = s.brand_id
                    where s.id = p_studio_item_id and a.id = p_ad_account_id)), false);
$$;
comment on function public.can_link_ad_creative(uuid, uuid) is 'The studio item, if set, is readable and of the ad account''s brand.';

-- ---- agency: social and content ------------------------------------------------------------------------

create or replace function public.can_see_social_account(p_social_account_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_brand_work(s.brand_id, 'social_media') from public.social_accounts s where s.id = p_social_account_id), false);
$$;
comment on function public.can_see_social_account(uuid) is 'Same as the social account''s brand (social media).';

-- Content items: brand visibility, the Social Media department, and Studio for linked items (spec). The
-- owner and the designer also read it when their role does delivery work (R1).
create or replace function public.can_see_content_item_row(p_brand_id uuid, p_studio_item_id uuid,
                                                           p_owner_id uuid, p_designer_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_brand_work(p_brand_id, 'social_media')
        or (p_studio_item_id is not null and public.can_see_studio_item(p_studio_item_id))
        or (me.id in (p_owner_id, p_designer_id)
            and me.role in ('digital_marketing_head', 'operations_head', 'team_lead', 'employee'))
    from private.me() me), false);
$$;
comment on function public.can_see_content_item_row(uuid, uuid, uuid, uuid) is
  'Content: brand social readers; readers of the linked studio item; owner and designer (delivery roles).';

-- A content item's social account and studio item belong to its brand (R2).
create or replace function public.can_link_content(p_brand_id uuid, p_social_account_id uuid, p_studio_item_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
        (p_social_account_id is null
         or exists (select 1 from public.social_accounts s where s.id = p_social_account_id and s.brand_id = p_brand_id))
    and (p_studio_item_id is null
         or exists (select 1 from public.studio_items s where s.id = p_studio_item_id and s.brand_id = p_brand_id)), false);
$$;
comment on function public.can_link_content(uuid, uuid, uuid) is 'The social account and studio item, if set, are of the same brand.';

-- ---- agency: SEO -------------------------------------------------------------------------------------

create or replace function public.can_see_seo_site(p_site_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_brand_work(s.brand_id, 'seo') from public.seo_sites s where s.id = p_site_id), false);
$$;
comment on function public.can_see_seo_site(uuid) is 'Same as the site''s brand (SEO).';

create or replace function public.can_edit_seo_site(p_site_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_edit_brand_work(s.brand_id, 'seo') from public.seo_sites s where s.id = p_site_id), false);
$$;
comment on function public.can_edit_seo_site(uuid) is 'Writers of the site''s brand (SEO).';

-- ---- agency: influencer ------------------------------------------------------------------------------

create or replace function public.can_see_influencer_campaign(p_campaign_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_brand_work(c.brand_id, 'influencer') from public.influencer_campaigns c where c.id = p_campaign_id), false);
$$;
comment on function public.can_see_influencer_campaign(uuid) is 'Same as the campaign''s brand (influencer).';

create or replace function public.can_edit_influencer_campaign(p_campaign_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_edit_brand_work(c.brand_id, 'influencer') from public.influencer_campaigns c where c.id = p_campaign_id), false);
$$;
comment on function public.can_edit_influencer_campaign(uuid) is 'Writers of the campaign''s brand (influencer).';

-- The brand's AM on a campaign's creators (spec: campaign_creators.status is filled by emp, tl and am).
-- Row level only: which columns the AM may change belongs to P1-T04b.
create or replace function public.can_approve_campaign_creator(p_campaign_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.manages_brand(c.brand_id) from public.influencer_campaigns c where c.id = p_campaign_id), false);
$$;
comment on function public.can_approve_campaign_creator(uuid) is 'The AM of the campaign''s brand.';

-- The creator database and outreach log (spec rls note, creators): the Influencer department, the DMH,
-- the Founder and the Business Head. docs/04 §3 adds the Head of Sales (influencer R).
create or replace function public.can_see_influencer_pool() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'sales_head', 'digital_marketing_head')
        or private.in_department('influencer')
    from private.me() me), false);
$$;
comment on function public.can_see_influencer_pool() is
  'The creator database and outreach log: Founder, BH, Head of Sales, DMH, the Influencer department.';

-- Writers: the DMH, or a Team Lead or Employee of the Influencer department (spec: filled by emp and tl).
create or replace function public.can_edit_influencer_pool() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('digital_marketing_head', 'team_lead', 'employee') and private.in_department('influencer')
    from private.me() me), false);
$$;
comment on function public.can_edit_influencer_pool() is 'DMH, TL or Employee of the Influencer department.';

-- A creator row: the pool readers, or anyone who sees a campaign the creator is in (§3 scoped readers).
create or replace function public.can_see_creator(p_creator_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.can_see_influencer_pool()
      or exists (select 1 from public.campaign_creators cc
                 join public.influencer_campaigns ic on ic.id = cc.campaign_id
                 where cc.creator_id = p_creator_id and public.can_see_brand_work(ic.brand_id, 'influencer')), false);
$$;
comment on function public.can_see_creator(uuid) is 'Creator rows: the pool readers, or readers of a campaign the creator is in.';

-- Creator contact fields (docs/04 §6): the Influencer department and the DMH, plus the Founder and the
-- Business Head (docs/04 §1, as P1-T03 did for client contacts). Not the Head of Sales, and not campaign
-- readers.
create or replace function public.can_see_creator_contacts() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'digital_marketing_head') or private.in_department('influencer')
    from private.me() me), false);
$$;
comment on function public.can_see_creator_contacts() is
  'docs/04 §6 creator contact fields: Influencer department, DMH (+ Founder, Business Head).';

-- An outreach row's parents (R2):
--   * the creator is readable;
--   * the campaign, if set, is readable;
--   * the brand, if set, is the campaign's brand (or, with no campaign, a brand whose influencer work I
--     read).
create or replace function public.can_link_outreach(p_creator_id uuid, p_brand_id uuid, p_campaign_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
        public.can_see_creator(p_creator_id)
    and (p_campaign_id is null
         or (public.can_see_influencer_campaign(p_campaign_id)
             and (p_brand_id is null
                  or exists (select 1 from public.influencer_campaigns c
                             where c.id = p_campaign_id and c.brand_id = p_brand_id))))
    and (p_brand_id is null or p_campaign_id is not null or public.can_see_brand_work(p_brand_id, 'influencer')), false);
$$;
comment on function public.can_link_outreach(uuid, uuid, uuid) is
  'Outreach parents: readable creator; readable campaign; brand agreeing with the campaign (or readable).';

-- ---- insight -----------------------------------------------------------------------------------------

create or replace function public.can_see_competitor(p_competitor_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_brand(c.brand_id) from public.competitors c where c.id = p_competitor_id), false);
$$;
comment on function public.can_see_competitor(uuid) is 'Same as the competitor''s brand (can_see_brand).';

-- Insight writers (spec filled-by: am and tl, plus dmh for budget status; docs/04 §3 has no Insight
-- row): the Business Head, the brand's AM, and the DMH or a Team Lead who reads the brand. The Founder
-- reads only.
create or replace function public.can_edit_insight(p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p_brand_id is not null and (
         me.role = 'business_head'
      or public.manages_brand(p_brand_id)
      or (me.role in ('digital_marketing_head', 'team_lead') and public.can_see_brand(p_brand_id)))
    from private.me() me), false);
$$;
comment on function public.can_edit_insight(uuid) is
  'Insight writers: Business Head, the brand''s AM, DMH or Team Lead reading the brand.';

-- Competitor snapshots: the insight writers of the competitor's brand, plus employees who read the brand
-- (spec: snapshots are filled by emp and by the Ad Library integration).
create or replace function public.can_edit_competitor(p_competitor_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_edit_insight(c.brand_id) or (me.role = 'employee' and public.can_see_brand(c.brand_id))
    from public.competitors c, private.me() me
    where c.id = p_competitor_id), false);
$$;
comment on function public.can_edit_competitor(uuid) is
  'Snapshot writers: insight writers of the competitor''s brand, and employees who read the brand.';

-- ---- management --------------------------------------------------------------------------------------

-- Decisions (spec: the Founder, the Business Head, the raiser and the people named). The decider is the
-- Founder or the Business Head, who already read every decision. The raiser (owner_id) reads it when
-- their role is one that raises decisions (§3: DMH, OH, Head of Sales, AM, Team Lead) (R1).
create or replace function public.can_see_decision_row(p_owner_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or (p_owner_id = me.id
            and me.role in ('digital_marketing_head', 'operations_head', 'sales_head', 'account_manager', 'team_lead'))
    from private.me() me), false);
$$;
comment on function public.can_see_decision_row(uuid) is 'Decisions: Founder, BH; the raiser (raiser roles).';

-- The new row of a decision (R2): the Founder or the Business Head (§3 RW), or a raiser in their own
-- name; and the brand, if set, is one I read.
create or replace function public.can_raise_decision(p_owner_id uuid, p_brand_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select (me.role in ('founder', 'business_head')
            or (p_owner_id = me.id
                and me.role in ('digital_marketing_head', 'operations_head', 'sales_head', 'account_manager', 'team_lead')))
       and (p_brand_id is null or public.can_see_brand(p_brand_id))
    from private.me() me), false);
$$;
comment on function public.can_raise_decision(uuid, uuid) is
  'Decision rows: Founder, BH, or a raiser in their own name; a readable brand.';

-- KPI targets and measurements (spec rls note): a person reads their own, managers read their teams, and
-- the Founder, Business Head and HR read everything. scope_type is person, department or unit. The role
-- and company scopes are read by the Founder, the Business Head and HR only (people see their targets in
-- their measurements).
create or replace function public.can_see_kpi_scope(p_scope_type text, p_scope_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'hr')
        or (p_scope_type = 'person' and p_scope_id is not null and public.in_line_of(p_scope_id))
        or (p_scope_type = 'department' and p_scope_id = any (private.work_department_ids()))
        or (p_scope_type = 'unit' and p_scope_id = any (private.work_unit_ids()))
    from private.me() me), false);
$$;
comment on function public.can_see_kpi_scope(text, uuid) is
  'KPI scope: top and HR all; a person and their line; departments and units I oversee.';

-- Targets (docs/04 §3 KPIs and targets: Founder RW, BH RW, TL "S W targets"). A Team Lead sets targets
-- for people below them (not for themself) and for the departments they oversee.
create or replace function public.can_edit_kpi_scope(p_scope_type text, p_scope_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or (me.role = 'team_lead'
            and ((p_scope_type = 'person' and p_scope_id is not null and p_scope_id <> me.id and public.in_line_of(p_scope_id))
                 or (p_scope_type = 'department' and p_scope_id = any (private.work_department_ids()))))
    from private.me() me), false);
$$;
comment on function public.can_edit_kpi_scope(text, uuid) is
  'KPI targets: Founder, BH; a Team Lead for their team (not self) and departments they oversee.';

-- Performance reviews (docs/04 §6): the employee once submitted, the reviewer, line managers, HR, the
-- Founder and the Business Head. The named reviewer reads it when their role reviews people (R1).
create or replace function public.can_see_performance_review_row(p_person_id uuid, p_reviewer_id uuid,
                                                                 p_status public.perf_review_status)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'hr')
        or (p_reviewer_id = me.id
            and me.role in ('digital_marketing_head', 'operations_head', 'sales_head', 'team_lead'))
        or (p_person_id <> me.id and public.in_line_of(p_person_id))
        or (p_person_id = me.id and p_status in ('submitted', 'acknowledged'))
    from private.me() me), false);
$$;
comment on function public.can_see_performance_review_row(uuid, uuid, public.perf_review_status) is
  'docs/04 §6 performance review: employee after submit, reviewer, line managers, HR, Founder, BH.';

-- Writes (docs/04 §3 Performance reviews: HR RW, Team Lead S W). Used both as USING (stored values) and
-- as WITH CHECK (new values), compared with the stored row (R2):
--   * HR: anything;
--   * the named reviewer (reviewer roles), or a Team Lead above the person: person and reviewer
--     unchanged;
--   * the employee, on a submitted or acknowledged review: person and reviewer unchanged, and the status
--     stays submitted or acknowledged (so they can acknowledge it).
-- Which columns each role may change belongs to P1-T04b.
create or replace function public.can_write_performance_review(p_id uuid, p_person_id uuid, p_reviewer_id uuid,
                                                               p_status public.perf_review_status) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'hr'
        or (old.id is not null
            and old.person_id = p_person_id and old.reviewer_id is not distinct from p_reviewer_id
            and ((p_reviewer_id = me.id
                  and me.role in ('digital_marketing_head', 'operations_head', 'sales_head', 'team_lead'))
                 or (me.role = 'team_lead' and p_person_id <> me.id and public.in_line_of(p_person_id))
                 or (p_person_id = me.id
                     and old.status in ('submitted', 'acknowledged') and p_status in ('submitted', 'acknowledged'))))
    from private.me() me
    left join public.performance_reviews old on old.id = p_id), false);
$$;
comment on function public.can_write_performance_review(uuid, uuid, uuid, public.perf_review_status) is
  'HR; the reviewer or a TL above the person (person and reviewer unchanged); the employee acknowledging.';

-- ---- people ------------------------------------------------------------------------------------------

-- Someone above the person in the manager chain, not the person themself (docs/02 F21: the manager
-- decides leave). TODO(Q-19) default: the Team Lead's manager covers, then the Business Head.
create or replace function public.can_manage_person(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p_person_id is not null and p_person_id <> me.id and public.in_line_of(p_person_id)
    from private.me() me), false);
$$;
comment on function public.can_manage_person(uuid) is 'I am above the person in the manager chain (not the person).';

-- Joiner checklist items (spec: HR, the joiner, their manager, and the Portal Admin for access items):
-- the joiner, their line, HR, the item's owner (set by HR only), and the Portal Admin for category it.
create or replace function public.can_see_onboarding_item(p_person_id uuid, p_owner_id uuid, p_category text)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'hr'
        or p_owner_id = me.id
        or public.in_line_of(p_person_id)
        or (me.role = 'portal_admin' and p_category = 'it')
    from private.me() me), false);
$$;
comment on function public.can_see_onboarding_item(uuid, uuid, text) is
  'Joiner items: the joiner, their line, HR, the item''s owner, the Portal Admin for it items.';

-- Joiner setups (spec: HR, the Founder and the Business Head; the planned manager reads it after
-- Create). The planned manager counts when their role can have reports (R1).
create or replace function public.can_see_joiner_setup_row(p_status public.joiner_setup_status, p_manager_id uuid)
  returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'hr')
        or (p_status = 'created' and p_manager_id = me.id
            and me.role not in ('sales_exec', 'sales_ops', 'employee', 'portal_admin'))
    from private.me() me), false);
$$;
comment on function public.can_see_joiner_setup_row(public.joiner_setup_status, uuid) is
  'Joiner setups: HR, Founder, BH; the planned manager after Create (roles that can have reports).';

-- Setup requests (spec: HR, the approver, the new joiner's manager, the Founder and the Business Head).
-- The approver counts when their role decides setup requests (docs/04 §7) (R1). "The manager" means the
-- person's line.
create or replace function public.can_see_setup_request_row(p_person_id uuid, p_approver_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'hr')
        or (p_approver_id = me.id
            and me.role in ('digital_marketing_head', 'operations_head', 'sales_head', 'account_manager', 'team_lead'))
        or public.can_manage_person(p_person_id)
    from private.me() me), false);
$$;
comment on function public.can_see_setup_request_row(uuid, uuid) is
  'Setup requests: HR, Founder, BH, the approver (approver roles), the person''s line.';

-- Requisitions (spec: Talent, HR, the department's Team Lead, the Founder and the Business Head).
create or replace function public.can_see_requisition(p_department_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'hr', 'talent') or public.can_lead_department(p_department_id)
    from private.me() me), false);
$$;
comment on function public.can_see_requisition(uuid) is
  'Requisitions: Founder, BH, HR, Talent, the department''s Team Lead.';

-- docs/04 §3 Hiring W: the Business Head, Talent, and the department's Team Lead.
create or replace function public.can_edit_requisition(p_department_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('business_head', 'talent') or public.can_lead_department(p_department_id)
    from private.me() me), false);
$$;
comment on function public.can_edit_requisition(uuid) is 'Business Head, Talent, the department''s Team Lead.';

create or replace function public.can_see_candidates_of(p_requisition_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_requisition(r.department_id) from public.requisitions r where r.id = p_requisition_id), false);
$$;
comment on function public.can_see_candidates_of(uuid) is 'Candidates: as their requisition.';

create or replace function public.can_edit_candidates_of(p_requisition_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_edit_requisition(r.department_id) from public.requisitions r where r.id = p_requisition_id), false);
$$;
comment on function public.can_edit_candidates_of(uuid) is 'Business Head, Talent, the hiring Team Lead (docs/04 §3 Hiring W).';

-- A candidate's email address (pii): Talent and HR, plus the Founder and the Business Head. Not the
-- hiring Team Lead.
create or replace function public.can_see_candidate_contacts() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select me.role in ('founder', 'business_head', 'hr', 'talent') from private.me() me), false);
$$;
comment on function public.can_see_candidate_contacts() is 'Candidate email: Founder, BH, HR, Talent.';

-- A person's Google Sheet, with its columns and rows (docs/04 §7): the person, their line, HR, the
-- Founder and the Business Head. The Portal Admin reads only the status fields of work_sheets, through
-- its own policy branch.
create or replace function public.can_see_work_sheet(p_work_sheet_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.can_see_person(ws.person_id) from public.work_sheets ws where ws.id = p_work_sheet_id), false);
$$;
comment on function public.can_see_work_sheet(uuid) is 'docs/04 §7: the person, their line, HR, Founder, BH.';

-- ---- collab ------------------------------------------------------------------------------------------

-- The owner-based part of alert visibility (spec: the owner, people up the owner's line, the Founder and
-- the Business Head; docs/04 §3 Alerts: Portal Admin "integration only"). owner_id is written only by
-- the alert engine and by people above the owner (alerts_update). The record-based part ("anyone who can
-- see the record") is in the policy itself, through can_see_record run as the caller.
create or replace function public.can_see_alert_for(p_owner_id uuid, p_rule_code text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or public.in_line_of(p_owner_id)
        or (me.role = 'portal_admin' and p_rule_code = any (private.integration_alert_rules()))
    from private.me() me), false);
$$;
comment on function public.can_see_alert_for(uuid, text) is
  'Alerts: top; the owner and their line; the Portal Admin for integration rules.';

-- Access requests (spec: the requester, their Team Lead and delegates, the Founder, the Business Head and
-- the Portal Admin). Deciders: the requester's line, and a Team Lead whose departments (home, granted,
-- led, delegated) include the requester's home department. Decisions themselves go through a definer RPC
-- (a later task).
create or replace function public.can_decide_access_request(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or public.can_manage_person(p_person_id)
        or (me.role = 'team_lead'
            and exists (select 1 from public.people p
                        where p.id = p_person_id and p.id <> me.id
                          and p.department_id = any (private.department_ids(true))))
    from private.me() me), false);
$$;
comment on function public.can_decide_access_request(uuid) is
  'Founder, BH, the requester''s line, and the Team Lead of the requester''s department.';

-- The dispatcher used by alerts, alert_events, attachments and reviews (and by threads in P1-T09): can
-- the caller see this record?
-- It is SECURITY INVOKER on purpose. It reads the record's own table as the caller, so the answer is
-- exactly that table's RLS and can never drift from it. Do not call it from a security definer function:
-- it would then run as the owner and see everything. Policies call it directly.
-- 'person' means records about the person (can_see_person: self, line, HR, top), not the directory, so
-- person-level records never reach everyone (docs/03 §1 restricted records). Unknown record types are
-- refused, including 'page' and 'kpi', which P1-T09 adds.
-- 'alert' is refused (LOG P1-T04 decision 9). alerts_select calls this function, so reading alerts here
-- would recurse without end. An alert about another alert is read through its owner (can_see_alert_for)
-- only, and alert_events reads alerts directly (03_rls_collab). The rule holds for every table whose
-- select policy calls this function (alerts, reviews, attachments; threads in P1-T09): none of them is
-- in the map below.
create or replace function public.can_see_record(p_record_type text, p_record_id uuid) returns boolean
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_table text;
  v_ok boolean;
begin
  if p_record_id is null or public.current_person_id() is null or p_record_type = 'alert' then
    return false;
  end if;
  if p_record_type = 'person' then
    return public.can_see_person(p_record_id);
  end if;
  v_table := case p_record_type
    when 'task' then 'tasks'                         when 'project' then 'projects'
    when 'milestone' then 'milestones'               when 'blocker' then 'blockers'
    when 'handoff' then 'handoffs'                   when 'meeting' then 'meetings'
    when 'daily_update' then 'daily_updates'         when 'department_summary' then 'department_summaries'
    when 'brand' then 'brands'                       when 'client_issue' then 'client_issues'
    when 'contract' then 'contracts'                 when 'sow' then 'sows'
    when 'sow_item' then 'sow_items'                 when 'monthly_deliverable' then 'monthly_deliverables'
    when 'onboarding_item' then 'onboarding_items'   when 'opportunity' then 'opportunities'
    when 'call' then 'calls'                         when 'growth_plan' then 'growth_plans'
    when 'proposal' then 'proposals'                 when 'invoice' then 'invoices'
    when 'payment' then 'payments'                   when 'ad_account' then 'ad_accounts'
    when 'ad_campaign' then 'ad_campaigns'           when 'ad_creative' then 'ad_creatives'
    when 'social_account' then 'social_accounts'     when 'content_item' then 'content_items'
    when 'seo_site' then 'seo_sites'                 when 'seo_issue' then 'seo_issues'
    when 'creator' then 'creators'                   when 'influencer_campaign' then 'influencer_campaigns'
    when 'campaign_creator' then 'campaign_creators' when 'studio_item' then 'studio_items'
    when 'defect' then 'defects'                     when 'release' then 'releases'
    when 'incident' then 'incidents'                 when 'evaluation' then 'evaluations'
    when 'competitor' then 'competitors'             when 'recommendation' then 'recommendations'
    when 'budget_plan' then 'budget_plans'           when 'client_report' then 'client_reports'
    when 'decision' then 'decisions'                 when 'performance_review' then 'performance_reviews'
    when 'requisition' then 'requisitions'           when 'candidate' then 'candidates'
    when 'leave_request' then 'leave_requests'       when 'hr_request' then 'hr_requests'
    when 'joiner_setup' then 'joiner_setups'         when 'setup_request' then 'setup_requests'
    when 'work_sheet' then 'work_sheets'             when 'access_request' then 'access_requests'
    when 'integration_connection' then 'integration_connections'
    when 'sync_run' then 'sync_runs'                 when 'import' then 'imports'
    else null
  end;
  if v_table is null then
    return false;
  end if;
  execute format('select exists (select 1 from public.%I where id = $1)', v_table) into v_ok using p_record_id;
  return coalesce(v_ok, false);
end $$;
comment on function public.can_see_record(text, uuid) is
  'Dispatcher (docs/04 §4): true when the caller can select the record under its table''s RLS. Security invoker; person = can_see_person.';

-- ---- platform ----------------------------------------------------------------------------------------

-- audit_log rows (BUILD_PLAN P1-T04): the Founder reads every row; the Portal Admin reads only the rows
-- of the listed configuration tables (private.portal_admin_audit_tables); nobody else reads any. Values
-- of hidden columns that the Founder may not read are masked in the audit images by the trigger
-- (03_rls_platform).
create or replace function public.can_see_audit_row(p_table_name text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'founder'
        or (me.role = 'portal_admin' and p_table_name is not null
            and p_table_name = any (private.portal_admin_audit_tables()::text[]))
    from private.me() me), false);
$$;
comment on function public.can_see_audit_row(text) is
  'audit_log: the Founder every row; the Portal Admin rows of the configuration tables only.';

-- settings writes: the Founder and the Business Head change every key (working_hours and timezone drive
-- every SLA, BUILD_PLAN P1-T04); the Portal Admin changes only the platform keys
-- (private.portal_admin_setting_keys).
create or replace function public.can_edit_setting(p_key text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or (me.role = 'portal_admin' and p_key = any (private.portal_admin_setting_keys()))
    from private.me() me), false);
$$;
comment on function public.can_edit_setting(text) is
  'settings: Founder and Business Head every key; Portal Admin the platform keys only (never working_hours or timezone).';

-- saved_views (spec: the owner, and the department when shared): the owner, or, when the view is shared,
-- people whose departments (home, granted, led, delegated) include the owner's home department. The
-- policies pin person_id to the writer, so nobody can share a view in someone else's name.
create or replace function public.can_see_saved_view(p_person_id uuid, p_shared boolean) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p_person_id = me.id
        or (coalesce(p_shared, false)
            and exists (select 1 from public.people p
                        where p.id = p_person_id and p.department_id is not null
                          and p.department_id = any (private.department_ids(true))))
    from private.me() me), false);
$$;
comment on function public.can_see_saved_view(uuid, boolean) is 'saved_views: the owner; the owner''s department when shared.';

-- =====================================================================================================
-- Grants
-- =====================================================================================================
-- The private building blocks run only inside the public definer helpers (as their owner), so nobody
-- else gets EXECUTE.
revoke all on function
  private.delivery_brand(uuid), private.in_project_team(uuid), private.in_project(uuid), private.work_unit_ids(),
  private.work_department_ids(),
  private.in_department(text), private.portal_admin_audit_tables(), private.portal_admin_setting_keys(),
  private.integration_alert_rules()
  from public, anon, authenticated;

-- The public helpers are called from policies by signed-in users, never by anon (01_grants).
revoke all on function
  public.can_oversee_department(uuid), public.can_lead_department(uuid), public.can_see_department(uuid),
  public.can_see_brand_work(uuid, text), public.can_edit_brand_work(uuid, text),
  public.can_see_project_row(uuid, uuid, uuid, uuid, uuid), public.can_see_project(uuid),
  public.can_edit_project(uuid), public.can_write_project(uuid, uuid, uuid, uuid),
  public.can_work_on_project(uuid), public.can_link_release(uuid, uuid),
  public.can_see_task_row(uuid, uuid, uuid, uuid, uuid, uuid), public.can_see_task(uuid),
  public.can_edit_task(uuid), public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid),
  public.can_see_blocker_for(uuid, uuid, uuid, uuid, uuid),
  public.can_raise_blocker_for(uuid, uuid, uuid, uuid),
  public.can_edit_blocker_for(uuid, uuid, uuid, uuid, uuid), public.can_see_department_summary(uuid),
  public.can_see_person_work(uuid), public.can_see_daily_update(uuid), public.can_edit_daily_update(uuid),
  public.can_log_daily_item(uuid, uuid), public.can_see_meeting_row(uuid, public.meeting_kind, uuid),
  public.can_see_meeting(uuid), public.can_edit_meeting(uuid), public.can_see_meeting_guests(uuid),
  public.can_link_meeting(uuid, uuid, uuid), public.can_see_handoff_for(uuid, uuid, uuid),
  public.can_edit_handoff_for(uuid, uuid, uuid),
  public.can_write_handoff(uuid, uuid, uuid, uuid, uuid, uuid), public.can_review(text, uuid),
  public.can_see_studio_item_row(uuid, uuid), public.can_see_studio_item(uuid),
  public.can_link_studio_item(uuid, uuid), public.can_see_ad_account(uuid), public.can_edit_ad_account(uuid),
  public.can_link_ad_campaign(uuid, uuid), public.can_link_ad_creative(uuid, uuid),
  public.can_see_social_account(uuid), public.can_see_content_item_row(uuid, uuid, uuid, uuid),
  public.can_link_content(uuid, uuid, uuid), public.can_see_seo_site(uuid), public.can_edit_seo_site(uuid),
  public.can_see_influencer_campaign(uuid), public.can_edit_influencer_campaign(uuid),
  public.can_approve_campaign_creator(uuid), public.can_see_influencer_pool(),
  public.can_edit_influencer_pool(), public.can_see_creator(uuid), public.can_see_creator_contacts(),
  public.can_link_outreach(uuid, uuid, uuid), public.can_see_competitor(uuid), public.can_edit_insight(uuid),
  public.can_edit_competitor(uuid), public.can_see_decision_row(uuid), public.can_raise_decision(uuid, uuid),
  public.can_see_kpi_scope(text, uuid), public.can_edit_kpi_scope(text, uuid),
  public.can_see_performance_review_row(uuid, uuid, public.perf_review_status),
  public.can_write_performance_review(uuid, uuid, uuid, public.perf_review_status),
  public.can_manage_person(uuid), public.can_see_onboarding_item(uuid, uuid, text),
  public.can_see_joiner_setup_row(public.joiner_setup_status, uuid),
  public.can_see_setup_request_row(uuid, uuid), public.can_see_requisition(uuid),
  public.can_edit_requisition(uuid), public.can_see_candidates_of(uuid), public.can_edit_candidates_of(uuid),
  public.can_see_candidate_contacts(), public.can_see_work_sheet(uuid), public.can_see_alert_for(uuid, text),
  public.can_decide_access_request(uuid), public.can_see_record(text, uuid), public.can_see_audit_row(text),
  public.can_edit_setting(text), public.can_see_saved_view(uuid, boolean)
  from public, anon;

grant execute on function
  public.can_oversee_department(uuid), public.can_lead_department(uuid), public.can_see_department(uuid),
  public.can_see_brand_work(uuid, text), public.can_edit_brand_work(uuid, text),
  public.can_see_project_row(uuid, uuid, uuid, uuid, uuid), public.can_see_project(uuid),
  public.can_edit_project(uuid), public.can_write_project(uuid, uuid, uuid, uuid),
  public.can_work_on_project(uuid), public.can_link_release(uuid, uuid),
  public.can_see_task_row(uuid, uuid, uuid, uuid, uuid, uuid), public.can_see_task(uuid),
  public.can_edit_task(uuid), public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid),
  public.can_see_blocker_for(uuid, uuid, uuid, uuid, uuid),
  public.can_raise_blocker_for(uuid, uuid, uuid, uuid),
  public.can_edit_blocker_for(uuid, uuid, uuid, uuid, uuid), public.can_see_department_summary(uuid),
  public.can_see_person_work(uuid), public.can_see_daily_update(uuid), public.can_edit_daily_update(uuid),
  public.can_log_daily_item(uuid, uuid), public.can_see_meeting_row(uuid, public.meeting_kind, uuid),
  public.can_see_meeting(uuid), public.can_edit_meeting(uuid), public.can_see_meeting_guests(uuid),
  public.can_link_meeting(uuid, uuid, uuid), public.can_see_handoff_for(uuid, uuid, uuid),
  public.can_edit_handoff_for(uuid, uuid, uuid),
  public.can_write_handoff(uuid, uuid, uuid, uuid, uuid, uuid), public.can_review(text, uuid),
  public.can_see_studio_item_row(uuid, uuid), public.can_see_studio_item(uuid),
  public.can_link_studio_item(uuid, uuid), public.can_see_ad_account(uuid), public.can_edit_ad_account(uuid),
  public.can_link_ad_campaign(uuid, uuid), public.can_link_ad_creative(uuid, uuid),
  public.can_see_social_account(uuid), public.can_see_content_item_row(uuid, uuid, uuid, uuid),
  public.can_link_content(uuid, uuid, uuid), public.can_see_seo_site(uuid), public.can_edit_seo_site(uuid),
  public.can_see_influencer_campaign(uuid), public.can_edit_influencer_campaign(uuid),
  public.can_approve_campaign_creator(uuid), public.can_see_influencer_pool(),
  public.can_edit_influencer_pool(), public.can_see_creator(uuid), public.can_see_creator_contacts(),
  public.can_link_outreach(uuid, uuid, uuid), public.can_see_competitor(uuid), public.can_edit_insight(uuid),
  public.can_edit_competitor(uuid), public.can_see_decision_row(uuid), public.can_raise_decision(uuid, uuid),
  public.can_see_kpi_scope(text, uuid), public.can_edit_kpi_scope(text, uuid),
  public.can_see_performance_review_row(uuid, uuid, public.perf_review_status),
  public.can_write_performance_review(uuid, uuid, uuid, public.perf_review_status),
  public.can_manage_person(uuid), public.can_see_onboarding_item(uuid, uuid, text),
  public.can_see_joiner_setup_row(public.joiner_setup_status, uuid),
  public.can_see_setup_request_row(uuid, uuid), public.can_see_requisition(uuid),
  public.can_edit_requisition(uuid), public.can_see_candidates_of(uuid), public.can_edit_candidates_of(uuid),
  public.can_see_candidate_contacts(), public.can_see_work_sheet(uuid), public.can_see_alert_for(uuid, text),
  public.can_decide_access_request(uuid), public.can_see_record(text, uuid), public.can_see_audit_row(text),
  public.can_edit_setting(text), public.can_see_saved_view(uuid, boolean)
  to authenticated, service_role;

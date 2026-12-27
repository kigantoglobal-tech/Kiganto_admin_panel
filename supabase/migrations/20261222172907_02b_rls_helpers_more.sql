-- P1-T04 (1 of 10): more RLS helpers for the work, agency, studio, tech, insight, management, people,
-- collab and platform modules (docs/04 §4). The policies are in the nine *_03_rls_<module> files after
-- this one.
-- These ten migrations (20261222172907 .. 20261222172926, made with `supabase migration new`) run after
-- P1-T03 (last 20261222143641_04_views) and P1-T06 (20261222150000_13_auth_hook).
--
--   Section A  Private building blocks (schema private). They run only inside the public definer helpers.
--   Section B  Public helpers, called from the policies as (select public.fn(...)). They are security
--              definer, stable, set search_path = public, pg_temp (pg_temp last, P1-T02 round 2), and
--              anon cannot execute them. can_see_record is the public alias of the record content
--              check private.can_read_record_content (round 2, H-2; see its comment).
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
--   And the outcome is never the assignee's (round 2, security M-2; docs/02 F8: the work is approved by
--   its reviewer, the assigner or a lead above, never by the person who did it). Whoever is the
--   assignee, before or after the write, whatever other branch they pass (a Team Lead over the
--   department included):
--     * does not move the task to approved, nor to closed unless it was approved;
--     * does not change first_pass or approved_at (on insert: leaves them empty).
--   Due dates and the other column rules are P1-T04b's (column guards).
create or replace function public.can_write_task(p_id uuid, p_department_id uuid, p_brand_id uuid,
                                                 p_project_id uuid, p_milestone_id uuid, p_unit_id uuid,
                                                 p_assignee_id uuid, p_reviewer_id uuid,
                                                 p_status public.task_status, p_first_pass boolean,
                                                 p_approved_at timestamptz) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select (me.id is distinct from p_assignee_id and me.id is distinct from old.assignee_id
            or (not (p_status = 'approved' and old.status is distinct from 'approved')
                and not (p_status = 'closed' and old.status is distinct from 'closed'
                         and old.status is distinct from 'approved')
                and p_first_pass is not distinct from old.first_pass
                and p_approved_at is not distinct from old.approved_at))
       and (p_unit_id is null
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
comment on function public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.task_status, boolean, timestamptz) is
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
-- Round 2 (security L-3 and M-2):
--   * the requester is the real one, for every role (the Operations Head and the Business Head
--     included): a request is filed in my own name (requested_by = me), and requested_by never changes.
--     The Operations Head still files and re-points handoffs between any departments (Q-35), in its own
--     name;
--   * a request is filed requested, never already accepted or declined, and without accepted_by or
--     accepted_at;
--   * accepting or declining (status to accepted or declined, or a change of accepted_by or
--     accepted_at) is the receiving side's (docs/02 F9: "the receiving Team Lead accepts"): the Business
--     Head, a Team Lead whose departments (home, granted, led, delegated) include the to-department,
--     or the DMH, OH or a Team Lead overseeing it (work departments). Never the requester, and
--     accepted_by, when it changes, is the caller.
-- Round 2 (QA D-3): filing a handoff is a write on Tasks and projects (docs/04 §3: BH RW, DMH, OH, AM
-- and TL S W, Employee O W), so only those roles file one, within the department rules below. The
-- Founder (R), the Head of Sales (S), the Sales executive and Sales Ops (O, read), HR, Talent, Finance and
-- the Portal Admin (none) do not.
create or replace function public.can_write_handoff(p_id uuid, p_from uuid, p_to uuid, p_brand_id uuid,
                                                    p_task_id uuid, p_requested_by uuid,
                                                    p_status public.handoff_status, p_accepted_by uuid,
                                                    p_accepted_at timestamptz) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select ((old.id is null and p_requested_by = me.id)
            or (old.id is not null and p_requested_by is not distinct from old.requested_by))
       and (old.id is not null
            or (coalesce(p_status, 'requested') = 'requested' and p_accepted_by is null and p_accepted_at is null
                and me.role in ('business_head', 'digital_marketing_head', 'operations_head', 'account_manager',
                                'team_lead', 'employee')))
       and (old.id is null
            or not ((p_status in ('accepted', 'declined') and p_status is distinct from old.status)
                    or p_accepted_by is distinct from old.accepted_by
                    or p_accepted_at is distinct from old.accepted_at)
            or (old.requested_by is distinct from me.id
                and (p_accepted_by is not distinct from old.accepted_by or p_accepted_by = me.id)
                and (me.role = 'business_head'
                     or (me.role = 'team_lead' and p_to = any (private.department_ids(true)))
                     or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
                         and p_to = any (private.work_department_ids())))))
       and ((old.id is not null and (old.task_id, old.brand_id) is not distinct from (p_task_id, p_brand_id))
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
comment on function public.can_write_handoff(uuid, uuid, uuid, uuid, uuid, uuid, public.handoff_status, uuid, timestamptz) is
  'New handoff row: filed by a Tasks-and-projects writer role (BH, DMH, OH, AM, TL, Employee); readable task, agreeing brand; requester = me, frozen; BH, OH; a request from my department; others keep the scope unchanged; accept or decline only by the receiving side, never the requester.';

-- ---- work: reviews -----------------------------------------------------------------------------------

-- Who may record a review decision (round 2, security M-2):
--   * only on the record types that have a review flow (spec reviews.record_type; docs/02 F8, F11, F13):
--     task, content_item, studio_item, milestone, campaign_creator, ad_creative. Leave, HR, access and
--     setup requests are decided, not reviewed; daily updates are read, not reviewed;
--   * never by the subject of the work: the task's assignee, the content item's owner or designer, the
--     studio item's owner, the owner of the milestone's project, the owner of the creator's influencer
--     campaign, the owner of the ad creative's studio item;
--   * and by one of: the reviewer roles of the spec (reviews.reviewer_id and decision are filled by tl
--     and am), a unit head or the Business Head above a subject (in_line_of; for a record with no
--     person subject, by role), or the reviewer named on the task.
-- The policy also requires can_see_record (the record's content) on the reviewed record.
create or replace function public.can_review(p_record_type text, p_record_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  with subject (person_id) as (
    select unnest(case p_record_type
      when 'task' then (select array[t.assignee_id] from public.tasks t where t.id = p_record_id)
      when 'content_item' then (select array[c.owner_id, c.designer_id] from public.content_items c where c.id = p_record_id)
      when 'studio_item' then (select array[si.owner_id] from public.studio_items si where si.id = p_record_id)
      when 'milestone' then (select array[pr.owner_id] from public.milestones m
                             join public.projects pr on pr.id = m.project_id where m.id = p_record_id)
      when 'campaign_creator' then (select array[ic.owner_id] from public.campaign_creators cc
                                    join public.influencer_campaigns ic on ic.id = cc.campaign_id where cc.id = p_record_id)
      when 'ad_creative' then (select array[si.owner_id] from public.ad_creatives ac
                               join public.studio_items si on si.id = ac.studio_item_id where ac.id = p_record_id)
    end)
  )
  select coalesce((
    select p_record_type in ('task', 'content_item', 'studio_item', 'milestone', 'campaign_creator', 'ad_creative')
       and not exists (select 1 from subject s where s.person_id = me.id)
       and (me.role in ('account_manager', 'team_lead')
            or (me.role in ('business_head', 'digital_marketing_head', 'operations_head')
                and (not exists (select 1 from subject s where s.person_id is not null)
                     or exists (select 1 from subject s where s.person_id is not null and public.in_line_of(s.person_id))))
            or (p_record_type = 'task'
                and exists (select 1 from public.tasks t where t.id = p_record_id and t.reviewer_id = me.id)))
    from private.me() me), false);
$$;
comment on function public.can_review(text, uuid) is
  'Reviews: record types with a review flow; never the subject of the work; TL, AM, a unit head or BH above the subject, or the reviewer named on the task.';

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
-- Round 2 (QA D-5; docs/04 §3 KPIs and targets: DMH, Ops and Sales head S): a head also reads the
-- department they lead (departments.lead_person_id, which only the Founder and the Business Head set,
-- P1-T03 guard_lead_person_id). This counts for the three head roles only, and only here: it does not
-- widen private.department_ids or work_department_ids, where led departments stay a Team Lead's reach
-- (P1-T03 H2). Team Leads already read their led departments through work_department_ids. Editing
-- targets is unchanged (can_edit_kpi_scope).
create or replace function public.can_see_kpi_scope(p_scope_type text, p_scope_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head', 'hr')
        or (p_scope_type = 'person' and p_scope_id is not null and public.in_line_of(p_scope_id))
        or (p_scope_type = 'department' and p_scope_id = any (private.work_department_ids()))
        or (p_scope_type = 'department' and p_scope_id is not null
            and me.role in ('digital_marketing_head', 'operations_head', 'sales_head')
            and exists (select 1 from public.departments d where d.id = p_scope_id and d.lead_person_id = me.id))
        or (p_scope_type = 'unit' and p_scope_id = any (private.work_unit_ids()))
    from private.me() me), false);
$$;
comment on function public.can_see_kpi_scope(text, uuid) is
  'KPI scope: top and HR all; a person and their line; departments and units I oversee; the department a DMH, OH or Head of Sales leads.';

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
    select (p_person_id = me.id and p_status in ('submitted', 'acknowledged'))
        or (p_person_id is distinct from me.id
            and (me.role in ('founder', 'business_head', 'hr')
                 or (p_reviewer_id = me.id
                     and me.role in ('digital_marketing_head', 'operations_head', 'sales_head', 'team_lead'))
                 or public.in_line_of(p_person_id)))
    from private.me() me), false);
$$;
comment on function public.can_see_performance_review_row(uuid, uuid, public.perf_review_status) is
  'docs/04 §6 performance review: employee after submit (every role, HR included), reviewer, line managers, HR, Founder, BH.';

-- Writes (docs/04 §3 Performance reviews: HR RW, Team Lead S W). Used both as USING (stored values) and
-- as WITH CHECK (new values), compared with the stored row (R2). Nobody writes a review of themselves
-- except to acknowledge it, and nobody reviews themselves (round 2, security M-3):
--   * HR: any review of someone else, before and after the write, whose reviewer is not its person;
--   * the named reviewer (reviewer roles), or a Team Lead above the person: person and reviewer
--     unchanged;
--   * the employee, on a submitted or acknowledged review: person and reviewer unchanged, and the status
--     stays submitted or acknowledged (so they can acknowledge it).
-- Which columns each role may change belongs to P1-T04b.
create or replace function public.can_write_performance_review(p_id uuid, p_person_id uuid, p_reviewer_id uuid,
                                                               p_status public.perf_review_status) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select (me.role = 'hr'
            and p_person_id is distinct from me.id and old.person_id is distinct from me.id
            and p_reviewer_id is distinct from p_person_id)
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
  'HR (not on its own review); the reviewer or a TL above the person (person and reviewer unchanged); the employee acknowledging. Columns after submission: trigger guard_performance_reviews.';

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

-- May I decide a request (leave, HR, access) filed by this person, as far as the requester goes? (round
-- 2, security M-1). Never my own; and never one of someone who has delegated to me and whose
-- delegation is running, whatever it covers and whatever other power I hold (a manager who is also the
-- delegate included), so nobody picks who approves their own request. The Founder and the Business Head
-- decide without a delegation, so a delegation never blocks them (Q-19: the manager, then the Business
-- Head). The request policies add who decides (line, HR, Team Lead).
-- Round 2 (QA D-4; docs/04 §3 Leave, HR requests: Founder R): the Founder is at the top of every line,
-- but decides a request only where the Founder is the requester's direct manager, or is reached in the
-- Q-19 cover chain (TODO(Q-19) default: the Team Lead's manager, then the Business Head), that is, the
-- requester's manager is a Team Lead whose manager is the Founder. Everywhere else the Founder only reads.
-- The Business Head and the DMH (and every other manager) keep the line rule of the policies.
create or replace function public.can_decide_request_of(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p_person_id is not null and p_person_id <> me.id
       and (me.role in ('founder', 'business_head') or not public.delegated_to_me(p_person_id))
       and (me.role <> 'founder'
            or exists (select 1 from public.people p
                       left join public.people m on m.id = p.manager_id
                       where p.id = p_person_id
                         and (p.manager_id = me.id or (m.role = 'team_lead' and m.manager_id = me.id))))
    from private.me() me), false);
$$;
comment on function public.can_decide_request_of(uuid) is
  'Request decisions: never one''s own, never the requests of whoever has a running delegation to me (except the Founder and the Business Head); the Founder only as the direct manager or the manager of the requester''s Team Lead (Q-19 cover).';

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
-- see the record") is in the policy itself, through can_see_record (the record's content, round 2 H-2).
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
-- led, delegated) include the requester's home department, for requesters who hold no managing post
-- (round 2, security M-1: a Team Lead's own request, or a peer's, goes up their line, Q-19). Decisions
-- themselves go through a definer RPC (a later task). The update policy adds can_decide_request_of (no
-- decision on a delegator's request).
create or replace function public.can_decide_access_request(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or public.can_manage_person(p_person_id)
        or (me.role = 'team_lead'
            and exists (select 1 from public.people p
                        where p.id = p_person_id and p.id <> me.id
                          and p.role not in ('founder', 'business_head', 'digital_marketing_head',
                                             'operations_head', 'sales_head', 'team_lead')
                          and p.department_id = any (private.department_ids(true))))
    from private.me() me), false);
$$;
comment on function public.can_decide_access_request(uuid) is
  'Founder, BH, the requester''s line, and the Team Lead of the requester''s department (requesters without a managing post).';

-- ---- the record content check (round 2, security H-2; P1-T09 builds on it) --------------------------
-- private.can_read_record_content(record_type, record_id): may the signed-in person read this record's
-- CONTENT? Reviews, attachments and alerts (and P1-T09's threads, notify(), default owner and mentions)
-- go to exactly these people.
-- Round 1 answered row visibility: a reader of a row whose content columns are hidden from them (HR on
-- a daily update, the Founder on an HR request, the Portal Admin on a work sheet) read the reviews,
-- attachments and alerts about that content. A review note, an attached file or an alert detail can
-- repeat anything the record holds, so they go only to the people who may read the whole record:
--   * a table that hides columns (column grants, docs/04 §6): its accessor private.<table>_hidden(id)
--     must return the row. Each accessor returns a row only to callers who may read both the row and
--     its hidden columns (P1-T03 04_views, R3). Ten record types: daily_update (content: the author,
--     their line, top; not HR), hr_request (summary: the person, HR), joiner_setup (private step: HR),
--     work_sheet (link: the person, their line, HR, top; not the Portal Admin), leave_request (reason:
--     as its row), candidate (email: top, HR, Talent; not the hiring Team Lead), creator (contacts),
--     opportunity (lead contacts), proposal (values), contract (fees: as its row);
--   * every other type hides nothing, so its content readers are its row readers: the table's select
--     policy, evaluated here on the record's own row with the same helpers (tasks, meetings,
--     performance reviews, setup requests and the rest);
--   * 'person': records about a person (attachments on a person are personal documents: offer
--     letters, IDs, certificates), not the directory. Round 2 (coordinator's decision on H-2): they follow
--     people_private's content readers, not can_see_person (self, line, HR, top). people_private rows
--     are read by HR and the Founder, its columns by HR only (03_rls_org people_private_select, 04_views
--     private.people_private_hidden), so the content readers are HR, for a person who exists; the
--     Founder ("flag only"), the person and their line are not;
--   * unknown types are refused, and so is 'alert' (LOG P1-T04 decision 9: an alert about an alert is
--     read through its owner only, can_see_alert_for). 'thread', 'page' and 'kpi' come with P1-T09.
-- It is SECURITY DEFINER and decides only from current_person_id() and the record's own data, never
-- from the caller's RLS on the base table (P1-T09 requirement): P1-T09's definer functions evaluate it
-- for another person by setting request.jwt.claims locally, and a check that ran a query under RLS
-- would then answer for the function's owner. Because it does not read through RLS, it must follow
-- the select policies by hand: when a select policy of a mapped table changes, change its branch
-- here. Two tests hold it to them: 24_security_r2 compares it with each table's RLS (and accessor) for
-- every seeded and fixture row and each of the 14 users, and 03_policy_shape_t04 checks that every
-- helper a mapped table's select policy calls appears in this function.
-- Like the other private building blocks it is not executable by authenticated. Policies call it
-- through public.can_see_record; definer code (P1-T09) calls it directly.
create or replace function private.can_read_record_content(p_record_type text, p_record_id uuid)
  returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v boolean;
begin
  if p_record_id is null or me is null or p_record_type is null then
    return false;
  end if;
  case p_record_type
    -- records about a person
    when 'person' then
      v := public.my_role() = 'hr' and exists (select 1 from public.people p where p.id = p_record_id);
    -- work
    when 'task' then
      select public.can_see_task_row(x.assignee_id, x.reviewer_id, x.assigned_by, x.department_id, x.brand_id, x.project_id)
      into v from public.tasks x where x.id = p_record_id;
    when 'project' then
      select public.can_see_project_row(x.id, x.owner_id, x.brand_id, x.department_id, x.unit_id)
      into v from public.projects x where x.id = p_record_id;
    when 'milestone' then
      select public.can_see_project(x.project_id) into v from public.milestones x where x.id = p_record_id;
    when 'blocker' then
      select public.can_see_blocker_for(x.task_id, x.project_id, x.brand_id, x.raised_by, x.owner_id)
      into v from public.blockers x where x.id = p_record_id;
    when 'handoff' then
      select public.can_see_handoff_for(x.from_department_id, x.to_department_id, x.requested_by)
      into v from public.handoffs x where x.id = p_record_id;
    when 'meeting' then
      select public.can_see_meeting_row(x.id, x.kind, x.organizer_id) into v from public.meetings x where x.id = p_record_id;
    when 'daily_update' then
      v := exists (select 1 from private.daily_updates_hidden(p_record_id));
    when 'department_summary' then
      select public.can_see_department_summary(x.department_id)
      into v from public.department_summaries x where x.id = p_record_id;
    -- clients and sales
    when 'brand' then
      select public.can_see_brand_row(x.id, x.account_manager_id) into v from public.brands x where x.id = p_record_id;
    when 'client_issue' then
      select public.can_see_brand(x.brand_id) into v from public.client_issues x where x.id = p_record_id;
    when 'contract' then
      v := exists (select 1 from private.contracts_hidden(p_record_id));
    when 'sow' then
      select public.can_see_sow_row(x.id, x.brand_id, x.opportunity_id) into v from public.sows x where x.id = p_record_id;
    when 'sow_item' then
      select public.can_see_sow(x.sow_id) into v from public.sow_items x where x.id = p_record_id;
    when 'monthly_deliverable' then
      select public.my_role() <> 'sales_ops' and public.can_see_brand(x.brand_id)
      into v from public.monthly_deliverables x where x.id = p_record_id;
    when 'onboarding_item' then
      select public.can_see_brand(x.brand_id) into v from public.onboarding_items x where x.id = p_record_id;
    when 'opportunity' then
      v := exists (select 1 from private.opportunities_hidden(p_record_id));
    when 'call' then
      select public.can_see_opportunity(x.opportunity_id) or public.can_see_brand(x.brand_id)
             or (public.my_role() in ('sales_exec', 'account_manager') and x.owner_id = me)
      into v from public.calls x where x.id = p_record_id;
    when 'growth_plan' then
      select public.can_see_opportunity(x.opportunity_id)
             or (public.my_role() in ('team_lead', 'account_manager') and x.prepared_by = me)
             or (public.my_role() in ('account_manager', 'sales_exec') and x.presented_by = me)
      into v from public.growth_plans x where x.id = p_record_id;
    when 'proposal' then
      v := exists (select 1 from private.proposals_hidden(p_record_id));
    when 'invoice' then
      select public.can_see_brand_fees(x.brand_id) into v from public.invoices x where x.id = p_record_id;
    when 'payment' then
      select public.can_see_invoice(x.invoice_id) into v from public.payments x where x.id = p_record_id;
    -- agency
    when 'ad_account' then
      select public.can_see_brand_work(x.brand_id, 'performance_ads') into v from public.ad_accounts x where x.id = p_record_id;
    when 'ad_campaign' then
      select public.can_see_ad_account(x.ad_account_id) into v from public.ad_campaigns x where x.id = p_record_id;
    when 'ad_creative' then
      select public.can_see_ad_account(x.ad_account_id)
             or (x.studio_item_id is not null and public.can_see_studio_item(x.studio_item_id))
      into v from public.ad_creatives x where x.id = p_record_id;
    when 'social_account' then
      select public.can_see_brand_work(x.brand_id, 'social_media') into v from public.social_accounts x where x.id = p_record_id;
    when 'content_item' then
      select public.can_see_content_item_row(x.brand_id, x.studio_item_id, x.owner_id, x.designer_id)
      into v from public.content_items x where x.id = p_record_id;
    when 'seo_site' then
      select public.can_see_brand_work(x.brand_id, 'seo') into v from public.seo_sites x where x.id = p_record_id;
    when 'seo_issue' then
      select public.can_see_seo_site(x.site_id) into v from public.seo_issues x where x.id = p_record_id;
    when 'creator' then
      v := exists (select 1 from private.creators_hidden(p_record_id));
    when 'influencer_campaign' then
      select public.can_see_brand_work(x.brand_id, 'influencer') into v from public.influencer_campaigns x where x.id = p_record_id;
    when 'campaign_creator' then
      select public.can_see_influencer_campaign(x.campaign_id) into v from public.campaign_creators x where x.id = p_record_id;
    -- studio, tech, insight
    when 'studio_item' then
      select public.can_see_studio_item_row(x.brand_id, x.owner_id) into v from public.studio_items x where x.id = p_record_id;
    when 'defect' then
      select public.can_see_project(x.project_id) into v from public.defects x where x.id = p_record_id;
    when 'release' then
      select public.can_see_project(x.project_id) into v from public.releases x where x.id = p_record_id;
    when 'incident' then
      select public.can_see_project(x.project_id) into v from public.incidents x where x.id = p_record_id;
    when 'evaluation' then
      select public.can_see_project(x.project_id) into v from public.evaluations x where x.id = p_record_id;
    when 'competitor' then
      select public.can_see_brand(x.brand_id) into v from public.competitors x where x.id = p_record_id;
    when 'recommendation' then
      select public.can_see_brand(x.brand_id) into v from public.recommendations x where x.id = p_record_id;
    when 'budget_plan' then
      select public.can_see_brand(x.brand_id) into v from public.budget_plans x where x.id = p_record_id;
    when 'client_report' then
      select public.can_see_brand(x.brand_id) into v from public.client_reports x where x.id = p_record_id;
    -- management and people
    when 'decision' then
      select public.can_see_decision_row(x.owner_id) into v from public.decisions x where x.id = p_record_id;
    when 'performance_review' then
      select public.can_see_performance_review_row(x.person_id, x.reviewer_id, x.status)
      into v from public.performance_reviews x where x.id = p_record_id;
    when 'requisition' then
      select public.can_see_requisition(x.department_id) into v from public.requisitions x where x.id = p_record_id;
    when 'candidate' then
      v := exists (select 1 from private.candidates_hidden(p_record_id));
    when 'leave_request' then
      v := exists (select 1 from private.leave_requests_hidden(p_record_id));
    when 'hr_request' then
      v := exists (select 1 from private.hr_requests_hidden(p_record_id));
    when 'joiner_setup' then
      v := exists (select 1 from private.joiner_setups_hidden(p_record_id));
    when 'setup_request' then
      select public.can_see_setup_request_row(x.person_id, x.approver_id) into v from public.setup_requests x where x.id = p_record_id;
    when 'work_sheet' then
      v := exists (select 1 from private.work_sheets_hidden(p_record_id));
    -- collaboration and platform
    when 'access_request' then
      select x.person_id = me or public.can_decide_access_request(x.person_id) or public.my_role() = 'portal_admin'
      into v from public.access_requests x where x.id = p_record_id;
    when 'integration_connection' then
      select public.my_role() in ('founder', 'portal_admin') into v from public.integration_connections x where x.id = p_record_id;
    when 'sync_run' then
      select public.my_role() in ('founder', 'business_head', 'portal_admin') into v from public.sync_runs x where x.id = p_record_id;
    when 'import' then
      select x.created_by = me or public.my_role() in ('founder', 'business_head', 'portal_admin')
      into v from public.imports x where x.id = p_record_id;
    else
      v := false;   -- unknown types, and 'alert' (decision 9)
  end case;
  return coalesce(v, false);
end $$;
comment on function private.can_read_record_content(text, uuid) is
  'Record content check (docs/04 §4, §6; P1-T04 round 2, H-2): the select policy of the record''s table, evaluated on the record''s own row, plus its hidden columns (private.<table>_hidden) where it has any. Security definer: decides from current_person_id() and the record only. Reviews, attachments, alerts; P1-T09 threads and notify().';

-- The public entry point, for policies (reviews, attachments, alerts) and the app ("can I open this
-- record's thread?"). Same answer as private.can_read_record_content.
create or replace function public.can_see_record(p_record_type text, p_record_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.can_read_record_content(p_record_type, p_record_id);
$$;
comment on function public.can_see_record(text, uuid) is
  'May I read this record''s content? Alias of private.can_read_record_content (definer). Used by the reviews, attachments and alerts policies.';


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

-- alert_rules writes (round 2, QA D-6; docs/04 §3 "Settings, alert thresholds": Founder RW, BH RW, Admin
-- "RW (no business thresholds)"): the Founder and the Business Head change every rule; the Portal Admin
-- only the non-business rules, private.integration_alert_rules() (ad_account_disconnected,
-- integration_stale, work_sheet_sync_failed), the same list as the alerts it reads. Which columns the
-- Portal Admin may change (enabled and the thresholds in params) is the trigger guard_alert_rules
-- (03_rls_collab).
create or replace function public.can_edit_alert_rule(p_code text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role in ('founder', 'business_head')
        or (me.role = 'portal_admin' and p_code = any (private.integration_alert_rules()))
    from private.me() me), false);
$$;
comment on function public.can_edit_alert_rule(text) is
  'alert_rules: Founder and Business Head every rule; Portal Admin the integration rules only (columns: guard_alert_rules).';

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
  private.integration_alert_rules(), private.can_read_record_content(text, uuid)
  from public, anon, authenticated;

-- The public helpers are called from policies by signed-in users, never by anon (01_grants).
revoke all on function
  public.can_oversee_department(uuid), public.can_lead_department(uuid), public.can_see_department(uuid),
  public.can_see_brand_work(uuid, text), public.can_edit_brand_work(uuid, text),
  public.can_see_project_row(uuid, uuid, uuid, uuid, uuid), public.can_see_project(uuid),
  public.can_edit_project(uuid), public.can_write_project(uuid, uuid, uuid, uuid),
  public.can_work_on_project(uuid), public.can_link_release(uuid, uuid),
  public.can_see_task_row(uuid, uuid, uuid, uuid, uuid, uuid), public.can_see_task(uuid),
  public.can_edit_task(uuid), public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.task_status, boolean, timestamptz),
  public.can_see_blocker_for(uuid, uuid, uuid, uuid, uuid),
  public.can_raise_blocker_for(uuid, uuid, uuid, uuid),
  public.can_edit_blocker_for(uuid, uuid, uuid, uuid, uuid), public.can_see_department_summary(uuid),
  public.can_see_person_work(uuid), public.can_see_daily_update(uuid), public.can_edit_daily_update(uuid),
  public.can_log_daily_item(uuid, uuid), public.can_see_meeting_row(uuid, public.meeting_kind, uuid),
  public.can_see_meeting(uuid), public.can_edit_meeting(uuid), public.can_see_meeting_guests(uuid),
  public.can_link_meeting(uuid, uuid, uuid), public.can_see_handoff_for(uuid, uuid, uuid),
  public.can_edit_handoff_for(uuid, uuid, uuid),
  public.can_write_handoff(uuid, uuid, uuid, uuid, uuid, uuid, public.handoff_status, uuid, timestamptz), public.can_review(text, uuid),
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
  public.can_manage_person(uuid), public.can_decide_request_of(uuid), public.can_see_onboarding_item(uuid, uuid, text),
  public.can_see_joiner_setup_row(public.joiner_setup_status, uuid),
  public.can_see_setup_request_row(uuid, uuid), public.can_see_requisition(uuid),
  public.can_edit_requisition(uuid), public.can_see_candidates_of(uuid), public.can_edit_candidates_of(uuid),
  public.can_see_candidate_contacts(), public.can_see_work_sheet(uuid), public.can_see_alert_for(uuid, text),
  public.can_decide_access_request(uuid), public.can_see_record(text, uuid), public.can_see_audit_row(text),
  public.can_edit_setting(text), public.can_edit_alert_rule(text), public.can_see_saved_view(uuid, boolean)
  from public, anon;

grant execute on function
  public.can_oversee_department(uuid), public.can_lead_department(uuid), public.can_see_department(uuid),
  public.can_see_brand_work(uuid, text), public.can_edit_brand_work(uuid, text),
  public.can_see_project_row(uuid, uuid, uuid, uuid, uuid), public.can_see_project(uuid),
  public.can_edit_project(uuid), public.can_write_project(uuid, uuid, uuid, uuid),
  public.can_work_on_project(uuid), public.can_link_release(uuid, uuid),
  public.can_see_task_row(uuid, uuid, uuid, uuid, uuid, uuid), public.can_see_task(uuid),
  public.can_edit_task(uuid), public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.task_status, boolean, timestamptz),
  public.can_see_blocker_for(uuid, uuid, uuid, uuid, uuid),
  public.can_raise_blocker_for(uuid, uuid, uuid, uuid),
  public.can_edit_blocker_for(uuid, uuid, uuid, uuid, uuid), public.can_see_department_summary(uuid),
  public.can_see_person_work(uuid), public.can_see_daily_update(uuid), public.can_edit_daily_update(uuid),
  public.can_log_daily_item(uuid, uuid), public.can_see_meeting_row(uuid, public.meeting_kind, uuid),
  public.can_see_meeting(uuid), public.can_edit_meeting(uuid), public.can_see_meeting_guests(uuid),
  public.can_link_meeting(uuid, uuid, uuid), public.can_see_handoff_for(uuid, uuid, uuid),
  public.can_edit_handoff_for(uuid, uuid, uuid),
  public.can_write_handoff(uuid, uuid, uuid, uuid, uuid, uuid, public.handoff_status, uuid, timestamptz), public.can_review(text, uuid),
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
  public.can_manage_person(uuid), public.can_decide_request_of(uuid), public.can_see_onboarding_item(uuid, uuid, text),
  public.can_see_joiner_setup_row(public.joiner_setup_status, uuid),
  public.can_see_setup_request_row(uuid, uuid), public.can_see_requisition(uuid),
  public.can_edit_requisition(uuid), public.can_see_candidates_of(uuid), public.can_edit_candidates_of(uuid),
  public.can_see_candidate_contacts(), public.can_see_work_sheet(uuid), public.can_see_alert_for(uuid, text),
  public.can_decide_access_request(uuid), public.can_see_record(text, uuid), public.can_see_audit_row(text),
  public.can_edit_setting(text), public.can_edit_alert_rule(text), public.can_see_saved_view(uuid, boolean)
  to authenticated, service_role;

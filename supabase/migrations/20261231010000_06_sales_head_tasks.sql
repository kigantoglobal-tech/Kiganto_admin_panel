-- The Head of Sales gives tasks (user decision, 31 Dec 2026, Q-50; docs/02 F8, docs/04 §3 note 26).
--
--   To anybody who works here, as the Business Head does: in the department of that person, with a client or a project the Head
--   of Sales can see.
--
--   A  the questions   heads_task: which tasks they change; task_fits: in which department a task they file stands
--   B  filing          tasks_insert and work_tasks_flow
--   C  changing        1. a task they filed, for whoever: what a writer changes (words, client, project, reviewer, day, priority,
--                         effort, who does it, cancelled with a reason). The work itself (its steps, its evidence, the decision
--                         on it) belongs to whoever does it and whoever checks that person.
--                      2. a task that somebody else gave to one of the people they check (private.task_check_rule, the one list)
--                         and that stands in Sales or Sales Operations: as a Team Lead in their department, and it stays there.
--                      3. every other task: as before. They read none of another department by having given one.
--   D  from an alert and a remark
--
-- Not changed: who reads a task, a client or a project; who checks whom (Q-48; nobody checks their own); HR (checks, files
-- none); recurring work (task_templates); handoffs; the CSV file of tasks; a cover of the approvals of the Head of Sales
-- (checks, files none).
create function pg_temp.patch_sales_tasks(p_fn regprocedure, variadic p_lines text[]) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if length(v_def) - length(replace(v_def, p_lines[i], '')) <> length(p_lines[i]) then
      raise exception 'P5 sales tasks: "%" was not found once in %', p_lines[i], p_fn;
    end if;
    v_def := replace(v_def, p_lines[i], p_lines[i + 1]);
  end loop;
  execute v_def;
end $$;

-- =====================================================================================================
-- A. The questions
-- =====================================================================================================
create function private.sales_departments() returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(d.id), '{}'::uuid[]) from private.task_check_rule() r join public.departments d on d.code = r.department where r.role = 'sales_head';
$$;
comment on function private.sales_departments() is
  'Q-50: the departments whose tasks the Head of Sales changes also when somebody else filed them: those private.task_check_rule gives the role.';

-- By their own role: a cover is not asked, so it files and changes nothing.
create function private.heads_task(p_assignee uuid, p_assigned_by uuid, p_department uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'sales_head' and p_assignee is distinct from me.id
       and (p_assigned_by is not distinct from me.id
            or (p_department = any (private.sales_departments()) and private.checks_tasks_of(me.id, p_assignee)))
    from private.me() me), false);
$$;
comment on function private.heads_task(uuid, uuid, uuid) is
  'Q-50: the caller is the Head of Sales and changes this task: they filed it, or it stands in Sales or Sales Operations and belongs to somebody whose tasks they check. Never their own.';

-- The list a task stands in is read and changed by the lead of that department, so it is one of whoever does the work.
create function private.task_fits(p_assignee uuid, p_department uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select a.department_id is not distinct from d.id or d.lead_person_id is not distinct from a.id
        or exists (select 1 from public.business_units u where u.id = d.unit_id and u.head_person_id = a.id)
        or (a.department_id is null and (a.unit_id is null or a.unit_id = d.unit_id))
        or (d.id = any (private.sales_departments()) and (a.role = 'sales_head' or a.department_id = any (private.sales_departments())))
    from public.people a, public.departments d where a.id = p_assignee and d.id = p_department), false);
$$;
comment on function private.task_fits(uuid, uuid) is
  'Q-50: a task from the Head of Sales for this person may stand in this department: their own, one they lead or whose unit they head; for the sales people Sales and Sales Operations; for somebody without a department those of their unit.';
revoke all on function private.sales_departments(), private.heads_task(uuid, uuid, uuid), private.task_fits(uuid, uuid)
  from public, anon, authenticated, service_role;

-- =====================================================================================================
-- B and C. Filing and changing
-- =====================================================================================================
select pg_temp.patch_sales_tasks('public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.task_status, boolean, timestamptz)',
  '            or (old.id is not null and (me.id in (old.assignee_id, old.reviewer_id)',
  '            or (p_id is null and me.role = ''sales_head'' and private.task_fits(p_assignee_id, p_department_id)
                and (p_brand_id is null or public.can_see_brand(p_brand_id)))
            or (old.id is not null and private.heads_task(old.assignee_id, old.assigned_by, old.department_id)
                and (p_department_id = old.department_id or private.task_fits(p_assignee_id, p_department_id))
                and (p_brand_id is null or p_brand_id = old.brand_id or public.can_see_brand(p_brand_id)))
            or (old.id is not null and (me.id in (old.assignee_id, old.reviewer_id)');
select pg_temp.patch_sales_tasks('public.can_edit_task(uuid)',
  'or t.assignee_id in (select private.reach_checked_people())', 'or t.assignee_id in (select private.reach_checked_people())
        or private.heads_task(t.assignee_id, t.assigned_by, t.department_id)');
select pg_temp.patch_sales_tasks('private.work_tasks_flow()',
  '  v_new_checker boolean := false;
begin
', '  v_new_checker boolean := false;
  -- Q-50: the Head of Sales changes this task (private.heads_task).
  v_heads boolean := false;
begin
',
  'if v_signed_in and public.my_role() in (''sales_head'', ''sales_exec'', ''sales_ops'', ''hr'', ''talent'',
                                            ''finance'', ''portal_admin'') then',
  'if v_signed_in and public.my_role() in (''sales_exec'', ''sales_ops'', ''hr'', ''talent'', ''finance'', ''portal_admin'') then',
  'does not file tasks; the Founder, Business Head, DMH, Operations Head, Account Managers,', 'does not file tasks; the Founder, Business Head, DMH, Operations Head, Head of Sales, Account Managers,',
  '    -- N-1 (round 2b): the id and the template are the system''s',
  '    if v_signed_in and public.my_role() = ''sales_head'' and not private.task_fits(new.assignee_id, new.department_id) then
      raise exception using errcode = ''42501'',
        message = ''tasks: choose the department of the person who gets the task (docs/04 §3)'';
    end if;
    -- N-1 (round 2b): the id and the template are the system''s',
  '  -- F8 (round 2b, QA D9 option (a)): the roles that do not file tasks work only on their own',
  '  v_heads := v_signed_in and not v_new_checker and private.heads_task(old.assignee_id, old.assigned_by, old.department_id);
  -- F8 (round 2b, QA D9 option (a)): the roles that do not file tasks work only on their own',
  '     and old.assignee_id is distinct from v_me and not v_new_checker
', '     and old.assignee_id is distinct from v_me and not v_new_checker and not v_heads
',
  '  if v_signed_in and not v_new_checker and private.only_checks_task(', '  if v_signed_in and not v_new_checker and not v_heads and private.only_checks_task(',
  '  -- Signed-in callers only, as the guards: trusted code (migrations, seeds, the recurring job, definer
',
  '  if v_heads then
    if new.department_id is distinct from old.department_id and not private.task_fits(new.assignee_id, new.department_id) then
      raise exception using errcode = ''42501'',
        message = ''tasks: choose the department of the person who gets the task (docs/04 §3)'';
    end if;
    -- What somebody else gave to the sales people stays with them.
    if old.assigned_by is distinct from v_me
       and (new.department_id is null or new.department_id <> all (private.sales_departments())
            or (new.assignee_id is distinct from old.assignee_id and not private.checks_tasks_of(v_me, new.assignee_id))) then
      raise exception using errcode = ''42501'',
        message = ''tasks: a task that somebody else gave to the sales people stays in Sales and Sales Operations; the Head of Sales gives a new one to another team (docs/04 §3)'';
    end if;
    if v_moved and new.status = ''under_review'' and old.status <> ''submitted'' then
      raise exception using errcode = ''42501'', message = ''tasks: a review starts once the task is submitted (docs/02 F8)'';
    end if;
    -- The work of somebody they do not check: its steps, its evidence and the decision on it are not theirs. Once it is handed
    -- in, who did it and by when stay, because these count in the score of that person.
    -- (source: written by promote_thread and alert_make_task only, guard_tasks.)
    if old.assignee_id not in (select private.reach_checked_people()) then
      if v_moved and not (new.status = ''cancelled'' or old.status in (''draft'', ''cancelled'') and new.status in (''draft'', ''assigned'')) then
        raise exception using errcode = ''42501'',
          message = ''tasks: the Head of Sales gave this task and cancels it; whoever does it moves it on, and whoever checks that person decides on it (docs/04 §3)'';
      end if;
      if old.status in (''submitted'', ''under_review'', ''approved'', ''closed'') and (new.assignee_id, new.due_at) is distinct from (old.assignee_id, old.due_at) then
        raise exception using errcode = ''42501'',
          message = ''tasks: the work was handed in, so the person and the due time stay (docs/02 F8)'';
      end if;
      if to_jsonb(new) - ''{title,description,acceptance_criteria,brand_id,project_id,milestone_id,sow_item_id,department_id,unit_id,assignee_id,reviewer_id,due_at,priority,effort,meet_url,status,cancelled_reason,source,source_ref,updated_at,updated_by}''::text[]
         is distinct from to_jsonb(old) - ''{title,description,acceptance_criteria,brand_id,project_id,milestone_id,sow_item_id,department_id,unit_id,assignee_id,reviewer_id,due_at,priority,effort,meet_url,status,cancelled_reason,source,source_ref,updated_at,updated_by}''::text[] then
        raise exception using errcode = ''42501'',
          message = ''tasks: the evidence and the progress of a task belong to whoever does it (docs/04 §3)'';
      end if;
    end if;
  end if;
  -- Signed-in callers only, as the guards: trusted code (migrations, seeds, the recurring job, definer
');

-- The form of the task page. HR and the others stay without one.
select pg_temp.patch_sales_tasks('public.task_edit_rights(uuid)',
  '''operations_head'', ''account_manager'',
                              ''team_lead'', ''employee'')', '''operations_head'', ''sales_head'', ''account_manager'',
                              ''team_lead'', ''employee'')',
  '      when (me.role in (''digital_marketing_head''', '      when me.role = ''sales_head'' then case when private.heads_task(t.assignee_id, t.assigned_by, t.department_id) then ''all'' else ''none'' end
      when (me.role in (''digital_marketing_head''');

create function public.can_head_task(p_task_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select private.heads_task(t.assignee_id, t.assigned_by, t.department_id) from public.tasks t where t.id = p_task_id), false);
$$;
comment on function public.can_head_task(uuid) is
  'Q-50: the caller is the Head of Sales and changes this task (private.heads_task). Whether they also decide on it says can_check_task. For the notes on it and for the page; the rules decide.';
revoke all on function public.can_head_task(uuid) from public, anon;
grant execute on function public.can_head_task(uuid) to authenticated;

-- A note needs the same right as a change (docs/04 §4).
alter policy task_events_insert on public.task_events with check (
  actor_id = (select public.current_person_id())
  and kind in ('note', 'comment_link') and from_value is null and to_value is null
  and at >= now() - interval '5 minutes' and at <= now() + interval '5 minutes'
  and (select public.can_edit_task(task_id))
  and (not (select public.can_check_task(task_id)) or (select public.can_head_task(task_id)))
  and ((select public.my_role()) not in ('sales_head', 'sales_exec', 'sales_ops', 'hr', 'talent', 'finance', 'portal_admin')
       or exists (select 1 from public.tasks t where t.id = task_events.task_id and t.assignee_id = (select public.current_person_id()))
       or (select public.can_head_task(task_id))));

-- =====================================================================================================
-- D. From an alert and a remark
-- =====================================================================================================
select pg_temp.patch_sales_tasks('private.alert_facts(uuid)', 'not in (''sales_head'', ''sales_exec'',', 'not in (''sales_exec'',');
-- A remark on a client or a deal carries another department, or none: their task stands in the department of who does it.
select pg_temp.patch_sales_tasks('public.promote_thread(uuid, text, text, uuid, timestamptz, uuid, public.priority, uuid, date)',
  'coalesce(p_department_id, o.department_id,', 'coalesce(p_department_id,
                       case when public.my_role() = ''sales_head'' then (select p.department_id from public.people p where p.id = v_assignee) end,
                       o.department_id,');

select pg_temp.patch_sales_tasks('private.handover_kinds()',
  'the brand''''s Account Manager or the Business Head reassigns a task.', 'the Head of Sales for the people they check, the brand''''s Account Manager or the Business Head reassigns a task.',
  'the brand''''s Account Manager or the Business Head chooses the reviewer.', 'the Head of Sales for the people they check, the brand''''s Account Manager or the Business Head chooses the reviewer.');

comment on function private.work_tasks_flow() is
  'P1-T14 BEFORE INSERT OR UPDATE on tasks, after guard_tasks: required reasons (blocked, cancelled, changes requested; trimmed, not cleared while blocked or cancelled), decisions only after submission, tasks filed only by the docs/04 §3 writers (others change only tasks assigned to them; the Head of Sales those they filed and those of the sales people, Q-50), no sent id or template_id, acknowledged_at, started_at, submitted_at written on the move, approved_at and first_pass on approval, reviewed_at at the first decision, no review decision by someone who worked on the task, no approval by the person who submitted it, task keys from the sequence.';

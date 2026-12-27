-- P5 tasks: what the audit of 27 Dec 2026 found missing around tasks, handoffs, decisions and role profiles.
--
--   A  edit a task      the policies allowed it already. New: who sees which form (public.task_edit_rights); a lead hands on
--                       a recurring task they got themselves; nobody gives a task to somebody who left.
--   B  source           a person who files a task may say two things about where it came from: it follows from a decision
--                       that was made and that they read, or it is a process improvement. Nothing else, and never later.
--                       KPIs BH-06 and OPS-06 count these two.
--   C  handoffs         accepting one makes its task in the same step (public.accept_handoff), once.
--   D  role profiles    a save says what the person saw; a part somebody else changed meanwhile is not saved over.
--   E  decisions        a deferred decision has a new day; when that day is over the alert speaks again.
create function pg_temp.patch_p5_tasks(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5 tasks: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- =====================================================================================================
-- A. Editing a task
-- =====================================================================================================
-- Recurring work goes to the lead of the department, who is then its assignee, and an assignee does not reassign. So a
-- Team Lead or head hands on a recurring task of their own department while nobody has started it: the person who does
-- it and the reviewer, nothing else. Not the due date, and not work that has begun (docs/02 F8).
create function public.can_hand_on_task(p_task_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select t.source = 'recurring' and t.assignee_id = me.id and t.started_at is null
       and t.status in ('draft', 'assigned', 'acknowledged')
       and me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
       and t.department_id = any (private.work_department_ids())
    from public.tasks t, private.me() me
    where t.id = p_task_id), false);
$$;
comment on function public.can_hand_on_task(uuid) is
  'P5 tasks: the caller got this recurring task as the lead of its department and nobody has started it, so they may give it to somebody else (docs/02 F8).';

-- Which form the task page shows: all; details (a reviewer without the department or the client: no other person, client
-- or project); hand_on; none. The policies and guard_tasks still decide every save.
create function public.task_edit_rights(p_task_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case
      when t.status in ('approved', 'closed', 'cancelled') or not public.can_see_task(t.id)
           or me.role not in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'account_manager',
                              'team_lead', 'employee') then 'none'
      when public.is_top() then 'all'
      when public.can_hand_on_task(t.id) then 'hand_on'
      when t.assignee_id = me.id or public.delegated_to_me(t.assignee_id, 'approvals') then 'none'
      when (me.role in ('digital_marketing_head', 'operations_head', 'team_lead')
            and t.department_id = any (private.work_department_ids()))
           or (t.brand_id is not null and public.manages_brand(t.brand_id)) then 'all'
      when t.reviewer_id = me.id then 'details'
      else 'none' end
    from public.tasks t, private.me() me
    where t.id = p_task_id), 'none');
$$;
comment on function public.task_edit_rights(uuid) is
  'P5 tasks: what the caller may change on a task: all, details, hand_on or none. For the page only; the policies and guard_tasks decide.';

-- A task whose assignee cannot open its client: the task is still theirs, but not the client's page. A hint for whoever
-- may change the task, never a refusal: Studio works for clients its people are not on (docs/02 F9). The rule is the one
-- of private.recurring_client.
create function public.task_assignee_lacks_client(p_task_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select t.brand_id is not null and public.task_edit_rights(t.id) <> 'none'
       and not exists (
         select 1 from public.people p join public.brands b on b.id = t.brand_id
         where p.id = t.assignee_id
           and (p.role in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance')
                or (p.role = 'account_manager' and p.id = b.account_manager_id)
                or p.id in (select h.id from private.brand_reach_holders(b.id) h (id))))
    from public.tasks t where t.id = p_task_id), false);
$$;
comment on function public.task_assignee_lacks_client(uuid) is
  'P5 tasks: the assignee of this task cannot open its client. Answered only to whoever may change the task.';

create function private.still_works_here(p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select auth_hooks.person_has_access(p_person);
$$;
comment on function private.still_works_here(uuid) is 'P5 tasks: this person has not left (auth_hooks.person_has_access), for private.guard_tasks.';

revoke all on function public.can_hand_on_task(uuid), public.task_edit_rights(uuid), public.task_assignee_lacks_client(uuid),
  private.still_works_here(uuid) from public, anon;
grant execute on function public.can_hand_on_task(uuid), public.task_edit_rights(uuid), public.task_assignee_lacks_client(uuid),
  private.still_works_here(uuid) to authenticated;

do $$
begin
  perform pg_temp.patch_p5_tasks('public.can_write_task_columns(uuid,uuid,uuid,timestamptz)'::regprocedure,
    'or not s.assignee_side)
       and (p_due_at', 'or not s.assignee_side or public.can_hand_on_task(s.id))
       and (p_due_at');
  perform pg_temp.patch_p5_tasks('private.guard_tasks()'::regprocedure, '  bad text[];
begin', '  bad text[];
  hand_on boolean := false;
begin');
  perform pg_temp.patch_p5_tasks('private.guard_tasks()'::regprocedure, '  if assignee_side and new.assignee_id is distinct from old.assignee_id then',
    '  -- P5 tasks: nor does it go to somebody who left. The lead of the department hands on recurring work that nobody started.
  if new.assignee_id is distinct from old.assignee_id and not private.still_works_here(new.assignee_id) then
    raise exception using errcode = ''22023'', message = ''tasks: the assignee has left; choose somebody who works here'';
  end if;
  hand_on := assignee_side and new.assignee_id is distinct from old.assignee_id and new.status is not distinct from old.status
             and public.can_hand_on_task(old.id);
  if assignee_side and not hand_on and new.assignee_id is distinct from old.assignee_id then');
  perform pg_temp.patch_p5_tasks('private.guard_tasks()'::regprocedure, '                          ''closed_at'', ''reviewed_at'', ''updated_at'', ''updated_by'']);',
    '                          ''closed_at'', ''reviewed_at'', ''updated_at'', ''updated_by''])
      and not (hand_on and k in (''assignee_id'', ''reviewer_id''));');

  -- ===================================================================================================
  -- B. Where a task came from
  -- ===================================================================================================
  -- The decision is looked up as the caller, so it is one they read.
  perform pg_temp.patch_p5_tasks('private.guard_tasks()'::regprocedure, '    if new.source is distinct from ''manual'' or new.source_ref is not null then',
    '    -- P5 tasks: but a person says that a task follows from a decision that was made and that they read (BH-06), or that
    -- it is a process improvement (OPS-06).
    if not private.still_works_here(new.assignee_id) then
      raise exception using errcode = ''22023'', message = ''tasks: the assignee has left; choose somebody who works here'';
    end if;
    if new.source = ''decision'' and exists (select 1 from public.decisions d where d.id = new.source_ref and d.status = ''decided'') then
      null;
    elsif new.source = ''improvement'' and new.source_ref is null then
      null;
    elsif new.source is distinct from ''manual'' or new.source_ref is not null then');

  -- ===================================================================================================
  -- C. Handoffs: the task is the database's
  -- ===================================================================================================
  perform pg_temp.patch_p5_tasks('private.guard_handoffs()'::regprocedure, '  if new.status = ''accepted'' and old.status is distinct from ''accepted'' then',
    '  if new.task_id is distinct from old.task_id then
    raise exception using errcode = ''42501'', message = ''handoffs: the task is linked by the database when it is made (spec @sys)'';
  end if;
  if new.status = ''accepted'' and old.status is distinct from ''accepted'' then');

  -- ===================================================================================================
  -- E. Decisions: a deferred one waits until its new day, not for ever
  -- ===================================================================================================
  perform pg_temp.patch_p5_tasks('alerts.rule_decision_overdue(timestamptz)'::regprocedure, 'where d.status = ''open'' and',
    'where d.status in (''open'', ''deferred'') and');
end $$;
create index on public.tasks (source_ref) where source = 'decision';

-- Accepts a handoff and makes its task, or makes the task of one that was accepted without. The receiving side only, by the
-- one rule of public.can_write_handoff: whoever may move it to its next status. The task goes to the receiving department
-- with the client of the handoff, also when the receiving side does not have that client otherwise: whoever asked did.
-- The handoff is locked, so two people make one task: the second one gets it back, with created = false.
create function public.accept_handoff(p_handoff_id uuid, p_assignee_id uuid, p_due_at timestamptz,
                                      p_title text default null, p_description text default null)
  returns table (task_id uuid, task_key text, created boolean)
  language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_me uuid := public.current_person_id();
  h public.handoffs;
  v_title text := nullif(btrim(p_title, E' \t\r\n'), '');
  v_text text := nullif(btrim(p_description, E' \t\r\n'), '');
  v_id uuid;
  v_key text;
begin
  if v_me is not null then
    select * into h from public.handoffs x where x.id = p_handoff_id for update;
  end if;
  -- One answer for a handoff that does not exist and one the caller has no part in.
  if h.id is null or not public.can_see_handoff_for(h.from_department_id, h.to_department_id, h.requested_by) then
    raise exception using errcode = '42501', message = 'accept_handoff: no handoff you can accept';
  end if;
  if h.status not in ('requested', 'accepted') then
    raise exception using errcode = '22023', message = 'accept_handoff: this handoff is closed';
  end if;
  if not public.can_write_handoff(h.id, h.from_department_id, h.to_department_id, h.brand_id, h.task_id, h.requested_by,
       case h.status when 'requested' then 'accepted' else 'done' end::public.handoff_status,
       case h.status when 'requested' then v_me else h.accepted_by end, now()) then
    raise exception using errcode = '42501', message = 'accept_handoff: only the receiving side accepts a handoff (docs/02 F9)';
  end if;
  if h.task_id is not null then
    return query select t.id, t.key, false from public.tasks t where t.id = h.task_id;
    return;
  end if;
  if p_assignee_id is null or not private.still_works_here(p_assignee_id) then
    raise exception using errcode = '22023', detail = 'assignee_id', message = 'accept_handoff: choose somebody who works here';
  end if;
  if p_due_at is null then
    raise exception using errcode = '22023', detail = 'due', message = 'accept_handoff: add the due date and time';
  end if;
  if length(v_title) > 200 or length(v_text) > 2000 then
    raise exception using errcode = '22023', message = 'accept_handoff: a title has at most 200 characters and an outcome 2000';
  end if;

  insert into public.tasks (key, title, description, brand_id, department_id, unit_id, assigned_by, assignee_id, status, due_at)
  select '', coalesce(v_title, 'Handoff from ' || f.name), v_text, h.brand_id, d.id, d.unit_id, v_me, p_assignee_id, 'assigned', p_due_at
  from public.departments d, public.departments f
  where d.id = h.to_department_id and f.id = h.from_department_id
  returning id, key into v_id, v_key;
  update public.handoffs x
     set task_id = v_id, status = 'accepted',
         accepted_by = case h.status when 'requested' then v_me else x.accepted_by end,
         accepted_at = case h.status when 'requested' then now() else x.accepted_at end
   where x.id = h.id;
  return query select v_id, v_key, true;
end $$;
comment on function public.accept_handoff(uuid, uuid, timestamptz, text, text) is
  'P5 tasks (docs/02 F9): the receiving side accepts a handoff and makes its one task in one step, or makes the task of one accepted without. Checks the caller itself.';
revoke all on function public.accept_handoff(uuid, uuid, timestamptz, text, text) from public, anon;
grant execute on function public.accept_handoff(uuid, uuid, timestamptz, text, text) to authenticated;

-- =====================================================================================================
-- D. Role profiles
-- =====================================================================================================
-- The profile has no version: HR edits the steps, the Portal Admin the home page, and neither should refuse the other.
-- So the caller sends the parts they save and those parts as they saw them, and gets them back as they are stored. Null:
-- one of these changed meanwhile, and nothing is written. The policy and guard_columns decide, as for a plain update.
create function public.save_role_profile(p_role public.app_role, p_seen jsonb, p_new jsonb) returns jsonb
  language plpgsql set search_path = public, pg_temp as $$
declare
  v_now jsonb;
begin
  if jsonb_typeof(p_new) is distinct from 'object' or p_new = '{}'::jsonb
     or p_new - array['home_page', 'daily_update_required', 'capacity_points_per_week', 'default_kpi_codes',
                      'get_started_steps', 'joiner_items'] <> '{}'::jsonb then
    raise exception using errcode = '22023', message = 'save_role_profile: send the parts of the profile to save';
  end if;
  select to_jsonb(r) into v_now from public.role_profiles r where r.role = p_role for update;
  if v_now is null then
    raise exception using errcode = '42501', message = 'save_role_profile: no profile you can change';
  end if;
  if exists (select 1 from jsonb_object_keys(p_new) k where v_now -> k is distinct from p_seen -> k) then
    return null;
  end if;
  update public.role_profiles r
     set home_page = case when p_new ? 'home_page' then p_new ->> 'home_page' else r.home_page end,
         daily_update_required = case when p_new ? 'daily_update_required' then (p_new ->> 'daily_update_required')::boolean else r.daily_update_required end,
         capacity_points_per_week = case when p_new ? 'capacity_points_per_week' then (p_new ->> 'capacity_points_per_week')::int else r.capacity_points_per_week end,
         default_kpi_codes = case when p_new ? 'default_kpi_codes'
           then array(select x.code from jsonb_array_elements_text(p_new -> 'default_kpi_codes') with ordinality x (code, n) order by x.n)
           else r.default_kpi_codes end,
         get_started_steps = case when p_new ? 'get_started_steps' then p_new -> 'get_started_steps' else r.get_started_steps end,
         joiner_items = case when p_new ? 'joiner_items' then p_new -> 'joiner_items' else r.joiner_items end
   where r.role = p_role
  returning to_jsonb(r) into v_now;
  return (select jsonb_object_agg(k, v_now -> k) from jsonb_object_keys(p_new) k);
end $$;
comment on function public.save_role_profile(public.app_role, jsonb, jsonb) is
  'P5 tasks: saves parts of a role profile as the caller and returns them; null, and nothing is written, when one of these parts is not what the caller saw.';
revoke all on function public.save_role_profile(public.app_role, jsonb, jsonb) from public, anon;
grant execute on function public.save_role_profile(public.app_role, jsonb, jsonb) to authenticated;

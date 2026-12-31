-- The Head of Sales answers the handoffs to Sales and Sales Operations (user decision, 31 Dec 2026, Q-50; docs/02 F9, docs/04 §3
-- note 26), as a Team Lead those to a department they lead: accepting with the task for one of their people, declining with a
-- reason, making the task later, marking it done with its notes.
--
--   Which departments: private.sales_departments, so private.task_check_rule. Only handoffs TO them. The rules of a Team Lead
--   hold: whoever asked for a handoff, and whoever covers the approvals of the one who asked, never answers it.
--   A stand-in (F17), as for a Team Lead: whoever covers the approvals of a Head of Sales reads these handoffs, and answers them
--   when they are a Team Lead or a unit head themself. The Business Head and the Founder answer every handoff, as before.
--   The alert about one that nobody answers: to the lead of the department, else to the Head of Sales, else on as before.
--
-- Not changed: who asks for a handoff (the Head of Sales asks for none), every other department, every other role.
create function pg_temp.patch_sales_handoffs(p_fn regprocedure, variadic p_lines text[]) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if length(v_def) - length(replace(v_def, p_lines[i], '')) <> length(p_lines[i]) then
      raise exception 'P5 sales handoffs: "%" was not found once in %', p_lines[i], p_fn;
    end if;
    v_def := replace(v_def, p_lines[i], p_lines[i + 1]);
  end loop;
  execute v_def;
end $$;

-- =====================================================================================================
-- A. The questions
-- =====================================================================================================
create function private.heads_sales(p_answers boolean) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select me.role = 'sales_head'
        or ((not p_answers or me.role in ('digital_marketing_head', 'operations_head', 'team_lead'))
            and exists (select 1 from public.delegations dl join public.people h on h.id = dl.from_person_id
                        where dl.to_person_id = me.id and h.role = 'sales_head' and auth_hooks.person_has_access(h.id)
                          and (select private.today()) between dl.starts_on and dl.ends_on and 'approvals' = any (coalesce(dl.covers, '{}'::text[]))))
    from private.me() me where me.role <> 'portal_admin'), false);
$$;
comment on function private.heads_sales(boolean) is
  'Q-50: the caller is the Head of Sales or covers their approvals today. true: who answers handoffs, so of the covers only a Team Lead or a unit head, as for the handoffs of a Team Lead.';

create function private.answers_sales_handoff(p_to uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_to = any (private.sales_departments()) and private.heads_sales(true), false);
$$;
comment on function private.answers_sales_handoff(uuid) is
  'Q-50: the caller is the receiving side of a handoff to this department as the Head of Sales, or as who covers for them.';

create function private.reach_sales_handoffs() returns setof uuid
  language sql stable security definer rows 2 set search_path = public, pg_temp as $$
  select d from unnest(private.sales_departments()) d where (select private.heads_sales(false));
$$;
comment on function private.reach_sales_handoffs() is
  'Q-50: the departments whose incoming handoffs the caller reads as the Head of Sales, or as who covers for them. Empty for everybody else.';
revoke all on function private.heads_sales(boolean), private.answers_sales_handoff(uuid) from public, anon, authenticated, service_role;
revoke all on function private.reach_sales_handoffs() from public, anon, service_role;
grant execute on function private.reach_sales_handoffs() to authenticated;

-- =====================================================================================================
-- B. Reading and answering
-- =====================================================================================================
alter policy handoffs_select on public.handoffs using (
  (select public.my_role()) in ('founder', 'business_head', 'operations_head')
  or requested_by in (select private.reach_line_people())
  or from_department_id in (select private.reach_home_departments()) or to_department_id in (select private.reach_home_departments())
  or from_department_id in (select private.reach_work_departments()) or to_department_id in (select private.reach_work_departments())
  or to_department_id in (select private.reach_sales_handoffs()));
select pg_temp.patch_sales_handoffs('public.can_see_handoff_for(uuid, uuid, uuid)',
  'or p_from = any (private.work_department_ids()) or p_to = any (private.work_department_ids())',
  'or p_from = any (private.work_department_ids()) or p_to = any (private.work_department_ids())
        or p_to in (select private.reach_sales_handoffs())');
select pg_temp.patch_sales_handoffs('public.can_edit_handoff_for(uuid, uuid, uuid)',
  'or p_requested_by = me.id', 'or p_requested_by = me.id
        or private.answers_sales_handoff(p_to)');
select pg_temp.patch_sales_handoffs('public.can_write_handoff(uuid, uuid, uuid, uuid, uuid, uuid, public.handoff_status, uuid, timestamptz)',
  'or (me.role = ''team_lead'' and old.to_department_id = any (private.department_ids(true)))',
  'or (me.role = ''team_lead'' and old.to_department_id = any (private.department_ids(true)))
                     or private.answers_sales_handoff(old.to_department_id)');
select pg_temp.patch_sales_handoffs('public.handoff_side(uuid, uuid, uuid)',
  'or (me.role = ''team_lead'' and p_to = any (private.department_ids(true)))',
  'or (me.role = ''team_lead'' and p_to = any (private.department_ids(true)))
           or private.answers_sales_handoff(p_to)');
-- The task is for one of their people; the Business Head and the Founder choose whom they like, as before.
select pg_temp.patch_sales_handoffs('public.accept_handoff(uuid, uuid, timestamptz, text, text)',
  '  if p_due_at is null then', '  if private.answers_sales_handoff(h.to_department_id)
     and not exists (select 1 from public.people p where p.id = p_assignee_id and p.department_id = any (private.sales_departments())) then
    raise exception using errcode = ''22023'', detail = ''assignee_id'', message = ''accept_handoff: choose somebody of Sales or Sales Operations'';
  end if;
  if p_due_at is null then');

-- =====================================================================================================
-- C. Being asked: the home, and the alert
-- =====================================================================================================
select pg_temp.patch_sales_handoffs('private.home_waiting()',
  'and h.to_department_id in (select private.reach_work_departments())));',
  'and h.to_department_id in (select private.reach_work_departments()))
         or (coalesce(h.requested_by <> all (v_for), true) and (select private.heads_sales(true)) and h.to_department_id in (select private.reach_sales_handoffs())));');
select pg_temp.patch_sales_handoffs('alerts.handoff_owner(uuid)',
  '    (select u.head_person_id from public.departments d', '    -- Q-50: a department of the Head of Sales without a lead of its own.
    case when p_department = any (private.sales_departments()) then setup.holder(''sales_head'') end,
    (select u.head_person_id from public.departments d');
comment on function alerts.handoff_owner(uuid) is
  'P5 M-4: who can accept a handoff to this department: its lead; else, for Sales and Sales Operations, the Head of Sales (Q-50); else the head of its unit, the Operations Head, the Business Head. Nobody who has left.';
select pg_temp.patch_sales_handoffs('alerts.rule_handoff_not_accepted(timestamptz)',
  'case when o.owner = td.lead_person_id then', 'case when o.owner = td.lead_person_id
                          or (td.id = any (private.sales_departments()) and exists (select 1 from public.people p where p.id = o.owner and p.role = ''sales_head'')) then');

-- For the page: at which departments the Head of Sales answers. No secret: docs/04 says it.
create function public.sales_handoff_departments() returns setof uuid
  language sql stable security definer rows 2 set search_path = public, pg_temp as $$
  select unnest(private.sales_departments());
$$;
comment on function public.sales_handoff_departments() is
  'Q-50: the departments whose handoffs the Head of Sales answers (private.task_check_rule). For the page only; the rules decide.';
revoke all on function public.sales_handoff_departments() from public, anon;
grant execute on function public.sales_handoff_departments() to authenticated;

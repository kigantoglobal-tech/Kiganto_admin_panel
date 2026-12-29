-- Who checks the regular work (user decision, 28 Dec 2026, Q-48; docs/02 F8, docs/04 §3 note 26).
--
--   The Head of Sales checks the tasks of the people in Sales and Sales Operations, HR those of the people in Talent. The
--   Business Head has the rest that no Team Lead and no unit head checks, also the own tasks of the Head of Sales and of HR.
--   It goes by the role of the one who checks and by the department of the one who has the task (private.task_check_rule),
--   never by a name.
--
-- WHAT THEY GET: reading these tasks, and deciding on them once they are handed in (start the review, approve, ask for
--   changes, close what is approved). Not one word, day or person on them changes by it, they file no task, and no other
--   department opens. Whoever covers their approvals (F17) does the same, but for a task of their own and of the one they
--   cover for: that is the assignee's side everywhere.
-- WHERE IT STANDS: private.reach_checked_people() is the one list. Asked by tasks_select, can_see_task_row, can_edit_task,
--   can_write_task, work_tasks_flow, can_approve_task (messages) and home_task_reviews (home, Waiting for my decision);
--   can_be_task_reviewer (naming one) asks the rule for the one who is named.
create function pg_temp.patch_who_checks(p_fn regprocedure, variadic p_lines text[]) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if length(v_def) - length(replace(v_def, p_lines[i], '')) <> length(p_lines[i]) then
      raise exception 'P5 who checks: "%" was not found once in %', p_lines[i], p_fn;
    end if;
    v_def := replace(v_def, p_lines[i], p_lines[i + 1]);
  end loop;
  execute v_def;
end $$;

-- =====================================================================================================
-- A. The rule
-- =====================================================================================================
create function private.task_check_rule() returns table (role public.app_role, department text)
  language sql immutable set search_path = public, pg_temp as $$
  values ('sales_head'::public.app_role, 'sales'), ('sales_head', 'sales_ops'), ('hr', 'talent');
$$;
comment on function private.task_check_rule() is
  'Q-48: which role checks the tasks of the people of which department (its code), beside the Team Leads, the unit heads and the Business Head.';

-- Nobody's own, and nobody's of the same role: the tasks of a Head of Sales and of HR go to the Business Head.
create function private.checks_tasks_of(p_checker uuid, p_assignee uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.people c
    join private.task_check_rule() r on r.role = c.role
    join public.departments d on d.code = r.department
    join public.people a on a.department_id = d.id
    where c.id = p_checker and a.id = p_assignee and a.id <> c.id and auth_hooks.person_has_access(c.id)
      and a.role <> c.role and a.role not in ('founder', 'business_head'));
$$;
comment on function private.checks_tasks_of(uuid, uuid) is
  'Q-48: this person checks the tasks of that one by private.task_check_rule. By their own role: a cover is in reach_checked_people.';

-- The people whose tasks the caller checks, for themself or for somebody whose approvals they cover.
create function private.reach_checked_people() returns setof uuid
  language sql stable security definer rows 10 set search_path = public, pg_temp as $$
  with me as materialized (select m.id, m.role from private.me() m where m.role <> 'portal_admin'),
  heads as materialized (
    select me.id, me.role from me where me.role in (select r.role from private.task_check_rule() r)
    union
    select h.id, h.role from me
    join public.delegations dl on dl.to_person_id = me.id
    join public.people h on h.id = dl.from_person_id
    where h.role in (select r.role from private.task_check_rule() r) and auth_hooks.person_has_access(h.id)
      and (select private.today()) between dl.starts_on and dl.ends_on and 'approvals' = any (coalesce(dl.covers, '{}'::text[])))
  select a.id from heads h
  join private.task_check_rule() r on r.role = h.role
  join public.departments d on d.code = r.department
  join public.people a on a.department_id = d.id
  where a.id <> h.id and a.id <> (select me.id from me) and a.role <> h.role and a.role not in ('founder', 'business_head');
$$;
comment on function private.reach_checked_people() is
  'Q-48: the people whose tasks the caller reads and checks by private.task_check_rule, for themself or for whom they cover approvals. Empty for everybody else.';

-- The caller has nothing on this task but the check.
create function private.only_checks_task(p_assignee uuid, p_department uuid, p_brand uuid, p_reviewer uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select p_assignee is distinct from me.id and p_assignee in (select private.reach_checked_people())
       and not (me.role in ('founder', 'business_head')
                or (me.role in ('digital_marketing_head', 'operations_head', 'team_lead') and p_department = any (private.work_department_ids()))
                or (p_brand is not null and public.manages_brand(p_brand))
                or (p_reviewer is not distinct from me.id and me.role in ('digital_marketing_head', 'operations_head', 'account_manager', 'team_lead', 'employee')))
    from private.me() me), false);
$$;
comment on function private.only_checks_task(uuid, uuid, uuid, uuid) is
  'Q-48: the caller may decide on this task only because they check the work of its assignee (reach_checked_people).';
revoke all on function private.task_check_rule(), private.checks_tasks_of(uuid, uuid), private.only_checks_task(uuid, uuid, uuid, uuid)
  from public, anon, authenticated, service_role;
-- Asked by a policy, as the other reach_ functions.
revoke all on function private.reach_checked_people() from public, anon, service_role;
grant execute on function private.reach_checked_people() to authenticated;

-- =====================================================================================================
-- B. Reading
-- =====================================================================================================
alter policy tasks_select on public.tasks using (
  (select public.my_role()) in ('founder', 'business_head')
  or (select public.current_person_id()) = assignee_id or (select public.current_person_id()) = reviewer_id or (select public.current_person_id()) = assigned_by
  or assignee_id in (select private.reach_line_people())
  or department_id in (select private.reach_work_departments())
  or brand_id in (select private.reach_delivery_brands())
  or project_id in (select private.reach_projects())
  or assignee_id in (select private.reach_checked_people()));
select pg_temp.patch_who_checks('public.can_see_task_row(uuid, uuid, uuid, uuid, uuid, uuid)',
  'or (p_project_id is not null and private.in_project(p_project_id))',
  'or (p_project_id is not null and private.in_project(p_project_id))
        or p_assignee_id in (select private.reach_checked_people())');

-- The other way round, who reads this task: for messages, remarks and lists (90_perf pins that both say the same).
create function private.check_holders(p_assignee uuid) returns setof uuid
  language sql stable security definer rows 5 set search_path = public, pg_temp as $$
  with heads as materialized (
    select c.id from public.people a
    join public.departments d on d.id = a.department_id
    join private.task_check_rule() r on r.department = d.code
    join public.people c on c.role = r.role
    where a.id = p_assignee and a.id <> c.id and a.role <> c.role and a.role not in ('founder', 'business_head'))
  select h.id from heads h
  union
  select x.id from heads h
  join public.people f on f.id = h.id and auth_hooks.person_has_access(f.id)
  join public.delegations dl on dl.from_person_id = f.id
  join public.people x on x.id = dl.to_person_id and x.role <> 'portal_admin' and x.id <> p_assignee
  where (select private.today()) between dl.starts_on and dl.ends_on and 'approvals' = any (coalesce(dl.covers, '{}'::text[]));
$$;
comment on function private.check_holders(uuid) is
  'Q-48: who checks the tasks of this person by private.task_check_rule, covers of their approvals included: private.reach_checked_people the other way round.';
revoke all on function private.check_holders(uuid) from public, anon, authenticated, service_role;
select pg_temp.patch_who_checks('private.readers_of(text, uuid, text)',
  '         or sp.id in (select h.id from private.line_holders(t.assignee_id) h (id))
         or sp.id in (select h.id from private.work_department_holders(t.department_id) h (id))',
  '         or sp.id in (select h.id from private.line_holders(t.assignee_id) h (id))
         or sp.id in (select h.id from private.check_holders(t.assignee_id) h (id))
         or sp.id in (select h.id from private.work_department_holders(t.department_id) h (id))');
select pg_temp.patch_who_checks('private.readable_record_ids(text, uuid[])',
  '             or t.assignee_id in (select private.reach_line_people())
             or t.department_id in',
  '             or t.assignee_id in (select private.reach_line_people())
             or t.assignee_id in (select private.reach_checked_people())
             or t.department_id in');

-- =====================================================================================================
-- C. Deciding
-- =====================================================================================================
select pg_temp.patch_who_checks('public.can_edit_task(uuid)',
  'or me.id in (t.assignee_id, t.reviewer_id)', 'or me.id in (t.assignee_id, t.reviewer_id)
        or t.assignee_id in (select private.reach_checked_people())');
-- As the named reviewer: the task stays where it is and with whom it is.
select pg_temp.patch_who_checks('public.can_write_task(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.task_status, boolean, timestamptz)',
  'or (old.id is not null and me.id in (old.assignee_id, old.reviewer_id)',
  'or (old.id is not null and (me.id in (old.assignee_id, old.reviewer_id) or old.assignee_id in (select private.reach_checked_people()))');
select pg_temp.patch_who_checks('private.work_tasks_flow()',
  '     and old.assignee_id is distinct from v_me then
    raise exception using errcode = ''42501'',
      message = ''tasks: this role changes only the tasks assigned to it (docs/04 §3)'';
  end if;
',
  '     and old.assignee_id is distinct from v_me
     and not private.only_checks_task(old.assignee_id, old.department_id, old.brand_id, old.reviewer_id) then
    raise exception using errcode = ''42501'',
      message = ''tasks: this role changes only the tasks assigned to it (docs/04 §3)'';
  end if;
  -- Q-48: the Head of Sales, HR and whoever covers for them decide on the work of the people they check, and change nothing else on it.
  if v_signed_in and private.only_checks_task(old.assignee_id, old.department_id, old.brand_id, old.reviewer_id)
     and not ((v_moved and (old.status in (''submitted'', ''under_review'') and new.status in (''under_review'', ''approved'', ''changes_requested'')
                            or old.status = ''approved'' and new.status = ''closed''))
              and to_jsonb(new) - ''{status,reviewed_at,approved_at,closed_at,first_pass,updated_at,updated_by}''::text[]
                  = to_jsonb(old) - ''{status,reviewed_at,approved_at,closed_at,first_pass,updated_at,updated_by}''::text[]) then
    raise exception using errcode = ''42501'',
      message = ''tasks: whoever checks this work approves it or asks for changes once it is submitted, and changes nothing else on it (docs/04 §3)'';
  end if;
');
select pg_temp.patch_who_checks('private.can_be_task_reviewer(uuid, uuid, uuid, uuid)',
  'and (r.role in (''founder'', ''business_head'')', 'and (r.role in (''founder'', ''business_head'')
            or private.checks_tasks_of(r.id, p_assignee_id)');
select pg_temp.patch_who_checks('private.can_approve_task(uuid)',
  '''account_manager'', ''team_lead'', ''employee'')', '''account_manager'', ''team_lead'', ''employee'')
            or t.assignee_id in (select private.reach_checked_people()))', '    select public.my_role() in', '    select (public.my_role() in');

-- For the page: which buttons to offer. The rules above decide.
create function public.can_check_task(p_task_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select private.only_checks_task(t.assignee_id, t.department_id, t.brand_id, t.reviewer_id) from public.tasks t where t.id = p_task_id), false);
$$;
comment on function public.can_check_task(uuid) is
  'Q-48: the caller decides on this task because they check the work of its assignee (the Head of Sales, HR, or a cover of their approvals), and changes nothing else on it. For the page only.';
revoke all on function public.can_check_task(uuid) from public, anon;
grant execute on function public.can_check_task(uuid) to authenticated;

-- The home: the same for all tasks at once.
select pg_temp.patch_who_checks('private.home_task_reviews()',
  '  v_departments uuid[] := ''{}'';
', '  v_departments uuid[] := ''{}'';
  v_checked uuid[] := array(select private.reach_checked_people());
  -- Sales, HR, Talent and Finance decide no task but those they check (Q-48), also when one names them.
  v_decides boolean := public.my_role() in (''founder'', ''business_head'', ''digital_marketing_head'', ''operations_head'', ''account_manager'', ''team_lead'', ''employee'');
',
  '  -- work_tasks_flow: sales, HR, Talent and Finance decide no task, also when one names them (D9, D13).
  if me is null or v_role not in (''founder'', ''business_head'', ''digital_marketing_head'', ''operations_head'', ''account_manager'', ''team_lead'', ''employee'') then',
  '  if me is null or not (v_decides or cardinality(v_checked) > 0) then',
  'where (v_top or t.reviewer_id = me or t.department_id', 'where (v_top or t.assignee_id = any (v_checked) or (v_decides and t.reviewer_id = me) or t.department_id');
select pg_temp.patch_who_checks('private.home_tiles()',
  '(''reviews'', ''{founder,business_head,digital_marketing_head,operations_head,account_manager,team_lead,employee}'')',
  '(''reviews'', ''{founder,business_head,digital_marketing_head,operations_head,sales_head,account_manager,team_lead,employee,hr}'')');

-- =====================================================================================================
-- D. Who the nightly job names
-- =====================================================================================================
-- The nearest Team Lead or unit head above; else the Team Lead of the department, for somebody without one above; else who
-- checks the department by the rule; else the Business Head; else the Founder. A Business Head has the Founder only. A Business Head or a Founder right above comes in their turn, so that somebody of Sales who reports to the
-- Business Head is still checked by the Head of Sales.
-- Two steps, for speed (P5-DESIGN-review-4): the few people who could, in their order, from cheap questions; then the costly one,
-- private.can_be_task_reviewer, about one after the other until somebody may. plpgsql keeps the plans.
create function private.checker_candidates(p_person uuid, p_department uuid) returns setof uuid
  language plpgsql stable security definer rows 5 set search_path = public, pg_temp as $$
begin
  return query
  with recursive a as materialized (
    select p.id, p.role, p.manager_id, d.code from public.people p left join public.departments d on d.id = p.department_id where p.id = p_person
  ), up (id, depth) as (
    select a.manager_id, 1 from a
    union all
    select p.manager_id, u.depth + 1 from up u join public.people p on p.id = u.id where u.depth < 6
  ), near as materialized (
    select u.id, min(u.depth) as depth from up u where u.id is not null group by 1
  ), could as materialized (
    select n.id from near n
    union select p.id from public.people p where p.role in ('business_head', 'founder')
    union select p.id from a join private.task_check_rule() r on r.department = a.code join public.people p on p.role = r.role
    union select d.lead_person_id from public.departments d where d.id = p_department and d.lead_person_id is not null
  )
  select c.id
  from could join public.people c on c.id = could.id cross join a left join near n on n.id = c.id
  where c.id <> a.id and a.role <> 'founder' and not (a.role = 'business_head' and c.role = 'business_head')
  order by case when c.role in ('business_head', 'founder') then 4
                -- As private.checks_tasks_of has it.
                when c.role <> a.role and a.role not in ('founder', 'business_head')
                     and exists (select 1 from private.task_check_rule() r where r.role = c.role and r.department = a.code) then 3
                when n.id is null then 2 else 1 end,
           n.depth nulls last, c.role = 'founder',
           -- Two of a role: who leads a department, as setup.holder has it.
           exists (select 1 from public.departments d where d.lead_person_id = c.id) desc, c.created_at, c.id;
end $$;
comment on function private.checker_candidates(uuid, uuid) is
  'P5 routine, Q-48: who could check the tasks of this person, in order (see private.task_checker). Whether they may is private.can_be_task_reviewer.';
create or replace function private.task_checker(p_person uuid, p_department uuid, p_brand uuid) returns uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  c uuid;
begin
  for c in select x from private.checker_candidates(p_person, p_department) x loop
    if private.can_be_task_reviewer(c, p_person, p_department, p_brand) then
      return c;
    end if;
  end loop;
  return null;
end $$;
comment on function private.task_checker(uuid, uuid, uuid) is
  'P5 routine, Q-48: who checks a recurring task of this person: the nearest Team Lead or unit head above, else the Team Lead of the department, else the Head of Sales or HR for their departments (task_check_rule), else the Business Head, else the Founder; for a Business Head the Founder only; null for the Founder.';
revoke all on function private.checker_candidates(uuid, uuid) from public, anon, authenticated, service_role;
-- Tasks the job made already for the next days keep the reviewer they have, and the Head of Sales or HR may decide on them all the same.

-- Somebody without a single working day has no day a task could be due: they get none, and the others of the list theirs
-- (before, the whole list failed).
select pg_temp.patch_who_checks('private.recurring_receivers(uuid)',
  'where t.id = p_template and auth_hooks.person_has_access(w.person_id);',
  'where t.id = p_template and auth_hooks.person_has_access(w.person_id) 
    and (select cardinality(x.working_days) is distinct from 0 from public.people x where x.id = w.person_id);');

-- =====================================================================================================
-- E. Recurring work that names somebody who leaves
-- =====================================================================================================
select pg_temp.patch_who_checks('private.handover_kinds()',
  '    (40, ''brand'', ''brand as Account Manager''',
  '    (33, ''recurring'', ''recurring work that names them'', ''lists of recurring work that name them'', ''set'', ''task_templates'', ''person_id'', null,
     ''(r.active is not false and r.gives_to = ''''person'''')'', ''r.name'', ''(select d.name from public.departments d where d.id = r.department_id)'',
     ''''''/tasks?tab=templates'''''', ''/tasks'', null,
     ''The Team Lead of the department, the Business Head or the Founder changes who gets recurring work.''),
    (40, ''brand'', ''brand as Account Manager''',
  '''/tasks/'''' || r.key'', ''/tasks'', ''{founder,business_head,digital_marketing_head,operations_head,account_manager,team_lead}'',',
  '''/tasks/'''' || r.key'', ''/tasks'', ''{founder,business_head,digital_marketing_head,operations_head,sales_head,account_manager,team_lead,hr}'',');
select pg_temp.patch_who_checks('private.handover_refusal(text, uuid, uuid)',
  'the department''''s Team Lead or the brand''''s Account Manager'';', 'the department''''s Team Lead, the brand''''s Account Manager, or the Head of Sales or HR for the people they check'';');

-- And when nobody handed it over: whoever may change it is told once, as for a client who stops it. gone: told already.
alter table private.recurring_stops add column gone boolean not null default false;
comment on column private.recurring_stops.gone is 'P5 who checks: told already that the person the template names has left, or left its department; false again once somebody gets the tasks.';
select pg_temp.patch_who_checks('tasks.create_recurring(date)',
  '      if v_gets = 0 then
        v_skipped := v_skipped + 1;
        continue;
      end if;
',
  '      if v_gets = 0 then
        v_skipped := v_skipped + 1;
        if r.gives_to = ''person'' then
          insert into private.recurring_stops as s (template_id, lead_id, first_day, gone) select r.id, t.person_id, v_today, true from public.task_templates t where t.id = r.id
          on conflict (template_id) do update set lead_id = excluded.lead_id, first_day = excluded.first_day, gone = true
            where not s.gone or s.lead_id is distinct from excluded.lead_id;
          get diagnostics v_rows = row_count;
          if v_rows > 0 then
            perform setup.tell(
              -- The Team Lead of the department, else the Business Head or the Founder who wrote it, else a Business Head.
              coalesce((select p.id from public.people p where p.id = r.lead and p.role = ''team_lead'' and p.id <> t.person_id and auth_hooks.person_has_access(p.id)),
                       (select p.id from public.people p where p.id = r.writer and p.role in (''founder'', ''business_head'') and p.id <> t.person_id and auth_hooks.person_has_access(p.id)),
                       setup.holder(''business_head'', t.person_id), setup.holder(''founder'', t.person_id)),
              ''decision_needed'', ''Recurring work stopped: '' || r.name,
              alerts.name_of(t.person_id) || case when auth_hooks.person_has_access(t.person_id) then case when (select cardinality(x.working_days) from public.people x where x.id = t.person_id) = 0 then '' has no working days'' else '' is not in '' || r.department || '' any more'' end else '' has left'' end
                || '', so nothing is created from it. Choose somebody else, or switch it off.'', ''/tasks'', ''tab=templates'')
            from public.task_templates t where t.id = r.id;
          end if;
        end if;
        continue;
      end if;
      update private.recurring_stops s set gone = false where s.template_id = r.id and s.gone;
');

-- =====================================================================================================
-- F. Who reads a list of the whole company
-- =====================================================================================================
-- A list without a department was read by everybody, when such a list made no tasks. Now it can be for one person, with
-- instructions for them. It is read by who gets it, who checks it, who may change it (the Business Head and the Founder), and
-- whoever reads the tasks of one of those who get it: their managers and the lead or head of their department. A list for the
-- lead that names no department still makes nothing and is still read by all; one with a department by the department.
create function private.reach_task_people() returns setof uuid
  language sql stable security definer rows 20 set search_path = public, pg_temp as $$
  select private.reach_line_people()   -- with the caller
  union
  select private.reach_checked_people()
  union
  select p.id from public.people p where p.department_id in (select private.reach_work_departments());
$$;
comment on function private.reach_task_people() is
  'P5 routine: the caller, and the people whose tasks they read because of who these people are: below them, in a department they lead or head, or checked by them.';
create function private.task_people_roles() returns setof public.app_role
  language sql stable security definer rows 5 set search_path = public, pg_temp as $$
  select distinct p.role from public.people p where p.id in (select private.reach_task_people());
$$;
comment on function private.task_people_roles() is 'P5 routine: the roles of private.reach_task_people.';
revoke all on function private.reach_task_people(), private.task_people_roles() from public, anon, service_role;
grant execute on function private.reach_task_people(), private.task_people_roles() to authenticated;
alter policy task_templates_select on public.task_templates using (
  (select public.my_role()) in ('founder', 'business_head')
  or department_id in (select private.reach_home_departments()) or department_id in (select private.reach_work_departments())
  or (department_id is null and (
        (gives_to = 'lead' and (select public.current_person_id()) is not null)
        or person_id in (select private.reach_task_people())
        or for_role in (select private.task_people_roles())
        or (gives_to = 'brand_managers' and 'account_manager' in (select private.task_people_roles())))));
-- The same for one list, for the two functions of the page. The Business Head and the Founder have passed can_see_department.
create function private.reads_company_list(p_gives public.recurring_receiver, p_person uuid, p_role public.app_role) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(case p_gives
    when 'lead' then public.current_person_id() is not null
    when 'person' then p_person in (select private.reach_task_people())
    when 'role' then p_role in (select private.task_people_roles())
    else 'account_manager' in (select private.task_people_roles()) end, false);
$$;
revoke all on function private.reads_company_list(public.recurring_receiver, uuid, public.app_role) from public, anon, authenticated, service_role;
select pg_temp.patch_who_checks('public.recurring_stops()',
  '(t.department_id is null and public.current_person_id() is not null)', '(t.department_id is null and private.reads_company_list(t.gives_to, t.person_id, t.for_role))');
select pg_temp.patch_who_checks('public.recurring_people()',
  '(t.department_id is null and public.current_person_id() is not null)', '(t.department_id is null and private.reads_company_list(t.gives_to, t.person_id, t.for_role))');

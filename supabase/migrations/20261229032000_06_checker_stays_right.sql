-- A task that waits never waits for nobody (orchestration/reports/P5-DESIGN-review-3.md; docs/02 F8, docs/04 §3 note 26).
--
--   A  who may check a task that names them, and who should instead
--   B  when a person changes role, department, manager or leaves: their open tasks, and those they check, get the right
--      checker in the same step; every night for whoever left by the date; once for what is there now
--   C  the second line: the home, Waiting for my decision, the alert and the message at handing in take a checker who may not
--      decide for none
--   D  a cover of approvals writes no notes on these tasks
--   E  a request for a new ad that ends: what makes it not count
create function pg_temp.patch_checker_right(p_fn regprocedure, variadic p_lines text[]) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if length(v_def) - length(replace(v_def, p_lines[i], '')) <> length(p_lines[i]) then
      raise exception 'P5 checker stays right: "%" was not found once in %', p_lines[i], p_fn;
    end if;
    v_def := replace(v_def, p_lines[i], p_lines[i + 1]);
  end loop;
  execute v_def;
end $$;

-- =====================================================================================================
-- A. Who may, and who should
-- =====================================================================================================
-- What public.can_write_task and work_tasks_flow ask of the reviewer a task names, about somebody who is not signed in: they
-- work here, have a role that decides tasks or check this person's work (task_check_rule), neither have the task nor worked on
-- it, and open its project. The Founder and the Business Head always.
create function private.may_check_task(p_person uuid, p_task uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(r.id)
       and (r.role in ('founder', 'business_head')
            or (r.id is distinct from t.assignee_id
                and (r.role in ('digital_marketing_head', 'operations_head', 'account_manager', 'team_lead', 'employee')
                     or private.checks_tasks_of(r.id, t.assignee_id))
                and not private.worked_on_task(t.id, r.id)
                -- Without a sign-in nothing can be said about what they open.
                and (t.project_id is null or r.auth_user_id is null
                     or r.id = any (coalesce(private.readers_of('project', t.project_id, null), '{}')))))
    from public.tasks t join public.people r on r.id = p_person
    where t.id = p_task), false);
$$;
comment on function private.may_check_task(uuid, uuid) is
  'P5 who checks: this person may decide on this task when it names them as reviewer (can_write_task and work_tasks_flow, for somebody who is not signed in). A cover that passes is not asked: private.checker_decides.';

-- And today: who covers the approvals of the person who has the task is on that person's side.
create function private.checker_decides(p_person uuid, p_task uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.may_check_task(p_person, p_task)
    and not exists (
      select 1 from public.tasks t
      join public.delegations dl on dl.from_person_id = t.assignee_id and dl.to_person_id = p_person
      join public.people r on r.id = p_person and r.role not in ('founder', 'business_head')
      where t.id = p_task and (select private.today()) between dl.starts_on and dl.ends_on and 'approvals' = any (coalesce(dl.covers, '{}'::text[])));
$$;
comment on function private.checker_decides(uuid, uuid) is 'P5 who checks: private.may_check_task, and today they do not cover for the person who has the task.';

-- private.task_checker with all it could name, in its order; the first one is the answer, as before.
create function private.task_checkers(p_person uuid, p_department uuid, p_brand uuid) returns table (person_id uuid, place int)
  language sql stable security definer rows 5 set search_path = public, pg_temp as $$
  with recursive up (id, depth) as (
    select p.manager_id, 1 from public.people p where p.id = p_person
    union all
    select p.manager_id, u.depth + 1 from up u join public.people p on p.id = u.id where u.depth < 6
  )
  select c.id, (row_number() over (
           order by case when c.role in ('business_head', 'founder') then 4 when private.checks_tasks_of(c.id, p_person) then 3 when u.id is null then 2 else 1 end,
                    u.depth nulls last, c.role = 'founder',
                    -- Two of a role: who leads a department, as setup.holder has it.
                    exists (select 1 from public.departments d where d.lead_person_id = c.id) desc, c.created_at, c.id))::int
  from public.people c
  left join (select u.id, min(u.depth) as depth from up u group by 1) u on u.id = c.id
  where (u.id is not null or c.role in ('business_head', 'founder') or c.role in (select r.role from private.task_check_rule() r)
         or c.id = (select d.lead_person_id from public.departments d where d.id = p_department))
    and not exists (select 1 from public.people p where p.id = p_person and (p.role = 'founder' or p.role = 'business_head' and c.role = 'business_head'))
    and private.can_be_task_reviewer(c.id, p_person, p_department, p_brand);
$$;
comment on function private.task_checkers(uuid, uuid, uuid) is
  'P5 who checks: everybody who could check a task of this person, in the order of private.task_checker, which takes the first.';
create or replace function private.task_checker(p_person uuid, p_department uuid, p_brand uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select x.person_id from private.task_checkers(p_person, p_department, p_brand) x order by x.place limit 1;
$$;
-- For one task: the first of them who did not work on it and opens its project.
create function private.checker_of_task(p_task uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select x.person_id
  from public.tasks t cross join lateral private.task_checkers(t.assignee_id, t.department_id, t.brand_id) x
  where t.id = p_task and private.may_check_task(x.person_id, t.id)
  order by x.place limit 1;
$$;
comment on function private.checker_of_task(uuid) is
  'P5 who checks: who should check this task now: the first of private.task_checkers who may (may_check_task); null for a task of the Founder.';

-- =====================================================================================================
-- B. The right checker, in the same step
-- =====================================================================================================
-- Open tasks that name a checker who may no longer decide, whoever wrote the name; one who still may stays. The history has the
-- change (work_tasks_log), and the new checker is told of what waits already with the message for work that is handed in.
-- p_people: tasks they have or check; null: all.
create function private.renew_checkers(p_people uuid[] default null, p_tell boolean default true) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_done jsonb;
  r record;
begin
  -- Read by work_tasks_flow (the caller may not be somebody who changes this task) and work_tasks_tell (told below).
  perform set_config('kiganto.new_checker', 'on', true);
  with late as materialized (
    select t.id, private.checker_of_task(t.id) as checker from public.tasks t
    where t.reviewer_id is not null and t.status not in ('approved', 'closed', 'cancelled')
      and (p_people is null or t.assignee_id = any (p_people) or t.reviewer_id = any (p_people))
      and not private.may_check_task(t.reviewer_id, t.id)
  ), done as (
    update public.tasks t set reviewer_id = late.checker from late
    where t.id = late.id and t.reviewer_id is distinct from late.checker
    returning t.id, t.reviewer_id, t.status, t.due_at)
  select coalesce(jsonb_agg(to_jsonb(d)), '[]') into v_done from done d;
  perform set_config('kiganto.new_checker', '', true);
  if p_tell then
    for r in
      select x.reviewer_id, array_agg(x.id order by x.due_at, x.id) as ids
      from jsonb_to_recordset(v_done) x(id uuid, reviewer_id uuid, status public.task_status, due_at timestamptz)
      where x.status in ('submitted', 'under_review') and x.reviewer_id is not null and x.reviewer_id is distinct from me
      group by 1
    loop
      begin
        perform private.tell_about_tasks('task_submitted', r.reviewer_id, r.ids, me);
      exception when others then
        raise warning 'renew_checkers: task_submitted was not written (%)', sqlstate;
      end;
    end loop;
  end if;
  return jsonb_array_length(v_done);
end $$;
comment on function private.renew_checkers(uuid[], boolean) is
  'P5 who checks: gives every open task whose named checker may not decide any more (may_check_task) the right one (checker_of_task), and tells them of what waits. After a change of people, and every night with tasks.create_recurring.';

select pg_temp.patch_checker_right('private.work_tasks_flow()',
  '  v_moved boolean;
begin
', '  v_moved boolean;
  -- private.renew_checkers names another checker, and changes nothing else.
  v_new_checker boolean := false;
begin
  if tg_op = ''UPDATE'' then
    v_new_checker := coalesce(current_setting(''kiganto.new_checker'', true), '''') = ''on''
      and to_jsonb(new) - ''{reviewer_id,updated_at,updated_by}''::text[] = to_jsonb(old) - ''{reviewer_id,updated_at,updated_by}''::text[];
  end if;
',
  '     and old.assignee_id is distinct from v_me
     and not private.only_checks_task(', '     and old.assignee_id is distinct from v_me and not v_new_checker
     and not private.only_checks_task(',
  '  if v_signed_in and private.only_checks_task(', '  if v_signed_in and not v_new_checker and private.only_checks_task(');
select pg_temp.patch_checker_right('private.work_tasks_tell()',
  '  if private.quiet_change() then', '  if private.quiet_change() or coalesce(current_setting(''kiganto.new_checker'', true), '''') = ''on'' then');

-- A change of people is never stopped by it: what goes wrong is a warning, the lists below show the task all the same, and the
-- night tries again.
create function private.after_people_checkers() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_ids uuid[];
begin
  select array_agg(n.id) into v_ids from new_rows n join old_rows o on o.id = n.id
  where (n.role, n.department_id, n.manager_id, n.employment_status, n.exit_on) is distinct from (o.role, o.department_id, o.manager_id, o.employment_status, o.exit_on);
  if v_ids is not null then
    begin
      perform private.renew_checkers(v_ids);
    exception when others then
      raise warning 'after_people_checkers: the checkers stay as they were (%)', sqlstate;
    end;
  end if;
  return null;
end $$;
comment on function private.after_people_checkers() is
  'P5 who checks: after a change of role, department, manager or employment, private.renew_checkers for the tasks these people have or check. Never stops the change.';
create trigger people_78_checkers after update on public.people
  referencing old table as old_rows new table as new_rows for each statement execute function private.after_people_checkers();

-- Whoever leaves by the date alone (exit_on), and whatever a change above could not do.
select pg_temp.patch_checker_right('tasks.create_recurring(date)',
  'begin
  select * into v_window from work.day_window();
', 'begin
  begin
    perform private.renew_checkers();
  exception when others then
    raise warning ''tasks.create_recurring: the checkers stay as they were (%)'', sqlstate;
  end;
  select * into v_window from work.day_window();
');

-- =====================================================================================================
-- C. The second line
-- =====================================================================================================
-- Waiting for my decision and the figure on the home both come from here.
select pg_temp.patch_checker_right('private.home_task_reviews()',
  '(x.reviewer_id is null or x.reviewer_id = any (v_for))', '(x.reviewer_id is null or x.reviewer_id = any (v_for) or not private.checker_decides(x.reviewer_id, x.id))');
select pg_temp.patch_checker_right('alerts.rule_task_review_waiting(timestamptz)',
  'coalesce(t.reviewer_id, alerts.lead_of(t.department_id, t.assignee_id))',
  'case when t.reviewer_id is null then alerts.lead_of(t.department_id, t.assignee_id)
                                   when private.checker_decides(t.reviewer_id, t.id) then t.reviewer_id
                                   else private.checker_of_task(t.id) end');
-- p_not is the one who hands in: then the message goes to who decides. Without it, work_tasks_tell compares before and after.
select pg_temp.patch_checker_right('private.reviews_go_to(uuid[], uuid, uuid, uuid, uuid, uuid)',
  'if p_reviewer is distinct from p_not and private.can_be_told(p_reviewer) then',
  'if p_reviewer is distinct from p_not and private.can_be_told(p_reviewer)
     and (p_not is null or private.checker_decides(p_reviewer, p_tasks[1])) then');

revoke all on function private.may_check_task(uuid, uuid), private.checker_decides(uuid, uuid), private.task_checkers(uuid, uuid, uuid),
  private.checker_of_task(uuid), private.renew_checkers(uuid[], boolean), private.after_people_checkers()
  from public, anon, authenticated, service_role;

-- =====================================================================================================
-- D. No notes by who only checks
-- =====================================================================================================
-- The Head of Sales and HR could write none; now whoever covers for them neither. The words of a decision are its note.
alter policy task_events_insert on public.task_events with check (
  actor_id = (select public.current_person_id())
  and kind in ('note', 'comment_link') and from_value is null and to_value is null
  and at >= now() - interval '5 minutes' and at <= now() + interval '5 minutes'
  and (select public.can_edit_task(task_id))
  and not (select public.can_check_task(task_id))
  and ((select public.my_role()) not in ('sales_head', 'sales_exec', 'sales_ops', 'hr', 'talent', 'finance', 'portal_admin')
       or exists (select 1 from public.tasks t where t.id = task_events.task_id and t.assignee_id = (select public.current_person_id()))));

-- =====================================================================================================
-- E. A request for a new ad that nobody needs any more
-- =====================================================================================================
-- Until now every request that ended this way counted nowhere, and so did a decline whose reason began with the same words: so
-- Studio could take its own late answers out of BH-03, DMH-03 and OPS-02. Now a mark says it, which only end_ad_request writes, and
-- only for the side that asked (who asked, their cover, the lead of the asking department) or a head. Closed by Studio it is a
-- decline; when Studio had accepted it, it counts by the day it was accepted.
alter table public.handoffs
  add column not_needed boolean not null default false,
  add constraint handoffs_not_needed_ended check (not not_needed or (status = 'declined' and ad_creative_id is not null));
comment on column public.handoffs.not_needed is 'Declined because nobody needs it any more, said by the side that asked or by a head; not counted as accepted or not (BH-03, DMH-03, OPS-02) [filled by: sys]';
select pg_temp.patch_checker_right('private.guard_handoffs()',
  '  if new.task_id is distinct from old.task_id then', '  if new.not_needed is distinct from old.not_needed then
    raise exception using errcode = ''42501'', message = ''handoffs: that nobody needs it any more is said with "No longer needed" (docs/02 F9)'';
  end if;
  if new.task_id is distinct from old.task_id then');
select pg_temp.patch_checker_right('public.end_ad_request(uuid, text)',
  'decline_reason = ''No longer needed: '' || v_reason where', 'decline_reason = ''No longer needed: '' || v_reason,
    not_needed = public.handoff_side(h.from_department_id, h.to_department_id, h.requested_by) in (''requesting'', ''both'')
                 or public.my_role() in (''founder'', ''business_head'', ''digital_marketing_head'', ''operations_head'')
  where');
select pg_temp.patch_checker_right('kpi.handoff_facts(date,date,text)',
  'kpi.kept(d.was, d.now, ''{accepted,done}'', ''accepted_at'', d.over_at)',
  'kpi.kept(d.was || case when d.was ->> ''status'' = ''declined'' and d.was ->> ''accepted_at'' is not null then ''{"status": "accepted"}''::jsonb else ''{}'' end,
                                            d.now || case when d.now ->> ''status'' = ''declined'' and d.now ->> ''accepted_at'' is not null then ''{"status": "accepted"}''::jsonb else ''{}'' end,
                                            ''{accepted,done}'', ''accepted_at'', d.over_at)',
  'where not (d.was ->> ''ad_creative_id'' is not null and d.was ->> ''status'' = ''declined'' and coalesce(d.was ->> ''decline_reason'', '''') like ''No longer needed: %'')',
  'where not coalesce((d.was ->> ''not_needed'')::boolean, false)');

-- =====================================================================================================
-- Once, for what is there now
-- =====================================================================================================
-- Without a message, as whatever a migration does; the tasks stand on the new checker's list.
do $$ begin perform private.renew_checkers(null, false); end $$;

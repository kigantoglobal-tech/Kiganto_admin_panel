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
-- In two halves: what they are for the person who has the task, and what they had to do with this one.
create function private.may_check_person(p_person uuid, p_assignee uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select auth_hooks.person_has_access(r.id)
       and (r.role in ('founder', 'business_head')
            or (r.id is distinct from p_assignee
                and (r.role in ('digital_marketing_head', 'operations_head', 'account_manager', 'team_lead', 'employee')
                     or private.checks_tasks_of(r.id, p_assignee))))
    from public.people r where r.id = p_person), false);
$$;
comment on function private.may_check_person(uuid, uuid) is
  'P5 who checks: this person may decide on tasks of that one that name them, whatever the task (private.may_check_task has the rest).';
create function private.may_check_work(p_person uuid, p_task uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select r.role in ('founder', 'business_head')
        -- The costly question only about somebody who had the task once, or put in its evidence.
        or (not ((exists (select 1 from public.task_events e where e.task_id = t.id and e.kind = 'assignee' and r.id::text in (e.from_value, e.to_value))
                  or r.id = t.assignee_id
                  or exists (select 1 from public.audit_log l where l.table_name = 'tasks' and l.record_id = t.id and l.actor_id = r.id))
                 and private.worked_on_task(t.id, r.id))
            -- Without a sign-in nothing can be said about what they open.
            and (t.project_id is null or r.auth_user_id is null
                 or r.id = any (coalesce(private.readers_of('project', t.project_id, null), '{}'))))
    from public.tasks t join public.people r on r.id = p_person
    where t.id = p_task), false);
$$;
comment on function private.may_check_work(uuid, uuid) is
  'P5 who checks: this person did not work on this task and opens its project; the Founder and the Business Head always.';
create function private.may_check_task(p_person uuid, p_task uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select private.may_check_person(p_person, t.assignee_id) and private.may_check_work(p_person, t.id) from public.tasks t where t.id = p_task), false);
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

-- For one task: the first who may check this person, did not work on the task and opens its project.
create function private.checker_of_task(p_task uuid) returns uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  t public.tasks;
  c uuid;
begin
  select * into t from public.tasks x where x.id = p_task;
  for c in select x from private.checker_candidates(t.assignee_id, t.department_id) x loop
    if private.can_be_task_reviewer(c, t.assignee_id, t.department_id, t.brand_id) and private.may_check_task(c, t.id) then
      return c;
    end if;
  end loop;
  return null;
end $$;
comment on function private.checker_of_task(uuid) is
  'P5 who checks: who should check this task now: as private.task_checker, and somebody who may (may_check_task); null for a task of the Founder.';

-- private.may_check_task and checker_decides about the checkers the tasks name, for many tasks at once: what depends on the two
-- people is asked once for each pair, and only the rest for each task.
--   p_people    tasks they have or check; null: all
--   p_waiting   only what waits for a decision, and as of today: a checker who covers for the person who has the task counts too
create function private.tasks_without_checker(p_people uuid[], p_waiting boolean) returns setof uuid
  language plpgsql stable security definer rows 20 set search_path = public, pg_temp as $$
begin
  return query
  with named as materialized (
    select t.id, t.reviewer_id, t.assignee_id from public.tasks t
    where t.reviewer_id is not null
      and case when p_waiting then t.status in ('submitted', 'under_review') else t.status not in ('approved', 'closed', 'cancelled') end
      and (p_people is null or t.assignee_id = any (p_people) or t.reviewer_id = any (p_people))
  ), pairs as materialized (
    select n.reviewer_id, n.assignee_id from named n group by 1, 2
  ), judged as materialized (
    select p.reviewer_id, p.assignee_id,
           private.may_check_person(p.reviewer_id, p.assignee_id)
           and not (p_waiting and exists (
             select 1 from public.delegations dl join public.people r on r.id = p.reviewer_id and r.role not in ('founder', 'business_head')
             where dl.from_person_id = p.assignee_id and dl.to_person_id = p.reviewer_id
               and private.today() between dl.starts_on and dl.ends_on and 'approvals' = any (coalesce(dl.covers, '{}'::text[])))) as may
    from pairs p
  )
  select n.id from named n join judged j on j.reviewer_id = n.reviewer_id and j.assignee_id = n.assignee_id
  where case when j.may then not private.may_check_work(n.reviewer_id, n.id) else true end;
end $$;
comment on function private.tasks_without_checker(uuid[], boolean) is
  'P5 who checks: open tasks that name a checker who may not decide: not private.may_check_task; with p_waiting only those that wait, and not private.checker_decides.';

-- =====================================================================================================
-- B. The right checker, in the same step
-- =====================================================================================================
-- Open tasks that name a checker who may no longer decide, whoever wrote the name; one who still may stays. The history has the
-- change (work_tasks_log), and the new checker is told of what waits already with the message for work that is handed in.
-- The new one is asked once for each person who has such tasks (and department and client), not for each task.
--   p_people  tasks they have or check; null: all
--   p_most    at most so many tasks, what waits first; null: all
create function private.renew_checkers(p_people uuid[] default null, p_tell boolean default true, p_most int default null) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_done jsonb;
  r record;
begin
  -- Read by work_tasks_flow (the caller may not be somebody who changes this task) and work_tasks_tell (told below).
  perform set_config('kiganto.new_checker', 'on', true);
  with late as materialized (
    select t.id, t.assignee_id, t.department_id, t.brand_id
    from private.tasks_without_checker(p_people, false) x join public.tasks t on t.id = x
    order by t.status in ('submitted', 'under_review') desc, t.due_at, t.id limit p_most
  ), firsts as materialized (
    select g.*, private.task_checker(g.assignee_id, g.department_id, g.brand_id) as checker
    from (select distinct l.assignee_id, l.department_id, l.brand_id from late l) g
  ), news as materialized (
    select l.id, case when f.checker is null or private.may_check_work(f.checker, l.id) then f.checker else private.checker_of_task(l.id) end as checker
    from late l join firsts f on f.assignee_id = l.assignee_id and f.department_id = l.department_id and f.brand_id is not distinct from l.brand_id
  ), done as (
    update public.tasks t set reviewer_id = n.checker from news n
    where t.id = n.id and t.reviewer_id is distinct from n.checker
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
comment on function private.renew_checkers(uuid[], boolean, int) is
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

-- A change of people is never stopped by it. What goes wrong is a warning. A request that takes too long cannot be caught, so at
-- most 200 tasks are done here, those that wait first: the night does the rest, and until then the lists below show them to
-- whoever may decide, the Business Head among them.
create function private.after_people_checkers() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_ids uuid[];
begin
  select array_agg(n.id) into v_ids from new_rows n join old_rows o on o.id = n.id
  where (n.role, n.department_id, n.manager_id, n.employment_status, n.exit_on) is distinct from (o.role, o.department_id, o.manager_id, o.employment_status, o.exit_on);
  if v_ids is not null then
    begin
      perform private.renew_checkers(v_ids, p_most => 200);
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
  '(x.reviewer_id is null or x.reviewer_id = any (v_for))', '(x.reviewer_id is null or x.reviewer_id = any (v_for) or x.id in (select private.tasks_without_checker(null, true)))');
select pg_temp.patch_checker_right('alerts.rule_task_review_waiting(timestamptz)',
  'coalesce(t.reviewer_id, alerts.lead_of(t.department_id, t.assignee_id))',
  'case when t.reviewer_id is null then alerts.lead_of(t.department_id, t.assignee_id)
                                   when t.id in (select private.tasks_without_checker(null, true)) then private.checker_of_task(t.id)
                                   else t.reviewer_id end');
-- p_not is the one who hands in: then the message goes to who decides. Without it, work_tasks_tell compares before and after.
select pg_temp.patch_checker_right('private.reviews_go_to(uuid[], uuid, uuid, uuid, uuid, uuid)',
  'if p_reviewer is distinct from p_not and private.can_be_told(p_reviewer) then',
  'if p_reviewer is distinct from p_not and private.can_be_told(p_reviewer)
     and (p_not is null or private.checker_decides(p_reviewer, p_tasks[1])) then');

revoke all on function private.may_check_task(uuid, uuid), private.may_check_person(uuid, uuid), private.may_check_work(uuid, uuid),
  private.checker_decides(uuid, uuid), private.tasks_without_checker(uuid[], boolean), private.checker_of_task(uuid), private.renew_checkers(uuid[], boolean, int), private.after_people_checkers()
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
-- only for the side that asked (who asked, their cover, the lead or a head of the asking department) or the Founder or the
-- Business Head. Closed by Studio, by a head of Studio alone, or by a head of both sides who did not ask, it is a decline; when Studio had accepted it, it counts by the day it was accepted.
alter table public.handoffs
  add column not_needed boolean not null default false,
  add constraint handoffs_not_needed_ended check (not not_needed or (status = 'declined' and ad_creative_id is not null));
comment on column public.handoffs.not_needed is 'Declined because nobody needs it any more, said by the side that asked; not counted as accepted or not (BH-03, DMH-03, OPS-02) [filled by: sys]';
select pg_temp.patch_checker_right('private.guard_handoffs()',
  '  if new.task_id is distinct from old.task_id then', '  if new.not_needed is distinct from old.not_needed then
    raise exception using errcode = ''42501'', message = ''handoffs: that nobody needs it any more is said with "No longer needed" (docs/02 F9)'';
  end if;
  if new.task_id is distinct from old.task_id then');
select pg_temp.patch_checker_right('public.end_ad_request(uuid, text)',
  'decline_reason = ''No longer needed: '' || v_reason where', 'decline_reason = ''No longer needed: '' || v_reason,
    not_needed = case public.handoff_side(h.from_department_id, h.to_department_id, h.requested_by) when ''requesting'' then true
      when ''both'' then (select public.my_role()) in (''founder'', ''business_head'') else false end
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

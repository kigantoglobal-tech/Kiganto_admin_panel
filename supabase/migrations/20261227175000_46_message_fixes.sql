-- P5 notify, fix round (P5-round2-functions-review F-6, F-7, F-8, and what the browser test of the tasks met).
--
--   times     messages write days and times as the pages do: "Fri 5 Mar, 6:30 pm", with the year when it is another one
--   review    work that is handed in always reaches somebody who can approve it, also when no reviewer is named and the lead
--             of the department has no login, has left, or is not set (private.review_goes_to)
--   F-7       a reviewer taken off work that waits: who has to review it now is told; a deferred decision that is handed on,
--             or opened again: its decider is told
--   F-8       a draft given out less than 24 hours before it is due: one message, not two
--   F-6       recurring work that goes on and then stops again: the lead is told again
create function pg_temp.patch_notify_fixes(p_fn regprocedure, variadic p_lines text[]) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  for i in 1 .. cardinality(p_lines) by 2 loop
    if length(v_def) - length(replace(v_def, p_lines[i], '')) <> length(p_lines[i]) then
      raise exception 'P5 notify fixes: "%" was not found once in %', p_lines[i], p_fn;
    end if;
    v_def := replace(v_def, p_lines[i], p_lines[i + 1]);
  end loop;
  execute v_def;
end $$;

-- =====================================================================================================
-- Days and times as the pages write them (web lib/format.ts: formatDate, formatDateTime)
-- =====================================================================================================
create function work.page_day(p_day date) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select to_char(p_day, 'FMDy FMDD Mon')
      || case when extract(year from p_day) <> extract(year from work.local_date(now())) then to_char(p_day, ' YYYY') else '' end;
$$;
comment on function work.page_day(date) is
  'A day as the pages write it: "Fri 5 Mar", with the year when it is not this year.';
create function work.page_time(p_at timestamptz) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select work.page_day(work.local_date(p_at)) || to_char(p_at at time zone work.time_zone(), ', FMHH12:MI am');
$$;
comment on function work.page_time(timestamptz) is
  'A time as the pages write it: "Fri 5 Mar, 6:30 pm", with the year when it is not this year.';
revoke all on function work.page_day(date), work.page_time(timestamptz) from public, anon;
grant execute on function work.page_day(date), work.page_time(timestamptz) to authenticated, service_role;  -- as every helper of work

select pg_temp.patch_notify_fixes('private.tell_about_tasks(text, uuid, uuid[], uuid, text)',
  'to_char(t.due_at at time zone work.time_zone(), ''FMDy FMDD Mon, HH24:MI'')', 'work.page_time(t.due_at)');
select pg_temp.patch_notify_fixes('alerts.rule_handoff_not_accepted(timestamptz)',
  'alerts.at_text(h.created_at)', 'work.page_time(h.created_at)', 'alerts.day_text(h.due_on)', 'work.page_day(h.due_on)');

-- =====================================================================================================
-- Who reviews work that waits
-- =====================================================================================================
create function private.can_be_told(p_person uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.people p where p.id = p_person and p.auth_user_id is not null) and auth_hooks.person_has_access(p_person);
$$;
comment on function private.can_be_told(uuid) is 'P5 notify: this person has a login and access, so a message reaches them.';

-- The question the home page asks for "work to review" (home_waiting), about one task and for the caller.
create function private.can_approve_task(p_task uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select public.my_role() in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'account_manager', 'team_lead', 'employee')
           and not private.worked_on_task(t.id, public.current_person_id())
           and public.can_write_task(t.id, t.department_id, t.brand_id, t.project_id, t.milestone_id, t.unit_id, t.assignee_id,
                                     t.reviewer_id, 'approved', t.first_pass, t.approved_at)
    from public.tasks t where t.id = p_task), false);
$$;
comment on function private.can_approve_task(uuid) is
  'P5 notify: may the caller approve this task (docs/02 F8)?';
-- Asked for somebody else through threads.person_sees, the only function that switches claims: a type of its own, as
-- alert_row is. No remark can be started on it (threads.record_types).
select pg_temp.patch_notify_fixes('public.can_see_thread_record(text, uuid, text)',
  '    when p_record_type = ''department'' then',
  E'    when p_record_type = ''task_approval'' then private.can_approve_task(p_record_id)\n    when p_record_type = ''department'' then');
create function private.could_approve_task(p_person uuid, p_task uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.can_be_told(p_person) and threads.person_sees(p_person, 'task_approval', p_task, null);
$$;
comment on function private.could_approve_task(uuid, uuid) is
  'P5 notify: may this person, signed in, approve this task? False without a login.';

-- The reviewer; else the department's lead; else whoever gave the task; else upwards as the alert task_review_waiting goes:
-- its owner (alerts.lead_of) and the Team Lead step of its ladder, then the head of the unit and the Business Head. From
-- whoever gave the task on, only somebody who could approve it. p_not: who hands it in does not review it.
create function private.review_goes_to(p_task uuid, p_reviewer uuid, p_department uuid, p_assignee uuid, p_assigned_by uuid, p_not uuid)
  returns uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_lead uuid;
  v_owner uuid;
  x uuid;
begin
  if p_reviewer is distinct from p_not and private.can_be_told(p_reviewer) then
    return p_reviewer;
  end if;
  select d.lead_person_id into v_lead from public.departments d where d.id = p_department;
  if v_lead is distinct from p_assignee and v_lead is distinct from p_not and private.can_be_told(v_lead) then
    return v_lead;
  end if;
  v_owner := alerts.lead_of(p_department, p_assignee);
  foreach x in array array[p_assigned_by, v_owner]
                     || alerts.targets('{team_lead}', coalesce(v_owner, p_assignee), p_department)
                     || alerts.targets('{unit_head}', coalesce(v_owner, p_assignee), p_department)
                     || setup.holder('business_head') loop
    if x is distinct from p_assignee and x is distinct from p_not and private.could_approve_task(x, p_task) then
      return x;
    end if;
  end loop;
  return null;
end $$;
comment on function private.review_goes_to(uuid, uuid, uuid, uuid, uuid, uuid) is
  'P5 notify (docs/03 §6 task_submitted): who is told that work waits for review: the reviewer, the department''s lead, whoever gave the task, then upwards; somebody with a login, and past the lead somebody who could approve it.';

select pg_temp.patch_notify_fixes('private.work_tasks_tell()',
  $o$      select 'task_submitted', coalesce(n.reviewer_id, alerts.lead_of(n.department_id, n.assignee_id))
      where n.status in ('submitted', 'under_review')
        and (o.status not in ('submitted', 'under_review')
             or (n.reviewer_id is not null and n.reviewer_id is distinct from o.reviewer_id))
    ) x
    where (n.status, n.assignee_id, n.reviewer_id) is distinct from (o.status, o.assignee_id, o.reviewer_id)$o$,
  $n$      select 'task_submitted', private.review_goes_to(n.id, n.reviewer_id, n.department_id, n.assignee_id, n.assigned_by, me)
      where n.status in ('submitted', 'under_review') and o.status not in ('submitted', 'under_review')
      union all
      -- It waits already and goes to somebody else: another reviewer or none, or another department.
      select 'task_submitted', w.now_with
      from (select private.review_goes_to(n.id, n.reviewer_id, n.department_id, n.assignee_id, n.assigned_by, null) as now_with,
                   private.review_goes_to(n.id, o.reviewer_id, o.department_id, n.assignee_id, n.assigned_by, null) as before
            where n.status in ('submitted', 'under_review') and o.status in ('submitted', 'under_review')
              and (n.reviewer_id, n.department_id) is distinct from (o.reviewer_id, o.department_id)) w
      where w.now_with is distinct from w.before
    ) x
    where (n.status, n.assignee_id, n.reviewer_id, n.department_id) is distinct from (o.status, o.assignee_id, o.reviewer_id, o.department_id)$n$);
comment on function private.work_tasks_tell() is
  'P5 notify (docs/03 §6): after a statement on tasks, tells the new assignee, who has to review it (private.review_goes_to), and the assignee of a review''s outcome; one message per person and kind. Never stops the change.';

-- =====================================================================================================
-- F-8. Leaving draft is giving it out: that message named the due time
-- =====================================================================================================
select pg_temp.patch_notify_fixes('private.tell_tasks_due_soon(timestamptz)',
  'where e.task_id = t.id and e.kind = ''assignee'' and',
  'where e.task_id = t.id and (e.kind = ''assignee'' or e.kind = ''status'' and e.from_value in (''draft'', ''cancelled'')) and');

-- =====================================================================================================
-- F-7. Decisions
-- =====================================================================================================
create or replace function private.work_decisions_tell() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_who text := alerts.name_of(public.current_person_id());
  v_day text := work.page_day(new.required_by);
  v_moved boolean := true;
begin
  if private.quiet_change() or new.status not in ('open', 'deferred') then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    v_moved := new.decider_id is distinct from old.decider_id;
    -- The same decider: only when it is opened again.
    if not v_moved and (new.status <> 'open' or old.status = 'open') then
      return null;
    end if;
  end if;
  perform threads.notify(
    'decision_needed', 'review', array[new.decider_id], public.current_person_id(),
    'A decision for you: ' || new.title,
    case when new.status = 'deferred' then v_who || ' gave it to you. It is deferred until ' || v_day || '.'
         when not v_moved then v_who || ' opened it again and needs it by ' || v_day || '.'
         else v_who || ' needs it by ' || v_day || '.' end,
    '/decisions/' || new.id, null, 'decision', new.id,
    p_group_base => 'decision:' || new.id);
  return null;
exception when others then
  raise warning 'work_decisions_tell: decision_needed was not written (%)', sqlstate;
  return null;
end $$;
comment on function private.work_decisions_tell() is
  'P5 notify (docs/02 F22, docs/03a decision_needed): tells the decider when a decision is raised for them, handed to them (also a deferred one), or opened again. Never stops the change.';
create or replace trigger work_decisions_tell after insert or update of decider_id, status on public.decisions
  for each row execute function private.work_decisions_tell();

-- =====================================================================================================
-- F-6. Recurring work that stops a second time
-- =====================================================================================================
-- A stop is over when tasks are made for all of the days ahead, also for a client whose last day is known. A stop that is
-- only "after the last day" is not over while that day is within them, whether or not a task falls behind it: told once.
-- And a client who is back (not paused any more), but whose last day comes within these days, is a new stop.
alter table private.recurring_stops add column after_last_day boolean not null default false;
comment on column private.recurring_stops.after_last_day is
  'P5 notify: what was told is that nothing is made after the client''s last day; false: the client cannot be used at all.';
update private.recurring_stops s
set after_last_day = (select c.reason is null and c.last_day is not null from private.recurring_client(s.brand_id, s.lead_id) c)
where s.brand_id is not null;

select pg_temp.patch_notify_fixes('tasks.create_recurring(date)',
  'insert into private.recurring_stops as s (template_id, brand_id, lead_id, first_day) values (r.id, r.brand_id, v_lead, v_missed)',
  'insert into private.recurring_stops as s (template_id, brand_id, lead_id, first_day, after_last_day) values (r.id, r.brand_id, v_lead, v_missed, v_client.reason is null)',
  'lead_id = excluded.lead_id, first_day = excluded.first_day', 'lead_id = excluded.lead_id, first_day = excluded.first_day, after_last_day = excluded.after_last_day',
  'where (s.brand_id, s.lead_id) is distinct from (excluded.brand_id, excluded.lead_id);',
  'where (s.brand_id, s.lead_id) is distinct from (excluded.brand_id, excluded.lead_id) or (excluded.after_last_day and not s.after_last_day);',
  'elsif v_client.reason is null and v_client.last_day is null then',
  'elsif v_client.reason is null and (v_client.last_day is null or v_client.last_day >= v_today + 7) then');

revoke all on function private.can_be_told(uuid), private.can_approve_task(uuid), private.could_approve_task(uuid, uuid),
  private.review_goes_to(uuid, uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated, service_role;

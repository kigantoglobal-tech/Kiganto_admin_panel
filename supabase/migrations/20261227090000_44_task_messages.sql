-- P5 notify (audit A-1/M-1, A-3; docs/03 §6, docs/03a): a task and a decision tell the person who has to do something.
-- Until now the first message about a task was an alert: when it was late, or had waited too long for its review.
--
--   task_assigned   the new assignee, when a task is filed for them, handed to them, or leaves draft
--   task_submitted  the reviewer, else the department's lead (else the assignee's manager, as task_review_waiting has it);
--                   also a new reviewer of work that is waiting already
--   task_returned   the assignee, with what has to change
--   task_approved   the assignee
--   task_due_soon   the assignee, 24 hours before, from a job (private.tell_tasks_due_soon)
--   decision_needed the decider, when a decision is raised or handed to them
--
-- Who is told, and what they may read, is decided by threads.notify: never the person who did it, only who can open the
-- record, copies for approvals to who covers. Sending, muting, quiet hours and caps are the dispatcher's, as for every kind.
--
-- Quiet: whatever no signed-in person does (jobs, migrations), a file that is imported, a hand-over (it sends one message of
-- its own), and new recurring tasks: they are filed for the lead a week ahead, so the day before is soon enough.
-- What one statement does to many tasks is one message per person and kind, with the number.
--
-- A message that cannot be written never stops the change: it is a warning in the database log.

create function private.quiet_change() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.current_person_id() is null
      or coalesce(pg_catalog.current_setting('kiganto.import_sheet', true), '') <> ''
      or coalesce(pg_catalog.current_setting('kiganto.handover', true), '') <> '';
$$;
comment on function private.quiet_change() is
  'P5 notify: true while nobody is to be told about a change of a task or a decision: no signed-in person, an import, a hand-over.';

-- One message to one person about one or more tasks, the nearest due first. The task of the record is the first one; the
-- text of a message about several names none of them.
create function private.tell_about_tasks(p_kind text, p_person uuid, p_tasks uuid[], p_actor uuid, p_note text default null)
  returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  t public.tasks;
  n int := cardinality(p_tasks);
  v_who text := alerts.name_of(p_actor);
  v_label text;
  v_due text;
begin
  select * into strict t from public.tasks x where x.id = p_tasks[1];
  v_label := t.key || ' · ' || t.title;
  v_due := to_char(t.due_at at time zone work.time_zone(), 'FMDy FMDD Mon, HH24:MI');
  perform threads.notify(
    p_kind,
    case p_kind when 'task_assigned' then 'assigned' when 'task_due_soon' then 'owner' else 'review' end,
    array[p_person], p_actor,
    case p_kind
      when 'task_assigned' then v_who || ' gave you ' || case when n = 1 then 'a task: ' || v_label else n || ' tasks' end
      when 'task_submitted' then case when n = 1 then 'Ready for your review: ' || v_label else n || ' tasks are ready for your review' end
      when 'task_returned' then v_who || ' asked for changes: ' || case when n = 1 then v_label else n || ' of your tasks' end
      when 'task_approved' then v_who || ' approved ' || case when n = 1 then v_label else n || ' of your tasks' end
      else case when n = 1 then 'Due soon: ' || v_label else n || ' of your tasks are due in the next 24 hours' end
    end,
    case
      when p_kind = 'task_returned' and n = 1 then left(p_note, 280)
      when p_kind in ('task_returned', 'task_approved') then null
      when n > 1 then 'The first is due ' || v_due || '.'
      when p_kind = 'task_submitted' then 'From ' || alerts.name_of(t.assignee_id) || ', due ' || v_due || '.'
      else 'Due ' || v_due || '.'
    end,
    case when n = 1 then '/tasks/' || t.key else '/tasks' end,
    case when n = 1 then null when p_kind = 'task_submitted' then 'view=review' else 'view=mine' end,
    'task', t.id,
    p_group_base => p_kind || ':' || case when n = 1 then t.id::text else 'many' end);
end $$;
comment on function private.tell_about_tasks(text, uuid, uuid[], uuid, text) is
  'P5 notify: one message of a task kind to one person about one or more tasks (the nearest due first), through threads.notify.';

-- For each statement, not for each row: 2,000 tasks in one statement are a handful of messages.
create function private.work_tasks_tell() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid;
  e record;
begin
  if private.quiet_change() then
    return null;
  end if;
  me := public.current_person_id();
  if tg_op = 'INSERT' then
    for e in
      select n.assignee_id as person, array_agg(n.id order by n.due_at, n.id) as ids
      from new_rows n
      where n.assignee_id <> me and n.status not in ('draft', 'approved', 'closed', 'cancelled')
        and n.source is distinct from 'recurring' and n.template_id is null
      group by 1
    loop
      begin
        perform private.tell_about_tasks('task_assigned', e.person, e.ids, me);
      exception when others then
        raise warning 'work_tasks_tell: task_assigned was not written (%)', sqlstate;
      end;
    end loop;
    return null;
  end if;

  for e in
    select x.kind, x.person, array_agg(n.id order by n.due_at, n.id) as ids
    from new_rows n join old_rows o on o.id = n.id
    cross join lateral (
      select case
          when n.status not in ('draft', 'approved', 'closed', 'cancelled')
               and (n.assignee_id is distinct from o.assignee_id or o.status in ('draft', 'cancelled')) then 'task_assigned'
          when n.status is not distinct from o.status then null
          when n.status = 'changes_requested' then 'task_returned'
          when n.status = 'approved' then 'task_approved' end as kind,
        n.assignee_id as person
      union all
      select 'task_submitted', coalesce(n.reviewer_id, alerts.lead_of(n.department_id, n.assignee_id))
      where n.status in ('submitted', 'under_review')
        and (o.status not in ('submitted', 'under_review')
             or (n.reviewer_id is not null and n.reviewer_id is distinct from o.reviewer_id))
    ) x
    where (n.status, n.assignee_id, n.reviewer_id) is distinct from (o.status, o.assignee_id, o.reviewer_id)
      and x.kind is not null and x.person <> me
    group by 1, 2
  loop
    begin
      perform private.tell_about_tasks(e.kind, e.person, e.ids, me,
        private.clean_reason(pg_catalog.current_setting('kiganto.task_note', true)));
    exception when others then
      raise warning 'work_tasks_tell: % was not written (%)', e.kind, sqlstate;
    end;
  end loop;
  return null;
exception when others then
  raise warning 'work_tasks_tell: nothing was written (%)', sqlstate;
  return null;
end $$;
comment on function private.work_tasks_tell() is
  'P5 notify (docs/03 §6): after a statement on tasks, tells the new assignee, the reviewer (else the lead), and the assignee of a review''s outcome; one message per person and kind. Never stops the change.';

create trigger work_tasks_tell_new after insert on public.tasks
  referencing new table as new_rows for each statement execute function private.work_tasks_tell();
create trigger work_tasks_tell after update on public.tasks
  referencing old table as old_rows new table as new_rows for each statement execute function private.work_tasks_tell();

-- =====================================================================================================
-- Due in 24 hours
-- =====================================================================================================
-- Which due time a task's assignee was told about, so that they are told once, and again when it moves or changes hands.
create table private.task_reminders (
  task_id uuid primary key references public.tasks (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  due_at timestamptz not null
);
create index on private.task_reminders (person_id);
alter table private.task_reminders enable row level security;
revoke all on private.task_reminders from public, anon, authenticated, service_role;
comment on table private.task_reminders is
  'P5 notify: the due time for which a task''s assignee got task_due_soon. Written by private.tell_tasks_due_soon.';

-- Not for work that was given less than a day before it is due: that message named the due time already.
create function private.tell_tasks_due_soon(p_now timestamptz default now()) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_told int := 0;
begin
  for r in
    select t.assignee_id as person, array_agg(t.id order by t.due_at, t.id) as ids
    from public.tasks t
    where t.due_at > p_now and t.due_at <= p_now + interval '24 hours'
      and t.status in ('assigned', 'acknowledged', 'in_progress', 'blocked', 'changes_requested')
      and auth_hooks.person_has_access(t.assignee_id)
      and (t.source = 'recurring' or t.created_at <= t.due_at - interval '24 hours')
      and not exists (select 1 from public.task_events e
                      where e.task_id = t.id and e.kind = 'assignee' and e.at > t.due_at - interval '24 hours')
      and not exists (select 1 from private.task_reminders m
                      where m.task_id = t.id and m.person_id = t.assignee_id and m.due_at = t.due_at)
    group by 1
  loop
    begin
      insert into private.task_reminders as m (task_id, person_id, due_at)
      select t.id, t.assignee_id, t.due_at from public.tasks t where t.id = any (r.ids)
      on conflict (task_id) do update set person_id = excluded.person_id, due_at = excluded.due_at;
      perform private.tell_about_tasks('task_due_soon', r.person, r.ids, null);
      v_told := v_told + 1;
    exception when others then
      raise warning 'tell_tasks_due_soon: one message was not written (%)', sqlstate;
    end;
  end loop;
  return v_told;
end $$;
comment on function private.tell_tasks_due_soon(timestamptz) is
  'P5 notify (docs/03a task_due_soon): tells each assignee once which of their open tasks are due in the next 24 hours, one message a person and run. Returns the number of people. postgres only (kiganto-tasks-due-soon).';

create function private.schedule_due_soon_job(p_quiet boolean default false) returns void
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(private.environment(), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'the job for tasks due soon is not scheduled: app.environment is % (only staging or production run it)', v_env;
      return;
    end if;
    raise exception 'the job for tasks due soon runs only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  perform cron.schedule('kiganto-tasks-due-soon', '*/15 * * * *', $j$select private.tell_tasks_due_soon()$j$);
end $$;
comment on function private.schedule_due_soon_job(boolean) is
  'P5 notify: schedules the message about tasks due in 24 hours, every 15 minutes (idempotent; staging and production only). postgres only.';

-- =====================================================================================================
-- Decisions
-- =====================================================================================================
create function private.work_decisions_tell() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if private.quiet_change() or new.status is distinct from 'open'
     or (tg_op = 'UPDATE' and new.decider_id is not distinct from old.decider_id) then
    return null;
  end if;
  perform threads.notify(
    'decision_needed', 'review', array[new.decider_id], public.current_person_id(),
    'A decision for you: ' || new.title,
    alerts.name_of(public.current_person_id()) || ' needs it by ' || to_char(new.required_by, 'FMDy FMDD Mon') || '.',
    '/decisions/' || new.id, null, 'decision', new.id,
    p_group_base => 'decision:' || new.id);
  return null;
exception when others then
  raise warning 'work_decisions_tell: decision_needed was not written (%)', sqlstate;
  return null;
end $$;
comment on function private.work_decisions_tell() is
  'P5 notify (docs/02 F22, docs/03a decision_needed): tells the decider when an open decision is raised for them or handed to them. Never stops the change.';
create trigger work_decisions_tell after insert or update of decider_id on public.decisions
  for each row execute function private.work_decisions_tell();

revoke all on function private.quiet_change(), private.tell_about_tasks(text, uuid, uuid[], uuid, text), private.work_tasks_tell(),
  private.tell_tasks_due_soon(timestamptz), private.schedule_due_soon_job(boolean), private.work_decisions_tell()
  from public, anon, authenticated, service_role;
select private.schedule_due_soon_job(true);

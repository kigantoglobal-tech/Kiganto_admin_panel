-- P5 (audit M-3 = S-4): the lines of a daily update can be written: a task or a client, and the hours (docs/02 F10; docs/04
-- §3 note 5, user decision 2026-12-24 "brand lines only"). Nothing wrote daily_update_items before this, so a brand's Work
-- tab never had hours.
--
--   A. daily_update_items: a line that was taken off is kept (removed_at, G-02), a task or a client stands in an update once,
--      and the limits: more than 0 and at most 24 hours a line, at most 24 hours a day. The task and the client of a line
--      never change (it is taken off and another one is added), so its author may still correct the hours, or take it off,
--      after leaving the client. A line on a task goes to the task's own client.
--   B. public.my_daily_update(day): the form in one read: the update, its lines, one version for both, and what may be
--      chosen: the tasks the person moved that day, their open ones, and the clients they deliver for.
--   C. public.save_daily_update(...): the update and its lines, all or nothing (audit S-20 too: it never says "saved" when
--      nothing was written, and an older open form does not overwrite a newer one).
--   D. public.brand_work_lines leaves out the lines that were taken off.
-- B and C run as the caller: the policies, column grants and guards decide, as for a direct call. Nobody reads or writes
-- more than before. No KPI and no alert reads these lines.

-- ---- A. the lines ------------------------------------------------------------------------------------
alter table public.daily_update_items add column removed_at timestamptz;
comment on column public.daily_update_items.removed_at is 'When the author took the line off (kept, never deleted); it counts nowhere and no page shows it [filled by: sys]';
create unique index on public.daily_update_items (daily_update_id, task_id) where removed_at is null;
create unique index on public.daily_update_items (daily_update_id, brand_id) where removed_at is null and task_id is null;

create function private.work_daily_update_items_flow() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_brand uuid;
begin
  if new.hours <= 0 or new.hours > 24 then
    raise exception using errcode = '22023', message = 'daily_update_items.hours: more than 0 and at most 24 hours in one line';
  end if;
  if current_user not in ('authenticated', 'service_role') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.removed_at := null;
    if new.task_id is null and new.brand_id is null then
      raise exception using errcode = '22023', message = 'daily_update_items: a line names a task or a client';
    end if;
    -- As the caller: a task they cannot read gives no client here, and the policy refuses the line.
    select t.brand_id into v_brand from public.tasks t where t.id = new.task_id;
    if new.brand_id is null then
      new.brand_id := v_brand;
    elsif new.brand_id <> v_brand then
      raise exception using errcode = '42501', message = 'daily_update_items: a line on a task goes to the client of that task';
    end if;
    return new;
  end if;
  if old.removed_at is not null
     or (new.daily_update_id, new.task_id, new.brand_id) is distinct from (old.daily_update_id, old.task_id, old.brand_id) then
    raise exception using errcode = '42501',
      message = 'daily_update_items: only the hours of a line change; take it off and add another one';
  end if;
  if new.removed_at is not null then
    new.removed_at := pg_catalog.now();
    new.hours := old.hours;
  end if;
  return new;
end $$;
comment on function private.work_daily_update_items_flow() is
  'P5: a daily update line has more than 0 and at most 24 hours (every writer); signed-in and service_role writes: it names a task or a client, a task''s own client, only its hours change, and one that was taken off stays off.';
create trigger work_daily_update_items_flow before insert or update on public.daily_update_items
  for each row execute function private.work_daily_update_items_flow();

-- After the statement, so the lines are added up as they stand then. The update is locked first: two saves at the same
-- moment are added up one after the other. Definer: it reads and locks the update of the line that was just written.
create function private.work_daily_update_items_day() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform 1 from public.daily_updates u where u.id = new.daily_update_id for update;
  if (select sum(i.hours) from public.daily_update_items i
      where i.daily_update_id = new.daily_update_id and i.removed_at is null) > 24 then
    raise exception using errcode = '22023', message = 'daily_update_items.hours: the lines of one day add up to at most 24 hours';
  end if;
  return null;
end $$;
comment on function private.work_daily_update_items_day() is 'P5: the lines of one daily update add up to at most 24 hours.';
create trigger work_daily_update_items_day after insert or update on public.daily_update_items
  for each row when (new.removed_at is null and new.hours is not null) execute function private.work_daily_update_items_day();
revoke all on function private.work_daily_update_items_flow(), private.work_daily_update_items_day()
  from public, anon, authenticated;

-- The task and the client cannot change (above), so an own line is all there is to ask. Before, the hours of a client the
-- person has left could not be corrected, nor the line be taken off.
alter policy daily_update_items_update on public.daily_update_items
  with check ((select public.can_edit_daily_update(daily_update_id)));

-- ---- B. the form ---------------------------------------------------------------------------------------
-- The newest change of the update or of one of its lines, taken off ones included: what a form was filled from.
create function private.daily_update_version(p_id uuid) returns timestamptz
  language sql stable security invoker set search_path = public, pg_temp as $$
  select greatest(u.updated_at, (select max(i.updated_at) from public.daily_update_items i where i.daily_update_id = u.id))
  from public.daily_updates u where u.id = p_id;
$$;
comment on function private.daily_update_version(uuid) is 'P5: the version of a daily update with its lines (invoker: the caller''s rows).';
revoke all on function private.daily_update_version(uuid) from public, anon;
grant execute on function private.daily_update_version(uuid) to authenticated, service_role;

create function public.my_daily_update(p_day date) returns jsonb
  language sql stable security invoker set search_path = public, pg_temp as $$
  with me as materialized (select public.current_person_id() as id),
  mine as materialized (
    select u.* from public.daily_updates_public u where u.person_id = (select id from me) and u.work_date = p_day
  ), moved as materialized (
    select distinct e.task_id from public.task_events e
    where e.actor_id = (select id from me) and e.kind = 'status'
      and e.at >= p_day::timestamp at time zone work.time_zone()
      and e.at < (p_day + 1)::timestamp at time zone work.time_zone()
  ), offered as (
    select t.id, t.key, t.title, b.name as brand, t.due_at, t.id in (select m.task_id from moved m) as moved
    from public.tasks t left join public.brands b on b.id = t.brand_id
    where t.id = any (array(select m.task_id from moved m))
       or (t.assignee_id = (select id from me)
           and (t.status not in ('draft', 'approved', 'closed', 'cancelled')
                or work.local_date(coalesce(t.approved_at, t.closed_at)) >= p_day))
    order by moved desc, t.due_at, t.key limit 100
  )
  select jsonb_build_object(
    'update', (select to_jsonb(m) from mine m),
    'version', (select to_jsonb(private.daily_update_version(m.id)) from mine m),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'task_id', i.task_id, 'brand_id', i.brand_id, 'hours', i.hours,
                                          'task_key', t.key, 'task_title', t.title, 'brand_name', b.name)
                       order by i.created_at, t.key, b.name, i.id)
      from public.daily_update_items i
      left join public.tasks t on t.id = i.task_id
      left join public.brands b on b.id = i.brand_id
      where i.daily_update_id = (select m.id from mine m) and i.removed_at is null
        and coalesce(i.task_id, i.brand_id) is not null), '[]'),
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'key', o.key, 'title', o.title, 'brand', o.brand, 'moved', o.moved)
                       order by o.moved desc, o.due_at, o.key) from offered o), '[]'),
    'brands', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name) from public.brands b
      where b.id in (select private.reach_delivery_brands()) and b.status <> 'churned'), '[]'));
$$;
comment on function public.my_daily_update(date) is
  'P5: my daily update of a day for its form: the update, its lines, one version for both, the tasks I moved that day or have open, and the clients I deliver for (invoker: RLS decides every row).';

-- ---- C. the save ----------------------------------------------------------------------------------------
-- p_lines: [{"task_id"} or {"brand_id"}, "hours" (or none)], the whole list as it should be. p_seen: the version the form
-- was filled from; none when there was no update yet.
create function public.save_daily_update(p_day date, p_content jsonb, p_submit boolean, p_lines jsonb,
                                         p_seen timestamptz default null) returns jsonb
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_id uuid;
  v_new uuid;
begin
  if p_day is null or p_submit is null or jsonb_typeof(p_content) is distinct from 'object'
     or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) > 40 then
    raise exception using errcode = '22023', message = 'save_daily_update: a day, the text and at most 40 lines';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) x (hours numeric)
             where x.hours <= 0 or x.hours > 24 or x.hours <> round(x.hours, 2)) then
    raise exception using errcode = '22023', message = 'daily_update_items.hours: more than 0 and at most 24 hours in one line';
  end if;
  if (select count(*) <> count(distinct coalesce(x.task_id, x.brand_id))
      from jsonb_to_recordset(p_lines) x (task_id uuid, brand_id uuid)) then
    raise exception using errcode = '22023', message = 'daily_update_items: a line names a task or a client, each of them once';
  end if;

  select u.id into v_id from public.daily_updates u where u.person_id = me and u.work_date = p_day for update;
  -- A second statement: when another save was waited for, its lines are seen too.
  if v_id is not null and p_seen is distinct from private.daily_update_version(v_id) then
    raise exception using errcode = 'P0001', detail = 'stale', message = 'daily_updates: changed after the form was opened';
  end if;
  if v_id is null then
    begin
      insert into public.daily_updates (person_id, work_date, completed, in_progress, pending, blocker, no_blocker, next_step,
                                        dept_fields, submitted_at)
      values (me, p_day, p_content ->> 'completed', p_content ->> 'in_progress', p_content ->> 'pending',
              p_content ->> 'blocker', coalesce((p_content ->> 'no_blocker')::boolean, false), p_content ->> 'next_step',
              nullif(p_content -> 'dept_fields', 'null'), case when p_submit then now() end)
      returning id into v_id;
    exception when unique_violation then
      raise exception using errcode = 'P0001', detail = 'stale', message = 'daily_updates: changed after the form was opened';
    end;
  else
    update public.daily_updates u
    set completed = p_content ->> 'completed', in_progress = p_content ->> 'in_progress', pending = p_content ->> 'pending',
        blocker = p_content ->> 'blocker', no_blocker = coalesce((p_content ->> 'no_blocker')::boolean, false),
        next_step = p_content ->> 'next_step', dept_fields = nullif(p_content -> 'dept_fields', 'null'),
        submitted_at = coalesce(u.submitted_at, case when p_submit then now() end)
    where u.id = v_id;
    if not found then
      raise exception using errcode = '42501', message = 'daily_updates: nothing was written';
    end if;
  end if;

  -- Taken off first and added last, so the day never adds up to more than it does in the end.
  update public.daily_update_items i set removed_at = now()
  where i.daily_update_id = v_id and i.removed_at is null and coalesce(i.task_id, i.brand_id) is not null
    and not exists (select 1 from jsonb_to_recordset(p_lines) x (task_id uuid, brand_id uuid)
                    where coalesce(x.task_id, x.brand_id) = coalesce(i.task_id, i.brand_id));
  update public.daily_update_items i set hours = x.hours
  from jsonb_to_recordset(p_lines) x (task_id uuid, brand_id uuid, hours numeric)
  where i.daily_update_id = v_id and i.removed_at is null and coalesce(x.task_id, x.brand_id) = coalesce(i.task_id, i.brand_id)
    and i.hours is distinct from x.hours;
  -- The policy refuses such a line too; this names it, so the form can show which one.
  select coalesce(x.task_id, x.brand_id) into v_new
  from jsonb_to_recordset(p_lines) x (task_id uuid, brand_id uuid)
  where not exists (select 1 from public.daily_update_items i where i.daily_update_id = v_id and i.removed_at is null
                    and coalesce(i.task_id, i.brand_id) = coalesce(x.task_id, x.brand_id))
    and not public.can_log_daily_item(x.task_id, case when x.task_id is null then x.brand_id end) limit 1;
  if v_new is not null then
    raise exception using errcode = '42501', detail = v_new::text,
      message = 'daily_update_items: a task or a client this person may not log time to';
  end if;
  insert into public.daily_update_items (daily_update_id, task_id, brand_id, hours)
  select v_id, x.task_id, case when x.task_id is null then x.brand_id end, x.hours
  from jsonb_to_recordset(p_lines) x (task_id uuid, brand_id uuid, hours numeric)
  where not exists (select 1 from public.daily_update_items i where i.daily_update_id = v_id and i.removed_at is null
                    and coalesce(i.task_id, i.brand_id) = coalesce(x.task_id, x.brand_id));
  return (select jsonb_build_object('id', u.id, 'version', private.daily_update_version(u.id), 'submitted', u.submitted_at is not null)
          from public.daily_updates u where u.id = v_id);
end $$;
comment on function public.save_daily_update(date, jsonb, boolean, jsonb, timestamptz) is
  'P5: saves my daily update of a day with the whole list of its lines, all or nothing. Refused (detail "stale") when it changed after p_seen. Invoker: the policies and guards decide.';
revoke all on function public.my_daily_update(date), public.save_daily_update(date, jsonb, boolean, jsonb, timestamptz)
  from public, anon;
grant execute on function public.my_daily_update(date), public.save_daily_update(date, jsonb, boolean, jsonb, timestamptz)
  to authenticated, service_role;

-- ---- D. the brand's Work tab ----------------------------------------------------------------------------
do $$
declare
  v_def text := pg_get_functiondef('public.brand_work_lines(uuid, date, date)'::regprocedure);
  v_old text := '    where i.brand_id = p_brand_id
';
begin
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'P5 updates: the lines of a brand were not found once in brand_work_lines';
  end if;
  execute replace(v_def, v_old, v_old || '      and i.removed_at is null
');
end $$;

-- Recurring work also holds a client, instructions, a due time and a first day (user decision, 2026-12-27; docs/02 F8).
-- A template without them makes what it made before: a task without a brand, due at the end of the working day.
--
--   client        checked twice. When it is saved: one the writer may file tasks for (the rule of public.can_write_task),
--                 and not one that left. When the job runs: private.recurring_client. The question is then about the lead,
--                 who gets the tasks, and no longer about the writer: the template is the department's, so it goes on when
--                 its writer leaves.
--   no silence    a client who left or is paused, whose contracts are over, or whom the lead does not have: no task is made
--                 for those days. The page says why (public.recurring_stops), and the lead is told once per stop, as is
--                 the Business Head or the Founder when they wrote the template. It goes on by itself; days that are
--                 over by then are not made up for.
--   due time      within the office hours when it is saved, on the due day the job works out as before (never a day off).
--   first day     no task for a day before it. One in the past changes nothing: the job never looks back.
alter table public.task_templates
  add column brand_id uuid references public.brands (id),
  add column instructions text,
  add column due_time time,
  add column starts_on date;
create index on public.task_templates (brand_id);
comment on column public.task_templates.brand_id is 'Client the tasks are for; one the writer may use [filled by: tl]';
comment on column public.task_templates.instructions is 'What to do; every task it makes gets a copy [filled by: tl]';
comment on column public.task_templates.due_time is 'Time of day the tasks are due, in India; empty is the end of the working day [filled by: tl]';
comment on column public.task_templates.starts_on is 'First day; nothing is made for a day before it [filled by: tl]';
-- The policies and grants of the table stay: the department reads the whole row, its Team Lead, the Business Head and the
-- Founder write it.

-- =====================================================================================================
-- A. When it is saved
-- =====================================================================================================
-- Only a value that changes is looked at: a client who left since, or whom this person does not see, stays when somebody
-- changes the name. detail names the column, for the form.
create function private.guard_task_templates() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  w record;
begin
  if coalesce(current_setting('role', true), '') <> 'authenticated' then
    return new;
  end if;
  if new.brand_id is not null and (tg_op = 'INSERT' or new.brand_id is distinct from old.brand_id) then
    -- One answer for a client that does not exist and one this person does not have.
    if not (public.is_top() or private.delivery_brand(new.brand_id))
       or not exists (select 1 from public.brands b where b.id = new.brand_id) then
      raise exception using errcode = '22023', detail = 'brand_id', message = 'Choose a client you work for';
    end if;
    if exists (select 1 from public.brands b where b.id = new.brand_id and b.status = 'churned') then
      raise exception using errcode = '22023', detail = 'brand_id', message = 'This client has left. Choose another one';
    end if;
  end if;
  if new.due_time is not null and (tg_op = 'INSERT' or new.due_time is distinct from old.due_time) then
    select * into w from work.day_window();
    if new.due_time not between w.starts and w.ends then
      raise exception using errcode = '22023', detail = 'due_time',
        message = 'Choose a time in the working day, ' || to_char(date '2000-01-01' + w.starts, 'FMHH12:MI am') || ' to '
                  || to_char(date '2000-01-01' + w.ends, 'FMHH12:MI am');
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_task_templates() is
  'P5 recurring details: a signed-in person names a client they may file tasks for and who has not left, and a due time within the office hours. Only when the value changes.';
revoke all on function private.guard_task_templates() from public, anon, authenticated, service_role;
create trigger guard_task_templates before insert or update on public.task_templates
  for each row execute function private.guard_task_templates();

-- =====================================================================================================
-- B. When the job runs, and on the page
-- =====================================================================================================
-- reason: left, paused, ended (no contract runs or is being drawn up) or reach (this lead cannot open the brand; the rule
-- of public.can_see_brand_row for somebody who is not signed in, as private.readers_of has it). Null: it can be used.
-- last_day: nothing for a day after it, when the end is known already. A brand without any contract can be used.
create function private.recurring_client(p_brand uuid, p_lead uuid, out reason text, out last_day date)
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
      when b.status = 'churned' then 'left'
      when b.status = 'paused' or (k.going = 0 and k.paused > 0) then 'paused'
      when k.going = 0 and k.ended > 0 then 'ended'
      when not exists (
        select 1 from public.people p
        where p.id = p_lead
          and (p.role in ('founder', 'business_head', 'sales_head', 'sales_ops', 'finance')
               or (p.role = 'account_manager' and p.id = b.account_manager_id)
               or p.id in (select h.id from private.brand_reach_holders(b.id) h (id)))) then 'reach' end,
    coalesce(k.decided_end, deliverables.last_day(b.id))
  from public.brands b
  cross join lateral (
    select count(*) filter (where c.status in ('draft', 'active')) as going,
           count(*) filter (where c.status = 'paused') as paused,
           count(*) filter (where c.status = 'ended') as ended,
           case when bool_and(c.end_decided_at is not null and c.end_on is not null) filter (where c.status in ('draft', 'active', 'paused'))
                then max(c.end_on) filter (where c.status in ('draft', 'active', 'paused')) end as decided_end
    from public.contracts c where c.brand_id = b.id) k
  where b.id = p_brand;
$$;
comment on function private.recurring_client(uuid, uuid) is
  'P5 recurring details: why recurring work for this client makes nothing for this lead (left, paused, ended, reach), or null; and the client''s last day when it is known.';
revoke all on function private.recurring_client(uuid, uuid) from public, anon, authenticated, service_role;

create function public.recurring_stops() returns table (template_id uuid, reason text, last_day date)
  language sql stable security definer set search_path = public, pg_temp as $$
  select t.id,
         -- What became of a client is for whoever may open the client.
         case when c.reason is null or c.reason = 'reach' or s.sees then c.reason else 'hidden' end,
         case when s.sees then c.last_day end
  from public.task_templates t
  join public.departments d on d.id = t.department_id
  cross join lateral private.recurring_client(t.brand_id, d.lead_person_id) c
  cross join lateral (select public.can_see_brand(t.brand_id) as sees) s
  where t.brand_id is not null and (c.reason is not null or (c.last_day is not null and s.sees))
    and public.can_see_department(t.department_id);
$$;
comment on function public.recurring_stops() is
  'P5 recurring details: the recurring work the caller reads whose client stops it (left, paused, ended, reach; hidden when the caller may not open the client), or whose client has a last day.';
revoke all on function public.recurring_stops() from public, anon;
grant execute on function public.recurring_stops() to authenticated;

-- What was told already: the client a template stands still for, null once it goes on. The job's own; nobody signed in reads it.
create table private.recurring_stops (
  template_id uuid primary key references public.task_templates (id) on delete cascade,
  brand_id uuid references public.brands (id) on delete cascade,
  lead_id uuid not null references public.people (id) on delete cascade,
  first_day date not null
);
create index on private.recurring_stops (brand_id);
create index on private.recurring_stops (lead_id);
alter table private.recurring_stops enable row level security;
revoke all on private.recurring_stops from public, anon, authenticated, service_role;
comment on table private.recurring_stops is
  'P5 recurring details: the client for whom a template makes nothing at the moment and the first day left out, so that each lead is told once. Written by tasks.create_recurring.';

-- =====================================================================================================
-- C. The job
-- =====================================================================================================
-- The text of 20261223170000 (section G has the rules it follows) with the client, the instructions, the time and the
-- first day. Which days, for whom, the ids and the 50 tasks are as they were.
create or replace function tasks.create_recurring(p_today date default null) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_today date := coalesce(p_today, (now() at time zone work.time_zone())::date);
  r record;
  it record;
  v_parts text[];
  v_freq text;
  v_byday int[];
  v_bymonthday int[];
  v_ok boolean;
  v_lead uuid;
  v_unit uuid;
  d date;
  v_due date;
  v_id uuid;
  v_rows int;
  v_effort public.effort;
  v_filed int := 0;
  v_template_filed int;
  v_skipped int := 0;
  v_cut int := 0;
  v_failed int := 0;
  kv text;
  k text;
  v text;
  v_window record;
  v_client record;
  v_missed date;
  v_stopped int := 0;
begin
  select * into v_window from work.day_window();
  for r in
    select t.id, t.name, t.department_id, t.items, upper(btrim(t.recurrence)) as rule,
           t.brand_id, nullif(btrim(t.instructions), '') as instructions, t.due_time, t.starts_on,
           coalesce(t.updated_by, t.created_by) as writer, dp.name as department
    from public.task_templates t join public.departments dp on dp.id = t.department_id
    where t.active is not false and t.department_id is not null
      and nullif(btrim(coalesce(t.recurrence, '')), '') is not null
      and jsonb_typeof(t.items) = 'array'
    order by t.id
  loop
    v_template_filed := 0;
    v_missed := null;
    begin
      v_freq := null; v_byday := null; v_bymonthday := null; v_ok := true;
      v_parts := string_to_array(regexp_replace(r.rule, '^RRULE:', ''), ';');
      foreach kv in array v_parts loop
        continue when btrim(kv) = '';
        k := split_part(kv, '=', 1);
        v := split_part(kv, '=', 2);
        if k = 'FREQ' and v in ('DAILY', 'WEEKLY', 'MONTHLY') then
          v_freq := v;
        elsif k = 'INTERVAL' and v = '1' then
          null;
        elsif k = 'BYDAY' and v ~ '^(MO|TU|WE|TH|FR|SA|SU)(,(MO|TU|WE|TH|FR|SA|SU))*$' then
          select array_agg(array_position(array['MO','TU','WE','TH','FR','SA','SU'], x))
            into v_byday from unnest(string_to_array(v, ',')) x;
        elsif k = 'BYMONTHDAY' and v ~ '^(-1|[1-9]|[12][0-9]|3[01])(,(-1|[1-9]|[12][0-9]|3[01]))*$' then
          select array_agg(x::int) into v_bymonthday from unnest(string_to_array(v, ',')) x;
        else
          v_ok := false;
        end if;
      end loop;
      if not v_ok or v_freq is null
         or (v_freq = 'WEEKLY' and v_byday is null)
         or (v_freq = 'MONTHLY' and v_bymonthday is null)
         or (v_freq = 'DAILY' and (v_byday is not null or v_bymonthday is not null)) then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      select dp.lead_person_id, dp.unit_id into v_lead, v_unit
      from public.departments dp where dp.id = r.department_id;
      -- D13 (round 2c): a department the Founder leads gets no recurring task (the Founder reads only).
      if v_lead is null or not auth_hooks.person_has_access(v_lead)
         or exists (select 1 from public.people p where p.id = v_lead and p.role = 'founder') then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      if jsonb_array_length(r.items) > 50 then
        v_cut := v_cut + 1;
      end if;
      -- No client: no row, and both fields are null.
      select c.reason, c.last_day into v_client
      from private.recurring_client(r.brand_id, v_lead) c where r.brand_id is not null;

      for d in select g::date from generate_series(v_today, v_today + 7, interval '1 day') g loop
        continue when d < r.starts_on;
        continue when v_freq = 'DAILY' and not work.is_working_day(d, v_lead);
        continue when v_freq = 'WEEKLY' and not (extract(isodow from d)::int = any (v_byday));
        continue when v_freq = 'MONTHLY'
          and not (extract(day from d)::int = any (v_bymonthday)
                   or (-1 = any (v_bymonthday) and (d + 1) = date_trunc('month', d + 1)::date));
        for it in
          select e.value as item, e.ordinality as n
          from jsonb_array_elements(r.items) with ordinality e
          where e.ordinality <= 50
            and jsonb_typeof(e.value) = 'object'
            and nullif(btrim(coalesce(e.value ->> 'title', '')), '') is not null
        loop
          v_id := md5('tasks.create_recurring:' || r.id::text || ':' || d::text || ':' || it.n::text)::uuid;
          continue when exists (select 1 from public.tasks t where t.id = v_id);
          if v_client.reason is not null or d > v_client.last_day then
            v_missed := coalesce(v_missed, d);
            continue;
          end if;
          v_due := work.add_working_days(d, greatest(coalesce(
                     case when (it.item ->> 'offset_days') ~ '^[0-9]{1,3}$' then (it.item ->> 'offset_days')::int end,
                     0), 0), v_lead);
          if not work.is_working_day(v_due, v_lead) then
            v_due := work.add_working_days(v_due, 1, v_lead);
          end if;
          v_effort := case when (it.item ->> 'effort') in ('xs', 's', 'm', 'l', 'xl')
                           then (it.item ->> 'effort')::public.effort else 's' end;
          insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, priority,
                                    effort, status, due_at, source, source_ref, template_id, brand_id, description)
          values (v_id, null, btrim(it.item ->> 'title'), r.department_id, v_unit, v_lead, v_lead, 'normal',
                  v_effort, 'assigned', case when r.due_time is null then work.working_day_end(v_due)
                       -- The office hours may have changed since the time was chosen.
                       else (v_due + least(greatest(r.due_time, v_window.starts), v_window.ends)) at time zone work.time_zone() end,
                  'recurring', r.id, r.id, r.brand_id, r.instructions)
          on conflict (id) do nothing;
          get diagnostics v_rows = row_count;
          v_template_filed := v_template_filed + v_rows;
        end loop;
      end loop;
      if v_missed is not null then
        v_stopped := v_stopped + 1;
        insert into private.recurring_stops as s (template_id, brand_id, lead_id, first_day) values (r.id, r.brand_id, v_lead, v_missed)
        on conflict (template_id) do update set brand_id = excluded.brand_id, lead_id = excluded.lead_id, first_day = excluded.first_day
          where (s.brand_id, s.lead_id) is distinct from (excluded.brand_id, excluded.lead_id);
        get diagnostics v_rows = row_count;
        if v_rows > 0 then
          perform setup.tell(w.id, 'decision_needed', 'Recurring work stopped: ' || r.name,
            'Nothing is created from ' || to_char(v_missed, 'FMDy FMDD Mon YYYY') || ' on: ' || case coalesce(v_client.reason, 'ended')
              when 'left' then 'the client has left. Choose another client, or switch it off.'
              when 'paused' then 'the client is paused. It goes on by itself when the client does.'
              when 'ended' then 'the client''s contract is over by then. It goes on by itself with a new one; if there is none, switch it off.'
              else 'the lead of ' || r.department || ' does not have this client. Choose another client, or see that the department works for it.' end,
            '/tasks', 'tab=templates')
          from (select v_lead as id
                union select p.id from public.people p where p.id = r.writer and p.role in ('founder', 'business_head')) w;
        end if;
      elsif v_client.reason is null and v_client.last_day is null then
        update private.recurring_stops s set brand_id = null where s.template_id = r.id and s.brand_id is not null;
      end if;
      v_filed := v_filed + v_template_filed;
    exception when others then
      v_failed := v_failed + 1;
      raise notice 'tasks.create_recurring: template % failed (%), nothing filed for it', r.id, sqlstate;
    end;
  end loop;
  if v_skipped > 0 then
    raise notice 'tasks.create_recurring: % template(s) skipped (unsupported RRULE or no Team Lead)', v_skipped;
  end if;
  if v_cut > 0 then
    raise notice 'tasks.create_recurring: % template(s) have more than 50 items; only the first 50 were filed', v_cut;
  end if;
  if v_stopped > 0 then
    raise notice 'tasks.create_recurring: % template(s) stopped, their client cannot be used', v_stopped;
  end if;
  if v_failed > 0 then
    raise notice 'tasks.create_recurring: % template(s) failed and were skipped', v_failed;
  end if;
  return v_filed;
end $$;
comment on function tasks.create_recurring(date) is
  'P1-T14: the daily recurring-work job (kiganto-tasks-recurring, 00:15 IST): files each active template''s tasks for occurrences in the next 7 days (RRULE DAILY, WEEKLY;BYDAY, MONTHLY;BYMONTHDAY) from its first day on, due by working days (work.*) at its time, to the department''s Team Lead, with its client and instructions, once per template, period and item (the task id), at most 50 items per template, each template in its own exception block. A client who cannot be used stops it, and the lead is told once (private.recurring_client).';

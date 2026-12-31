-- Everybody gets their regular work as tasks (user decision, 28 Dec 2026, Q-48; docs/02 F8, docs/04 §3).
--
-- Until now recurring work went to the lead of a department and to nobody else. Now a template says who gets the tasks:
--   lead            the lead of the department, as before: they do it or hand it on. Nothing changes for these templates.
--   person          one person: with a department somebody of it, without one anybody
--   role            everybody who has the role: with a department those in it, without one the whole company
--   brand_managers  the Account Manager of each active client brand, one task for each brand, with the brand on it
--
-- WHO MAY SAY SO. The policies stay: a Team Lead for the departments they lead, the Business Head and the Founder for all and
--   for the whole company (no department). So a Team Lead's template reaches the people of that department only, and
--   brand_managers is for the Business Head and the Founder (guard_task_templates; the constraint for everybody else).
--   It is asked again every night (private.recurring_receivers): somebody who left the department gets nothing more from it.
-- WHO GETS NONE. Whoever has left; and, but for the lead, whoever has not started, is gone by the due day, or is on leave
--   that day (private.at_work_on). The lead gets the department's work while away too, as before: it is the
--   department's, and who stands in hands it on.
-- WHO CHECKS (private.task_checker). The nearest manager above the person who may approve a task (docs/04 §3), else the Business
--   Head, else the Founder; never the person. The Head of Sales, HR, Talent and Finance approve no task, so the people under
--   them are checked by the Business Head. The Business Head's work is checked by the Founder. For the Founder there is nobody:
--   the task has no reviewer, and the Founder approves it themself (docs/04 note 15).
--   A lead who can hand the task on (Team Lead and heads) gets it without a reviewer, as before: whoever they give it to is
--   checked by them, and what they keep goes to their manager (private.reviews_go_to).
-- ONCE. The id of a task is made of the template, the day, the place in the list and, with role and brand_managers, the
--   person or the brand. A new Account Manager of a brand does not get again what the former one has.

create type public.recurring_receiver as enum ('lead', 'person', 'role', 'brand_managers');
alter table public.task_templates
  add column gives_to public.recurring_receiver not null default 'lead',
  add column person_id uuid references public.people (id),
  add column for_role public.app_role,
  add constraint task_templates_gives_to_whom check ((gives_to = 'person') = (person_id is not null) and (gives_to = 'role') = (for_role is not null)),
  -- One client and many people: whose client? With brand_managers every task has its own.
  add constraint task_templates_one_client check (brand_id is null or gives_to in ('lead', 'person'));
create index on public.task_templates (person_id);
comment on column public.task_templates.gives_to is 'Who gets the tasks: lead, person, role or brand_managers [filled by: tl]';
comment on column public.task_templates.person_id is 'With person: who; somebody of the department when there is one [filled by: tl]';
comment on column public.task_templates.for_role is 'With role: everybody who has it, in the department when there is one [filled by: tl]';

-- =====================================================================================================
-- A. When it is saved
-- =====================================================================================================
-- As the rest of guard_task_templates: signed-in people, only what changes, and detail names the column for the form.
do $$
declare
  v text := replace(pg_get_functiondef('private.guard_task_templates()'::regprocedure), chr(13), '');
  v_at constant text := '  if new.brand_id is not null and (tg_op = ''INSERT'' or new.brand_id is distinct from old.brand_id) then';
begin
  if length(v) - length(replace(v, v_at, '')) <> length(v_at) then
    raise exception 'P5 routine: guard_task_templates has no single line "%"', v_at;
  end if;
  execute replace(v, v_at, '  if tg_op = ''INSERT'' or (new.gives_to, new.person_id, new.for_role, new.department_id, new.brand_id)
       is distinct from (old.gives_to, old.person_id, old.for_role, old.department_id, old.brand_id) then
    if new.gives_to = ''person'' and not exists (
         select 1 from public.people p
         where p.id = new.person_id and auth_hooks.person_has_access(p.id)
           and (new.department_id is null or p.department_id = new.department_id
                or p.id = (select d.lead_person_id from public.departments d where d.id = new.department_id))) then
      raise exception using errcode = ''22023'', detail = ''person_id'',
        message = case when new.person_id is null then ''Choose who gets the tasks'' when new.department_id is null then ''Choose somebody who works here''
                       else ''Choose somebody of this department'' end;
    elsif new.gives_to = ''role'' and new.for_role is null then
      raise exception using errcode = ''22023'', detail = ''for_role'', message = ''Choose the role'';
    elsif new.gives_to = ''brand_managers'' and not public.is_top() then
      raise exception using errcode = ''22023'', detail = ''gives_to'', message = ''Only the Business Head and the Founder give work to every Account Manager'';
    elsif (new.gives_to <> ''person'' and new.person_id is not null) or (new.gives_to <> ''role'' and new.for_role is not null) then
      raise exception using errcode = ''22023'', detail = ''gives_to'', message = ''Name a person only with "person", and a role only with "role"'';
    elsif new.gives_to in (''role'', ''brand_managers'') and new.brand_id is not null then
      raise exception using errcode = ''22023'', detail = ''brand_id'', message = ''One client goes with the lead or with one person'';
    end if;
  end if;
' || v_at);
end $$;

-- The words of the two constraints for the import (golive.test: every rule a sheet can break has words).
do $$
declare
  v text := replace(pg_get_functiondef('private.import_rule(text)'::regprocedure), chr(13), '');
  v_at constant text := '(''services_min_monthly_fee_check'',';
begin
  if length(v) - length(replace(v, v_at, '')) <> length(v_at) then
    raise exception 'P5 routine: import_rule has no single "%"', v_at;
  end if;
  execute replace(v, v_at, '(''task_templates_gives_to_whom'', ''a person goes with "person" in gives_to, a role with "role"; the other two name neither''),
    (''task_templates_one_client'', ''one client goes with the lead or with one person''),
    ' || v_at);
end $$;

-- =====================================================================================================
-- B. Who gets it, who checks it
-- =====================================================================================================
create function private.task_checker(p_person uuid, p_department uuid, p_brand uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  with recursive up (id, depth) as (
    select p.manager_id, 1 from public.people p where p.id = p_person
    union all
    select p.manager_id, u.depth + 1 from up u join public.people p on p.id = u.id where u.depth < 6
  )
  select x.id
  from (select u.id, u.depth from up u
        union all select p.id, case p.role when 'business_head' then 10 else 11 end from public.people p where p.role in ('business_head', 'founder')) x
  join public.people c on c.id = x.id
  where not exists (select 1 from public.people p where p.id = p_person and p.role = 'founder')
    and private.can_be_task_reviewer(x.id, p_person, p_department, p_brand)
  order by x.depth, c.created_at, x.id
  limit 1;
$$;
comment on function private.task_checker(uuid, uuid, uuid) is
  'P5 routine: who checks a recurring task of this person: the nearest manager who may approve one (can_be_task_reviewer), else the Business Head, else the Founder; null for the Founder.';

create function private.recurring_receivers(p_template uuid)
  returns table (person_id uuid, brand_id uuid, department_id uuid, unit_id uuid, names_checker boolean)
  language sql stable security definer rows 10 set search_path = public, pg_temp as $$
  select w.person_id, w.brand_id, d.id, d.unit_id,
         -- A lead who can hand it on (can_hand_on_task) names the reviewer then.
         not (w.lead and w.role in ('digital_marketing_head', 'operations_head', 'team_lead'))
  from public.task_templates t
  cross join lateral (
    -- D13: a department the Founder leads gets none, unless a template names the Founder.
    select p.id as person_id, t.brand_id, p.department_id as home, p.role, true as lead
    from public.departments x join public.people p on p.id = x.lead_person_id
    where t.gives_to = 'lead' and x.id = t.department_id and p.role <> 'founder'
    union all
    select p.id, t.brand_id, p.department_id, p.role, false
    from public.people p
    where t.gives_to = 'person' and p.id = t.person_id
      and (t.department_id is null or p.department_id = t.department_id
           or p.id = (select x.lead_person_id from public.departments x where x.id = t.department_id))
    union all
    select p.id, null, p.department_id, p.role, false
    from public.people p
    where t.gives_to = 'role' and p.role = t.for_role and (t.department_id is null or p.department_id = t.department_id)
    union all
    -- Onboarding has its own checklist (F5); a client on notice is served until the last day.
    select p.id, b.id, p.department_id, p.role, false
    from public.brands b join public.people p on p.id = b.account_manager_id
    where t.gives_to = 'brand_managers' and b.kind = 'client' and b.status in ('active', 'notice') and p.role = 'account_manager'
      and (t.department_id is null or p.department_id = t.department_id)
      and (select c.reason from private.recurring_client(b.id, p.id) c) is null) w
  -- A task has a department. The Digital Marketing Head has none of their own: it stands under Management.
  join public.departments d on d.id = coalesce(t.department_id, w.home, (select m.id from public.departments m where m.code = 'management'))
  where t.id = p_template and auth_hooks.person_has_access(w.person_id);
$$;
comment on function private.recurring_receivers(uuid) is
  'P5 routine: who gets the tasks of a template today, for which client, in which department, and whether the task names who checks it (private.task_checker; asked by whoever needs it, once for each person). Leave and first days are asked for each day (private.at_work_on).';

create function private.at_work_on(p_person uuid, p_day date, p_due date) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.people p
    where p.id = p_person and p.employment_status not in ('exited', 'on_leave')
      and (p.joined_on is null or p.joined_on <= p_day) and (p.exit_on is null or p.exit_on >= p_due))
    and not exists (
      select 1 from public.leave_requests l
      where l.person_id = p_person and l.status = 'approved' and p_due between l.from_date and l.to_date);
$$;
comment on function private.at_work_on(uuid, date, date) is
  'P5 routine: this person has started by the day, is still here on the due day, and is not on leave that day.';
revoke all on function private.task_checker(uuid, uuid, uuid), private.recurring_receivers(uuid), private.at_work_on(uuid, date, date)
  from public, anon, authenticated, service_role;

-- =====================================================================================================
-- C. The job
-- =====================================================================================================
-- Its whole text, because a loop over the people goes around its middle. If somebody changed the job meanwhile, this stops
-- instead of taking their change away.
do $$
begin
  if (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = 'tasks.create_recurring(date)'::regprocedure)
     <> '5d194ef04e30391d64eaa36978a0c1d7' then
    raise exception 'P5 routine: tasks.create_recurring is not the one this text was written from';
  end if;
end $$;
create or replace function tasks.create_recurring(p_today date default null) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_today date := coalesce(p_today, (now() at time zone work.time_zone())::date);
  r record;
  g record;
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
  v_base text;
  v_gets int;
  v_checker uuid;
  -- Who checks whom: asked for a task that is made, and once in a night for each person, department and client.
  v_checkers jsonb := '{}';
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
           coalesce(t.updated_by, t.created_by) as writer, dp.name as department, dp.lead_person_id as lead,
           t.gives_to, t.gives_to in ('lead', 'person') as one
    from public.task_templates t left join public.departments dp on dp.id = t.department_id
    where t.active is not false and (t.department_id is not null or t.gives_to <> 'lead')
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

      if jsonb_array_length(r.items) > 50 then
        v_cut := v_cut + 1;
      end if;
      v_gets := 0;
      -- Who gets it tonight. Everything below is for one person, and with brand_managers for one client.
      for g in select x.* from private.recurring_receivers(r.id) x order by x.person_id, x.brand_id loop
      v_gets := v_gets + 1;
      v_lead := g.person_id;
      v_unit := g.unit_id;
      -- No client: no row, and both fields are null.
      select c.reason, c.last_day into v_client
      from private.recurring_client(g.brand_id, v_lead) c where g.brand_id is not null;

      for d in select s::date from generate_series(v_today, v_today + 7, interval '1 day') s loop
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
          v_base := 'tasks.create_recurring:' || r.id::text || ':' || d::text || ':' || it.n::text;
          v_id := md5(v_base || case when r.one then '' else ':' || coalesce(g.brand_id, v_lead)::text end)::uuid;
          -- The second question is for a template that was given to others meanwhile: nobody gets the same task again.
          continue when exists (select 1 from public.tasks t where t.id = v_id)
            or exists (select 1 from public.tasks t where t.id in (md5(v_base)::uuid, md5(v_base || ':' || v_lead::text)::uuid)
                                                      and t.assignee_id = v_lead and t.brand_id is not distinct from g.brand_id);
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
          continue when r.gives_to <> 'lead' and not private.at_work_on(v_lead, d, v_due);
          v_effort := case when (it.item ->> 'effort') in ('xs', 's', 'm', 'l', 'xl')
                           then (it.item ->> 'effort')::public.effort else 's' end;
          v_checker := null;
          if g.names_checker then
            v_base := v_lead::text || ':' || g.department_id::text || ':' || coalesce(g.brand_id::text, '');
            if not v_checkers ? v_base then
              v_checkers := v_checkers || jsonb_build_object(v_base, private.task_checker(v_lead, g.department_id, g.brand_id));
            end if;
            v_checker := (v_checkers ->> v_base)::uuid;
          end if;
          insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, priority,
                                    effort, status, due_at, source, source_ref, template_id, brand_id, description)
          values (v_id, null, btrim(it.item ->> 'title'), g.department_id, v_unit,
                  case when r.gives_to = 'lead' then v_lead else coalesce(v_checker, v_lead) end, v_lead, v_checker, 'normal',
                  v_effort, 'assigned', case when r.due_time is null then work.working_day_end(v_due)
                       -- The office hours may have changed since the time was chosen.
                       else (v_due + least(greatest(r.due_time, v_window.starts), v_window.ends)) at time zone work.time_zone() end,
                  'recurring', r.id, r.id, g.brand_id, r.instructions)
          on conflict (id) do nothing;
          get diagnostics v_rows = row_count;
          v_template_filed := v_template_filed + v_rows;
        end loop;
      end loop;
      end loop;
      if v_gets = 0 then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      -- With brand_managers a client who left or rests is simply not among the clients: nothing stands still.
      if r.gives_to = 'brand_managers' then
        null;
      elsif v_missed is not null then
        v_stopped := v_stopped + 1;
        insert into private.recurring_stops as s (template_id, brand_id, lead_id, first_day, after_last_day) values (r.id, r.brand_id, v_lead, v_missed, v_client.reason is null)
        on conflict (template_id) do update set brand_id = excluded.brand_id, lead_id = excluded.lead_id, first_day = excluded.first_day, after_last_day = excluded.after_last_day
          where (s.brand_id, s.lead_id) is distinct from (excluded.brand_id, excluded.lead_id) or (excluded.after_last_day and not s.after_last_day);
        get diagnostics v_rows = row_count;
        if v_rows > 0 then
          perform setup.tell(w.id, 'decision_needed', 'Recurring work stopped: ' || r.name,
            'Nothing is created from ' || to_char(v_missed, 'FMDy FMDD Mon YYYY') || ' on: ' || case coalesce(v_client.reason, 'ended')
              when 'left' then 'the client has left. Choose another client, or switch it off.'
              when 'paused' then 'the client is paused. It goes on by itself when the client does.'
              when 'ended' then 'the client''s contract is over by then. It goes on by itself with a new one; if there is none, switch it off.'
              else case r.gives_to when 'person' then alerts.name_of(v_lead) || ' does not have this client. Choose another client or another person.'
                else 'the lead of ' || r.department || ' does not have this client. Choose another client, or see that the department works for it.' end end,
            '/tasks', 'tab=templates')
          from (select coalesce(case r.gives_to when 'person' then r.lead end, v_lead) as id
                union select p.id from public.people p where p.id = r.writer and p.role in ('founder', 'business_head')) w;
        end if;
      elsif v_client.reason is null and (v_client.last_day is null or v_client.last_day >= v_today + 7) then
        update private.recurring_stops s set brand_id = null where s.template_id = r.id and s.brand_id is not null;
      end if;
      v_filed := v_filed + v_template_filed;
    exception when others then
      v_failed := v_failed + 1;
      raise notice 'tasks.create_recurring: template % failed (%), nothing filed for it', r.id, sqlstate;
    end;
  end loop;
  if v_skipped > 0 then
    raise notice 'tasks.create_recurring: % template(s) skipped (unsupported RRULE, or nobody to give it to)', v_skipped;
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
  'P1-T14, P5: the daily recurring-work job (kiganto-tasks-recurring, 00:15 IST): files each active template''s tasks for occurrences in the next 7 days (RRULE DAILY, WEEKLY;BYDAY, MONTHLY;BYMONTHDAY) from its first day on, due by working days (work.*) at its time, to whoever the template says (private.recurring_receivers: the lead, a person, a role, the Account Manager of each brand), with who checks it, its client and instructions, once per template, period, item and person or brand (the task id), at most 50 items per template, each template in its own exception block. A client who cannot be used stops it, and the lead is told once (private.recurring_client).';

-- =====================================================================================================
-- D. The page
-- =====================================================================================================
create or replace function public.recurring_stops() returns table (template_id uuid, reason text, last_day date)
  language sql stable security definer set search_path = public, pg_temp as $$
  select t.id,
         -- What became of a client is for whoever may open the client.
         case when c.reason is null or c.reason = 'reach' or s.sees then c.reason else 'hidden' end,
         case when s.sees then c.last_day end
  from public.task_templates t
  left join public.departments d on d.id = t.department_id
  cross join lateral private.recurring_client(t.brand_id, case t.gives_to when 'person' then t.person_id else d.lead_person_id end) c
  cross join lateral (select public.can_see_brand(t.brand_id) as sees) s
  where t.brand_id is not null and (c.reason is not null or (c.last_day is not null and s.sees))
    and (public.can_see_department(t.department_id) or (t.department_id is null and public.current_person_id() is not null));
$$;

-- One row for each person. brands: how many of their clients the caller may open, with brand_managers only. Names of people are
-- open to everybody who signs in (docs/04 §3, People directory).
create function public.recurring_people()
  returns table (template_id uuid, person_id uuid, person text, checker text, brands int)
  language sql stable security definer set search_path = public, pg_temp as $$
  -- Each question once: who checks a person, and whether the caller opens a client, not again for every list.
  with g as materialized (
    select t.id, t.gives_to, r.person_id, r.department_id, r.brand_id
    from public.task_templates t cross join lateral private.recurring_receivers(t.id) r
    where public.can_see_department(t.department_id) or (t.department_id is null and public.current_person_id() is not null)
  ), seen as materialized (
    select b.brand_id, public.can_see_brand(b.brand_id) as sees from (select distinct g.brand_id from g where g.gives_to = 'brand_managers') b
  ), x as materialized (
    -- The first client stands for all of a person's: who checks them is the same.
    select g.id, g.person_id, (array_agg(g.department_id))[1] as department_id, (array_agg(g.brand_id order by g.brand_id))[1] as brand_id,
           case g.gives_to when 'brand_managers' then (count(*) filter (where s.sees))::int end as brands
    from g left join seen s on s.brand_id = g.brand_id
    group by g.id, g.gives_to, g.person_id
  ), checks as materialized (
    select k.*, private.task_checker(k.person_id, k.department_id, k.brand_id) as checker
    from (select distinct x.person_id, x.department_id, x.brand_id from x) k
  )
  select x.id, x.person_id, coalesce(p.display_name, p.full_name), coalesce(c.display_name, c.full_name), x.brands
  from x
  -- A lead who can hand the work on has it not named yet: this is who checks what they keep.
  join checks k on k.person_id = x.person_id and k.department_id = x.department_id and k.brand_id is not distinct from x.brand_id
  join public.people p on p.id = x.person_id
  left join public.people c on c.id = k.checker
  order by x.id, 3;
$$;
comment on function public.recurring_people() is
  'P5 routine: who gets the tasks of the recurring work the caller reads, as the job asks it tonight, and who checks them.';
revoke all on function public.recurring_people() from public, anon;
grant execute on function public.recurring_people() to authenticated;
